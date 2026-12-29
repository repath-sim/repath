//! A microcontroller in the digital domain: an ATmega328P — the chip on an
//! Arduino Uno and a Nano — or an ATmega2560, a Mega's, running a compiled
//! program, with its port pins on nets.
//!
//! The chip is cycle-exact, and the digital domain is event-driven; stepping
//! the event queue sixteen million times a simulated second to bridge the two
//! would cost more than everything else in a circuit put together. So the
//! device runs ahead instead, and only ever tells the domain about things that
//! have happened:
//!
//! - It keeps a *committed* machine, at a cycle where everything it did has
//!   been published, and the input levels it last saw.
//! - After every evaluation it *speculates*: a copy of the machine runs on
//!   with the inputs as they are, up to the first cycle at which a pin it
//!   drives (or a pull-up) changes, or up to a horizon. Nothing is emitted; the
//!   device only schedules a wake-up for that cycle, by pulsing a net of its
//!   own the way `digital::Memory` does.
//! - Woken at that cycle with the inputs unchanged, it adopts the copy and
//!   emits the change at that very instant.
//! - Told of an input change before then, it throws the copy away, runs the
//!   committed machine up to the change with the *old* inputs — which is
//!   right, since they held until then — applies the new ones and speculates
//!   again. A copy that never read a pin after the change, with no pin
//!   interrupt armed, would have run the same either way, and is kept.
//!
//! A wake-up left behind by a discarded copy is harmless: being evaluated with
//! nothing new to do is a no-op.
//!
//! Time is `floor(t * f)` cycles from the start of the run. An instruction is
//! atomic, so an input that changes while one runs is seen by the next: the
//! committed machine can stand a few cycles past the domain's clock, never
//! behind it, and what it emits carries the cycle it happened on.
//!
//! # Measuring a voltage
//!
//! The converter needs what is on an analog node, which the digital domain
//! does not know, and which the analog solver — behind the domain, and
//! further behind a speculation — does not know yet either. What makes it
//! possible is that a conversion says long beforehand when it will sample:
//! the sample-and-hold instant is fixed the moment ADSC is written, and the
//! result is not needed until the conversion ends, eleven and a half ADC
//! clocks after that.
//!
//! So a conversion runs on without its voltages, and the machine stops only
//! where it is to end without them (`Stop::Sample`). The device tells the
//! domain the sample-and-hold instant it is owed ([`DigitalDevice::sample_due`]),
//! the domain is not run past that instant, the solver makes it a timepoint
//! and hands over the node voltages solved there, and the conversion ends on
//! its cycle with them. What was measured is kept by cycle, so a speculation
//! thrown away and run again — through the same conversion, at the same
//! instant — finds it rather than asking twice.
//!
//! The pin is measured as the node is, with nothing hung on it: the 14 pF
//! sample-and-hold capacitor and the input's leakage are not a load here,
//! which matters only behind a source of tens of kilohms or more.

mod adc;
#[cfg(test)]
pub(crate) mod asm;
#[cfg(test)]
mod atmega2560;
#[cfg(test)]
mod attiny85;
mod baud;
mod chip;
mod clock;
mod cpu;
mod debug;
mod eeprom;
pub mod hex;
mod machine;
mod receiver;
mod spi;
mod timer;
mod timer1;
mod twi;
mod twi_slave;
mod usb_serial;
mod usi;
mod watchdog;

use std::sync::Arc;

use crate::digital::{DigitalDevice, EvalCtx, Logic, NetId};
use crate::element::NodeId;
use crate::i2c::ssd1306::{self, Look};
use crate::i2c::{Bus, Ssd1306, Unseen};
use adc::AnalogLevels;
use chip::{Atmega328p, Atmega2560, Attiny85, Bits, Chip};
pub use chip::{Model, Pin};
use clock::Clock;
use debug::Traps;
pub use debug::{Check, Compare, Operand, Snapshot, Step, Watchpoint};
pub use machine::{Fault, Peripheral};
use machine::{Machine, PinLevels, PinOutputs, Stop, Watch, flash_words};
pub use usb_serial::UsbSerial;

/// The clock an Arduino Uno, a Nano and a Mega 2560 run their chip at.
pub const DEFAULT_FREQUENCY: f64 = 16e6;

/// The longest a speculation runs without an output changing, in seconds.
///
/// Trades the cost of waking against the cost of being wrong: every horizon
/// reached is an evaluation, and every input change throws away whatever was
/// run past it. A millisecond is a thousand wake-ups a simulated second for a
/// program that never touches its pins, and at most a millisecond of work lost
/// to one input change — and less in practice, since a speculation cut short
/// starts again from [`MIN_CHUNK`] and only doubles back up while nothing
/// interrupts it.
const HORIZON: f64 = 1e-3;

/// Where a speculation's length starts after an input cut one short, in
/// cycles: an input toggling every few microseconds wastes about as much as
/// it costs to follow.
const MIN_CHUNK: u64 = 256;

/// How many instructions cost about as much as one digital event, for the
/// frame's budget: see [`crate::digital::EvalCtx::spend`]. An instruction is
/// some forty nanoseconds in the browser, an event about ninety.
const INSTRUCTIONS_PER_EVENT: u64 = 2;

/// A wake-up pulse's width. Anything shorter than a clock cycle will do.
const WAKE_PULSE: f64 = 1e-12;

/// The most bytes of a chip's serial output held at once. A run is polled
/// for what it sent every frame, so only a reader that has fallen this far
/// behind loses any; the oldest go first, and the count of all sent stays
/// exact. 64 Ki bytes is over five seconds of 115 200 baud flat out, and
/// with up to twice that held, at 16 bytes each, two megabytes; kept whole,
/// an hour of `Serial.println` in a loop held hundreds of megabytes of the
/// module's memory.
#[cfg(not(test))]
const SERIAL_KEPT: usize = 1 << 16;
/// Small enough for a test to overflow it in a few thousand cycles.
#[cfg(test)]
const SERIAL_KEPT: usize = 8;

/// The nets one pin reaches. A pin used both ways is given its output and,
/// separately, a net that reads the level back; either may be absent.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PinNets {
    /// Read by PINx. Low and unknown read as 0. High impedance — nothing
    /// driving the net — reads as whatever the chip puts on the pin itself:
    /// its output, or 1 with its pull-up on, else 0.
    pub input: Option<NetId>,
    /// Driven high or low as an output, high impedance as an input.
    pub output: Option<NetId>,
    /// High while the pin's internal pull-up is on (an input with PORTx set),
    /// low otherwise: for the analog side to hang the resistor from.
    pub pullup: Option<NetId>,
}

/// The analog nodes the converter measures. A leg left out reads as ground.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct AnalogPins {
    /// ADC0 and on, by [`Model::adc_channel`].
    pub channels: [Option<NodeId>; adc::CHANNELS],
    pub aref: Option<NodeId>,
    pub avcc: Option<NodeId>,
    /// What the converter measures from.
    pub agnd: Option<NodeId>,
}

/// What the converter sampled, as the analog side said.
#[derive(Debug, Default)]
struct Samples {
    /// Whether the chip has any analog node to measure. With none, every
    /// voltage is 0 V and a conversion waits for nobody.
    measured: bool,
    /// Levels by sample-and-hold cycle, oldest first.
    taken: Vec<(u64, AnalogLevels)>,
}

impl Samples {
    fn get(&self, cycle: u64) -> Option<AnalogLevels> {
        if !self.measured {
            return Some(AnalogLevels::default());
        }
        self.taken.iter().find(|(c, _)| *c == cycle).map(|(_, levels)| *levels)
    }

    /// Forget what nothing from `machine` on can ask for again.
    fn prune<C: Chip>(&mut self, machine: &Machine<C>) {
        let keep = machine.adc_sample_needed().map_or(machine.cycle, |c| c.min(machine.cycle));
        self.taken.retain(|(c, _)| *c >= keep);
    }

    /// [`Machine::run_until`], giving a conversion what it sampled whenever that is
    /// known. Stopped where one is due to end, it stays stopped only while
    /// the end is ahead of `now`: the domain is never run past an instant
    /// owed a sample, so one still unknown by the end of its conversion means
    /// there is no analog side to measure it, and it reads 0 V.
    fn run<C: Chip>(
        &self,
        machine: &mut Machine<C>,
        limit: u64,
        watch: &Watch<C::Pins>,
        now: u64,
        traps: Option<&Traps>,
    ) -> Stop {
        loop {
            match machine.run_until(limit, watch, traps) {
                Stop::Sample(at) => {
                    let cycle = machine.adc_sample_needed().unwrap_or(at);
                    let levels = match self.get(cycle) {
                        Some(levels) => levels,
                        None if at <= now => AnalogLevels::default(),
                        None => return Stop::Sample(at),
                    };
                    machine.give_adc_levels(levels);
                }
                stop => return stop,
            }
        }
    }
}

/// A byte that went out of a USART, timed when its stop bit ended.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SerialByte {
    pub time: f64,
    /// Which USART: 0 is the one an Arduino calls `Serial`.
    pub port: u8,
    pub byte: u8,
}

/// The first time the program used a peripheral that is not simulated, timed
/// at the start of the instruction that did it — or the first time an I2C
/// address went unanswered, timed at the acknowledge that never came.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Notice {
    pub time: f64,
    pub peripheral: Peripheral,
}

#[derive(Debug)]
struct Speculation<C: Chip> {
    machine: Machine<C>,
    /// The cycle to adopt it at.
    stop: u64,
    /// Whether it stopped at the horizon rather than at an event.
    horizon: bool,
    /// Whether it stopped before an instruction a debugger stops at.
    trapped: bool,
}

impl<C: Chip> Speculation<C> {
    fn new(machine: Machine<C>, stop: Stop) -> Self {
        let at = match stop {
            // Waiting for a sample is woken where the conversion ends, by when
            // the sample has been taken.
            Stop::Changed(at) | Stop::Fault(at) | Stop::Sample(at) | Stop::Trap(at) => at,
            Stop::Limit | Stop::Idle => machine.cycle,
        };
        Self {
            machine,
            stop: at,
            horizon: stop == Stop::Limit,
            trapped: matches!(stop, Stop::Trap(_)),
        }
    }
}

/// The supply of a device on the I2C bus: whether it is one, and what is drawn from it.
#[derive(Debug)]
pub(crate) struct I2cSupply {
    /// The device, by its place on the bus.
    pub(crate) target: usize,
    pub(crate) enough: NetId,
    pub(crate) over: NetId,
    pub(crate) on: bool,
    amps: f64,
    /// What it showed when that was worked out, and when it is to be worked out again.
    look: Look,
    pub(crate) next: f64,
    pub(crate) changes: Vec<(f64, f64)>,
}

impl I2cSupply {
    pub(crate) fn new(target: usize, enough: NetId, over: NetId) -> Self {
        Self {
            target,
            enough,
            over,
            on: false,
            amps: ssd1306::ASLEEP,
            look: Look::default(),
            next: 0.0,
            changes: Vec::new(),
        }
    }

    pub(crate) fn follow(&mut self, oled: &Ssd1306, at: f64) {
        let look = oled.look(at);
        if look == self.look {
            return;
        }
        self.look = look;
        self.next = at + oled.frame();
        let amps = oled.draws(at);
        if amps != self.amps {
            self.amps = amps;
            self.changes.push((at, amps));
        }
    }
}

