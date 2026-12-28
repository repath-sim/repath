//! A thermometer on a 1-Wire bus, the DS18B20, bit by bit.
//!
//! Figures from its datasheet (Dallas Semiconductor, 050400), at the middle of
//! what it allows where it gives a range:
//!
//! - The host holds DQ low for 480 µs or more and lets go. The sensor waits 15 to
//!   60 µs and holds DQ low for 60 to 240 µs: it is there.
//! - Each bit is a slot of 60 µs or more that the host starts by pulling DQ low.
//!   The sensor looks at DQ 15 to 60 µs after that: high is a 1. To send a 0 it
//!   holds DQ low itself, for longer than the 15 µs the bit is good for.
//! - A command for the ROM comes first, to say which sensor is meant, and then one
//!   for that sensor. Bytes go lowest bit first.
//! - A measurement takes up to 750 ms at 12 bits and half as long for each bit less.
//!   Until the first one the temperature reads 85 °C.
//! - 3.0 to 5.5 V. 750 nA at rest, 1 mA as it measures, 200 µA for up to 10 ms as it
//!   writes its EEPROM.
//! - With VDD on GND it lives off DQ. DQ then has to be held high as it measures:
//!   1 mA through a pull-up of 4.7 kΩ leaves nothing. A low of more than 960 µs
//!   takes its power away.
//!
//! What the datasheet leaves open, and these are choices and not its figures:
//!
//! - A low of 300 µs is a reset: halfway from the longest of a slot, 120 µs, to the
//!   480 µs that the host has to hold it. A sketch's `delayMicroseconds(480)` is
//!   479.25 µs on a 16 MHz AVR, and real sensors answer it.
//! - A measurement takes all of the time that is given as the most.
//! - The three bytes with no meaning read FFh, 0Ch and 10h, and TH and TL are 75 and
//!   70 °C from the factory, as on the parts that are sold.
//! - It answers as soon as its supply is there. The supply is looked at every
//!   [`SUPPLY_CHECK`].
//!
//! The temperature is a voltage on a node nothing else is on, so that a hand can
//! move it during a run. It is measured exactly: the error of 0.5 °C is not
//! modelled, nor the time the case takes to warm.

use crate::digital::{DigitalDevice, DigitalDomain, EvalCtx, Logic, NetId};

/// How long a low is a reset, in seconds.
pub const RESET: f64 = 300e-6;
/// From the host letting go to the presence pulse, and how long that is.
pub const PRESENCE_DELAY: f64 = 30e-6;
pub const PRESENCE: f64 = 120e-6;
/// From the start of a slot to the sensor looking at DQ, or letting go of a 0.
pub const SAMPLE: f64 = 30e-6;
/// The longest low that a sensor living off DQ gets over.
pub const LONGEST_LOW: f64 = 960e-6;
/// A measurement at 12 bits.
pub const CONVERT: f64 = 750e-3;
/// Writing the EEPROM.
pub const COPY: f64 = 10e-3;
/// The supply it works from, in volts.
pub const SUPPLY: (f64, f64) = (3.0, 5.5);
/// A 3 V supply is one it is made for, and sags a little under any load.
const SUPPLY_SLACK: f64 = 0.1;
/// How often the supply is measured.
pub const SUPPLY_CHECK: f64 = 10e-3;
/// What it draws at rest, as it measures and as it writes, in amps.
pub const STANDBY: f64 = 750e-9;
pub const MEASURING: f64 = 1e-3;
pub const WRITING: f64 = 200e-6;
/// The range, in sixteenths of a degree.
pub const TEMPERATURE: (i32, i32) = (-55 * 16, 125 * 16);
/// Volts on the temperature's node for each degree.
pub const VOLTS_PER_DEGREE: f64 = 0.01;
/// The first byte of every DS18B20's ROM.
pub const FAMILY: u8 = 0x28;
/// What the temperature reads before a measurement: 85 °C.
const AT_POWER_UP: i16 = 85 * 16;
/// Edge times are cycle counts over a frequency: a pulse of exactly a limit is within it.
const ROUNDING: f64 = 1e-12;

