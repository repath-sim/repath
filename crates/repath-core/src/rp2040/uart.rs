//! One of the two UARTs, a PL011 (data sheet 4.2): its transmitter puts bits on
//! a pin and its receiver reads them off one, at the middle of each.
//!
//! Its clock, `clk_peri`, is taken to run with the core at 125 MHz. Hardware
//! flow control, DMA and internal loopback are not modelled.

use super::memory::BusFault;

/// Times here are in quarters of a cycle: a bit lasts `64 IBRD + FBRD` of them.
const QUARTERS: u64 = 4;
const DEPTH: usize = 32;

/// `LCR_H`.
const PARITY: u32 = 1 << 1;
const EVEN: u32 = 1 << 2;
const TWO_STOPS: u32 = 1 << 3;
const FIFOS: u32 = 1 << 4;
const STICK: u32 = 1 << 7;
/// `CR`.
const ENABLE: u32 = 1 << 0;
const TRANSMIT: u32 = 1 << 8;
const RECEIVE: u32 = 1 << 9;
/// `RIS`.
const RECEIVED: u32 = 1 << 4;
const SENT: u32 = 1 << 5;
const TIMED_OUT: u32 = 1 << 6;
const FRAMING: u32 = 1 << 7;
const PARITY_WRONG: u32 = 1 << 8;
const BREAK: u32 = 1 << 9;
const OVERRUN: u32 = 1 << 10;

#[derive(Debug, Clone, Copy)]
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

    fn pop(&mut self) -> Option<u16> {
        if self.length == 0 {
            return None;
        }
        let value = self.held[self.first];
        self.first = (self.first + 1) % DEPTH;
        self.length -= 1;
        Some(value)
    }
}

impl Default for Fifo {
    fn default() -> Self {
        Self { held: [0; DEPTH], first: 0, length: 0 }
    }
}

/// A frame on its way out.
#[derive(Debug, Clone, Copy)]
struct Sending {
    /// Start, data, parity and stop bits, the first to go lowest.
    bits: u16,
    left: u8,
    byte: u8,
    /// When the bit on the line ends.
    ends: u64,
}

/// A frame on its way in.
#[derive(Debug, Clone, Copy)]
struct Receiving {
    bits: u16,
    taken: u8,
    /// When the next bit is sampled.
    at: u64,
}

#[derive(Debug, Clone)]
pub struct Uart {
    integer: u32,
    fraction: u32,
    line_control: u32,
    control: u32,
    levels: u32,
    mask: u32,
    raised: u32,
    low_power: u32,
    dma: u32,
    /// The error flags of the byte last read.
    errors: u32,
    outgoing: Fifo,
    incoming: Fifo,
    sending: Option<Sending>,
    receiving: Option<Receiving>,
    /// The level on the receiver's pin.
    line: bool,
    /// The cycle the receive timeout is due at.
    timeout: u64,
    /// What has gone out, and the cycle each byte's frame ended.
    pub sent: Vec<(u64, u8)>,
}

impl Default for Uart {
    fn default() -> Self {
        Self {
            integer: 0,
            fraction: 0,
            line_control: 0,
            control: TRANSMIT | RECEIVE,
            levels: 0x12,
            mask: 0,
            raised: 0,
            low_power: 0,
            dma: 0,
            errors: 0,
            outgoing: Fifo::default(),
            incoming: Fifo::default(),
            sending: None,
            receiving: None,
            line: false,
            timeout: u64::MAX,
            sent: Vec::new(),
        }
    }
}

impl Uart {
    /// Quarters of a cycle a bit lasts, with a divisor of at least 1.
    fn bit(&self) -> u64 {
        u64::from(self.integer.max(1)) * 64 + u64::from(self.fraction)
    }

    fn depth(&self) -> usize {
        if self.line_control & FIFOS != 0 { DEPTH } else { 1 }
    }

    fn data_bits(&self) -> u32 {
        5 + (self.line_control >> 5 & 3)
    }

