//! The TM1637: an LED driver for up to six digits on two wires, CLK and DIO, as
//! on the four-digit display modules.
//!
//! From Titan Micro's datasheet, V2.4: a transfer starts with DIO falling while
//! CLK is high and ends with it rising while CLK is high. Bits go in on CLK's
//! rising edge, the lowest first. On the falling edge of the eighth the chip
//! pulls DIO low to acknowledge, and lets go on the falling edge of the ninth.
//! The first byte of a transfer is a command, by its two top bits: data (write
//! or read, the address going up or staying), address (C0H to C5H, the bytes
//! after it being what the digits light) and display control (on or off, and one
//! of eight pulse widths).
//!
//! Not modelled: the keys, which the display modules do not have, so that a
//! read gets the ones of no key; the digits being scanned in turn, so that the
//! current is steady; and the least times of the two wires. At power-up the
//! display is off, and the registers are blank here, which the sheet leaves open.

use crate::digital::{DigitalDevice, DigitalDomain, EvalCtx, Logic, NetId};

/// The digits it has registers for.
pub const DIGITS: usize = 6;
/// The pulse width of each brightness, in sixteenths.
pub const PULSE: [u8; 8] = [1, 2, 4, 10, 11, 12, 13, 14];
/// What it draws with nothing lit, in amps: the sheet's dynamic loss with the display off.
pub const IDLE: f64 = 5e-3;
/// What one lit segment adds at the widest pulse, in amps. Chosen so that 88:88
/// draws about the 80 mA that shops give for the four-digit module.
pub const SEGMENT: f64 = 2.6e-3;
/// From CLK falling to DIO pulled low, and to DIO let go: the sheet's most for both.
const PULL_DELAY: f64 = 100e-9;
const RELEASE_DELAY: f64 = 300e-9;

/// The registers, as the program has written them.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Registers {
    /// C0H to C5H, bit 0 the segment on SEG1.
    pub digits: [u8; DIGITS],
    pub on: bool,
    /// 0 to 7, the place of its width in [`PULSE`].
    pub brightness: u8,
}

impl Registers {
    /// What each digit lights: nothing while the display is off.
    pub fn lit(&self) -> [u8; DIGITS] {
        if self.on { self.digits } else { [0; DIGITS] }
    }

    /// The share of the time a lit segment is driven, of 1.
    pub fn duty(&self) -> f64 {
        f64::from(PULSE[usize::from(self.brightness & 7)]) / 16.0
    }

    /// What the chip and its display draw, in amps.
    pub fn current(&self) -> f64 {
        let segments: u32 = self.lit().iter().map(|digit| digit.count_ones()).sum();
        IDLE + SEGMENT * f64::from(segments) * self.duty() / (f64::from(PULSE[7]) / 16.0)
    }
}

/// What the next byte of a transfer is taken as.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Next {
    Command,
    Data,
    Nothing,
}

#[derive(Debug, Clone)]
pub struct Tm1637 {
    pub name: String,
    /// CLK, and DIO as it is read.
    inputs: [NetId; 2],
    /// DIO as it is pulled low.
    outputs: [NetId; 1],
    /// The levels last known on CLK and DIO.
    clk: Logic,
    dio: Logic,
    /// Between a start and a stop.
    open: bool,
    byte: u8,
    bits: u8,
    acking: bool,
    next: Next,
    address: u8,
    fixed: bool,
    registers: Registers,
    version: u64,
    changed_at: f64,
    draws: Vec<(f64, f64)>,
}

impl Tm1637 {
    pub fn new(name: impl Into<String>, clk: NetId, sense: NetId, data: NetId) -> Self {
        Self {
            name: name.into(),
            inputs: [clk, sense],
            outputs: [data],
            clk: Logic::Unknown,
            dio: Logic::Unknown,
            open: false,
            byte: 0,
            bits: 0,
            acking: false,
            next: Next::Nothing,
            address: 0,
            fixed: false,
            registers: Registers::default(),
            version: 0,
            changed_at: 0.0,
            draws: Vec::new(),
        }
    }

    pub fn registers(&self) -> &Registers {
        &self.registers
    }

    /// Changes whenever the registers do.
    pub fn version(&self) -> u64 {
        self.version
    }

    /// The instant of the last such change.
    pub fn changed_at(&self) -> f64 {
        self.changed_at
    }

