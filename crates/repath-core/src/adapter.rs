//! A host adapter: the box a computer sends an I²C or SPI transfer through, as
//! the Total Phase Aardvark does. It is the master of the bus it is wired to,
//! and it keeps what each transfer got back.
//!
//! An SPI transfer is on the wires and nowhere else: MOSI and SCK are driven, MISO
//! is sampled on the edge the mode says, and whatever is wired there answers.
//!
//! An I²C transfer is drawn on SDA and SCL the same way, but the modules that can
//! answer are on the bus by transaction, as they are for a microcontroller's TWI
//! (see [`crate::i2c`]). So a board and an adapter on one bus are two masters,
//! which is not simulated: the modules are the board's, and nothing answers the
//! adapter.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use crate::digital::{DigitalDevice, EvalCtx, Logic, NetId};
use crate::i2c::{self, Bus, ClockPin, ClockPins};

/// The clocks of the Aardvark as a master, in hertz (its data sheet).
pub const I2C_CLOCKS: (f64, f64) = (1e3, 800e3);
pub const SPI_CLOCKS: (f64, f64) = (125e3, 8e6);

/// The most bytes one transfer reads.
pub const MOST_READ: usize = 1024;

/// Transfers kept, the newest.
const KEPT: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Protocol {
    I2c,
    Spi,
}

/// What to put on the bus.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Request {
    /// The I²C device's 7-bit address.
    pub address: u8,
    /// The bytes to send.
    pub write: Vec<u8>,
    /// The bytes to read after them, on I²C. SPI reads as many as it sends.
    pub read: usize,
    /// Hertz, held within what the adapter can clock.
    pub clock: f64,
    /// The SPI mode, 0 to 3: CPOL and CPHA.
    pub mode: u8,
}

/// One transfer, as far as it has got.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Transfer {
    /// When it began, in seconds.
    pub time: f64,
    pub protocol: Protocol,
    /// I²C only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub address: Option<u8>,
    pub write: Vec<u8>,
    /// I²C: the acknowledges, the first address's and then one a byte sent. One
    /// that is false ended the transfer.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub ack: Vec<bool>,
    pub read: Vec<u8>,
    pub done: bool,
    /// The module that was still starting up, and that it was held back for.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waited: Option<String>,
}

/// The adapter's wires. Every one it has, connected or not.
#[derive(Debug, Clone, Copy)]
pub struct Wires {
    pub sda: NetId,
    pub scl: NetId,
    pub mosi: NetId,
    pub miso: NetId,
    pub sck: NetId,
    pub cs: NetId,
    /// A net of its own, to wake itself with.
    pub wake: NetId,
}

/// The outputs, in the order of `output_nets`.
const SDA_PULL: usize = 0;
const SCL_PULL: usize = 1;
const SDA: usize = 2;
const SCL: usize = 3;
const MOSI: usize = 4;
const SCK: usize = 5;
const CS: usize = 6;
const WAKE: usize = 7;

#[derive(Debug, Clone, Copy, PartialEq)]
enum Step {
    Start { repeated: bool },
    Address { read: bool },
    Write(u8),
    Read { last: bool },
    Ack(bool),
    Stop,
    Select(bool),
    Exchange(u8),
}

#[derive(Debug)]
pub struct BusAdapter {
    pub name: String,
    protocol: Protocol,
    wires: Wires,
    inputs: Vec<NetId>,
    outputs: Vec<NetId>,
    bus: Bus,
    /// For a module on the bus whose supply is in the circuit: which it is, and the
    /// nets that say whether that is high enough, and too high.
    supplies: Vec<(usize, NetId, NetId)>,
    /// The wired pins of clocks on the bus, and the output and net it wakes on for them.
    clocks: ClockPins,
    clock_wake: Option<(usize, NetId)>,
    /// The transfer asked for by the circuit itself, and when.
    planned: Option<(f64, Request)>,
    /// Transfers to do, the first of them under way once `steps` is filled.
    queue: VecDeque<Request>,
    steps: VecDeque<Step>,
    under_way: Option<Request>,
    log: VecDeque<Transfer>,
    /// Counts up as the log changes, so that one who has it need not ask again.
    version: u64,
    /// When the step under way ends, or the module waited for is ready.
    next: Option<f64>,
    /// The module the first of the queue is waiting to have started up.
    waiting: Option<String>,
    wake_high: bool,
    sck_seen: Logic,
    shift: u8,
}

