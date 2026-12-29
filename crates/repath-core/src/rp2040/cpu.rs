//! One Cortex-M0+ core: the ARMv6-M instruction set, its cycle counts and the
//! entry to and return from an exception. Which exception comes next is the
//! interrupt controller's business, not the core's.
//!
//! The encodings and the behaviour are those of the ARMv6-M Architecture
//! Reference Manual; the cycle counts, those of the Cortex-M0+ Technical
//! Reference Manual with the single-cycle multiplier and I/O port the RP2040
//! has. Flash is taken to be read at no wait states, as out of its cache.

use super::memory::{Bus, BusFault};

pub const SP: usize = 13;
pub const LR: usize = 14;
pub const PC: usize = 15;

/// What an exception entry costs, from the last instruction to the first one of
/// the handler.
pub const ENTRY_CYCLES: u32 = 15;
/// What a return from a handler costs, the branch included.
const RETURN_CYCLES: u32 = 15;

/// Why an instruction did more than itself. The core has already moved past a
/// `Wfi`, `Wfe`, `Sev` or `Svc`, and is still at a `Bkpt` or a `HardFault`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trap {
    None,
    Wfi,
    Wfe,
    Sev,
    Svc,
    /// `BKPT`, which with no debugger attached is a HardFault.
    Bkpt,
    /// A handler returned: the number of the exception that is over.
    Returned(u32),
    /// An instruction that does not exist, an access nothing answers or one
    /// that is not aligned.
    HardFault,
}

impl From<BusFault> for Trap {
    fn from(_: BusFault) -> Self {
        Trap::HardFault
    }
}

#[derive(Debug, Clone, Default)]
pub struct Cpu {
    /// R0 to R12, the stack pointer in use and the link register.
    r: [u32; 15],
    /// The address of the next instruction.
    pc: u32,
    /// The stack pointer that is not in use: the main one while a thread runs
    /// on its process stack, the process one otherwise.
    other_sp: u32,
    n: bool,
    z: bool,
    c: bool,
    v: bool,
    primask: bool,
    /// `CONTROL.nPRIV` and `CONTROL.SPSEL`.
    unprivileged: bool,
    process_stack: bool,
    /// The exception being handled, 0 in a thread.
    ipsr: u32,
}

/// `x + y + carry`, with the carry and overflow it leaves.
#[inline]
fn add_with_carry(x: u32, y: u32, carry: bool) -> (u32, bool, bool) {
    let wide = u64::from(x) + u64::from(y) + u64::from(carry);
    let result = wide as u32;
    let overflow = (!(x ^ y) & (x ^ result)) >> 31 != 0;
    (result, wide >> 32 != 0, overflow)
}

fn sign_extend(value: u32, bits: u32) -> u32 {
    (((value << (32 - bits)) as i32) >> (32 - bits)) as u32
}

/// An access to the I/O port at the top of the address space takes a cycle, any
/// other one two.
#[inline]
fn transfer_cycles(address: u32) -> u32 {
    if address >> 28 == 0xD { 1 } else { 2 }
}

impl Cpu {
    /// A core out of reset, taking its stack and its first instruction from the
    /// vector table at `vectors`.
    pub fn reset<B: Bus>(bus: &mut B, vectors: u32) -> Result<Self, BusFault> {
        let mut cpu = Self::default();
        cpu.r[SP] = bus.read32(vectors)? & !3;
        cpu.pc = bus.read32(vectors + 4)? & !1;
        cpu.r[LR] = u32::MAX;
        Ok(cpu)
    }

    /// Register `index`; 15 is the address of the next instruction.
    pub fn register(&self, index: usize) -> u32 {
        if index == PC { self.pc } else { self.r[index] }
    }

    pub fn set_register(&mut self, index: usize, value: u32) {
        match index {
            PC => self.pc = value & !1,
            SP => self.r[SP] = value & !3,
            _ => self.r[index] = value,
        }
    }

    /// The exception being handled, 0 in a thread.
    pub fn exception(&self) -> u32 {
        self.ipsr
    }

    /// `PRIMASK`: no exception with a priority that can be set is taken.
    pub fn masked(&self) -> bool {
        self.primask
    }

    pub fn xpsr(&self) -> u32 {
        u32::from(self.n) << 31
            | u32::from(self.z) << 30
            | u32::from(self.c) << 29
            | u32::from(self.v) << 28
            | 1 << 24
            | self.ipsr
    }

    pub fn control(&self) -> u32 {
        u32::from(self.unprivileged) | u32::from(self.process_stack) << 1
    }

