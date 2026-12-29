//! A Pico in a netlist: its pins against the circuit's clock, and its own.

use super::asm::*;
use super::memory::{FLASH_BASE, SRAM_BASE, SRAM_SIZE};
use crate::digital::Logic;
use crate::netlist::Netlist;
use crate::solver::{Simulator, TransientConfig};

const SIO: u32 = 0xD000_0000;
/// `GPIOx_CTRL` of pin `n`.
const fn ctrl(n: u32) -> u32 {
    0x4001_4000 + n * 8 + 4
}

/// A flash holding a program that loads `literals` into `r0` on and then runs
/// `body`, and `tick` for its SysTick.
fn image(literals: &[u32], body: &[u16], tick: &[u16]) -> Vec<u8> {
    let length = literals.len() + body.len();
    let pool = (length + length % 2) * 2;
    let loads = (0..literals.len())
        .map(|i| ldr_literal(i as u16, ((pool + i * 4 - ((i * 2 + 4) & !3)) / 4) as u16));
    let mut program: Vec<u16> = loads.chain(body.iter().copied()).collect();
    program.resize(pool / 2, nop());
    program.extend(literals.iter().flat_map(|&l| [l as u16, (l >> 16) as u16]));

    let mut image = vec![0u8; 0x1000];
    let mut word = |at: usize, value: u32| image[at..at + 4].copy_from_slice(&value.to_le_bytes());
    word(0x100, SRAM_BASE + SRAM_SIZE);
    word(0x104, (FLASH_BASE + 0x200) | 1);
    word(0x13C, (FLASH_BASE + 0x800) | 1);
    for (at, code) in [(0x200, program.as_slice()), (0x800, tick)] {
        for (i, half) in code.iter().enumerate() {
            image[at + i * 2..at + i * 2 + 2].copy_from_slice(&half.to_le_bytes());
        }
    }
    image
}

fn netlist(image: &[u8], pins: &str, others: &str) -> Netlist {
    let json = format!(
        r#"{{"components":[],"devices":[{{"type":"pico","name":"U1","firmware":{},
            "pins":{{{pins}}},"wake":"w"}}{others}]}}"#,
        serde_json::to_string(image).unwrap()
    );
    serde_json::from_str(&json).unwrap()
}

/// When each net changed to a level, over a run of `stop` seconds.
fn edges<const N: usize>(netlist: &Netlist, stop: f64, names: [&str; N]) -> [Vec<(f64, Logic)>; N] {
    let mut circuit = netlist.compile().unwrap();
    let run = Simulator::default().transient(&mut circuit, TransientConfig::new(stop)).unwrap();
    names.map(|name| {
        let net = run.net_names.iter().position(|n| n == name).unwrap();
        let levels = run.digital[net].iter().copied();
        levels.filter(|(_, level)| matches!(level, Logic::Low | Logic::High)).collect()
    })
}

