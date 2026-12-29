//! The TWI — the AVR's I2C — as the master of a bus of I2C devices.
//!
//! The devices are the ones the netlist found wired to this chip's SDA and
//! SCL (`i2c::Bus`), and each byte is handed to them whole, at the instant
//! its bits are over (see `i2c` for why they do not listen on the wires).
//! An address nobody has goes unanswered, as on a bus with nothing on it: with
//! the pull-ups holding SDA high, the address and every data byte after it are
//! NACKed, and a byte clocked in reads as all ones. The master's state machine
//! is modelled far enough to give the answers in the status codes of the
//! datasheet's tables, at the time they would come, so that the Arduino `Wire`
//! library — interrupt-driven, waiting on TWINT — sees what it would on a
//! board.
//!
//! When something looks at SDA and SCL, the transfer is drawn on them as well:
//! open-drain edges at the rate TWBR and TWPS set, with the device's
//! acknowledge and the bytes it sends pulled by the chip's pins on its behalf.
//! Each START, STOP and byte takes its whole SCL periods either way, and the
//! edges inside them keep the set-up and hold times of the datasheet's table
//! 28-7 up to 400 kHz, with a program that answers TWINT by interrupt, as
//! `Wire` does:
//!
//! - a bit: SDA changes as its period starts, a quarter period after SCL fell;
//!   SCL is let go a quarter period and a cycle in, which makes it low for the
//!   longer half, and pulled low at three quarters;
//! - after the acknowledge, SDA is let go as the byte ends, SCL staying low for
//!   as long as TWINT is set;
//! - START: SDA falls at a quarter period and SCL at three quarters; after a
//!   STOP asked for with it, half a period later, leaving the bus free long
//!   enough. A repeated one lets SCL go an eighth in, SDA falls at three fifths
//!   and SCL at its end;
//! - STOP: SDA is pulled low, SCL let go at a quarter and SDA at three
//!   quarters.
//!
//! With another chip on the lines (`Bus::is_shared`) nothing is handed over
//! whole. The master lets SDA go for the acknowledge and for the bits it reads
//! and takes them off the line, and waits while SCL is held low; the modules on
//! the bus and this unit as a slave (`twi_slave`) hear the edges and answer on
//! the lines, [`ANSWERS_AFTER`] cycles behind them.
//!
//! Not modelled: arbitration and how long the lines take to rise.

use super::twi_slave::{Raise, Set, Slave};
use crate::i2c::Bus;
use crate::i2c::wire::Listener;

/// Cycles from an edge on the lines to the answer to it: the input's
/// synchroniser and spike filter.
pub const ANSWERS_AFTER: u64 = 4;

/// Cycles a slave that stretched the clock holds it on after moving SDA: the
/// data set-up time, tSU;DAT, of the datasheet's table 28-7 ("2-wire Serial Bus
/// Requirements"), 250 ns up to 100 kHz and 100 ns above. The longer of the two,
/// at the chip's fastest clock, 20 MHz; a slower clock only gives more.
const DATA_SET_UP: u64 = 5;

/// Cycles the master waits for SCL before that is worth saying: 25 ms at
/// 16 MHz, what SMBus takes for a bus that is stuck.
const STUCK_AFTER: u64 = 400_000;

/// TWCR's bits.
pub const TWINT: u8 = 1 << 7;
const TWEA: u8 = 1 << 6;
const TWSTA: u8 = 1 << 5;
const TWSTO: u8 = 1 << 4;
const TWWC: u8 = 1 << 3;
pub const TWEN: u8 = 1 << 2;
const TWIE: u8 = 1 << 0;

// Status codes, TWSR's top five bits, from the master tables of the datasheet.
const START: u8 = 0x08;
const REPEATED_START: u8 = 0x10;
const SLA_W_ACK: u8 = 0x18;
const SLA_W_NACK: u8 = 0x20;
const DATA_ACK: u8 = 0x28;
const DATA_NACK: u8 = 0x30;
const SLA_R_ACK: u8 = 0x40;
const SLA_R_NACK: u8 = 0x48;
const DATA_IN_ACK: u8 = 0x50;
const DATA_IN_NACK: u8 = 0x58;
const NO_INFO: u8 = 0xF8;

/// SDA and SCL: which of them the bus has pulled low, by the master or by the
/// device it talks to.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Lines {
    pub sda: bool,
    pub scl: bool,
}

const fn pulled(sda: bool, scl: bool) -> Lines {
    Lines { sda, scl }
}

/// Where the master stands on the bus.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    /// Not holding the bus.
    Idle,
    /// Holding it after a START: the next byte is an address.
    Address,
    /// After SLA+W: bytes go out.
    Transmit,
    /// After SLA+R: bytes come in.
    Receive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action {
    /// `after_stop`: with TWSTO set too, a STOP goes first.
    Start {
        repeated: bool,
        after_stop: bool,
    },
    Stop,
    Byte,
}

