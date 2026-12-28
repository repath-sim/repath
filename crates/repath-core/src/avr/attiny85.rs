//! Tests of an ATtiny85 through its registers and its pins only. The addresses,
//! bits, pins and vectors here are written down again from the datasheet
//! (Atmel-2586), not taken from `chip.rs` or `machine/tiny.rs`.

use super::asm::*;
use super::chip::Attiny85;
use super::machine::{Machine, PinLevels, Stop, Watch, flash_words};

type Tiny = Machine<Attiny85>;

// I/O addresses, as `in`, `out`, `sbi` and `cbi` take them. The data space has
// them 0x20 higher.
const DTPS1: u16 = 0x23;
const DT1A: u16 = 0x25;
const PLLCSR: u16 = 0x27;
const OCR1B: u16 = 0x2B;
const GTCCR: u16 = 0x2C;
const OCR1C: u16 = 0x2D;
const OCR1A: u16 = 0x2E;
const TCNT1: u16 = 0x2F;
const TCCR1: u16 = 0x30;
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

/// How many of the next `cycles` each pin of port B is driven high.
fn high_times(m: &mut Tiny, cycles: u64) -> [u64; 5] {
    let watch = Watch { drive: 0x1F, pullup: 0 };
    let mut high = [0u64; 5];
    let (mut last, mut level) = (m.cycle, m.outputs().level);
    let end = last + cycles;
    while last < end {
        // The cycle the pin changed, not where the instruction under way ends.
        let now = match m.run(end, &watch) {
            Stop::Changed(at) => at,
            _ => m.cycle,
        }
        .min(end);
        for (pin, time) in high.iter_mut().enumerate() {
            *time += u64::from(level >> pin & 1) * (now - last);
        }
        (last, level) = (now, m.outputs().level);
    }
    high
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
    // Ten periods of 256: 65 and 193 counts of each high.
    let high = high_times(&mut m, 2560);
    assert_eq!(high[..2], [650, 1930]);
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

// ---------------------------------------------------------------------------
// Timer1
// ---------------------------------------------------------------------------

/// `ldi` and `out` for each, and then a jump to itself.
fn program(writes: &[(u16, u8)]) -> Tiny {
    let mut words: Vec<u16> = writes.iter().flat_map(|&(at, v)| set(at, v)).collect();
    words.push(idle());
    tiny(&words)
}

/// The byte at an I/O address, read once the program has run for `cycles`.
fn io(mut m: Tiny, cycles: u64, address: u16) -> u8 {
    run(&mut m, cycles);
    m.into_data()[usize::from(address) + 0x20]
}

#[test]
fn timer1_has_a_prescaler_to_16384() {
    for (select, divide) in [(1, 1), (3, 4), (8, 128), (15, 16_384)] {
        let mut m = program(&[(TCCR1, select)]);
        run(&mut m, 100_000);
        // Started by the `out` at cycle 1: the edges before it do not count.
        let expected = ((m.cycle / divide - 1 / divide) % 256) as u8;
        assert_eq!(m.into_data()[usize::from(TCNT1) + 0x20], expected, "CS1 {select}");
    }
}

#[test]
fn ocr1c_clears_the_counter_under_ctc1_and_that_is_no_overflow() {
    let setup = [(OCR1C, 9), (OCR1A, 5), (TCCR1, 0x81)];
    for cycles in [100, 101, 1000, 1001] {
        assert!(io(program(&setup), cycles, TCNT1) < 10);
    }
    assert_eq!(io(program(&setup), 1000, TIFR), 1 << 6 | 1 << 5, "OCF1A, and OCF1B at 0");
}

#[test]
fn timer1s_matches_and_overflow_have_vectors_3_4_and_9() {
    for (mask, taken) in [(1 << 6, 3), (1 << 2, 4), (1 << 5, 9)] {
        let mut main = set(OCR1A, 100).to_vec();
        main.extend(set(OCR1B, 50));
        main.extend(set(TIMSK, mask));
        main.extend(set(TCCR1, 0x01));
        main.push(sei());
        let mut m = vectored(&main);
        run(&mut m, 400);
        assert_eq!(vector(&m), taken, "TIMSK {mask:#04x}");
    }
}

#[test]
fn timer1s_compare_a_comes_before_timer0s_overflow() {
    let mut main = set(OCR1A, 10).to_vec();
    main.extend(set(TCCR0B, 0x01));
    main.extend(set(TCCR1, 0x01));
    main.extend([ldi(18, 200), dec(18), brne(-2)]);
    main.extend(set(TIMSK, 1 << 6 | 1 << 1));
    main.push(sei());
    let mut m = vectored(&main);
    run(&mut m, 1000);
    assert_eq!(vector(&m), 3);
}

#[test]
fn each_timer_clears_its_own_flags_in_the_tifr_they_share() {
    // Every flag of both, then both stopped. TIFR is at I/O 0x38, past the 0x1F
    // that SBI and CBI reach, so a store is all that can clear one.
    let mut words = Vec::new();
    for (at, v) in [(OCR0A, 1), (OCR0B, 2), (OCR1A, 3), (OCR1B, 4), (TCCR0B, 1), (TCCR1, 1)] {
        words.extend(set(at, v));
    }
    words.extend([ldi(18, 200), dec(18), brne(-2)]);
    words.extend(set(TCCR0B, 0));
    words.extend(set(TCCR1, 0));
    words.push(in_(20, TIFR));
    // TOV1, then TOV0 by `sts`, then OCF0A, OCF1B.
    words.extend(set(TIFR, 1 << 2));
    words.push(in_(21, TIFR));
    words.push(ldi(16, 1 << 1));
    words.extend(sts(TIFR + 0x20, 16));
    words.push(in_(22, TIFR));
    words.extend(set(TIFR, 1 << 4));
    words.push(in_(23, TIFR));
    words.extend(set(TIFR, 1 << 5));
    words.push(in_(24, TIFR));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 1000);
    assert_eq!(m.into_data()[20..25], [0x7E, 0x7A, 0x78, 0x68, 0x48]);
}

