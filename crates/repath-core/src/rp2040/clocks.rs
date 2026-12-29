//! What a program sets up before it does anything: the resets, the crystal, the
//! PLLs and the clocks (data sheet 2.14 to 2.18). The core runs at 125 MHz
//! whatever is written here. These answer as the hardware does once it is ready,
//! so that start-up code goes on.

use super::memory::BusFault;

/// Every block that `RESET` holds.
const BLOCKS: u32 = 0x01FF_FFFF;
/// The key that enables the crystal oscillator, in `CTRL` from bit 12.
const XOSC_ENABLE: u32 = 0xFAB;
const CLOCKS: usize = 10;
const REF: usize = 4;
const SYS: usize = 5;

#[derive(Debug, Clone, Copy)]
struct Pll {
    cs: u32,
    power: u32,
    feedback: u32,
    dividers: u32,
}

impl Default for Pll {
    fn default() -> Self {
        Self { cs: 1, power: 0x2D, feedback: 0, dividers: 0x0007_7000 }
    }
}

impl Pll {
    /// `LOCK` comes as soon as the PLL and its oscillator are powered.
    fn read(&self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            0x0 => self.cs | u32::from(self.power & 0x21 == 0) << 31,
            0x4 => self.power,
            0x8 => self.feedback,
            0xC => self.dividers,
            _ => return Err(BusFault),
        })
    }

    fn write(&mut self, offset: u32, value: u32) -> Result<(), BusFault> {
        match offset {
            0x0 => self.cs = value & 0x13F,
            0x4 => self.power = value & 0x2D,
            0x8 => self.feedback = value & 0xFFF,
            0xC => self.dividers = value & 0x0007_7000,
            _ => return Err(BusFault),
        }
        Ok(())
    }
}

#[derive(Debug, Clone)]
pub struct Clocks {
    reset: u32,
    watchdog_reset: u32,
    xosc_control: u32,
    xosc_startup: u32,
    plls: [Pll; 2],
    control: [u32; CLOCKS],
    divide: [u32; CLOCKS],
    /// From `CLK_SYS_RESUS_CTRL` on, which are only kept.
    other: [u32; 16],
}

impl Default for Clocks {
    fn default() -> Self {
        let mut other = [0; 16];
        other[0] = 0xFF;
        // Every clock is on, awake and asleep.
        other[10..14].fill(u32::MAX);
        Self {
            reset: BLOCKS,
            watchdog_reset: 0,
            xosc_control: 0,
            xosc_startup: 0xC4,
            plls: [Pll::default(); 2],
            control: [0; CLOCKS],
            divide: [0x100; CLOCKS],
            other,
        }
    }
}

impl Clocks {
    pub fn read_resets(&self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            0x0 => self.reset,
            0x4 => self.watchdog_reset,
            // A block is ready as soon as it is let out.
            0x8 => !self.reset & BLOCKS,
            _ => return Err(BusFault),
        })
    }

    pub fn write_resets(&mut self, offset: u32, value: u32) -> Result<(), BusFault> {
        match offset {
            0x0 => self.reset = value & BLOCKS,
            0x4 => self.watchdog_reset = value & BLOCKS,
            _ => return Err(BusFault),
        }
        Ok(())
    }

    pub fn read_xosc(&self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            0x0 => self.xosc_control,
            0x4 => {
                let enabled = self.xosc_control >> 12 & 0xFFF == XOSC_ENABLE;
                // `STABLE` and `ENABLED`.
                if enabled { 1 << 31 | 1 << 12 } else { 0 }
            }
            0xC => self.xosc_startup,
            _ => return Err(BusFault),
        })
    }

    pub fn write_xosc(&mut self, offset: u32, value: u32) -> Result<(), BusFault> {
        match offset {
            0x0 => self.xosc_control = value & 0x00FF_FFFF,
            // `DORMANT`: stopping the crystal is not simulated.
            0x8 => return Err(BusFault),
            0xC => self.xosc_startup = value & 0x0010_3FFF,
            _ => return Err(BusFault),
        }
        Ok(())
    }

    /// `PLL_SYS` is 0 and `PLL_USB` 1.
    pub fn read_pll(&self, pll: usize, offset: u32) -> Result<u32, BusFault> {
        self.plls[pll].read(offset)
    }

    pub fn write_pll(&mut self, pll: usize, offset: u32, value: u32) -> Result<(), BusFault> {
        self.plls[pll].write(offset, value)
    }

    pub fn read(&self, offset: u32) -> Result<u32, BusFault> {
        let (clock, register) = ((offset / 12) as usize, offset % 12);
        Ok(match offset {
            0x00..0x78 => match register {
                0 => self.control[clock],
                4 => self.divide[clock],
                // Which source a glitchless clock is on, a bit for each. The
                // others have no such switch, and read 1.
                _ => match clock {
                    REF => 1 << (self.control[REF] & 3),
                    SYS => 1 << (self.control[SYS] & 1),
                    _ => 1,
                },
            },
            0x78..0xB8 => self.other[(offset as usize - 0x78) / 4],
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, offset: u32, value: u32) -> Result<(), BusFault> {
        let (clock, register) = ((offset / 12) as usize, offset % 12);
        match offset {
            0x00..0x78 => match register {
                0 => self.control[clock] = value,
                4 => self.divide[clock] = value,
                _ => {}
            },
            0x78..0xB8 => self.other[(offset as usize - 0x78) / 4] = value,
            _ => return Err(BusFault),
        }
        Ok(())
    }
}
