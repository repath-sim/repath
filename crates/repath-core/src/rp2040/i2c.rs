//! One of the two I2C controllers, a DW_apb_i2c (data sheet 4.3), as the
//! master of the devices on its bus.
//!
//! As the AVR's TWI does, it hands each byte to the devices the netlist found
//! on its pins (see `crate::i2c`), at the instant the byte's bits are over,
//! and draws the transfer on SDA and SCL only while something looks at them.
//! The slave mode, 10-bit addresses, DMA and clock stretching are not
//! modelled.

use super::memory::BusFault;
use crate::i2c::Bus;

const DEPTH: usize = 16;

/// `IC_CON`.
const MASTER: u32 = 1 << 0;
const SPEED: u32 = 3 << 1;
const MASTER_10BIT: u32 = 1 << 4;
const TX_EMPTY_CTRL: u32 = 1 << 8;
/// `IC_DATA_CMD`.
const READ: u16 = 1 << 8;
const STOP: u16 = 1 << 9;
const RESTART: u16 = 1 << 10;
/// `IC_RAW_INTR_STAT`.
const RX_UNDER: u32 = 1 << 0;
const RX_OVER: u32 = 1 << 1;
const RX_FULL: u32 = 1 << 2;
const TX_OVER: u32 = 1 << 3;
const TX_EMPTY: u32 = 1 << 4;
const TX_ABRT: u32 = 1 << 6;
const ACTIVITY: u32 = 1 << 8;
const STOP_DET: u32 = 1 << 9;
const START_DET: u32 = 1 << 10;
/// `IC_TX_ABRT_SOURCE`.
const ADDRESS_NOACK: u32 = 1 << 0;
const DATA_NOACK: u32 = 1 << 3;
const USER_ABORT: u32 = 1 << 16;

#[derive(Debug, Clone, Copy, Default)]
struct Fifo {
    held: [u16; DEPTH],
    first: usize,
    length: usize,
}

impl Fifo {
    fn push(&mut self, value: u16) {
        self.held[(self.first + self.length) % DEPTH] = value;
        self.length += 1;
    }

    fn front(&self) -> Option<u16> {
        (self.length > 0).then(|| self.held[self.first])
    }

    fn pop(&mut self) -> Option<u16> {
        let value = self.front()?;
        self.first = (self.first + 1) % DEPTH;
        self.length -= 1;
        Some(value)
    }
}

/// What the lines are doing, a stretch at a time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// A START, or a repeated one on a bus already taken.
    Start {
        repeated: bool,
    },
    /// Eight bits and the acknowledge: the address, or a command's data.
    Address,
    Data,
    Stop,
}

#[derive(Debug, Clone, Copy)]
struct Segment {
    kind: Kind,
    begin: u64,
    /// The nine bits of a byte, the first highest, the acknowledge lowest.
    bits: u16,
    /// Whether SDA was low as it began.
    low_before: bool,
    /// Whether the byte has been handed over.
    handed: bool,
    /// The command it carries out.
    command: u16,
}

#[derive(Debug, Clone)]
pub struct I2c {
    control: u32,
    target: u32,
    own: u32,
    /// `SS` high and low, then `FS` high and low.
    counts: [u32; 4],
    spike: u32,
    mask: u32,
    sticky: u32,
    receive_level: u32,
    send_level: u32,
    enabled: bool,
    hold: u32,
    setup: u32,
    dma: u32,
    abort: u32,
    commands: Fifo,
    received: Fifo,
    segment: Option<Segment>,
    /// The address and direction of the transfer the bus is taken for.
    taken: Option<(u8, bool)>,
    /// Whether SDA stays low between bytes.
    held_low: bool,
    /// The cycle the segment has been brought up to.
    at: u64,
    draws: bool,
    /// The cycle a transfer that is not drawn began, while it lasts.
    unseen_since: Option<u64>,
    /// Those that have ended, until they are taken.
    unseen: Vec<(u64, u64)>,
    pub bus: Bus,
}

impl Default for I2c {
    fn default() -> Self {
        Self {
            control: 0x65,
            target: 0x55,
            own: 0x55,
            counts: [0x28, 0x2F, 0x06, 0x0D],
            spike: 7,
            mask: 0x8FF,
            sticky: 0,
            receive_level: 0,
            send_level: 0,
            enabled: false,
            hold: 1,
            setup: 0x64,
            dma: 0,
            abort: 0,
            commands: Fifo::default(),
            received: Fifo::default(),
            segment: None,
            taken: None,
            held_low: false,
            at: 0,
            draws: false,
            unseen_since: None,
            unseen: Vec::new(),
            bus: Bus::default(),
        }
    }
}