/// A chip as a digital device.
struct Device<C: Chip> {
    name: String,
    frequency: f64,
    flash: Arc<[u16]>,
    pins: Vec<(Pin, PinNets)>,
    reset: Option<NetId>,
    wake: NetId,
    inputs: Vec<NetId>,
    outputs: Vec<NetId>,
    /// Output slot and pin of each drive net, and of each pull-up net.
    drives: Vec<(usize, C::Pins)>,
    pullups: Vec<(usize, C::Pins)>,
    /// The same of what holds SDA and SCL high on a net with no analog side,
    /// and those slots alone, as [`DigitalDevice::weak_outputs`].
    held: Vec<(usize, C::Pins)>,
    weak: Vec<usize>,
    wake_slot: usize,
    watch: Watch<C::Pins>,
    max_chunk: u64,
    committed: Machine<C>,
    speculation: Option<Speculation<C>>,
    /// Input changes the speculation was kept through, for the committed
    /// machine to replay if it has to catch up.
    pending: Vec<(u64, PinLevels<C::Pins>)>,
    /// The inputs as last seen, `None` before the first evaluation.
    sampled: Option<PinLevels<C::Pins>>,
    in_reset: bool,
    /// What each output slot was last driven to.
    published: Vec<Logic>,
    chunk: u64,
    serial: Vec<SerialByte>,
    /// How many of the bytes sent are no longer in `serial`.
    serial_dropped: usize,
    notices: Vec<Notice>,
    /// Pins and converter inputs read loose and not yet asked about.
    read_loose: C::Pins,
    converted_loose: u16,
    fault: Option<Fault>,
    /// Every converter input, then AREF, AVCC and AGND, with ground for a leg not
    /// wired; or nothing, for a chip that measures nothing.
    analog: Vec<NodeId>,
    samples: Samples,
    /// The devices on its I2C bus as they power up, for each new run.
    i2c: Bus,
    /// Those of them whose supply is in the circuit.
    supplies: Vec<I2cSupply>,
    /// Whether its board's bootloader runs before the program.
    bootloader: bool,
    /// Whether the TWI's transfers are drawn on SDA and SCL: there is something
    /// to see them. Edges nobody looks at would only cost time.
    draws_i2c: bool,
    /// The transfers that were not.
    unseen: Unseen,
    /// Where a debugger stops the program, if one does.
    traps: Option<Box<Traps>>,
    /// The cycle a debugger has it stopped at. The committed machine stands
    /// there, and nothing is speculated past it.
    stopped: Option<u64>,
}

impl<C: Chip> std::fmt::Debug for Device<C> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct(C::NAME)
            .field("name", &self.name)
            .field("frequency", &self.frequency)
            .field("committed", &self.committed)
            .field("fault", &self.fault)
            .finish_non_exhaustive()
    }
}

impl<C: Chip> Device<C> {
    /// See [`Mcu::new`].
    fn new(
        name: String,
        firmware: &[u8],
        frequency: f64,
        pins: &[(Pin, PinNets)],
        reset: Option<NetId>,
        wake: NetId,
    ) -> Self {
        let frequency =
            if frequency.is_finite() && frequency > 0.0 { frequency } else { DEFAULT_FREQUENCY };
        let flash = flash_words::<C>(firmware);
        let mut inputs = Vec::new();
        let mut outputs = Vec::new();
        let mut drives = Vec::new();
        let mut pullups = Vec::new();
        let (mut held, mut weak) = (Vec::new(), Vec::new());
        let mut watch = Watch::default();
        for &(pin, nets) in pins {
            let bit = C::Pins::pin(pin.number());
            inputs.extend(nets.input);
            if let Some(net) = nets.output {
                drives.push((outputs.len(), bit));
                outputs.push(net);
                watch.drive |= bit;
            }
            if let Some(net) = nets.pullup {
                pullups.push((outputs.len(), bit));
                outputs.push(net);
                watch.pullup |= bit;
            }
            // SDA or SCL on a net with no analog side: what pulls it up is a
            // weak output of its own, which a low on the net overrides.
            if let Some(net) = nets.output
                && nets.pullup.is_none()
                && Self::is_i2c(pin)
            {
                held.push((outputs.len(), bit));
                weak.push(outputs.len());
                outputs.push(net);
            }
        }
        inputs.extend(reset);
        inputs.push(wake);
        let wake_slot = outputs.len();
        outputs.push(wake);
        let max_chunk = ((HORIZON * frequency) as u64).max(MIN_CHUNK);
        Self {
            name,
            frequency,
            committed: Machine::new(flash.clone(), 0, frequency),
            flash,
            pins: pins.to_vec(),
            reset,
            wake,
            inputs,
            published: vec![Logic::Unknown; outputs.len()],
            outputs,
            drives,
            pullups,
            held,
            weak,
            wake_slot,
            watch,
            max_chunk,
            speculation: None,
            pending: Vec::new(),
            sampled: None,
            in_reset: false,
            chunk: MIN_CHUNK,
            serial: Vec::new(),
            serial_dropped: 0,
            notices: Vec::new(),
            read_loose: C::Pins::default(),
            converted_loose: 0,
            fault: None,
            analog: Vec::new(),
            samples: Samples::default(),
            i2c: Bus::default(),
            supplies: Vec::new(),
            bootloader: false,
            draws_i2c: false,
            unseen: Unseen::default(),
            traps: None,
            stopped: None,
        }
    }

    fn is_i2c(pin: Pin) -> bool {
        pin.number() == C::SDA || pin.number() == C::SCL
    }

    fn set_analog(&mut self, pins: AnalogPins) {
        let legs: Vec<Option<NodeId>> = pins.channels[..C::ADC_INPUTS.count()]
            .iter()
            .copied()
            .chain([pins.aref, pins.avcc, pins.agnd])
            .collect();
        self.samples.measured = legs.iter().any(Option::is_some);
        self.analog = if self.samples.measured {
            legs.iter().map(|n| n.unwrap_or(crate::circuit::Circuit::GROUND)).collect()
        } else {
            Vec::new()
        };
    }

    fn set_i2c(&mut self, bus: Bus) {
        self.committed.set_i2c(bus.clone());
        self.i2c = bus;
    }

    fn set_i2c_supply(&mut self, target: usize, enough: NetId, over: NetId) {
        self.inputs.extend([enough, over]);
        self.i2c.set_power(target, false);
        self.committed.set_i2c_power(target, false);
        self.supplies.push(I2cSupply::new(target, enough, over));
    }

    fn set_bootloader(&mut self) {
        self.bootloader = true;
        self.committed.set_bootloader();
    }

    fn i2c_nets(&self) -> Vec<NetId> {
        let pins = self.pins.iter().filter(|(pin, _)| Self::is_i2c(*pin));
        pins.flat_map(|(_, nets)| [nets.output, nets.input]).flatten().collect()
    }

    /// The stretches of transfers that were not drawn on SDA and SCL, up to
    /// where the committed machine is.
    fn unseen_i2c(&self) -> Vec<(f64, f64)> {
        let (ended, since) = self.committed.unseen();
        let time = |cycle| self.time_of(cycle);
        let under_way = since.map(|since| (since, self.committed.cycle));
        self.unseen
            .with(ended.iter().copied().chain(under_way).map(|(from, to)| (time(from), time(to))))
    }

    fn draw_i2c(&mut self, ctx: &mut EvalCtx, on: bool) {
        if self.draws_i2c == on {
            return;
        }
        self.draws_i2c = on;
        let now = self.cycle_at(ctx.now);
        // Held in reset, asleep for good or stopped by a debugger, there is
        // nothing run ahead to redo: only the pins to show as they are.
        if self.in_reset || self.speculation.is_none() {
            self.committed.draw_i2c(on);
            self.publish(ctx, now);
            return;
        }
        self.speculation = None;
        self.chunk = MIN_CHUNK;
        self.catch_up(ctx, now);
        self.committed.draw_i2c(on);
        self.publish(ctx, now);
        self.speculate(ctx, now);
    }

    /// Back to power-on.
    fn restart(&mut self) {
        self.committed = Machine::new(self.flash.clone(), 0, self.frequency);
        self.committed.set_i2c(self.i2c.clone());
        if self.bootloader {
            self.committed.set_bootloader();
        }
        self.committed.draw_i2c(self.draws_i2c);
        self.unseen = Unseen::default();
        self.speculation = None;
        self.pending.clear();
        self.sampled = None;
        self.in_reset = false;
        self.published.fill(Logic::Unknown);
        self.chunk = MIN_CHUNK;
        self.serial.clear();
        self.serial_dropped = 0;
        self.notices.clear();
        (self.read_loose, self.converted_loose) = Default::default();
        self.fault = None;
        self.samples.taken.clear();
        self.stopped = None;
        for supply in &mut self.supplies {
            *supply = I2cSupply::new(supply.target, supply.enough, supply.over);
        }
    }

    /// Cycles against time as far as the program has got. A run ahead that
    /// divided the clock ends there, so its clock agrees with the committed
    /// one up to that cycle and is the right one past it.
    fn clock(&self) -> Clock {
        self.speculation.as_ref().map_or(self.committed.clock, |s| s.machine.clock)
    }

    fn cycle_at(&self, t: f64) -> u64 {
        self.clock().cycle_at(t)
    }

    fn time_of(&self, cycle: u64) -> f64 {
        self.clock().time_of(cycle)
    }

    fn sample(&self, ctx: &EvalCtx) -> (PinLevels<C::Pins>, bool) {
        let mut levels = PinLevels::default();
        for &(pin, nets) in &self.pins {
            let Some(net) = nets.input else { continue };
            let bit = C::Pins::pin(pin.number());
            match ctx.read(net) {
                Logic::High => {
                    levels.high |= bit;
                    levels.floating &= !bit;
                }
                Logic::Low | Logic::Unknown => levels.floating &= !bit,
                Logic::HighZ => {}
            }
        }
        // Only a low holds the chip in reset: an Uno pulls RESET up, so an
        // undriven reset net is a running chip.
        let reset = self.reset.is_some_and(|net| ctx.read(net) == Logic::Low);
        (levels, reset)
    }

    /// Drive every output that differs from what was last driven, as of `at`.
    fn publish(&mut self, ctx: &mut EvalCtx, at: u64) {
        let out = if self.in_reset { PinOutputs::default() } else { self.committed.outputs() };
        let time = self.time_of(at);
        let Self { drives, pullups, held, published, outputs, .. } = self;
        let drive_levels = drives.iter().map(|&(slot, bit)| {
            let level = if !(out.driven & bit).any() {
                Logic::HighZ
            } else {
                Logic::from_bool((out.level & bit).any())
            };
            (slot, level)
        });
        let pullup_levels =
            pullups.iter().map(|&(slot, bit)| (slot, Logic::from_bool((out.pullup & bit).any())));
        let held_levels = held.iter().map(|&(slot, bit)| {
            (slot, if (out.held_up & bit).any() { Logic::High } else { Logic::HighZ })
        });
        for (slot, level) in drive_levels.chain(pullup_levels).chain(held_levels) {
            if published[slot] != level {
                published[slot] = level;
                ctx.drive_at(slot, outputs[slot], level, time);
            }
        }
    }

    fn wake_at(&self, ctx: &mut EvalCtx, cycle: u64) {
        let time = self.time_of(cycle).max(ctx.now);
        ctx.drive_at(self.wake_slot, self.wake, Logic::High, time);
        ctx.drive_at(self.wake_slot, self.wake, Logic::Low, time + WAKE_PULSE);
    }

    fn take_loose_pins(&mut self, model: Model) -> LoosePins {
        let loose = self.committed.loose_pins();
        let read = std::mem::take(&mut self.read_loose) | self.committed.armed_loose_pins();
        let converted = std::mem::take(&mut self.converted_loose);
        let has = |set: C::Pins, pin: Pin| (set & C::Pins::pin(pin.number())).any();
        let among = |set: C::Pins| {
            model.pins().filter(move |&pin| has(set, pin)).map(|pin| model.pin_name(pin))
        };
        let mut measured = Vec::new();
        for channel in (0..16).filter(|n| converted >> n & 1 != 0) {
            let on =
                model.pins().find(|&pin| model.adc_channel(&model.pin_name(pin)) == Some(channel));
            match on.map(|pin| (pin, model.pin_name(pin))) {
                Some((pin, name)) => {
                    if has(loose, pin) {
                        measured.push(name);
                    }
                }
                None => measured.push(format!("ADC{channel}")),
            }
        }
        LoosePins {
            loose: among(loose).collect(),
            read: among(read).collect(),
            converted: measured,
        }
    }

