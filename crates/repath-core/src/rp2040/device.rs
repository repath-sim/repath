//! A Pico in the digital domain, on the plan of the AVR's device (see `avr`):
//! a committed machine, and a copy of it run ahead to the next change of a
//! pin, thrown away if an input the program could have read changes first.

use std::sync::Arc;

use super::{CONVERSION, FLASH_BASE, FREQUENCY, GPIOS, Machine, Stop};
use crate::avr::{I2cSupply, SerialByte};
use crate::digital::{DigitalDevice, EvalCtx, Logic, NetId};
use crate::i2c::{Bus, ClockPin, ClockPins, Unseen};

/// How far ahead a copy runs at most, and at least.
const MAX_CHUNK: u64 = 125_000;
const MIN_CHUNK: u64 = 256;
/// Instructions of the program that weigh as one event in a frame's budget.
const INSTRUCTIONS_PER_EVENT: u64 = 2;
/// A wake-up pulse's width: shorter than a cycle.
const WAKE_PULSE: f64 = 1e-12;

/// Count the program's work against the frame's budget. Cycles spent asleep
/// cost nothing and are not counted.
fn spend(ctx: &mut EvalCtx, instructions: u64) {
    ctx.spend((instructions / INSTRUCTIONS_PER_EVENT) as usize);
}

/// The first pin the ADC has an input on.
pub const FIRST_ANALOG: u8 = 26;

/// What the circuit gave the conversions, by the cycle each started at and its
/// input.
type Samples = Vec<((u64, usize), f64)>;

/// [`Machine::run`], giving a conversion its voltage when it is known. One still
/// unknown when it ends has no analog side to measure it, and reads 0 V.
fn run(samples: &Samples, machine: &mut Machine, limit: u64, watch: u32, now: u64) -> Stop {
    loop {
        match machine.run(limit, watch) {
            Stop::Sample(at, input) => {
                let known = samples.iter().find(|s| s.0 == (at, input)).map(|s| s.1);
                match known.or((at + CONVERSION <= now).then_some(0.0)) {
                    Some(volts) => machine.give_sample(volts),
                    None => return Stop::Sample(at, input),
                }
            }
            stop => return stop,
        }
    }
}

/// The newest bytes kept of what the UARTs sent.
const SERIAL_KEPT: usize = 1 << 16;

/// The nets a pin reaches.
#[derive(Debug, Clone, Copy, Default)]
pub struct PinNets {
    pub input: Option<NetId>,
    pub output: Option<NetId>,
    /// Driven high while the pad pulls up, and while it pulls down: what closes
    /// the resistor on a pin with an analog side.
    pub pullup: Option<NetId>,
    pub pulldown: Option<NetId>,
}

#[derive(Debug, Clone)]
struct Speculation {
    machine: Machine,
    stop: u64,
    /// It ran as far as it was let, with nothing changing.
    horizon: bool,
}

#[derive(Debug)]
pub struct Pico {
    name: String,
    image: Arc<[u8]>,
    pins: Vec<(u8, PinNets)>,
    wake: NetId,
    inputs: Vec<NetId>,
    outputs: Vec<NetId>,
    /// The output slot and the pin it is driven by.
    drives: Vec<(usize, u8)>,
    published: Vec<Logic>,
    /// The output slot of each pull's net, its pin, and whether it pulls up.
    pulls: Vec<(usize, u8, bool)>,
    watch: u32,
    /// The analog nodes of the ADC's pins, and the input each is.
    nodes: Vec<usize>,
    channels: Vec<usize>,
    temperature: f64,
    samples: Samples,
    /// The devices on its two I2C buses as they power up, those of them whose
    /// supply is in the circuit, and the nets of the pins they are on.
    buses: [Bus; 2],
    supplies: Vec<(usize, I2cSupply)>,
    /// The wired pins of clocks on the buses.
    clocks: ClockPins,
    i2c_nets: Vec<NetId>,
    /// The nets of each controller, and the transfers of it that were not drawn.
    bus_nets: [Vec<NetId>; 2],
    unseen: [Unseen; 2],
    /// Whether the transfers are drawn: there is something to see them.
    draws_i2c: bool,
    /// The newest bytes out of the UARTs, and how many have been in all.
    serial: Vec<SerialByte>,
    serial_sent: usize,
    committed: Machine,
    speculation: Option<Speculation>,
    /// The levels of the input nets, a bit for each pin, and the pins that are
    /// driven by nothing.
    sampled: u32,
    floating: u32,
    chunk: u64,
}

