//! Tests of what an ATmega2560 has that an ATmega328P has not, through its
//! registers and its pins only. The addresses, pins and vectors here are written
//! down again from the datasheet (Atmel-2549Q), not taken from `chip.rs`.

use super::adc::AnalogLevels;
use super::asm::*;
use super::chip::{Atmega328p, Atmega2560, Bits, Chip, Model};
use super::machine::{Machine, PinLevels, Stop, Watch, flash_words};

type Mega = Machine<Atmega2560>;

const PORTS: [char; 11] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L'];
/// PINx of each: DDRx and PORTx are the two after it.
const PINX: [u16; 11] = [0x20, 0x23, 0x26, 0x29, 0x2C, 0x2F, 0x32, 0x100, 0x103, 0x106, 0x109];

/// A Mega whose flash holds `code` from each word address given with it.
fn mega_with(code: &[(usize, &[u16])]) -> Mega {
    let end = code.iter().map(|(at, words)| at + words.len()).max().unwrap_or(0);
    let mut words = vec![0; end];
    for (at, part) in code {
        words[*at..at + part.len()].copy_from_slice(part);
    }
    let image: Vec<u8> = words.iter().flat_map(|w: &u16| w.to_le_bytes()).collect();
    Mega::new(flash_words::<Atmega2560>(&image), 0, 16e6)
}

fn mega(words: &[u16]) -> Mega {
    mega_with(&[(0, words)])
}

/// Run one instruction, or one interrupt with it; returns the cycles it took.
fn step(m: &mut Mega) -> u64 {
    let before = m.cycle;
    let _ = m.run(m.cycle + 1, &Watch::default());
    assert!(m.fault().is_none(), "{m:?}");
    m.cycle - before
}

/// The analog inputs, if it asks, are all at zero.
fn run_until_cycle(m: &mut Mega, cycle: u64) {
    while m.cycle < cycle {
        match m.run(cycle, &Watch::default()) {
            Stop::Sample(_) => m.give_adc_levels(AnalogLevels::default()),
            Stop::Idle => m.cycle = cycle,
            _ => {}
        }
        assert!(m.fault().is_none(), "{m:?}");
    }
}

/// The mask of a pin, by its name in the datasheet.
fn pin(name: &str) -> u128 {
    1 << Model::Atmega2560.pin(name).unwrap_or_else(|| panic!("{name}")).number()
}

/// PORTx or DDRx of a pin, and its bit.
fn register(name: &str, offset: u16) -> (u16, u8) {
    let port = PORTS.iter().position(|&p| name.chars().nth(1) == Some(p)).unwrap();
    (PINX[port] + offset, 1 << (name.as_bytes()[2] - b'0'))
}

fn make_output(m: &mut Mega, name: &str) {
    let (ddr, bit) = register(name, 1);
    let old = m.read(ddr);
    m.write(ddr, old | bit);
}

fn levels(high: u128) -> PinLevels<u128> {
    PinLevels { high, floating: 0 }
}

fn elpm(d: u16) -> u16 {
    0x9006 | d << 4
}
fn elpm_inc(d: u16) -> u16 {
    0x9007 | d << 4
}
const ELPM_R0: u16 = 0x95D8;
const EIJMP: u16 = 0x9419;
const EICALL: u16 = 0x9519;
const RAMPZ: u16 = 0x5B;
const EIND: u16 = 0x5C;

fn point_z(m: &mut Mega, z: u16) {
    [m.data[30], m.data[31]] = z.to_le_bytes();
}

#[test]
fn every_call_and_return_moves_three_bytes_and_takes_a_cycle_more() {
    let call_to = call(0x1_2345);
    // The instruction, its cycles, and where it goes from word 0x10000.
    for (words, cycles, to) in [
        (call_to.to_vec(), 5, 0x1_2345),
        (vec![rcall(9)], 4, 0x1_000A),
        // ICALL reaches only the first 64 K words, whatever EIND holds.
        (vec![icall()], 4, 0x0_4321),
        (vec![EICALL], 4, 0x1_4321),
    ] {
        let mut m = mega_with(&[(0x1_0000, &words), (to, &[ret()])]);
        m.pc = 0x1_0000;
        m.write(EIND, 1);
        point_z(&mut m, 0x4321);
        assert_eq!(step(&mut m), cycles, "{words:04x?}");
        assert_eq!((m.pc as usize, m.sp), (to, 0x21FF - 3), "{words:04x?}");
        // The low byte went first, to the highest address.
        let back = 0x1_0000 + words.len() as u32;
        assert_eq!(m.data[0x21FD..=0x21FF], back.to_be_bytes()[1..], "{words:04x?}");
        assert_eq!(step(&mut m), 5, "RET");
        assert_eq!((m.pc, m.sp), (back, 0x21FF));
    }
}