    /// The eight bits of a byte are in.
    fn take(&mut self, now: f64) {
        let byte = self.byte;
        let before = self.registers;
        match self.next {
            Next::Command => {
                self.next = Next::Nothing;
                match byte >> 6 {
                    0b01 => self.fixed = byte & 0x04 != 0,
                    0b10 => {
                        self.registers.on = byte & 0x08 != 0;
                        self.registers.brightness = byte & 0x07;
                    }
                    0b11 => {
                        self.address = byte & 0x0F;
                        self.next = Next::Data;
                    }
                    _ => {}
                }
            }
            Next::Data => {
                // Past C5H there is no register, and the byte is dropped.
                if let Some(digit) = self.registers.digits.get_mut(usize::from(self.address)) {
                    *digit = byte;
                }
                if !self.fixed {
                    self.address = self.address.saturating_add(1);
                }
            }
            Next::Nothing => {}
        }
        if self.registers != before {
            self.version += 1;
            self.changed_at = now;
            self.draws.push((now, self.registers.current()));
        }
    }

    fn clock_rose(&mut self) {
        if self.open && !self.acking && self.bits < 8 {
            self.byte |= u8::from(self.dio == Logic::High) << self.bits;
            self.bits += 1;
        }
    }

    fn clock_fell(&mut self, ctx: &mut EvalCtx) {
        if self.acking {
            ctx.drive(0, self.outputs[0], Logic::HighZ, RELEASE_DELAY);
            self.acking = false;
            self.byte = 0;
            self.bits = 0;
        } else if self.bits == 8 {
            self.take(ctx.now);
            ctx.drive(0, self.outputs[0], Logic::Low, PULL_DELAY);
            self.acking = true;
        }
    }
}

/// The driver of a circuit by this name.
pub fn find<'a>(domain: &'a DigitalDomain, name: &str) -> Option<&'a Tm1637> {
    domain.device(name)?.as_any().downcast_ref::<Tm1637>()
}

