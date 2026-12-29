//! Everything a core reaches: memory, the SIO, the pins' registers and its own
//! private peripherals. An address of anything else faults.

use super::gpio::Gpio;
use super::memory::{Bus, BusFault, Memory};
use super::ppb::Ppb;
use super::sio::Sio;

const SIO: u32 = 0xD000_0000;
const PPB: u32 = 0xE000_E000;
const IO_BANK0: u32 = 0x4001_4000;
const PADS_BANK0: u32 = 0x4001_C000;
/// `IO_IRQ_BANK0`.
const GPIO_IRQ: u32 = 13;

#[derive(Debug, Clone)]
pub struct Chip {
    pub memory: Memory,
    pub gpio: Gpio,
    pub sio: Sio,
    pub ppb: Ppb,
    pub cycle: u64,
    /// The exception the core is handling, for `ICSR`.
    pub running: u32,
    /// A peripheral was written: the pins or the interrupts may be different.
    pub touched: bool,
}

impl Chip {
    pub fn new(memory: Memory, vectors: u32) -> Self {
        Self {
            memory,
            gpio: Gpio::default(),
            sio: Sio::default(),
            ppb: Ppb::new(vectors),
            cycle: 0,
            running: 0,
            touched: false,
        }
    }

    /// Bring the interrupt lines up to what the peripherals say.
    pub fn settle(&mut self) {
        self.ppb.set_line(GPIO_IRQ, self.gpio.interrupting());
    }

    /// The registers outside memory, which are reached a word at a time.
    fn register(&mut self, address: u32) -> Result<u32, BusFault> {
        match address & 0xFFFF_C000 {
            SIO => match address - SIO {
                offset @ 0x004..=0x02C => self.gpio.read_sio(offset),
                offset => self.sio.read(offset),
            },
            IO_BANK0 => self.gpio.read_io(address & 0xFFF),
            PADS_BANK0 => self.gpio.read_pad(address & 0xFFF),
            _ if address & 0xFFFF_F000 == PPB => self.ppb.read(address, self.cycle, self.running),
            _ => Err(BusFault),
        }
    }

    fn set_register(&mut self, address: u32, value: u32) -> Result<(), BusFault> {
        self.touched = true;
        match address & 0xFFFF_C000 {
            SIO => match address - SIO {
                offset @ 0x004..=0x02C => self.gpio.write_sio(offset, value),
                offset => self.sio.write(offset, value),
            },
            // Above a peripheral of the APB, its registers again, written by
            // exclusive or, by setting bits and by clearing them.
            block @ (IO_BANK0 | PADS_BANK0) => {
                let value = match address >> 12 & 3 {
                    0 => value,
                    how => {
                        let old = self.register(block | address & 0xFFF)?;
                        match how {
                            1 => old ^ value,
                            2 => old | value,
                            _ => old & !value,
                        }
                    }
                };
                if block == IO_BANK0 {
                    self.gpio.write_io(address & 0xFFF, value)
                } else {
                    self.gpio.write_pad(address & 0xFFF, value)
                }
            }
            _ if address & 0xFFFF_F000 == PPB => self.ppb.write(address, value, self.cycle),
            _ => Err(BusFault),
        }
    }
}

/// Whether `address` is in flash or SRAM.
#[inline]
fn in_memory(address: u32) -> bool {
    address < 0x4000_0000
}

impl Bus for Chip {
    #[inline]
    fn fetch(&mut self, address: u32) -> Result<u16, BusFault> {
        self.memory.fetch(address)
    }

    #[inline]
    fn read8(&mut self, address: u32) -> Result<u8, BusFault> {
        self.memory.read8(address)
    }

    #[inline]
    fn read16(&mut self, address: u32) -> Result<u16, BusFault> {
        self.memory.read16(address)
    }

    #[inline]
    fn read32(&mut self, address: u32) -> Result<u32, BusFault> {
        if in_memory(address) { self.memory.read32(address) } else { self.register(address) }
    }

    #[inline]
    fn write8(&mut self, address: u32, value: u8) -> Result<(), BusFault> {
        self.memory.write8(address, value)
    }

    #[inline]
    fn write16(&mut self, address: u32, value: u16) -> Result<(), BusFault> {
        self.memory.write16(address, value)
    }

    #[inline]
    fn write32(&mut self, address: u32, value: u32) -> Result<(), BusFault> {
        if in_memory(address) {
            self.memory.write32(address, value)
        } else {
            self.set_register(address, value)
        }
    }
}
