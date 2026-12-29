//! The ADC as a program drives it, against data sheet 4.9.

use super::asm::*;
use super::machine_tests::{boot, read, set, write};
use super::{CONVERSION, Machine, Stop};

const ADC: u32 = 0x4004_C000;
const CS: u32 = ADC;
const RESULT: u32 = ADC + 0x04;
const FCS: u32 = ADC + 0x08;
const FIFO: u32 = ADC + 0x0C;
const DIV: u32 = ADC + 0x10;
const INTE: u32 = ADC + 0x18;
const NVIC_ISER: u32 = 0xE000_E100;
const EN: u32 = 1;
const TS_EN: u32 = 1 << 1;
const START_ONCE: u32 = 1 << 2;
const START_MANY: u32 = 1 << 3;
const READY: u32 = 1 << 8;

/// A sleeping machine with GP26 and GP27 on the circuit, at 27 C.
fn sleeping() -> Machine {
    let mut machine = boot(&[wfi(), b(-2)], &[]);
    machine.connect_adc(0b11, 300.15);
    machine
}

#[test]
fn a_conversion_asks_for_its_voltage_as_it_starts_and_takes_2_us() {
    let mut machine = sleeping();
    machine.run(1000, 0);
    write(&mut machine, CS, EN | START_ONCE);
    let started = machine.cycle();
    assert_eq!(machine.run(10_000, 0), Stop::Sample(started, 0));
    machine.give_sample(1.65);
    machine.run(started + CONVERSION - 1, 0);
    assert_eq!(read(&mut machine, CS) & READY, 0);
    machine.run(started + CONVERSION + 1, 0);
    assert_eq!(read(&mut machine, CS) & (READY | START_ONCE), READY);
    assert_eq!(read(&mut machine, RESULT), 2048);
}

#[test]
fn full_scale_is_3v3_and_beyond_it_reads_the_ends() {
    for (volts, code) in [(-1.0, 0), (0.0, 0), (0.825, 1024), (3.3, 4095), (5.0, 4095)] {
        let mut machine = sleeping();
        write(&mut machine, CS, EN | START_ONCE);
        machine.run(10_000, 0);
        machine.give_sample(volts);
        machine.run(10_000, 0);
        assert_eq!(read(&mut machine, RESULT), code, "{volts} V");
    }
}

#[test]
fn the_temperature_sensor_and_an_unwired_pin_ask_nothing() {
    let mut machine = sleeping();
    write(&mut machine, CS, EN | TS_EN | START_ONCE | 4 << 12);
    assert_eq!(machine.run(1000, 0), Stop::Reached);
    // 0.706 V.
    assert_eq!(read(&mut machine, RESULT), 876);
    write(&mut machine, CS, EN | START_ONCE | 2 << 12);
    assert_eq!(machine.run(2000, 0), Stop::Reached);
    assert_eq!(read(&mut machine, RESULT), 0);
}

#[test]
fn running_free_it_fills_the_fifo_from_one_input_after_the_other() {
    // The handler takes two results into r6 and r7 and stops the converter.
    let handler: &[u16] = &[ldr_imm(6, 0, 0), ldr_imm(7, 0, 0), str_imm(1, 2, 0), bx(14)];
    let mut machine = boot(&[wfi(), b(-2)], &[(16 + 22, handler)]);
    machine.connect_adc(0b11, 300.15);
    set(&mut machine, &[(0, FIFO), (1, 0), (2, CS)]);
    write(&mut machine, FCS, 2 << 24 | 1);
    write(&mut machine, INTE, 1);
    write(&mut machine, NVIC_ISER, 1 << 22);
    // Every 960 cycles of 48 MHz, which is 2500 of the core's.
    write(&mut machine, DIV, 959 << 8);
    write(&mut machine, CS, EN | START_MANY | 0b11 << 16);
    for (at, input, volts) in [(0, 0, 0.825), (2500, 1, 1.65)] {
        assert_eq!(machine.run(100_000, 0), Stop::Sample(at, input));
        machine.give_sample(volts);
    }
    // The third conversion starts, and by then the handler has had both.
    assert_eq!(machine.run(100_000, 0), Stop::Sample(5000, 0));
    machine.give_sample(0.0);
    machine.run(5100, 0);
    assert_eq!([machine.cpu.register(6), machine.cpu.register(7)], [1024, 2048]);
    assert_eq!(machine.run(100_000, 0), Stop::Reached);
}