    pub fn main_stack(&self) -> u32 {
        if self.on_process_stack() { self.other_sp } else { self.r[SP] }
    }

    pub fn process_stack(&self) -> u32 {
        if self.on_process_stack() { self.r[SP] } else { self.other_sp }
    }

    fn on_process_stack(&self) -> bool {
        self.ipsr == 0 && self.process_stack
    }

    /// Change what decides which stack pointer is in use.
    fn set_mode(&mut self, ipsr: u32, process_stack: bool) {
        let before = self.on_process_stack();
        self.ipsr = ipsr;
        self.process_stack = process_stack;
        if before != self.on_process_stack() {
            std::mem::swap(&mut self.r[SP], &mut self.other_sp);
        }
    }

    fn set_apsr(&mut self, value: u32) {
        self.n = value >> 31 & 1 != 0;
        self.z = value >> 30 & 1 != 0;
        self.c = value >> 29 & 1 != 0;
        self.v = value >> 28 & 1 != 0;
    }

    /// Take exception `number`, whose handler is named by the table at
    /// `vectors`: stack the frame, switch to the main stack and go there.
    pub fn enter<B: Bus>(
        &mut self,
        bus: &mut B,
        number: u32,
        vectors: u32,
    ) -> Result<(), BusFault> {
        let sp = self.r[SP];
        // The frame is aligned to eight bytes, and bit 9 of the stacked xPSR
        // says whether that moved it.
        let frame = sp.wrapping_sub(32) & !4;
        let words = [
            self.r[0],
            self.r[1],
            self.r[2],
            self.r[3],
            self.r[12],
            self.r[LR],
            self.pc,
            self.xpsr() | (sp & 4) << 7,
        ];
        for (at, word) in words.into_iter().enumerate() {
            bus.write32(frame.wrapping_add(at as u32 * 4), word)?;
        }
        let handler = bus.read32(vectors + number * 4)?;
        if handler & 1 == 0 {
            return Err(BusFault);
        }
        self.r[SP] = frame;
        self.r[LR] = match (self.ipsr, self.process_stack) {
            (0, false) => 0xFFFF_FFF9,
            (0, true) => 0xFFFF_FFFD,
            _ => 0xFFFF_FFF1,
        };
        self.set_mode(number, false);
        self.pc = handler & !1;
        Ok(())
    }

    /// Unstack the frame `value`, an `EXC_RETURN`, says where to find.
    fn leave<B: Bus>(&mut self, bus: &mut B, value: u32) -> Result<(), Trap> {
        let (to_thread, process_stack) = match value & 0xF {
            0x1 => (false, false),
            0x9 => (true, false),
            0xD => (true, true),
            _ => return Err(Trap::HardFault),
        };
        let frame = if process_stack { self.other_sp } else { self.r[SP] };
        let mut words = [0; 8];
        for (at, word) in words.iter_mut().enumerate() {
            *word = bus.read32(frame.wrapping_add(at as u32 * 4))?;
        }
        let [r0, r1, r2, r3, r12, lr, pc, xpsr] = words;
        let sp = frame.wrapping_add(32) | (xpsr >> 7 & 4);
        if process_stack {
            self.other_sp = sp;
        } else {
            self.r[SP] = sp;
        }
        self.set_mode(if to_thread { 0 } else { xpsr & 0x3F }, process_stack);
        [self.r[0], self.r[1], self.r[2], self.r[3]] = [r0, r1, r2, r3];
        self.r[12] = r12;
        self.r[LR] = lr;
        self.pc = pc & !1;
        self.set_apsr(xpsr);
        Ok(())
    }

    /// A branch that may change the instruction set or return from a handler:
    /// `BX`, `BLX` and `POP {pc}`.
    fn interworking_branch<B: Bus>(&mut self, bus: &mut B, target: u32) -> Result<(), Trap> {
        if self.ipsr != 0 && target >> 28 == 0xF {
            let number = self.ipsr;
            self.leave(bus, target)?;
            return Err(Trap::Returned(number));
        }
        // There is only Thumb.
        if target & 1 == 0 {
            return Err(Trap::HardFault);
        }
        self.pc = target & !1;
        Ok(())
    }

    #[inline]
    fn set_nz(&mut self, value: u32) {
        self.n = value >> 31 != 0;
        self.z = value == 0;
    }

