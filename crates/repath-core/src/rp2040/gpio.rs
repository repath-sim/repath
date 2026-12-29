//! The thirty pins: what the SIO drives, what `IO_BANK0` connects to them, how
//! their pads pull, and the interrupts their edges and levels raise.

use super::memory::BusFault;

/// How many pins there are.
pub const GPIOS: usize = 30;
const ALL: u32 = (1 << GPIOS) - 1;

/// `FUNCSEL` of the functions that reach pins here.
pub const FUNCSEL_SPI: u32 = 1;
pub const FUNCSEL_UART: u32 = 2;
pub const FUNCSEL_I2C: u32 = 3;
pub const FUNCSEL_PWM: u32 = 4;
const FUNCSEL_SIO: u32 = 5;
const FUNCSEL_NONE: u32 = 0x1F;
/// A pad out of reset: input enabled, pulled down.
const PAD_RESET: u32 = 0x56;

const PAD_OUTPUT_DISABLE: u32 = 0x80;
const PAD_INPUT_ENABLE: u32 = 0x40;
const PAD_PULL_UP: u32 = 0x08;
const PAD_PULL_DOWN: u32 = 0x04;

/// What the chip does to its pins, a bit for each.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Pins {
    /// The pins driven, and the level of each.
    pub driven: u32,
    pub high: u32,
    pub pulled_up: u32,
    pub pulled_down: u32,
}

#[derive(Debug, Clone)]
pub struct Gpio {
    /// `GPIO_OUT` and `GPIO_OE`.
    out: u32,
    output_enable: u32,
    /// `GPIOx_CTRL` and the pad of each pin.
    control: [u32; GPIOS],
    pads: [u32; GPIOS],
    /// The pins each of those gives to the SIO, lets drive, pulls and lets read.
    on_sio: u32,
    output_disabled: u32,
    input_enabled: u32,
    pulled_up: u32,
    pulled_down: u32,
    /// The pins a peripheral drives, and the level it puts on each.
    peripheral_enable: u32,
    peripheral_out: u32,
    /// The level at each pin that the chip does not drive itself, the pins
    /// nothing does, and the level each of those was last given.
    outside: u32,
    floating: u32,
    kept: u32,
    /// `INTR`, `PROC0_INTE` and `PROC0_INTF`: four bits for each pin, eight pins
    /// to a word. The level bits of `INTR` follow the pin; the edge ones stay.
    edges: [u32; 4],
    enable: [u32; 4],
    force: [u32; 4],
}

impl Default for Gpio {
    fn default() -> Self {
        let mut gpio = Self {
            out: 0,
            output_enable: 0,
            control: [FUNCSEL_NONE; GPIOS],
            pads: [PAD_RESET; GPIOS],
            on_sio: 0,
            output_disabled: 0,
            input_enabled: 0,
            pulled_up: 0,
            pulled_down: 0,
            peripheral_enable: 0,
            peripheral_out: 0,
            outside: 0,
            floating: 0,
            kept: 0,
            edges: [0; 4],
            enable: [0; 4],
            force: [0; 4],
        };
        gpio.connect();
        gpio
    }
}

impl Gpio {
    /// Work out the masks from the registers of each pin.
    fn connect(&mut self) {
        let mask =
            |test: &dyn Fn(usize) -> bool| (0..GPIOS).fold(0, |m, i| m | u32::from(test(i)) << i);
        self.on_sio = mask(&|i| self.control[i] & 0x1F == FUNCSEL_SIO);
        self.output_disabled = mask(&|i| self.pads[i] & PAD_OUTPUT_DISABLE != 0);
        self.input_enabled = mask(&|i| self.pads[i] & PAD_INPUT_ENABLE != 0);
        self.pulled_up = mask(&|i| self.pads[i] & PAD_PULL_UP != 0);
        self.pulled_down = mask(&|i| self.pads[i] & PAD_PULL_DOWN != 0);
    }

    fn driven(&self) -> u32 {
        let peripheral = self.peripheral_enable & !self.on_sio;
        (self.on_sio & self.output_enable | peripheral) & !self.output_disabled
    }

    /// What is put out on the pins that are driven.
    fn output(&self) -> u32 {
        self.out & self.on_sio | self.peripheral_out & !self.on_sio
    }

    /// The pins given to the function `funcsel`, a bit for each.
    pub fn on(&self, funcsel: u32) -> u32 {
        (0..self.control.len())
            .filter(|&i| self.control[i] & 0x1F == funcsel)
            .fold(0, |mask, i| mask | 1 << i)
    }

    /// Set the pins the peripherals drive and the levels they put out.
    pub fn set_peripherals(&mut self, enable: u32, out: u32) {
        if self.peripheral_enable != enable || self.peripheral_out != out {
            let before = self.read_in();
            self.peripheral_enable = enable;
            self.peripheral_out = out;
            self.latch(before);
        }
    }

    /// The pins whose pads pull up.
    pub fn pulled_up(&self) -> u32 {
        self.pulled_up
    }

    /// The level at each pin, as the peripherals read it.
    pub fn read_pins(&self) -> u32 {
        self.read_in()
    }

    pub fn pins(&self) -> Pins {
        let driven = self.driven();
        Pins {
            driven,
            high: driven & self.output(),
            pulled_up: self.pulled_up,
            pulled_down: self.pulled_down,
        }
    }

    /// The level at each pad: the chip's own where it drives.
    fn level(&self) -> u32 {
        let driven = self.driven();
        (self.output() & driven) | (self.external() & !driven)
    }