/// The check byte of 1-Wire: X⁸ + X⁵ + X⁴ + 1, lowest bit first.
pub fn crc8(bytes: &[u8]) -> u8 {
    bytes.iter().fold(0, |crc, byte| {
        (0..8).fold(crc ^ byte, |crc, _| if crc & 1 == 1 { crc >> 1 ^ 0x8C } else { crc >> 1 })
    })
}

/// The ROM of the sensor with this serial number, of 48 bits.
pub fn rom(serial: u64) -> [u8; 8] {
    let mut rom = [0; 8];
    rom[0] = FAMILY;
    rom[1..7].copy_from_slice(&serial.to_le_bytes()[..6]);
    rom[7] = crc8(&rom[..7]);
    rom
}

/// TH, TL and the configuration, which is what the EEPROM keeps.
type Settings = [u8; 3];

/// The configuration byte for 9 to 12 bits.
fn configuration(bits: u32) -> u8 {
    ((bits.clamp(9, 12) - 9) << 5) as u8 | 0x1F
}

/// What a sensor expects next on the bus.
#[derive(Debug, Clone, PartialEq)]
enum Phase {
    /// A reset, and nothing else.
    Waiting,
    /// A command for the ROM, or for the sensor once `chosen`.
    Command { chosen: bool },
    /// Its own ROM, bit by bit, from the host.
    Match,
    /// The search: it sends a bit of its ROM, then the inverse, and hears which the host goes on with.
    Search { step: u8 },
    /// It sends these bytes, and then ones.
    Send(Vec<u8>),
    /// Three bytes for the scratchpad.
    Receive,
    /// It sends a 0 for as long as it is at work, and then a 1.
    Busy,
    /// It sends a 0 where it lives off DQ.
    Power,
}

/// What a sensor is about to do to DQ, or to look at on it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Act {
    Look,
    LetGo,
    ShowPresence,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Work {
    Measure,
    Write,
}

/// What has come of a run so far.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Tally {
    /// Times it said it was there, after a reset.
    pub resets: u64,
    pub measured: u64,
    /// Measurements lost because DQ, which it lives off, was not held high.
    pub starved: u64,
}

/// The net and nodes of a sensor.
#[derive(Debug, Clone, Copy)]
pub struct Wiring {
    /// DQ as the sensor reads it, and as it drives it.
    pub sense: NetId,
    pub data: NetId,
    /// A net nobody else drives, for the sensor to wake itself with.
    pub wake: NetId,
    /// The analog nodes of the supply, plus and minus: DQ and GND where it lives off DQ.
    pub supply: [usize; 2],
    pub temperature: usize,
}

#[derive(Debug, Clone)]
pub struct Ds18b20 {
    pub name: String,
    serial: u64,
    /// The settings in the EEPROM as the run starts.
    factory: Settings,
    parasite: bool,
    inputs: [NetId; 2],
    outputs: [NetId; 2],
    /// Supply plus and minus, temperature.
    nodes: [usize; 3],
    rom: [u8; 8],
    level: Logic,
    /// When DQ fell, while it is low.
    fell: Option<f64>,
    phase: Phase,
    /// How many bits of the phase are done, and what came of those of this byte.
    bit: usize,
    byte: u8,
    received: Settings,
    next: Option<Act>,
    wake_level: Logic,
    powered: bool,
    next_check: f64,
    work: Option<(Work, f64)>,
    /// The temperature in sixteenths of a degree, as it was last measured.
    measured: i16,
    settings: Settings,
    eeprom: Settings,
    alarm: bool,
    tally: Tally,
    version: u64,
    changed_at: f64,
    drawn: f64,
    draws: Vec<(f64, f64)>,
}