    /// `x + y + carry` into the flags.
    #[inline]
    fn flags_of_sum(&mut self, x: u32, y: u32, carry: bool) -> u32 {
        let (result, carry, overflow) = add_with_carry(x, y, carry);
        self.set_nz(result);
        self.c = carry;
        self.v = overflow;
        result
    }

    fn passes(&self, condition: u32) -> bool {
        let holds = match condition >> 1 {
            0 => self.z,
            1 => self.c,
            2 => self.n,
            3 => self.v,
            4 => self.c && !self.z,
            5 => self.n == self.v,
            _ => !self.z && self.n == self.v,
        };
        holds != (condition & 1 != 0)
    }

    fn load<B: Bus>(bus: &mut B, address: u32, size: u32) -> Result<u32, Trap> {
        if address & (size - 1) != 0 {
            return Err(Trap::HardFault);
        }
        Ok(match size {
            1 => u32::from(bus.read8(address)?),
            2 => u32::from(bus.read16(address)?),
            _ => bus.read32(address)?,
        })
    }

    fn store<B: Bus>(bus: &mut B, address: u32, size: u32, value: u32) -> Result<(), Trap> {
        if address & (size - 1) != 0 {
            return Err(Trap::HardFault);
        }
        match size {
            1 => bus.write8(address, value as u8)?,
            2 => bus.write16(address, value as u16)?,
            _ => bus.write32(address, value)?,
        }
        Ok(())
    }

    /// Run the next instruction: what it cost in cycles, and what else it asks
    /// for.
    #[inline]
    pub fn step<B: Bus>(&mut self, bus: &mut B) -> (u32, Trap) {
        let at = self.pc;
        match self.execute(bus) {
            Ok(cycles) => (cycles, Trap::None),
            Err(trap) => {
                let cycles = match trap {
                    Trap::Wfi | Trap::Wfe => 2,
                    Trap::Sev => 1,
                    Trap::Returned(_) => RETURN_CYCLES,
                    Trap::HardFault | Trap::Bkpt => {
                        self.pc = at;
                        0
                    }
                    Trap::Svc | Trap::None => 0,
                };
                (cycles, trap)
            }
        }
    }

