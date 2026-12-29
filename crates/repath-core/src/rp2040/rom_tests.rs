//! The functions of the ROM, found and called as the SDK does it.

use super::asm::*;
use super::machine_tests::{boot, read, set, write};
use super::memory::{Bus, FLASH_BASE, SRAM_BASE};
use super::{Machine, Stop};

const BUFFER: u32 = SRAM_BASE + 0x1000;

fn half(machine: &mut Machine, address: u32) -> u32 {
    u32::from(machine.chip.read16(address).expect("in the ROM"))
}

/// Call the function at `pointer` with `arguments`, and give `r0` to `r3` back.
fn call(machine: &mut Machine, pointer: u32, arguments: &[u32]) -> [u32; 4] {
    for (i, &argument) in arguments.iter().enumerate() {
        machine.cpu.set_register(i, argument);
    }
    set(machine, &[(4, pointer), (15, FLASH_BASE + 0x200)]);
    assert_eq!(machine.run(machine.cycle() + 100, 0), Stop::Reached, "{:?}", machine.fault());
    std::array::from_fn(|i| machine.cpu.register(i))
}

/// A machine whose program calls the function in `r4` and stays.
fn caller() -> Machine {
    boot(&[blx(4), b(0)], &[])
}

/// What `rom_func_lookup` does: the list and the lookup function are at fixed
/// addresses.
fn function(machine: &mut Machine, code: &[u8; 2]) -> u32 {
    let (list, lookup) = (half(machine, 0x14), half(machine, 0x18));
    let [found, ..] = call(machine, lookup, &[list, u16::from_le_bytes(*code).into()]);
    assert_ne!(found, 0, "{code:?}");
    found
}

/// The table `code` names, as `rom_data_lookup` finds it.
fn table(machine: &mut Machine, code: &[u8; 2]) -> u32 {
    let (list, lookup) = (half(machine, 0x16), half(machine, 0x18));
    call(machine, lookup, &[list, u16::from_le_bytes(*code).into()])[0]
}

/// Call entry `offset` of a float table.
fn entry(machine: &mut Machine, table: u32, offset: u32, arguments: &[u32]) -> [u32; 4] {
    let pointer = read(machine, table + offset);
    call(machine, pointer, arguments)
}

#[test]
fn the_rom_says_what_it_is() {
    let mut machine = caller();
    assert_eq!(read(&mut machine, 0x10), u32::from_le_bytes([b'M', b'u', 1, 3]));
    let floats = table(&mut machine, b"SF");
    assert_eq!(machine.chip.read8(floats - 2), Ok(32));
}

#[test]
fn the_bit_functions_count_and_reverse() {
    let mut machine = caller();
    let cases: [(&[u8; 2], u32); 4] = [(b"P3", 4), (b"R3", 0x1D00_0000), (b"L3", 24), (b"T3", 3)];
    for (code, expected) in cases {
        let pointer = function(&mut machine, code);
        assert_eq!(call(&mut machine, pointer, &[0xB8])[0], expected, "{code:?}");
    }
}

#[test]
fn memory_is_set_and_copied_whatever_its_alignment() {
    let mut machine = caller();
    let memset = function(&mut machine, b"MS");
    let memcpy = function(&mut machine, b"MC");
    write(&mut machine, BUFFER + 12, 0);
    assert_eq!(call(&mut machine, memset, &[BUFFER + 1, 0xAB, 9])[0], BUFFER + 1);
    assert_eq!(read(&mut machine, BUFFER), 0xABAB_AB00);
    assert_eq!(read(&mut machine, BUFFER + 8), 0x0000_ABAB);
    // From the flash, to an address that is out of step with it.
    call(&mut machine, memcpy, &[BUFFER + 0x21, FLASH_BASE + 0x100, 8]);
    assert_eq!(machine.chip.read8(BUFFER + 0x22), machine.chip.read8(FLASH_BASE + 0x101));
    assert_eq!(
        read(&mut machine, BUFFER + 0x24) >> 8 & 0xFF,
        read(&mut machine, FLASH_BASE + 0x104) & 0xFF
    );
}

