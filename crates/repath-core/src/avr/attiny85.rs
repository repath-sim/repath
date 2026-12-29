//! Tests of an ATtiny85 through its registers and its pins only. The addresses,
//! bits, pins and vectors here are written down again from the datasheet
//! (Atmel-2586), not taken from `chip.rs` or `machine/tiny.rs`.

use super::adc::{AnalogLevels, CHANNELS};
use super::asm::*;
use super::chip::Attiny85;
use super::machine::{Machine, Peripheral, PinLevels, Stop, Watch, flash_words};
use crate::i2c::lcd::LcdModule;
use crate::i2c::{Bus, Target};

type Tiny = Machine<Attiny85>;

// I/O addresses, as `in`, `out`, `sbi` and `cbi` take them. The data space has
// them 0x20 higher.
const ADCSRB: u16 = 0x03;
const ADCL: u16 = 0x04;
const ADCH: u16 = 0x05;
const ADCSRA: u16 = 0x06;
const ADMUX: u16 = 0x07;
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
        let said = m.fault().map(|f| f.to_string()).unwrap_or_default();
        assert!(said.ends_with("built for a larger AVR"), "{said}");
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
fn sbi_on_adcsra_leaves_a_waiting_flag_alone() {
    // Datasheet, I/O memory: SBI and CBI "will only operate on the specified
    // bit, and can therefore be used on registers containing such Status
    // Flags". ADCSRA is at I/O 0x06 here, within their reach.
    let mut words = set(ADCSRA, 0x87).to_vec(); // ADEN
    words.extend([sbi(ADCSRA, 6), sbic(ADCSRA, 6), rjmp(-2)]); // wait for ADSC
    words.extend([sbi(ADCSRA, 3), idle()]); // ADIE, with ADIF up
    let mut m = tiny(&words);
    run_converting(&mut m, 10_000);
    assert_eq!(m.into_data()[0x26] & 0x18, 0x18, "ADIF and ADIE");
}