impl BusAdapter {
    pub fn new(name: impl Into<String>, protocol: Protocol, wires: Wires, bus: Bus) -> Self {
        let Wires { sda, scl, mosi, miso, sck, cs, wake } = wires;
        Self {
            name: name.into(),
            protocol,
            wires,
            // SDA and SCL are looked at as a transfer begins and not listened to: a
            // board's TWI draws its edges only for somebody who is.
            inputs: vec![miso, sck, wake],
            outputs: vec![sda, scl, sda, scl, mosi, sck, cs, wake],
            bus,
            supplies: Vec::new(),
            clocks: ClockPins::default(),
            clock_wake: None,
            planned: None,
            queue: VecDeque::new(),
            steps: VecDeque::new(),
            under_way: None,
            log: VecDeque::new(),
            version: 0,
            next: None,
            waiting: None,
            wake_high: false,
            sck_seen: Logic::Unknown,
            shift: 0,
        }
    }

    /// The module at `index` of the bus is powered from the circuit.
    pub fn with_supply(mut self, index: usize, enough: NetId, over: NetId) -> Self {
        self.inputs.extend([enough, over]);
        self.supplies.push((index, enough, over));
        self
    }

    /// The `pin` of the clock at `index` of the bus is on `net`; `wake` is a net
    /// of the adapter's own for the pin's changes.
    pub fn with_clock_pin(mut self, index: usize, pin: ClockPin, net: NetId, wake: NetId) -> Self {
        if self.clock_wake.is_none() {
            self.clock_wake = Some((self.outputs.len(), wake));
            self.outputs.push(wake);
            self.inputs.push(wake);
        }
        self.clocks.wire(&mut self.outputs, (0, index), pin, net);
        self
    }

    fn drive_clocks(&mut self, ctx: &mut EvalCtx) {
        let Some((slot, wake)) = self.clock_wake else { return };
        self.bus.advance(ctx.now);
        let bus = &self.bus;
        if let Some(at) = self.clocks.drive(|_, target| bus.targets.get(target), ctx) {
            i2c::wake_for_clock(ctx, slot, wake, at);
        }
    }

    /// Send this at `time` seconds into the run.
    pub fn with_transfer(mut self, time: f64, request: Request) -> Self {
        self.planned = Some((time, request));
        self
    }

    pub fn bus(&self) -> &Bus {
        &self.bus
    }

    pub fn transfers(&self) -> impl Iterator<Item = &Transfer> {
        self.log.iter()
    }

    pub fn version(&self) -> u64 {
        self.version
    }

    /// Do a transfer, after those already asked for.
    pub fn send(&mut self, ctx: &mut EvalCtx, request: Request) {
        self.queue.push_back(request);
        if self.next.is_none() {
            self.begin(ctx);
        }
    }

