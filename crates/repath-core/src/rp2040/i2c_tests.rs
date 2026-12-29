//! The I2C controllers as a program drives them, against data sheet 4.3.

use super::asm::*;
use super::machine_tests::{boot, read, write};
use super::{Machine, Stop};
use crate::i2c::{Bus, LcdModule, Target};

const I2C0: u32 = 0x4004_4000;
const TAR: u32 = I2C0 + 0x04;
const DATA_CMD: u32 = I2C0 + 0x10;
const HCNT: u32 = I2C0 + 0x1C;
const LCNT: u32 = I2C0 + 0x20;
const RAW: u32 = I2C0 + 0x34;
const CLR_TX_ABRT: u32 = I2C0 + 0x54;
const ENABLE: u32 = I2C0 + 0x6C;
const RXFLR: u32 = I2C0 + 0x78;
const ABORT: u32 = I2C0 + 0x80;
const READ: u32 = 1 << 8;
const STOP: u32 = 1 << 9;
const RESTART: u32 = 1 << 10;
const TX_EMPTY: u32 = 1 << 4;
const TX_ABRT: u32 = 1 << 6;
const STOP_DET: u32 = 1 << 9;
/// `SDA` on GP0, `SCL` on GP1.
const SDA: u32 = 1 << 0;
const SCL: u32 = 1 << 1;
/// The bit time of the SDK's 100 kHz at 125 MHz: 751 cycles low, 553 high.
const PERIOD: u64 = 1304;

/// A sleeping machine with I2C0 set for 100 kHz, and an LCD at 0x27 on it.
fn sleeping() -> Machine {
    let mut machine = boot(&[wfi(), b(-2)], &[]);
    machine.run(1000, 0);
    let lcd = Target::Lcd(LcdModule::new("LCD1", 0x27));
    machine.connect_i2c([Bus::new(vec![lcd]), Bus::default()], 0);
    machine.set_inputs(SDA | SCL);
    for pin in 0..2 {
        write(&mut machine, 0x4001_4004 + 8 * pin, 3);
    }
    write(&mut machine, HCNT, 500);
    write(&mut machine, LCNT, 750);
    write(&mut machine, I2C0 + 0xA0, 46);
    write(&mut machine, TAR, 0x27);
    write(&mut machine, ENABLE, 1);
    let _ = machine.run(machine.cycle(), SDA | SCL);
    machine
}

#[test]
fn bytes_reach_the_device_and_one_is_read_back() {
    let mut machine = sleeping();
    let from = machine.cycle();
    write(&mut machine, DATA_CMD, 0x08 | STOP);
    assert_eq!(read(&mut machine, RAW) & TX_EMPTY, 0);
    // START, two bytes of nine bits, STOP.
    machine.run(from + 20 * PERIOD - 1, 0);
    assert_eq!(read(&mut machine, RAW) & STOP_DET, 0);
    machine.run(from + 20 * PERIOD + 1, 0);
    assert_eq!(read(&mut machine, RAW) & (STOP_DET | TX_EMPTY | TX_ABRT), STOP_DET | TX_EMPTY);
    write(&mut machine, DATA_CMD, READ | STOP);
    machine.run(machine.cycle() + 25 * PERIOD, 0);
    assert_eq!(read(&mut machine, RXFLR), 1);
    // A PCF8574 gives its port back.
    assert_eq!(read(&mut machine, DATA_CMD), 0x08);
}

#[test]
fn a_transfer_not_drawn_is_noted_until_its_stop() {
    let mut machine = sleeping();
    let from = machine.cycle();
    write(&mut machine, DATA_CMD, 0x08 | STOP);
    machine.run(from + 10 * PERIOD, 0);
    assert_eq!(machine.i2c_unseen(0), (&[][..], Some(from)));
    machine.run(from + 25 * PERIOD, 0);
    let (ended, under_way) = machine.i2c_unseen(0);
    assert_eq!(under_way, None);
    assert!(matches!(ended, [(begun, end)] if *begun == from && end - from >= 20 * PERIOD - 1));

    machine.take_i2c_unseen(0);
    machine.draw_i2c(true);
    write(&mut machine, DATA_CMD, 0x08 | STOP);
    machine.run(machine.cycle() + 25 * PERIOD, 0);
    assert_eq!(machine.i2c_unseen(0), (&[][..], None));
}

#[test]
fn an_address_nobody_has_aborts_and_takes_nothing_more_until_cleared() {
    let mut machine = sleeping();
    write(&mut machine, TAR, 0x50);
    write(&mut machine, DATA_CMD, 1);
    write(&mut machine, DATA_CMD, 2 | STOP);
    machine.run(machine.cycle() + 30 * PERIOD, 0);
    assert_eq!(read(&mut machine, RAW) & (TX_ABRT | STOP_DET), TX_ABRT | STOP_DET);
    assert_eq!(read(&mut machine, ABORT), 1);
    write(&mut machine, DATA_CMD, 3 | STOP);
    assert_eq!(read(&mut machine, I2C0 + 0x74), 0);
    read(&mut machine, CLR_TX_ABRT);
    assert_eq!((read(&mut machine, RAW) & TX_ABRT, read(&mut machine, ABORT)), (0, 0));
}

#[test]
fn a_transfer_is_drawn_on_the_lines_at_the_rate_set() {
    let mut machine = sleeping();
    machine.draw_i2c(true);
    write(&mut machine, DATA_CMD, 0x5A);
    write(&mut machine, DATA_CMD, READ | RESTART | STOP);
    let (mut sda, mut scl) = (true, true);
    let (mut symbols, mut rises) = (String::new(), Vec::new());
    while let Stop::Changed(at) = machine.run(machine.cycle() + 100_000, SDA | SCL) {
        let pins = machine.pins();
        // A line is low only while the chip pulls it.
        let level = |pin: u32| pins.driven & pin == 0 || pins.high & pin != 0;
        let (now_sda, now_scl) = (level(SDA), level(SCL));
        if now_scl && !scl {
            symbols.push(if now_sda { '1' } else { '0' });
            rises.push(at);
        }
        if scl && now_scl && now_sda != sda {
            symbols.push(if now_sda { 'P' } else { 'S' });
        }
        (sda, scl) = (now_sda, now_scl);
    }
    // 0x4E and 0x5A acknowledged; a repeated START; 0x4F acknowledged, then
    // 0x5A read and not acknowledged. The rise before a START or STOP reads
    // the level SDA is about to leave.
    let expected = "S 010011100 010110100 1S 010011110 010110101 0P".replace(' ', "");
    assert_eq!(symbols, expected);
    assert_eq!(rises[1] - rises[0], PERIOD);
}