#[test]
fn power_down_stops_timer0_and_idle_does_not() {
    // MCUCR's SE, then SM1:0: 00 idle, 10 power-down.
    for (mcucr, woke) in [(0x20, true), (0x30, false)] {
        let mut main = set(TIMSK, 0x02).to_vec();
        main.extend(set(TCCR0B, 0x01));
        main.extend(set(MCUCR, mcucr));
        main.extend([sei(), sleep()]);
        let mut m = vectored(&main);
        run(&mut m, 2_000);
        // Vector 5 is Timer0's overflow, and it jumps to itself.
        assert_eq!(m.registers().0 == 5, woke, "MCUCR {mcucr:#x}");
    }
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

// ---------------------------------------------------------------------------
// The converter
// ---------------------------------------------------------------------------

/// ADC0 to ADC3 at these volts, PB0 as AREF at 3 V and a supply of 5 V.
fn levels() -> AnalogLevels {
    let mut channels = [0.0; CHANNELS];
    channels[..4].copy_from_slice(&[0.5, 1.0, 2.0, 1.9]);
    AnalogLevels { channels, aref: 3.0, avcc: 5.0, agnd: 0.0 }
}

/// Run for `cycles`, giving every conversion [`levels`].
fn run_converting(m: &mut Tiny, cycles: u64) {
    let all = Watch { drive: !0, pullup: !0 };
    let limit = m.cycle + cycles;
    while m.cycle < limit {
        match m.run(limit, &all) {
            Stop::Sample(_) => m.give_adc_levels(levels()),
            Stop::Idle | Stop::Fault(_) => break,
            _ => {}
        }
    }
}

/// One conversion with ADMUX and ADCSRB at these, the program waiting on ADSC.
fn conversion(admux: u8, adcsrb: u8) -> u16 {
    let mut words = set(ADMUX, admux).to_vec();
    words.extend(set(ADCSRB, adcsrb));
    // ADEN, ADSC and a prescaler of 64.
    words.extend(set(ADCSRA, 0xC6));
    words.extend([sbic(ADCSRA, 6), rjmp(-2), in_(20, ADCL), in_(21, ADCH), idle()]);
    let mut m = tiny(&words);
    run_converting(&mut m, 4000);
    let data = m.into_data();
    u16::from_le_bytes([data[20], data[21]])
}

#[test]
fn a_conversion_reads_its_input_against_each_reference() {
    // ADC1 against the supply, ADC2 against AREF, ADC0 against 1.1 V and ADC2
    // against 2.56 V: vin * 1024 / vref, truncated.
    for (admux, code) in [(0x01, 204), (0x42, 682), (0x80, 465), (0x92, 800), (0x0C, 225)] {
        assert_eq!(conversion(admux, 0), code, "ADMUX {admux:#04x}");
    }
}

#[test]
fn a_pair_is_measured_at_1x_and_20x_one_sided_or_two() {
    // ADC2 - ADC3 is 0.1 V, and ADC0 - ADC1 is -0.5 V.
    assert_eq!(conversion(0x06, 0x00), 20);
    assert_eq!(conversion(0x07, 0x00), 409);
    assert_eq!(conversion(0x0A, 0x00), 0);
    // IPR turns the pair round.
    assert_eq!(conversion(0x06, 0x20), 0);
    assert_eq!(conversion(0x0A, 0x20), 102);
    // BIN: two's complement, vin * 512 / vref, in ten bits.
    assert_eq!(conversion(0x06, 0x80), 10);
    assert_eq!(conversion(0x0A, 0x80), 0x400 - 52);
    // A pair of one pin is its offset, which there is none of.
    assert_eq!(conversion(0x05, 0x00), 0);
}

#[test]
fn the_converter_interrupts_on_vector_8() {
    let mut main = set(ADCSRA, 0xCE).to_vec();
    main.push(sei());
    let mut m = vectored(&main);
    // The first conversion after ADEN is 25 clocks of 64.
    run_converting(&mut m, 1500);
    assert_eq!(m.registers().1, RAMEND);
    run_converting(&mut m, 300);
    assert_eq!(vector(&m), 8);
}

#[test]
fn the_temperature_sensor_and_the_comparator_are_said_to_be_missing() {
    let mut m = program(&[(ADMUX, 0x8F), (ADCSRA, 0xC6)]);
    run_converting(&mut m, 4000);
    assert_eq!(m.notices.iter().map(|n| n.1).collect::<Vec<_>>(), [Peripheral::Thermometer]);
    let mut comparator = tiny(&[in_(20, 0x08), idle()]);
    run(&mut comparator, 20);
    assert_eq!(
        comparator.notices.iter().map(|n| n.1).collect::<Vec<_>>(),
        [Peripheral::Comparator]
    );
}

// The USI. Its registers from the datasheet, chapter 15.
const USICR: u16 = 0x0D;
const USISR: u16 = 0x0E;
const USIDR: u16 = 0x0F;
const USIBR: u16 = 0x10;
/// USIWM0: three-wire mode, and USIWM1: two-wire.
const THREE_WIRE: u8 = 0x10;
const TWO_WIRE: u8 = 0x20;
/// USICS1, the clock from USCK; then USICLK and USITC.
const EXTERNAL: u8 = 0x08;
const USICLK: u8 = 0x02;
const USITC: u8 = 0x01;

fn register(m: &mut Tiny, address: u16) -> u8 {
    m.read(address + 0x20)
}

fn assign(m: &mut Tiny, address: u16, value: u8) {
    m.write(address + 0x20, value);
}

/// What the chip pulls low of port B.
fn pulled(m: &Tiny) -> u32 {
    let out = m.outputs();
    out.driven & !out.level
}

/// Run an instruction at a time with what `net` makes of the pins' levels
/// given back to them.
fn wired(m: &mut Tiny, cycles: u64, net: impl Fn(&Tiny) -> PinLevels<u32>) {
    let end = m.cycle + cycles;
    while m.cycle < end {
        let before = m.cycle;
        m.set_inputs(net(m), m.cycle);
        run(m, 1);
        if m.cycle == before {
            break;
        }
    }
    m.set_inputs(net(m), m.cycle);
}

/// PB0 and PB2 on a net with pull-ups, each low only while somebody pulls it:
/// the chip, or whoever holds the lines in `outside`.
fn bus(outside: u32) -> impl Fn(&Tiny) -> PinLevels<u32> {
    move |m| PinLevels { high: !(pulled(m) | outside) & 0x1F, floating: 0 }
}

/// The strobes of USICLK shift DI in and DO out, and count.
#[test]
fn a_software_strobe_shifts_the_data_register_and_counts() {
    // PB1 is DO; PB0 is left an input with its pull-up, so ones are shifted in.
    let mut words = set(DDRB, 0x02).to_vec();
    words.extend(set(PORTB, 0x01));
    words.extend(set(USICR, THREE_WIRE));
    words.extend(set(USIDR, 0xA5));
    let strobe = set(USICR, THREE_WIRE | USICLK);
    for n in 0..16 {
        words.extend(strobe);
        if n == 3 {
            words.extend([in_(17, USIDR), in_(18, USISR), in_(19, PINB)]);
        }
    }
    words.extend([in_(20, USISR), in_(21, USIBR), in_(22, USICR), idle()]);
    let mut m = tiny(&words);
    run(&mut m, 100);
    let data = m.into_data();
    // Four strobes: 0x5F, a count of 4, and DO with the MSB, now a zero.
    assert_eq!(data[17..20], [0x5F, 0x04, 0x01]);
    // Sixteen: USIOIF and nothing else, the byte in USIBR, USICLK reads zero.
    assert_eq!(data[20..23], [0x40, 0xFF, THREE_WIRE]);
}

#[test]
fn clkpr_divides_the_clock() {
    const CLKPR: u16 = 0x26;
    let mut m = program(&[(CLKPR, 0x80), (CLKPR, 0x03)]);
    run(&mut m, 20);
    assert_eq!(m.clock.hz(), 1e6);
    assert!(m.notices.is_empty(), "{:?}", m.notices);
    assert_eq!(register(&mut m, CLKPR), 0x03);
}

/// Set to 1 MHz, the chip is one with CKDIV8: CLKPR reads 8, on 8 MHz.
#[test]
fn a_tiny_at_1_mhz_starts_with_clkpr_at_eight() {
    const CLKPR: u16 = 0x26;
    let words: Vec<u16> = [set(CLKPR, 0x80), set(CLKPR, 0x00)].concat();
    let image: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
    let mut m = Tiny::new(flash_words::<Attiny85>(&image), 0, 1e6);
    assert_eq!((m.clock.hz(), register(&mut m, CLKPR)), (1e6, 3));
    run(&mut m, 4);
    assert_eq!(m.clock.hz(), 8e6);
}

/// Timer1 on the PLL counts at the PLL's rate whatever divides the CPU's clock.
#[test]
fn timer1_on_the_pll_keeps_its_pace_when_the_clock_is_divided() {
    const CLKPR: u16 = 0x26;
    let count = |divide: u8, until: f64| {
        // PCK to Timer1, divided by 256: a count every 4 us.
        let mut words: Vec<u16> = [set(PLLCSR, 0x06), set(TCCR1, 0x09)].concat();
        words.extend([ldi(24, 0xE8), ldi(25, 0x03), sbiw(24, 1), brne(-2)]);
        words.extend([set(CLKPR, 0x80), set(CLKPR, divide)].concat());
        words.push(idle());
        let image: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
        let mut m = Tiny::new(flash_words::<Attiny85>(&image), 0, 16e6);
        run(&mut m, 4_100);
        let left = m.clock.cycle_at(until) - m.cycle;
        run(&mut m, left);
        register(&mut m, TCNT1)
    };
    // 1.5 ms is 375 counts, with the clock divided for the last five sixths.
    let (whole, eighth) = (count(0, 1.5e-3), count(3, 1.5e-3));
    assert!(whole.abs_diff(eighth) <= 1, "{whole} {eighth}");
}

/// The datasheet's SPI master (15.3.2), with DO wired to DI, sampling on the
/// rising edge and on the falling one.
#[test]
fn a_three_wire_master_gets_back_what_it_sends_with_do_wired_to_di() {
    for edge in [0, 0x04] {
        let go = THREE_WIRE | EXTERNAL | edge | USICLK | USITC;
        let mut words = set(DDRB, 0x06).to_vec();
        words.extend(set(USIDR, 0xC5));
        words.extend(set(USISR, 0x40));
        // The mode first, so that DO is on the wire before the first edge.
        words.extend(set(USICR, go & !USITC));
        words.push(ldi(16, go));
        // out USICR, r16 / sbis USISR, USIOIF / rjmp back
        words.extend([out(USICR, 16), sbis(USISR, 6), rjmp(-3)]);
        words.extend([in_(17, USIDR), in_(18, USIBR), idle()]);
        let mut m = tiny(&words);
        let looped = |m: &Tiny| PinLevels { high: m.outputs().level >> 1 & 1, floating: !1 };
        let watch = Watch { drive: 0x04, pullup: 0 };
        let mut edges = 0;
        for _ in 0..200 {
            let before = m.outputs().level & 0x04;
            m.set_inputs(looped(&m), m.cycle);
            m.run(m.cycle + 1, &watch);
            edges += u32::from(m.outputs().level & 0x04 != before);
        }
        assert_eq!(edges, 16, "edge {edge}");
        let data = m.into_data();
        assert_eq!(data[17..19], [0xC5, 0xC5], "edge {edge}");
    }
}

#[test]
fn a_three_wire_slave_changes_do_on_the_edge_it_does_not_sample() {
    let mut words = set(DDRB, 0x02).to_vec();
    words.extend(set(USICR, THREE_WIRE | EXTERNAL));
    words.extend(set(USIDR, 0x96));
    words.push(idle());
    let mut m = tiny(&words);
    let lines = |m: &mut Tiny, sck: bool, di: bool| {
        let high = u32::from(sck) << 2 | u32::from(di);
        m.set_inputs(PinLevels { high, floating: !0x05 }, m.cycle);
        run(m, 4);
        m.outputs().level >> 1 & 1
    };
    lines(&mut m, false, false);
    let mut sent = 0u8;
    for n in (0..8).rev() {
        let di = 0x3C >> n & 1 != 0;
        let low = lines(&mut m, false, di);
        let high = lines(&mut m, true, di);
        assert_eq!(high, low, "DO holds through the edge that samples");
        sent = sent << 1 | high as u8;
    }
    lines(&mut m, false, false);
    assert_eq!(sent, 0x96);
    // The byte that came in; USISIF for the edges of SCK, USIOIF, a count of 0.
    assert_eq!((register(&mut m, USIDR), register(&mut m, USIBR)), (0x3C, 0x3C));
    assert_eq!(register(&mut m, USISR), 0xC0);
}

#[test]
fn two_wire_mode_pulls_low_or_lets_go_without_pull_ups() {
    let mut words = set(PORTB, 0x05).to_vec();
    words.extend(set(DDRB, 0x05));
    words.extend(set(USICR, TWO_WIRE));
    words.push(idle());
    let mut m = tiny(&words);
    run(&mut m, 20);
    assert_eq!(pulled(&m), 0x01, "USIDR is zero from reset, and pulls SDA");
    assign(&mut m, USIDR, 0x80);
    assert_eq!((m.outputs().driven, m.outputs().pullup), (0, 0), "released, without pull-ups");
    assign(&mut m, PORTB, 0x00);
    assert_eq!(pulled(&m), 0x05, "and a zero in PORTB pulls either");
}

#[test]
fn two_wire_mode_finds_start_and_stop_and_holds_scl() {
    for mode in [TWO_WIRE, TWO_WIRE | THREE_WIRE] {
        // A slave: SCL an output to hold it, SDA an input.
        let mut words = set(PORTB, 0x05).to_vec();
        words.extend(set(DDRB, 0x04));
        words.extend(set(USICR, mode | EXTERNAL));
        words.push(idle());
        let mut m = tiny(&words);
        wired(&mut m, 20, bus(0));
        wired(&mut m, 4, bus(0x01));
        assert_eq!(register(&mut m, USISR) & 0xE0, 0x80, "SDA fell with SCL high");
        assert_eq!(pulled(&m), 0, "SCL is the master's to lower first");
        wired(&mut m, 4, bus(0x05));
        assert_eq!(pulled(&m), 0x04, "and then it is held");
        wired(&mut m, 4, bus(0x01));
        assign(&mut m, USISR, 0x80);
        assert_eq!(pulled(&m), 0, "until USISIF is cleared");
        for n in (0..8).rev() {
            let sda = u32::from(0x5A >> n & 1 == 0);
            wired(&mut m, 4, bus(0x04 | sda));
            wired(&mut m, 4, bus(sda));
            wired(&mut m, 4, bus(0x04 | sda));
        }
        assert_eq!((register(&mut m, USIDR), register(&mut m, USIBR)), (0x5A, 0x5A));
        assert_eq!(register(&mut m, USISR) & 0xEF, 0x40, "USIOIF after 16 edges");
        wired(&mut m, 4, bus(0));
        let held = if mode & THREE_WIRE != 0 { 0x04 } else { 0 };
        assert_eq!(pulled(&m), held, "only mode 3 holds SCL on an overflow");
        assign(&mut m, USISR, 0x40);
        assert_eq!(pulled(&m), 0);
        // SCL up with SDA low, then SDA up: a STOP.
        wired(&mut m, 4, bus(0x05));
        wired(&mut m, 4, bus(0x01));
        wired(&mut m, 4, bus(0));
        assert_eq!(register(&mut m, USISR) & 0x20, 0x20, "USIPF");
    }
}

#[test]
fn usidc_says_that_sda_is_not_what_the_register_has() {
    let mut words = set(USICR, TWO_WIRE).to_vec();
    words.extend(set(USIDR, 0x80));
    words.push(idle());
    let mut m = tiny(&words);
    wired(&mut m, 10, bus(0x01));
    assert_eq!(register(&mut m, USISR) & 0x10, 0x10);
    wired(&mut m, 4, bus(0));
    assert_eq!(register(&mut m, USISR) & 0x10, 0);
}

#[test]
fn a_start_takes_vector_13_and_wakes_from_sleep() {
    for asleep in [false, true] {
        let mut main = set(MCUCR, if asleep { 0x20 } else { 0 }).to_vec();
        main.extend(set(PORTB, 0x05));
        main.extend(set(USICR, 0x80 | TWO_WIRE));
        main.push(sei());
        if asleep {
            main.push(sleep());
        }
        let mut m = vectored(&main);
        wired(&mut m, 30, bus(0));
        wired(&mut m, 20, bus(0x01));
        assert_eq!(vector(&m), 13, "asleep {asleep}");
        assert_eq!(register(&mut m, USISR) & 0x80, 0x80, "the flag is the program's to clear");
    }
}

#[test]
fn the_counter_running_over_takes_vector_14() {
    // USIOIE, and one strobe with the counter at 15.
    let mut main = set(USISR, 0x0F).to_vec();
    main.extend(set(USICR, 0x40 | THREE_WIRE));
    main.push(sei());
    main.extend(set(USICR, 0x40 | THREE_WIRE | USICLK));
    let mut m = vectored(&main);
    run(&mut m, 60);
    assert_eq!(vector(&m), 14);
    assert_eq!(register(&mut m, USISR) & 0x40, 0x40);
}

#[test]
fn sbi_on_the_usis_registers_changes_one_bit_and_keeps_the_counter() {
    let mut words = set(DDRB, 0x04).to_vec();
    words.extend(set(USISR, 0x0F));
    words.extend(set(USICR, THREE_WIRE | USICLK));
    words.extend(set(USISR, 0x05));
    // USISIF is not set; USIOIF is not the bit, and stays.
    words.push(sbi(USISR, 7));
    words.extend([in_(17, USISR), sbi(USISR, 6), in_(18, USISR)]);
    // USITC toggles PB2 and strobes nothing else.
    words.extend([sbi(USICR, 0), in_(19, USISR), in_(20, PINB), idle()]);
    let mut m = tiny(&words);
    run(&mut m, 60);
    let data = m.into_data();
    // USISIF comes back: in three-wire mode any edge of PB2 sets it.
    assert_eq!(data[17..20], [0x45, 0x05, 0x85]);
    assert_eq!(data[20] & 0x04, 0x04);
}

#[test]
fn a_usi_clocked_by_timer0_is_said_not_to_be_simulated() {
    let mut m = program(&[(USICR, THREE_WIRE | 0x04)]);
    run(&mut m, 20);
    assert_eq!(m.notices.iter().map(|n| n.1).collect::<Vec<_>>(), [Peripheral::UsiClock]);
}

/// A two-wire master on the USI as the application notes write it, unrolled.
struct Master(Vec<u16>);

impl Master {
    fn new() -> Self {
        let mut words = set(PORTB, 0x05).to_vec();
        words.extend(set(DDRB, 0x05));
        words.extend(set(USIDR, 0xFF));
        words.extend(set(USICR, TWO_WIRE | EXTERNAL | USICLK));
        words.push(ldi(20, TWO_WIRE | EXTERNAL | USICLK | USITC));
        Self(words)
    }

    /// Both lines up and SDA down, which starts or starts again; SCL low.
    fn start(&mut self) {
        self.0.extend([sbi(PORTB, 0), sbi(DDRB, 0), sbi(PORTB, 2)]);
        self.0.extend([cbi(PORTB, 0), cbi(PORTB, 2), sbi(PORTB, 0)]);
    }

    /// The flags cleared, the counter set for `edges` of SCL, and those.
    fn clock(&mut self, edges: u8) {
        self.0.extend(set(USISR, 0xF0 | (16 - edges) & 0x0F));
        self.0.extend(std::iter::repeat_n(out(USICR, 20), usize::from(edges)));
    }

    /// Send `byte` and leave the acknowledge bit, low for one, in `ack`.
    fn send(&mut self, byte: u8, ack: u16) {
        self.0.extend(set(USIDR, byte));
        self.0.push(sbi(DDRB, 0));
        self.clock(16);
        self.0.push(cbi(DDRB, 0));
        self.clock(2);
        self.0.push(in_(ack, USIDR));
        // What was shifted in is let go of SDA again.
        self.0.extend(set(USIDR, 0xFF));
    }

    /// Read a byte into `register` and answer that there is no more wanted.
    fn last(&mut self, register: u16) {
        self.0.push(cbi(DDRB, 0));
        self.clock(16);
        self.0.push(in_(register, USIDR));
        self.0.extend(set(USIDR, 0xFF));
        self.0.push(sbi(DDRB, 0));
        self.clock(2);
        self.0.extend(set(USIDR, 0xFF));
    }

    fn stop(mut self) -> Vec<u16> {
        self.0.extend([cbi(PORTB, 0), sbi(DDRB, 0), sbi(PORTB, 2), sbi(PORTB, 0), idle()]);
        self.0
    }
}

/// A tiny with an LCD's backpack at 0x27 on its wires, the program run.
fn with_an_lcd(words: &[u16]) -> Tiny {
    let mut m = tiny(words);
    m.set_i2c(Bus::new(vec![Target::Lcd(LcdModule::new("LCD1", 0x27))]));
    wired(&mut m, words.len() as u64 * 3, bus(0));
    m
}

#[test]
fn a_usi_master_writes_to_an_i2c_module_and_reads_it_back() {
    let mut master = Master::new();
    master.start();
    master.send(0x27 << 1, 17);
    master.send(0xA9, 18);
    master.start();
    master.send(0x27 << 1 | 1, 19);
    master.last(21);
    let mut m = with_an_lcd(&master.stop());
    assert_eq!(m.i2c().read(0x27, 0.0), 0xA9);
    assert!(m.notices.is_empty(), "{:?}", m.notices);
    assert_eq!(register(&mut m, USISR) & 0x20, 0x20, "it sees its own STOP");
    let data = m.into_data();
    assert_eq!([data[17] & 1, data[18] & 1, data[19] & 1], [0, 0, 0], "acknowledged");
    assert_eq!(data[21], 0xA9);
}

#[test]
fn an_address_nobody_has_is_not_acknowledged_and_is_said() {
    let mut master = Master::new();
    master.start();
    master.send(0x3F << 1, 17);
    master.send(0xA5, 18);
    let m = with_an_lcd(&master.stop());
    assert_eq!(m.notices.iter().map(|n| n.1).collect::<Vec<_>>(), [Peripheral::I2c]);
    assert_eq!(m.i2c().targets[0].as_lcd().map(LcdModule::version), Some(0));
    let data = m.into_data();
    assert_eq!([data[17] & 1, data[18] & 1], [1, 1]);
}

/// Software I2C: the USI off, PORTB0 and PORTB2 low and the direction bits
/// pulling.
#[test]
fn a_program_that_moves_the_pins_itself_reaches_the_module_too() {
    let mut words = vec![sbi(DDRB, 0), sbi(DDRB, 2)];
    for byte in [0x27 << 1, 0x59u8] {
        for n in (0..8).rev() {
            let sda = if byte >> n & 1 != 0 { cbi(DDRB, 0) } else { sbi(DDRB, 0) };
            words.extend([sda, cbi(DDRB, 2), sbi(DDRB, 2)]);
        }
        // The acknowledge, read while SCL is high.
        words.extend([cbi(DDRB, 0), cbi(DDRB, 2), nop(), in_(17, PINB), sbi(DDRB, 2)]);
    }
    words.extend([sbi(DDRB, 0), cbi(DDRB, 2), cbi(DDRB, 0), idle()]);
    let m = with_an_lcd(&words);
    assert_eq!(m.i2c().read(0x27, 0.0), 0x59);
    assert_eq!(m.into_data()[17] & 1, 0, "the module pulled SDA");
}