#[test]
fn the_extended_jump_goes_where_eind_and_z_point_and_the_plain_one_does_not() {
    for (op, to) in [(EIJMP, 0x1_8000), (ijmp(), 0x0_8000)] {
        let mut m = mega(&[op]);
        m.write(EIND, 1);
        point_z(&mut m, 0x8000);
        assert_eq!(step(&mut m), 2);
        assert_eq!(m.pc, to);
    }
    // A jump past the first 128 KB, and a relative one back over the end.
    let mut m = mega_with(&[(0, &jmp(0x1_FFFF)), (0x1_FFFF, &[rjmp(3)])]);
    assert_eq!(step(&mut m), 3);
    assert_eq!(m.pc, 0x1_FFFF);
    step(&mut m);
    assert_eq!(m.pc, 3);
}

#[test]
fn elpm_reads_all_of_the_flash_and_lpm_the_first_64_kb() {
    let mut code = vec![0u16; 4];
    code.copy_from_slice(&[elpm_inc(16), elpm(17), ELPM_R0, lpm_z(18)]);
    // Bytes 0x1FFFF and 0x20000 are either side of the third 64 KB.
    let mut m = mega_with(&[(0, &code), (0x8000 - 0x10, &[0; 1]), (0xFFFF, &[0xAB00, 0x00CD])]);
    m.write(RAMPZ, 1);
    point_z(&mut m, 0xFFFF);
    assert_eq!(step(&mut m), 3);
    assert_eq!(m.data[16], 0xAB);
    assert_eq!((m.read(RAMPZ), m.data[30], m.data[31]), (2, 0, 0), "the carry is in RAMPZ");
    assert_eq!(step(&mut m), 3);
    assert_eq!(m.data[17], 0xCD);
    step(&mut m);
    assert_eq!(m.data[0], 0xCD);
    step(&mut m);
    assert_eq!(m.data[18], elpm_inc(16) as u8, "byte 0, not byte 0x20000");
    m.write(RAMPZ, 0xFF);
    m.write(EIND, 0xFF);
    assert_eq!((m.read(RAMPZ), m.read(EIND)), (3, 1), "only the bits there are");
}

#[test]
fn an_interrupt_takes_five_cycles_and_reti_five() {
    let mut m = mega_with(&[(0, &[sei(), nop(), nop()]), (0x2E, &[reti()])]);
    m.write(0x6E, 0x01); // TIMSK0: TOIE0
    m.write(0x46, 0xFF);
    m.write(0x45, 0x01); // TCCR0B: no prescaler, so it overflows at once
    step(&mut m);
    step(&mut m);
    let before = m.cycle;
    assert_eq!(step(&mut m), 5);
    assert_eq!((m.pc, m.cycle - before), (0x2E, 5), "TIMER0_OVF is vector 23");
    assert_eq!(m.sp, 0x21FC);
    assert_eq!(step(&mut m), 5);
    assert_eq!((m.pc, m.sp), (2, 0x21FF));
}

#[test]
fn eight_kilobytes_of_ram_start_after_the_extended_io() {
    let mut m = mega(&[]);
    for address in [0x200, 0x8FF, 0x900, 0x21FF] {
        m.write(address, 0x5A);
        assert_eq!(m.read(address), 0x5A, "{address:#x}");
    }
    m.write(0x2200, 0x5A);
    assert_eq!(m.read(0x2200), 0, "nothing there without external memory");
    assert_eq!(m.registers().1, 0x21FF, "SP at reset");
    m.write(0x12A, 0x77); // OCR5BL
    m.write(0x101, 0xFF); // DDRH
    m.reset(100, 0x02);
    assert_eq!((m.read(0x200), m.read(0x21FF)), (0x5A, 0x5A), "a reset leaves SRAM alone");
    assert_eq!((m.read(0x12A), m.read(0x101)), (0, 0), "and not the registers");
}

