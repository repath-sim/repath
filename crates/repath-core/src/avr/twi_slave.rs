//! The TWI answering another chip's master.
//!
//! A master hands its bytes to the modules on its bus whole (see `i2c`), but
//! another chip is heard over SDA and SCL only, so this follows the two lines:
//! START and STOP, a bit as SCL goes up, what to do as it goes down. It answers
//! by pulling SDA, and keeps SCL low for as long as TWINT waits for the program,
//! with the status codes of the datasheet's slave tables.
//!
//! Not modelled: arbitration, bus errors, and the general call's data being
//! told apart from a second master's.

/// TWSR's codes for a slave receiver and a slave transmitter.
pub const SLA_W: u8 = 0x60;
pub const CALL: u8 = 0x70;
pub const DATA_ACK: u8 = 0x80;
pub const DATA_NACK: u8 = 0x88;
pub const CALL_DATA_ACK: u8 = 0x90;
pub const CALL_DATA_NACK: u8 = 0x98;
pub const ENDED: u8 = 0xA0;
pub const SLA_R: u8 = 0xA8;
pub const SENT_ACK: u8 = 0xB8;
pub const SENT_NACK: u8 = 0xC0;
pub const LAST_ACK: u8 = 0xC8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum Phase {
    /// Waiting for a START: idle, or a transfer to somebody else.
    #[default]
    Idle,
    Address,
    Receive,
    Transmit,
}

/// What TWINT goes up for: the status, and the byte received, if one was.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Raise {
    pub status: u8,
    pub data: Option<u8>,
}

/// What the program has set: TWAR, TWAMR and TWEA.
#[derive(Debug, Clone, Copy)]
pub struct Set {
    pub address: u8,
    pub mask: u8,
    pub acknowledge: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct Slave {
    phase: Phase,
    /// The clocks of this byte so far: eight bits and the acknowledge.
    clocks: u8,
    byte: u8,
    /// Whether the address was the general call's.
    called: bool,
    /// Whether the byte being received is acknowledged, and whether the master
    /// acknowledged the one sent.
    acked: bool,
    /// The byte being sent was loaded with TWEA clear: it is the last.
    last: bool,
    /// SDA and SCL as last heard, high or not.
    sda: bool,
    scl: bool,
    /// What this pulls low.
    pub pulls_sda: bool,
    pub pulls_scl: bool,
    /// TWINT waits for the program: SCL is not to go up.
    holds_scl: bool,
}

impl Default for Slave {
    /// On lines at rest, both high.
    fn default() -> Self {
        Self {
            phase: Phase::Idle,
            clocks: 0,
            byte: 0,
            called: false,
            acked: false,
            last: false,
            sda: true,
            scl: true,
            pulls_sda: false,
            pulls_scl: false,
            holds_scl: false,
        }
    }
}

impl Slave {
    /// Whether it is in the middle of a transfer to this chip.
    pub fn addressed(&self) -> bool {
        matches!(self.phase, Phase::Receive | Phase::Transmit)
    }

    /// Off the bus, as with TWEN clear.
    pub fn reset(&mut self) {
        *self = Self { sda: self.sda, scl: self.scl, ..Self::default() };
    }

    /// Lines that moved while the unit was not listening: its own master's.
    pub fn overhear(&mut self, sda: bool, scl: bool) {
        (self.sda, self.scl) = (sda, scl);
    }

    /// Whether TWINT is stretching the clock, or will as soon as it goes low.
    pub fn holds(&self) -> bool {
        self.holds_scl
    }

    /// The lines are now these.
    pub fn lines(&mut self, sda: bool, scl: bool, set: Set) -> Option<Raise> {
        let raise = self.heard(sda, scl, set);
        self.holds_scl |= raise.is_some();
        // A high clock is left alone: what is stretched is its low half.
        self.pulls_scl = self.holds_scl && !scl;
        raise
    }

    fn heard(&mut self, sda: bool, scl: bool, set: Set) -> Option<Raise> {
        let (was_sda, was_scl) = (self.sda, self.scl);
        (self.sda, self.scl) = (sda, scl);
        match (was_scl, scl) {
            // SDA moving with the clock high: a START going down, a STOP up.
            (true, true) if was_sda != sda => {
                // Either ends what was being received.
                let ended = self.phase == Phase::Receive;
                self.phase = if sda { Phase::Idle } else { Phase::Address };
                (self.clocks, self.byte, self.pulls_sda) = (0, 0, false);
                ended.then_some(Raise { status: ENDED, data: None })
            }
            (false, true) if self.phase != Phase::Idle => {
                match self.phase {
                    Phase::Address | Phase::Receive if self.clocks < 8 => {
                        self.byte = self.byte << 1 | u8::from(sda);
                    }
                    Phase::Transmit if self.clocks == 8 => self.acked = !sda,
                    _ => {}
                }
                self.clocks += 1;
                None
            }
            (true, false) if self.phase != Phase::Idle => self.fall(set),
            _ => None,
        }
    }