    fn begin(&mut self, ctx: &mut EvalCtx) {
        let Some(mut request) = self.queue.pop_front() else { return };
        // A module that is still starting up would lose it, as an LCD does for
        // its first 10 ms: it is held until the module is ready.
        if self.protocol == Protocol::I2c
            && let Some((ready, name)) = self.bus.starting(request.address, ctx.now)
        {
            self.waiting = Some(name.to_string());
            self.queue.push_front(request);
            self.wake(ctx, ready - ctx.now);
            return;
        }
        let (low, high) = match self.protocol {
            Protocol::I2c => I2C_CLOCKS,
            Protocol::Spi => SPI_CLOCKS,
        };
        request.clock = if request.clock.is_nan() { low } else { request.clock.clamp(low, high) };
        self.steps.clear();
        match self.protocol {
            Protocol::I2c => {
                // A line something else holds low lets no START through.
                let held = |net| ctx.read(net) == Logic::Low;
                self.bus.set_held(held(self.wires.sda) || held(self.wires.scl));
                let writes = !request.write.is_empty() || request.read == 0;
                self.steps.push_back(Step::Start { repeated: false });
                if writes {
                    self.steps.push_back(Step::Address { read: false });
                    self.steps.extend(request.write.iter().map(|&byte| Step::Write(byte)));
                }
                if request.read > 0 {
                    if writes {
                        self.steps.push_back(Step::Start { repeated: true });
                    }
                    self.steps.push_back(Step::Address { read: true });
                    let last = request.read - 1;
                    self.steps.extend((0..=last).map(|k| Step::Read { last: k == last }));
                }
                self.steps.push_back(Step::Stop);
            }
            Protocol::Spi => {
                // Idle as the mode has it, before the device is selected.
                let idle = Logic::from_bool(request.mode & 2 != 0);
                ctx.drive(SCK, self.wires.sck, idle, 0.0);
                self.steps.push_back(Step::Select(true));
                self.steps.extend(request.write.iter().map(|&byte| Step::Exchange(byte)));
                self.steps.push_back(Step::Select(false));
            }
        }
        if self.log.len() == KEPT {
            self.log.pop_front();
        }
        self.log.push_back(Transfer {
            time: ctx.now,
            protocol: self.protocol,
            address: (self.protocol == Protocol::I2c).then_some(request.address),
            write: Vec::new(),
            ack: Vec::new(),
            read: Vec::new(),
            done: false,
            waited: self.waiting.take(),
        });
        self.under_way = Some(request);
        self.version += 1;
        self.step(ctx);
    }

    /// Open drain: pulled low, or let go of.
    fn line(&self, ctx: &mut EvalCtx, output: usize, high: bool, after: f64) {
        let state = if high { Logic::HighZ } else { Logic::Low };
        ctx.drive(output, self.outputs[output], state, after);
    }

    /// One bit of I²C: SDA set while SCL is low, and SCL up and down.
    fn bit(&self, ctx: &mut EvalCtx, high: bool, at: f64, period: f64) {
        self.line(ctx, SDA, high, at + period / 4.0);
        self.line(ctx, SCL, true, at + period / 2.0);
        self.line(ctx, SCL, false, at + period);
    }

    /// Draw the next step, and ask to be woken at its end.
    fn step(&mut self, ctx: &mut EvalCtx) {
        let Some(&step) = self.steps.front() else {
            if let Some(transfer) = self.log.back_mut() {
                transfer.done = true;
            }
            self.under_way = None;
            self.next = None;
            self.begin(ctx);
            return;
        };
        let Some(request) = &self.under_way else { return };
        let (period, mode, address) = (1.0 / request.clock, request.mode, request.address);
        let lasts = match step {
            Step::Start { repeated } => {
                if repeated {
                    self.line(ctx, SDA, true, period / 4.0);
                    self.line(ctx, SCL, true, period / 2.0);
                }
                let fall = if repeated { period } else { 0.0 };
                self.line(ctx, SDA, false, fall);
                self.line(ctx, SCL, false, fall + period / 2.0);
                fall + period / 2.0
            }
            Step::Address { read } => {
                self.shift = address << 1 | u8::from(read);
                for k in 0..8 {
                    self.bit(ctx, self.shift & 0x80 >> k != 0, f64::from(k) * period, period);
                }
                8.0 * period
            }
            Step::Write(byte) => {
                self.shift = byte;
                for k in 0..8 {
                    self.bit(ctx, byte & 0x80 >> k != 0, f64::from(k) * period, period);
                }
                8.0 * period
            }
            Step::Read { .. } => {
                // The device's bits, drawn for it.
                self.shift = self.bus.read(address, ctx.now + 8.0 * period);
                for k in 0..8 {
                    self.bit(ctx, self.shift & 0x80 >> k != 0, f64::from(k) * period, period);
                }
                8.0 * period
            }
            Step::Ack(ack) => {
                self.bit(ctx, !ack, 0.0, period);
                period
            }
            Step::Stop => {
                self.line(ctx, SDA, false, period / 4.0);
                self.line(ctx, SCL, true, period / 2.0);
                self.line(ctx, SDA, true, period * 0.75);
                period
            }
            Step::Select(on) => {
                ctx.drive(CS, self.wires.cs, Logic::from_bool(!on), period / 2.0);
                period
            }
            Step::Exchange(byte) => {
                self.shift = 0;
                let (cpol, cpha) = (mode & 2 != 0, mode & 1 != 0);
                for k in 0..8 {
                    let at = f64::from(k) * period;
                    let bit = Logic::from_bool(byte & 0x80 >> k != 0);
                    // With CPHA the data changes on the leading edge and is
                    // taken on the trailing one; without, it is there before.
                    let (data, leading) = if cpha { (period / 8.0, 0.0) } else { (0.0, 0.5) };
                    ctx.drive(MOSI, self.wires.mosi, bit, at + data);
                    ctx.drive(SCK, self.wires.sck, Logic::from_bool(!cpol), at + leading * period);
                    let back = if cpha { 0.5 } else { 1.0 };
                    ctx.drive(SCK, self.wires.sck, Logic::from_bool(cpol), at + back * period);
                }
                // The last edge is seen before the step that follows.
                8.0 * period + period / 4.0
            }
        };
        self.wake(ctx, lasts);
    }