    /// Take over what the committed machine sent, what it used that is not
    /// simulated, and whether it faulted.
    fn absorb(&mut self) {
        let clock = self.committed.clock;
        for (from, to) in self.committed.take_unseen() {
            self.unseen.add(clock.time_of(from), clock.time_of(to));
        }
        self.serial.extend(self.committed.serial.drain(..).map(|(cycle, port, byte)| SerialByte {
            time: clock.time_of(cycle),
            port,
            byte,
        }));
        // Dropped in halves, so the copy down is paid once per SERIAL_KEPT
        // bytes rather than on every one.
        if self.serial.len() > 2 * SERIAL_KEPT {
            let excess = self.serial.len() - SERIAL_KEPT;
            self.serial.drain(..excess);
            self.serial_dropped += excess;
        }
        let (pins, converted) = self.committed.take_loose_reads();
        self.read_loose |= pins;
        self.converted_loose |= converted;
        for (cycle, peripheral) in self.committed.notices.drain(..) {
            if !self.notices.iter().any(|n| n.peripheral == peripheral) {
                self.notices.push(Notice { time: clock.time_of(cycle), peripheral });
            }
        }
        if self.fault.is_none() {
            self.fault = self.committed.fault();
        }
        let now = self.time_of(self.committed.cycle);
        self.follow_draws(now, false);
    }

    /// What the devices on the bus draw from their supplies, as the committed machine
    /// left them. Once for each picture their panel shows, which is what evens it out:
    /// the bytes of a picture come ten to a millisecond. At once when `settled`: the
    /// program is not going to change anything after this.
    fn follow_draws(&mut self, now: f64, settled: bool) {
        for supply in &mut self.supplies {
            let Some(oled) = self.committed.i2c().targets[supply.target].as_oled() else {
                continue;
            };
            if now < supply.next && !settled {
                continue;
            }
            supply.follow(oled, now);
        }
    }

    /// The same with the program asleep for good or held in reset, and a wake-up for
    /// when a display lights by itself.
    fn follow_settled(&mut self, ctx: &mut EvalCtx) {
        self.follow_draws(ctx.now, true);
        let lights = self.committed.i2c().targets.iter().filter_map(|t| t.as_oled()?.lights_at());
        let next = lights.filter(|at| *at > ctx.now).fold(f64::INFINITY, f64::min);
        if next.is_finite() {
            self.wake_at(ctx, self.cycle_at(next) + 1);
        }
    }

    /// A supply on the bus came or went. Nothing else is done to the program, which
    /// finds out when it is not answered.
    fn switch_supplies(&mut self, ctx: &mut EvalCtx, now: u64) {
        let on = |supply: &I2cSupply| {
            ctx.read(supply.enough) == Logic::High && ctx.read(supply.over) != Logic::High
        };
        let changed: Vec<(usize, bool)> = (self.supplies.iter().enumerate())
            .filter_map(|(i, supply)| (on(supply) != supply.on).then_some((i, !supply.on)))
            .collect();
        if changed.is_empty() {
            return;
        }
        if !self.in_reset {
            self.speculation = None;
            self.chunk = MIN_CHUNK;
            self.catch_up(ctx, now);
        }
        for (i, on) in changed {
            self.supplies[i].on = on;
            self.committed.set_i2c_power(self.supplies[i].target, on);
        }
        self.follow_draws(ctx.now, true);
    }

    fn adopt(&mut self, ctx: &mut EvalCtx, speculation: Speculation<C>) {
        self.committed = speculation.machine;
        self.pending.clear();
        self.samples.prune(&self.committed);
        self.absorb();
        self.publish(ctx, speculation.stop);
        if speculation.horizon {
            self.chunk = (self.chunk * 2).min(self.max_chunk);
        }
        if speculation.trapped {
            self.stopped = Some(speculation.stop);
        }
    }

    /// Run a copy ahead from the committed machine and schedule waking at
    /// where it stopped — or adopt it at once if that is already now.
    fn speculate(&mut self, ctx: &mut EvalCtx, mut now: u64) {
        loop {
            let mut machine = self.committed.clone();
            machine.begin_speculation();
            let before = machine.progress();
            let limit = machine.cycle.max(now) + self.chunk;
            let stop =
                self.samples.run(&mut machine, limit, &self.watch, now, self.traps.as_deref());
            ctx.spend(
                (machine.progress().saturating_sub(before) / INSTRUCTIONS_PER_EVENT) as usize,
            );
            // Asleep for good with nothing to wake it: only an input can change
            // that, and an input re-evaluates the device anyway.
            if stop == Stop::Idle && machine.progress() == before {
                self.speculation = None;
                self.follow_settled(ctx);
                return;
            }
            let speculation = Speculation::new(machine, stop);
            if speculation.stop <= now {
                self.adopt(ctx, speculation);
                if self.stopped.is_some() {
                    return;
                }
                // What was adopted may have divided the clock.
                now = self.cycle_at(ctx.now);
                continue;
            }
            self.wake_at(ctx, speculation.stop);
            self.speculation = Some(speculation);
            return;
        }
    }

    /// Run the committed machine on to `until`, publishing anything that
    /// changes on the way — which can only be an instruction that began
    /// before `until` and ends after it.
    fn run_committed(&mut self, ctx: &mut EvalCtx, until: u64) {
        let before = self.committed.progress();
        loop {
            // With no check for where a debugger stops: this is a stretch a
            // speculation has been through, or one from before it was asked to.
            match self.samples.run(&mut self.committed, until, &self.watch, until, None) {
                Stop::Changed(at) => self.publish(ctx, at),
                Stop::Fault(_) | Stop::Trap(_) => {}
                // Only past `until`, which the instruction under way ran over.
                Stop::Limit | Stop::Sample(_) => break,
                Stop::Idle => {
                    self.committed.idle_until(until);
                    break;
                }
            }
        }
        ctx.spend(
            (self.committed.progress().saturating_sub(before) / INSTRUCTIONS_PER_EVENT) as usize,
        );
        // Run with nowhere to stop: a watch put in since the chip was here has
        // nothing to say of it.
        if let Some(traps) = self.traps.as_deref() {
            self.committed.sync_watches(traps.watches());
        }
        self.absorb();
    }

    /// Bring the committed machine up to `now` with the inputs it had, the
    /// changes a kept speculation went through replayed where they happened.
    fn catch_up(&mut self, ctx: &mut EvalCtx, now: u64) {
        for (at, levels) in std::mem::take(&mut self.pending) {
            self.run_committed(ctx, at);
            self.committed.set_inputs(levels, at);
        }
        self.run_committed(ctx, now);
        self.samples.prune(&self.committed);
    }

    /// Stop where `traps` say from now on.
    ///
    /// Nothing the program did or will do depends on it. What was run ahead is run
    /// again from the committed machine, which stays where it was: moved up to
    /// now, it could not take back what an input change still on its way from the
    /// analog side should have come before.
    fn set_traps(&mut self, ctx: &mut EvalCtx, traps: Option<Traps>) {
        self.traps = traps.map(Box::new);
        if self.speculation.take().is_none() {
            return;
        }
        let now = self.cycle_at(ctx.now);
        let mut machine = self.committed.clone();
        machine.begin_speculation();
        // Up to now with nowhere to stop: that much has happened.
        let replay = self.pending.iter().map(|&(at, levels)| (at, Some(levels)));
        let mut ended = None;
        for (until, levels) in replay.chain([(now, None)]) {
            if ended.is_none() {
                let stop = self.samples.run(&mut machine, until, &self.watch, until, None);
                ended = Some(stop).filter(|stop| !matches!(stop, Stop::Limit | Stop::Idle));
            }
            if let Some(levels) = levels {
                machine.set_inputs(levels, until);
            }
        }
        if let Some(traps) = self.traps.as_deref() {
            machine.sync_watches(traps.watches());
        }
        let limit = machine.cycle.max(now) + self.chunk;
        let stop = ended.unwrap_or_else(|| {
            self.samples.run(&mut machine, limit, &self.watch, now, self.traps.as_deref())
        });
        let speculation = Speculation::new(machine, stop);
        self.wake_at(ctx, speculation.stop);
        self.speculation = Some(speculation);
    }

    /// What is stopped at now, to change one part of.
    fn trap_parts(&self) -> (Vec<u32>, Option<Step>, Vec<Watchpoint>, Vec<Check>) {
        self.traps.as_ref().map_or_else(Default::default, |traps| {
            let (breakpoints, step) = (traps.breakpoints().to_vec(), traps.step().cloned());
            (breakpoints, step, traps.watches().to_vec(), traps.checks().to_vec())
        })
    }

    fn set_breakpoints(&mut self, ctx: &mut EvalCtx, breakpoints: Vec<u32>) {
        let (_, step, watches, _) = self.trap_parts();
        // The checks were of the breakpoints there were.
        self.set_traps(ctx, Traps::new(C::FLASH_WORDS, breakpoints, step, watches, Vec::new()));
    }

    fn set_checks(&mut self, ctx: &mut EvalCtx, checks: Vec<Check>) {
        let (breakpoints, step, watches, _) = self.trap_parts();
        self.set_traps(ctx, Traps::new(C::FLASH_WORDS, breakpoints, step, watches, checks));
    }

    fn set_watches(&mut self, ctx: &mut EvalCtx, watches: Vec<Watchpoint>) {
        let (breakpoints, step, _, checks) = self.trap_parts();
        // From what they hold now: a watch is for what changes from here on. A
        // run ahead is run again up to now and looked at afresh there.
        self.committed.sync_watches(&watches);
        self.set_traps(ctx, Traps::new(C::FLASH_WORDS, breakpoints, step, watches, checks));
    }

    fn set_step(&mut self, ctx: &mut EvalCtx, step: Option<Step>) {
        let stepping = self.traps.as_ref().is_some_and(|traps| traps.step().is_some());
        if step.is_none() && !stepping {
            return;
        }
        self.committed.begin_step();
        let (breakpoints, _, watches, checks) = self.trap_parts();
        self.set_traps(ctx, Traps::new(C::FLASH_WORDS, breakpoints, step, watches, checks));
    }

    fn snapshot(&self, time: f64) -> Snapshot {
        let mut machine = self.committed.clone();
        if self.stopped.is_none() {
            let now = self.cycle_at(time);
            let run = |machine: &mut Machine<C>, until| {
                while matches!(
                    self.samples.run(machine, until, &self.watch, until, None),
                    Stop::Changed(_)
                ) {}
            };
            for &(at, levels) in self.pending.iter().filter(|(at, _)| *at <= now) {
                run(&mut machine, at);
                machine.set_inputs(levels, at);
            }
            run(&mut machine, now);
        }
        let (pc, sp, sreg) = machine.registers();
        let stopped = self.stopped.is_some();
        Snapshot {
            time: machine.clock.time_of(machine.cycle),
            pc,
            sp,
            sreg,
            changed_by: machine.changed_by().filter(|_| stopped),
            eeprom: machine.eeprom(),
            data: machine.into_data(),
            stopped,
        }
    }

