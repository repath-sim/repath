//! A humidity and temperature sensor on one data wire: the DHT22, also sold as
//! the AM2302, and the DHT11, which speaks the same way with other times and
//! other bytes (see [`Model::Dht11`]).
//!
//! Figures from the maker's AM2302 manual, V1.1 (Aosong), at their typical
//! values, and from its earlier DHT22 sheet where that is said:
//!
//! - The host starts a read: it holds DATA low for at least 800 µs, and lets go.
//! - 30 µs later the sensor answers: low for 80 µs, high for 80 µs, then 40 bits.
//!   Each is 50 µs low and a high of 26 µs for a 0 or 70 µs for a 1. A last low
//!   of 50 µs ends it.
//! - The bits are the humidity in tenths of a percent, 16 of them, the
//!   temperature in tenths of a degree, 16 with the first for the sign and no
//!   two's complement, and the low byte of the sum of those four bytes.
//! - The end of a read starts the next measurement. A read gives the one made
//!   after the read before it, so a sensor nobody asked for an hour answers with
//!   what it was an hour ago.
//! - Two seconds between reads, here from one answer to the next. Sooner, the values may be wrong or the read fail:
//!   here it fails, and there is no answer.
//! - 3.3 to 5.5 V. 15 µA at rest, 500 µA at work, 300 µA on average with a read
//!   every 2 s.
//!
//! What the manual leaves open, and these are choices and not its figures:
//!
//! - The sensor lets go for a high, and the pull-up makes it. The manual calls the
//!   pin three-state, and its own guaranteed high depends on the resistor.
//! - After power-up it is not to be asked for 2 s by the manual, and for 1 s by the
//!   earlier sheet. Here 1 s: a sketch starts here at once, where on a board the
//!   bootloader goes first.
//! - A start longer than the 20 ms the manual gives as the most is answered too.
//! - How long a measurement takes is worked out from the currents: [`MEASURE`].
//! - A start that is refused does not begin the two seconds again.
//! - What the host does to the line during an answer does not stop the answer.
//! - Outside its supply it does nothing. The supply is looked at every [`SUPPLY_CHECK`].
//!
//! The humidity and the temperature are voltages on nodes nothing else is on, so
//! that a hand can move them during a run. They reach the sensor at once: the
//! 5 s and 10 s it takes to follow the air are not modelled, nor is its error.
//!
//! The DHT11's figures are from Aosong's DHT11 sheet, V1.3, at their typical
//! values:
//!
//! - A start is at least 18 ms low. It answers 13 µs later: low for 83 µs, high
//!   for 87 µs. Each bit is 54 µs low and a high of 24 µs or 71 µs.
//! - The bytes are whole percent and 0, then whole degrees and tenths, with the
//!   first bit of the tenths for the sign, and the sum.
//! - 5 to 95 %, -20 to 60 °C. 60 µA at rest, 1 mA at work.
//! - The sheet gives no average current: it measures for as long as a DHT22.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use crate::digital::{DigitalDevice, DigitalDomain, EvalCtx, Logic, NetId};