#[test]
fn each_port_has_its_three_registers_and_its_pins() {
    let mut m = mega(&[]);
    for (port, pinx) in PORTS.into_iter().zip(PINX) {
        let bits = if port == 'G' { 0x3F } else { 0xFF };
        let all = (0..8).filter(|b| bits >> b & 1 != 0);
        let mask: u128 = all.map(|b| pin(&format!("P{port}{b}"))).sum();
        m.write(pinx + 1, 0xFF);
        m.write(pinx + 2, 0xFF);
        assert_eq!((m.read(pinx + 1), m.read(pinx + 2)), (bits, bits), "DDR{port}, PORT{port}");
        assert_eq!(m.outputs().driven, mask, "port {port}");
        assert_eq!(m.outputs().level, mask, "port {port}");
        assert_eq!(m.read(pinx), bits, "PIN{port}");
        // Ones written to PINx toggle PORTx.
        m.write(pinx, 0x05);
        assert_eq!(m.read(pinx + 2), bits & !0x05, "PORT{port}");
        // Inputs again: what is outside, not what PORTx says.
        m.write(pinx + 1, 0);
        m.set_inputs(levels(pin(&format!("P{port}2"))), m.cycle);
        assert_eq!(m.read(pinx), 0x04, "PIN{port}");
        m.write(pinx + 2, 0);
        m.set_inputs(PinLevels::default(), m.cycle);
    }
}

#[test]
fn sbi_on_pinx_toggles_a_port_the_smaller_chip_has_not() {
    for (port, pinx) in [('A', 0x20), ('E', 0x2C), ('F', 0x2F), ('G', 0x32)] {
        let mut m = mega(&[sbi(pinx - 0x20, 3)]);
        m.write(pinx + 2, 0x81 & if port == 'G' { 0x3F } else { 0xFF });
        let before = m.read(pinx + 2);
        step(&mut m);
        assert_eq!(m.read(pinx + 2), before | 0x08, "PORT{port}");
    }
}

/// TCCRnA of each timer.
const TCCRA: [u16; 6] = [0x44, 0x80, 0xB0, 0x90, 0xA0, 0x120];

/// Where TCCRnB, TCNTn and OCRnA are: together in the 8-bit ones, with a high
/// byte each in the 16-bit ones.
fn wide(t: usize) -> bool {
    !matches!(t, 0 | 2)
}

#[test]
fn each_compare_output_has_its_pin() {
    for (t, ch, name) in [
        (0, 0, "PB7"),
        (0, 1, "PG5"),
        (1, 0, "PB5"),
        (1, 1, "PB6"),
        (1, 2, "PB7"),
        (2, 0, "PB4"),
        (2, 1, "PH6"),
        (3, 0, "PE3"),
        (3, 1, "PE4"),
        (3, 2, "PE5"),
        (4, 0, "PH3"),
        (4, 1, "PH4"),
        (4, 2, "PH5"),
        (5, 0, "PL3"),
        (5, 1, "PL4"),
        (5, 2, "PL5"),
    ] {
        let mut m = mega(&[]);
        make_output(&mut m, name);
        assert_eq!(m.outputs().level, 0, "{name}");
        // COMnx = 01, toggle on a match, and then a match forced. The strobes are
        // in TCCRnC of a 16-bit timer and TCCRnB of the others.
        m.write(TCCRA[t], 0x40 >> (2 * ch));
        m.write(TCCRA[t] + if wide(t) { 2 } else { 1 }, 0x80 >> ch);
        assert_eq!(m.outputs().level, pin(name), "OC{t}{}", ['A', 'B', 'C'][ch]);
    }
}

#[test]
fn channel_c_does_pwm_from_its_own_compare_register() {
    // Fast PWM to 0xFF on OC5C (PL5), 64 cycles high of 256.
    let mut m = mega(&[idle()]);
    make_output(&mut m, "PL5");
    m.write(0x12D, 0x00);
    m.write(0x12C, 63); // OCR5C
    m.write(0x120, 0x09); // COM5C1, WGM50
    m.write(0x121, 0x09); // WGM52, clk/1
    let mut high = 0;
    for cycle in 1000..1000 + 2560 {
        run_until_cycle(&mut m, cycle);
        high += u32::from((m.outputs().level & pin("PL5")).any());
    }
    assert!((620..=660).contains(&high), "{high} of 2560 cycles high");
}

