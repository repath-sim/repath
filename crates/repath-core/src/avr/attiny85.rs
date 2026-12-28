//! Tests of an ATtiny85 through its registers and its pins only. The addresses,
//! bits, pins and vectors here are written down again from the datasheet
//! (Atmel-2586), not taken from `chip.rs` or `machine/tiny.rs`.

use super::asm::*;
use super::chip::Attiny85;
use super::machine::{Machine, PinLevels, Stop, Watch, flash_words};

type Tiny = Machine<Attiny85>;

// I/O addresses, as `in`, `out`, `sbi` and `cbi` take them. The data space has
// them 0x20 higher.
const DIDR0: u16 = 0x14;
const PCMSK: u16 = 0x15;
const PINB: u16 = 0x16;
const DDRB: u16 = 0x17;
const PORTB: u16 = 0x18;
const EECR: u16 = 0x1C;
const EEDR: u16 = 0x1D;
const EEARL: u16 = 0x1E;
const EEARH: u16 = 0x1F;
const WDTCR: u16 = 0x21;
const OCR0B: u16 = 0x28;
const OCR0A: u16 = 0x29;
const TCCR0A: u16 = 0x2A;
const TCNT0: u16 = 0x32;
const TCCR0B: u16 = 0x33;
const MCUSR: u16 = 0x34;
const MCUCR: u16 = 0x35;
const TIFR: u16 = 0x38;
const TIMSK: u16 = 0x39;
const GIMSK: u16 = 0x3B;
const SPL: u16 = 0x3D;
const SPH: u16 = 0x3E;

const RAMEND: u16 = 0x25F;
/// Where the programs with a vector table start.
const MAIN: usize = 16;

fn tiny(words: &[u16]) -> Tiny {
    let image: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
    Tiny::new(flash_words::<Attiny85>(&image), 0, 8e6)
}

/// A program at [`MAIN`] behind a vector table whose entries each jump to
/// themselves: where the program counter stays says which was taken.
fn vectored(main: &[u16]) -> Tiny {
    let mut words = vec![idle(); MAIN];
    words[0] = rjmp(MAIN as i16 - 1);
    words.extend_from_slice(main);
    words.push(idle());
    tiny(&words)
}

/// `ldi r16, value` and `out address, r16`.
fn set(address: u16, value: u8) -> [u16; 2] {
    [ldi(16, value), out(address, 16)]
}

fn run(m: &mut Tiny, cycles: u64) {
    let all = Watch { drive: !0, pullup: !0 };
    let limit = m.cycle + cycles;
    while m.cycle < limit {
        if let Stop::Idle | Stop::Fault(_) = m.run(limit, &all) {
            break;
        }
    }
}

/// The word address of the vector the program is in, having taken it.
fn vector(m: &Tiny) -> u32 {
    let (pc, sp, _) = m.registers();
    assert_eq!(sp, RAMEND - 2, "one interrupt, of two bytes: {m:?}");
    pc
}

fn low(m: &mut Tiny, pins: u32) {
    m.set_inputs(PinLevels { high: !pins & 0x1F, floating: 0 }, m.cycle);
}

#[test]
fn the_stack_starts_at_the_end_of_512_bytes_of_sram() {
    let mut m = tiny(&[idle()]);
    assert_eq!(m.registers().1, RAMEND);
    // ldi r16, 0x02 / out SPH, r16 / ldi r16, 0x34 / out SPL, r16
    let mut moved = tiny(&[set(SPH, 0xFE), set(SPL, 0x34)].concat());
    run(&mut moved, 4);
    assert_eq!(moved.registers().1, 0x0234, "SPH has SP9 and SP8 only");
    run(&mut m, 4);
}

#[test]
fn sram_starts_at_0x60_where_the_others_have_registers() {
    // ldi r16, 0x5A / sts 0x60, r16 / sts 0x25F, r16 / lds r17, 0x60
    let mut words = vec![ldi(16, 0x5A)];
    words.extend(sts(0x60, 16));
    words.extend(sts(RAMEND, 16));
    words.extend(lds(17, 0x60));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 20);
    let data = m.into_data();
    assert_eq!((data[0x60], data[usize::from(RAMEND)], data[17]), (0x5A, 0x5A, 0x5A));
    assert_eq!(data.len(), usize::from(RAMEND) + 1);
}