/// The least time DATA is low for a start, in seconds.
pub const MIN_START: f64 = 800e-6;
/// From the host letting go to the answer.
pub const ANSWER_DELAY: f64 = 30e-6;
/// The low and the high before the bits.
pub const ANSWER_LOW: f64 = 80e-6;
pub const ANSWER_HIGH: f64 = 80e-6;
/// The low before each bit, and the one after the last.
pub const BIT_LOW: f64 = 50e-6;
pub const ZERO_HIGH: f64 = 26e-6;
pub const ONE_HIGH: f64 = 70e-6;
/// The least time from one read to the next.
pub const INTERVAL: f64 = 2.0;
/// A sketch that waits two seconds by its own clock is right, and an Uno's
/// resonator is good to half a percent, with a step of 1 ms in `millis()`.
const INTERVAL_SLACK: f64 = 0.02;
/// How long after its supply comes it answers.
pub const READY: f64 = 1.0;
/// The supply it works from, in volts.
pub const SUPPLY: (f64, f64) = (3.3, 5.5);
/// A 3.3 V supply is one it is made for, and sags a little under any load.
const SUPPLY_SLACK: f64 = 0.1;
/// How often the supply is measured.
pub const SUPPLY_CHECK: f64 = 10e-3;
/// What it draws at rest and at work, in amps.
pub const STANDBY: f64 = 15e-6;
pub const WORKING: f64 = 500e-6;
/// The mean of the two with a read every [`INTERVAL`].
pub const AVERAGE: f64 = 300e-6;
/// How long it works for each read, for that to be the mean: 1.2 s.
pub const MEASURE: f64 = INTERVAL * (AVERAGE - STANDBY) / (WORKING - STANDBY);
/// The range, in tenths of a percent and of a degree.
pub const HUMIDITY: (i32, i32) = (0, 1000);
pub const TEMPERATURE: (i32, i32) = (-400, 800);
/// Volts on the humidity's node for each percent, and on the temperature's for each degree.
pub const VOLTS_PER_UNIT: f64 = 0.01;
/// A low this short is the end of the sensor's own last one, not somebody asking.
const NO_START: f64 = 5e-6;
/// Edge times are cycle counts over a frequency: a pulse of exactly a limit is within it.
const ROUNDING: f64 = 1e-12;

/// Which of the two sensors it is.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Model {
    #[default]
    Dht22,
    Dht11,
}

/// What differs from one to the other: seconds, amps, and tenths.
#[derive(Debug, Clone, Copy)]
pub struct Figures {
    pub min_start: f64,
    pub answer_delay: f64,
    pub answer_low: f64,
    pub answer_high: f64,
    pub bit_low: f64,
    pub zero_high: f64,
    pub one_high: f64,
    pub standby: f64,
    pub working: f64,
    pub humidity: (i32, i32),
    pub temperature: (i32, i32),
}

impl Model {
    pub const fn figures(self) -> Figures {
        match self {
            Model::Dht22 => Figures {
                min_start: MIN_START,
                answer_delay: ANSWER_DELAY,
                answer_low: ANSWER_LOW,
                answer_high: ANSWER_HIGH,
                bit_low: BIT_LOW,
                zero_high: ZERO_HIGH,
                one_high: ONE_HIGH,
                standby: STANDBY,
                working: WORKING,
                humidity: HUMIDITY,
                temperature: TEMPERATURE,
            },
            Model::Dht11 => Figures {
                min_start: 18e-3,
                answer_delay: 13e-6,
                answer_low: 83e-6,
                answer_high: 87e-6,
                bit_low: 54e-6,
                zero_high: 24e-6,
                one_high: 71e-6,
                standby: 60e-6,
                working: 1e-3,
                humidity: (50, 950),
                temperature: (-200, 600),
            },
        }
    }
}

/// Humidity and temperature, in tenths.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reading {
    pub humidity: i32,
    pub temperature: i32,
}

impl Reading {
    /// The five bytes on the wire, as this sensor writes them.
    pub fn bytes(self, model: Model) -> [u8; 5] {
        let degrees = self.temperature.unsigned_abs();
        let (h1, h0, t1, t0) = match model {
            Model::Dht22 => {
                let [h1, h0] = (self.humidity as u16).to_be_bytes();
                let sign = if self.temperature < 0 { 0x8000 } else { 0 };
                let [t1, t0] = (degrees as u16 | sign).to_be_bytes();
                (h1, h0, t1, t0)
            }
            Model::Dht11 => {
                let sign = if self.temperature < 0 { 0x80 } else { 0 };
                ((self.humidity / 10) as u8, 0, (degrees / 10) as u8, (degrees % 10) as u8 | sign)
            }
        };
        let sum = [h1, h0, t1, t0].iter().fold(0u8, |sum, byte| sum.wrapping_add(*byte));
        [h1, h0, t1, t0, sum]
    }
}

/// How many times the host asked, by what came of it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Asked {
    pub answered: u64,
    /// DATA was not low long enough.
    pub short: u64,
    /// Less than two seconds after the last read, or before it was ready.
    pub soon: u64,
}