    /// SDA is changed while the clock is low: after the eighth bit for the
    /// acknowledge, after that for the next byte.
    fn fall(&mut self, set: Set) -> Option<Raise> {
        match (self.phase, self.clocks) {
            (Phase::Address, 8) => {
                let address = self.byte >> 1;
                let own = (address ^ set.address >> 1) & !(set.mask >> 1) == 0;
                // The general call is only ever written, and TWAR's bit 0 asks for it.
                self.called = self.byte == 0 && set.address & 1 != 0;
                self.pulls_sda = set.acknowledge && (own || self.called);
                if !self.pulls_sda {
                    self.phase = Phase::Idle;
                }
                None
            }
            (Phase::Address, 9) => {
                self.pulls_sda = false;
                let status = if self.byte & 1 != 0 {
                    self.phase = Phase::Transmit;
                    SLA_R
                } else {
                    self.phase = Phase::Receive;
                    if self.called { CALL } else { SLA_W }
                };
                Some(Raise { status, data: Some(self.byte) })
            }
            (Phase::Receive, 8) => {
                self.acked = set.acknowledge;
                self.pulls_sda = self.acked;
                None
            }
            (Phase::Receive, 9) => {
                self.pulls_sda = false;
                let status = match (self.called, self.acked) {
                    (false, true) => DATA_ACK,
                    (false, false) => DATA_NACK,
                    (true, true) => CALL_DATA_ACK,
                    (true, false) => CALL_DATA_NACK,
                };
                if !self.acked {
                    self.phase = Phase::Idle;
                }
                Some(Raise { status, data: Some(self.byte) })
            }
            (Phase::Transmit, clocks @ 1..8) => {
                self.pulls_sda = self.byte & 0x80 >> clocks == 0;
                None
            }
            (Phase::Transmit, 8) => {
                self.pulls_sda = false;
                None
            }
            (Phase::Transmit, 9) => {
                let status = match (self.acked, self.last) {
                    (false, _) => SENT_NACK,
                    (true, true) => LAST_ACK,
                    (true, false) => SENT_ACK,
                };
                if status != SENT_ACK {
                    self.phase = Phase::Idle;
                }
                Some(Raise { status, data: None })
            }
            _ => None,
        }
    }