#[test]
fn port_b_drives_toggles_and_pulls_up() {
    let mut words = set(DDRB, 0x03).to_vec();
    words.extend(set(PORTB, 0x09));
    words.push(sbi(PINB, 1));
    words.push(in_(17, PINB));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 40);
    let out = m.outputs();
    assert_eq!((out.driven, out.level, out.pullup), (0x03, 0x03, 0x08));
    // PB0 and PB1 as driven, PB3 by its pull-up, the rest floating low.
    assert_eq!(m.into_data()[17], 0x0B);
}

#[test]
fn pud_in_mcucr_turns_the_pull_ups_off() {
    let mut words = set(PORTB, 0x08).to_vec();
    words.extend(set(MCUCR, 0x40));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 20);
    assert_eq!(m.outputs().pullup, 0);
}

#[test]
fn there_is_no_pb5_and_didr0_reads_its_pins_as_zero() {
    let mut words = set(DIDR0, 1 << 2).to_vec();
    words.push(in_(17, PINB));
    words.push(idle());
    let mut m = tiny(&words);
    m.set_inputs(PinLevels { high: 0x3F, floating: 0 }, 0);
    run(&mut m, 20);
    // PB0 to PB4 high, PB2's input buffer off, and no sixth pin.
    assert_eq!(m.into_data()[17], 0x1B);
}

#[test]
fn it_has_no_mul_and_no_jmp_or_call() {
    let [jump, target] = jmp(0);
    let [called, _] = call(0);
    for op in [mul_(16, 17), muls(16, 17), fmul(16, 17), jump, called] {
        let mut m = tiny(&[op, target, idle()]);
        run(&mut m, 20);
        assert_eq!(m.fault().map(|f| (f.pc, f.opcode)), Some((0, op)), "{op:#06x}");
    }
    let mut m = tiny(&[movw(2, 16), idle()]);
    run(&mut m, 20);
    assert_eq!(m.fault(), None);
}

#[test]
fn int0_is_pb2_and_takes_vector_1() {
    // ISC01: the falling edge.
    let mut main = set(MCUCR, 0x02).to_vec();
    main.extend(set(GIMSK, 0x40));
    main.push(sei());
    let mut m = vectored(&main);
    m.set_inputs(PinLevels { high: 0x1F, floating: 0 }, 0);
    run(&mut m, 40);
    assert_eq!(m.registers().1, RAMEND);
    low(&mut m, 1 << 2);
    run(&mut m, 40);
    assert_eq!(vector(&m), 1);
}

#[test]
fn a_pin_change_named_in_pcmsk_takes_vector_2() {
    let mut main = set(PCMSK, 1 << 3).to_vec();
    main.extend(set(GIMSK, 0x20));
    main.push(sei());
    let mut m = vectored(&main);
    m.set_inputs(PinLevels { high: 0x1F, floating: 0 }, 0);
    run(&mut m, 40);
    low(&mut m, 1 << 4);
    run(&mut m, 40);
    assert_eq!(m.registers().1, RAMEND, "PB4 is not in the mask");
    low(&mut m, 1 << 3 | 1 << 4);
    run(&mut m, 40);
    assert_eq!(vector(&m), 2);
}

/// Timer0 counting at the clock, with `mask` in TIMSK and interrupts on.
fn counting(mask: u8, compare_a: u8, compare_b: u8) -> Tiny {
    let mut main = set(OCR0A, compare_a).to_vec();
    main.extend(set(OCR0B, compare_b));
    main.extend(set(TIMSK, mask));
    main.extend(set(TCCR0B, 0x01));
    main.push(sei());
    vectored(&main)
}

#[test]
fn timer0s_overflow_and_compares_have_vectors_5_10_and_11() {
    for (mask, taken) in [(1 << 1, 5), (1 << 4, 10), (1 << 3, 11)] {
        let mut m = counting(mask, 100, 50);
        run(&mut m, 400);
        assert_eq!(vector(&m), taken, "TIMSK {mask:#04x}");
    }
}