impl Ds18b20 {
    /// One with `serial` for its number, set to 9 to 12 `bits`. A `parasite` lives off DQ.
    pub fn new(
        name: impl Into<String>,
        serial: u64,
        bits: u32,
        parasite: bool,
        wiring: Wiring,
    ) -> Self {
        let Wiring { sense, data, wake, supply: [plus, minus], temperature } = wiring;
        let factory = [75, 70, configuration(bits)];
        Self {
            name: name.into(),
            serial,
            factory,
            parasite,
            inputs: [sense, wake],
            outputs: [data, wake],
            nodes: [plus, minus, temperature],
            rom: rom(serial),
            level: Logic::Unknown,
            fell: None,
            phase: Phase::Waiting,
            bit: 0,
            byte: 0,
            received: [0; 3],
            next: None,
            wake_level: Logic::Low,
            powered: false,
            next_check: 0.0,
            work: None,
            measured: AT_POWER_UP,
            settings: factory,
            eeprom: factory,
            alarm: false,
            tally: Tally::default(),
            version: 0,
            changed_at: 0.0,
            drawn: STANDBY,
            draws: Vec::new(),
        }
    }

    /// Whether the supply was one it works from when last measured.
    pub fn powered(&self) -> bool {
        self.powered
    }

    /// Whether it lives off DQ.
    pub fn parasite(&self) -> bool {
        self.parasite
    }

    /// The temperature a host reads now, in degrees.
    pub fn celsius(&self) -> f64 {
        f64::from(self.measured) / 16.0
    }

    /// How many bits it measures with.
    pub fn bits(&self) -> u32 {
        u32::from(self.settings[2] >> 5 & 3) + 9
    }

    pub fn measuring(&self) -> bool {
        matches!(self.work, Some((Work::Measure, _)))
    }

    pub fn tally(&self) -> Tally {
        self.tally
    }

    /// Changes whenever any of those do.
    pub fn version(&self) -> u64 {
        self.version
    }

    /// The instant of the last such change.
    pub fn changed_at(&self) -> f64 {
        self.changed_at
    }

    fn changed(&mut self, now: f64) {
        self.version += 1;
        self.changed_at = now;
    }

    fn draw_from(&mut self, now: f64, amps: f64) {
        if amps != self.drawn {
            self.drawn = amps;
            self.draws.push((now, amps));
        }
    }

    /// The nine bytes a host reads.
    fn scratchpad(&self) -> Vec<u8> {
        let [low, high] = self.measured.to_le_bytes();
        let [th, tl, config] = self.settings;
        let mut bytes = vec![low, high, th, tl, config, 0xFF, 0x0C, 0x10];
        bytes.push(crc8(&bytes));
        bytes
    }

    /// Everything but the EEPROM and what it counts is lost with the power.
    fn forget(&mut self, now: f64) {
        self.measured = AT_POWER_UP;
        self.settings = self.eeprom;
        self.alarm = false;
        self.work = None;
        self.enter(Phase::Waiting);
        self.draw_from(now, STANDBY);
        self.changed(now);
    }

    fn enter(&mut self, phase: Phase) {
        self.phase = phase;
        self.bit = 0;
        self.byte = 0;
    }

    fn act(&mut self, ctx: &mut EvalCtx, act: Act, delay: f64) {
        self.next = Some(act);
        self.wake_level = self.wake_level.invert();
        ctx.drive_at(1, self.outputs[1], self.wake_level, ctx.now + delay);
    }

    fn pull(&self, ctx: &mut EvalCtx, state: Logic) {
        ctx.drive(0, self.outputs[0], state, 0.0);
    }

    /// The bit it sends in a slot that starts now, or `None` where it is the host's to send.
    fn sends(&self) -> Option<bool> {
        let rom_bit = |i: usize| self.rom[i / 8] >> (i % 8) & 1 == 1;
        match &self.phase {
            Phase::Search { step: 0 } => Some(rom_bit(self.bit)),
            Phase::Search { step: 1 } => Some(!rom_bit(self.bit)),
            Phase::Send(bytes) => {
                Some(bytes.get(self.bit / 8).is_none_or(|byte| byte >> (self.bit % 8) & 1 == 1))
            }
            Phase::Busy => Some(self.work.is_none()),
            Phase::Power => Some(!self.parasite),
            _ => None,
        }
    }

