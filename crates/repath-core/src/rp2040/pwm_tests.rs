//! The PWM as a program drives it, against data sheet 4.5.

use super::asm::*;
use super::machine_tests::{boot, read, write};
use super::{Machine, Stop};

const PWM: u32 = 0x4005_0000;
/// Slice 0, whose outputs are GP0 and GP1, and the registers for all of them.
const CSR: u32 = PWM;
const DIV: u32 = PWM + 0x04;
const CTR: u32 = PWM + 0x08;
const CC: u32 = PWM + 0x0C;
const TOP: u32 = PWM + 0x10;
const INTR: u32 = PWM + 0xA4;
const INTE: u32 = PWM + 0xA8;
const EN: u32 = 1;
const PHASE_CORRECT: u32 = 2;
const A_INVERTED: u32 = 4;
const GPIO0_CTRL: u32 = 0x4001_4004;

/// A sleeping machine with GP0 and GP1 given to the PWM.
fn sleeping() -> Machine {
    let mut machine = boot(&[wfi(), b(-2)], &[]);
    machine.run(1000, 0);
    for pin in 0..2 {
        write(&mut machine, GPIO0_CTRL + 8 * pin, 4);
    }
    // The pins go to what the channels put out, low.
    let _ = machine.run(machine.cycle(), 0b11);
    machine
}

/// The next `count` changes of `pin`, as cycles since `from` and the level.
fn edges(machine: &mut Machine, pin: u32, from: u64, count: usize) -> Vec<(u64, u32)> {
    (0..count)
        .map(|_| {
            let Stop::Changed(at) = machine.run(from + 1_000_000, 1 << pin) else {
                panic!("no edge on GP{pin}");
            };
            (at - from, machine.pins().high >> pin & 1)
        })
        .collect()
}

#[test]
fn each_channel_is_high_until_the_count_reaches_its_level() {
    let mut machine = sleeping();
    write(&mut machine, TOP, 999);
    write(&mut machine, CC, 750 << 16 | 250);
    write(&mut machine, CSR, EN);
    let from = machine.cycle();
    assert_eq!(
        edges(&mut machine, 0, from, 5),
        [(0, 1), (250, 0), (1000, 1), (1250, 0), (2000, 1)]
    );
    assert_eq!(machine.pins().high & 0b11, 0b11);
    assert_eq!(edges(&mut machine, 1, from, 2), [(2750, 0), (3000, 1)]);
}

#[test]
fn the_divider_has_sixteenths_and_the_new_level_waits_for_the_wrap() {
    let mut machine = sleeping();
    // 2.5 cycles a count.
    write(&mut machine, DIV, 2 << 4 | 8);
    write(&mut machine, TOP, 99);
    write(&mut machine, CC, 10);
    write(&mut machine, CSR, EN);
    let from = machine.cycle();
    assert_eq!(edges(&mut machine, 0, from, 3), [(0, 1), (25, 0), (250, 1)]);
    // Written during the second period, which keeps the old one.
    write(&mut machine, CC, 40);
    assert_eq!(edges(&mut machine, 0, from, 3), [(275, 0), (500, 1), (600, 0)]);
}

#[test]
fn phase_correct_pulses_are_centred_and_an_inverted_one_is_low() {
    let mut machine = sleeping();
    write(&mut machine, TOP, 99);
    write(&mut machine, CC, 30);
    write(&mut machine, CSR, EN | PHASE_CORRECT | A_INVERTED);
    let from = machine.cycle();
    assert_eq!(machine.pins().high & 1, 0);
    assert_eq!(edges(&mut machine, 0, from, 4), [(30, 1), (170, 0), (230, 1), (370, 0)]);
}

#[test]
fn a_level_of_0_or_over_top_stays_put() {
    let mut machine = sleeping();
    write(&mut machine, TOP, 99);
    write(&mut machine, CC, 100 << 16);
    write(&mut machine, CSR, EN);
    assert_eq!(machine.run(machine.cycle(), 0b11), Stop::Changed(machine.cycle()));
    assert_eq!(machine.run(machine.cycle() + 1000, 0b11), Stop::Reached);
    assert_eq!(machine.pins().high & 0b11, 0b10);
}

#[test]
fn reading_the_count_takes_no_edge_from_the_pin() {
    // The core polls `CTR` the whole time.
    let mut machine = boot(&[ldr_imm(1, 0, 0), b(-3)], &[]);
    write(&mut machine, GPIO0_CTRL, 4);
    write(&mut machine, TOP, 99);
    write(&mut machine, CC, 50);
    super::machine_tests::set(&mut machine, &[(0, CTR)]);
    write(&mut machine, CSR, EN);
    let from = machine.cycle();
    for (i, (at, level)) in edges(&mut machine, 0, from, 7).into_iter().enumerate().skip(1) {
        let due = 50 * i as u64;
        assert!((due..due + 4).contains(&at), "edge {i} at {at}");
        assert_eq!(level, u32::from(i % 2 == 0));
    }
    assert!(read(&mut machine, CTR) < 100);
}

#[test]
fn a_wrap_raises_the_slices_flag_and_interrupts_if_enabled() {
    // The handler counts into r6 and clears the flag.
    let handler: &[u16] = &[adds8(6, 1), str_imm(1, 0, 0), bx(14)];
    let mut machine = boot(&[wfi(), b(-2)], &[(16 + 4, handler)]);
    super::machine_tests::set(&mut machine, &[(0, INTR), (1, 1), (6, 0)]);
    write(&mut machine, TOP, 999);
    write(&mut machine, CSR, EN);
    assert_eq!(read(&mut machine, INTR), 0);
    machine.run(1500, 0);
    assert_eq!(read(&mut machine, INTR), 1);
    write(&mut machine, INTR, 1);
    write(&mut machine, INTE, 1);
    write(&mut machine, 0xE000_E100, 1 << 4);
    machine.run(10_500, 0);
    assert_eq!(machine.cpu.register(6), 9);
}