impl Pico {
    /// A Pico with `image` in its flash from [`FLASH_BASE`], `pins` by GPIO
    /// number, and `analog` the node each of the ADC's pins is on. `wake` is a
    /// net of the device's own, and `temperature` the circuit's, in kelvin.
    pub fn new(
        name: &str,
        image: Arc<[u8]>,
        pins: &[(u8, PinNets)],
        analog: &[(u8, usize)],
        temperature: f64,
        wake: NetId,
    ) -> Self {
        let pins: Vec<_> =
            pins.iter().copied().filter(|&(pin, _)| usize::from(pin) < GPIOS).collect();
        let mut inputs: Vec<NetId> = pins.iter().filter_map(|(_, nets)| nets.input).collect();
        inputs.push(wake);
        let (mut outputs, mut drives, mut watch) = (Vec::new(), Vec::new(), 0);
        let mut pulls = Vec::new();
        for &(pin, nets) in &pins {
            // Every pin with a net, not only those that drive one: a copy must
            // stop where a pin turns into an input, to read what is outside.
            watch |= 1 << pin;
            if let Some(net) = nets.output {
                drives.push((outputs.len(), pin));
                outputs.push(net);
            }
            for (net, up) in [(nets.pullup, true), (nets.pulldown, false)] {
                if let Some(net) = net {
                    pulls.push((outputs.len(), pin, up));
                    outputs.push(net);
                }
            }
        }
        outputs.push(wake);
        let nodes = analog.iter().map(|&(_, node)| node).collect();
        let channels: Vec<usize> =
            analog.iter().map(|&(pin, _)| usize::from(pin - FIRST_ANALOG)).collect();
        let mut pico = Self {
            name: name.to_owned(),
            committed: Machine::new(image.clone()),
            image,
            pins,
            wake,
            inputs,
            published: vec![Logic::Unknown; outputs.len()],
            outputs,
            drives,
            pulls,
            watch,
            nodes,
            channels,
            temperature,
            samples: Samples::new(),
            buses: Default::default(),
            supplies: Vec::new(),
            clocks: ClockPins::default(),
            i2c_nets: Vec::new(),
            bus_nets: Default::default(),
            unseen: Default::default(),
            draws_i2c: false,
            serial: Vec::new(),
            serial_sent: 0,
            speculation: None,
            sampled: 0,
            floating: 0,
            chunk: MIN_CHUNK,
        };
        pico.connect();
        pico
    }

    /// The bytes out of the UARTs from the `from`-th sent on, as far back as
    /// they are kept.
    pub fn serial_from(&self, from: usize) -> &[SerialByte] {
        let dropped = self.serial_sent - self.serial.len();
        &self.serial[from.saturating_sub(dropped).min(self.serial.len())..]
    }

    /// The baud rate the receiver of UART `n` is set to, or `None` while it is off.
    pub fn listening(&self, n: usize) -> Option<f64> {
        self.committed.listening(n)
    }

    /// How many bytes have gone out of the UARTs.
    pub fn serial_sent(&self) -> usize {
        self.serial_sent
    }

    /// What has been run sent over I2C without being drawn.
    fn collect_unseen(&mut self) {
        for n in 0..2 {
            for (from, to) in self.committed.take_i2c_unseen(n) {
                self.unseen[n].add(Self::time_of(from), Self::time_of(to));
            }
        }
    }

    /// The stretches, in seconds, of transfers not drawn on `net`.
    pub fn unseen_i2c(&self, net: NetId) -> Vec<(f64, f64)> {
        let Some(n) = (0..2).find(|&n| self.bus_nets[n].contains(&net)) else {
            return Vec::new();
        };
        let (ended, since) = self.committed.i2c_unseen(n);
        let under_way = since.map(|since| (since, self.committed.cycle()));
        let more = ended.iter().copied().chain(under_way);
        self.unseen[n].with(more.map(|(from, to)| (Self::time_of(from), Self::time_of(to))))
    }

