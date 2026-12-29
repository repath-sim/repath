//! What a program finds in the RP2040's first addresses. Raspberry Pi's boot ROM
//! is not here; this answers as its documented interface does (data sheet 2.8):
//! the tables the SDK looks functions up in, and the functions themselves, done
//! by the simulator and charged about what the data sheet says they take.
//!
//! Each function is two instructions, `BKPT` and `BX LR`. The machine does the
//! work at the breakpoint and goes on.

use super::chip::Chip;
use super::cpu::Cpu;
use super::memory::{Bus, BusFault};

/// Where the functions are, four bytes each.
const STUBS: usize = 0x400;
/// The soft float and soft double tables, 32 pointers each. The byte two below
/// the first says how many there are.
const FLOATS: usize = 0x204;
const DOUBLES: usize = 0x290;
const ENTRIES: usize = 32;
/// The list of functions and the list of data, each pairs of a code and a value.
const FUNCTIONS: usize = 0x100;
const DATA: usize = 0x180;

/// The functions looked up by code, in the order of their stubs after the
/// lookup itself.
const CODES: [&[u8; 2]; 15] = [
    b"P3", b"R3", b"L3", b"T3", b"MS", b"S4", b"MC", b"C4", b"IF", b"EX", b"RE", b"RP", b"FC",
    b"CX", b"UB",
];
/// The stubs of the float table's functions, and of the double table's.
const FLOAT_STUBS: usize = 1 + CODES.len();
const DOUBLE_STUBS: usize = FLOAT_STUBS + ENTRIES;
const COUNT: usize = DOUBLE_STUBS + ENTRIES;

pub const SIZE: usize = 0x600;
pub static ROM: [u8; SIZE] = build();

const fn put(rom: &mut [u8; SIZE], at: usize, value: u32, bytes: usize) {
    let mut i = 0;
    while i < bytes {
        rom[at + i] = (value >> (8 * i)) as u8;
        i += 1;
    }
}

/// A pointer to the Thumb function of stub `n`.
const fn stub(n: usize) -> u32 {
    (STUBS + n * 4) as u32 | 1
}

const fn build() -> [u8; SIZE] {
    let mut rom = [0; SIZE];
    // The magic number, and the version: that of a B2 chip.
    put(&mut rom, 0x10, u32::from_le_bytes([b'M', b'u', 1, 3]), 4);
    put(&mut rom, 0x14, FUNCTIONS as u32, 2);
    put(&mut rom, 0x16, DATA as u32, 2);
    put(&mut rom, 0x18, stub(0), 2);
    let mut n = 0;
    while n < CODES.len() {
        put(&mut rom, FUNCTIONS + n * 4, u16::from_le_bytes(*CODES[n]) as u32, 2);
        put(&mut rom, FUNCTIONS + n * 4 + 2, stub(1 + n), 2);
        n += 1;
    }
    put(&mut rom, DATA, u16::from_le_bytes(*b"SF") as u32, 2);
    put(&mut rom, DATA + 2, FLOATS as u32, 2);
    put(&mut rom, DATA + 4, u16::from_le_bytes(*b"SD") as u32, 2);
    put(&mut rom, DATA + 6, DOUBLES as u32, 2);
    put(&mut rom, FLOATS - 2, ENTRIES as u32, 1);
    put(&mut rom, DOUBLES - 2, ENTRIES as u32, 1);
    let mut n = 0;
    while n < ENTRIES {
        put(&mut rom, FLOATS + n * 4, stub(FLOAT_STUBS + n), 4);
        put(&mut rom, DOUBLES + n * 4, stub(DOUBLE_STUBS + n), 4);
        n += 1;
    }
    let mut n = 0;
    while n < COUNT {
        // `BKPT #0`, `BX LR`.
        put(&mut rom, STUBS + n * 4, 0x4770_BE00, 4);
        n += 1;
    }
    rom
}

/// The function whose breakpoint is at `address`, if it is one of these.
pub fn function_at(address: u32) -> Option<usize> {
    let at = (address as usize).checked_sub(STUBS)?;
    (at % 4 == 0 && at / 4 < COUNT).then_some(at / 4)
}