/// The net and nodes of a sensor.
#[derive(Debug, Clone, Copy)]
pub struct Wiring {
    /// DATA as the sensor reads it, and as it drives it. One net where nothing analog is on it.
    pub sense: NetId,
    pub data: NetId,
    /// A net nobody else drives, for the sensor to wake itself with.
    pub wake: NetId,
    /// The analog nodes of the supply, plus and minus.
    pub supply: [usize; 2],
    pub humidity: usize,
    pub temperature: usize,
}

#[derive(Debug, Clone)]
pub struct Dht22 {
    pub name: String,
    model: Model,
    /// DATA as it is read, and the wake.
    inputs: [NetId; 2],
    /// DATA as it is driven, and the wake.
    outputs: [NetId; 2],
    /// Supply plus and minus, humidity, temperature.
    nodes: [usize; 4],
    level: Logic,
    /// When DATA fell, while it is low.
    fell: Option<f64>,
    /// When the last answer ends, or ended.
    until: f64,
    /// What is still to be done to DATA for an answer, and when. One edge at a time
    /// is on its way, so that losing the supply stops the rest.
    edges: VecDeque<(f64, Logic)>,
    wake_level: Logic,
    /// When DATA was let go of for the last answer.
    last: Option<f64>,
    /// When the supply came, while it is there.
    powered: Option<f64>,
    next_check: f64,
    /// When the measurement under way is done.
    measuring: Option<f64>,
    measured: Option<Reading>,
    sent: Option<Reading>,
    asked: Asked,
    version: u64,
    changed_at: f64,
    drawn: f64,
    draws: Vec<(f64, f64)>,
}

impl Dht22 {
    pub fn new(name: impl Into<String>, model: Model, wiring: Wiring) -> Self {
        let Wiring { sense, data, wake, supply: [plus, minus], humidity, temperature } = wiring;
        Self {
            name: name.into(),
            model,
            inputs: [sense, wake],
            outputs: [data, wake],
            nodes: [plus, minus, humidity, temperature],
            level: Logic::Unknown,
            fell: None,
            until: 0.0,
            edges: VecDeque::new(),
            wake_level: Logic::Low,
            last: None,
            powered: None,
            next_check: 0.0,
            measuring: None,
            measured: None,
            sent: None,
            asked: Asked::default(),
            version: 0,
            changed_at: 0.0,
            drawn: model.figures().standby,
            draws: Vec::new(),
        }
    }

    /// Whether the supply was one it works from when last measured.
    pub fn powered(&self) -> bool {
        self.powered.is_some()
    }

    /// What it answered last with.
    pub fn sent(&self) -> Option<Reading> {
        self.sent
    }

    pub fn asked(&self) -> Asked {
        self.asked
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

    /// The host let go of DATA, which it had held low since `fell`.
    fn released(&mut self, ctx: &mut EvalCtx, fell: f64) {
        let (now, low) = (ctx.now, ctx.now - fell);
        if self.powered.is_none() || low < NO_START {
            return;
        }
        if low < self.model.figures().min_start - ROUNDING {
            self.asked.short += 1;
            return self.changed(now);
        }
        let rested = self.last.is_none_or(|last| now - last >= INTERVAL - INTERVAL_SLACK);
        let Some(reading) = self.measured.filter(|_| rested) else {
            self.asked.soon += 1;
            return self.changed(now);
        };
        self.last = Some(now);
        self.asked.answered += 1;
        self.sent = Some(reading);
        self.changed(now);
        self.answer(ctx, reading);
        self.measuring = Some(self.until + MEASURE);
        self.draw_from(now, self.model.figures().working);
    }

    /// Everything the sensor will do to DATA for one read.
    fn answer(&mut self, ctx: &mut EvalCtx, reading: Reading) {
        let figures = self.model.figures();
        let mut at = ctx.now + figures.answer_delay;
        let mut pulse = |low: f64, high: f64| {
            self.edges.extend([(at, Logic::Low), (at + low, Logic::HighZ)]);
            at += low + high;
        };
        pulse(figures.answer_low, figures.answer_high);
        for byte in reading.bytes(self.model) {
            for bit in (0..8).rev() {
                pulse(
                    figures.bit_low,
                    if byte >> bit & 1 == 1 { figures.one_high } else { figures.zero_high },
                );
            }
        }
        pulse(figures.bit_low, 0.0);
        self.until = at;
        self.wake_for_next(ctx);
    }

    fn wake_for_next(&mut self, ctx: &mut EvalCtx) {
        if let Some(&(at, _)) = self.edges.front() {
            self.wake_level = self.wake_level.invert();
            ctx.drive_at(1, self.outputs[1], self.wake_level, at);
        }
    }

    /// An edge of the answer is due.
    fn next_edge(&mut self, ctx: &mut EvalCtx) {
        let Some((_, state)) = self.edges.pop_front() else { return };
        if self.powered.is_some() {
            ctx.drive(0, self.outputs[0], state, 0.0);
            self.wake_for_next(ctx);
        } else {
            ctx.drive(0, self.outputs[0], Logic::HighZ, 0.0);
            self.edges.clear();
            self.until = ctx.now;
        }
    }
}

/// The sensor of a circuit by this name.
pub fn find<'a>(domain: &'a DigitalDomain, name: &str) -> Option<&'a Dht22> {
    domain.device(name)?.as_any().downcast_ref::<Dht22>()
}