/// Both channels in PWM with their complements, a period of 200 clocks.
fn pwm(ocr1a: u8, ocr1b: u8, more: &[(u16, u8)]) -> Tiny {
    let mut writes = vec![(DDRB, 0x1B), (OCR1C, 199), (OCR1A, ocr1a), (OCR1B, ocr1b)];
    writes.extend_from_slice(more);
    writes.extend([(GTCCR, 0x50), (TCCR1, 0x51)]);
    program(&writes)
}

#[test]
fn oc1a_and_oc1b_are_pb1_and_pb4_and_their_complements_pb0_and_pb3() {
    let mut m = pwm(49, 149, &[]);
    run(&mut m, 500);
    // PB0 to PB4 over ten periods.
    assert_eq!(high_times(&mut m, 2000), [1500, 500, 0, 500, 1500]);
}

#[test]
fn a_compare_of_zero_or_of_ocr1c_holds_the_output() {
    let mut m = pwm(0, 199, &[]);
    run(&mut m, 500);
    assert_eq!(high_times(&mut m, 2000), [2000, 0, 0, 0, 2000]);
}

#[test]
fn com1x_of_2_leaves_the_complement_to_the_port() {
    let mut m = program(&[(DDRB, 0x03), (OCR1C, 199), (OCR1A, 49), (TCCR1, 0x61)]);
    run(&mut m, 500);
    assert_eq!(high_times(&mut m, 2000)[..2], [0, 500]);
    // And of 3 inverts it.
    let mut inverted = program(&[(DDRB, 0x03), (OCR1C, 199), (OCR1A, 49), (TCCR1, 0x71)]);
    run(&mut inverted, 500);
    assert_eq!(high_times(&mut inverted, 2000)[..2], [0, 1500]);
}