#[derive(Debug, Clone)]
pub struct Twi {
    /// TWBR.
    pub bit_rate: u8,
    /// TWSR's TWPS bits.
    prescaler: u8,
    /// TWSR's status bits.
    status: u8,
    /// TWDR.
    pub data: u8,
    /// TWCR, every bit as it reads.
    control: u8,
    phase: Phase,
    /// What the bus is doing, and the cycle it is done.
    action: Option<(Action, u64)>,
    /// The cycle the action began, and its SCL period: TWBR written while it
    /// runs waits for the next one, so the edges stay where the end is.
    began: u64,
    period: u64,
    /// Whether SDA and SCL show the transfer.
    drawn: bool,
    /// The cycle a transfer that they do not show began, while it lasts.
    unseen_since: Option<u64>,
    /// Those that have ended, until they are taken.
    unseen: Vec<(u64, u64)>,
    /// The next change on them in the action under way, counted from its start.
    change: u8,
    /// What is pulled low, kept up between actions whether drawn or not.
    low: Lines,
    /// The devices on the bus.
    pub bus: Bus,
    /// The address that acknowledged the last SLA, until the next START or
    /// STOP lets it go.
    selected: Option<u8>,
    /// SDA and SCL as last seen high or not, on a shared bus.
    lines: (bool, bool),
    /// SDA over the nine clocks of the byte under way, as sampled.
    heard: u16,
    /// Waiting for SCL, which somebody else holds low.
    stalled: bool,
    slave: Slave,
    /// The modules of a shared bus, listening to it.
    modules: Listener,
    /// What the slave and the modules pull low, and the cycle a change of it
    /// is due at, with what TWINT goes up for then.
    answer: Lines,
    answer_due: u64,
    raise: Option<Raise>,
    /// When the SCL this stretched is let go, SDA having moved first.
    clock_due: u64,
    /// When the wait for SCL has gone on for too long.
    stuck_due: u64,
}

/// What [`Twi::event`] found that the board would not say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trouble {
    /// Nobody answered an address.
    Unanswered,
    /// SCL has been held low for [`STUCK_AFTER`] with the master waiting.
    Stuck,
}

impl Twi {
    pub fn new() -> Self {
        Self {
            bit_rate: 0,
            prescaler: 0,
            status: NO_INFO,
            data: 0xFF,
            control: 0,
            phase: Phase::Idle,
            action: None,
            began: 0,
            period: 0,
            drawn: false,
            unseen_since: None,
            unseen: Vec::new(),
            change: 0,
            low: Lines::default(),
            bus: Bus::default(),
            selected: None,
            lines: (true, true),
            heard: 0,
            stalled: false,
            slave: Slave::default(),
            modules: Listener::default(),
            answer: Lines::default(),
            answer_due: u64::MAX,
            raise: None,
            clock_due: u64::MAX,
            stuck_due: u64::MAX,
        }
    }

    /// Whether the edges on a shared bus matter to it.
    pub fn hears(&self) -> bool {
        self.bus.is_shared() && (self.enabled() || !self.bus.targets.is_empty())
    }

    /// Whether what TWINT is up for came from another chip's master.
    pub fn addressed_interrupt(&self) -> bool {
        self.interrupt() && (0x60..=0xC8).contains(&self.status)
    }

    /// SDA and SCL of a shared bus are high or not from cycle `at`, `time`
    /// seconds into the run. `address` and `mask` are TWAR and TWAMR.
    pub fn see(&mut self, sda: bool, scl: bool, address: u8, mask: u8, at: u64, time: f64) {
        if !self.bus.is_shared() {
            return;
        }
        self.lines = (sda, scl);
        if self.stalled && scl {
            self.go_on(at);
        }
        if !self.bus.targets.is_empty() {
            // What goes unanswered is the master's to notice.
            self.modules.lines(scl, sda, &mut self.bus, time);
        }
        // Its own master's edges are not heard as another's.
        if !self.enabled() || self.phase != Phase::Idle || self.action.is_some() {
            self.slave.overhear(sda, scl);
        } else {
            let acknowledge = self.control & TWEA != 0;
            let set = Set { address, mask, acknowledge };
            self.raise = self.slave.lines(sda, scl, set).or(self.raise);
        }
        if self.answering() != self.answer || self.raise.is_some() {
            self.answer_due = self.answer_due.min(at + ANSWERS_AFTER);
        }
    }

    /// What the slave and the modules want pulled.
    fn answering(&self) -> Lines {
        pulled(self.slave.pulls_sda || self.modules.pulls(), self.slave.pulls_scl)
    }

    /// Put the slave's and the modules' answer on the lines, at cycle `now`.
    /// Where that moves SDA and lets SCL go, SDA goes first: the two changing at
    /// once reads as a START on lines with resistors, where SCL rises first.
    fn give(&mut self, now: u64) {
        let mut next = self.answering();
        if self.answer.scl && !next.scl {
            if self.clock_due == u64::MAX && next.sda != self.answer.sda {
                self.clock_due = now + DATA_SET_UP;
            }
            next.scl = self.clock_due != u64::MAX && now < self.clock_due;
        }
        if !next.scl {
            self.clock_due = u64::MAX;
        }
        self.answer = next;
    }

    fn answer_now(&mut self, now: u64) {
        self.give(now);
        self.answer_due = u64::MAX;
        if let Some(raise) = self.raise.take() {
            self.status = raise.status;
            if let Some(data) = raise.data {
                self.data = data;
            }
            self.control |= TWINT;
        }
    }

    /// SCL was let go of at last, at `now`: the action goes on a quarter of a
    /// period later, everything after that much behind.
    fn go_on(&mut self, now: u64) {
        self.stalled = false;
        self.stuck_due = u64::MAX;
        let Some((next, _)) = self.next_change() else { return };
        let late = (now + self.period / 4).saturating_sub(next);
        self.began += late;
        if let Some((_, done)) = self.action.as_mut() {
            *done += late;
        }
    }