    #[inline]
    fn execute<B: Bus>(&mut self, bus: &mut B) -> Result<u32, Trap> {
        let at = self.pc;
        let op = u32::from(bus.fetch(at)?);
        self.pc = at.wrapping_add(2);
        // What the instruction reads as the program counter.
        let here = at.wrapping_add(4);
        let low = (op & 7) as usize;
        let mid = (op >> 3 & 7) as usize;
        let high = (op >> 8 & 7) as usize;
        let imm5 = op >> 6 & 31;
        let imm8 = op & 0xFF;
        match op >> 11 {
            // LSLS, LSRS, ASRS by an immediate.
            0b00000 => {
                let value = self.r[mid];
                if imm5 != 0 {
                    self.c = value >> (32 - imm5) & 1 != 0;
                }
                let result = value << imm5;
                self.r[low] = result;
                self.set_nz(result);
            }
            0b00001 => {
                let value = self.r[mid];
                let by = if imm5 == 0 { 32 } else { imm5 };
                self.c = value >> (by - 1) & 1 != 0;
                let result = value.checked_shr(by).unwrap_or(0);
                self.r[low] = result;
                self.set_nz(result);
            }
            0b00010 => {
                let value = self.r[mid] as i32;
                let by = if imm5 == 0 { 32 } else { imm5 };
                self.c = value >> (by - 1) & 1 != 0;
                let result = (value >> by.min(31)) as u32;
                self.r[low] = result;
                self.set_nz(result);
            }
            // ADDS and SUBS with a register or a small immediate.
            0b00011 => {
                let third = op >> 6 & 7;
                let operand = if op & 0x400 == 0 { self.r[third as usize] } else { third };
                let x = self.r[mid];
                self.r[low] = if op & 0x200 == 0 {
                    self.flags_of_sum(x, operand, false)
                } else {
                    self.flags_of_sum(x, !operand, true)
                };
            }
            // MOVS, CMP, ADDS and SUBS with an eight-bit immediate.
            0b00100 => {
                self.r[high] = imm8;
                self.set_nz(imm8);
            }
            0b00101 => {
                self.flags_of_sum(self.r[high], !imm8, true);
            }
            0b00110 => self.r[high] = self.flags_of_sum(self.r[high], imm8, false),
            0b00111 => self.r[high] = self.flags_of_sum(self.r[high], !imm8, true),
            0b01000 => {
                return if op & 0x400 == 0 {
                    self.data_processing(op)
                } else {
                    self.high_registers(bus, op, here)
                };
            }
            // LDR from a literal pool.
            0b01001 => {
                let address = (here & !3).wrapping_add(imm8 * 4);
                self.r[high] = Self::load(bus, address, 4)?;
                return Ok(transfer_cycles(address));
            }
            // Loads and stores with a register offset.
            0b01010 | 0b01011 => {
                let address = self.r[mid].wrapping_add(self.r[(op >> 6 & 7) as usize]);
                match op >> 9 & 7 {
                    0 => Self::store(bus, address, 4, self.r[low])?,
                    1 => Self::store(bus, address, 2, self.r[low])?,
                    2 => Self::store(bus, address, 1, self.r[low])?,
                    3 => self.r[low] = sign_extend(Self::load(bus, address, 1)?, 8),
                    4 => self.r[low] = Self::load(bus, address, 4)?,
                    5 => self.r[low] = Self::load(bus, address, 2)?,
                    6 => self.r[low] = Self::load(bus, address, 1)?,
                    _ => self.r[low] = sign_extend(Self::load(bus, address, 2)?, 16),
                }
                return Ok(transfer_cycles(address));
            }
            // Loads and stores with an immediate offset.
            0b01100..=0b10001 => {
                let size = match op >> 12 {
                    0b0110 => 4,
                    0b0111 => 1,
                    _ => 2,
                };
                let address = self.r[mid].wrapping_add(imm5 * size);
                if op & 0x800 == 0 {
                    Self::store(bus, address, size, self.r[low])?;
                } else {
                    self.r[low] = Self::load(bus, address, size)?;
                }
                return Ok(transfer_cycles(address));
            }
            // Loads and stores relative to the stack pointer.
            0b10010 => {
                let address = self.r[SP].wrapping_add(imm8 * 4);
                Self::store(bus, address, 4, self.r[high])?;
                return Ok(transfer_cycles(address));
            }
            0b10011 => {
                let address = self.r[SP].wrapping_add(imm8 * 4);
                self.r[high] = Self::load(bus, address, 4)?;
                return Ok(transfer_cycles(address));
            }
            // ADR, and ADD from the stack pointer.
            0b10100 => self.r[high] = (here & !3).wrapping_add(imm8 * 4),
            0b10101 => self.r[high] = self.r[SP].wrapping_add(imm8 * 4),
            0b10110 | 0b10111 => return self.miscellaneous(bus, op),
            // STMIA and LDMIA.
            0b11000 | 0b11001 => {
                let store = op & 0x800 == 0;
                if imm8 == 0 {
                    return Err(Trap::HardFault);
                }
                let mut address = self.r[high];
                for index in 0..8 {
                    if imm8 & 1 << index == 0 {
                        continue;
                    }
                    if store {
                        Self::store(bus, address, 4, self.r[index])?;
                    } else {
                        self.r[index] = Self::load(bus, address, 4)?;
                    }
                    address = address.wrapping_add(4);
                }
                // A load of the base register keeps what it loaded.
                if store || imm8 & 1 << high == 0 {
                    self.r[high] = address;
                }
                return Ok(1 + imm8.count_ones());
            }
            // Conditional branches, UDF and SVC.
            0b11010 | 0b11011 => {
                let condition = op >> 8 & 0xF;
                match condition {
                    14 => return Err(Trap::HardFault),
                    15 => return Err(Trap::Svc),
                    _ if self.passes(condition) => {
                        self.pc = here.wrapping_add(sign_extend(imm8 << 1, 9));
                        return Ok(2);
                    }
                    _ => {}
                }
            }
            0b11100 => {
                self.pc = here.wrapping_add(sign_extend((op & 0x7FF) << 1, 12));
                return Ok(2);
            }
            // The few 32-bit instructions ARMv6-M has.
            0b11110 => return self.wide(bus, op, at),
            _ => return Err(Trap::HardFault),
        }
        Ok(1)
    }