#[test]
fn an_input_is_read_when_it_changes_and_not_before() {
    // GP3 an output, then for ever: GP3 as GP2 reads.
    let body = [
        str_imm(1, 0, 0),
        str_imm(3, 2, 0x24),
        ldr_imm(4, 2, 4),
        lsls(4, 4, 29),
        lsrs(4, 4, 31),
        lsls(4, 4, 3),
        str_imm(4, 2, 0x10),
        b(-10),
    ];
    let image = image(&[ctrl(3), 5, SIO, 1 << 3], &body, &[]);
    let clock = r#",{"type":"clock","name":"CLK","output":"in","frequency":5e4}"#;
    let nl = netlist(&image, r#""GP2":{"input":"in"},"GP3":{"output":"out"}"#, clock);
    let [given, mirrored] = edges(&nl, 1.04e-4, ["in", "out"]);

    assert_eq!(given.len(), 11, "{given:?}");
    assert_eq!(mirrored.len(), given.len(), "{mirrored:?}");
    // The first level is there before the program drives anything.
    for (&(at, level), &(seen, copy)) in given.iter().zip(&mirrored).skip(1) {
        assert_eq!(copy, level);
        assert!(seen > at && seen - at < 30.0 / 125e6, "{at} was copied at {seen}");
    }
}

#[test]
fn a_pin_toggled_by_systick_keeps_the_chip_s_time() {
    // GP25 an output, SysTick every 1250 cycles of 125 MHz, then asleep.
    let body = [
        str_imm(1, 0, 0),
        str_imm(3, 2, 0x24),
        str_imm(5, 4, 4),
        str_imm(5, 4, 8),
        str_imm(6, 4, 0),
        wfi(),
        b(-2),
    ];
    let tick = [str_imm(3, 2, 0x1C), bx(14)];
    let image = image(&[ctrl(25), 5, SIO, 1 << 25, 0xE000_E010, 1249, 7], &body, &tick);
    let [out] = edges(&netlist(&image, r#""GP25":{"output":"led"}"#, ""), 1e-4, ["led"]);

    assert_eq!(out.len(), 10, "{out:?}");
    for pair in out[1..].windows(2) {
        assert_ne!(pair[0].1, pair[1].1);
        assert!((pair[1].0 - pair[0].0 - 1e-5).abs() < 1e-12, "{pair:?}");
    }
}

#[test]
fn a_pin_the_pico_does_not_have_is_refused() {
    let nl = netlist(&[], r#""GP30":{"output":"out"}"#, "");
    let error = nl.compile().unwrap_err().to_string();
    assert!(error.contains("a Pico has no pin 'GP30'"), "{error}");
}

#[test]
fn the_adc_reads_the_voltage_on_its_pin() {
    // GP25 an output, GP26 converted again and again: GP25 as bit 11 of it.
    let body = [
        str_imm(1, 0, 0),
        str_imm(3, 2, 0x24),
        str_imm(5, 4, 0),
        ldr_imm(6, 4, 0),
        lsrs(6, 6, 9),
        b_if(3, -4),
        ldr_imm(6, 4, 4),
        lsrs(6, 6, 11),
        lsls(6, 6, 25),
        str_imm(6, 2, 0x10),
        b(-16),
    ];
    let cs = 0x4004_C000;
    let image = image(&[ctrl(25), 5, SIO, 1 << 25, cs, 5], &body, &[]);
    for (top, high) in [(10_000, false), (1_000, true)] {
        // 3.3 V through `top` into 2 kOhm: 0.55 V, then 2.2 V.
        let json = format!(
            r#"{{"components":[
                {{"type":"voltage_source","name":"V1","plus":"v","minus":"gnd","waveform":{{"type":"dc","value":3.3}}}},
                {{"type":"resistor","name":"R1","a":"v","b":"mid","resistance":{top}}},
                {{"type":"resistor","name":"R2","a":"mid","b":"gnd","resistance":2000}}],
            "devices":[{{"type":"pico","name":"U1","firmware":{},
                "pins":{{"GP25":{{"output":"led"}},"GP26":{{"analog":"mid"}}}},"wake":"w"}}]}}"#,
            serde_json::to_string(&image).unwrap()
        );
        let [led] = edges(&serde_json::from_str(&json).unwrap(), 1e-4, ["led"]);
        assert_eq!(led.last().map(|e| e.1), Some(Logic::from_bool(high)), "{top}: {led:?}");
    }
}

#[test]
fn the_pwm_drives_its_net_at_the_frequency_and_duty_set() {
    // GP25 to the PWM, which it is output B of slice 4: 1 MHz of counts, 1000
    // of them a period, high for 250.
    let body = [
        str_imm(1, 0, 0),
        str_imm(3, 2, 4),
        str_imm(4, 2, 0x10),
        str_imm(5, 2, 0x0C),
        movs(6, 1),
        str_imm(6, 2, 0),
        wfi(),
        b(-2),
    ];
    let slice = 0x4005_0000 + 4 * 0x14;
    let image = image(&[ctrl(25), 4, slice, 125 << 4, 999, 250 << 16], &body, &[]);
    let [out] = edges(&netlist(&image, r#""GP25":{"output":"led"}"#, ""), 3.5e-3, ["led"]);
    let rises: Vec<f64> = out.iter().filter(|e| e.1 == Logic::High).map(|e| e.0).collect();
    assert_eq!(rises.len(), 4, "{out:?}");
    for pair in rises.windows(2) {
        assert!((pair[1] - pair[0] - 1e-3).abs() < 2e-8, "{rises:?}");
    }
    for &rise in &rises {
        let fall = out.iter().find(|e| e.0 > rise).unwrap();
        assert!((fall.0 - rise - 250e-6).abs() < 2e-8, "{out:?}");
    }
}
