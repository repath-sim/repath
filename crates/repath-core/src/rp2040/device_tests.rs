//! A Pico in a netlist: its pins against the circuit's clock, and its own.

use super::Pico;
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

#[test]
fn bytes_go_from_one_uart_to_the_other_through_their_nets() {
    // UART0 sends "Hi" out of GP0, UART1 reads GP5 and sends it back out of GP4.
    let body = [
        str_imm(1, 0, 0),
        str_imm(1, 0, 32),
        str_imm(1, 2, 0),
        // Both: a divisor of 68, 8N1 with FIFOs, enabled.
        str_imm(5, 3, 0x24),
        str_imm(5, 4, 0x24),
        str_imm(6, 3, 0x2C),
        str_imm(6, 4, 0x2C),
        str_imm(7, 3, 0x30),
        str_imm(7, 4, 0x30),
        movs(0, b'H'.into()),
        str_imm(0, 3, 0),
        movs(0, b'i'.into()),
        str_imm(0, 3, 0),
        // While `RXFE`, wait; then from UART1's `DR` to its `DR`.
        ldr_imm(0, 4, 0x18),
        movs(1, 0x10),
        tst(0, 1),
        b_if(1, -6),
        ldr_imm(0, 4, 0),
        str_imm(0, 4, 0),
        b(-12),
    ];
    let literals = [ctrl(0), 2, ctrl(5), 0x4003_4000, 0x4003_8000, 68, 0x70, 0x301];
    let image = image(&literals, &body, &[]);
    let pins = r#""GP0":{"output":"a"},"GP5":{"input":"a"},"GP4":{"output":"b"}"#;
    let netlist = netlist(&image, pins, "");
    let mut circuit = netlist.compile().unwrap();
    Simulator::default().transient(&mut circuit, TransientConfig::new(6e-4)).unwrap();
    let pico = circuit.digital.device("U1").unwrap().as_any().downcast_ref::<Pico>().unwrap();
    let said = |port| -> Vec<u8> {
        pico.serial_from(0).iter().filter(|b| b.port == port).map(|b| b.byte).collect()
    };
    assert_eq!((said(0), said(1)), (b"Hi".to_vec(), b"Hi".to_vec()));
}

#[test]
fn what_spi_sends_comes_back_along_a_wire() {
    // SPI0 sends `O` from GP3 to GP0; what it reads back goes out of UART1.
    let body = [
        str_imm(1, 0, 0),
        str_imm(1, 0, 24),
        str_imm(7, 2, 0),
        // SPI: 8 bits, a prescale of 8, enabled. UART1: 8N1, a divisor of 68.
        str_imm(5, 3, 0x10),
        movs(0, 7),
        str_imm(0, 3, 0),
        movs(0, 2),
        str_imm(0, 3, 4),
        movs(0, 68),
        str_imm(0, 4, 0x24),
        movs(0, 0x70),
        str_imm(0, 4, 0x2C),
        str_imm(6, 4, 0x30),
        movs(0, b'O'.into()),
        str_imm(0, 3, 8),
        // While `RNE` is clear, wait.
        ldr_imm(0, 3, 0x0C),
        movs(1, 4),
        tst(0, 1),
        b_if(0, -6),
        ldr_imm(0, 3, 8),
        str_imm(0, 4, 0),
        wfi(),
        b(-2),
    ];
    let literals = [ctrl(0), 1, ctrl(4), 0x4003_C000, 0x4003_8000, 8, 0x301, 2];
    let image = image(&literals, &body, &[]);
    let pins = r#""GP3":{"output":"m"},"GP0":{"input":"m"},"GP4":{"output":"tx"}"#;
    let mut circuit = netlist(&image, pins, "").compile().unwrap();
    Simulator::default().transient(&mut circuit, TransientConfig::new(2e-4)).unwrap();
    let pico = circuit.digital.device("U1").unwrap().as_any().downcast_ref::<Pico>().unwrap();
    let said: Vec<u8> = pico.serial_from(0).iter().map(|b| b.byte).collect();
    assert_eq!(said, b"O");
}