    pub fn status(&self) -> u8 {
        self.status | self.prescaler
    }

    /// Only the prescaler bits are written; the status is the hardware's.
    pub fn set_status(&mut self, v: u8) {
        self.prescaler = v & 3;
    }

    pub fn control(&self) -> u8 {
        self.control
    }

    /// Whether the TWI interrupt is asking to be served. Running the vector
    /// does not clear TWINT: the handler has to, by writing a one to it.
    pub fn interrupt(&self) -> bool {
        self.control & (TWINT | TWIE) == TWINT | TWIE
    }

    pub fn next_event(&self) -> u64 {
        let master = match self.action {
            Some((_, done)) if !self.stalled => {
                self.next_change().map_or(done, |(at, _)| at.min(done))
            }
            _ => u64::MAX,
        };
        master.min(self.answer_due).min(self.clock_due).min(self.stuck_due)
    }

    pub fn enabled(&self) -> bool {
        self.control & TWEN != 0
    }

    /// Whether SDA and SCL show the transfers: a shared bus has nothing else.
    pub fn drawn(&self) -> bool {
        self.drawn || self.bus.is_shared()
    }

    /// Note whether, from cycle `now`, the bus is held for a transfer that the
    /// lines do not show.
    fn follow_unseen(&mut self, now: u64) {
        let unseen = !self.drawn() && (self.phase != Phase::Idle || self.action.is_some());
        match self.unseen_since {
            None if unseen => self.unseen_since = Some(now),
            Some(since) if !unseen => {
                self.unseen_since = None;
                if now > since {
                    self.unseen.push((since, now));
                }
            }
            _ => {}
        }
    }

    /// The stretches, in cycles, of transfers not drawn that have ended and
    /// have not been taken.
    pub fn unseen(&self) -> &[(u64, u64)] {
        &self.unseen
    }

