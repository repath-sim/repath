//! The SIO's own registers: the core's number, the integer divider and the
//! spinlocks. Its GPIO registers are with the pins.

use super::memory::BusFault;

#[derive(Debug, Clone, Default)]
pub struct Sio {
    dividend: u32,
    divisor: u32,
    quotient: u32,
    remainder: u32,
    signed: bool,
    /// `DIV_CSR.DIRTY`: written since the quotient was last read.
    dirty: bool,
    spinlocks: u32,
}

impl Sio {
    /// The result is there at once. A program waits eight cycles for it, or
    /// asks `DIV_CSR`, and sees no difference.
    fn divide(&mut self, signed: bool) {
        self.signed = signed;
        self.dirty = true;
        let (dividend, divisor) = (self.dividend, self.divisor);
        (self.quotient, self.remainder) = if signed {
            let (a, b) = (dividend as i32, divisor as i32);
            if b == 0 {
                (if a < 0 { 1 } else { u32::MAX }, dividend)
            } else {
                (a.wrapping_div(b) as u32, a.wrapping_rem(b) as u32)
            }
        } else {
            match dividend.checked_div(divisor) {
                Some(quotient) => (quotient, dividend % divisor),
                None => (u32::MAX, dividend),
            }
        };
    }

    pub fn read(&mut self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            // CPUID: core 0, the only one that runs.
            0x000 => 0,
            // FIFO_ST: room to write, nothing to read.
            0x050 => 2,
            0x05C => self.spinlocks,
            0x060 | 0x068 => self.dividend,
            0x064 | 0x06C => self.divisor,
            0x070 => {
                self.dirty = false;
                self.quotient
            }
            0x074 => self.remainder,
            0x078 => 1 | u32::from(self.dirty) << 1,
            // Taking a spinlock: its bit if it was free, else 0.
            0x100..=0x17C => {
                let bit = 1 << ((offset - 0x100) / 4);
                let free = self.spinlocks & bit == 0;
                self.spinlocks |= bit;
                if free { bit } else { 0 }
            }
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, offset: u32, value: u32) -> Result<(), BusFault> {
        match offset {
            0x060 | 0x068 => {
                self.dividend = value;
                self.divide(offset == 0x068);
            }
            0x064 | 0x06C => {
                self.divisor = value;
                self.divide(offset == 0x06C);
            }
            // Written back by an interrupt handler that used the divider.
            0x070 => {
                self.quotient = value;
                self.dirty = true;
            }
            0x074 => {
                self.remainder = value;
                self.dirty = true;
            }
            0x100..=0x17C => self.spinlocks &= !(1 << ((offset - 0x100) / 4)),
            _ => return Err(BusFault),
        }
        Ok(())
    }
}