    /// The register to register operations on R0 to R7.
    #[inline]
    fn data_processing(&mut self, op: u32) -> Result<u32, Trap> {
        let d = (op & 7) as usize;
        let x = self.r[d];
        let y = self.r[(op >> 3 & 7) as usize];
        let by = y & 0xFF;
        let result = match op >> 6 & 0xF {
            0x0 => x & y,
            0x1 => x ^ y,
            // Shifts by a register: by nothing they keep the carry.
            0x2 => {
                if by != 0 {
                    self.c = by <= 32 && x >> (32 - by) & 1 != 0;
                }
                x.checked_shl(by).unwrap_or(0)
            }
            0x3 => {
                if by != 0 {
                    self.c = by <= 32 && x >> (by - 1) & 1 != 0;
                }
                x.checked_shr(by).unwrap_or(0)
            }
            0x4 => {
                if by != 0 {
                    self.c = (x as i32) >> (by - 1).min(31) & 1 != 0;
                }
                ((x as i32) >> by.min(31)) as u32
            }
            0x5 => {
                self.r[d] = self.flags_of_sum(x, y, self.c);
                return Ok(1);
            }
            0x6 => {
                self.r[d] = self.flags_of_sum(x, !y, self.c);
                return Ok(1);
            }
            0x7 => {
                let result = x.rotate_right(by % 32);
                if by != 0 {
                    self.c = result >> 31 != 0;
                }
                result
            }
            // TST sets the flags of an AND and keeps neither.
            0x8 => {
                self.set_nz(x & y);
                return Ok(1);
            }
            // RSBS from zero.
            0x9 => {
                self.r[d] = self.flags_of_sum(!y, 0, true);
                return Ok(1);
            }
            0xA => {
                self.flags_of_sum(x, !y, true);
                return Ok(1);
            }
            0xB => {
                self.flags_of_sum(x, y, false);
                return Ok(1);
            }
            0xC => x | y,
            0xD => x.wrapping_mul(y),
            0xE => x & !y,
            _ => !y,
        };
        self.r[d] = result;
        self.set_nz(result);
        Ok(1)
    }

    /// `ADD`, `CMP` and `MOV` on any register, and `BX` and `BLX`.
    fn high_registers<B: Bus>(&mut self, bus: &mut B, op: u32, here: u32) -> Result<u32, Trap> {
        let d = (op & 7 | op >> 4 & 8) as usize;
        let m = (op >> 3 & 0xF) as usize;
        let read = |cpu: &Self, index: usize| if index == PC { here } else { cpu.r[index] };
        let value = match op >> 8 & 3 {
            0 => read(self, d).wrapping_add(read(self, m)),
            1 => {
                let x = read(self, d);
                self.flags_of_sum(x, !read(self, m), true);
                return Ok(1);
            }
            2 => read(self, m),
            _ => {
                let target = read(self, m);
                if op & 0x80 != 0 {
                    // BLX stays in the same instruction set, or faults.
                    if target & 1 == 0 {
                        return Err(Trap::HardFault);
                    }
                    self.r[LR] = self.pc | 1;
                    self.pc = target & !1;
                } else {
                    self.interworking_branch(bus, target)?;
                }
                return Ok(2);
            }
        };
        self.set_register(d, value);
        Ok(if d == PC { 2 } else { 1 })
    }

    fn miscellaneous<B: Bus>(&mut self, bus: &mut B, op: u32) -> Result<u32, Trap> {
        let d = (op & 7) as usize;
        let m = (op >> 3 & 7) as usize;
        match op >> 8 & 0xF {
            // ADD and SUB of the stack pointer.
            0x0 => {
                let by = (op & 0x7F) * 4;
                self.r[SP] = if op & 0x80 == 0 {
                    self.r[SP].wrapping_add(by)
                } else {
                    self.r[SP].wrapping_sub(by)
                };
            }
            // SXTH, SXTB, UXTH, UXTB.
            0x2 => {
                let value = self.r[m];
                self.r[d] = match op >> 6 & 3 {
                    0 => sign_extend(value, 16),
                    1 => sign_extend(value, 8),
                    2 => value & 0xFFFF,
                    _ => value & 0xFF,
                };
            }
            // PUSH, with LR or without.
            0x4 | 0x5 => {
                let list = op & 0xFF | (op & 0x100) << 6;
                if list == 0 {
                    return Err(Trap::HardFault);
                }
                let count = list.count_ones();
                let base = self.r[SP].wrapping_sub(count * 4);
                let mut address = base;
                for index in 0..15 {
                    if list & 1 << index != 0 {
                        Self::store(bus, address, 4, self.r[index])?;
                        address = address.wrapping_add(4);
                    }
                }
                self.r[SP] = base;
                return Ok(1 + count);
            }
            // CPSIE i and CPSID i.
            0x6 if op & 0xFFEF == 0xB662 => {
                if !(self.unprivileged && self.ipsr == 0) {
                    self.primask = op & 0x10 != 0;
                }
            }
            // REV, REV16, REVSH.
            0xA => {
                let value = self.r[m];
                self.r[d] = match op >> 6 & 3 {
                    0 => value.swap_bytes(),
                    1 => value.swap_bytes().rotate_left(16),
                    3 => sign_extend(u32::from((value as u16).swap_bytes()), 16),
                    _ => return Err(Trap::HardFault),
                };
            }
            // POP, with PC or without.
            0xC | 0xD => {
                let list = op & 0xFF;
                let to_pc = op & 0x100 != 0;
                if list == 0 && !to_pc {
                    return Err(Trap::HardFault);
                }
                let mut address = self.r[SP];
                for index in 0..8 {
                    if list & 1 << index != 0 {
                        self.r[index] = Self::load(bus, address, 4)?;
                        address = address.wrapping_add(4);
                    }
                }
                if to_pc {
                    let target = Self::load(bus, address, 4)?;
                    // Out of the way before a return from a handler unstacks.
                    self.r[SP] = address.wrapping_add(4);
                    self.interworking_branch(bus, target)?;
                    return Ok(4 + list.count_ones());
                }
                self.r[SP] = address;
                return Ok(1 + list.count_ones());
            }
            0xE => return Err(Trap::Bkpt),
            // The hints. Those not listed do nothing.
            0xF if op & 0xF == 0 => match op >> 4 & 0xF {
                2 => return Err(Trap::Wfe),
                3 => return Err(Trap::Wfi),
                4 => return Err(Trap::Sev),
                _ => {}
            },
            _ => return Err(Trap::HardFault),
        }
        Ok(1)
    }