/// Do function `n` with the arguments in the core's registers, and say how many
/// cycles it took.
// Out of the way of the loop that runs instructions, which it would slow.
#[inline(never)]
pub fn call(n: usize, cpu: &mut Cpu, chip: &mut Chip) -> Result<u64, BusFault> {
    let r: [u32; 4] = std::array::from_fn(|i| cpu.register(i));
    if n >= DOUBLE_STUBS {
        return double(n - DOUBLE_STUBS, r, cpu);
    }
    if n >= FLOAT_STUBS {
        return float(n - FLOAT_STUBS, r, cpu);
    }
    let [a, b, c, _] = r;
    let (result, cycles) = match n {
        0 => (lookup(chip, a, b)?, 40),
        _ => match CODES[n - 1] {
            b"P3" => (a.count_ones(), 20),
            b"R3" => (a.reverse_bits(), 20),
            b"L3" => (a.leading_zeros(), 15),
            b"T3" => (a.trailing_zeros(), 15),
            b"MS" | b"S4" => {
                set(chip, a, b as u8, c)?;
                (a, 20 + u64::from(c) / 2)
            }
            b"MC" | b"C4" => {
                copy(chip, a, b, c)?;
                (a, 20 + u64::from(c) / 2)
            }
            // The flash is always connected and read in place here.
            b"IF" | b"EX" | b"FC" | b"CX" => (a, 20),
            // 45 ms for each sector and 0.4 ms for each page, as the Pico's
            // flash typically takes.
            b"RE" => {
                chip.memory.erase_flash(a, b)?;
                (a, u64::from(b) / 4096 * 5_625_000)
            }
            b"RP" => {
                for i in 0..c {
                    let byte = chip.read8(b.wrapping_add(i))?;
                    chip.memory.program_flash(a.wrapping_add(i), byte)?;
                }
                (a, u64::from(c).div_ceil(256) * 50_000)
            }
            // Into the USB boot loader, which is not here: the program is over.
            _ => return Err(BusFault),
        },
    };
    cpu.set_register(0, result);
    Ok(cycles)
}

/// The value listed with `code` in the list at `table`, or zero.
fn lookup(chip: &mut Chip, table: u32, code: u32) -> Result<u32, BusFault> {
    for entry in 0..64 {
        let at = table.wrapping_add(entry * 4);
        let listed = u32::from(chip.read16(at)?);
        if listed == code {
            return Ok(u32::from(chip.read16(at + 2)?));
        }
        if listed == 0 {
            break;
        }
    }
    Ok(0)
}

fn set(chip: &mut Chip, mut to: u32, byte: u8, mut count: u32) -> Result<(), BusFault> {
    while count > 0 {
        let step = if to.is_multiple_of(4) && count >= 4 {
            chip.write32(to, u32::from_le_bytes([byte; 4]))?;
            4
        } else {
            chip.write8(to, byte)?;
            1
        };
        (to, count) = (to.wrapping_add(step), count - step);
    }
    Ok(())
}

fn copy(chip: &mut Chip, mut to: u32, mut from: u32, mut count: u32) -> Result<(), BusFault> {
    while count > 0 {
        let step = if (to | from).is_multiple_of(4) && count >= 4 {
            let word = chip.read32(from)?;
            chip.write32(to, word)?;
            4
        } else {
            let byte = chip.read8(from)?;
            chip.write8(to, byte)?;
            1
        };
        (to, from, count) = (to.wrapping_add(step), from.wrapping_add(step), count - step);
    }
    Ok(())
}

// Where a function is in the float and the double tables, as `sf_table.h` of
// the SDK numbers them.
const ADD: usize = 0;
const SUB: usize = 1;
const MUL: usize = 2;
const DIV: usize = 3;
const SQRT: usize = 6;
const TO_INT: usize = 7;
const TO_FIX: usize = 8;
const TO_UINT: usize = 9;
const TO_UFIX: usize = 10;
const FROM_INT: usize = 11;
const FROM_FIX: usize = 12;
const FROM_UINT: usize = 13;
const FROM_UFIX: usize = 14;
const COS: usize = 15;
const SIN: usize = 16;
const TAN: usize = 17;
const SINCOS: usize = 18;
const EXP: usize = 19;
const LN: usize = 20;
const ATAN2: usize = 22;
const FROM_INT64: usize = 23;
const FROM_FIX64: usize = 24;
const FROM_UINT64: usize = 25;
const FROM_UFIX64: usize = 26;
const TO_INT64: usize = 27;
const TO_FIX64: usize = 28;
const TO_UINT64: usize = 29;
const TO_UFIX64: usize = 30;
/// To double in the float table, to float in the double one.
const CONVERT: usize = 31;

/// The ROM takes a number too small to be normal for zero.
fn flushed(x: f32) -> f32 {
    if x.is_subnormal() { 0.0f32.copysign(x) } else { x }
}

/// `x` with `bits` of fraction, rounded down.
fn fixed(x: f64, bits: u32) -> f64 {
    (x * 2f64.powi(bits as i32)).floor()
}

fn unfixed(x: f64, bits: u32) -> f64 {
    x / 2f64.powi(bits as i32)
}

fn wide(low: u32, high: u32) -> u64 {
    u64::from(high) << 32 | u64::from(low)
}

