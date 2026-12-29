//! The SPI ports as a program drives them, against data sheet 4.4.

use super::asm::*;
use super::machine_tests::{boot, read, write};
use super::{Machine, Stop};

const SPI0: u32 = 0x4003_C000;
const CR0: u32 = SPI0;
const CR1: u32 = SPI0 + 4;
const DR: u32 = SPI0 + 8;
const SR: u32 = SPI0 + 0x0C;
const CPSR: u32 = SPI0 + 0x10;
const SPO: u32 = 1 << 6;
const SPH: u32 = 1 << 7;
/// Pins: `RX` GP0, `CSn` GP1, `SCK` GP2, `TX` GP3.
const CSN: u32 = 1 << 1;
const SCK: u32 = 1 << 2;
const TX: u32 = 1 << 3;

/// A sleeping machine with SPI0 on GP0 to GP3, 20 cycles a bit, in `mode`.
fn sleeping(mode: u32, bits: u32) -> Machine {
    let mut machine = boot(&[wfi(), b(-2)], &[]);
    machine.run(1000, 0);
    write(&mut machine, CPSR, 2);
    write(&mut machine, CR0, 9 << 8 | mode | (bits - 1));
    write(&mut machine, CR1, 2);
    for pin in 0..4 {
        write(&mut machine, 0x4001_4004 + 8 * pin, 1);
    }
    let _ = machine.run(machine.cycle(), CSN | SCK | TX);
    machine
}

/// Send `frame` and give what `TX` is at each edge the other end reads on,
/// answering on `RX` with `answer`, the top bit first.
fn exchange(machine: &mut Machine, mode: u32, bits: u32, frame: u32, answer: u32) -> u32 {
    let (idle, late) = (mode & SPO != 0, mode & SPH != 0);
    machine.set_inputs(answer >> (bits - 1) & 1);
    write(machine, DR, frame);
    let mut clock = idle;
    let (mut seen, mut read_so_far) = (0, 0);
    while read_so_far < bits {
        assert!(matches!(machine.run(machine.cycle() + 1000, SCK), Stop::Changed(_)));
        let high = machine.pins().high;
        assert_eq!(high & CSN, 0);
        let now = high & SCK != 0;
        if now == clock {
            continue;
        }
        clock = now;
        // Read on the edge away from idle, or on the one back with `SPH`.
        if (now != idle) != late {
            seen = seen << 1 | u32::from(high & TX != 0);
            read_so_far += 1;
            if read_so_far < bits {
                // Changed between this edge and the next one that reads.
                machine.run(machine.cycle() + 1, 0);
                machine.set_inputs(answer >> (bits - 1 - read_so_far) & 1);
            }
        }
    }
    machine.run(machine.cycle() + 100, 0);
    assert_eq!(machine.pins().high & CSN, CSN);
    assert_eq!(machine.pins().high & SCK != 0, idle);
    seen
}

#[test]
fn a_frame_goes_both_ways_in_each_of_the_four_modes() {
    for mode in [0, SPH, SPO, SPO | SPH] {
        let mut machine = sleeping(mode, 8);
        assert_eq!(exchange(&mut machine, mode, 8, 0xA5, 0x3C), 0xA5, "mode {mode:#x}");
        assert_eq!(read(&mut machine, DR), 0x3C, "mode {mode:#x}");
    }
}

#[test]
fn a_frame_can_be_16_bits_and_is_busy_until_it_is_over() {
    let mut machine = sleeping(0, 16);
    write(&mut machine, DR, 0xBEEF);
    let from = machine.cycle();
    // 16 bits of 20 cycles.
    machine.run(from + 300, 0);
    assert_eq!(read(&mut machine, SR) & 0x14, 0x10);
    machine.run(from + 400, 0);
    assert_eq!(read(&mut machine, SR) & 0x14, 0x04);
}