#[test]
fn oc0a_and_oc1c_modulate_each_other_on_pb7() {
    // The datasheet's "Output Compare Modulator": AND while PORTB7 is clear, OR
    // while it is set, and only with both connected.
    for (port, zero, one, level) in [
        (0, false, false, false),
        (0, true, false, false),
        (0, false, true, false),
        (0, true, true, true),
        (1, false, false, false),
        (1, true, false, true),
        (1, false, true, true),
        (1, true, true, true),
    ] {
        let mut m = mega(&[]);
        make_output(&mut m, "PB7");
        m.write(0x25, port << 7);
        m.write(0x44, 0x40); // COM0A0
        m.write(0x80, 0x04); // COM1C0
        if zero {
            m.write(0x45, 0x80); // FOC0A
        }
        if one {
            m.write(0x82, 0x20); // FOC1C
        }
        let what = format!("PORTB7 {port}, OC0A {zero}, OC1C {one}");
        assert_eq!((m.outputs().level & pin("PB7")).any(), level, "{what}");
    }
}

#[test]
fn each_wide_timer_has_its_own_temp() {
    let mut m = mega(&[]);
    m.write(0x85, 0x12); // TCNT1H
    m.write(0x95, 0x34); // TCNT3H
    m.write(0xA5, 0x56); // TCNT4H
    m.write(0x125, 0x78); // TCNT5H
    for (at, low, whole) in
        [(0x84, 1, 0x1201), (0x94, 2, 0x3402), (0xA4, 3, 0x5603), (0x124, 4, 0x7804)]
    {
        m.write(at, low);
        assert_eq!(u16::from(m.read(at)) | u16::from(m.read(at + 1)) << 8, whole, "{at:#x}");
    }
}

/// UCSRnA of each USART, its RXD and its TXD.
const USARTS: [(u16, &str, &str); 4] =
    [(0xC0, "PE0", "PE1"), (0xC8, "PD2", "PD3"), (0xD0, "PH0", "PH1"), (0x130, "PJ0", "PJ1")];

#[test]
fn each_usart_sends_on_its_pin_and_is_logged_as_itself() {
    for (n, (base, _, txd)) in USARTS.into_iter().enumerate() {
        let mut m = mega(&[idle()]);
        m.write(base + 1, 0x08); // TXENn
        assert_eq!(m.outputs().driven, pin(txd), "TXD{n}");
        m.write(base + 6, b'M');
        run_until_cycle(&mut m, 400);
        let sent: Vec<_> = m.serial.iter().map(|&(_, port, byte)| (port, byte)).collect();
        assert_eq!(sent, [(n as u8, b'M')]);
        assert_eq!(m.read(base) & 0x60, 0x60, "TXC{n} and UDRE{n}");
    }
}

#[test]
fn each_usart_receives_on_its_pin() {
    for (n, (base, rxd, _)) in USARTS.into_iter().enumerate() {
        let mut m = mega(&[idle()]);
        let idle_line = levels(pin(rxd));
        m.set_inputs(idle_line, 0);
        m.write(base + 1, 0x10); // RXENn, 16 cycles a bit
        assert_eq!(m.receive_bit_cycles(n), Some(16));
        // 0x4D, least significant bit first, between a start and a stop bit.
        let frame = [0, 1, 0, 1, 1, 0, 0, 1, 0, 1];
        for (bit, level) in frame.into_iter().enumerate() {
            run_until_cycle(&mut m, 100 + 16 * bit as u64);
            m.set_inputs(if level == 1 { idle_line } else { levels(0) }, m.cycle);
        }
        run_until_cycle(&mut m, 400);
        assert_eq!(m.read(base) & 0x80, 0x80, "RXC{n}");
        assert_eq!(m.read(base + 6), 0x4D, "UDR{n}");
        for (other, (base, ..)) in USARTS.into_iter().enumerate() {
            assert_eq!(m.read(base) & 0x80, 0, "RXC{other} after USART{n}");
        }
    }
}

#[test]
fn spi_and_i2c_are_on_their_own_pins() {
    let mut m = mega(&[]);
    for name in ["PB0", "PB1", "PB2", "PB3"] {
        make_output(&mut m, name);
    }
    m.write(0x4C, 0x5C); // SPE, MSTR, CPOL, CPHA: SCK idles high
    let out = m.outputs();
    assert_eq!(out.driven, pin("PB0") | pin("PB1") | pin("PB2"), "MISO is an input");
    assert_eq!(out.level & pin("PB1"), pin("PB1"));

    let mut m = mega(&[]);
    make_output(&mut m, "PD0");
    make_output(&mut m, "PD1");
    m.write(0xBC, 0x04); // TWEN
    assert_eq!(m.outputs().driven, 0, "the TWI lets both go");
}