    /// What a pin is at from outside. One nothing drives goes where its pad
    /// pulls it, or with both pulls on, the bus keeper, stays as it was.
    fn external(&self) -> u32 {
        let keeper = self.pulled_up & self.pulled_down;
        let pulled = self.pulled_up & !keeper | self.kept & keeper;
        self.outside & !self.floating | pulled & self.floating
    }

    /// `GPIO_IN`.
    pub fn read_in(&self) -> u32 {
        self.level() & self.input_enabled & ALL
    }

    /// Latch the edges between `before` and the levels now.
    fn latch(&mut self, before: u32) {
        let now = self.read_in();
        let mut changed = before ^ now;
        while changed != 0 {
            let pin = changed.trailing_zeros();
            let edge = if now >> pin & 1 != 0 { 8 } else { 4 };
            self.edges[pin as usize / 8] |= edge << (pin % 8 * 4);
            changed &= changed - 1;
        }
    }

    /// Set the levels the circuit puts on the pins.
    pub fn set_outside(&mut self, levels: u32, floating: u32) {
        let before = self.read_in();
        self.outside = levels & ALL;
        self.floating = floating & ALL;
        self.kept = self.kept & floating | levels & !floating;
        self.latch(before);
    }

    /// `INTR` for pins `8 * word` on: the edges latched and the levels now.
    fn raw(&self, word: usize) -> u32 {
        let levels = self.read_in() >> (word * 8);
        (0..8).fold(self.edges[word], |raw, i| {
            if word * 8 + i >= GPIOS {
                raw
            } else {
                raw | (if levels >> i & 1 != 0 { 2 } else { 1 }) << (i * 4)
            }
        })
    }

    fn status(&self, word: usize) -> u32 {
        self.raw(word) & self.enable[word] | self.force[word]
    }

    /// Whether `IO_IRQ_BANK0` is asserted.
    pub fn interrupting(&self) -> bool {
        (0..4).any(|word| self.enable[word] | self.force[word] != 0 && self.status(word) != 0)
    }

    /// The SIO's GPIO registers, at `offset` from its base.
    pub fn read_sio(&self, offset: u32) -> Result<u32, BusFault> {
        Ok(match offset {
            0x004 => self.read_in(),
            0x008 => 0,
            0x010 => self.out,
            0x014 | 0x018 | 0x01C | 0x024 | 0x028 | 0x02C => 0,
            0x020 => self.output_enable,
            _ => return Err(BusFault),
        })
    }

    pub fn write_sio(&mut self, offset: u32, value: u32) -> Result<(), BusFault> {
        let before = self.read_in();
        let value = value & ALL;
        match offset {
            0x010 => self.out = value,
            0x014 => self.out |= value,
            0x018 => self.out &= !value,
            0x01C => self.out ^= value,
            0x020 => self.output_enable = value,
            0x024 => self.output_enable |= value,
            0x028 => self.output_enable &= !value,
            0x02C => self.output_enable ^= value,
            _ => return Err(BusFault),
        }
        self.latch(before);
        Ok(())
    }

    /// `IO_BANK0`, at `offset` from its base.
    pub fn read_io(&self, offset: u32) -> Result<u32, BusFault> {
        let word = (offset as usize & 0xF) / 4;
        Ok(match offset {
            // GPIOx_STATUS: what the pad is driven with and what comes in.
            0x000..=0x0EC if offset & 7 == 0 => {
                let pin = offset as usize / 8;
                let pins = self.pins();
                let bit = |mask: u32, at: u32| (mask >> pin & 1) << at;
                bit(pins.high, 9)
                    | bit(pins.driven, 13)
                    | bit(self.read_in(), 17)
                    | bit(self.read_in(), 19)
            }
            0x000..=0x0EC if offset & 7 == 4 => self.control[offset as usize / 8],
            0x0F0..=0x0FC => self.raw(word),
            0x100..=0x10C => self.enable[word],
            0x110..=0x11C => self.force[word],
            0x120..=0x12C => self.status(word),
            _ => return Err(BusFault),
        })
    }

    pub fn write_io(&mut self, offset: u32, value: u32) -> Result<(), BusFault> {
        let before = self.read_in();
        let word = (offset as usize & 0xF) / 4;
        match offset {
            0x000..=0x0EC if offset & 7 == 4 => {
                self.control[offset as usize / 8] = value;
                self.connect();
            }
            // Writing a one clears a latched edge.
            0x0F0..=0x0FC => self.edges[word] &= !(value & 0xCCCC_CCCC),
            0x100..=0x10C => self.enable[word] = value,
            0x110..=0x11C => self.force[word] = value,
            _ => return Err(BusFault),
        }
        self.latch(before);
        Ok(())
    }

    /// `PADS_BANK0`, at `offset` from its base.
    pub fn read_pad(&self, offset: u32) -> Result<u32, BusFault> {
        match offset {
            // VOLTAGE_SELECT.
            0x00 => Ok(0),
            0x04..=0x78 => Ok(self.pads[offset as usize / 4 - 1]),
            _ => Err(BusFault),
        }
    }

    pub fn write_pad(&mut self, offset: u32, value: u32) -> Result<(), BusFault> {
        let before = self.read_in();
        match offset {
            0x00 => {}
            0x04..=0x78 => {
                self.pads[offset as usize / 4 - 1] = value & 0xFF;
                self.connect();
            }
            _ => return Err(BusFault),
        }
        self.latch(before);
        Ok(())
    }
}