impl I2c {
    /// Cycles SCL is low and then high for each bit.
    fn timing(&self) -> (u64, u64) {
        let fast = usize::from(self.control & SPEED != 1 << 1) * 2;
        let (high, low) = (self.counts[fast], self.counts[fast + 1]);
        (u64::from(low) + 1, u64::from(high) + u64::from(self.spike) + 7)
    }

    fn period(&self) -> u64 {
        let (low, high) = self.timing();
        low + high
    }

    /// Show the transfers on SDA and SCL, or stop showing them.
    pub fn draw(&mut self, on: bool, cycle: u64) {
        self.draws = on;
        self.at = cycle;
        self.follow_unseen(cycle);
    }

    /// Note whether, from `cycle`, the bus is taken for a transfer that the
    /// lines do not show.
    fn follow_unseen(&mut self, cycle: u64) {
        let unseen = !self.draws && (self.segment.is_some() || self.taken.is_some());
        match self.unseen_since {
            None if unseen => self.unseen_since = Some(cycle),
            Some(since) if !unseen => {
                self.unseen_since = None;
                if cycle > since {
                    self.unseen.push((since, cycle));
                }
            }
            _ => {}
        }
    }

    /// The stretches not drawn that have ended and have not been taken, and
    /// the cycle the one under way began.
    pub fn unseen(&self) -> (&[(u64, u64)], Option<u64>) {
        (&self.unseen, self.unseen_since)
    }