/// Set I and see which vector is taken, by its number in the datasheet less one.
fn vector_taken(m: &mut Mega) -> Option<u32> {
    m.write(0x5F, 0x80);
    let before = m.registers().1;
    for _ in 0..4 {
        step(m);
        if m.registers().1 != before {
            return Some(m.pc / 2);
        }
    }
    None
}

#[test]
fn every_timer_interrupt_has_its_vector() {
    // The flag's bit, and the vector of it in each timer.
    for (flag, what, vectors) in [
        (5, "CAPT", [None, Some(16), None, Some(31), Some(41), Some(46)]),
        (1, "COMPA", [Some(21), Some(17), Some(13), Some(32), Some(42), Some(47)]),
        (2, "COMPB", [Some(22), Some(18), Some(14), Some(33), Some(43), Some(48)]),
        (3, "COMPC", [None, Some(19), None, Some(34), Some(44), Some(49)]),
        (0, "OVF", [Some(23), Some(20), Some(15), Some(35), Some(45), Some(50)]),
    ] {
        for (t, vector) in vectors.into_iter().enumerate() {
            let Some(vector) = vector else { continue };
            let mut m = mega(&[rjmp(-1)]);
            m.raise_timer_flags(t, 1 << flag);
            m.write(0x6E + t as u16, 1 << flag); // TIMSKn
            assert_eq!(vector_taken(&mut m), Some(vector), "TIMER{t}_{what}");
            assert_eq!(m.read(0x35 + t as u16) & 1 << flag, 0, "TIFR{t} is cleared");
        }
    }
}

#[test]
fn every_usart_interrupt_has_its_vector() {
    for ((base, ..), [empty, sent]) in
        USARTS.into_iter().zip([[26, 27], [37, 38], [52, 53], [55, 56]])
    {
        let mut m = mega(&[rjmp(-1)]);
        m.write(base + 1, 0x28); // UDRIEn, TXENn
        assert_eq!(vector_taken(&mut m), Some(empty), "{base:#x}");
        let mut m = mega(&[rjmp(-1)]);
        m.write(base + 1, 0x48); // TXCIEn, TXENn
        m.write(base + 6, 0);
        run_until_cycle(&mut m, 400);
        assert_eq!(vector_taken(&mut m), Some(sent), "{base:#x}");
    }
}

#[test]
fn every_external_interrupt_has_its_pin_and_its_vector() {
    for (n, name) in ["PD0", "PD1", "PD2", "PD3", "PE4", "PE5", "PE6", "PE7"].iter().enumerate() {
        // Rising, falling, both: ISCn = 11, 10, 01, in EICRA for the first four
        // and EICRB for the others.
        for (sense, rises, falls) in [(3, true, false), (2, false, true), (1, true, true)] {
            let mut m = mega(&[rjmp(-1)]);
            m.write(0x69 + n as u16 / 4, sense << (2 * (n % 4)));
            m.write(0x3D, 1 << n); // EIMSK
            m.set_inputs(levels(pin(name)), m.cycle);
            assert_eq!(m.read(0x3C) != 0, rises, "INT{n}, sense {sense}, rising");
            m.write(0x3C, 0xFF);
            m.set_inputs(levels(0), m.cycle);
            assert_eq!(m.read(0x3C) != 0, falls, "INT{n}, sense {sense}, falling");
            if falls {
                assert_eq!(vector_taken(&mut m), Some(1 + n as u32), "INT{n}");
            }
        }
        // And while it is low, with no flag at all.
        let mut m = mega(&[rjmp(-1)]);
        m.set_inputs(levels(!0), 0);
        m.write(0x3D, 1 << n);
        assert_eq!(vector_taken(&mut m), None, "INT{n} high");
        m.set_inputs(levels(!pin(name)), m.cycle);
        assert_eq!(vector_taken(&mut m), Some(1 + n as u32), "INT{n} low");
    }
}

