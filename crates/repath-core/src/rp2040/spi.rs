//! One of the two SPI ports, a PL022 (data sheet 4.4), as a master in the
//! Motorola frame format: it clocks each frame out on its pins and reads the
//! frame that comes back off one.
//!
//! Its clock, `clk_peri`, is taken to run with the core. The other frame
//! formats, the slave mode, DMA and loopback are not modelled.

use super::memory::BusFault;

const DEPTH: usize = 8;

/// `SSPCR0`.
const FORMAT: u32 = 3 << 4;
const POLARITY: u32 = 1 << 6;
const PHASE: u32 = 1 << 7;
/// `SSPCR1`: `LBM`, `SSE`, `MS`.
const LOOPBACK: u32 = 1 << 0;
const ENABLE: u32 = 1 << 1;
const SLAVE: u32 = 1 << 2;
/// `SSPRIS`.
const OVERRUN: u32 = 1 << 0;
const TIMED_OUT: u32 = 1 << 1;
const RECEIVED: u32 = 1 << 2;
const SENT: u32 = 1 << 3;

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

/// The frame on the wires. It goes in half periods of the clock: step 0 selects
/// the other end, odd steps move the clock away from its idle level and even
/// ones back, and the one after the last lets go.
#[derive(Debug, Clone, Copy)]
struct Frame {
    out: u16,
    taken: u16,
    bits: u32,
    step: u32,
    /// The cycle of the next step.
    at: u64,
}

#[derive(Debug, Clone, Default)]
pub struct Spi {
    control0: u32,
    control1: u32,
    prescale: u32,
    mask: u32,
    raised: u32,
    dma: u32,
    outgoing: Fifo,
    incoming: Fifo,
    frame: Option<Frame>,
    /// The cycle the receive timeout is due at, 0 for none.
    timeout: u64,
}

impl Spi {
    /// Core cycles for half a period of `SCK`.
    fn half(&self) -> u64 {
        let divisor = u64::from(self.prescale.max(2)) * u64::from(1 + (self.control0 >> 8 & 0xFF));
        divisor / 2
    }

    fn polarity(&self) -> bool {
        self.control0 & POLARITY != 0
    }

    fn phase(&self) -> bool {
        self.control0 & PHASE != 0
    }

    /// The level of `SCK`.
    pub fn clock(&self) -> bool {
        let away = self.frame.is_some_and(|f| f.step % 2 == 1 && f.step < 2 * f.bits);
        self.polarity() != away
    }

    /// The level of `TX`: the bit of the step, the top one first.
    pub fn output(&self) -> bool {
        let Some(frame) = self.frame else { return false };
        let step = if self.phase() { frame.step.saturating_sub(1) } else { frame.step };
        let bit = (step / 2).min(frame.bits - 1);
        frame.out >> (frame.bits - 1 - bit) & 1 != 0
    }

    /// The level of `CSn`.
    pub fn select(&self) -> bool {
        self.frame.is_none_or(|f| f.step > 2 * f.bits)
    }

    fn load(&mut self, cycle: u64) {
        if self.frame.is_some() || self.control1 & ENABLE == 0 {
            return;
        }
        let Some(out) = self.outgoing.pop() else { return };
        let bits = (self.control0 & 0xF) + 1;
        self.frame = Some(Frame { out, taken: 0, bits, step: 0, at: cycle + self.half() });
        if self.outgoing.length <= DEPTH / 2 {
            self.raised |= SENT;
        }
    }

    #[inline]
    pub fn next_event(&self) -> u64 {
        let frame = self.frame.map_or(u64::MAX, |f| f.at);
        if self.timeout == 0 { frame } else { frame.min(self.timeout) }
    }

    /// Do what is due by `cycle`, with `input` the level on `RX`.
    pub fn advance(&mut self, cycle: u64, input: bool) {
        if self.timeout != 0 && self.timeout <= cycle {
            self.timeout = 0;
            if self.incoming.length > 0 {
                self.raised |= TIMED_OUT;
            }
        }
        let Some(mut frame) = self.frame.filter(|f| f.at <= cycle) else { return };
        frame.step += 1;
        let (step, last) = (frame.step, 2 * frame.bits);
        // Read on the edge away from idle, or on the one back with `SPH`.
        if step <= last && (step % 2 == 1) != self.phase() {
            let input = if self.control1 & LOOPBACK != 0 { self.output() } else { input };
            frame.taken = frame.taken << 1 | u16::from(input);
        }
        if step <= last {
            frame.at += self.half();
            self.frame = Some(frame);
            return;
        }
        if step == last + 1 {
            if self.incoming.length >= DEPTH {
                self.raised |= OVERRUN;
            } else {
                self.incoming.push(frame.taken);
            }
            if self.incoming.length >= DEPTH / 2 {
                self.raised |= RECEIVED;
            }
            // With nothing more for 32 bits, what is held is asked for.
            self.timeout = frame.at + 64 * self.half();
            // `CSn` stays up half a period before the next frame.
            frame.at += self.half();
            self.frame = Some(frame);
            return;
        }
        self.frame = None;
        self.load(frame.at);
    }

    pub fn interrupting(&self) -> bool {
        self.raised & self.mask != 0
    }

    fn status(&self) -> u32 {
        let busy = self.frame.is_some() || self.outgoing.length > 0;
        u32::from(self.outgoing.length == 0)
            | u32::from(self.outgoing.length < DEPTH) << 1
            | u32::from(self.incoming.length > 0) << 2
            | u32::from(self.incoming.length >= DEPTH) << 3
            | u32::from(busy) << 4
    }

    /// Read a register. Reading `SSPDR` takes a frame from the receive FIFO.
    pub fn read(&mut self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            0x00 => self.control0,
            0x04 => self.control1,
            0x08 => {
                let value = u32::from(self.incoming.pop().unwrap_or(0));
                if self.incoming.length < DEPTH / 2 {
                    self.raised &= !RECEIVED;
                }
                if self.incoming.length == 0 {
                    self.raised &= !TIMED_OUT;
                }
                value
            }
            0x0C => self.status(),
            0x10 => self.prescale,
            0x14 => self.mask,
            0x18 => self.raised,
            0x1C => self.raised & self.mask,
            0x24 => self.dma,
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, offset: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        match offset {
            0x00 if value & FORMAT != 0 => return Err(BusFault),
            0x00 => self.control0 = value & 0xFFFF,
            0x04 if value & SLAVE != 0 => return Err(BusFault),
            0x04 => {
                self.control1 = value & 0xF;
                self.load(cycle);
            }
            0x08 => {
                let width = (self.control0 & 0xF) + 1;
                if self.outgoing.length < DEPTH {
                    self.outgoing.push((value & ((1 << width) - 1)) as u16);
                }
                self.load(cycle);
                if self.outgoing.length > DEPTH / 2 {
                    self.raised &= !SENT;
                }
            }
            0x10 => self.prescale = value & 0xFE,
            0x14 => self.mask = value & 0xF,
            0x20 => self.raised &= !(value & (OVERRUN | TIMED_OUT)),
            0x24 => self.dma = value & 3,
            _ => return Err(BusFault),
        }
        Ok(())
    }
}