    /// DQ fell: a slot, unless it turns out to be a reset.
    fn slot(&mut self, ctx: &mut EvalCtx) {
        if !self.powered || self.next.is_some() || self.phase == Phase::Waiting {
            return;
        }
        let Some(bit) = self.sends() else {
            return self.act(ctx, Act::Look, SAMPLE);
        };
        match &mut self.phase {
            Phase::Search { step } => *step += 1,
            _ => self.bit += 1,
        }
        if !bit {
            self.pull(ctx, Logic::Low);
            self.act(ctx, Act::LetGo, SAMPLE);
        }
    }

    /// DQ rose after `low` seconds.
    fn rose(&mut self, ctx: &mut EvalCtx, low: f64) {
        if !self.powered || low < RESET - ROUNDING {
            return;
        }
        if self.parasite && low > LONGEST_LOW + ROUNDING {
            self.forget(ctx.now);
        }
        self.enter(Phase::Waiting);
        self.act(ctx, Act::ShowPresence, PRESENCE_DELAY);
    }

    fn due(&mut self, ctx: &mut EvalCtx, act: Act) {
        match act {
            Act::ShowPresence => {
                self.pull(ctx, Logic::Low);
                self.tally.resets += 1;
                self.changed(ctx.now);
                self.enter(Phase::Command { chosen: false });
                self.act(ctx, Act::LetGo, PRESENCE);
            }
            Act::LetGo => self.pull(ctx, Logic::HighZ),
            Act::Look => {
                let bit = ctx.read(self.inputs[0]) != Logic::Low;
                self.hear(bit, ctx.now);
            }
        }
    }

    /// A bit from the host.
    fn hear(&mut self, bit: bool, now: f64) {
        let place = self.bit % 8;
        self.byte |= u8::from(bit) << place;
        let expected = self.rom[(self.bit / 8).min(7)] >> place & 1 == 1;
        self.bit += 1;
        let whole = self.bit.is_multiple_of(8);
        match self.phase {
            // Another sensor is meant: this one waits for the next reset.
            Phase::Match | Phase::Search { .. } if bit != expected => self.enter(Phase::Waiting),
            Phase::Match | Phase::Search { .. } if self.bit == 64 => {
                self.enter(Phase::Command { chosen: true });
            }
            Phase::Search { .. } => self.phase = Phase::Search { step: 0 },
            Phase::Command { chosen } if whole => {
                let command = self.byte;
                if chosen {
                    self.function(command, now)
                } else {
                    self.rom_command(command)
                }
                return;
            }
            Phase::Receive if whole => {
                self.received[self.bit / 8 - 1] = self.byte;
                if self.bit == 24 {
                    let [th, tl, config] = self.received;
                    self.settings = [th, tl, config & 0x60 | 0x1F];
                    self.enter(Phase::Waiting);
                    self.changed(now);
                }
            }
            _ => {}
        }
        if whole {
            self.byte = 0;
        }
    }

    fn rom_command(&mut self, command: u8) {
        self.enter(match command {
            0x33 => Phase::Send(self.rom.to_vec()),
            0x55 => Phase::Match,
            0xCC => Phase::Command { chosen: true },
            0xF0 => Phase::Search { step: 0 },
            0xEC if self.alarm => Phase::Search { step: 0 },
            _ => Phase::Waiting,
        });
    }

    fn function(&mut self, command: u8, now: f64) {
        let phase = match command {
            0x44 => {
                let halvings = 12 - self.bits() as i32;
                self.start(Work::Measure, now + CONVERT * 0.5f64.powi(halvings), now);
                Phase::Busy
            }
            0x48 => {
                self.eeprom = self.settings;
                self.start(Work::Write, now + COPY, now);
                Phase::Busy
            }
            0xBE => Phase::Send(self.scratchpad()),
            0x4E => Phase::Receive,
            0xB8 => {
                self.settings = self.eeprom;
                self.changed(now);
                Phase::Busy
            }
            0xB4 => Phase::Power,
            _ => Phase::Waiting,
        };
        self.enter(phase);
    }