/// Conversions to an integer round towards minus infinity and stop at the ends.
fn float(n: usize, r: [u32; 4], cpu: &mut Cpu) -> Result<u64, BusFault> {
    let [a, b, c, _] = r;
    let x = flushed(f32::from_bits(a));
    let y = flushed(f32::from_bits(b));
    let number = |v: f32| flushed(v).to_bits();
    let (low, high, cycles) = match n {
        ADD => (number(x + y), None, 71),
        SUB => (number(x - y), None, 74),
        MUL => (number(x * y), None, 69),
        DIV => (number(x / y), None, 71),
        SQRT => (number(if x < 0.0 { f32::NEG_INFINITY } else { x.sqrt() }), None, 63),
        TO_INT => (fixed(x.into(), 0) as i32 as u32, None, 37),
        TO_FIX => (fixed(x.into(), b) as i32 as u32, None, 40),
        TO_UINT => (fixed(x.into(), 0) as u32, None, 40),
        TO_UFIX => (fixed(x.into(), b) as u32, None, 40),
        FROM_INT => (number(a as i32 as f32), None, 55),
        FROM_FIX => (number(unfixed((a as i32).into(), b) as f32), None, 53),
        FROM_UINT => (number(a as f32), None, 55),
        FROM_UFIX => (number(unfixed(a.into(), b) as f32), None, 53),
        COS => (number(x.cos()), None, 600),
        SIN => (number(x.sin()), None, 600),
        TAN => (number(x.tan()), None, 690),
        SINCOS => (number(x.sin()), Some(number(x.cos())), 650),
        EXP => (number(x.exp()), None, 360),
        LN => (number(if x < 0.0 { f32::NEG_INFINITY } else { x.ln() }), None, 405),
        ATAN2 => (number(x.atan2(y)), None, 650),
        FROM_INT64 => (number(wide(a, b) as i64 as f32), None, 60),
        FROM_FIX64 => (number(unfixed(wide(a, b) as i64 as f64, c) as f32), None, 60),
        FROM_UINT64 => (number(wide(a, b) as f32), None, 60),
        FROM_UFIX64 => (number(unfixed(wide(a, b) as f64, c) as f32), None, 60),
        TO_INT64 | TO_FIX64 => {
            let v = fixed(x.into(), if n == TO_FIX64 { b } else { 0 }) as i64 as u64;
            (v as u32, Some((v >> 32) as u32), 50)
        }
        TO_UINT64 | TO_UFIX64 => {
            let v = fixed(x.into(), if n == TO_UFIX64 { b } else { 0 }) as u64;
            (v as u32, Some((v >> 32) as u32), 50)
        }
        CONVERT => {
            let v = f64::from(x).to_bits();
            (v as u32, Some((v >> 32) as u32), 40)
        }
        // The comparisons the SDK does not use.
        _ => return Err(BusFault),
    };
    cpu.set_register(0, low);
    if let Some(high) = high {
        cpu.set_register(1, high);
    }
    Ok(cycles)
}

fn double(n: usize, r: [u32; 4], cpu: &mut Cpu) -> Result<u64, BusFault> {
    let [a, b, c, d] = r;
    let flushed = |v: f64| if v.is_subnormal() { 0.0f64.copysign(v) } else { v };
    let x = flushed(f64::from_bits(wide(a, b)));
    let y = flushed(f64::from_bits(wide(c, d)));
    let number = |v: f64| flushed(v).to_bits();
    // Results of one word go to `r0`, of two to `r0` and `r1`.
    let (value, two, cycles) = match n {
        ADD => (number(x + y), true, 91),
        SUB => (number(x - y), true, 95),
        MUL => (number(x * y), true, 155),
        DIV => (number(x / y), true, 183),
        SQRT => (number(if x < 0.0 { f64::NEG_INFINITY } else { x.sqrt() }), true, 170),
        TO_INT => (fixed(x, 0) as i32 as u32 as u64, false, 40),
        TO_FIX => (fixed(x, c) as i32 as u32 as u64, false, 45),
        TO_UINT => (fixed(x, 0) as u32 as u64, false, 40),
        TO_UFIX => (fixed(x, c) as u32 as u64, false, 45),
        FROM_INT => (number(f64::from(a as i32)), true, 55),
        FROM_FIX => (number(unfixed(f64::from(a as i32), b)), true, 55),
        FROM_UINT => (number(f64::from(a)), true, 55),
        FROM_UFIX => (number(unfixed(f64::from(a), b)), true, 55),
        COS => (number(x.cos()), true, 620),
        SIN => (number(x.sin()), true, 595),
        TAN => (number(x.tan()), true, 725),
        SINCOS => {
            let cos = number(x.cos());
            cpu.set_register(2, cos as u32);
            cpu.set_register(3, (cos >> 32) as u32);
            (number(x.sin()), true, 700)
        }
        EXP => (number(x.exp()), true, 475),
        LN => (number(if x < 0.0 { f64::NEG_INFINITY } else { x.ln() }), true, 480),
        ATAN2 => (number(x.atan2(y)), true, 860),
        FROM_INT64 => (number(wide(a, b) as i64 as f64), true, 75),
        FROM_FIX64 => (number(unfixed(wide(a, b) as i64 as f64, c)), true, 75),
        FROM_UINT64 => (number(wide(a, b) as f64), true, 75),
        FROM_UFIX64 => (number(unfixed(wide(a, b) as f64, c)), true, 75),
        TO_INT64 => (fixed(x, 0) as i64 as u64, true, 65),
        TO_FIX64 => (fixed(x, c) as i64 as u64, true, 65),
        TO_UINT64 => (fixed(x, 0) as u64, true, 65),
        TO_UFIX64 => (fixed(x, c) as u64, true, 65),
        CONVERT => (u64::from((x as f32).to_bits()), false, 40),
        _ => return Err(BusFault),
    };
    cpu.set_register(0, value as u32);
    if two {
        cpu.set_register(1, (value >> 32) as u32);
    }
    Ok(cycles)
}