    /// The level at which `IFLS` says a FIFO calls for attention.
    fn threshold(&self, select: u32) -> usize {
        [4, 8, 16, 24, 28][(self.levels >> select & 7).min(4) as usize]
    }

    fn parity_of(&self, data: u16) -> u16 {
        if self.line_control & STICK != 0 {
            return u16::from(self.line_control & EVEN == 0);
        }
        let odd = u16::from(self.line_control & EVEN == 0);
        (data.count_ones() as u16 & 1) ^ odd
    }

    /// How long a bit lasts at the receiver, in quarters of a cycle, or `None`
    /// while it is off.
    pub fn listening(&self) -> Option<u64> {
        (self.control & (ENABLE | RECEIVE) == ENABLE | RECEIVE).then(|| self.bit())
    }

    /// The level the transmitter puts out.
    pub fn output(&self) -> bool {
        self.sending.is_none_or(|frame| frame.bits & 1 != 0)
    }

    /// Take the next byte from the FIFO, if the transmitter is free.
    fn load(&mut self, at: u64) {
        if self.sending.is_some() || self.control & (ENABLE | TRANSMIT) != ENABLE | TRANSMIT {
            return;
        }
        let Some(byte) = self.outgoing.pop() else { return };
        let data = byte & ((1 << self.data_bits()) - 1);
        let mut bits = data << 1;
        let mut length = 1 + self.data_bits();
        if self.line_control & PARITY != 0 {
            bits |= self.parity_of(data) << length;
            length += 1;
        }
        let stops = if self.line_control & TWO_STOPS != 0 { 2 } else { 1 };
        bits |= ((1 << stops) - 1) << length;
        length += stops;
        self.sending =
            Some(Sending { bits, left: length as u8, byte: data as u8, ends: at + self.bit() });
        let trigger = if self.depth() == 1 { 0 } else { self.threshold(0) };
        if self.outgoing.length <= trigger {
            self.raised |= SENT;
        }
    }

    /// The level on the receiver's pin, as of `cycle`. A fall on an idle line
    /// starts a frame.
    pub fn input(&mut self, level: bool, cycle: u64) {
        let fell = self.line && !level;
        self.line = level;
        if fell && self.receiving.is_none() && self.control & (ENABLE | RECEIVE) == ENABLE | RECEIVE
        {
            let at = cycle * QUARTERS + self.bit() / 2;
            self.receiving = Some(Receiving { bits: 0, taken: 0, at });
        }
    }

    fn sample(&mut self) {
        let Some(mut frame) = self.receiving.take() else { return };
        // A start bit that did not last is a glitch.
        if frame.taken == 0 && self.line {
            return;
        }
        frame.bits |= u16::from(self.line) << frame.taken;
        frame.taken += 1;
        let parity = u32::from(self.line_control & PARITY != 0);
        // Start, data, parity and the first stop bit.
        if u32::from(frame.taken) < 2 + self.data_bits() + parity {
            frame.at += self.bit();
            self.receiving = Some(frame);
            return;
        }
        let data = frame.bits >> 1 & ((1 << self.data_bits()) - 1);
        let mut flags = 0;
        if !self.line {
            flags |= if frame.bits == 0 { BREAK | FRAMING } else { FRAMING };
        }
        if parity != 0 && frame.bits >> (1 + self.data_bits()) & 1 != self.parity_of(data) {
            flags |= PARITY_WRONG;
        }
        self.raised |= flags;
        if self.incoming.length >= self.depth() {
            self.raised |= OVERRUN;
        } else {
            // `DR` has the flags from bit 8: framing, parity, break, overrun.
            self.incoming.push(data | ((flags >> 7) << 8) as u16);
        }
        let trigger = if self.depth() == 1 { 1 } else { self.threshold(3) };
        if self.incoming.length >= trigger {
            self.raised |= RECEIVED;
        }
        // With nothing more for 32 bits, what is held is asked for.
        self.timeout = (frame.at + 32 * self.bit()).div_ceil(QUARTERS);
    }