impl DigitalDevice for Tm1637 {
    fn name(&self) -> &str {
        &self.name
    }
    fn kind(&self) -> &'static str {
        "tm1637"
    }
    fn input_nets(&self) -> &[NetId] {
        &self.inputs
    }
    fn output_nets(&self) -> &[NetId] {
        &self.outputs
    }

    fn initialize(&mut self, ctx: &mut EvalCtx) {
        self.reset();
        ctx.drive(0, self.outputs[0], Logic::HighZ, 0.0);
        self.clk = ctx.read(self.inputs[0]);
        self.dio = ctx.read(self.inputs[1]);
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        let known = |level: Logic, was: Logic| match level {
            Logic::Low | Logic::High => level,
            Logic::Unknown | Logic::HighZ => was,
        };
        let clk = known(ctx.read(self.inputs[0]), self.clk);
        let dio = known(ctx.read(self.inputs[1]), self.dio);
        let (clk_was, dio_was) = (self.clk, self.dio);
        (self.clk, self.dio) = (clk, dio);
        match (clk_was, clk) {
            (Logic::Low, Logic::High) => self.clock_rose(),
            (Logic::High, Logic::Low) => self.clock_fell(ctx),
            (Logic::High, Logic::High) => match (dio_was, dio) {
                // A start.
                (Logic::High, Logic::Low) => {
                    self.open = true;
                    self.next = Next::Command;
                    self.byte = 0;
                    self.bits = 0;
                }
                // A stop.
                (Logic::Low, Logic::High) => self.open = false,
                _ => {}
            },
            _ => {}
        }
    }

    fn reset(&mut self) {
        let ([clk, sense], [data]) = (self.inputs, self.outputs);
        *self = Self::new(std::mem::take(&mut self.name), clk, sense, data);
    }

    fn draw(&self) -> Option<f64> {
        Some(self.registers.current())
    }

    fn take_draws(&mut self) -> Vec<(f64, f64)> {
        std::mem::take(&mut self.draws)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::digital::LogicSource;

    /// CLK and DIO as a host bit-bangs them, a microsecond a step, both high at
    /// rest: each transfer a start, its bytes lowest bit first with a ninth
    /// clock for the acknowledge, and a stop.
    fn waveforms(transfers: &[&[u8]]) -> [Vec<f64>; 2] {
        const CLK: usize = 0;
        const DIO: usize = 1;
        let mut flips: [Vec<f64>; 2] = Default::default();
        let mut levels = [true; 2];
        let mut t = 0.0;
        let mut set = |which: usize, level: bool| {
            t += 1e-6;
            if levels[which] != level {
                levels[which] = level;
                flips[which].push(t);
            }
        };
        for bytes in transfers {
            set(DIO, false);
            for &byte in *bytes {
                for bit in 0..8 {
                    set(CLK, false);
                    set(DIO, byte >> bit & 1 != 0);
                    set(CLK, true);
                }
                // The host leaves DIO to the chip for the ninth clock.
                set(CLK, false);
                set(DIO, false);
                set(CLK, true);
                set(CLK, false);
            }
            set(DIO, false);
            set(CLK, true);
            set(DIO, true);
        }
        flips
    }

    /// A TM1637 sent `transfers`: the chip, and what it did to DIO and when.
    fn send(transfers: &[&[u8]]) -> (Tm1637, Vec<(f64, Logic)>) {
        let mut domain = DigitalDomain::new();
        let [clk, sense, data] = ["clk", "sense", "data"].map(|net| domain.add_net(net));
        for (net, flips) in [clk, sense].into_iter().zip(waveforms(transfers)) {
            let source = LogicSource::new(format!("S{net}"), net, Logic::High).operated_at(flips);
            domain.add_device(Box::new(source));
        }
        domain.add_device(Box::new(Tm1637::new("U1", clk, sense, data)));
        domain.initialize();
        domain.settle(1e-2);
        let pulls = domain
            .take_log()
            .iter()
            .filter(|t| t.net == data && t.time > 0.0)
            .map(|t| (t.time, t.state))
            .collect();
        (find(&domain, "U1").unwrap().clone(), pulls)
    }

    /// The three transfers that the sheet's flow chart writes a display with, the
    /// address going up by itself: "0123" at the widest pulse.
    const SHOW: &[&[u8]] = &[&[0x40], &[0xC0, 0x3F, 0x06, 0x5B, 0x4F], &[0x8F]];

    #[test]
    fn what_is_written_from_c0h_lights_the_digits() {
        let (chip, _) = send(SHOW);
        let r = chip.registers();
        assert_eq!(r.lit(), [0x3F, 0x06, 0x5B, 0x4F, 0, 0]);
        assert_eq!((r.on, r.brightness, r.duty()), (true, 7, 14.0 / 16.0));
    }

    #[test]
    fn it_acknowledges_from_the_eighth_falling_edge_to_the_ninth() {
        let (_, pulls) = send(&[&[0x8F]]);
        // DIO falls at 1 µs, and CLK before bit n at 2 + 3n µs: it falls after
        // the eighth bit at 26 µs, and after the ninth clock at 29 µs.
        let expected = [(26e-6 + PULL_DELAY, Logic::Low), (29e-6 + RELEASE_DELAY, Logic::HighZ)];
        assert_eq!(pulls.len(), 2, "{pulls:?}");
        for ((time, state), (at, level)) in pulls.into_iter().zip(expected) {
            assert!((time - at).abs() < 1e-12 && state == level, "{time} {state:?}");
        }
    }

    #[test]
    fn a_fixed_address_takes_every_byte_in_one_register() {
        let (chip, _) = send(&[&[0x44], &[0xC2, 0x66, 0x6D], &[0x88]]);
        assert_eq!(chip.registers().lit(), [0, 0, 0x6D, 0, 0, 0]);
    }

    #[test]
    fn there_is_no_register_past_c5h() {
        let (chip, _) = send(&[&[0x40], &[0xC5, 0x11, 0x22], &[0xC6, 0xFF], &[0x88]]);
        assert_eq!(chip.registers().lit(), [0, 0, 0, 0, 0, 0x11]);
    }

    #[test]
    fn switching_the_display_off_keeps_the_registers() {
        let (chip, _) = send(&[SHOW[0], SHOW[1], SHOW[2], &[0x87]]);
        let r = chip.registers();
        assert!(!r.on);
        assert_eq!(r.lit(), [0; DIGITS]);
        assert_eq!(r.digits[0], 0x3F);
        assert_eq!(r.current(), IDLE);
    }

    #[test]
    fn what_it_draws_follows_what_is_lit_and_how_wide_the_pulse_is() {
        // 88:88 is seven segments a digit and the colon on the second.
        let full = Registers { digits: [0x7F, 0xFF, 0x7F, 0x7F, 0, 0], on: true, brightness: 7 };
        assert!((full.current() - (IDLE + 29.0 * SEGMENT)).abs() < 1e-12);
        let dim = Registers { brightness: 0, ..full };
        assert!((dim.current() - (IDLE + 29.0 * SEGMENT / 14.0)).abs() < 1e-12);
    }
}