    fn start(&mut self, work: Work, until: f64, now: f64) {
        self.work = Some((work, until));
        self.draw_from(now, if work == Work::Measure { MEASURING } else { WRITING });
        self.changed(now);
    }

    fn finish(&mut self, work: Work, volts: f64, now: f64) {
        self.work = None;
        self.draw_from(now, STANDBY);
        if work == Work::Measure {
            let (least, most) = TEMPERATURE;
            let sixteenths = ((volts / VOLTS_PER_DEGREE * 16.0).round() as i32).clamp(least, most);
            // The bits it did not measure read 0.
            self.measured = (sixteenths & (-1 << (12 - self.bits()))) as i16;
            let degrees = self.measured >> 4;
            let [th, tl, _] = self.settings;
            self.alarm = degrees >= i16::from(th as i8) || degrees <= i16::from(tl as i8);
            self.tally.measured += 1;
        }
        self.changed(now);
    }
}

/// The sensor of a circuit by this name.
pub fn find<'a>(domain: &'a DigitalDomain, name: &str) -> Option<&'a Ds18b20> {
    domain.device(name)?.as_any().downcast_ref::<Ds18b20>()
}

impl DigitalDevice for Ds18b20 {
    fn name(&self) -> &str {
        &self.name
    }
    fn kind(&self) -> &'static str {
        "ds18b20"
    }
    fn input_nets(&self) -> &[NetId] {
        &self.inputs
    }
    fn output_nets(&self) -> &[NetId] {
        &self.outputs
    }

    fn initialize(&mut self, ctx: &mut EvalCtx) {
        ctx.drive(0, self.outputs[0], Logic::HighZ, 0.0);
        ctx.drive(1, self.outputs[1], Logic::Low, 0.0);
        self.evaluate(ctx);
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        if ctx.read(self.inputs[1]) == self.wake_level
            && let Some(act) = self.next.take()
        {
            self.due(ctx, act);
        }
        let level = ctx.read(self.inputs[0]);
        // Between the two levels it still takes DQ for what it was.
        if level == self.level || !matches!(level, Logic::Low | Logic::High) {
            return;
        }
        self.level = level;
        if level == Logic::Low {
            self.fell = Some(ctx.now);
            self.slot(ctx);
        } else if let Some(fell) = self.fell.take() {
            self.rose(ctx, ctx.now - fell);
        }
    }

    fn reset(&mut self) {
        let [plus, minus, temperature] = self.nodes;
        let ([sense, wake], [data, _]) = (self.inputs, self.outputs);
        let wiring = Wiring { sense, data, wake, supply: [plus, minus], temperature };
        let (serial, factory) = (self.serial, self.factory);
        *self = Self::new(std::mem::take(&mut self.name), serial, 12, self.parasite, wiring);
        self.factory = factory;
        self.settings = factory;
        self.eeprom = factory;
    }

    fn analog_nodes(&self) -> &[usize] {
        &self.nodes
    }

    fn sample_due(&self) -> Option<f64> {
        Some(self.work.map_or(self.next_check, |(_, done)| done.min(self.next_check)))
    }

    fn take_sample(&mut self, voltages: &[f64]) {
        let &[plus, minus, temperature] = voltages else { return };
        if let Some((work, done)) = self.work.filter(|(_, done)| *done <= self.next_check) {
            return self.finish(work, temperature, done);
        }
        let now = self.next_check;
        self.next_check += SUPPLY_CHECK;
        let volts = plus - minus;
        let enough = volts >= SUPPLY.0 - SUPPLY_SLACK && volts <= SUPPLY.1;
        if self.parasite && self.powered {
            // The host pulls DQ low all the time: only at work does it need it high.
            if self.work.is_some() && !enough {
                self.tally.starved += 1;
                self.forget(now);
            }
        } else if enough != self.powered {
            self.powered = enough;
            self.forget(now);
        }
    }

    fn draw(&self) -> Option<f64> {
        Some(self.drawn)
    }

    fn take_draws(&mut self) -> Vec<(f64, f64)> {
        std::mem::take(&mut self.draws)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::digital::{Halt, LogicSource};

    const SERIAL: u64 = 0x0000_0123_4567;

    /// A host that writes and reads as the OneWire library does, one thing after the other.
    #[derive(Default)]
    struct Host {
        lows: Vec<(f64, f64)>,
        at: f64,
        reads: Vec<f64>,
    }

    impl Host {
        fn low(&mut self, long: f64, slot: f64) -> f64 {
            let at = self.at;
            self.lows.push((at, long));
            self.at += slot;
            at
        }
        fn reset(&mut self) -> &mut Self {
            self.low(480e-6, 960e-6);
            self
        }
        fn bit(&mut self, bit: bool) -> &mut Self {
            self.low(if bit { 10e-6 } else { 65e-6 }, 70e-6);
            self
        }
        fn write(&mut self, bytes: &[u8]) -> &mut Self {
            for byte in bytes {
                for place in 0..8 {
                    self.bit(byte >> place & 1 == 1);
                }
            }
            self
        }
        fn read(&mut self, bits: usize) -> &mut Self {
            for _ in 0..bits {
                let at = self.low(3e-6, 70e-6);
                self.reads.push(at);
            }
            self
        }
        fn wait(&mut self, long: f64) -> &mut Self {
            self.at += long;
            self
        }

        /// What it reads, 13 µs into each slot, and the sensor afterwards.
        fn ask(
            &self,
            bits: u32,
            parasite: bool,
            volts: fn(f64) -> f64,
            celsius: f64,
        ) -> (Vec<bool>, Ds18b20) {
            let mut domain = DigitalDomain::new();
            let [sense, data, wake] = ["sense", "data", "wake"].map(|net| domain.add_net(net));
            let flips = self.lows.iter().flat_map(|&(at, long)| [at, at + long]);
            let source = LogicSource::new("SRC", sense, Logic::High).operated_at(flips);
            domain.add_device(Box::new(source));
            let wiring = Wiring { sense, data, wake, supply: [1, 0], temperature: 2 };
            domain.add_device(Box::new(Ds18b20::new("U1", SERIAL, bits, parasite, wiring)));
            domain.initialize();
            let node = |at: f64, node: usize| match node {
                1 => volts(at),
                2 => celsius * VOLTS_PER_DEGREE,
                _ => 0.0,
            };
            domain.deliver_samples(0.0, node);
            loop {
                let settled = domain.settle_until(self.at + 1e-3, false, usize::MAX);
                if settled.halt != Halt::Sample {
                    break;
                }
                domain.deliver_samples(settled.time, node);
            }
            let edges: Vec<(f64, Logic)> = domain
                .take_log()
                .iter()
                .filter(|t| t.net == data)
                .map(|t| (t.time, t.state))
                .collect();
            let held =
                |at: f64| edges.iter().rev().find(|(t, _)| *t <= at).unwrap().1 == Logic::Low;
            let read = self.reads.iter().map(|at| !held(at + 13e-6)).collect();
            (read, find(&domain, "U1").unwrap().clone())
        }
    }

    fn host() -> Host {
        Host { at: 1e-3, ..Host::default() }
    }

    fn bytes(bits: &[bool]) -> Vec<u8> {
        bits.chunks(8)
            .map(|byte| byte.iter().rev().fold(0, |sum, bit| sum << 1 | u8::from(*bit)))
            .collect()
    }

    const AT_5V: fn(f64) -> f64 = |_| 5.0;

    /// Measures once with a wait for it, and reads the scratchpad.
    fn measured(bits: u32, celsius: f64) -> (Vec<u8>, Ds18b20) {
        let mut host = host();
        host.reset().write(&[0xCC, 0x44]).wait(0.76).reset().write(&[0xCC, 0xBE]).read(72);
        let (read, sensor) = host.ask(bits, false, AT_5V, celsius);
        (bytes(&read), sensor)
    }

    #[test]
    fn the_check_byte_is_that_of_a_real_one_at_power_up() {
        assert_eq!(crc8(&[0x50, 0x05, 0x4B, 0x46, 0x7F, 0xFF, 0x0C, 0x10]), 0x1C);
        let rom = rom(SERIAL);
        assert_eq!(rom[..7], [0x28, 0x67, 0x45, 0x23, 0x01, 0, 0]);
        // Over all of it, with its own check byte, it comes to nothing.
        assert_eq!(crc8(&rom), 0);
    }

    #[test]
    fn a_reset_gets_a_presence_pulse_and_a_short_low_does_not() {
        for (low, there) in [(120e-6, 0), (299e-6, 0), (479.25e-6, 1), (5e-3, 1)] {
            let mut host = host();
            host.low(low, low + 480e-6);
            assert_eq!(host.ask(12, false, AT_5V, 20.0).1.tally().resets, there, "{low}");
        }
        // Low where OneWire looks, 70 µs after it let go, and high again well before it goes on.
        let (from, to) = (PRESENCE_DELAY, PRESENCE_DELAY + PRESENCE);
        assert!((15e-6..=60e-6).contains(&from) && to > 70e-6 && to < 480e-6);
    }

    #[test]
    fn it_reads_85_degrees_before_it_has_measured() {
        let mut host = host();
        host.reset().write(&[0xCC, 0xBE]).read(72);
        let (read, _) = host.ask(12, false, AT_5V, 20.0);
        assert_eq!(bytes(&read), [0x50, 0x05, 0x4B, 0x46, 0x7F, 0xFF, 0x0C, 0x10, 0x1C]);
    }

    #[test]
    fn a_temperature_reads_as_in_the_table_of_the_datasheet() {
        let table: [(f64, u16); 6] = [
            (125.0, 0x07D0),
            (25.0625, 0x0191),
            (0.5, 0x0008),
            (-0.5, 0xFFF8),
            (-25.0625, 0xFE6F),
            (-55.0, 0xFC90),
        ];
        for (celsius, word) in table {
            let (read, sensor) = measured(12, celsius);
            assert_eq!(u16::from_le_bytes([read[0], read[1]]), word);
            assert_eq!(read[8], crc8(&read[..8]));
            assert_eq!(sensor.celsius(), celsius);
        }
        // Past its range it stops at the end of it.
        assert_eq!(measured(12, 300.0).1.celsius(), 125.0);
    }

    #[test]
    fn fewer_bits_are_coarser_and_take_half_as_long_each() {
        for (bits, step, takes) in
            [(9, 0.5, 93.75e-3), (10, 0.25, 187.5e-3), (11, 0.125, 375e-3), (12, 0.0625, 750e-3)]
        {
            let (read, sensor) = measured(bits, 21.99);
            assert_eq!(sensor.bits(), bits);
            assert_eq!(read[4], configuration(bits));
            let error = 21.99 - sensor.celsius();
            assert!(error > -0.04 && error < step, "{bits} bits: {error}");
            // It sends 0 as it measures, and 1 when it is done.
            for (after, done) in [(takes - 2e-3, false), (takes + 1e-3, true)] {
                let mut host = host();
                host.reset().write(&[0xCC, 0x44]).wait(after).read(1);
                assert_eq!(host.ask(bits, false, AT_5V, 20.0).0, [done], "{bits} bits");
            }
        }
    }

    #[test]
    fn it_answers_to_its_own_number_and_to_no_other() {
        let own = rom(SERIAL);
        let mut other = own;
        other[3] ^= 0x10;
        for (number, answers) in [(own, true), (other, false)] {
            let mut host = host();
            host.reset().write(&[0x55]).write(&number).write(&[0xBE]).read(72);
            let (read, _) = host.ask(12, false, AT_5V, 20.0);
            assert_eq!(read.iter().any(|bit| !bit), answers);
        }
        let mut host = host();
        host.reset().write(&[0x33]).read(64);
        assert_eq!(bytes(&host.ask(12, false, AT_5V, 20.0).0), own);
    }

    #[test]
    fn a_search_hears_each_bit_and_its_inverse_and_goes_on_with_the_right_one() {
        let own = rom(SERIAL);
        let bit = |i: usize| own[i / 8] >> (i % 8) & 1 == 1;
        let mut host = host();
        host.reset().write(&[0xF0]);
        for i in 0..64 {
            host.read(2).bit(bit(i));
        }
        // Found, it takes a command.
        host.write(&[0xBE]).read(8);
        let (read, _) = host.ask(12, false, AT_5V, 20.0);
        for i in 0..64 {
            assert_eq!(read[2 * i..2 * i + 2], [bit(i), !bit(i)], "bit {i}");
        }
        assert_eq!(bytes(&read[128..]), [0x50]);
        // Passed over for another at the first bit, it says nothing more.
        let mut host = self::host();
        host.reset().write(&[0xF0]).read(2).bit(!bit(0)).read(2);
        assert_eq!(host.ask(12, false, AT_5V, 20.0).0[2..], [true, true]);
    }

    #[test]
    fn an_alarm_search_finds_it_only_past_its_limits() {
        for (celsius, found) in [(20.0, true), (72.0, false), (80.0, true)] {
            let mut host = host();
            host.reset().write(&[0xCC, 0x44]).wait(0.76).reset().write(&[0xEC]).read(2);
            // The first bit of 28h is 0, and its inverse 1.
            let expected = if found { [false, true] } else { [true, true] };
            assert_eq!(host.ask(12, false, AT_5V, celsius).0, expected, "{celsius}");
        }
    }

    #[test]
    fn settings_are_kept_through_a_power_cut_once_they_are_copied() {
        let volts: fn(f64) -> f64 = |t| if (0.05..0.1).contains(&t) { 0.0 } else { 5.0 };
        for (copy, kept) in [(true, [30, 0xF6, 0x1F]), (false, [75, 70, 0x7F])] {
            let mut host = host();
            host.reset().write(&[0xCC, 0x4E, 30, 0xF6, 0x00]);
            if copy {
                host.reset().write(&[0xCC, 0x48]);
            }
            host.at = 0.2;
            host.reset().write(&[0xCC, 0xBE]).read(72);
            let read = bytes(&host.ask(12, false, volts, 20.0).0);
            assert_eq!(read[2..5], kept);
        }
    }

    #[test]
    fn it_works_from_3_to_5v5() {
        for (volts, works) in [
            ((|_| 0.0) as fn(f64) -> f64, 0),
            (|_| 2.7, 0),
            (|_| 3.0, 1),
            (|_| 5.5, 1),
            (|_| 9.0, 0),
        ] {
            let mut host = host();
            host.reset();
            assert_eq!(host.ask(12, false, volts, 20.0).1.tally().resets, works);
        }
    }

    #[test]
    fn without_vdd_it_says_so_and_loses_a_measurement_where_dq_is_let_down() {
        for (parasite, says) in [(false, true), (true, false)] {
            let mut host = host();
            host.reset().write(&[0xCC, 0xB4]).read(1);
            assert_eq!(host.ask(12, parasite, AT_5V, 20.0).0, [says]);
        }
        let mut host = host();
        host.reset().write(&[0xCC, 0x44]).wait(0.76).reset();
        let held = host.ask(12, true, AT_5V, 20.0).1;
        assert_eq!((held.celsius(), held.tally().measured, held.tally().starved), (20.0, 1, 0));
        // What a pull-up of 4.7 kΩ leaves of 5 V.
        let weak = host.ask(12, true, |t| if t < 5e-3 { 5.0 } else { 0.3 }, 20.0).1;
        assert_eq!((weak.celsius(), weak.tally().measured, weak.tally().starved), (85.0, 0, 1));
    }

    #[test]
    fn it_draws_a_milliamp_as_it_measures() {
        let mut sensor = measured(12, 20.0).1;
        let draws: Vec<f64> = sensor.take_draws().iter().map(|(_, amps)| *amps).collect();
        assert_eq!(draws, [MEASURING, STANDBY]);
        assert_eq!(sensor.draw(), Some(STANDBY));
        sensor.reset();
        assert_eq!((sensor.tally(), sensor.celsius()), (Tally::default(), 85.0));
        assert_eq!(sensor.bits(), 12);
    }
}