    /// The sample-and-hold cycle the converter is owed a measurement for.
    ///
    /// The speculation is the furthest the program has got, and it only ever
    /// stops for a sample at the first conversion it lacks one for, so there
    /// is never more than one owed.
    fn owed_sample(&self) -> Option<u64> {
        if !self.samples.measured || self.in_reset {
            return None;
        }
        let machine = self.speculation.as_ref().map_or(&self.committed, |s| &s.machine);
        machine.adc_sample_needed().filter(|&cycle| self.samples.get(cycle).is_none())
    }
}

/// The digital domain's side of it: see [`DigitalDevice`].
impl<C: Chip> Device<C> {
    fn initialize(&mut self, ctx: &mut EvalCtx) {
        self.restart();
        ctx.drive(self.wake_slot, self.wake, Logic::Low, 0.0);
        self.publish(ctx, 0);
        self.evaluate(ctx);
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        let now = self.cycle_at(ctx.now);
        let (levels, reset_low) = self.sample(ctx);
        self.switch_supplies(ctx, now);

        if reset_low {
            if !self.in_reset {
                // Whatever ran up to now happened: a speculation has nothing
                // on the pins before its stop, but it can have written the
                // EEPROM, which outlives the reset. From here every pin lets
                // go.
                self.speculation = None;
                self.catch_up(ctx, now);
                self.in_reset = true;
                self.stopped = None;
                self.publish(ctx, now);
            }
            self.sampled = Some(levels);
            self.follow_settled(ctx);
            return;
        }
        if self.in_reset {
            // Out of reset the chip starts from its reset vector, with no
            // start-up delay; see BACKLOG.md.
            self.in_reset = false;
            // A reset is not a power cycle: the EEPROM keeps what it holds,
            // the devices on the bus, powered apart, what they were told, and
            // MCUSR its flags, EXTRF added.
            self.committed.reset(now, machine::EXTRF);
            self.committed.set_inputs(levels, now);
            self.sampled = Some(levels);
            self.publish(ctx, now);
            self.speculate(ctx, now);
            return;
        }

        if let Some(due) = self.speculation.take_if(|s| s.stop <= now) {
            self.adopt(ctx, due);
        }
        if self.sampled != Some(levels) {
            let changed = self.sampled.map_or(!C::Pins::default(), |old| {
                (old.high ^ levels.high) | (old.floating ^ levels.floating)
            });
            match self.speculation.as_mut() {
                Some(s) if !s.machine.depends_on_inputs_from(now, changed) => {
                    s.machine.set_inputs(levels, now);
                    self.pending.push((now, levels));
                }
                _ => {
                    self.speculation = None;
                    self.chunk = MIN_CHUNK;
                    self.catch_up(ctx, now);
                    self.committed.set_inputs(levels, now);
                }
            }
            self.sampled = Some(levels);
        }
        if self.speculation.is_none() && self.stopped.is_none() {
            self.speculate(ctx, now);
        }
    }

    fn stopped_at(&self) -> Option<f64> {
        self.stopped.map(|cycle| self.time_of(cycle))
    }

    fn resume(&mut self, ctx: &mut EvalCtx) {
        if self.stopped.take().is_some() {
            self.committed.release();
            let now = self.cycle_at(ctx.now);
            self.speculate(ctx, now);
        }
    }

    fn take_draws_of(&mut self, part: usize) -> Vec<(f64, f64)> {
        self.supplies.get_mut(part).map(|s| std::mem::take(&mut s.changes)).unwrap_or_default()
    }

    fn take_sample(&mut self, voltages: &[f64]) {
        let (Some(cycle), [channels @ .., aref, avcc, agnd]) = (self.owed_sample(), voltages)
        else {
            return;
        };
        let mut levels =
            AnalogLevels { aref: *aref, avcc: *avcc, agnd: *agnd, ..Default::default() };
        levels.channels[..channels.len()].copy_from_slice(channels);
        self.samples.taken.push((cycle, levels));
    }
}

/// Which pins of a chip only its circuit holds at a level, by name.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LoosePins {
    /// Inputs with no pull-up, now.
    pub loose: Vec<String>,
    /// Those the program has read, or armed an interrupt on, while they were
    /// such inputs.
    pub read: Vec<String>,
    /// Those it has converted so. A converter input on no port is `ADC6`.
    pub converted: Vec<String>,
}

/// A microcontroller as a digital device: an ATmega328P, an ATmega2560 or an
/// ATtiny85.
pub struct Mcu(Which);

enum Which {
    Atmega328p(Box<Device<Atmega328p>>),
    Atmega2560(Box<Device<Atmega2560>>),
    Attiny85(Box<Device<Attiny85>>),
}

/// The same expression on whichever chip it is.
macro_rules! on {
    ($mcu:expr, $device:ident => $e:expr) => {
        match $mcu {
            Which::Atmega328p($device) => $e,
            Which::Atmega2560($device) => $e,
            Which::Attiny85($device) => $e,
        }
    };
}

impl std::fmt::Debug for Mcu {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        on!(&self.0, d => d.fmt(f))
    }
}

impl Mcu {
    /// A chip with `firmware` in its flash — a byte image from address zero, at
    /// most [`Model::flash_bytes`]; anything past that is dropped — clocked at
    /// `frequency`. `pins` are `model`'s own, from its [`Model::pin`]: a number is
    /// another pin on another chip. `wake` is a net nobody else drives.
    pub fn new(
        model: Model,
        name: impl Into<String>,
        firmware: &[u8],
        frequency: f64,
        pins: &[(Pin, PinNets)],
        reset: Option<NetId>,
        wake: NetId,
    ) -> Self {
        let name = name.into();
        Self(match model {
            Model::Atmega328p => Which::Atmega328p(Box::new(Device::new(
                name, firmware, frequency, pins, reset, wake,
            ))),
            Model::Atmega2560 => Which::Atmega2560(Box::new(Device::new(
                name, firmware, frequency, pins, reset, wake,
            ))),
            Model::Attiny85 => {
                Which::Attiny85(Box::new(Device::new(name, firmware, frequency, pins, reset, wake)))
            }
        })
    }

    /// The nodes its converter measures.
    pub fn with_analog(mut self, pins: AnalogPins) -> Self {
        on!(&mut self.0, d => d.set_analog(pins));
        self
    }

    /// The chip with `bus` on its SDA and SCL.
    pub fn with_i2c(mut self, bus: Bus) -> Self {
        on!(&mut self.0, d => d.set_i2c(bus));
        self
    }

    /// The nets that say whether the supply of the device at `target` on its bus is
    /// high enough, and whether it is too high.
    pub fn with_i2c_supply(mut self, target: usize, enough: NetId, over: NetId) -> Self {
        on!(&mut self.0, d => d.set_i2c_supply(target, enough, over));
        self
    }

    /// The chip on its board, with the bootloader ahead of its program after every
    /// reset: see `Machine::run_bootloader`.
    pub fn with_bootloader(mut self) -> Self {
        on!(&mut self.0, d => d.set_bootloader());
        self
    }

    pub fn model(&self) -> Model {
        match &self.0 {
            Which::Atmega328p(_) => Model::Atmega328p,
            Which::Atmega2560(_) => Model::Atmega2560,
            Which::Attiny85(_) => Model::Attiny85,
        }
    }

    pub fn frequency(&self) -> f64 {
        on!(&self.0, d => d.frequency)
    }

    /// The nets on SDA and SCL: driven and read.
    pub fn i2c_nets(&self) -> Vec<NetId> {
        on!(&self.0, d => d.i2c_nets())
    }

    /// Draw the TWI's transfers on SDA and SCL from now on, or stop. The
    /// program, its timing and what the devices are sent are the same either way.
    pub fn draw_i2c(&mut self, ctx: &mut EvalCtx, on: bool) {
        on!(&mut self.0, d => d.draw_i2c(ctx, on));
    }

    /// The stretches, in seconds, of transfers not drawn on those nets.
    pub fn unseen_i2c(&self) -> Vec<(f64, f64)> {
        on!(&self.0, d => d.unseen_i2c())
    }

    /// The devices on its I2C bus, as of [`Self::committed_time`]: what the
    /// chip has done up to there, which is never more than a speculation's
    /// horizon (a millisecond) behind the domain's clock. A device's state is
    /// nothing the domain sees, so it is not worth stopping a run for.
    pub fn i2c(&self) -> &Bus {
        on!(&self.0, d => d.committed.i2c())
    }

    /// Whether it is held in reset, or asleep with nothing of its own to wake it: it is
    /// the same at every instant until an input changes.
    pub fn is_idle(&self) -> bool {
        on!(&self.0, d => d.speculation.is_none() && d.stopped.is_none())
    }

    /// When the CPU faulted.
    pub fn fault_time(&self) -> Option<f64> {
        on!(&self.0, d => d.fault.map(|fault| d.committed.clock.time_of(fault.cycle)))
    }

    /// The instant everything this chip reports is up to.
    pub fn committed_time(&self) -> f64 {
        on!(&self.0, d => d.time_of(d.committed.cycle))
    }

    /// The bytes sent that are still held, oldest first, from every USART: every
    /// one of them unless more than `SERIAL_KEPT` have gone out. A finished byte
    /// is one of the things a speculation stops at, so it is here as soon as the
    /// domain's clock reaches the end of its stop bit.
    pub fn serial(&self) -> &[SerialByte] {
        on!(&self.0, d => &d.serial)
    }

    /// The bytes sent from the `from`-th on, counting from the first byte of
    /// the run; those no longer held are skipped.
    pub fn serial_from(&self, from: usize) -> &[SerialByte] {
        let held = self.serial();
        &held[from.saturating_sub(self.serial_sent() - held.len()).min(held.len())..]
    }

    /// How many bytes have been sent since the run began, held or not.
    pub fn serial_sent(&self) -> usize {
        on!(&self.0, d => d.serial_dropped + d.serial.len())
    }

    /// Each peripheral the program has used that is not simulated, once, in
    /// the order they were first used. Once means once a run: a program
    /// restarted by RESET does the same again, and is not told twice.
    pub fn notices(&self) -> &[Notice] {
        on!(&self.0, d => &d.notices)
    }

    /// The pins nothing in the chip holds, and those the program has read so
    /// since this was last asked.
    pub fn take_loose_pins(&mut self) -> LoosePins {
        let model = self.model();
        on!(&mut self.0, d => d.take_loose_pins(model))
    }

    /// The instruction that stopped the CPU, if one has.
    pub fn fault(&self) -> Option<Fault> {
        on!(&self.0, d => d.fault)
    }

    /// How many USARTs the chip has.
    pub fn usarts(&self) -> usize {
        fn count<C: Chip>(_: &Device<C>) -> usize {
            C::USARTS.len()
        }
        on!(&self.0, d => count(d))
    }

    /// The baud rate the receiver of USART `port` is set to, as of the last
    /// instant the device was brought up to, or `None` while it is off.
    pub fn listening(&self, port: usize) -> Option<f64> {
        on!(&self.0, d => {
            let cycles = d.committed.receive_bit_cycles(port)?;
            Some(d.committed.clock.hz() / cycles as f64)
        })
    }

    /// Stop before each of these instructions, given by word address.
    pub fn set_breakpoints(&mut self, ctx: &mut EvalCtx, breakpoints: Vec<u32>) {
        on!(&mut self.0, d => d.set_breakpoints(ctx, breakpoints));
    }

    /// Stop at a breakpoint with a check only where it holds.
    pub fn set_checks(&mut self, ctx: &mut EvalCtx, checks: Vec<Check>) {
        on!(&mut self.0, d => d.set_checks(ctx, checks));
    }

    /// Stop after an instruction changes one of these.
    pub fn set_watches(&mut self, ctx: &mut EvalCtx, watches: Vec<Watchpoint>) {
        on!(&mut self.0, d => d.set_watches(ctx, watches));
    }

    /// Stop at the end of `step`, or give up the step under way.
    pub fn set_step(&mut self, ctx: &mut EvalCtx, step: Option<Step>) {
        on!(&mut self.0, d => d.set_step(ctx, step));
    }