#[test]
fn every_pin_change_interrupt_has_its_pin_and_its_group() {
    let port = |p: char, bits: std::ops::Range<u8>| bits.map(move |b| format!("P{p}{b}"));
    let pins: Vec<String> = port('B', 0..8)
        .chain(port('E', 0..1))
        .chain(port('J', 0..7))
        .chain(port('K', 0..8))
        .collect();
    assert_eq!(pins.len(), 24);
    for (n, name) in pins.iter().enumerate() {
        let group = n / 8;
        let mut m = mega(&[rjmp(-1)]);
        m.write(0x68, 7); // PCICR
        m.write(0x6B + group as u16, 1 << (n % 8)); // PCMSKn
        m.set_inputs(levels(!pin(name)), 0);
        // From all low to all high but this one: only its own bit counts.
        assert_eq!(m.read(0x3B), 0, "PCINT{n} answers to another pin");
        m.set_inputs(levels(!0), 0);
        assert_eq!(vector_taken(&mut m), Some(9 + group as u32), "PCINT{n}, {name}");
    }
}

#[test]
fn the_other_interrupts_have_their_vectors() {
    // SPI, after a byte.
    let mut m = mega(&[rjmp(-1)]);
    make_output(&mut m, "PB0");
    m.write(0x4C, 0xD0);
    m.write(0x4E, 0);
    run_until_cycle(&mut m, 100);
    assert_eq!(vector_taken(&mut m), Some(24), "SPI_STC");
    // ADC, after a conversion.
    let mut m = mega(&[rjmp(-1)]);
    m.write(0x7A, 0xC8);
    run_until_cycle(&mut m, 200);
    assert_eq!(vector_taken(&mut m), Some(29), "ADC");
    // EEPROM, ready from the start.
    let mut m = mega(&[rjmp(-1)]);
    m.write(0x3F, 0x08);
    assert_eq!(vector_taken(&mut m), Some(30), "EE_READY");
    // TWI, after a start.
    let mut m = mega(&[rjmp(-1)]);
    m.write(0xBC, 0xA5);
    run_until_cycle(&mut m, 1000);
    assert_eq!(vector_taken(&mut m), Some(39), "TWI");
    // The watchdog, in 16 ms.
    let mut m = mega(&[rjmp(-1)]);
    m.write(0x60, 0x18);
    m.write(0x60, 0x40);
    run_until_cycle(&mut m, 400_000);
    assert_eq!(vector_taken(&mut m), Some(12), "WDT");
}

#[test]
fn the_lower_vector_is_served_first() {
    // One of everything that is easy to have pending at once.
    let mut m = mega(&[rjmp(-1)]);
    for t in 0..6 {
        m.raise_timer_flags(t, 1);
        m.write(0x6E + t as u16, 1);
    }
    for (base, ..) in USARTS {
        m.write(base + 1, 0x28);
    }
    m.write(0x3F, 0x08);
    let mut taken = Vec::new();
    for _ in 0..11 {
        let vector = vector_taken(&mut m).unwrap();
        taken.push(vector);
        // What has no flag to clear is switched off, or it would come again.
        match vector {
            26 => m.write(0xC1, 0),
            37 => m.write(0xC9, 0),
            52 => m.write(0xD1, 0),
            55 => m.write(0x131, 0),
            30 => m.write(0x3F, 0),
            _ => {}
        }
        m.pc = 0;
    }
    assert_eq!(taken, [15, 20, 23, 26, 30, 35, 37, 45, 50, 52, 55]);
}

#[test]
fn didr_reads_the_analog_pins_as_zero() {
    let mut m = mega(&[]);
    m.set_inputs(levels(!0), 0);
    m.write(0x7E, 0x81); // DIDR0: ADC7 and ADC0, on port F
    m.write(0x7D, 0x03); // DIDR2: ADC9 and ADC8, on port K
    assert_eq!((m.read(0x2F), m.read(0x106)), (0x7E, 0xFC));
    assert_eq!(m.read(0x26), 0xFF, "port C has nothing to do with it");
}

#[test]
fn the_smaller_chip_has_none_of_it() {
    let mut m = Machine::<Atmega328p>::new(flash_words::<Atmega328p>(&[]), 0, 16e6);
    // Nothing behind these addresses there; 0x100 on is its SRAM.
    for address in [0x20, 0x21, 0x22, 0x2E, 0x34, 0x6A, 0x71, 0x90, 0xA0, 0xC9, 0xD1] {
        m.write(address, 0xFF);
    }
    for address in 0x100..0x140 {
        m.write(address, 0xFF);
        assert_eq!(m.read(address), 0xFF, "{address:#x}");
    }
    assert_eq!(m.outputs().driven, 0);
    assert_eq!(Atmega328p::USARTS.len(), 1);
}