    fn collect_serial(&mut self) {
        let held = self.serial.len();
        let sent = self.committed.take_serial().map(|(cycle, port, byte)| SerialByte {
            time: Self::time_of(cycle),
            port,
            byte,
        });
        self.serial.extend(sent);
        // The two UARTs come one after the other.
        self.serial[held..].sort_by(|a, b| a.time.total_cmp(&b.time));
        self.serial_sent += self.serial.len() - held;
        if self.serial.len() > 2 * SERIAL_KEPT {
            self.serial.drain(..self.serial.len() - SERIAL_KEPT);
        }
    }

    fn connect(&mut self) {
        let wired = self.channels.iter().fold(0, |wired, &input| wired | 1 << input);
        self.committed.connect_adc(wired, self.temperature);
        let unread = self.unread();
        self.floating = unread;
        self.committed.set_floating_inputs(0, unread);
        self.committed.connect_i2c(self.buses.clone(), unread);
        self.committed.draw_i2c(self.draws_i2c);
    }

    /// The pins with no net to read: nothing outside drives them.
    fn unread(&self) -> u32 {
        let read = (self.pins.iter())
            .filter(|(_, nets)| nets.input.is_some())
            .fold(0, |read, &(pin, _)| read | 1 << pin);
        !read
    }

    /// The Pico with `bus` on the pins of its I2C controller `n`, whose nets
    /// are `nets`.
    pub fn with_i2c(mut self, n: usize, bus: Bus, nets: &[NetId]) -> Self {
        self.buses[n] = bus;
        self.i2c_nets.extend(nets);
        self.bus_nets[n].extend(nets);
        self.connect();
        self
    }

    /// The nets that say whether the supply of the device at `target` on bus `n`
    /// is high enough, and whether it is too high.
    pub fn with_i2c_supply(mut self, n: usize, target: usize, enough: NetId, over: NetId) -> Self {
        self.inputs.extend([enough, over]);
        self.buses[n].set_power(target, false);
        self.supplies.push((n, I2cSupply::new(target, enough, over)));
        self.connect();
        self
    }

    /// The `pin` of the clock at `target` on bus `n` is on `net`.
    pub fn with_clock_pin(mut self, n: usize, target: usize, pin: ClockPin, net: NetId) -> Self {
        // The wake is the last output, and stays so.
        let wake = self.outputs.pop().expect("the wake");
        self.clocks.wire(&mut self.outputs, (n, target), pin, net);
        self.outputs.push(wake);
        self.published.extend([Logic::Unknown]);
        self.connect();
        self
    }

    /// As the AVR's: see there.
    fn drive_clocks(&mut self, ctx: &mut EvalCtx) {
        if self.clocks.is_empty() {
            return;
        }
        let idle = self.speculation.is_none();
        let counted = if idle { ctx.now } else { self.committed_time() };
        self.committed.advance_clocks(counted);
        let machine = &self.committed;
        let target = |n: usize, target: usize| machine.i2c_bus(n).targets.get(target);
        if let Some(at) = self.clocks.drive(target, ctx) {
            self.wake_at(ctx, Self::cycle_at(at) + 1);
        }
    }

    /// The device called `name` on either I2C bus, as it is now.
    pub fn i2c_target(&self, name: &str) -> Option<&crate::i2c::Target> {
        (0..2).find_map(|n| self.committed.i2c_bus(n).get(name))
    }

    /// The instant the I2C devices are as of.
    pub fn committed_time(&self) -> f64 {
        Self::time_of(self.committed.cycle())
    }

    /// The nets of its I2C buses.
    pub fn i2c_nets(&self) -> &[NetId] {
        &self.i2c_nets
    }

    /// Show the I2C transfers on the pins, or stop showing them.
    pub fn draw_i2c(&mut self, ctx: &mut EvalCtx, on: bool) {
        if self.draws_i2c == on {
            return;
        }
        self.draws_i2c = on;
        let now = Self::cycle_at(ctx.now);
        // With nothing run ahead yet there is nothing to redo.
        if self.speculation.take().is_none() {
            self.committed.draw_i2c(on);
            return;
        }
        self.chunk = MIN_CHUNK;
        self.catch_up(ctx, now);
        self.committed.draw_i2c(on);
        self.publish(ctx, now);
        self.speculate(ctx, now);
    }

    /// What the devices on the buses draw, once for each picture shown.
    fn follow_draws(&mut self, now: f64, settled: bool) {
        for (n, supply) in &mut self.supplies {
            let target = &self.committed.i2c_bus(*n).targets[supply.target];
            let Some(oled) = target.as_oled() else { continue };
            if now >= supply.next || settled {
                supply.follow(oled, now);
            }
        }
    }