    /// Whether a debugger has anything to stop this chip at, or has stopped it.
    pub fn is_debugged(&self) -> bool {
        on!(&self.0, d => d.traps.is_some() || d.stopped.is_some())
    }

    /// The chip as it is at `time`: where a debugger has it stopped, or, when it
    /// is another chip that was stopped, wherever this one is by then.
    pub fn snapshot(&self, time: f64) -> Snapshot {
        on!(&self.0, d => d.snapshot(time))
    }
}

impl DigitalDevice for Mcu {
    fn name(&self) -> &str {
        on!(&self.0, d => &d.name)
    }
    fn kind(&self) -> &'static str {
        "mcu"
    }
    fn input_nets(&self) -> &[NetId] {
        on!(&self.0, d => &d.inputs)
    }
    fn output_nets(&self) -> &[NetId] {
        on!(&self.0, d => &d.outputs)
    }
    fn weak_outputs(&self) -> &[usize] {
        on!(&self.0, d => &d.weak)
    }
    fn initialize(&mut self, ctx: &mut EvalCtx) {
        on!(&mut self.0, d => d.initialize(ctx));
    }
    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        on!(&mut self.0, d => d.evaluate(ctx));
    }
    fn reset(&mut self) {
        on!(&mut self.0, d => d.restart());
    }
    fn stopped_at(&self) -> Option<f64> {
        on!(&self.0, d => d.stopped_at())
    }
    fn resume(&mut self, ctx: &mut EvalCtx) {
        on!(&mut self.0, d => d.resume(ctx));
    }
    fn draw_of(&self, part: usize) -> Option<f64> {
        on!(&self.0, d => d.supplies.get(part).map(|supply| supply.amps))
    }
    fn take_draws_of(&mut self, part: usize) -> Vec<(f64, f64)> {
        on!(&mut self.0, d => d.take_draws_of(part))
    }
    fn analog_nodes(&self) -> &[usize] {
        on!(&self.0, d => &d.analog)
    }
    fn sample_due(&self) -> Option<f64> {
        on!(&self.0, d => d.owed_sample().map(|cycle| d.time_of(cycle)))
    }
    fn take_sample(&mut self, voltages: &[f64]) {
        on!(&mut self.0, d => d.take_sample(voltages));
    }
}

#[cfg(test)]
mod tests {
    use super::asm::*;
    use super::*;
    use crate::digital::{DigitalDomain, Halt, LogicSource, Transition};

    const F: f64 = 16e6;

    fn image(words: &[u16]) -> Vec<u8> {
        words.iter().flat_map(|w| w.to_le_bytes()).collect()
    }

    fn pin(name: &str) -> Pin {
        Model::Atmega328p.pin(name).unwrap()
    }

    /// The changes on `net`, each as the cycle it happened on. Every one has
    /// to be on a cycle boundary to within rounding: that is what being
    /// cycle-exact means.
    fn edges(log: &[Transition], net: NetId) -> Vec<(u64, Logic)> {
        log.iter()
            .filter(|t| t.net == net)
            .map(|t| {
                let cycles = t.time * F;
                assert!((cycles - cycles.round()).abs() < 1e-6, "{} is between cycles", t.time);
                (cycles.round() as u64, t.state)
            })
            .collect()
    }

    struct Bench {
        domain: DigitalDomain,
    }

    impl Bench {
        fn new() -> Self {
            Self { domain: DigitalDomain::new() }
        }

        fn net(&mut self, name: &str) -> NetId {
            self.domain.add_net(name)
        }

        fn mcu(&mut self, words: &[u16], pins: &[(&str, PinNets)], reset: Option<NetId>) {
            self.mcu_as("U1", words, pins, reset);
        }

        fn mcu_as(
            &mut self,
            name: &str,
            words: &[u16],
            pins: &[(&str, PinNets)],
            reset: Option<NetId>,
        ) {
            let wake = self.net("wake");
            let pins: Vec<_> = pins.iter().map(|(n, nets)| (pin(n), *nets)).collect();
            let mcu = Mcu::new(Model::Atmega328p, name, &image(words), F, &pins, reset, wake);
            self.domain.add_device(Box::new(mcu));
        }

        fn run(&mut self, cycles: u64) -> Vec<Transition> {
            self.domain.initialize();
            self.domain.settle(cycles as f64 / F);
            self.domain.take_log()
        }

        fn mcu_state(&self) -> &Mcu {
            let device = self.domain.device("U1").unwrap();
            device.as_any().downcast_ref::<Mcu>().unwrap()
        }
    }

    fn output(net: NetId) -> PinNets {
        PinNets { output: Some(net), ..Default::default() }
    }

    #[test]
    fn pin_names_cover_the_ports_and_nothing_else() {
        let named = |model: Model, name| model.pin(name).map(|pin| model.pin_name(pin));
        for (given, name) in [("PB5", "PB5"), (" pd7 ", "PD7"), ("PC5", "PC5")] {
            assert_eq!(named(Model::Atmega328p, given), Some(name.into()));
        }
        for bad in ["PC6", "PB8", "PA0", "P", "B5", "PB", "PB-1", "PB05"] {
            assert_eq!(Model::Atmega328p.pin(bad), None, "{bad}");
        }
        for name in ["PA0", "PC6", "PG5", "PH0", "PJ7", "PL7"] {
            assert_eq!(named(Model::Atmega2560, name), Some(name.into()));
        }
        for bad in ["PG6", "PI0", "PM0", "PL8"] {
            assert_eq!(Model::Atmega2560.pin(bad), None, "{bad}");
        }
        // 54 digital pins, 16 analog ones, and the 16 a Mega leaves unconnected.
        let all = (b'A'..=b'L').flat_map(|p| (0..8).map(move |b| format!("P{}{b}", p as char)));
        assert_eq!(all.filter(|name| Model::Atmega2560.pin(name).is_some()).count(), 86);
    }

    #[test]
    fn the_converter_has_eight_inputs_on_one_chip_and_sixteen_on_the_other() {
        let on = |model: Model, names: [&str; 5]| names.map(|name| model.adc_channel(name));
        assert_eq!(
            on(Model::Atmega328p, ["PC0", "PC5", "ADC6", "ADC7", "PB0"]),
            [Some(0), Some(5), Some(6), Some(7), None]
        );
        assert_eq!(
            on(Model::Atmega2560, ["PF0", "PF7", "PK0", "PK7", "ADC6"]),
            [Some(0), Some(7), Some(8), Some(15), None]
        );
    }

    /// Blink: toggle PB5 around a busy-wait whose length the instruction set
    /// manual fixes, and every edge must land on the cycle it adds up to.
    #[test]
    fn a_blink_loop_toggles_on_the_cycle_its_instructions_add_up_to() {
        //        sbi  DDRB, 5        ; 2  PB5 an output, low
        // loop:  sbi  PINB, 5        ; 2  toggle it
        //        ldi  r24, lo(4000)  ; 1
        //        ldi  r25, hi(4000)  ; 1
        // wait:  sbiw r24, 1         ; 2
        //        brne wait           ; 2 taken, 1 not
        //        rjmp loop           ; 2
        let program = [
            sbi(0x04, 5),
            sbi(0x03, 5),
            ldi(24, 0xA0),
            ldi(25, 0x0F),
            sbiw(24, 1),
            brne(-2),
            rjmp(-6),
        ];
        let mut bench = Bench::new();
        let pb5 = bench.net("pb5");
        bench.mcu(&program, &[("PB5", output(pb5))], None);
        let log = bench.run(80_000);

        // PB5 drives low as `sbi DDRB` ends at 2, and toggles as each `sbi
        // PINB` ends: the first at 4, then every 2 + 1 + 1 + (4 * 4000 - 1)
        // + 2 = 16 005 cycles.
        let period = 2 + 1 + 1 + (4 * 4000 - 1) + 2;
        let mut expected = vec![(2, Logic::Low)];
        let mut level = Logic::High;
        let mut at = 4;
        while at <= 80_000 {
            expected.push((at, level));
            level = level.invert();
            at += period;
        }
        assert_eq!(edges(&log, pb5), expected);
    }

    /// Copy PD2 to PB5 in a polling loop, with PD2 operated from outside at
    /// instants the program cannot know about: every change cuts a
    /// speculation short, and the copy must follow with exactly the latency
    /// of the loop.
    #[test]
    fn an_input_is_followed_with_the_latency_of_the_loop_that_polls_it() {
        //        sbi  DDRB, 5     ; 2
        // loop:  sbis PIND, 2     ; 1, or 2 skipping
        //        rjmp clear       ; 2
        //        sbi  PORTB, 5    ; 2
        //        rjmp loop        ; 2
        // clear: cbi  PORTB, 5    ; 2
        //        rjmp loop        ; 2
        let program =
            [sbi(0x04, 5), sbis(0x09, 2), rjmp(2), sbi(0x05, 5), rjmp(-4), cbi(0x05, 5), rjmp(-6)];
        let mut bench = Bench::new();
        let pd2 = bench.net("pd2");
        let pb5 = bench.net("pb5");
        bench.domain.add_device(Box::new(
            LogicSource::new("SW", pd2, Logic::Low).operated_at([10e-6, 20e-6, 30.5e-6]),
        ));
        // PB5 reads itself back too, so its own edges come round as inputs.
        let pb5_nets = PinNets { input: Some(pb5), output: Some(pb5), pullup: None };
        let pd2_nets = PinNets { input: Some(pd2), ..Default::default() };
        bench.mcu(&program, &[("PB5", pb5_nets), ("PD2", pd2_nets)], None);
        let log = bench.run(800);

        // With PD2 low the loop is sbis 1 + rjmp 2 + cbi 2 + rjmp 2 = 7
        // cycles, `sbis` starting at 2 + 7k; high, it is sbis 2 + sbi 2 +
        // rjmp 2 = 6. An instruction sees an input that changed at or before
        // the cycle it starts on.
        //
        // Rise at 10 us = cycle 160: the first sbis from 160 is at 163; it
        // skips, and sbi ends at 163 + 2 + 2 = 167.
        // Fall at 20 us = 320: sbis runs at 163 + 6j, first from 320 at 325;
        // it does not skip, and cbi ends at 325 + 1 + 2 + 2 = 330.
        // Rise at 30.5 us = 488: sbis at 325 + 7j, first from 488 at 493;
        // sbi ends at 497.
        assert_eq!(
            edges(&log, pb5),
            vec![(2, Logic::Low), (167, Logic::High), (330, Logic::Low), (497, Logic::High)]
        );
    }

    /// The Arduino core's millis() hangs off exactly this: Timer0 overflowing
    /// at prescaler 64 into an interrupt.
    #[test]
    fn a_timer_interrupt_toggles_a_pin_every_overflow() {
        let mut program = vec![nop(); 44];
        program[0] = rjmp(33); // reset vector -> main, word 34
        program[32] = rjmp(9); // TIMER0_OVF, vector 16 -> isr, word 42
        let main = [
            sbi(0x04, 5),  // sbi DDRB, 5           ; 2
            ldi(16, 3),    // ldi r16, 3            ; 1
            out(0x25, 16), // out TCCR0B, r16      ; 1  clk/64
            ldi(16, 1),    // ldi r16, 1            ; 1
            sts(0x6E, 16)[0],
            0x006E,       //       sts TIMSK0, r16       ; 2  TOIE0
            sei(),        //       sei                   ; 1
            idle(),       //       rjmp .                ; 2
            sbi(0x03, 5), // isr: sbi PINB, 5      ; 2
            reti(),       //       reti                  ; 4
        ];
        program[34..44].copy_from_slice(&main);
        let mut bench = Bench::new();
        let pb5 = bench.net("pb5");
        bench.mcu(&program, &[("PB5", output(pb5))], None);
        let log = bench.run(50_000);

        // The prescaler runs from power-on, so the timer counts at every
        // multiple of 64 and overflows 256 counts in: TOV0 at 16 384, and
        // every 16 384 after. The idle loop's boundaries fall on even cycles,
        // so the flag is served at once: 4 cycles of response, `rjmp isr` 2,
        // and `sbi PINB` ends 2 later — 8 after the overflow. PB5 went low as
        // `sbi DDRB` ended at 4.
        assert_eq!(
            edges(&log, pb5),
            vec![
                (4, Logic::Low),
                (16_384 + 8, Logic::High),
                (2 * 16_384 + 8, Logic::Low),
                (3 * 16_384 + 8, Logic::High),
            ]
        );
    }