/// A node's voltage as tenths of what it stands for, within the range.
fn tenths(volts: f64, (least, most): (i32, i32)) -> i32 {
    ((volts / VOLTS_PER_UNIT * 10.0).round() as i32).clamp(least, most)
}

impl DigitalDevice for Dht22 {
    fn name(&self) -> &str {
        &self.name
    }
    fn kind(&self) -> &'static str {
        "dht22"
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
        if !self.edges.is_empty() && ctx.read(self.inputs[1]) == self.wake_level {
            self.next_edge(ctx);
        }
        let level = ctx.read(self.inputs[0]);
        if level == self.level {
            return;
        }
        self.level = level;
        match level {
            // During an answer it is not listening: a low counts from the end of it.
            Logic::Low => self.fell = Some(ctx.now.max(self.until)),
            Logic::High => {
                if let Some(fell) = self.fell.take()
                    && ctx.now >= self.until
                {
                    self.released(ctx, fell);
                }
            }
            Logic::Unknown | Logic::HighZ => self.fell = None,
        }
    }

    fn reset(&mut self) {
        let [plus, minus, humidity, temperature] = self.nodes;
        let ([sense, wake], [data, _]) = (self.inputs, self.outputs);
        let wiring = Wiring { sense, data, wake, supply: [plus, minus], humidity, temperature };
        *self = Self::new(std::mem::take(&mut self.name), self.model, wiring);
    }

    fn analog_nodes(&self) -> &[usize] {
        &self.nodes
    }

    fn sample_due(&self) -> Option<f64> {
        Some(self.measuring.map_or(self.next_check, |done| done.min(self.next_check)))
    }

    fn take_sample(&mut self, voltages: &[f64]) {
        let &[plus, minus, humidity, temperature] = voltages else { return };
        if let Some(done) = self.measuring.filter(|done| *done <= self.next_check) {
            self.measuring = None;
            let figures = self.model.figures();
            let humidity = tenths(humidity, figures.humidity);
            self.measured = Some(Reading {
                // A DHT11 gives whole percent.
                humidity: match self.model {
                    Model::Dht22 => humidity,
                    Model::Dht11 => (humidity + 5) / 10 * 10,
                },
                temperature: tenths(temperature, figures.temperature),
            });
            self.draw_from(done, figures.standby);
            return;
        }
        let now = self.next_check;
        self.next_check += SUPPLY_CHECK;
        let volts = plus - minus;
        let powered = volts >= SUPPLY.0 - SUPPLY_SLACK && volts <= SUPPLY.1;
        if powered == self.powered.is_some() {
            return;
        }
        self.powered = powered.then_some(now);
        // It starts with a measurement, and forgets the last one without a supply.
        self.measuring = powered.then_some(now + READY);
        self.measured = None;
        self.sent = None;
        self.last = None;
        self.changed(now);
        let figures = self.model.figures();
        self.draw_from(now, if powered { figures.working } else { figures.standby });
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
    use crate::netlist::Netlist;
    use crate::solver::{Simulator, TransientConfig};

    /// The air: percent and degrees at an instant.
    type Air = fn(f64) -> (f64, f64);

    /// A sensor on `volts(t)` whose DATA the host holds low over each of `lows`.
    fn asked(
        lows: &[(f64, f64)],
        until: f64,
        volts: impl Fn(f64) -> f64,
        air: Air,
    ) -> DigitalDomain {
        asked_of(Model::Dht22, lows, until, volts, air)
    }

    fn asked_of(
        model: Model,
        lows: &[(f64, f64)],
        until: f64,
        volts: impl Fn(f64) -> f64,
        air: Air,
    ) -> DigitalDomain {
        let mut domain = DigitalDomain::new();
        let [sense, data, wake] = ["sense", "data", "wake"].map(|net| domain.add_net(net));
        let flips = lows.iter().flat_map(|&(at, long)| [at, at + long]);
        domain.add_device(Box::new(LogicSource::new("SRC", sense, Logic::High).operated_at(flips)));
        let wiring = Wiring { sense, data, wake, supply: [1, 0], humidity: 2, temperature: 3 };
        domain.add_device(Box::new(Dht22::new("U1", model, wiring)));
        domain.initialize();
        let node = |at: f64, node: usize| match node {
            1 => volts(at),
            2 => air(at).0 * VOLTS_PER_UNIT,
            3 => air(at).1 * VOLTS_PER_UNIT,
            _ => 0.0,
        };
        domain.deliver_samples(0.0, node);
        loop {
            let settled = domain.settle_until(until, false, usize::MAX);
            if settled.halt != Halt::Sample {
                break;
            }
            domain.deliver_samples(settled.time, node);
        }
        domain
    }

    /// When DATA was pulled low and let go again.
    fn pulls(domain: &mut DigitalDomain) -> Vec<(f64, f64)> {
        let data = find(domain, "U1").unwrap().outputs[0];
        let edges: Vec<(f64, Logic)> = domain
            .take_log()
            .iter()
            .filter(|t| t.net == data && t.time > 0.0)
            .map(|t| (t.time, t.state))
            .collect();
        edges
            .chunks(2)
            .map(|pair| {
                assert_eq!((pair[0].1, pair[1].1), (Logic::Low, Logic::HighZ));
                (pair[0].0, pair[1].0)
            })
            .collect()
    }

    /// The bytes of one answer: a 1 is a high of more than 50 µs, as a host tells them.
    fn decode(pulls: &[(f64, f64)]) -> [u8; 5] {
        assert_eq!(pulls.len(), 42);
        let mut bytes = [0; 5];
        for (bit, pair) in pulls[1..].windows(2).enumerate() {
            let high = pair[1].0 - pair[0].1;
            bytes[bit / 8] = bytes[bit / 8] << 1 | u8::from(high > 50e-6);
        }
        bytes
    }

    const START: f64 = 1.1e-3;

    #[test]
    fn the_bytes_are_the_ones_in_the_makers_examples() {
        let bytes = |humidity, temperature| Reading { humidity, temperature }.bytes(Model::Dht22);
        // The earlier sheet, and the manual's V1.1.
        assert_eq!(bytes(652, 351), [0b10, 0b1000_1100, 0b1, 0b0101_1111, 0b1110_1110]);
        assert_eq!(bytes(658, 269), [0b10, 0b1001_0010, 0b1, 0b0000_1101, 0b1010_0010]);
        assert_eq!(bytes(0, -101)[2..4], [0b1000_0000, 0b0110_0101]);
        // Zero has no sign.
        assert_eq!(bytes(0, 0), [0; 5]);
    }

    #[test]
    fn an_answer_has_the_times_of_the_manual() {
        let mut domain = asked(&[(1.5, START)], 1.6, |_| 5.0, |_| (65.2, -10.1));
        let pulls = pulls(&mut domain);
        assert_eq!(decode(&pulls), [0b10, 0b1000_1100, 0x80, 0x65, 0x73]);
        let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-9, "{a} {b}");
        near(pulls[0].0, 1.5 + START + 30e-6);
        near(pulls[0].1 - pulls[0].0, 80e-6);
        near(pulls[1].0 - pulls[0].1, 80e-6);
        for (k, pair) in pulls[1..].windows(2).enumerate() {
            near(pair[0].1 - pair[0].0, 50e-6);
            let high = pair[1].0 - pair[0].1;
            assert!((22e-6..=30e-6).contains(&high) || (68e-6..=75e-6).contains(&high), "bit {k}");
        }
        near(pulls[41].1 - pulls[41].0, 50e-6);
    }

    #[test]
    fn a_start_is_800_microseconds_of_low() {
        for (low, answered) in [(100e-6, false), (790e-6, false), (800e-6, true), (18e-3, true)] {
            let mut domain = asked(&[(1.5, low)], 1.6, |_| 5.0, |_| (50.0, 20.0));
            assert_eq!(pulls(&mut domain).is_empty(), !answered, "{low}");
            let counts = find(&domain, "U1").unwrap().asked();
            assert_eq!((counts.answered, counts.short), (answered.into(), (!answered).into()));
        }
    }

    #[test]
    fn a_read_less_than_two_seconds_after_the_last_gets_no_answer() {
        // At 1.99 s, which an Uno's two seconds can be, there is one.
        for (gap, answers) in [(0.25, 1), (1.0, 1), (1.9, 1), (1.99, 2), (2.0, 2), (5.0, 2)] {
            let lows = [(1.5, START), (1.5 + gap, START)];
            let mut domain = asked(&lows, 1.6 + gap, |_| 5.0, |_| (50.0, 20.0));
            assert_eq!(pulls(&mut domain).len(), 42 * answers, "{gap}");
        }
        // One that is refused does not put the next one off.
        let lows = [(1.5, START), (2.5, START), (3.5, START)];
        let domain = asked(&lows, 3.6, |_| 5.0, |_| (50.0, 20.0));
        let expected = Asked { answered: 2, short: 0, soon: 1 };
        assert_eq!(find(&domain, "U1").unwrap().asked(), expected);
    }

    #[test]
    fn the_two_seconds_are_from_answer_to_answer() {
        // Held low for longer than that before the first one, and asked again at once.
        let lows = [(1.5, 2.5), (4.01, START)];
        let domain = asked(&lows, 4.1, |_| 5.0, |_| (50.0, 20.0));
        let expected = Asked { answered: 1, short: 0, soon: 1 };
        assert_eq!(find(&domain, "U1").unwrap().asked(), expected);
    }

    #[test]
    fn an_answer_stops_when_the_supply_goes() {
        // The answer is under way when the supply is looked at, at 1.51 s.
        let volts = |t: f64| if t > 1.509 { 0.0 } else { 5.0 };
        let mut domain = asked(&[(1.507, START)], 1.6, volts, |_| (50.0, 20.0));
        assert!(!find(&domain, "U1").unwrap().powered());
        let pulls = pulls(&mut domain);
        assert!((5..41).contains(&pulls.len()), "{}", pulls.len());
        assert!(pulls.last().unwrap().1 < 1.5102);
    }

    #[test]
    fn it_does_not_answer_in_the_first_second() {
        let mut domain = asked(&[(1e-3, START), (0.9, START)], 1.0, |_| 5.0, |_| (50.0, 20.0));
        assert!(pulls(&mut domain).is_empty());
        assert_eq!(find(&domain, "U1").unwrap().asked().soon, 2);
    }

    #[test]
    fn a_read_gives_the_measurement_made_after_the_read_before() {
        let air: Air = |t| if t < 3.0 { (40.0, 20.0) } else { (60.0, 30.0) };
        let lows = [(1.5, START), (10.0, START), (12.0, START)];
        let sent = |until| {
            let domain = asked(&lows, until, |_| 5.0, air);
            let sent = find(&domain, "U1").unwrap().sent().unwrap();
            (sent.humidity, sent.temperature)
        };
        assert_eq!([sent(2.0), sent(11.0), sent(13.0)], [(400, 200), (400, 200), (600, 300)]);
    }

    #[test]
    fn readings_stop_at_the_ends_of_the_range() {
        let sent = |air: Air| {
            find(&asked(&[(1.5, START)], 1.6, |_| 5.0, air), "U1").unwrap().sent().unwrap()
        };
        let reading = |humidity, temperature| Reading { humidity, temperature };
        assert_eq!(sent(|_| (120.0, 150.0)), reading(1000, 800));
        assert_eq!(sent(|_| (-5.0, -60.0)), reading(0, -400));
    }

    #[test]
    fn it_works_from_3v3_to_5v5() {
        for (volts, works) in [(0.0, false), (2.7, false), (3.3, true), (5.5, true), (9.0, false)] {
            let mut domain = asked(&[(1.5, START)], 1.6, |_| volts, |_| (50.0, 20.0));
            assert_eq!(find(&domain, "U1").unwrap().powered(), works, "{volts}");
            assert_eq!(pulls(&mut domain).len(), if works { 42 } else { 0 }, "{volts}");
        }
    }

    #[test]
    fn a_supply_that_comes_back_starts_the_first_second_again() {
        let volts = |t: f64| if (2.0..2.5).contains(&t) { 0.0 } else { 5.0 };
        let lows = [(1.5, START), (3.4, START), (3.6, START)];
        let domain = asked(&lows, 3.7, volts, |_| (50.0, 20.0));
        let expected = Asked { answered: 2, short: 0, soon: 1 };
        assert_eq!(find(&domain, "U1").unwrap().asked(), expected);
    }

    #[test]
    fn a_low_held_on_past_an_answer_counts_from_its_end() {
        // The host pulls DATA low in the middle of the answer and forgets it there.
        let domain = asked(&[(1.5, START), (1.503, 50e-3)], 1.6, |_| 5.0, |_| (50.0, 20.0));
        assert_eq!(find(&domain, "U1").unwrap().asked().soon, 1);
        let domain = asked(&[(1.5, START), (1.503, 1e-4)], 1.6, |_| 5.0, |_| (50.0, 20.0));
        assert_eq!(find(&domain, "U1").unwrap().asked().soon, 0);
    }

    #[test]
    fn a_dht11_writes_whole_percent_and_degrees_with_tenths() {
        let bytes = |humidity, temperature| Reading { humidity, temperature }.bytes(Model::Dht11);
        // 53 % and 24.4 °C, then the sum of the four.
        assert_eq!(bytes(530, 244), [53, 0, 24, 4, 81]);
        // Below zero the first bit of the tenths is set.
        assert_eq!(bytes(200, -101), [20, 0, 10, 0x81, 20 + 10 + 0x81]);
    }

    #[test]
    fn a_dht11_wants_18_ms_of_low_and_answers_in_its_own_times() {
        for (low, answered) in [(1.1e-3, false), (10e-3, false), (18e-3, true), (25e-3, true)] {
            let mut domain = asked_of(Model::Dht11, &[(1.5, low)], 1.6, |_| 5.0, |_| (53.4, 24.4));
            assert_eq!(pulls(&mut domain).is_empty(), !answered, "{low}");
        }
        let mut domain = asked_of(Model::Dht11, &[(1.5, 18e-3)], 1.6, |_| 5.0, |_| (53.4, 24.4));
        let pulls = pulls(&mut domain);
        assert_eq!(decode(&pulls), [53, 0, 24, 4, 81]);
        let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-9, "{a} {b}");
        near(pulls[0].0, 1.5 + 18e-3 + 13e-6);
        near(pulls[0].1 - pulls[0].0, 83e-6);
        near(pulls[1].0 - pulls[0].1, 87e-6);
        for (k, pair) in pulls[1..].windows(2).enumerate() {
            near(pair[0].1 - pair[0].0, 54e-6);
            let high = pair[1].0 - pair[0].1;
            assert!((23e-6..=27e-6).contains(&high) || (68e-6..=74e-6).contains(&high), "bit {k}");
        }
    }

    #[test]
    fn a_dht11_reads_within_its_range_and_draws_its_own_current() {
        let sent = |air: Air| {
            let domain = asked_of(Model::Dht11, &[(1.5, 20e-3)], 1.6, |_| 5.0, air);
            find(&domain, "U1").unwrap().sent().unwrap()
        };
        let reading = |humidity, temperature| Reading { humidity, temperature };
        assert_eq!(sent(|_| (100.0, 80.0)), reading(950, 600));
        assert_eq!(sent(|_| (0.0, -40.0)), reading(50, -200));
        assert_eq!(sent(|_| (44.6, 21.3)), reading(450, 213));
        let mut domain = asked_of(Model::Dht11, &[], 2.0, |_| 5.0, |_| (50.0, 20.0));
        assert_eq!(find(&domain, "U1").unwrap().draw(), Some(60e-6));
        domain.reset();
        assert_eq!(find(&domain, "U1").unwrap().draw(), Some(60e-6));
    }

    #[test]
    fn a_reset_forgets_the_run() {
        let mut domain = asked(&[(1.5, START)], 1.6, |_| 5.0, |_| (50.0, 20.0));
        domain.reset();
        let sensor = find(&domain, "U1").unwrap();
        assert_eq!((sensor.asked(), sensor.sent()), (Asked::default(), None));
        assert_eq!(sensor.draw(), Some(STANDBY));
    }

    /// The whole of it on a real wire: a pull-up, a host that pulls down, and the supply's current.
    #[test]
    fn on_a_wire_with_a_pull_up_the_node_and_the_supply_follow() {
        let json = r#"{"components":[
            {"type":"voltage_source","name":"VS","plus":"vdd","minus":"gnd","waveform":{"type":"dc","value":5}},
            {"type":"voltage_source","name":"RH","plus":"rh","minus":"gnd","waveform":{"type":"dc","value":0.652}},
            {"type":"voltage_source","name":"T","plus":"t","minus":"gnd","waveform":{"type":"dc","value":0.351}},
            {"type":"resistor","name":"R1","a":"vdd","b":"data","resistance":5100},
            {"type":"supply_current","name":"U1","plus":"vdd","minus":"gnd","current":0.000015}],
           "devices":[
            {"type":"logic_source","name":"SRC","output":"on","state":"low","flips":[1.5,1.5011]},
            {"type":"logic_source","name":"LOW","output":"low","state":"low","flips":[]},
            {"type":"tri_state","name":"HOST","input":"low","enable":"on","output":"wire","delay":0},
            {"type":"dht22","name":"U1:sensor","sense":"seen","data":"wire","humidity":"rh","temperature":"t",
             "plus":"vdd","minus":"gnd","draws":"U1","wake":"wake"}],
           "bridges":[
            {"direction":"to_analog","name":"DA","net":"wire","node":"data"},
            {"direction":"to_digital","name":"AD","node":"data","net":"seen"}]}"#;
        let netlist: Netlist = serde_json::from_str(json).unwrap();
        let mut circuit = netlist.compile().unwrap();
        let run = Simulator::default().transient(&mut circuit, TransientConfig::new(1.52)).unwrap();
        let sensor = find(&circuit.digital, "U1:sensor").unwrap();
        assert_eq!(sensor.sent(), Some(Reading { humidity: 652, temperature: 351 }));
        assert_eq!(sensor.asked().answered, 1);
        let volts = run.signal(run.index_of("v(data)").unwrap());
        let amps = run.current_signal(run.element_index("U1").unwrap());
        let at = |t: f64| run.time.iter().position(|&s| s >= t).unwrap();
        let let_go = 1.5011;
        for (after, high) in [(-100e-6, false), (15e-6, true), (70e-6, false), (150e-6, true)] {
            assert_eq!(volts[at(let_go + after)] > 4.5, high, "{after}");
        }
        // Whoever reads the wire sees each edge when it is, though the solver's own
        // steps are of 7.6 ms: a pull-up takes over as soon as the sensor lets go.
        let edges: Vec<f64> = (1..volts.len())
            .filter(|&k| run.time[k] > let_go + 20e-6 && (volts[k] > 2.5) != (volts[k - 1] > 2.5))
            .map(|k| run.time[k])
            .collect();
        let pulls: Vec<(f64, f64)> = edges.chunks(2).map(|pair| (pair[0], pair[1])).collect();
        assert_eq!(decode(&pulls), Reading { humidity: 652, temperature: 351 }.bytes(Model::Dht22));
        assert!((edges[1] - edges[0] - ANSWER_LOW).abs() < 10e-9);
        assert!((amps[at(1.4)] - STANDBY).abs() < 1e-9);
        assert!((amps[at(1.51)] - WORKING).abs() < 1e-9);
    }
}