    /// `BL`, `MSR`, `MRS` and the barriers. `first` is the halfword at `at`.
    fn wide<B: Bus>(&mut self, bus: &mut B, first: u32, at: u32) -> Result<u32, Trap> {
        let second = u32::from(bus.fetch(at.wrapping_add(2))?);
        self.pc = at.wrapping_add(4);
        if second & 0xD000 == 0xD000 {
            let s = first >> 10 & 1;
            let i1 = !(second >> 13 ^ s) & 1;
            let i2 = !(second >> 11 ^ s) & 1;
            let offset = sign_extend(
                s << 24 | i1 << 23 | i2 << 22 | (first & 0x3FF) << 12 | (second & 0x7FF) << 1,
                25,
            );
            self.r[LR] = self.pc | 1;
            self.pc = self.pc.wrapping_add(offset);
            return Ok(3);
        }
        let privileged = !self.unprivileged || self.ipsr != 0;
        // MSR.
        if first & 0xFFF0 == 0xF380 && second & 0xFF00 == 0x8800 {
            let n = (first & 0xF) as usize;
            if n == SP || n == PC {
                return Err(Trap::HardFault);
            }
            let value = self.r[n];
            match second & 0xFF {
                0..=7 if second & 4 == 0 => self.set_apsr(value),
                0..=7 => {}
                8 | 9 if privileged => {
                    let value = value & !3;
                    if (second & 0xFF == 9) == self.on_process_stack() {
                        self.r[SP] = value;
                    } else {
                        self.other_sp = value;
                    }
                }
                16 if privileged => self.primask = value & 1 != 0,
                20 if privileged => {
                    self.unprivileged = value & 1 != 0;
                    // A handler is on the main stack whatever it writes.
                    if self.ipsr == 0 {
                        self.set_mode(0, value & 2 != 0);
                    }
                }
                _ => {}
            }
            return Ok(3);
        }
        // MRS.
        if first == 0xF3EF && second & 0xF000 == 0x8000 {
            let d = (second >> 8 & 0xF) as usize;
            if d == SP || d == PC {
                return Err(Trap::HardFault);
            }
            let which = second & 0xFF;
            self.r[d] = match which {
                0..=7 => {
                    let ipsr = if which & 1 != 0 { self.ipsr } else { 0 };
                    let apsr = if which & 4 == 0 { self.xpsr() & 0xF000_0000 } else { 0 };
                    ipsr | apsr
                }
                8 if privileged => self.main_stack(),
                9 if privileged => self.process_stack(),
                16 if privileged => u32::from(self.primask),
                20 => self.control(),
                _ => 0,
            };
            return Ok(3);
        }
        // DSB, DMB, ISB: one core in step with its memory has nothing to wait for.
        if first == 0xF3BF && matches!(second & 0xFFF0, 0x8F40 | 0x8F50 | 0x8F60) {
            return Ok(3);
        }
        Err(Trap::HardFault)
    }
}