    #[test]
    fn int0_on_a_falling_edge_interrupts_at_the_next_instruction() {
        let mut program = vec![nop(); 13];
        program[0] = rjmp(3); // reset -> main, word 4
        program[2] = rjmp(8); // INT0, vector 1 -> isr, word 11
        let main = [
            sbi(0x04, 5), // sbi DDRB, 5           ; 2..4
            ldi(16, 2),   // ldi r16, ISC01         ; falling edge
            sts(0x69, 16)[0],
            0x0069,       // sts EICRA, r16
            sbi(0x1D, 0), // sbi EIMSK, INT0
            sei(),        // sei                    ; 9..10
            idle(),       // rjmp .                 ; from 10, every 2
            sbi(0x03, 5), // isr: sbi PINB, 5
            reti(),       // reti
        ];
        program[4..13].copy_from_slice(&main);
        let mut bench = Bench::new();
        let pd2 = bench.net("pd2");
        let pb5 = bench.net("pb5");
        bench.domain.add_device(Box::new(
            LogicSource::new("SW", pd2, Logic::High).operated_at([10e-6, 20e-6, 30e-6]),
        ));
        let pd2_nets = PinNets { input: Some(pd2), ..Default::default() };
        bench.mcu(&program, &[("PB5", output(pb5)), ("PD2", pd2_nets)], None);
        let log = bench.run(1_000);
        // Falls at 160 and 480, both instruction boundaries of the idle loop:
        // 4 cycles of response, `rjmp isr` 2, `sbi PINB` 2. The rise at 320
        // is not an edge it was asked for.
        assert_eq!(
            edges(&log, pb5),
            vec![(4, Logic::Low), (160 + 8, Logic::High), (480 + 8, Logic::Low)]
        );
    }

    #[test]
    fn an_interrupt_that_ends_a_sleep_takes_four_cycles_longer() {
        let mut program = vec![nop(); 47];
        program[0] = rjmp(33); // reset -> main, word 34
        program[32] = rjmp(12); // TIMER0_OVF -> isr, word 45
        let main = [
            ldi(16, 1),    // ldi r16, SE          ; idle mode
            out(0x33, 16), // out SMCR, r16
            ldi(16, 3),    // ldi r16, 3
            out(0x25, 16), // out TCCR0B, r16      ; clk/64
            ldi(16, 1),    // ldi r16, TOIE0
            sts(0x6E, 16)[0],
            0x006E,       // sts TIMSK0, r16
            sbi(0x04, 5), // sbi DDRB, 5          ; ends at 11
            sei(),        // sei
            sleep(),      // loop: sleep          ; asleep from 13
            rjmp(-2),     // rjmp loop
            sbi(0x03, 5), // isr: sbi PINB, 5
            reti(),       // reti
        ];
        program[34..47].copy_from_slice(&main);
        let mut bench = Bench::new();
        let pb5 = bench.net("pb5");
        bench.mcu(&program, &[("PB5", output(pb5))], None);
        let log = bench.run(40_000);
        // Overflows at 16 384 and 32 768 as before, but each now wakes the
        // CPU: 4 + 4 cycles of response, `rjmp isr` 2, `sbi PINB` 2.
        assert_eq!(
            edges(&log, pb5),
            vec![(11, Logic::Low), (16_384 + 12, Logic::High), (32_768 + 12, Logic::Low)]
        );
    }

    #[test]
    fn fast_pwm_on_oc0a_has_the_datasheet_duty_cycle() {
        // Non-inverting fast PWM at clk/1 with OCR0A = 63: high for
        // OCR0A + 1 = 64 of every 256 cycles.
        let program = [
            sbi(0x0A, 6),  // sbi DDRD, 6
            ldi(16, 63),   // ldi r16, 63
            out(0x27, 16), // out OCR0A, r16
            ldi(16, 0x83), // ldi r16, COM0A1 | WGM01 | WGM00
            out(0x24, 16), // out TCCR0A, r16
            ldi(16, 1),    // ldi r16, CS00
            out(0x25, 16), // out TCCR0B, r16
            idle(),
        ];
        let mut bench = Bench::new();
        let pd6 = bench.net("pd6");
        bench.mcu(&program, &[("PD6", output(pd6))], None);
        let log = bench.run(3_000);
        let edges = edges(&log, pd6);
        let rises: Vec<u64> = edges.iter().filter(|e| e.1 == Logic::High).map(|e| e.0).collect();
        let falls: Vec<u64> =
            edges.iter().filter(|e| e.1 == Logic::Low).map(|e| e.0).skip(1).collect();
        assert!(rises.len() >= 10, "{edges:?}");
        assert!(rises.windows(2).all(|w| w[1] - w[0] == 256), "{edges:?}");
        assert!(rises.iter().zip(&falls).all(|(r, f)| f - r == 64), "{edges:?}");
    }

    #[test]
    fn reset_holds_the_pins_released_and_starts_the_program_again() {
        // The blink program, with RESET low until 50 us, low again from 100
        // us to 150 us.
        let program = [
            sbi(0x04, 5),
            sbi(0x03, 5),
            ldi(24, 0xA0),
            ldi(25, 0x0F),
            sbiw(24, 1),
            brne(-2),
            rjmp(-6),
        ];
        let mut bench = Bench::new();
        let rst = bench.net("rst");
        let pb5 = bench.net("pb5");
        bench.domain.add_device(Box::new(
            LogicSource::new("RST", rst, Logic::Low).operated_at([50e-6, 100e-6, 150e-6]),
        ));
        bench.mcu(&program, &[("PB5", output(pb5))], Some(rst));
        let log = bench.run(4_000);
        // 50 us is cycle 800: the program starts there, 2 and 4 cycles to its
        // first two edges. At 1600 the pin lets go; at 2400 it all starts over.
        assert_eq!(
            edges(&log, pb5),
            vec![
                (802, Logic::Low),
                (804, Logic::High),
                (1_600, Logic::HighZ),
                (2_402, Logic::Low),
                (2_404, Logic::High),
            ]
        );
    }

    #[test]
    fn the_serial_log_keeps_the_newest_bytes_and_counts_them_all() {
        // A loop sending 0, 1, 2, ... back to back at UBRR0 = 0, 160 cycles
        // a frame. Far more go out than the log holds; what it still holds
        // must be the newest, each at its place in the count of all sent,
        // which is what a reader polling with `serial_from` relies on.
        let program = [
            ldi(16, 0x08),
            sts(0xC1, 16)[0],
            0x00C1,     //       sts UCSR0B, r16      ; TXEN0
            ldi(16, 0), //   ldi r16, 0
            lds(17, 0xC0)[0],
            0x00C0,      // wait: lds r17, UCSR0A
            sbrs(17, 5), //  sbrs r17, UDRE0
            rjmp(-4),    //     rjmp wait
            sts(0xC6, 16)[0],
            0x00C6,   //       sts UDR0, r16
            inc(16),  //      inc r16
            rjmp(-8), //     rjmp wait
        ];
        let mut bench = Bench::new();
        let txd = bench.net("txd");
        bench.mcu(&program, &[("PD1", output(txd))], None);
        bench.run(40 * 160 + 400);
        let mcu = bench.mcu_state();
        let sent = mcu.serial_sent();
        assert!(sent >= 40, "{sent}");
        assert!(mcu.serial().len() <= 2 * SERIAL_KEPT, "{}", mcu.serial().len());
        // Byte n of the run is n: the held ones are the last few sent.
        let held = mcu.serial_from(0);
        assert!(held.len() < sent, "some were dropped");
        let first = sent - held.len();
        for (i, b) in held.iter().enumerate() {
            assert_eq!(usize::from(b.byte), first + i);
        }
        // A reader up to date is handed nothing; one a byte behind, that byte.
        assert!(mcu.serial_from(sent).is_empty());
        assert_eq!(mcu.serial_from(sent - 1).len(), 1);
        assert_eq!(usize::from(mcu.serial_from(sent - 1)[0].byte), sent - 1);
        // And the held frames keep their timing: back to back, 160 cycles.
        let gaps = held.windows(2).map(|w| ((w[1].time - w[0].time) * 16e6).round() as u64);
        assert!(gaps.clone().all(|g| g == 160), "{:?}", gaps.collect::<Vec<_>>());
    }

    #[test]
    fn a_byte_written_to_udr0_goes_out_on_txd_and_into_the_log() {
        // 8N1 with UBRR0 = 0: sixteen cycles a bit.
        let program = [
            ldi(16, 0x08), // ldi r16, TXEN0
            sts(0xC1, 16)[0],
            0x00C1,        // sts UCSR0B, r16     ; 1..3
            ldi(16, b'H'), // ldi r16, 'H'        ; 3..4
            sts(0xC6, 16)[0],
            0x00C6, //      sts UDR0, r16        ; 4..6
            idle(),
        ];
        let mut bench = Bench::new();
        let txd = bench.net("txd");
        bench.mcu(&program, &[("PD1", output(txd))], None);
        let log = bench.run(400);
        // TXD idles high from TXEN0 on. The store lands at 6, but the start
        // bit waits for the transmitter's bit clock: every sixteenth tick of
        // a baud generator ticking every cycle since reset (UBRR0 = 0), so
        // the edges at 0, 16, 32… — it goes low at 16. Then 'H' = 0x48 least
        // significant bit first — 0 0 0 1 0 0 1 0 — and the stop bit, sixteen
        // cycles each.
        assert_eq!(
            edges(&log, txd),
            vec![
                (3, Logic::High),
                (16, Logic::Low),
                (16 + 4 * 16, Logic::High),
                (16 + 5 * 16, Logic::Low),
                (16 + 7 * 16, Logic::High),
                (16 + 8 * 16, Logic::Low),
                (16 + 9 * 16, Logic::High),
            ]
        );
        let mcu = bench.mcu_state();
        assert_eq!(mcu.serial().len(), 1);
        assert_eq!(mcu.serial()[0].byte, b'H');
        assert!((mcu.serial()[0].time * F - 176.0).abs() < 1e-6);
    }

    #[test]
    fn a_fault_is_reported_and_the_pins_stay_as_they_were() {
        // sbi DDRB, 5 / sbi PORTB, 5 / then an opcode this part lacks.
        let program = [sbi(0x04, 5), sbi(0x05, 5), 0x95D8];
        let mut bench = Bench::new();
        let pb5 = bench.net("pb5");
        bench.mcu(&program, &[("PB5", output(pb5))], None);
        let log = bench.run(10_000);
        assert_eq!(edges(&log, pb5), vec![(2, Logic::Low), (4, Logic::High)]);
        let fault = bench.mcu_state().fault().expect("the CPU should have stopped");
        assert_eq!((fault.pc, fault.cycle), (2, 4));
    }

