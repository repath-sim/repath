//! The devices of a [`Bus`] heard over two wires, for a master that moves them
//! itself: a USI, or a program toggling pins. It follows START, the bits and
//! STOP as the levels come, takes each byte to the bus and says when to pull
//! SDA low for them.
//!
//! What it is given is the master's side of the lines: high where the master
//! has let go. Neither clock stretching nor another master is modelled.

use super::Bus;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum Phase {
    /// Waiting for a START: idle, or a transfer to somebody who is not there.
    #[default]
    Idle,
    Address,
    Write(u8),
    Read(u8),
}

#[derive(Debug, Clone)]
pub struct Listener {
    scl: bool,
    sda: bool,
    phase: Phase,
    /// The clocks of this byte so far: eight bits and the acknowledge.
    clocks: u8,
    byte: u8,
    /// Whether the master acknowledged the byte it read.
    wanted: bool,
    pulls: bool,
}

impl Default for Listener {
    /// On lines at rest, both high.
    fn default() -> Self {
        Self {
            scl: true,
            sda: true,
            phase: Phase::Idle,
            clocks: 0,
            byte: 0,
            wanted: false,
            pulls: false,
        }
    }
}

impl Listener {
    /// Whether a device is pulling SDA low.
    pub fn pulls(&self) -> bool {
        self.pulls
    }

    /// The master's side of the lines is now this, `time` seconds into the
    /// run. True when the address just sent went unanswered.
    pub fn lines(&mut self, scl: bool, sda: bool, bus: &mut Bus, time: f64) -> bool {
        let (was_scl, was_sda) = (self.scl, self.sda);
        (self.scl, self.sda) = (scl, sda);
        match (was_scl, scl) {
            // SDA moving with the clock high: a START going down, a STOP up.
            (true, true) if was_sda != sda => {
                self.phase = if sda { Phase::Idle } else { Phase::Address };
                (self.clocks, self.byte, self.pulls) = (0, 0, false);
            }
            (false, true) if self.phase != Phase::Idle => self.rise(sda),
            (true, false) if self.phase != Phase::Idle => return self.fall(bus, time),
            _ => {}
        }
        false
    }

    /// A bit is taken as the clock goes up: the master's, or its answer to a
    /// byte it read.
    fn rise(&mut self, sda: bool) {
        match self.phase {
            Phase::Address | Phase::Write(_) if self.clocks < 8 => {
                self.byte = self.byte << 1 | u8::from(sda);
            }
            Phase::Read(_) if self.clocks == 8 => self.wanted = !sda,
            _ => {}
        }
        self.clocks += 1;
    }

    /// SDA is changed while the clock is low: after the eighth bit for the
    /// acknowledge, after that for the next byte.
    fn fall(&mut self, bus: &mut Bus, time: f64) -> bool {
        match (self.phase, self.clocks) {
            (Phase::Address, 8) => {
                let address = self.byte >> 1;
                self.pulls = bus.answers(address);
                if !self.pulls {
                    self.phase = Phase::Idle;
                    return true;
                }
                bus.start(address, time);
            }
            (Phase::Write(address), 8) => self.pulls = bus.write(address, self.byte, time),
            (Phase::Read(_), 8) => self.pulls = false,
            (Phase::Address, 9) => {
                let address = self.byte >> 1;
                let read = self.byte & 1 != 0;
                self.phase = if read { Phase::Read(address) } else { Phase::Write(address) };
                (self.clocks, self.byte, self.pulls) = (0, 0, false);
                if read {
                    self.byte = bus.read(address, time);
                    self.pulls = self.byte & 0x80 == 0;
                }
            }
            (Phase::Write(_), 9) => (self.clocks, self.byte, self.pulls) = (0, 0, false),
            (Phase::Read(address), 9) => {
                (self.clocks, self.pulls) = (0, false);
                if self.wanted {
                    self.byte = bus.read(address, time);
                    self.pulls = self.byte & 0x80 == 0;
                } else {
                    self.phase = Phase::Idle;
                }
            }
            (Phase::Read(_), clocks @ 1..8) => self.pulls = self.byte & 0x80 >> clocks == 0,
            _ => {}
        }
        false
    }
}