    /// Ask to be evaluated `after` seconds from now.
    fn wake(&mut self, ctx: &mut EvalCtx, after: f64) {
        self.next = Some(ctx.now + after);
        self.wake_high = !self.wake_high;
        ctx.drive(WAKE, self.wires.wake, Logic::from_bool(self.wake_high), after);
    }

    /// What a step that has been drawn came to.
    fn end(&mut self, ctx: &mut EvalCtx) {
        let Some(step) = self.steps.pop_front() else { return };
        self.version += 1;
        let Some(request) = &self.under_way else { return };
        let address = request.address;
        let Some(transfer) = self.log.back_mut() else { return };
        let acked = match step {
            Step::Address { .. } => {
                let answers = self.bus.answers(address);
                if answers {
                    self.bus.start(address, ctx.now);
                }
                // The address is acknowledged twice on a write and a read after
                // it: the second is no news.
                if transfer.ack.is_empty() || !answers {
                    transfer.ack.push(answers);
                }
                Some(answers)
            }
            Step::Write(byte) => {
                let ack = self.bus.write(address, byte, ctx.now);
                transfer.write.push(byte);
                transfer.ack.push(ack);
                Some(ack)
            }
            Step::Read { last } => {
                transfer.read.push(self.shift);
                // The master's own: every byte but the last.
                self.steps.push_front(Step::Ack(!last));
                None
            }
            Step::Exchange(byte) => {
                transfer.write.push(byte);
                transfer.read.push(self.shift);
                None
            }
            _ => None,
        };
        if let Some(ack) = acked {
            if !ack {
                self.steps.clear();
                self.steps.push_front(Step::Stop);
            }
            self.steps.push_front(Step::Ack(ack));
        }
    }
}

impl DigitalDevice for BusAdapter {
    fn name(&self) -> &str {
        &self.name
    }