    pub fn take_unseen(&mut self) -> std::vec::Drain<'_, (u64, u64)> {
        self.unseen.drain(..)
    }

    /// The cycle the one under way began.
    pub fn unseen_since(&self) -> Option<u64> {
        self.unseen_since
    }

    /// Take over what `old` had not shown: its chip is reset at cycle `now`.
    pub fn keep_unseen(&mut self, old: &mut Twi, now: u64) {
        self.unseen = std::mem::take(&mut old.unseen);
        if let Some(since) = old.unseen_since.filter(|&since| now > since) {
            self.unseen.push((since, now));
        }
    }

    /// Show the transfers on SDA and SCL from cycle `now` on, or stop. Nothing
    /// else changes: what the program sees and what the devices get is the same.
    pub fn draw(&mut self, on: bool, now: u64) {
        self.switch_drawing(on, now);
        self.follow_unseen(now);
    }

    fn switch_drawing(&mut self, on: bool, now: u64) {
        let was = self.drawn();
        self.drawn = on;
        // On a shared bus they were on the lines already, and still are.
        if was && self.bus.is_shared() {
            return;
        }
        let Some((action, _)) = self.action else { return };
        self.change = 0;
        while let Some((at, low)) = self.change_of(action, self.change)
            && self.began + at <= now
        {
            self.low = low;
            self.change += 1;
        }
    }

    /// What the chip pulls low right now, for its master only while drawn.
    pub fn low(&self) -> Lines {
        let master = if self.drawn() { self.low } else { Lines::default() };
        pulled(master.sda || self.answer.sda, master.scl || self.answer.scl)
    }

    fn next_change(&self) -> Option<(u64, Lines)> {
        let (action, _) = self.action.filter(|_| self.drawn())?;
        let (at, low) = self.change_of(action, self.change)?;
        Some((self.began + at, low))
    }

    /// Whether SDA is low in bit `k` of a byte, the ninth being its acknowledge.
    fn sda_low(&self, k: u64) -> bool {
        let zero = |byte: u8| byte >> (7 - k) & 1 == 0;
        // On a shared bus whoever answers does it itself.
        let shared = self.bus.is_shared();
        match (self.phase, k) {
            (Phase::Receive, 8) => self.control & TWEA != 0,
            (Phase::Receive, _) | (_, 8) if shared => false,
            // What the device has ready, which it gives up when the byte is in.
            (Phase::Receive, _) => zero(self.selected.map_or(0xFF, |a| self.bus.peek(a))),
            (Phase::Address, 8) => self.bus.answers(self.data >> 1),
            (_, 8) => self.selected.is_some_and(|a| self.bus.answers(a)),
            _ => zero(self.data),
        }
    }

    /// The `n`th change on the lines in `action`: cycles from its start, and
    /// what is pulled low from then on. The module's documentation has the times.
    fn change_of(&self, action: Action, n: u8) -> Option<(u64, Lines)> {
        let t = self.period;
        let stop = [
            (0, pulled(true, true)),
            (t / 4, pulled(true, false)),
            (3 * t / 4, pulled(false, false)),
        ];
        let n = usize::from(n);
        match action {
            Action::Stop => stop.get(n).copied(),
            Action::Start { repeated: true, .. } => [
                (0, pulled(false, true)),
                (t / 8, pulled(false, false)),
                (3 * t / 5, pulled(true, false)),
                (t, pulled(true, true)),
            ]
            .get(n)
            .copied(),
            Action::Start { after_stop, .. } => {
                let first = if after_stop { stop.len() } else { 0 };
                if n < first {
                    return stop.get(n).copied();
                }
                let falls = if after_stop { t + t / 2 } else { t / 4 };
                [(falls, pulled(true, false)), (falls + t / 2, pulled(true, true))]
                    .get(n - first)
                    .copied()
            }
            Action::Byte if n < 27 => {
                let k = n as u64 / 3;
                let sda = self.sda_low(k);
                Some(match n % 3 {
                    0 => (k * t, pulled(sda, true)),
                    1 => (k * t + t / 4 + 1, pulled(sda, false)),
                    _ => (k * t + 3 * t / 4, pulled(sda, true)),
                })
            }
            Action::Byte => (n == 27).then_some((9 * t, pulled(false, true))),
        }
    }

    /// TWDR can be written only while TWINT is set, between two actions;
    /// at any other time the write is lost and TWWC says so.
    pub fn write_data(&mut self, v: u8) {
        if self.control & TWINT != 0 {
            self.data = v;
            self.control &= !TWWC;
        } else {
            self.control |= TWWC;
        }
    }

    /// One SCL period in CPU cycles: the datasheet's
    /// SCL = F_CPU / (16 + 2 · TWBR · 4^TWPS).
    fn bit_cycles(&self) -> u64 {
        16 + 2 * u64::from(self.bit_rate) * 4u64.pow(u32::from(self.prescaler))
    }

    /// A write to TWCR landing at `at`. Writing a one to TWINT clears it and
    /// sets the bus going on whatever TWSTA, TWSTO and TWDR ask for; a write
    /// with TWINT zero only changes the enables.
    pub fn write_control(&mut self, v: u8, at: u64) {
        self.take_control(v, at);
        self.follow_unseen(at);
    }

    fn take_control(&mut self, v: u8, at: u64) {
        let mut flags = self.control & (TWINT | TWWC);
        if v & TWINT != 0 {
            flags &= !TWINT;
        }
        self.control = (v & !(TWINT | TWWC | 0x02)) | flags;
        if v & TWEN == 0 {
            // Switched off: whatever was going on is abandoned, bus and all.
            self.slave.reset();
            self.raise = None;
            self.answer = pulled(self.modules.pulls(), false);
            self.answer_due = u64::MAX;
            self.clock_due = u64::MAX;
            self.stalled = false;
            self.stuck_due = u64::MAX;
            self.control &= !TWSTO;
            self.phase = Phase::Idle;
            self.action = None;
            self.low = Lines::default();
            self.selected = None;
            return;
        }
        if v & TWINT == 0 {
            return;
        }
        if self.slave.holds() || self.slave.addressed() {
            // TWSTO is how a slave gets itself off a bus gone wrong.
            if v & TWSTO != 0 {
                self.slave.reset();
            } else {
                self.slave.resume(self.data, v & TWEA != 0);
            }
            self.give(at);
        }
        let held = self.phase != Phase::Idle;
        if !held {
            // With no bus to let go of, TWSTO only puts the unit back to
            // unaddressed and clears itself.
            self.control &= !TWSTO;
        }
        // Timed as whole SCL periods: a START or a STOP as one, a byte as its
        // eight bits and the acknowledge. The silicon's conditions take a
        // fraction of a period more or less; a few microseconds either way in a
        // 100 kHz transfer.
        let (action, bits) = match (v & TWSTA != 0, self.control & TWSTO != 0) {
            // STOP then START is a fresh START, not a repeated one.
            (true, stop) => (
                Action::Start { repeated: held && !stop, after_stop: stop },
                if stop { 2 } else { 1 },
            ),
            (false, true) => (Action::Stop, 1),
            (false, false) if held => (Action::Byte, 9),
            // Not holding the bus and not asked to take it: nothing to do.
            (false, false) => {
                self.action = None;
                return;
            }
        };
        self.period = self.bit_cycles();
        self.action = Some((action, at + bits * self.period));
        self.began = at;
        self.change = 0;
        self.heard = 0;
        self.stalled = false;
        self.stuck_due = u64::MAX;
    }

    /// Now is [`Self::next_event`], `time` seconds into the run: a change on
    /// the lines, or the action under way finishing. What went wrong with it, if
    /// anything.
    pub fn event(&mut self, time: f64) -> Option<Trouble> {
        let now = self.next_event();
        let trouble = self.happen(now, time);
        self.follow_unseen(now);
        trouble
    }

    fn happen(&mut self, now: u64, time: f64) -> Option<Trouble> {
        if self.answer_due <= now {
            self.answer_now(now);
            return None;
        }
        if self.clock_due <= now {
            self.give(now);
            return None;
        }
        if self.stuck_due <= now {
            self.stuck_due = u64::MAX;
            return Some(Trouble::Stuck);
        }
        let (action, done) = self.action?;
        if let Some((at, low)) = self.next_change()
            && at <= now
        {
            // Every change made with SCL let go needs it to be high.
            if self.bus.is_shared() && !self.low.scl {
                let (sda, scl) = self.lines;
                if !scl {
                    self.stalled = true;
                    self.stuck_due = now + STUCK_AFTER;
                    return None;
                }
                // The end of a clock pulse is where its bit is taken.
                if action == Action::Byte && self.change % 3 == 2 {
                    self.heard = self.heard << 1 | u16::from(sda);
                }
            }
            self.low = low;
            self.change += 1;
        }
        if now < done {
            return None;
        }
        self.action = None;
        // Where the lines rest: a START leaves both low, a byte SCL.
        self.low = match action {
            Action::Start { .. } => pulled(true, true),
            Action::Byte => pulled(false, true),
            Action::Stop => pulled(false, false),
        };
        let mut unanswered = false;
        let shared = self.bus.is_shared();
        // On a shared bus, what the nine clocks read.
        let (byte, acknowledged) = ((self.heard >> 1) as u8, self.heard & 1 == 0);
        self.status = match action {
            Action::Start { repeated, .. } => {
                self.control &= !TWSTO;
                self.phase = Phase::Address;
                self.selected = None;
                if repeated { REPEATED_START } else { START }
            }
            // The one action that does not set TWINT: TWSTO clearing is how
            // the program knows the STOP is out.
            Action::Stop => {
                self.control &= !TWSTO;
                self.phase = Phase::Idle;
                self.selected = None;
                NO_INFO
            }
            Action::Byte => match self.phase {
                // The read/write bit decides which half of the master the
                // address leaves it in, answered or not.
                Phase::Address => {
                    let address = self.data >> 1;
                    let read = self.data & 1 != 0;
                    let ack = if shared { acknowledged } else { self.bus.answers(address) };
                    self.selected = ack.then_some(address);
                    if ack && !shared {
                        self.bus.start(address, time);
                    }
                    unanswered = !ack;
                    self.phase = if read { Phase::Receive } else { Phase::Transmit };
                    match (read, ack) {
                        (false, true) => SLA_W_ACK,
                        (false, false) => SLA_W_NACK,
                        (true, true) => SLA_R_ACK,
                        (true, false) => SLA_R_NACK,
                    }
                }
                Phase::Transmit if shared => {
                    if acknowledged {
                        DATA_ACK
                    } else {
                        DATA_NACK
                    }
                }
                Phase::Transmit => match self.selected {
                    Some(address) if self.bus.write(address, self.data, time) => DATA_ACK,
                    _ => DATA_NACK,
                },
                // Whoever was addressed drives SDA; with nobody, the pull-ups
                // make every bit a one.
                Phase::Receive => {
                    self.data = match self.selected {
                        _ if shared => byte,
                        Some(address) => self.bus.read(address, time),
                        None => 0xFF,
                    };
                    if self.control & TWEA != 0 { DATA_IN_ACK } else { DATA_IN_NACK }
                }
                Phase::Idle => return None,
            },
        };
        if action != Action::Stop {
            self.control |= TWINT;
        }
        unanswered.then_some(Trouble::Unanswered)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::i2c::{LcdModule, Target};

    /// Write TWCR at `at`, then let the bus finish: the cycle it finished, and
    /// TWSR and TWCR then.
    fn step(twi: &mut Twi, control: u8, at: u64) -> (u64, u8, u8) {
        twi.write_control(control, at);
        let mut done = twi.next_event();
        assert_ne!(done, u64::MAX, "nothing started");
        while twi.next_event() != u64::MAX {
            done = twi.next_event();
            twi.event(0.0);
        }
        (done, twi.status() & 0xF8, twi.control())
    }

    /// What `Wire.endTransmission()` and then `Wire.requestFrom()` put the
    /// unit through with nobody on the bus, at the 100 kHz `Wire` sets up:
    /// TWBR = (16 MHz / 100 kHz - 16) / 2 = 72, so 160 cycles a bit.
    #[test]
    fn every_address_goes_unanswered_on_an_empty_bus() {
        let mut twi = Twi::new();
        twi.bit_rate = 72;
        twi.write_control(TWEN | TWIE | TWEA, 0);
        assert_eq!(twi.next_event(), u64::MAX, "enabling it does nothing on the bus");
        assert_eq!(twi.status(), NO_INFO);

        let go = TWINT | TWEA | TWEN | TWIE;
        // START: one bit time, then TWINT.
        let (at, status, control) = step(&mut twi, go | TWSTA, 100);
        assert_eq!((at, status), (100 + 160, START));
        assert_ne!(control & TWINT, 0);
        assert!(twi.interrupt());
        // SLA+W for 0x27: eight bits and the acknowledge nobody gives.
        twi.write_data(0x27 << 1);
        assert_eq!(twi.control() & TWWC, 0);
        let (at, status, _) = step(&mut twi, go, 300);
        assert_eq!((at, status), (300 + 9 * 160, SLA_W_NACK));
        // A data byte after that is not acknowledged either.
        let (at, status, _) = step(&mut twi, go, 2000);
        assert_eq!((at, status), (2000 + 9 * 160, DATA_NACK));
        // A repeated START, then SLA+R: NACK again.
        let (_, status, _) = step(&mut twi, go | TWSTA, 4000);
        assert_eq!(status, REPEATED_START);
        twi.write_data(0x27 << 1 | 1);
        let (_, status, _) = step(&mut twi, go, 5000);
        assert_eq!(status, SLA_R_NACK);
        // STOP: TWSTO clears after a bit time, and TWINT stays down.
        twi.write_control(TWEN | TWIE | TWEA | TWINT | TWSTO, 7000);
        assert_eq!(twi.control() & (TWINT | TWSTO), TWSTO);
        assert!(!twi.interrupt());
        assert_eq!(twi.next_event(), 7000 + 160);
        twi.event(0.0);
        assert_eq!(twi.control() & (TWINT | TWSTO), 0);
        assert_eq!(twi.status(), NO_INFO);
        // And the next START is a first one again.
        let (_, status, _) = step(&mut twi, go | TWSTA, 8000);
        assert_eq!(status, START);
    }

    #[test]
    fn a_byte_clocked_in_reads_the_pull_ups() {
        let mut twi = Twi::new();
        twi.bit_rate = 72;
        let go = TWINT | TWEN;
        step(&mut twi, go | TWSTA, 0);
        twi.write_data(0x50 << 1 | 1);
        step(&mut twi, go, 1000);
        let (_, status, _) = step(&mut twi, go | TWEA, 3000);
        assert_eq!((status, twi.data), (DATA_IN_ACK, 0xFF));
        let (_, status, _) = step(&mut twi, go, 5000);
        assert_eq!((status, twi.data), (DATA_IN_NACK, 0xFF));
    }

    #[test]
    fn the_bit_time_follows_twbr_and_the_prescaler() {
        // 16 + 2 · 2 · 4² = 80 cycles: 200 kHz at 16 MHz.
        let mut twi = Twi::new();
        twi.bit_rate = 2;
        twi.set_status(2);
        assert_eq!(twi.status(), NO_INFO | 2);
        let (at, _, _) = step(&mut twi, TWINT | TWEN | TWSTA, 10);
        assert_eq!(at, 10 + 80);
        // STOP and START together: a STOP, then a START that is not repeated.
        twi.write_data(0x10);
        step(&mut twi, TWINT | TWEN, 100);
        let (at, status, control) = step(&mut twi, TWINT | TWEN | TWSTA | TWSTO, 1000);
        assert_eq!((at, status), (1000 + 2 * 80, START));
        assert_eq!(control & TWSTO, 0);
    }

    #[test]
    fn a_new_bit_rate_waits_for_the_next_action() {
        let byte = |then: u8| {
            let mut twi = Twi::new();
            twi.bit_rate = 72;
            twi.draw(true, 0);
            step(&mut twi, TWINT | TWEN | TWSTA, 100);
            twi.write_data(0xA5);
            twi.write_control(TWINT | TWEN, 1000);
            let mut changes = Vec::new();
            while twi.next_event() != u64::MAX {
                changes.push((twi.next_event(), twi.low()));
                twi.event(0.0);
                twi.bit_rate = then;
            }
            changes
        };
        assert_eq!(byte(0), byte(72));
        assert_eq!(byte(255), byte(72));
    }

    #[test]
    fn twdr_is_written_only_between_actions() {
        let mut twi = Twi::new();
        twi.bit_rate = 72;
        twi.write_control(TWINT | TWEN | TWSTA, 0);
        twi.write_data(0x42);
        assert_ne!(twi.control() & TWWC, 0, "a START is under way");
        assert_eq!(twi.data, 0xFF);
        twi.event(0.0);
        twi.write_data(0x42);
        assert_eq!((twi.data, twi.control() & TWWC), (0x42, 0));
    }

    #[test]
    fn switching_it_off_abandons_the_bus() {
        let mut twi = Twi::new();
        twi.bit_rate = 72;
        twi.write_control(TWINT | TWEN | TWSTA, 0);
        twi.write_control(0, 50);
        assert_eq!(twi.next_event(), u64::MAX);
        // Back on, a START is a first one: the bus was let go.
        let (_, status, _) = step(&mut twi, TWINT | TWEN | TWSTA, 100);
        assert_eq!(status, START);
    }

    /// A backpack at 0x27 on the bus: its address and its data are
    /// acknowledged, with the codes of the master transmitter and receiver
    /// tables, and the byte written is what its port then reads back.
    #[test]
    fn a_device_at_the_address_acknowledges_and_takes_the_byte() {
        let mut twi = Twi::new();
        twi.bit_rate = 72;
        twi.bus.targets.push(Target::Lcd(LcdModule::new("LCD1", 0x27)));
        let go = TWINT | TWEN | TWEA;
        step(&mut twi, go | TWSTA, 0);
        twi.write_data(0x27 << 1);
        let (_, status, _) = step(&mut twi, go, 1000);
        assert_eq!(status, SLA_W_ACK);
        twi.write_data(0b1010_0000);
        let (_, status, _) = step(&mut twi, go, 3000);
        assert_eq!(status, DATA_ACK);
        // A repeated START and SLA+R: acknowledged, and the port reads what
        // was written, P7–P4 being weak ones nothing pulls down but where
        // written low.
        step(&mut twi, go | TWSTA, 5000);
        twi.write_data(0x27 << 1 | 1);
        let (_, status, _) = step(&mut twi, go, 6000);
        assert_eq!(status, SLA_R_ACK);
        let (_, status, _) = step(&mut twi, TWINT | TWEN, 8000);
        assert_eq!((status, twi.data), (DATA_IN_NACK, 0b1010_0000));
    }

    #[test]
    fn another_address_on_a_bus_with_a_device_goes_unanswered() {
        let mut twi = Twi::new();
        twi.bit_rate = 72;
        twi.bus.targets.push(Target::Lcd(LcdModule::new("LCD1", 0x27)));
        let go = TWINT | TWEN;
        step(&mut twi, go | TWSTA, 0);
        twi.write_data(0x3F << 1);
        twi.write_control(go, 1000);
        assert_eq!(twi.event(0.0), Some(Trouble::Unanswered), "nobody is at 0x3F");
        assert_eq!(twi.status() & 0xF8, SLA_W_NACK);
        // The data that follows is not acknowledged, and reaches nobody.
        let (_, status, _) = step(&mut twi, go, 3000);
        assert_eq!(status, DATA_NACK);
        let lcd = twi.bus.targets[0].as_lcd().unwrap();
        assert_eq!(lcd.version(), 0, "the module at 0x27 was never written");
    }

    /// Let the bus do what `control` asks at `at`, and every change it makes to
    /// the lines, then the cycle it finished.
    fn traced(twi: &mut Twi, control: u8, at: u64, lines: &mut Vec<(u64, Lines)>) -> u64 {
        twi.write_control(control, at);
        let mut done = at;
        while twi.next_event() != u64::MAX {
            done = twi.next_event();
            twi.event(0.0);
            if lines.last().is_none_or(|&(_, low)| low != twi.low()) {
                lines.push((done, twi.low()));
            }
        }
        done
    }

    /// When each step of an exchange finished, with its status.
    type Seen = Vec<(u64, u8)>;

    /// START, SLA+W for an LCD, a data byte, repeated START, SLA+R, a byte read
    /// and NACKed, STOP and another START: the cycle each step finished with its
    /// status, and the changes on the lines.
    fn exchange(twbr: u8, twps: u8, draw: bool) -> (Seen, Vec<(u64, Lines)>) {
        let mut twi = Twi::new();
        twi.bit_rate = twbr;
        twi.prescaler = twps;
        twi.bus.targets.push(Target::Lcd(LcdModule::new("LCD1", 0x27)));
        twi.draw(draw, 0);
        let go = TWINT | TWEN;
        let script = [
            (go | TWSTA, None),
            (go, Some(0x27 << 1)),
            (go, Some(0b1010_0101)),
            (go | TWSTA, None),
            (go, Some(0x27 << 1 | 1)),
            (go, None),
            (go | TWSTO | TWSTA, None),
        ];
        let (mut finished, mut lines, mut at) = (Vec::new(), Vec::new(), 100);
        for (control, data) in script {
            if let Some(data) = data {
                twi.write_data(data);
            }
            let done = traced(&mut twi, control, at, &mut lines);
            finished.push((done, twi.status() & 0xF8));
            // As soon as a program answers TWINT by interrupt.
            at = done + 40;
        }
        finished.push((u64::from(twi.data), 0));
        (finished, lines)
    }

    #[test]
    fn what_is_not_drawn_is_noted_from_its_start_to_its_stop() {
        let mut twi = Twi::new();
        twi.bit_rate = 72;
        let go = TWINT | TWEN;
        let (started, ..) = step(&mut twi, go | TWSTA, 100);
        twi.write_data(0x27 << 1);
        let (sent, ..) = step(&mut twi, go, started + 40);
        // Between two bytes the bus is held: the lines are not at rest there.
        assert_eq!((twi.unseen(), twi.unseen_since()), (&[][..], Some(100)));
        let (stopped, ..) = step(&mut twi, go | TWSTO, sent + 40);
        assert_eq!((twi.unseen(), twi.unseen_since()), (&[(100, stopped)][..], None));

        twi.take_unseen();
        twi.draw(true, stopped);
        let (started, ..) = step(&mut twi, go | TWSTA, stopped + 100);
        step(&mut twi, go | TWSTO, started + 40);
        assert_eq!((twi.unseen(), twi.unseen_since()), (&[][..], None));
    }

    /// What a decoder reads off the two lines: `S`, `P`, and each byte with
    /// its acknowledge.
    fn decode(lines: &[(u64, Lines)]) -> Vec<String> {
        let (mut heard, mut bits) = (Vec::new(), Vec::new());
        let mut was = Lines::default();
        for &(_, low) in lines {
            if !low.scl && !was.scl && low.sda != was.sda {
                bits.clear();
                heard.push(if low.sda { "S" } else { "P" }.to_string());
            } else if was.scl && !low.scl {
                bits.push(u16::from(!low.sda));
                if bits.len() == 9 {
                    let byte = bits.iter().take(8).fold(0, |byte, bit| byte << 1 | bit);
                    heard.push(format!("{byte:02X}{}", if bits[8] == 0 { '+' } else { '-' }));
                    bits.clear();
                }
            }
            was = low;
        }
        heard
    }

    #[test]
    fn a_transfer_drawn_on_the_lines_reads_back_and_takes_the_same_time() {
        for (twbr, twps) in [(72, 0), (12, 0), (2, 0), (0, 0), (18, 1), (255, 3)] {
            let (seen, none) = exchange(twbr, twps, false);
            assert!(none.iter().all(|&(_, low)| low == Lines::default()), "nothing drawn");
            let (drawn, lines) = exchange(twbr, twps, true);
            assert_eq!(seen, drawn, "TWBR {twbr}, TWPS {twps}: what the program sees");
            let read = format!("{:02X}-", drawn.last().unwrap().0);
            assert_eq!(decode(&lines), ["S", "4E+", "A5+", "S", "4F+", &read, "P", "S"]);
            assert!(lines.is_sorted_by(|a, b| a.0 < b.0), "one change at a time");
        }
    }

    /// The datasheet's table 28-7 at 16 MHz, in cycles, at the two speeds
    /// `Wire` is run at.
    #[test]
    fn the_edges_keep_the_set_up_and_hold_times() {
        // (TWBR, tHD;STA, tLOW, tHIGH, tSU;STA, tSU;DAT, tSU;STO, tBUF) in µs.
        for (twbr, hold, low, high, again, data, stop, free) in
            [(72, 4.0, 4.7, 4.0, 4.7, 0.25, 4.0, 4.7), (12, 0.6, 1.3, 0.6, 0.6, 0.1, 0.6, 1.3)]
        {
            let (_, lines) = exchange(twbr, 0, true);
            let (mut was, mut scl_at, mut sda_at, mut stopped) = (Lines::default(), 0, 0, None);
            let mut started = None;
            for (at, now) in lines {
                let since = |then: u64| (at - then) as f64 / 16.0;
                if now.scl != was.scl {
                    if now.scl {
                        if let Some(start) = started.take() {
                            assert!(since(start) >= hold, "tHD;STA {}", since(start));
                        } else {
                            assert!(since(scl_at) >= high, "tHIGH {}", since(scl_at));
                        }
                    } else {
                        assert!(since(scl_at) >= low, "tLOW {}", since(scl_at));
                        assert!(since(sda_at) >= data, "tSU;DAT {}", since(sda_at));
                    }
                    scl_at = at;
                }
                if now.sda != was.sda {
                    assert_eq!(now.scl, was.scl, "one line at a time");
                    if !now.scl && now.sda {
                        // A START, repeated or after a STOP.
                        match stopped.take() {
                            Some(stop) => assert!(since(stop) >= free, "tBUF {}", since(stop)),
                            None if scl_at > 0 => {
                                assert!(since(scl_at) >= again, "tSU;STA {}", since(scl_at));
                            }
                            None => {}
                        }
                        started = Some(at);
                    } else if !now.scl {
                        assert!(since(scl_at) >= stop, "tSU;STO {}", since(scl_at));
                        stopped = Some(at);
                    }
                    sda_at = at;
                }
                was = now;
            }
        }
    }

    /// The lines another chip's master holds, with what `twi` pulls: it hears
    /// them until it has no more to do, from cycle `at` on.
    fn heard(twi: &mut Twi, (sda, scl): (bool, bool), at: u64) -> u64 {
        let mut now = at;
        loop {
            let low = twi.low();
            twi.see(sda && !low.sda, scl && !low.scl, 8 << 1, 0, now, 0.0);
            if twi.next_event() == u64::MAX {
                return now;
            }
            now = twi.next_event();
            twi.event(0.0);
        }
    }

    /// The master has let SCL go and waits for it: the slave's first bit has
    /// to be on SDA the data set-up time before the clock rises, 250 ns in the
    /// datasheet's table 28-7, at whatever the chip's clock is.
    #[test]
    fn a_slave_that_stretched_the_clock_moves_sda_before_letting_it_go() {
        for (byte, moves) in [(0x00, true), (0xFF, false)] {
            let mut twi = Twi::new();
            twi.bus.set_shared(true);
            twi.write_control(TWEN | TWEA, 0);
            let (mut at, mut lines) = (100, vec![(false, true), (false, false)]);
            // SLA+R for address 8, then the clock of the acknowledge.
            for k in 0..9 {
                let sda = if k < 8 { 0x11 & 0x80 >> k != 0 } else { true };
                lines.extend([(sda, false), (sda, true), (sda, false)]);
            }
            for line in lines {
                at = heard(&mut twi, line, at) + 40;
            }
            assert_eq!(twi.status() & 0xF8, super::super::twi_slave::SLA_R);
            // The master lets go of SCL, and finds the slave holding it.
            heard(&mut twi, (true, true), at);
            assert_eq!(twi.low(), pulled(false, true));

            at += 1000;
            twi.write_data(byte);
            twi.write_control(TWINT | TWEN | TWEA, at);
            if !moves {
                // With SDA left where it was, there is nothing to wait for.
                assert_eq!(twi.low(), Lines::default());
                continue;
            }
            assert_eq!(twi.low(), pulled(true, true), "SDA first");
            let released = twi.next_event();
            twi.event(0.0);
            assert_eq!(twi.low(), pulled(true, false));
            // 20 MHz is the fastest the chip runs.
            assert!((released - at) as f64 / 20e6 >= 250e-9, "{} cycles", released - at);
        }
    }

    /// A master that waits and waits for SCL says so, once.
    #[test]
    fn a_clock_held_low_is_told_of() {
        let mut twi = Twi::new();
        twi.bus.set_shared(true);
        twi.bit_rate = 72;
        twi.write_control(TWINT | TWEN | TWSTA, 0);
        // Somebody else has SCL low all along.
        let mut troubles = Vec::new();
        while twi.next_event() != u64::MAX {
            let now = twi.next_event();
            twi.see(true, false, 0, 0, now, 0.0);
            troubles.extend(twi.event(0.0).map(|trouble| (now, trouble)));
        }
        // It asked for SCL at a quarter of its period, and gave it 25 ms at 16 MHz.
        assert_eq!(troubles, [(160 / 4 + 400_000, Trouble::Stuck)]);
    }

    /// Looked at half way through a byte, the lines are where they would have
    /// been had they been drawn all along.
    #[test]
    fn drawing_can_start_in_the_middle_of_a_byte() {
        let started = |draw: bool| {
            let mut twi = Twi::new();
            twi.bit_rate = 72;
            twi.draw(draw, 0);
            step(&mut twi, TWINT | TWEN | TWSTA, 0);
            twi.write_data(0x5A);
            twi.write_control(TWINT | TWEN, 1000);
            twi
        };
        let mut always = started(true);
        while always.next_event() <= 1700 {
            always.event(0.0);
        }
        let mut late = started(false);
        late.draw(true, 1700);
        assert_eq!(late.low(), always.low());
        assert_eq!(late.next_event(), always.next_event());
    }
}