    /// A supply on a bus came or went.
    fn switch_supplies(&mut self, ctx: &mut EvalCtx, now: u64) {
        let on = |supply: &I2cSupply| {
            ctx.read(supply.enough) == Logic::High && ctx.read(supply.over) != Logic::High
        };
        let changed: Vec<usize> = (self.supplies.iter().enumerate())
            .filter_map(|(i, (_, supply))| (on(supply) != supply.on).then_some(i))
            .collect();
        if changed.is_empty() {
            return;
        }
        self.speculation = None;
        self.chunk = MIN_CHUNK;
        self.catch_up(ctx, now);
        for i in changed {
            let (n, supply) = &mut self.supplies[i];
            supply.on = !supply.on;
            self.committed.set_i2c_power(*n, supply.target, supply.on);
        }
        self.follow_draws(ctx.now, true);
    }

    /// The conversion the program has got to and nothing has been measured for:
    /// the cycle it started at and its input.
    fn owed_sample(&self) -> Option<(u64, usize)> {
        let machine = self.speculation.as_ref().map_or(&self.committed, |s| &s.machine);
        machine.sample_wanted().filter(|&key| !self.samples.iter().any(|s| s.0 == key))
    }

    /// The core's last fault, if it locked up.
    pub fn fault(&self) -> Option<super::Fault> {
        self.committed.fault()
    }

    /// The cycle the committed machine is at, and where the flash begins.
    pub fn progress(&self) -> (u64, u32) {
        (self.committed.cycle(), FLASH_BASE)
    }

    fn cycle_at(t: f64) -> u64 {
        // A wake-up for cycle n arrives as n / f give or take a rounding error.
        let x = t * FREQUENCY;
        (x + (x.abs() * 1e-12).max(1e-6)).floor().max(0.0) as u64
    }

    fn time_of(cycle: u64) -> f64 {
        cycle as f64 / FREQUENCY
    }

    /// The pins whose nets are high, and those nothing drives.
    fn levels(&self, ctx: &EvalCtx) -> (u32, u32) {
        let mut levels = (0, self.unread());
        for &(pin, nets) in &self.pins {
            match nets.input.map(|net| ctx.read(net)) {
                Some(Logic::High) => levels.0 |= 1 << pin,
                Some(Logic::HighZ | Logic::Unknown) => levels.1 |= 1 << pin,
                _ => {}
            }
        }
        levels
    }

    /// Drive what differs from what was last driven, as of cycle `at`.
    fn publish(&mut self, ctx: &mut EvalCtx, at: u64) {
        let pins = self.committed.pins();
        for &(slot, pin) in &self.drives {
            let level = if pins.driven >> pin & 1 == 0 {
                Logic::HighZ
            } else {
                Logic::from_bool(pins.high >> pin & 1 != 0)
            };
            if self.published[slot] != level {
                self.published[slot] = level;
                ctx.drive_at(slot, self.outputs[slot], level, Self::time_of(at));
            }
        }
        for &(slot, pin, up) in &self.pulls {
            let pulled = if up { pins.pulled_up } else { pins.pulled_down };
            let level = Logic::from_bool(pulled >> pin & 1 != 0);
            if self.published[slot] != level {
                self.published[slot] = level;
                ctx.drive_at(slot, self.outputs[slot], level, Self::time_of(at));
            }
        }
    }

    fn wake_at(&self, ctx: &mut EvalCtx, cycle: u64) {
        let slot = self.outputs.len() - 1;
        let time = Self::time_of(cycle).max(ctx.now);
        ctx.drive_at(slot, self.wake, Logic::High, time);
        ctx.drive_at(slot, self.wake, Logic::Low, time + WAKE_PULSE);
    }

    /// Run the committed machine up to `now` with the inputs it has.
    fn catch_up(&mut self, ctx: &mut EvalCtx, now: u64) {
        let before = self.committed.instructions();
        while let Stop::Changed(at) = run(&self.samples, &mut self.committed, now, self.watch, now)
        {
            self.publish(ctx, at);
        }
        spend(ctx, self.committed.instructions() - before);
        self.collect_serial();
        self.collect_unseen();
        self.follow_draws(self.committed_time(), false);
    }