    fn kind(&self) -> &'static str {
        "bus_adapter"
    }

    fn input_nets(&self) -> &[NetId] {
        &self.inputs
    }

    fn output_nets(&self) -> &[NetId] {
        &self.outputs
    }

    fn weak_outputs(&self) -> &[usize] {
        &[SDA_PULL, SCL_PULL]
    }

    fn initialize(&mut self, ctx: &mut EvalCtx) {
        self.reset();
        let w = self.wires;
        let i2c = self.protocol == Protocol::I2c;
        // Its pull-ups, as the Aardvark's, are on while it is an I²C master.
        let pull = if i2c { Logic::High } else { Logic::HighZ };
        ctx.drive(SDA_PULL, w.sda, pull, 0.0);
        ctx.drive(SCL_PULL, w.scl, pull, 0.0);
        ctx.drive(SDA, w.sda, Logic::HighZ, 0.0);
        ctx.drive(SCL, w.scl, Logic::HighZ, 0.0);
        let mode = self.planned.as_ref().map_or(0, |(_, request)| request.mode);
        let spi = |high| if i2c { Logic::HighZ } else { Logic::from_bool(high) };
        ctx.drive(MOSI, w.mosi, spi(false), 0.0);
        ctx.drive(SCK, w.sck, spi(mode & 2 != 0), 0.0);
        ctx.drive(CS, w.cs, spi(true), 0.0);
        ctx.drive(WAKE, w.wake, Logic::Low, 0.0);
        if let Some((time, _)) = self.planned {
            self.next = Some(time);
            self.wake_high = true;
            ctx.drive(WAKE, w.wake, Logic::High, time);
        }
        self.clocks.restart();
        if let Some((slot, wake)) = self.clock_wake {
            ctx.drive(slot, wake, Logic::Low, 0.0);
        }
        self.drive_clocks(ctx);
    }

    fn evaluate(&mut self, ctx: &mut EvalCtx) {
        for &(index, enough, over) in &self.supplies {
            let on = ctx.read(enough) == Logic::High && ctx.read(over) != Logic::High;
            self.bus.set_power(index, on);
        }
        let sck = ctx.read(self.wires.sck);
        if sck != self.sck_seen {
            self.sck_seen = sck;
            if let (Some(Step::Exchange(_)), Some(request)) = (self.steps.front(), &self.under_way)
            {
                let (cpol, cpha) = (request.mode & 2 != 0, request.mode & 1 != 0);
                // The edge that takes the data: to the active level, or with
                // CPHA back to idle.
                if sck == Logic::from_bool(cpol == cpha) {
                    let bit = ctx.read(self.wires.miso) == Logic::High;
                    self.shift = self.shift << 1 | u8::from(bit);
                }
            }
        }
        if self.next.is_some_and(|at| ctx.now >= at - 1e-12) {
            if self.under_way.is_some() {
                self.end(ctx);
                self.step(ctx);
            } else if self.waiting.is_some() {
                self.next = None;
                self.begin(ctx);
            } else {
                self.next = None;
                if let Some((_, request)) = self.planned.clone() {
                    self.send(ctx, request);
                }
            }
        }
        self.drive_clocks(ctx);
    }

    fn reset(&mut self) {
        self.queue.clear();
        self.steps.clear();
        self.log.clear();
        self.under_way = None;
        self.next = None;
        self.waiting = None;
        self.wake_high = false;
        self.sck_seen = Logic::Unknown;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::digital::{DigitalDomain, Transition};
    use crate::i2c::{LcdModule, Target};
    use crate::spi::max7219::Max7219;

    struct Bench {
        domain: DigitalDomain,
        wires: Wires,
    }

    impl Bench {
        /// An adapter on wires of its own, MISO on the net `miso` picks.
        fn new(protocol: Protocol, bus: Bus, loopback: bool, request: Request) -> Self {
            let mut domain = DigitalDomain::new();
            let [sda, scl, mosi, sck, cs, wake] =
                ["sda", "scl", "mosi", "sck", "cs", "wake"].map(|n| domain.add_net(n));
            let miso = if loopback { mosi } else { domain.add_net("miso") };
            let wires = Wires { sda, scl, mosi, miso, sck, cs, wake };
            let adapter = BusAdapter::new("A", protocol, wires, bus);
            domain.add_device(Box::new(adapter.with_transfer(1e-3, request)));
            Self { domain, wires }
        }

        fn run(&mut self) -> Vec<Transition> {
            self.domain.initialize();
            self.domain.settle(1.0);
            self.domain.take_log()
        }

        fn transfer(&self) -> Transfer {
            let device = self.domain.device("A").unwrap();
            let adapter = device.as_any().downcast_ref::<BusAdapter>().unwrap();
            let all: Vec<_> = adapter.transfers().cloned().collect();
            assert_eq!(all.len(), 1);
            assert!(all[0].done, "{:?}", all[0]);
            all[0].clone()
        }
    }

    fn lcd() -> Bus {
        Bus::new(vec![Target::Lcd(LcdModule::new("LCD", 0x27))])
    }

    fn i2c(address: u8, write: &[u8], read: usize) -> Request {
        Request { address, write: write.to_vec(), read, clock: 100e3, mode: 0 }
    }

    /// What an I²C decoder makes of the two lines: `S`, `P`, and each byte in hex
    /// with `+` or `-` for its acknowledge.
    fn on_the_lines(log: &[Transition], wires: Wires) -> Vec<String> {
        let (mut sda, mut scl) = (true, true);
        let (mut said, mut bits) = (Vec::new(), Vec::new());
        for t in log {
            let high = t.state != Logic::Low;
            if t.net == wires.sda && high != sda {
                sda = high;
                if scl {
                    said.push(if sda { "P" } else { "S" }.to_string());
                    bits.clear();
                }
            } else if t.net == wires.scl && high != scl {
                scl = high;
                if scl {
                    bits.push(sda);
                    if bits.len() == 9 {
                        let byte = bits[..8].iter().fold(0u8, |b, &on| b << 1 | u8::from(on));
                        said.push(format!("{byte:02X}{}", if bits[8] { '-' } else { '+' }));
                        bits.clear();
                    }
                }
            }
        }
        said
    }

    #[test]
    fn an_i2c_write_and_read_are_on_the_lines_as_the_specification_frames_them() {
        // A PCF8574 gives back what was last written to it.
        let mut bench = Bench::new(Protocol::I2c, lcd(), false, i2c(0x27, &[0x08, 0xA5], 2));
        let log = bench.run();
        // 0x27 and the direction bit: 0x4E to write, 0x4F to read. The master
        // acknowledges what it reads, all but the last byte.
        assert_eq!(
            on_the_lines(&log, bench.wires),
            ["S", "4E+", "08+", "A5+", "S", "4F+", "A5+", "A5-", "P"]
        );
        let transfer = bench.transfer();
        assert_eq!(transfer.ack, [true, true, true]);
        assert_eq!(transfer.read, [0xA5, 0xA5]);
    }

    #[test]
    fn a_module_still_starting_up_is_waited_for() {
        // The HD44780 does its own reset for 10 ms after power comes, and takes
        // nothing: a transfer to it at 1 ms goes out when that is over.
        let mut bench = Bench::new(Protocol::I2c, lcd(), false, i2c(0x27, &[0x08], 0));
        bench.run();
        let transfer = bench.transfer();
        assert!((transfer.time - 10e-3).abs() < 1e-12, "{}", transfer.time);
        assert_eq!(transfer.waited.as_deref(), Some("LCD"));
        // An address nobody answers to has nothing to wait for.
        let mut bench = Bench::new(Protocol::I2c, lcd(), false, i2c(0x26, &[0x08], 0));
        bench.run();
        let transfer = bench.transfer();
        assert_eq!((transfer.time, transfer.waited), (1e-3, None));
    }

    #[test]
    fn an_address_nobody_has_ends_the_transfer() {
        let mut bench = Bench::new(Protocol::I2c, lcd(), false, i2c(0x26, &[0x08], 1));
        let log = bench.run();
        assert_eq!(on_the_lines(&log, bench.wires), ["S", "4C-", "P"]);
        let transfer = bench.transfer();
        assert_eq!((transfer.ack, transfer.write, transfer.read), (vec![false], vec![], vec![]));
    }

    #[test]
    fn a_read_of_nothing_written_starts_with_the_read_address() {
        let mut bench = Bench::new(Protocol::I2c, lcd(), false, i2c(0x27, &[], 1));
        let log = bench.run();
        // What the module has to say is its own; it is on the lines and in the record.
        let read = bench.transfer().read;
        assert_eq!(read.len(), 1);
        assert_eq!(
            on_the_lines(&log, bench.wires),
            ["S".into(), "4F+".into(), format!("{:02X}-", read[0]), "P".into()]
        );
    }

    #[test]
    fn the_i2c_clock_is_the_one_asked_for_within_what_the_adapter_can() {
        for (asked, clocked) in [(100e3, 100e3), (400e3, 400e3), (5e6, 800e3), (10.0, 1e3)] {
            let request = Request { clock: asked, ..i2c(0x27, &[0x08], 0) };
            let mut bench = Bench::new(Protocol::I2c, lcd(), false, request);
            let log = bench.run();
            let rises: Vec<f64> = log
                .iter()
                .filter(|t| t.net == bench.wires.scl && t.state != Logic::Low)
                .map(|t| t.time)
                .collect();
            // Between two bits of the address.
            let period = rises[3] - rises[2];
            assert!((period * clocked - 1.0).abs() < 1e-6, "{asked}: {period}");
        }
    }

    /// MOSI at each edge a slave of this mode takes its bits on, as bytes. CPOL is
    /// bit 1 of the mode and CPHA bit 0: the first edge of a clock, or with CPHA
    /// the second.
    fn taken(log: &[Transition], wires: Wires, mode: u8) -> Vec<u8> {
        let rising = (mode & 2 == 0) == (mode & 1 == 0);
        let (mut mosi, mut sck, mut selected, mut bits) = (false, mode & 2 != 0, false, Vec::new());
        for t in log {
            let high = t.state == Logic::High;
            if t.net == wires.mosi {
                mosi = high;
            } else if t.net == wires.cs {
                selected = !high;
            } else if t.net == wires.sck && high != sck {
                sck = high;
                if selected && high == rising {
                    bits.push(mosi);
                }
            }
        }
        assert_eq!(bits.len() % 8, 0);
        bits.chunks(8).map(|byte| byte.iter().fold(0, |b, &on| b << 1 | u8::from(on))).collect()
    }

    #[test]
    fn every_spi_mode_clocks_its_bytes_out_and_takes_them_back() {
        for mode in 0..4 {
            let request =
                Request { write: vec![0x35, 0x80, 0x01], clock: 1e6, mode, ..Request::default() };
            let mut bench = Bench::new(Protocol::Spi, Bus::default(), true, request);
            let log = bench.run();
            assert_eq!(taken(&log, bench.wires, mode), [0x35, 0x80, 0x01], "mode {mode}");
            assert_eq!(bench.transfer().read, [0x35, 0x80, 0x01], "mode {mode}");
        }
    }

    #[test]
    fn a_max7219_takes_the_word_it_is_sent() {
        // Digit 0 (address 1) given 0x5A: the chip shifts on rising edges and
        // latches as LOAD rises.
        let request = Request { write: vec![0x01, 0x5A], clock: 1e6, ..Request::default() };
        let mut bench = Bench::new(Protocol::Spi, Bus::default(), false, request);
        let Wires { mosi, sck, cs, .. } = bench.wires;
        bench.domain.add_device(Box::new(Max7219::new("M", mosi, sck, cs, None)));
        bench.run();
        let chip = bench.domain.device("M").unwrap().as_any().downcast_ref::<Max7219>().unwrap();
        assert_eq!(chip.registers().digits[0], 0x5A);
    }

    /// What the screen and the debugger ask: a module on an adapter's bus is found
    /// as one on a board's is, and transfers asked for one after another are done
    /// in that order.
    #[test]
    fn a_circuit_sends_through_an_adapter_and_reads_its_module() {
        let netlist: crate::netlist::Netlist = serde_json::from_str(
            r#"{"nodes":[],"components":[],"devices":[
                 {"type":"bus_adapter","name":"A","protocol":"i2c","sda":"sda","scl":"scl",
                  "wake":"a_wake","clock":100000},
                 {"type":"i2c_lcd","name":"LCD","address":39,"sda":"sda","scl":"scl"}]}"#,
        )
        .unwrap();
        let mut circuit = netlist.compile().unwrap();
        circuit.digital.initialize();
        let log = |circuit: &crate::circuit::Circuit| {
            let adapter = circuit.bus_adapter("A").unwrap();
            (adapter.version(), adapter.transfers().cloned().collect::<Vec<_>>())
        };
        let request = |byte| i2c(0x27, &[byte], 0);
        // After the LCD's first 10 ms, when it takes what it is sent.
        assert!(circuit.send_bus("A", request(0x08), 11e-3));
        assert!(circuit.send_bus("A", request(0x00), 11e-3));
        assert!(!circuit.send_bus("B", request(0x00), 11e-3));
        circuit.digital.settle(11.05e-3);
        // Half way: the first under way, the second not begun.
        let (version, so_far) = log(&circuit);
        assert_eq!(so_far.len(), 1);
        assert!(!so_far[0].done);
        circuit.digital.settle(1.0);
        let (later, all) = log(&circuit);
        assert!(later > version, "one who has the log asks by this");
        let sent: Vec<_> = all.iter().map(|t| (t.write.clone(), t.done)).collect();
        assert_eq!(sent, [(vec![0x08], true), (vec![0x00], true)]);
        assert!(all[1].time > all[0].time + 1e-4);
        // P3 of the backpack lights the back of the screen, and the second byte put it out.
        let (lcd, _) = crate::i2c::find_lcd(&circuit.digital, "LCD").unwrap();
        assert!(!lcd.backlight());
    }
}
