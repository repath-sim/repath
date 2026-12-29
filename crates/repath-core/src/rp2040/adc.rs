//! The ADC (data sheet 4.9): GP26 to GP29 and the temperature sensor, 12 bits
//! of 3.3 V, one conversion at a time, with its FIFO.
//!
//! A conversion holds its input's voltage as it starts. The chip does not know
//! that voltage: one that needs it says so ([`Adc::wanted`]) and waits for
//! [`Adc::give`].

use super::memory::BusFault;

/// `ADC_AVDD`, which a Pico feeds from its 3.3 V: what full scale is.
pub const REFERENCE: f64 = 3.3;
/// The input the temperature sensor is.
const SENSOR: u32 = 4;
/// A conversion takes 96 cycles of the 48 MHz of `clk_adc`: 2 us of the core's
/// 125 MHz.
pub const CONVERSION: u64 = 250;
const FIFO: usize = 4;

const EN: u32 = 1 << 0;
const TS_EN: u32 = 1 << 1;
const START_ONCE: u32 = 1 << 2;
const START_MANY: u32 = 1 << 3;
const READY: u32 = 1 << 8;
const ERR_STICKY: u32 = 1 << 10;

const FCS_EN: u32 = 1 << 0;
const FCS_SHIFT: u32 = 1 << 1;
const FCS_UNDER: u32 = 1 << 10;
const FCS_OVER: u32 = 1 << 11;

#[derive(Debug, Clone, Copy)]
struct Conversion {
    started: u64,
    input: u32,
    /// What it holds, once the circuit has said.
    value: Option<u16>,
}

#[derive(Debug, Clone, Default)]
pub struct Adc {
    control: u32,
    fifo_control: u32,
    divider: u32,
    enabled_interrupt: u32,
    forced_interrupt: u32,
    result: u16,
    fifo: [u16; FIFO],
    level: usize,
    converting: Option<Conversion>,
    /// The pins that are on the circuit, a bit for each input.
    wired: u32,
    /// The temperature of the circuit, in kelvin.
    temperature: f64,
}

/// What the converter makes of `volts`.
pub fn code(volts: f64) -> u16 {
    (volts / REFERENCE * 4096.0).clamp(0.0, 4095.0) as u16
}

impl Adc {
    /// Connect the inputs of `wired` to the circuit, which is at `temperature`.
    pub fn connect(&mut self, wired: u32, temperature: f64) {
        self.wired = wired;
        self.temperature = temperature;
    }

    /// The input a conversion is waiting for the voltage of, and the cycle it
    /// started at.
    pub fn wanted(&self) -> Option<(u64, usize)> {
        let conversion = self.converting.filter(|c| c.value.is_none())?;
        Some((conversion.started, conversion.input as usize))
    }

    /// The voltage the waiting conversion holds.
    pub fn give(&mut self, volts: f64) {
        if let Some(conversion) = self.converting.as_mut() {
            conversion.value = Some(code(volts));
        }
    }

    fn start(&mut self, cycle: u64) {
        let input = self.control >> 12 & 7;
        let value = if input == SENSOR {
            // 0.706 V at 27 C, and 1.721 mV less for each degree more.
            let celsius = if self.temperature > 0.0 { self.temperature - 273.15 } else { 27.0 };
            let volts = 0.706 - (celsius - 27.0) * 0.001721;
            Some(if self.control & TS_EN != 0 { code(volts) } else { 0 })
        } else if self.wired >> input & 1 == 0 {
            Some(0)
        } else {
            None
        };
        self.converting = Some(Conversion { started: cycle, input, value });
    }

    /// Core cycles from one conversion's start to the next's, running free.
    fn spacing(&self) -> u64 {
        // `DIV` counts cycles of 48 MHz, in 256ths, on top of one.
        ((u64::from(self.divider) + 256) * 125 / (48 * 256)).max(CONVERSION)
    }

    #[inline]
    pub fn next_event(&self) -> u64 {
        match self.converting {
            Some(conversion) => conversion.started + self.free_or(CONVERSION),
            None => u64::MAX,
        }
    }

    /// Running free, a conversion is over when the next one starts.
    fn free_or(&self, once: u64) -> u64 {
        if self.control & START_MANY != 0 { self.spacing() } else { once }
    }

    /// Finish the conversions due by `cycle`.
    pub fn advance(&mut self, cycle: u64) {
        let due = self.next_event();
        if due > cycle {
            return;
        }
        let Some(done) = self.converting.take() else { return };
        self.result = done.value.unwrap_or(0);
        if self.fifo_control & FCS_EN != 0 {
            if self.level == FIFO {
                self.fifo_control |= FCS_OVER;
            } else {
                let shift = if self.fifo_control & FCS_SHIFT != 0 { 4 } else { 0 };
                self.fifo[self.level] = self.result >> shift;
                self.level += 1;
            }
        }
        // The next input of a round robin.
        let round = self.control >> 16 & 0x1F;
        if round != 0 {
            let at = self.control >> 12 & 7;
            let next = (1..=5).map(|i| (at + i) % 5).find(|i| round >> i & 1 != 0);
            self.control = self.control & !(7 << 12) | next.unwrap_or(at) << 12;
        }
        if self.control & START_MANY != 0 {
            self.start(due);
        }
    }

    /// The FIFO's interrupt: as many results as `THRESH` asks for.
    fn raised(&self) -> u32 {
        let threshold = (self.fifo_control >> 24 & 0xF) as usize;
        u32::from(self.fifo_control & FCS_EN != 0 && self.level >= threshold.max(1))
    }

    pub fn interrupting(&self) -> bool {
        (self.raised() & self.enabled_interrupt | self.forced_interrupt) != 0
    }

    pub fn read(&mut self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            0x00 => {
                let ready = self.control & EN != 0 && self.converting.is_none();
                self.control | if ready { READY } else { 0 }
            }
            0x04 => self.result.into(),
            0x08 => {
                let empty = u32::from(self.level == 0) << 8;
                let full = u32::from(self.level == FIFO) << 9;
                self.fifo_control | empty | full | (self.level as u32) << 16
            }
            0x0C => {
                if self.level == 0 {
                    self.fifo_control |= FCS_UNDER;
                    0
                } else {
                    let first = self.fifo[0];
                    self.fifo.copy_within(1.., 0);
                    self.level -= 1;
                    first.into()
                }
            }
            0x10 => self.divider,
            0x14 => self.raised(),
            0x18 => self.enabled_interrupt,
            0x1C => self.forced_interrupt,
            0x20 => self.raised() & self.enabled_interrupt | self.forced_interrupt,
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, offset: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        match offset {
            0x00 => {
                let sticky = self.control & ERR_STICKY & !value;
                self.control = value & 0x001F_700B | sticky;
                if self.control & EN == 0 {
                    self.converting = None;
                } else if self.converting.is_none() && value & (START_ONCE | START_MANY) != 0 {
                    self.start(cycle);
                }
            }
            0x08 => {
                let errors = self.fifo_control & (FCS_UNDER | FCS_OVER) & !value;
                self.fifo_control = value & 0x0F00_000F | errors;
                if self.fifo_control & FCS_EN == 0 {
                    self.level = 0;
                }
            }
            0x10 => self.divider = value & 0x00FF_FFFF,
            0x18 => self.enabled_interrupt = value & 1,
            0x1C => self.forced_interrupt = value & 1,
            _ => return Err(BusFault),
        }
        Ok(())
    }
}