    /// The edge comes while the program is busy with the counter, long before it
    /// first looks at what was captured: the count is the edge's all the same.
    #[test]
    fn a_capture_is_of_the_edge_s_cycle_however_late_it_is_read() {
        // The falling edge, which nothing has to ask for.
        let mut program = vec![ldi(16, 0x01)]; // clk/1
        program.extend(sts(0x81, 16)); // TCCR1B
        // The loop reads TCNT1L, which counts the timer up to where the run is.
        program.extend([ldi(24, 0x00), ldi(25, 0x20)]);
        program.extend(lds(18, 0x84));
        program.extend([sbiw(24, 1), brne(-4)]);
        for (register, to) in [(0x86, 0x0100), (0x87, 0x0101)] {
            program.extend(lds(17, register)); // ICR1L, then ICR1H
            program.extend(sts(to, 17));
        }
        program.push(idle());
        let captured = |edge: u64| {
            let mut bench = Bench::new();
            let pb0 = bench.net("pb0");
            let source = LogicSource::new("SW", pb0, Logic::High).operated_at([edge as f64 / F]);
            bench.domain.add_device(Box::new(source));
            let pb0_nets = PinNets { input: Some(pb0), ..Default::default() };
            bench.mcu(&program, &[("PB0", pb0_nets)], None);
            bench.run(200_000);
            let Which::Atmega328p(device) = &bench.mcu_state().0 else { unreachable!() };
            let data = &device.committed.data;
            u64::from(data[0x100]) | u64::from(data[0x101]) << 8
        };
        let first = captured(1_600);
        assert!((1_600..=1_603).contains(&first), "{first}");
        assert_eq!(captured(21_600) - first, 20_000);
    }

    /// CLKPR dividing by eight: the pin, the byte sent and the rate listened at
    /// all slow down, with inputs changing under the run all along.
    #[test]
    fn a_divided_clock_slows_everything_that_counts_cycles() {
        let mut program = vec![sbi(0x04, 5), ldi(16, 0x80), ldi(17, 3)];
        program.extend(sts(0x61, 16)); // CLKPR
        program.extend(sts(0x61, 17));
        program.push(ldi(18, 0x18)); // RXEN0 | TXEN0
        program.extend(sts(0xC1, 18));
        program.push(ldi(19, 0x41));
        program.extend(sts(0xC6, 19)); // UDR0, at UBRR0 = 0: 16 cycles a bit
        program.extend([sbi(0x03, 5), rjmp(-2)]);
        let mut bench = Bench::new();
        let pd2 = bench.net("pd2");
        let pb5 = bench.net("pb5");
        let flips: Vec<f64> = (1..40).map(|i| f64::from(i) * 2.37e-6).collect();
        bench
            .domain
            .add_device(Box::new(LogicSource::new("SW", pd2, Logic::Low).operated_at(flips)));
        let pd2_nets = PinNets { input: Some(pd2), ..Default::default() };
        bench.mcu(&program, &[("PB5", output(pb5)), ("PD2", pd2_nets)], None);
        let log = bench.run(4_000);
        let toggles: Vec<u64> = edges(&log, pb5).iter().skip(1).map(|e| e.0).collect();
        assert!(toggles.len() > 100, "{toggles:?}");
        // `sbi` and `rjmp`, four cycles of 2 MHz.
        assert!(toggles.windows(2).all(|w| w[1] - w[0] == 32), "{toggles:?}");
        let mcu = bench.mcu_state();
        // Ten bits of 16 cycles, each cycle eight of the source's.
        let sent = mcu.serial()[0].time * F;
        assert!((1_280.0..1_500.0).contains(&sent), "{sent}");
        assert_eq!(mcu.listening(0), Some(125_000.0));
    }

    #[test]
    fn a_program_that_ignores_its_pins_keeps_its_speculation_through_input_changes() {
        // The blink loop never reads a pin, so a PD2 changing under it must
        // leave the edges exactly where they were.
        let program = [
            sbi(0x04, 5),
            sbi(0x03, 5),
            ldi(24, 0xA0),
            ldi(25, 0x0F),
            sbiw(24, 1),
            brne(-2),
            rjmp(-6),
        ];
        let mut bench = Bench::new();
        let pd2 = bench.net("pd2");
        let pb5 = bench.net("pb5");
        let flips: Vec<f64> = (1..40).map(|i| f64::from(i) * 23.7e-6).collect();
        bench
            .domain
            .add_device(Box::new(LogicSource::new("SW", pd2, Logic::Low).operated_at(flips)));
        let pd2_nets = PinNets { input: Some(pd2), ..Default::default() };
        bench.mcu(&program, &[("PB5", output(pb5)), ("PD2", pd2_nets)], None);
        let log = bench.run(40_000);
        assert_eq!(
            edges(&log, pb5),
            vec![(2, Logic::Low), (4, Logic::High), (16_009, Logic::Low), (32_014, Logic::High)]
        );
    }

    /// A program that starts a conversion of the temperature sensor on every
    /// pass of a loop that reads a pin, then enables SPI once the loop is
    /// done, with that pin flipping under it — every flip throws a speculation
    /// away — and a reset that starts it all again. Each peripheral comes out
    /// once, at the instruction that first used it.
    #[test]
    fn notices_come_out_once_through_rollbacks_and_resets() {
        let program = [
            ldi(16, 0xC8), // ldi r16, REFS 11 | MUX 1000 ; 0..1
            sts(0x7C, 16)[0],
            0x007C,        // sts ADMUX, r16       ; 1..3
            ldi(16, 0xC0), // ldi r16, ADEN | ADSC  ; 3..4
            sts(0x7A, 16)[0],
            0x007A,        // sts ADCSRA, r16       ; 4..6   noticed at 4
            ldi(24, 0xE8), // ldi r24, lo(1000)     ; 6..7
            ldi(25, 0x03), // ldi r25, hi(1000)     ; 7..8
            in_(17, 0x09), // loop: in r17, PIND    ; 1
            sts(0x7A, 16)[0],
            0x007A,        // sts ADCSRA, r16       ; 2
            sbiw(24, 1),   // sbiw r24, 1           ; 2
            brne(-5),      // brne loop             ; 2 taken, 1 not
            ldi(16, 0x40), // ldi r16, SPE
            out(0x2C, 16), // out SPCR, r16
            idle(),
        ];
        let mut bench = Bench::new();
        let pd2 = bench.net("pd2");
        let rst = bench.net("rst");
        let flips: Vec<f64> = (1..30).map(|i| f64::from(i) * 23.7e-6).collect();
        bench
            .domain
            .add_device(Box::new(LogicSource::new("SW", pd2, Logic::Low).operated_at(flips)));
        bench.domain.add_device(Box::new(
            LogicSource::new("RST", rst, Logic::High).operated_at([50e-6, 60e-6]),
        ));
        let pd2_nets = PinNets { input: Some(pd2), ..Default::default() };
        bench.mcu(&program, &[("PD2", pd2_nets)], Some(rst));
        bench.run(12_000);
        // The loop starts at 8 and takes 7 cycles a pass but the last, which
        // takes 6: `out SPCR` starts 8 + 7 · 1000 = 7008 cycles in. The reset
        // runs from 50 µs to 60 µs, so the program starts again at cycle 960,
        // and the first run never got that far. The conversion it notices
        // again at 964 was already noticed at 4.
        let notices = bench.mcu_state().notices();
        let cycles: Vec<(Peripheral, f64)> =
            notices.iter().map(|n| (n.peripheral, (n.time * F * 1e6).round() / 1e6)).collect();
        assert_eq!(cycles, vec![(Peripheral::Thermometer, 4.0), (Peripheral::Spi, 960.0 + 7008.0)]);
    }

    /// Convert ADC0 against AVCC in a polling loop that also reads PD2, and
    /// put each result's top eight bits (ADLAR) on port B. ADC0 is a ramp.
    /// With nothing but the domain here, the bench stands in for the analog
    /// solver: wherever the domain stops for a sample it hands over the ramp
    /// at that instant, and records which instant that was.
    ///
    /// Each value on port B has to be the ramp at a sample-and-hold instant
    /// the datasheet puts where it is, and a PD2 flipping under the program —
    /// throwing speculations away part way through conversions — must change
    /// nothing at all, nor have anything measured twice.
    #[test]
    fn a_conversion_reads_the_voltage_at_its_sample_and_hold_instant() {
        //        ldi  r16, 0xFF       ; 0..1
        //        out  DDRB, r16       ; 1..2
        //        ldi  r16, 0x60       ; 2..3   REFS0 | ADLAR, ADC0
        //        sts  ADMUX, r16      ; 3..5
        // loop:  ldi  r16, 0xC4       ; 1      ADEN | ADSC, prescaler 16
        //        sts  ADCSRA, r16     ; 2
        // wait:  in   r17, PIND       ; 1
        //        lds  r17, ADCSRA     ; 2
        //        sbrc r17, 6          ; 1, or 2 skipping
        //        rjmp wait            ; 2
        //        lds  r18, ADCH       ; 2
        //        out  PORTB, r18      ; 1
        //        rjmp loop            ; 2
        let program = [
            ldi(16, 0xFF),
            out(0x04, 16),
            ldi(16, 0x60),
            sts(0x7C, 16)[0],
            0x007C,
            ldi(16, 0xC4),
            sts(0x7A, 16)[0],
            0x007A,
            in_(17, 0x09),
            lds(17, 0x7A)[0],
            0x007A,
            sbrc(17, 6),
            rjmp(-5),
            lds(18, 0x79)[0],
            0x0079,
            out(0x05, 18),
            rjmp(-12),
        ];
        let ramp = |t: f64| 5.0 * t / 300e-6;
        let run = |flips: Vec<f64>| {
            let mut bench = Bench::new();
            let pd2 = bench.net("pd2");
            bench
                .domain
                .add_device(Box::new(LogicSource::new("SW", pd2, Logic::Low).operated_at(flips)));
            let port: Vec<NetId> = (0..8).map(|b| bench.net(&format!("pb{b}"))).collect();
            let mut pins: Vec<(Pin, PinNets)> = port
                .iter()
                .enumerate()
                .map(|(b, &n)| (pin(&format!("PB{b}")), output(n)))
                .collect();
            pins.push((pin("PD2"), PinNets { input: Some(pd2), ..Default::default() }));
            let wake = bench.net("wake");
            let analog = AnalogPins {
                channels: std::array::from_fn(|n| (n == 0).then_some(1)),
                avcc: Some(2),
                ..Default::default()
            };
            let mcu = Mcu::new(Model::Atmega328p, "U1", &image(&program), F, &pins, None, wake)
                .with_analog(analog);
            bench.domain.add_device(Box::new(mcu));

            bench.domain.initialize();
            let mut asked = Vec::new();
            loop {
                let settled = bench.domain.settle_until(280e-6, false, usize::MAX);
                if settled.halt != Halt::Sample {
                    break;
                }
                bench.domain.deliver_samples(settled.time, |at, node| {
                    asked.push(at);
                    if node == 1 {
                        ramp(at)
                    } else if node == 2 {
                        5.0
                    } else {
                        0.0
                    }
                });
            }
            // Port B as a byte, wherever it changed.
            let mut byte = 0u8;
            let mut values: Vec<(u64, u8)> = Vec::new();
            for t in bench.domain.take_log().iter().filter(|t| port.contains(&t.net)) {
                let bit = port.iter().position(|&n| n == t.net).unwrap();
                byte = (byte & !(1 << bit)) | (u8::from(t.state == Logic::High) << bit);
                let cycle = (t.time * F).round() as u64;
                match values.last_mut() {
                    Some(last) if last.0 == cycle => last.1 = byte,
                    _ => values.push((cycle, byte)),
                }
            }
            // Eleven nodes are measured at each instant: ADC0 to ADC7, AREF,
            // AVCC, AGND.
            assert!(asked.chunks(11).all(|c| c.iter().all(|t| *t == c[0])), "{asked:?}");
            let instants: Vec<u64> = asked.chunks(11).map(|c| (c[0] * F).round() as u64).collect();
            (values, instants)
        };

        let (values, instants) = run(Vec::new());
        // ADEN and ADSC land together at 8, as the store ends, and the
        // prescaler's first edge is 16 later: the first conversion starts at
        // 24, samples 13.5 clocks in and is done 25 in, at 424. The `lds` of
        // the wait loop runs at 9 + 6k, first seeing ADSC clear at 429; ADCH
        // reaches port B as the `out` ends at 436, and the next ADSC lands at
        // 441. Its conversion starts on the edge at 8 + 16 · 28 = 456 and
        // samples 1.5 clocks in; done at 456 + 13 · 16 = 664, seen by the
        // `lds` at 664 exactly, on port B at 671.
        assert_eq!(instants[..2], [24 + 216, 456 + 24]);
        assert_eq!(values[0], (2, 0), "port B an output, low");
        assert_eq!(values[1].0, 436);
        assert_eq!(values[2].0, 671);
        // Every later conversion is a normal one, started on an ADC clock
        // edge, so it samples 24 cycles past one.
        assert!(instants[1..].iter().all(|c| (c - 8 - 24) % 16 == 0), "{instants:?}");
        // And each value is the ramp's at its own instant, eight bits of it:
        // floor(V · 1024 / 5) / 4.
        assert!(values.len() > 8, "{values:?}");
        for (k, &(_, byte)) in values[1..].iter().enumerate() {
            let volts = ramp(instants[k] as f64 / F);
            assert_eq!(byte, (volts * 256.0 / 5.0).floor() as u8, "conversion {k}");
        }

        // PD2 is read on every pass, so each flip throws away whatever ran
        // past it, conversions half done included.
        let flips: Vec<f64> = (1..60).map(|i| f64::from(i) * 4.37e-6).collect();
        let (again, asked_again) = run(flips);
        assert_eq!(again, values);
        assert_eq!(asked_again, instants, "every instant measured once, and only once");
    }

