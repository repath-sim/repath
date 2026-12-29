//! Programs built by a real compiler for the chip, run to what they send out.
//! The tests with instructions written by hand could agree with the core about
//! an encoding that is wrong; these would not. Sources in `firmware/`.

use super::{Machine, Stop};

/// A machine with `program` in its flash, past the second boot stage.
fn boot(program: &[u8]) -> Machine {
    let image: Vec<u8> = [&[0; 0x100][..], program].concat();
    Machine::new(image.into())
}

/// Run to the next change of a pin in `watch`: its cycle, and the levels.
fn next(machine: &mut Machine, watch: u32) -> (u64, u32) {
    match machine.run(1_000_000_000, watch) {
        Stop::Changed(at) => (at, machine.pins().high),
        stop => panic!("{stop:?}, {:?}", machine.fault()),
    }
}

#[test]
fn a_blink_that_starts_as_the_sdk_does_keeps_its_quarter_seconds() {
    let mut machine = boot(include_bytes!("firmware/blink.bin"));
    // The pin an output, low: under a millisecond of start-up.
    let (ready, high) = next(&mut machine, 1 << 25);
    assert_eq!((machine.pins().driven >> 25 & 1, high >> 25 & 1), (1, 0));
    assert!(ready < 125_000, "{ready}");
    let mut last = 0;
    for (turn, level) in [1, 0, 1, 0, 1].into_iter().enumerate() {
        let (at, high) = next(&mut machine, 1 << 25);
        assert_eq!(high >> 25 & 1, level);
        if turn > 0 {
            // 250 ms of 125 MHz, give or take where in a microsecond it came round.
            assert!((31_249_000..31_251_000).contains(&(at - last)), "{}", at - last);
        }
        last = at;
    }
    // Asleep between: a second of the chip's time for this many instructions.
    assert!(machine.instructions() < 10_000, "{}", machine.instructions());
}

#[test]
fn compiled_arithmetic_comes_to_what_it_does_on_a_pc() {
    const EXPECTED: [u32; 22] = [
        0x9bd4524d, 0xd31b031f, 0x3161507f, 0x841ad14a, 0x60eb5a55, 0x4cee9833, 0xd3536127,
        0xd73cac98, 0xeac8732e, 0x913d2031, 0x8118c324, 0x8cd52b92, 0x2e195cd7, 0x0f29b45c,
        0x68887815, 0xf92799b9, 0xad91597d, 0xa3aa71d2, 0x00503e24, 0xf54ac750, 0x00000190,
        0xd0d0d0d0,
    ];
    let mut machine = boot(include_bytes!("firmware/compute.bin"));
    // Each word goes out as two halves on GP0 to GP15, GP16 flipping with each.
    let mut strobe = 0;
    let mut half = || loop {
        let (_, pins) = next(&mut machine, 0x1FFFF);
        if pins >> 16 & 1 != strobe {
            strobe = pins >> 16 & 1;
            return pins & 0xFFFF;
        }
    };
    let words = EXPECTED.map(|_| half() | half() << 16);
    assert_eq!(words, EXPECTED);
}