    pub fn take_unseen(&mut self) -> std::vec::Drain<'_, (u64, u64)> {
        self.unseen.drain(..)
    }

    /// Whether SDA and whether SCL are pulled low, for this end or the other.
    pub fn pulls(&self) -> (bool, bool) {
        if !self.draws {
            return (false, false);
        }
        let Some(segment) = self.segment else {
            // Between bytes SCL is kept low.
            return (self.held_low, self.taken.is_some());
        };
        let (low, high) = self.timing();
        let since = self.at.saturating_sub(segment.begin);
        match segment.kind {
            Kind::Start { repeated: false } => (since >= (low + high) / 4, false),
            Kind::Start { repeated: true } => {
                let sda =
                    if since < low / 2 { segment.low_before } else { since >= low + high / 2 };
                (sda, since < low)
            }
            Kind::Stop => {
                let sda = if since < low / 2 { segment.low_before } else { since < low + high / 2 };
                (sda, since < low)
            }
            Kind::Address | Kind::Data => {
                let (bit, within) = (since / (low + high), since % (low + high));
                let low_at = |bit: u64| segment.bits >> (8 - bit.min(8)) & 1 == 0;
                let sda = match (within < low / 2, bit) {
                    (true, 0) => segment.low_before,
                    (true, _) => low_at(bit - 1),
                    (false, _) => low_at(bit),
                };
                (sda, within < low)
            }
        }
    }

    #[inline]
    pub fn next_event(&self) -> u64 {
        let Some(segment) = self.segment else { return u64::MAX };
        let (low, high) = self.timing();
        let period = low + high;
        let since = self.at.saturating_sub(segment.begin);
        let byte = matches!(segment.kind, Kind::Address | Kind::Data);
        let end = if byte { 9 * period } else { period };
        let mut next = end;
        if byte && !segment.handed {
            next = 8 * period;
        }
        if self.draws {
            let edges = match segment.kind {
                Kind::Start { repeated: false } => [period / 4, end, end],
                Kind::Start { repeated: true } | Kind::Stop => [low / 2, low, low + high / 2],
                Kind::Address | Kind::Data => {
                    let bit = since / period * period;
                    [bit + low / 2, bit + low, bit + period]
                }
            };
            for edge in edges {
                if edge > since {
                    next = next.min(edge);
                }
            }
        }
        segment.begin + next
    }

    fn begin(&mut self, kind: Kind, at: u64, bits: u16, command: u16) {
        let low_before = self.segment.map_or(self.held_low, |s| match s.kind {
            Kind::Start { .. } => true,
            Kind::Address | Kind::Data => s.bits & 1 == 0,
            Kind::Stop => false,
        });
        self.segment = Some(Segment { kind, begin: at, bits, low_before, handed: false, command });
    }

    /// Start on the next command, if there is one and the lines are free.
    fn next_command(&mut self, at: u64) {
        let Some(command) = self.commands.front() else { return };
        if !self.enabled || self.segment.is_some() {
            return;
        }
        let transfer = (self.target as u8 & 0x7F, command & READ != 0);
        match self.taken {
            None => self.begin(Kind::Start { repeated: false }, at, 0, 0),
            Some(taken) if taken != transfer || command & RESTART != 0 => {
                self.taken = None;
                self.begin(Kind::Start { repeated: true }, at, 0, 0);
            }
            Some(_) => self.send_data(at),
        }
    }

    fn send_data(&mut self, at: u64) {
        let Some(command) = self.commands.pop() else { return };
        let Some((address, reading)) = self.taken else { return };
        let bits = if reading {
            // The master acknowledges all but the last byte it wants.
            let byte = self.bus.read(address, seconds(at));
            u16::from(byte) << 1 | u16::from(command & STOP != 0)
        } else {
            (command & 0xFF) << 1 | 1
        };
        self.begin(Kind::Data, at, bits, command);
    }

    fn give_up(&mut self, reason: u32) {
        self.abort |= reason;
        self.sticky |= TX_ABRT;
        self.commands = Fifo::default();
    }

    /// Do what is due by `cycle`. `up` says whether SDA and SCL are high where
    /// nothing pulls them.
    pub fn advance(&mut self, cycle: u64, up: bool) {
        self.go_on(cycle, up);
        self.follow_unseen(cycle);
    }

    fn go_on(&mut self, cycle: u64, up: bool) {
        self.at = cycle;
        let Some(segment) = self.segment else { return };
        let period = self.period();
        let since = cycle.saturating_sub(segment.begin);
        match segment.kind {
            Kind::Start { .. } if since >= period => {
                let Some(command) = self.commands.front() else {
                    self.segment = None;
                    return;
                };
                if segment.kind == (Kind::Start { repeated: false }) {
                    self.bus.set_floating(!self.bus.has_pull_ups() && !up);
                }
                let (address, reading) = (self.target as u8 & 0x7F, command & READ != 0);
                self.taken = Some((address, reading));
                self.sticky |= START_DET;
                let byte = u16::from(address) << 1 | u16::from(reading);
                self.begin(Kind::Address, cycle, byte << 1 | 1, 0);
            }
            Kind::Address | Kind::Data if !segment.handed && since >= 8 * period => {
                let Some((address, reading)) = self.taken else { return };
                let ack = match segment.kind {
                    Kind::Address => {
                        self.bus.start(address, seconds(cycle));
                        self.bus.answers(address)
                    }
                    _ if reading => segment.bits & 1 == 0,
                    _ => self.bus.write(address, (segment.bits >> 1) as u8, seconds(cycle)),
                };
                if let Some(segment) = self.segment.as_mut() {
                    segment.handed = true;
                    segment.bits = segment.bits & !1 | u16::from(!ack);
                }
            }
            Kind::Address | Kind::Data if since >= 9 * period => {
                let reading = self.taken.is_some_and(|t| t.1);
                let refused = segment.bits & 1 != 0;
                self.held_low = !refused;
                if refused && (segment.kind == Kind::Address || !reading) {
                    let reason =
                        if segment.kind == Kind::Address { ADDRESS_NOACK } else { DATA_NOACK };
                    self.give_up(reason);
                    self.begin(Kind::Stop, cycle, 0, 0);
                    return;
                }
                if segment.kind == Kind::Address {
                    self.segment = None;
                    self.send_data(cycle);
                    return;
                }
                if reading {
                    if self.received.length < DEPTH {
                        self.received.push(segment.bits >> 1);
                    } else {
                        self.sticky |= RX_OVER;
                    }
                }
                if segment.command & STOP != 0 {
                    self.begin(Kind::Stop, cycle, 0, 0);
                } else {
                    self.segment = None;
                    self.next_command(cycle);
                }
            }
            Kind::Stop if since >= period => {
                self.segment = None;
                self.taken = None;
                self.held_low = false;
                self.sticky |= STOP_DET;
                self.next_command(cycle);
            }
            _ => {}
        }
    }

    /// `IC_RAW_INTR_STAT`.
    fn raised(&self) -> u32 {
        let mut raised = self.sticky;
        if self.received.length > self.receive_level as usize {
            raised |= RX_FULL;
        }
        // With `TX_EMPTY_CTRL`, only once the last command is done too.
        let sending = self
            .segment
            .is_some_and(|s| matches!(s.kind, Kind::Start { .. } | Kind::Address | Kind::Data));
        if self.enabled
            && self.commands.length <= self.send_level as usize
            && !(self.control & TX_EMPTY_CTRL != 0 && sending)
        {
            raised |= TX_EMPTY;
        }
        raised
    }

    pub fn interrupting(&self) -> bool {
        self.raised() & self.mask != 0
    }

    fn status(&self) -> u32 {
        let active = self.segment.is_some() || self.taken.is_some();
        u32::from(active)
            | u32::from(self.commands.length < DEPTH) << 1
            | u32::from(self.commands.length == 0) << 2
            | u32::from(self.received.length > 0) << 3
            | u32::from(self.received.length >= DEPTH) << 4
            | u32::from(active) << 5
    }

    fn clear(&mut self, bits: u32) -> u32 {
        let was = u32::from(self.sticky & bits != 0);
        self.sticky &= !bits;
        if bits & TX_ABRT != 0 {
            self.abort = 0;
        }
        was
    }

    /// Read a register. Reading `IC_DATA_CMD` takes a byte, and the `IC_CLR`
    /// registers clear what they name.
    pub fn read(&mut self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            0x00 => self.control,
            0x04 => self.target,
            0x08 => self.own,
            0x10 => match self.received.pop() {
                Some(byte) => byte.into(),
                None => {
                    self.sticky |= RX_UNDER;
                    0
                }
            },
            0x14 | 0x18 | 0x1C | 0x20 => self.counts[(offset as usize - 0x14) / 4],
            0x2C => self.raised() & self.mask,
            0x30 => self.mask,
            0x34 => self.raised(),
            0x38 => self.receive_level,
            0x3C => self.send_level,
            0x40 => self.clear(!0),
            0x44 => self.clear(RX_UNDER),
            0x48 => self.clear(RX_OVER),
            0x4C => self.clear(TX_OVER),
            0x54 => self.clear(TX_ABRT),
            0x5C => self.clear(ACTIVITY),
            0x60 => self.clear(STOP_DET),
            0x64 => self.clear(START_DET),
            0x50 | 0x58 | 0x68 | 0xA8 => 0,
            0x6C => self.enabled.into(),
            0x70 => self.status(),
            0x74 => self.commands.length as u32,
            0x78 => self.received.length as u32,
            0x7C => self.hold,
            0x80 => self.abort,
            0x88 => self.dma,
            0x94 => self.setup,
            0x9C => self.enabled.into(),
            0xA0 => self.spike,
            0xF4 => 0,
            0xF8 => 0x3230_312A,
            0xFC => 0x4457_0140,
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, offset: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        self.take(offset, value, cycle)?;
        self.follow_unseen(cycle);
        Ok(())
    }

    fn take(&mut self, offset: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        match offset {
            // A slave, or a 10-bit address, is not simulated.
            0x00 if value & MASTER == 0 || value & MASTER_10BIT != 0 => return Err(BusFault),
            0x00 => self.control = value & 0x3FF,
            0x04 => self.target = value & 0xFFF,
            0x08 => self.own = value & 0x3FF,
            // Nothing is taken while an abort waits to be cleared.
            0x10 if !self.enabled || self.sticky & TX_ABRT != 0 => {}
            0x10 if self.commands.length >= DEPTH => self.sticky |= TX_OVER,
            0x10 => {
                self.commands.push(value as u16 & 0x7FF);
                // With a byte under way, this waits its turn.
                if self.segment.is_none() {
                    self.at = cycle;
                }
                self.next_command(cycle);
            }
            0x14 | 0x18 | 0x1C | 0x20 => self.counts[(offset as usize - 0x14) / 4] = value & 0xFFFF,
            0x30 => self.mask = value & 0x1FFF,
            0x38 => self.receive_level = value & 0xFF,
            0x3C => self.send_level = value & 0xFF,
            0x6C => {
                self.enabled = value & 1 != 0;
                if !self.enabled {
                    self.commands = Fifo::default();
                    self.received = Fifo::default();
                    self.segment = None;
                    self.taken = None;
                    self.held_low = false;
                } else if value & 2 != 0 && self.taken.is_some() {
                    self.give_up(USER_ABORT);
                    self.begin(Kind::Stop, cycle, 0, 0);
                }
            }
            0x7C => self.hold = value & 0x00FF_FFFF,
            0x88 => self.dma = value & 3,
            0x8C | 0x90 | 0x98 => {}
            0x94 => self.setup = value & 0xFF,
            0xA0 => self.spike = value & 0xFF,
            _ => return Err(BusFault),
        }
        Ok(())
    }
}

fn seconds(cycle: u64) -> f64 {
    cycle as f64 / super::FREQUENCY
}