    /// Show EEPROM byte 0 on port B, then write 42 to it. A reset just after
    /// the write — before anything has made the device adopt the run that
    /// did it — keeps it, so the program reads 42 once restarted; a new run
    /// starts erased again.
    #[test]
    fn the_eeprom_outlives_a_reset_but_not_the_run() {
        let program = [
            ldi(16, 0xFF), // ldi r16, 0xFF         ; 0..1
            out(0x04, 16), // out DDRB, r16         ; 1..2   PB0 low
            out(0x21, 1),  // out EEARL, r1         ; 2..3
            sbi(0x1F, 0),  // sbi EECR, EERE        ; 3..5, halted to 9
            in_(17, 0x20), // in r17, EEDR          ; 9..10
            out(0x05, 17), // out PORTB, r17        ; 10..11
            ldi(24, 0xF4), // ldi r24, lo(500)      ; 11..12
            ldi(25, 0x01), // ldi r25, hi(500)      ; 12..13
            sbiw(24, 1),   // sbiw r24, 1           ; 4 * 500 - 1
            brne(-2),      // brne .-4              ;   = 1999, to 2012
            ldi(16, 42),   // ldi r16, 42
            out(0x20, 16), // out EEDR, r16
            sbi(0x1F, 2),  // sbi EECR, EEMPE
            sbi(0x1F, 1),  // sbi EECR, EEPE        ; at 2016
            idle(),
        ];
        let mut bench = Bench::new();
        let rst = bench.net("rst");
        let pb0 = bench.net("pb0");
        // Low from 2100 cycles to 3200.
        bench.domain.add_device(Box::new(
            LogicSource::new("RST", rst, Logic::High).operated_at([131.25e-6, 200e-6]),
        ));
        bench.mcu(&program, &[("PB0", output(pb0))], Some(rst));
        // Erased, byte 0 reads 0xFF: PB0 high from 11. Restarted at 3200, it
        // reads 42, which is even: PB0 stays low from 3202.
        let expected =
            vec![(2, Logic::Low), (11, Logic::High), (2_100, Logic::HighZ), (3_202, Logic::Low)];
        assert_eq!(edges(&bench.run(10_000), pb0), expected);
        bench.domain.reset();
        assert_eq!(edges(&bench.run(10_000), pb0), expected, "erased again for a new run");
    }

    #[test]
    fn a_pull_up_is_reported_on_its_own_net() {
        // ldi r16, 0x04 / out PORTD, r16: PD2 an input with its pull-up on.
        let program = [ldi(16, 0x04), out(0x0B, 16), idle()];
        let mut bench = Bench::new();
        let pull = bench.net("pull");
        let pd2 = PinNets { pullup: Some(pull), ..Default::default() };
        bench.mcu(&program, &[("PD2", pd2)], None);
        let log = bench.run(100);
        assert_eq!(edges(&log, pull), vec![(0, Logic::Low), (2, Logic::High)]);
    }

    /// One chip's transmitter wired to another's receiver. U1 sends 'H' as
    /// in the test above; U2 takes it in its RX complete interrupt and puts it
    /// on port B. U2's speculations run ahead of every edge U1 sends, and each
    /// has to be thrown away, since its receiver is reading the pin.
    #[test]
    fn a_chip_receives_what_another_sends_it() {
        let sender = [
            ldi(16, 0x08), // ldi r16, TXEN0
            sts(0xC1, 16)[0],
            0x00C1,        // sts UCSR0B, r16      ; TXD high from 3
            ldi(16, b'H'), // ldi r16, 'H'
            sts(0xC6, 16)[0],
            0x00C6, //      sts UDR0, r16         ; the frame from 6
            idle(),
        ];
        let mut receiver = vec![nop(); 49];
        receiver[0] = rjmp(37); // reset -> main, word 38
        receiver[36] = rjmp(8); // USART_RX, vector 18 -> isr, word 45
        let main = [
            ldi(16, 0x90), // ldi r16, RXCIE0 | RXEN0  ; 2..3
            sts(0xC1, 16)[0],
            0x00C1,        // sts UCSR0B, r16         ; 3..5
            ldi(16, 0xFF), // ldi r16, 0xFF           ; 5..6
            out(0x04, 16), // out DDRB, r16           ; 6..7  port B low
            sei(),         // sei                     ; 7..8
            idle(),        // rjmp .                  ; from 8, every 2
            lds(17, 0xC6)[0],
            0x00C6,        // isr: lds r17, UDR0
            out(0x05, 17), // out PORTB, r17
            reti(),
        ];
        receiver[38..49].copy_from_slice(&main);

        let mut bench = Bench::new();
        let line = bench.net("line");
        let pb: Vec<NetId> = (0..8).map(|b| bench.net(&format!("pb{b}"))).collect();
        bench.mcu_as("U1", &sender, &[("PD1", output(line))], None);
        let rxd = PinNets { input: Some(line), ..Default::default() };
        let mut pins = vec![("PD0".to_string(), rxd)];
        pins.extend(pb.iter().enumerate().map(|(b, &net)| (format!("PB{b}"), output(net))));
        let pins: Vec<(&str, PinNets)> = pins.iter().map(|(n, p)| (n.as_str(), *p)).collect();
        bench.mcu_as("U2", &receiver, &pins, None);
        let log = bench.run(400);

        // U1's store lands at 6, and its start bit waits for its bit clock,
        // every sixteenth tick of a generator ticking every cycle: it falls
        // at 16. U2's generator ticks every cycle too, so its first sample is
        // at 16. At UBRR0 = 0 and normal speed a bit is sixteen cycles and
        // votes 7, 8 and 9 cycles in, so the stop bit's last vote — the byte
        // complete — is at 16 + 9 · 16 + 9 = 169. The idle loop's next
        // boundary is 170: 4 cycles of response, `rjmp isr` 2, `lds` 2 and
        // `out` 1, so port B shows 'H' = 0x48 — PB3 and PB6 — from 179.
        for (b, &net) in pb.iter().enumerate() {
            let expected = if 0x48 >> b & 1 != 0 {
                vec![(7, Logic::Low), (179, Logic::High)]
            } else {
                vec![(7, Logic::Low)]
            };
            assert_eq!(edges(&log, net), expected, "PB{b}");
        }
    }

    /// The serial monitor's converter typing 'A' at 115 200 baud to a chip
    /// set to the same — U2X0, UBRR0 = 16 — that sends back whatever it gets
    /// from its RX complete interrupt.
    #[test]
    fn a_byte_typed_into_the_converter_is_received_and_echoed() {
        let mut program = vec![nop(); 54];
        program[0] = rjmp(37); // reset -> main, word 38
        program[36] = rjmp(12); // USART_RX -> isr, word 49
        let main = [
            ldi(16, 0x02), // ldi r16, U2X0           ; 2..3
            sts(0xC0, 16)[0],
            0x00C0,      // sts UCSR0A, r16         ; 3..5
            ldi(16, 16), // ldi r16, 16             ; 5..6
            sts(0xC4, 16)[0],
            0x00C4,        // sts UBRR0L, r16         ; 6..8
            ldi(16, 0x98), // ldi r16, RXCIE0 | RXEN0 | TXEN0
            sts(0xC1, 16)[0],
            0x00C1, // sts UCSR0B, r16         ; 9..11
            sei(),  // sei                     ; 11..12
            idle(), // rjmp .                  ; from 12, every 2
            lds(16, 0xC6)[0],
            0x00C6, // isr: lds r16, UDR0
            sts(0xC6, 16)[0],
            0x00C6, // sts UDR0, r16
            reti(),
        ];
        program[38..54].copy_from_slice(&main);
        let mut bench = Bench::new();
        let line = bench.net("line");
        let tx = bench.net("tx");
        bench.domain.add_device(Box::new(UsbSerial::new("USB", line)));
        let rxd = PinNets { input: Some(line), ..Default::default() };
        bench.mcu_as("U1", &program, &[("PD0", rxd), ("PD1", output(tx))], None);
        bench.domain.initialize();
        bench.domain.settle(50e-6);
        let sent = bench
            .domain
            .act_on("USB", 1_600.0 / F, |port: &mut UsbSerial, ctx| port.send(ctx, b"A", 115_200));
        // The converter's 115 200 is 8 · 17 = 136 cycles a bit too. It takes
        // the line high at 1600 and starts 'A' a bit later.
        assert!((sent.unwrap() * F - (1_600.0 + 11.0 * 136.0)).abs() < 1e-6);
        bench.domain.settle(400e-6);
        let log = bench.domain.take_log();
        let line_edges = edges(&log, line);
        assert_eq!(&line_edges[..2], &[(1_600, Logic::High), (1_736, Logic::Low)]);

        // UBRR0L = 16 lands at 8 and reloads the generator: it reaches zero
        // at 24 and ticks every 17 cycles from there. The receiver samples on
        // those ticks, so the start edge at 1736 is first seen at the next
        // one, 24 + 101 · 17 = 1741. Eight samples a bit, votes on samples 4,
        // 5 and 6: the stop bit's last vote is (8 · 9 + 5) · 17 = 1309 cycles
        // later, at 3050, and the ISR's store to UDR0 lands about a dozen
        // cycles after. The transmitter's bit clock is every eighth tick
        // (U2X0) counted since reset: the eight ticks at 0..7 came before the
        // reload, so its edges are the ticks 24 + 17k with 8 + k a multiple of
        // 8 — every 136 cycles from 24. The first after the store is
        // 24 + 23 · 136 = 3152, and ten bits of 136 cycles later the echo is
        // out, at 4512.
        let serial = bench.mcu_state().serial().to_vec();
        assert_eq!(serial.len(), 1, "{serial:?}");
        assert_eq!(serial[0].byte, b'A');
        assert!((serial[0].time * F - (3_152.0 + 1_360.0)).abs() < 1e-6, "{}", serial[0].time * F);
    }
}