    fn adopt(&mut self, ctx: &mut EvalCtx, speculation: Speculation) {
        self.committed = speculation.machine;
        self.committed.set_floating_inputs(self.sampled, self.floating);
        let oldest = self.committed.cycle().saturating_sub(CONVERSION);
        self.samples.retain(|s| s.0.0 >= oldest);
        self.publish(ctx, speculation.stop);
        self.collect_serial();
        self.collect_unseen();
        self.follow_draws(self.committed_time(), false);
        if speculation.horizon {
            self.chunk = (self.chunk * 2).min(MAX_CHUNK);
        }
    }

    /// Run a copy ahead and ask to be woken where it stopped, or adopt it at
    /// once if that is already now.
    fn speculate(&mut self, ctx: &mut EvalCtx, now: u64) {
        loop {
            let mut machine = self.committed.clone();
            let before = machine.cycle();
            let limit = before.max(now) + self.chunk;
            let (stop, horizon) = match run(&self.samples, &mut machine, limit, self.watch, now) {
                Stop::Changed(at) => (at, false),
                Stop::Reached => (machine.cycle(), true),
                Stop::Fault(at) => (at, false),
                // Woken where the conversion ends, by when it has been measured.
                Stop::Sample(at, _) => (at + CONVERSION, false),
            };
            let ran = machine.cycle() - before;
            spend(ctx, machine.instructions() - self.committed.instructions());
            // Locked up: nothing more will come of it.
            if ran == 0 && machine.fault().is_some() {
                return;
            }
            let speculation = Speculation { machine, stop, horizon };
            if speculation.stop <= now {
                self.adopt(ctx, speculation);
                continue;
            }
            self.wake_at(ctx, speculation.stop);
            self.speculation = Some(speculation);
            return;
        }
    }
}

impl DigitalDevice for Pico {
    fn name(&self) -> &str {
        &self.name
    }

    fn kind(&self) -> &'static str {
        "pico"
    }

    fn input_nets(&self) -> &[NetId] {
        &self.inputs
    }

    fn output_nets(&self) -> &[NetId] {
        &self.outputs
    }

    fn analog_nodes(&self) -> &[usize] {
        &self.nodes
    }

    fn sample_due(&self) -> Option<f64> {
        self.owed_sample().map(|(cycle, _)| Self::time_of(cycle))
    }

    fn take_draws_of(&mut self, part: usize) -> Vec<(f64, f64)> {
        let supply = self.supplies.get_mut(part);
        supply.map(|(_, s)| std::mem::take(&mut s.changes)).unwrap_or_default()
    }

    fn take_sample(&mut self, voltages: &[f64]) {
        let Some((cycle, input)) = self.owed_sample() else { return };
        let node = self.channels.iter().position(|&c| c == input);
        let volts = node.and_then(|n| voltages.get(n)).copied().unwrap_or(0.0);
        self.samples.push(((cycle, input), volts));
    }

    fn initialize(&mut self, ctx: &mut EvalCtx) {
        self.reset();
        let slot = self.outputs.len() - 1;
        ctx.drive(slot, self.wake, Logic::Low, 0.0);
        self.publish(ctx, 0);
        self.evaluate(ctx);
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        let now = Self::cycle_at(ctx.now);
        self.switch_supplies(ctx, now);
        let (levels, floating) = self.levels(ctx);
        if let Some(due) = self.speculation.take_if(|s| s.stop <= now) {
            self.adopt(ctx, due);
        }
        // A pin the chip drives is read back as it drives it, so what its net
        // does cannot have been seen by the copy run ahead.
        let changed = (levels ^ self.sampled) | (floating ^ self.floating);
        let seen = changed & !self.committed.pins().driven;
        (self.sampled, self.floating) = (levels, floating);
        if seen != 0 {
            self.speculation = None;
            self.chunk = MIN_CHUNK;
            self.catch_up(ctx, now);
            self.committed.set_floating_inputs(levels, floating);
        }
        if self.speculation.is_none() {
            self.speculate(ctx, now);
        }
        self.drive_clocks(ctx);
    }

    fn reset(&mut self) {
        self.committed = Machine::new(self.image.clone());
        self.connect();
        self.samples.clear();
        self.serial.clear();
        self.serial_sent = 0;
        self.speculation = None;
        self.sampled = 0;
        self.published.fill(Logic::Unknown);
        self.clocks.restart();
        self.chunk = MIN_CHUNK;
    }
}
