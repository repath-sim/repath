//! The UARTs as a program drives them, against data sheet 4.2.

use super::asm::*;
use super::machine_tests::{boot, read, write};
use super::{Machine, Stop};

const UART0: u32 = 0x4003_4000;
const DR: u32 = UART0;
const FR: u32 = UART0 + 0x18;
const IBRD: u32 = UART0 + 0x24;
const FBRD: u32 = UART0 + 0x28;
const LCR_H: u32 = UART0 + 0x2C;
const CR: u32 = UART0 + 0x30;
const RIS: u32 = UART0 + 0x3C;
const EIGHT: u32 = 3 << 5;
const FIFOS: u32 = 1 << 4;
const PARITY: u32 = 1 << 1;
const EVEN: u32 = 1 << 2;
/// Cycles a bit at 115200 baud: 16 (67 + 52/64).
const BIT: u64 = 1085;

/// A sleeping machine with UART0 on GP0 and GP1 at 115200 baud.
fn sleeping(format: u32) -> Machine {
    let mut machine = boot(&[wfi(), b(-2)], &[]);
    machine.run(1000, 0);
    machine.set_inputs(0b10);
    write(&mut machine, IBRD, 67);
    write(&mut machine, FBRD, 52);
    write(&mut machine, LCR_H, format);
    write(&mut machine, CR, 0x301);
    for pin in 0..2 {
        write(&mut machine, 0x4001_4004 + 8 * pin, 2);
    }
    // The line out goes to its idle, high.
    assert_eq!(machine.run(machine.cycle(), 1), Stop::Changed(machine.cycle()));
    machine
}

/// Put a frame of `bits`, the start bit not among them, on GP1.
fn send(machine: &mut Machine, bits: &[u32]) {
    let start = machine.cycle();
    for (i, &bit) in [0].iter().chain(bits).enumerate() {
        machine.run(start + BIT * i as u64, 0);
        machine.set_inputs(bit << 1);
    }
    machine.run(start + BIT * (bits.len() as u64 + 1), 0);
}

fn bits_of(byte: u32) -> Vec<u32> {
    (0..8).map(|i| byte >> i & 1).chain([1]).collect()
}

#[test]
fn a_byte_goes_out_as_a_start_bit_its_bits_and_a_stop_bit() {
    let mut machine = sleeping(EIGHT | FIFOS);
    write(&mut machine, DR, 0x55);
    write(&mut machine, DR, b'x'.into());
    let from = machine.cycle();
    for k in 0..10 {
        assert_eq!(machine.run(from + 100 * BIT, 1), Stop::Changed(from + k * BIT), "{k}");
        assert_eq!(u64::from(machine.pins().high & 1), k % 2);
    }
    // Busy, with `x` still to go.
    assert_eq!(read(&mut machine, FR) & (1 << 3 | 1 << 7), 1 << 3);
    machine.run(from + 21 * BIT, 0);
    let sent: Vec<_> = machine.take_serial().collect();
    assert_eq!(sent, [(from + 10 * BIT, 0, 0x55), (from + 20 * BIT, 0, b'x')]);
    assert_eq!(read(&mut machine, FR) & (1 << 3 | 1 << 7), 1 << 7);
}

#[test]
fn what_comes_in_is_read_at_the_middle_of_each_bit() {
    let mut machine = sleeping(EIGHT | FIFOS);
    send(&mut machine, &bits_of(0xA6));
    send(&mut machine, &bits_of(0x0F));
    assert_eq!([read(&mut machine, DR), read(&mut machine, DR)], [0xA6, 0x0F]);
    assert_eq!(read(&mut machine, FR) & 1 << 4, 1 << 4);
}

#[test]
fn a_low_stop_bit_and_a_wrong_parity_are_flagged() {
    let mut machine = sleeping(EIGHT | PARITY | EVEN);
    // 0x03 has an even number of ones: its parity bit is 0.
    send(&mut machine, &[1, 1, 0, 0, 0, 0, 0, 0, 0, 1]);
    assert_eq!(read(&mut machine, DR), 0x03);
    send(&mut machine, &[1, 1, 0, 0, 0, 0, 0, 0, 1, 1]);
    assert_eq!(read(&mut machine, DR), 0x03 | 1 << 9);
    send(&mut machine, &[1, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert_eq!(read(&mut machine, DR), 0x03 | 1 << 8);
}

#[test]
fn a_byte_left_in_the_fifo_is_asked_for_after_32_bits() {
    let mut machine = sleeping(EIGHT | FIFOS);
    send(&mut machine, &bits_of(b'k'.into()));
    assert_eq!(read(&mut machine, RIS) & 0x50, 0);
    machine.run(machine.cycle() + 33 * BIT, 0);
    assert_eq!(read(&mut machine, RIS) & 0x50, 0x40);
    assert_eq!(read(&mut machine, DR), u32::from(b'k'));
    assert_eq!(read(&mut machine, RIS) & 0x50, 0);
}