#[test]
fn a_dead_time_delays_each_outputs_rise() {
    // DT1AH of 4 and DT1AL of 2 clocks, of the source and of an eighth of it.
    // Over ten periods PB0, the complement, is high for 1500 cycles without it,
    // and PB1 for 500.
    for (prescaler, high) in [(0, [1480, 460]), (3, [1340, 180])] {
        let mut m = pwm(49, 149, &[(DT1A, 0x42), (DTPS1, prescaler)]);
        run(&mut m, 500);
        assert_eq!(high_times(&mut m, 2000)[..2], high, "DTPS1 {prescaler}");
    }
}

#[test]
fn foc1a_toggles_pb1_and_reads_as_zero() {
    let mut words = set(DDRB, 0x02).to_vec();
    words.extend(set(TCCR1, 0x10));
    words.extend(set(GTCCR, 0x04));
    words.push(in_(20, GTCCR));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 40);
    assert_eq!(m.outputs().level, 0x02);
    assert_eq!(m.into_data()[20], 0);
}

#[test]
fn pb1_carries_either_timers_output() {
    // OC0B set by its strobe, OC1A cleared and connected.
    let m = &mut program(&[(DDRB, 0x02), (TCCR1, 0x20), (TCCR0A, 0x30), (TCCR0B, 0x40)]);
    run(m, 40);
    assert_eq!(m.outputs().level, 0x02);
}

#[test]
fn pck_is_taken_only_with_the_pll_on_which_locks_in_100_us() {
    // 800 cycles of 8 MHz.
    assert_eq!(io(program(&[(PLLCSR, 0x04)]), 2000, PLLCSR), 0x00);
    assert_eq!(io(program(&[(PLLCSR, 0x02)]), 700, PLLCSR), 0x02);
    assert_eq!(io(program(&[(PLLCSR, 0x02)]), 900, PLLCSR), 0x03);
    assert_eq!(io(program(&[(PLLCSR, 0x02), (PLLCSR, 0x06)]), 900, PLLCSR), 0x07);
}

#[test]
fn clocked_by_the_pll_timer1_runs_eight_to_a_cycle_of_8_mhz() {
    let mut m = program(&[
        (DDRB, 0x02),
        (OCR1C, 255),
        (OCR1A, 127),
        (PLLCSR, 0x02),
        (PLLCSR, 0x06),
        (TCCR1, 0x61),
    ]);
    run(&mut m, 500);
    // A period of 256 clocks is 32 cycles, half of them high.
    assert_eq!(high_times(&mut m, 3200)[1], 1600);
}

#[test]
fn at_16_5_mhz_the_pll_is_on_from_reset_and_runs_at_66_mhz() {
    let words: Vec<u16> = [(DDRB, 0x02), (OCR1C, 255), (OCR1A, 63), (PLLCSR, 0x06), (TCCR1, 0x61)]
        .iter()
        .flat_map(|&(at, v)| set(at, v))
        .chain([in_(20, PLLCSR), idle()])
        .collect();
    let image: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
    let mut m = Tiny::new(flash_words::<Attiny85>(&image), 0, 16.5e6);
    run(&mut m, 500);
    // 256 clocks of 66 MHz are 64 cycles, a quarter of them high.
    assert_eq!(high_times(&mut m, 6400)[1], 1600);
    assert_eq!(m.into_data()[20], 0x07);
}

#[test]
fn a_long_run_nobody_looks_at_counts_the_same() {
    let mut m = program(&[(OCR1A, 7), (TCCR1, 0x01)]);
    run(&mut m, 30_000_000);
    // Started by the second `out`, at cycle 3.
    let expected = ((m.cycle - 3) % 256) as u8;
    let data = m.into_data();
    assert_eq!(data[usize::from(TCNT1) + 0x20], expected);
    assert_eq!(data[usize::from(TIFR) + 0x20], 1 << 6 | 1 << 5 | 1 << 2);
}