#[test]
fn the_float_table_does_arithmetic_and_converts() {
    let mut machine = caller();
    let floats = table(&mut machine, b"SF");
    let float = |v: f32| v.to_bits();
    let mut one = |offset, a, b| entry(&mut machine, floats, offset, &[a, b])[0];
    assert_eq!(one(0x00, float(1.5), float(2.25)), float(3.75));
    assert_eq!(one(0x04, float(1.5), float(2.25)), float(-0.75));
    assert_eq!(one(0x08, float(1.5), float(-4.0)), float(-6.0));
    assert_eq!(one(0x0C, float(1.0), float(8.0)), float(0.125));
    assert_eq!(one(0x18, float(-1.0), 0), float(f32::NEG_INFINITY));
    // Down, not towards zero.
    assert_eq!(one(0x1C, float(-1.5), 0), -2i32 as u32);
    assert_eq!(one(0x20, float(1.5), 8), 384);
    assert_eq!(one(0x24, float(-3.0), 0), 0);
    assert_eq!(one(0x2C, -7i32 as u32, 0), float(-7.0));
    assert_eq!(one(0x30, 384, 8), float(1.5));
    assert_eq!(one(0x58, float(1.0), float(1.0)), float(std::f32::consts::FRAC_PI_4));
    let [sin, cos, ..] = entry(&mut machine, floats, 0x48, &[float(0.0)]);
    assert_eq!([sin, cos], [float(0.0), float(1.0)]);
    let [low, high, ..] = entry(&mut machine, floats, 0x6C, &[float(-4294967296.0)]);
    assert_eq!([low, high], [0, u32::MAX]);
}

#[test]
fn the_double_table_takes_two_words_for_each_number() {
    let mut machine = caller();
    let doubles = table(&mut machine, b"SD");
    let words = |v: f64| [v.to_bits() as u32, (v.to_bits() >> 32) as u32];
    let [a, b] = words(1.5);
    let [c, d] = words(-4.0);
    let [low, high, ..] = entry(&mut machine, doubles, 0x08, &[a, b, c, d]);
    assert_eq!([low, high], words(-6.0));
    let [quarter, ..] = entry(&mut machine, doubles, 0x7C, &words(0.25));
    assert_eq!(quarter, 0.25f32.to_bits());
    assert_eq!(entry(&mut machine, doubles, 0x1C, &words(-1.5))[0], -2i32 as u32);
    let [low, high, ..] = entry(&mut machine, doubles, 0x30, &[384, 8]);
    assert_eq!([low, high], words(1.5));
}

#[test]
fn the_flash_functions_erase_a_sector_and_write_it_and_take_their_time() {
    let mut machine = caller();
    let erase = function(&mut machine, b"RE");
    let program = function(&mut machine, b"RP");
    write(&mut machine, BUFFER, 0x1234_5678);
    let before = machine.cycle();
    for (pointer, arguments) in
        [(erase, [0x1000, 4096, 65536, 0xD8]), (program, [0x1000, BUFFER, 4, 0])]
    {
        for (i, argument) in arguments.into_iter().enumerate() {
            machine.cpu.set_register(i, argument);
        }
        set(&mut machine, &[(4, pointer), (15, FLASH_BASE + 0x200)]);
        assert_eq!(machine.run(machine.cycle() + 100, 0), Stop::Reached);
    }
    assert_eq!(read(&mut machine, FLASH_BASE + 0x1000), 0x1234_5678);
    assert_eq!(read(&mut machine, FLASH_BASE + 0x1004), u32::MAX);
    assert!(machine.cycle() - before > 45 * 125_000);
}

#[test]
fn the_usb_boot_loader_is_not_there_and_asking_for_it_is_a_hard_fault() {
    let mut machine = caller();
    let usb_boot = function(&mut machine, b"UB");
    set(&mut machine, &[(4, usb_boot), (15, FLASH_BASE + 0x200)]);
    machine.run(machine.cycle() + 1000, 0);
    // `ICSR`: the HardFault handler is running.
    assert_eq!(read(&mut machine, 0xE000_ED04) & 0x3F, 3);
}