#[test]
fn tifr_has_timer0s_flags_at_bits_1_3_and_4_and_clears_them_with_a_one() {
    let mut words = set(OCR0A, 20).to_vec();
    words.extend(set(OCR0B, 30));
    words.extend(set(TCCR0B, 0x01));
    // ldi r18, 100 / dec r18 / brne .-2: past all three flags.
    words.extend([ldi(18, 100), dec(18), brne(-2)]);
    words.push(in_(20, TIFR));
    words.extend(set(TIFR, 1 << 4));
    words.push(in_(21, TIFR));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 400);
    let data = m.into_data();
    assert_eq!(data[20], 1 << 4 | 1 << 3 | 1 << 1);
    assert_eq!(data[21], 1 << 3 | 1 << 1);
}

#[test]
fn timer0_counts_and_is_read_back_at_its_address() {
    let mut words = set(TCNT0, 7).to_vec();
    words.push(in_(20, TCNT0));
    words.push(in_(21, TCCR0B));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 20);
    let data = m.into_data();
    assert_eq!((data[20], data[21]), (7, 0));
}

#[test]
fn oc0a_is_pb0_and_oc0b_is_pb1() {
    // Fast PWM, both set at BOTTOM and cleared on their match.
    let mut words = set(DDRB, 0x03).to_vec();
    words.extend(set(OCR0A, 64));
    words.extend(set(OCR0B, 192));
    words.extend(set(TCCR0A, 0xA3));
    words.extend(set(TCCR0B, 0x01));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 512);
    let watch = Watch { drive: 0x03, pullup: 0 };
    let mut high = [0u64; 2];
    let start = m.cycle;
    let (mut last, mut level) = (start, m.outputs().level);
    while last < start + 2560 {
        // The cycle the pin changed, not where the instruction under way ends.
        let now = match m.run(start + 2560, &watch) {
            Stop::Changed(at) => at,
            _ => m.cycle,
        }
        .min(start + 2560);
        for (pin, time) in high.iter_mut().enumerate() {
            *time += u64::from(level >> pin & 1) * (now - last);
        }
        (last, level) = (now, m.outputs().level);
    }
    // Ten periods of 256: 65 and 193 counts of each high.
    assert_eq!(high, [650, 1930]);
}

#[test]
fn the_eeprom_is_512_bytes_and_says_when_it_is_ready_on_vector_6() {
    // Write 0xA5 to the last byte: EEMPE, then EEPE.
    let mut main = set(EEARH, 0xFF).to_vec();
    main.extend(set(EEARL, 0xFF));
    main.extend(set(EEDR, 0xA5));
    main.push(sbi(EECR, 2));
    main.push(sbi(EECR, 1));
    // EERIE, which asks for as long as no write is going on.
    main.push(sbi(EECR, 3));
    main.push(sei());
    let mut m = vectored(&main);
    run(&mut m, 40);
    assert_eq!(m.registers().1, RAMEND, "the write is still going on");
    run(&mut m, 40_000);
    assert_eq!(vector(&m), 6);
    let cells = m.eeprom();
    assert_eq!((cells.len(), cells[511], cells[255]), (512, 0xA5, 0xFF));
}

#[test]
fn sleep_takes_mcucrs_enable_bit() {
    let mut awake = tiny(&[sleep(), ldi(17, 1), idle()]);
    run(&mut awake, 20);
    assert_eq!(awake.into_data()[17], 1);
    let mut words = set(MCUCR, 0x20).to_vec();
    words.extend([sleep(), ldi(17, 1), idle()]);
    let mut asleep = tiny(&words);
    run(&mut asleep, 20);
    assert_eq!(asleep.into_data()[17], 0);
}

#[test]
fn the_watchdog_interrupts_on_vector_12() {
    // WDIE at 16 ms: 128000 cycles of this 8 MHz clock.
    let mut main = set(WDTCR, 0x40).to_vec();
    main.push(sei());
    let mut m = vectored(&main);
    run(&mut m, 120_000);
    assert_eq!(m.registers().1, RAMEND);
    run(&mut m, 20_000);
    assert_eq!(vector(&m), 12);
}

#[test]
fn a_watchdog_reset_leaves_wdrf_in_mcusr() {
    // The program says which reset it is in: MCUSR into PORTB, then WDE at 16 ms.
    let mut words = vec![in_(17, MCUSR), out(DDRB, 17)];
    words.extend(set(WDTCR, 0x08));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 20);
    assert_eq!(m.outputs().driven, 0x01, "PORF");
    run(&mut m, 200_000);
    assert_eq!(m.outputs().driven, 0x09, "PORF and WDRF");
}