#[test]
fn a_module_on_the_pins_of_an_i2c_controller_answers() {
    // I2C0 on GP4 and GP5 writes a byte to 0x27; with it acknowledged, GP25
    // goes high.
    let body = [
        str_imm(1, 0, 0),
        str_imm(1, 2, 0),
        movs(0, 5),
        str_imm(0, 6, 0),
        str_imm(4, 3, 4),
        movs(0, 1),
        str_imm(0, 3, 0x6C),
        str_imm(5, 3, 0x10),
        // Until `STOP_DET`, and then `TX_ABRT` says whether it was refused.
        ldr_imm(0, 3, 0x34),
        lsls(0, 0, 22),
        b_if(5, -4),
        ldr_imm(0, 3, 0x34),
        lsls(0, 0, 25),
        b_if(4, 10),
        movs(0, 1),
        lsls(0, 0, 25),
        str_imm(0, 7, 0x24),
        str_imm(0, 7, 0x14),
        wfi(),
        b(-2),
    ];
    let literals = [ctrl(4), 3, ctrl(5), 0x4004_4000, 0x27, 0x208, ctrl(25), SIO];
    let image = image(&literals, &body, &[]);
    let pins = r#""GP4":{"input":"sda","output":"sda"},"GP5":{"input":"scl","output":"scl"},
                  "GP25":{"output":"led"}"#;
    for (sda, answered) in [("sda", true), ("elsewhere", false)] {
        let lcd = format!(
            r#",{{"type":"i2c_lcd","name":"LCD1","address":39,"sda":"{sda}","scl":"scl"}}"#
        );
        let mut circuit = netlist(&image, pins, &lcd).compile().unwrap();
        let config = TransientConfig::new(1e-4);
        let run = Simulator::default().transient(&mut circuit, config).unwrap();
        let led = run.net_names.iter().position(|n| n == "led").unwrap();
        let lit = run.digital[led].iter().any(|e| e.1 == Logic::High);
        assert_eq!(lit, answered, "SDA on {sda}");
        assert!(crate::i2c::find_lcd(&circuit.digital, "LCD1").is_some());
    }
}

#[test]
fn a_pad_s_pulls_close_their_nets_and_are_read_where_nothing_drives() {
    // GP2, which nothing drives, is pulled up, and GP3 puts out what it reads.
    let body = [
        str_imm(1, 0, 0),
        str_imm(3, 2, 0x24),
        str_imm(5, 4, 0),
        movs(6, 100),
        subs8(6, 1),
        b_if(1, -2),
        ldr_imm(6, 2, 4),
        lsls(6, 6, 29),
        lsrs(6, 6, 31),
        lsls(6, 6, 3),
        str_imm(6, 2, 0x10),
        b(-10),
    ];
    // GP2's pad with its pull-up, not its pull-down.
    let image = image(&[ctrl(3), 5, SIO, 1 << 3, 0x4001_C00C, 0x4A], &body, &[]);
    let pins = r#""GP2":{"input":"in","pullup":"up","pulldown":"down"},"GP3":{"output":"out"}"#;
    let [up, down, out] = edges(&netlist(&image, pins, ""), 2e-5, ["up", "down", "out"]);
    let levels = |edges: &[(f64, Logic)]| edges.iter().map(|e| e.1).collect::<Vec<_>>();
    assert_eq!(levels(&up), [Logic::Low, Logic::High]);
    assert_eq!(levels(&down), [Logic::High, Logic::Low]);
    assert_eq!(out.last().map(|e| e.1), Some(Logic::High), "{out:?}");
}

#[test]
fn a_uf2_file_is_loaded_as_the_flash_it_writes() {
    // GP25 an output, set high.
    let body = [str_imm(1, 0, 0), str_imm(3, 2, 0x24), str_imm(3, 2, 0x14), b(-2)];
    let image = image(&[ctrl(25), 5, SIO, 1 << 25], &body, &[]);
    let mut file = Vec::new();
    for (number, chunk) in image.chunks(256).enumerate() {
        let address = FLASH_BASE + 256 * number as u32;
        let header = [0x0A32_4655, 0x9E5D_5157, 0, address, chunk.len() as u32, 0, 0, 0];
        let mut block: Vec<u8> = header.iter().flat_map(|word| word.to_le_bytes()).collect();
        block.extend(chunk);
        block.resize(508, 0);
        block.extend(0x0AB1_6F30u32.to_le_bytes());
        file.extend(block);
    }
    let [out] = edges(&netlist(&file, r#""GP25":{"output":"led"}"#, ""), 1e-5, ["led"]);
    assert_eq!(out.last().map(|e| e.1), Some(Logic::High));
    // As the app gives it, in base64.
    let digits = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut text = String::new();
    for chunk in file.chunks(3) {
        let word = chunk.iter().enumerate().fold(0, |w, (i, &b)| w | u32::from(b) << (16 - 8 * i));
        for i in 0..4 {
            let digit = digits[(word >> (18 - 6 * i) & 63) as usize] as char;
            text.push(if i <= chunk.len() { digit } else { '=' });
        }
    }
    let given = r#"{"type":"pico","name":"U1","wake":"wake","firmware":"#;
    let json = format!(
        r#"{{"components":[],"devices":[{given}"{text}","pins":{{"GP25":{{"output":"led"}}}}}}]}}"#
    );
    let netlist_of_text: Netlist = serde_json::from_str(&json).unwrap();
    let [out] = edges(&netlist_of_text, 1e-5, ["led"]);
    assert_eq!(out.last().map(|e| e.1), Some(Logic::High));
    let cut = netlist(&file[..700], "", "").compile().map(|_| ()).unwrap_err();
    assert!(cut.to_string().contains("cut short"), "{cut}");
}