    /// The program cleared TWINT: SCL is let go, and a transmitter takes `data`
    /// from TWDR, the last byte if `acknowledge` is off.
    pub fn resume(&mut self, data: u8, acknowledge: bool) {
        self.pulls_scl = false;
        if !std::mem::take(&mut self.holds_scl) {
            return;
        }
        // After a STOP or a repeated START the address is already being heard.
        if !self.addressed() {
            return;
        }
        (self.clocks, self.byte) = (0, 0);
        if self.phase == Phase::Transmit {
            self.byte = data;
            self.last = !acknowledge;
            self.pulls_sda = data & 0x80 == 0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SET: Set = Set { address: 8 << 1, mask: 0, acknowledge: true };

    /// A master's side of the lines, wired to the slave's as an open drain is.
    struct Wire {
        slave: Slave,
        sda: bool,
        scl: bool,
        raised: Vec<Raise>,
    }

    impl Wire {
        fn new() -> Self {
            Self { slave: Slave::default(), sda: true, scl: true, raised: Vec::new() }
        }

        /// The master lets go or pulls; the lines are what the two come to.
        fn set(&mut self, sda: bool, scl: bool) {
            (self.sda, self.scl) = (sda, scl);
            // Twice: what the slave then pulls or lets go moves the lines too.
            for _ in 0..2 {
                let (sda, scl) =
                    (self.sda && !self.slave.pulls_sda, self.scl && !self.slave.pulls_scl);
                self.raised.extend(self.slave.lines(sda, scl, SET));
            }
        }

        fn start(&mut self) {
            self.set(true, false);
            self.set(true, true);
            self.set(false, true);
            self.set(false, false);
        }

        fn stop(&mut self) {
            self.set(false, false);
            self.set(false, true);
            self.set(true, true);
        }

        /// Nine clocks: what was on SDA for each of the first eight, and
        /// whether it was low on the ninth.
        fn byte(&mut self, out: u8, acknowledge: bool) -> (u8, bool) {
            let (mut read, mut acked) = (0, false);
            for n in 0..9 {
                let high = if n < 8 { out >> (7 - n) & 1 != 0 } else { !acknowledge };
                self.set(high, false);
                self.set(high, true);
                let line = high && !self.slave.pulls_sda;
                if n < 8 {
                    read = read << 1 | u8::from(line);
                } else {
                    acked = !line;
                }
                self.set(high, false);
            }
            (read, acked)
        }

        /// What the program does: take what was raised, and clear TWINT.
        fn serve(&mut self, data: u8, acknowledge: bool) -> Vec<(u8, Option<u8>)> {
            let raised = self.raised.drain(..).map(|r| (r.status, r.data)).collect();
            self.slave.resume(data, acknowledge);
            // SCL, let go by the slave, is still low: the master has it.
            self.set(self.sda, self.scl);
            raised
        }
    }

    #[test]
    fn a_master_writes_two_bytes_and_stops() {
        let mut wire = Wire::new();
        wire.start();
        assert!(wire.byte(8 << 1, false).1, "its address is acknowledged");
        assert!(wire.slave.pulls_scl, "held until the program answers");
        assert_eq!(wire.serve(0, true), [(SLA_W, Some(8 << 1))]);
        assert!(!wire.slave.pulls_scl);
        for byte in [0xA5, 0x3C] {
            assert!(wire.byte(byte, false).1);
            assert_eq!(wire.serve(0, true), [(DATA_ACK, Some(byte))]);
        }
        wire.stop();
        // TWINT is up, but a clock at rest is not pulled down.
        assert!(wire.slave.holds() && !wire.slave.pulls_scl);
        wire.set(true, false);
        assert!(wire.slave.pulls_scl, "the next transfer is what waits");
        assert_eq!(wire.serve(0, true), [(ENDED, None)]);
        assert!(!wire.slave.addressed() && !wire.slave.pulls_sda && !wire.slave.pulls_scl);
    }

    #[test]
    fn a_master_reads_until_it_does_not_acknowledge() {
        let mut wire = Wire::new();
        wire.start();
        assert!(wire.byte(8 << 1 | 1, false).1);
        assert_eq!(wire.serve(0x5A, true), [(SLA_R, Some(8 << 1 | 1))]);
        assert_eq!(wire.byte(0xFF, true).0, 0x5A);
        assert_eq!(wire.serve(0x0F, true), [(SENT_ACK, None)]);
        assert_eq!(wire.byte(0xFF, false).0, 0x0F);
        assert_eq!(wire.serve(0, true), [(SENT_NACK, None)]);
        // Off the transfer: what follows reads ones.
        assert_eq!(wire.byte(0xFF, true).0, 0xFF);
        assert_eq!(wire.serve(0, true), []);
    }

    #[test]
    fn the_last_byte_loaded_with_twea_clear_says_so_if_acknowledged() {
        let mut wire = Wire::new();
        wire.start();
        wire.byte(8 << 1 | 1, false);
        wire.serve(0x00, false);
        assert_eq!(wire.byte(0xFF, true).0, 0x00);
        assert_eq!(wire.serve(0, true), [(LAST_ACK, None)]);
        assert!(!wire.slave.addressed());
    }

    /// Whether a slave set so acknowledges `byte`, sent after a START.
    fn answers(set: Set, byte: u8) -> bool {
        let mut slave = Slave::default();
        slave.lines(false, true, set);
        slave.lines(false, false, set);
        for n in 0..8 {
            let bit = byte >> (7 - n) & 1 != 0;
            slave.lines(bit, false, set);
            slave.lines(bit, true, set);
            slave.lines(bit, false, set);
        }
        slave.pulls_sda
    }

    #[test]
    fn another_address_and_twea_clear_go_unanswered() {
        assert!(answers(SET, 8 << 1));
        assert!(!answers(Set { acknowledge: false, ..SET }, 8 << 1));
        let mut wire = Wire::new();
        wire.start();
        assert!(!wire.byte(9 << 1, false).1);
        assert!(!wire.byte(0x55, false).1);
        assert_eq!(wire.serve(0, true), []);
    }

    #[test]
    fn the_general_call_and_the_address_mask_widen_what_is_answered() {
        assert!(!answers(SET, 0x00));
        assert!(answers(Set { address: 8 << 1 | 1, ..SET }, 0x00));
        assert!(!answers(SET, 9 << 1));
        assert!(answers(Set { mask: 1 << 1, ..SET }, 9 << 1));
    }
}