    #[inline]
    pub fn next_event(&self) -> u64 {
        let sending = self.sending.map_or(u64::MAX, |f| f.ends.div_ceil(QUARTERS));
        let receiving = self.receiving.map_or(u64::MAX, |f| f.at.div_ceil(QUARTERS));
        sending.min(receiving).min(self.timeout)
    }

    /// Do what is due by `cycle`.
    pub fn advance(&mut self, cycle: u64) {
        let now = cycle * QUARTERS;
        if let Some(mut frame) = self.sending.filter(|f| f.ends <= now) {
            frame.left -= 1;
            if frame.left == 0 {
                self.sending = None;
                self.sent.push((frame.ends.div_ceil(QUARTERS), frame.byte));
                self.load(frame.ends);
            } else {
                frame.bits >>= 1;
                frame.ends += self.bit();
                self.sending = Some(frame);
            }
        }
        if self.receiving.is_some_and(|f| f.at <= now) {
            self.sample();
        }
        if self.timeout <= cycle {
            self.timeout = u64::MAX;
            if self.incoming.length > 0 {
                self.raised |= TIMED_OUT;
            }
        }
    }

    pub fn interrupting(&self) -> bool {
        self.raised & self.mask != 0
    }

    fn flags(&self) -> u32 {
        let busy = self.sending.is_some() || self.outgoing.length > 0;
        u32::from(busy) << 3
            | u32::from(self.incoming.length == 0) << 4
            | u32::from(self.outgoing.length >= self.depth()) << 5
            | u32::from(self.incoming.length >= self.depth()) << 6
            | u32::from(self.outgoing.length == 0) << 7
    }

    /// Read a register. Reading `DR` takes a byte from the receive FIFO.
    pub fn read(&mut self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            0x00 => {
                let value = u32::from(self.incoming.pop().unwrap_or(0));
                self.errors = value >> 8;
                if self.depth() == 1 || self.incoming.length < self.threshold(3) {
                    self.raised &= !RECEIVED;
                }
                if self.incoming.length == 0 {
                    self.raised &= !TIMED_OUT;
                }
                value
            }
            0x04 => self.errors,
            0x18 => self.flags(),
            0x20 => self.low_power,
            0x24 => self.integer,
            0x28 => self.fraction,
            0x2C => self.line_control,
            0x30 => self.control,
            0x34 => self.levels,
            0x38 => self.mask,
            0x3C => self.raised,
            0x40 => self.raised & self.mask,
            0x48 => self.dma,
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, offset: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        match offset {
            0x00 => {
                if self.outgoing.length < self.depth() {
                    self.outgoing.push(value as u16 & 0xFF);
                }
                self.load(cycle * QUARTERS);
                if self.outgoing.length > self.threshold(0) {
                    self.raised &= !SENT;
                }
            }
            0x04 => self.errors = 0,
            0x20 => self.low_power = value & 0xFF,
            0x24 => self.integer = value & 0xFFFF,
            0x28 => self.fraction = value & 0x3F,
            0x2C => {
                // Turning the FIFOs on or off empties them.
                if (self.line_control ^ value) & FIFOS != 0 {
                    self.outgoing = Fifo::default();
                    self.incoming = Fifo::default();
                }
                self.line_control = value & 0xFF;
            }
            0x30 => {
                self.control = value & 0xFF87;
                if self.control & (ENABLE | RECEIVE) != ENABLE | RECEIVE {
                    self.receiving = None;
                }
                self.load(cycle * QUARTERS);
            }
            0x34 => self.levels = value & 0x3F,
            0x38 => self.mask = value & 0x7FF,
            0x44 => self.raised &= !value,
            0x48 => self.dma = value & 7,
            _ => return Err(BusFault),
        }
        Ok(())
    }
}
