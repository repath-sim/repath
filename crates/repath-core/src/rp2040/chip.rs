//! Everything a core reaches: memory, the SIO, the pins' registers and its own
//! private peripherals. An address of anything else faults.

use super::adc::Adc;
use super::clocks::Clocks;
use super::gpio::Gpio;
use super::memory::{Bus, BusFault, Memory};
use super::ppb::Ppb;
use super::pwm::Pwm;
use super::sio::Sio;
use super::timer::Timer;

const SIO: u32 = 0xD000_0000;
const PPB: u32 = 0xE000_E000;
/// The flash's serial interface and cache, and the pads of its pins: what the
/// boot stage and the SDK's flash functions go through. They are kept and read
/// back, and always ready.
const XIP_CTRL: u32 = 0x1400_0000;
const XIP_SSI: u32 = 0x1800_0000;
const IO_QSPI: u32 = 0x4001_8000;
const PADS_QSPI: u32 = 0x4002_0000;
const SYSINFO: u32 = 0x4000_0000;
const CLOCKS: u32 = 0x4000_8000;
const RESETS: u32 = 0x4000_C000;
const IO_BANK0: u32 = 0x4001_4000;
const PADS_BANK0: u32 = 0x4001_C000;
const XOSC: u32 = 0x4002_4000;
const PLL_SYS: u32 = 0x4002_8000;
const PLL_USB: u32 = 0x4002_C000;
const ADC: u32 = 0x4004_C000;
const PWM: u32 = 0x4005_0000;
const TIMER: u32 = 0x4005_4000;
const WATCHDOG: u32 = 0x4005_8000;
/// `USB.SIE_CTRL`, which start-up code powers the unused port down with.
const USB_SIE_CTRL: u32 = 0x5011_004C;
/// `IO_IRQ_BANK0`. The timer's four alarms are the first four.
const GPIO_IRQ: u32 = 13;
const ADC_IRQ: u32 = 22;
const PWM_IRQ: u32 = 4;

#[derive(Debug, Clone)]
pub struct Chip {
    pub memory: Memory,
    pub gpio: Gpio,
    pub sio: Sio,
    pub ppb: Ppb,
    pub clocks: Clocks,
    pub timer: Timer,
    pub adc: Adc,
    pub pwm: Pwm,
    /// The cycle of a change on a pin that was made by time and not by the
    /// program, which the core may have run a little past.
    pub changed_at: Option<u64>,
    usb_control: u32,
    /// What was written to the flash's registers.
    flash_registers: Vec<(u32, u32)>,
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
            clocks: Clocks::default(),
            timer: Timer::default(),
            adc: Adc::default(),
            pwm: Pwm::default(),
            changed_at: None,
            usb_control: 0,
            flash_registers: Vec::new(),
            cycle: 0,
            running: 0,
            touched: false,
        }
    }

    /// Bring the pins and the interrupt lines up to what the peripherals say.
    pub fn settle(&mut self) {
        self.pwm.connect(self.gpio.on_pwm(), self.cycle);
        // With an edge still to come out, the pins stay as the one before it
        // left them: [`Self::advance`] puts each out in turn.
        if self.pwm.next_event() > self.cycle {
            self.gpio.set_pwm(self.pwm.levels(self.cycle));
        }
        self.ppb.set_line(PWM_IRQ, self.pwm.interrupting());
        self.ppb.set_line(GPIO_IRQ, self.gpio.interrupting());
        self.ppb.set_line(ADC_IRQ, self.adc.interrupting());
        let alarms = self.timer.lines();
        for n in 0..4 {
            self.ppb.set_line(n, alarms & 1 << n != 0);
        }
    }

    /// The cycle something is next due at.
    #[inline]
    pub fn next_event(&self) -> u64 {
        let peripherals = self.timer.next_event().min(self.adc.next_event());
        self.ppb.next_event().min(peripherals).min(self.pwm.next_event())
    }

    /// Do what is due by now.
    pub fn advance(&mut self) {
        self.ppb.advance(self.cycle);
        // One edge of the PWM at a time, each at its own cycle, so that none is
        // lost to a core that went past it.
        let edge = self.pwm.next_event();
        if edge <= self.cycle {
            self.pwm.sync(edge);
            self.gpio.set_pwm(self.pwm.levels(edge));
            self.ppb.set_line(PWM_IRQ, self.pwm.interrupting());
            self.changed_at = Some(edge);
            self.touched = true;
        }
        if self.timer.next_event().min(self.adc.next_event()) <= self.cycle {
            self.timer.advance(self.cycle);
            self.adc.advance(self.cycle);
            self.settle();
        }
    }

    /// The registers outside memory, which are reached a word at a time.
    fn register(&mut self, address: u32) -> Result<u32, BusFault> {
        match address & 0xFFFF_C000 {
            SIO => match address - SIO {
                offset @ 0x004..=0x02C => self.gpio.read_sio(offset),
                offset => self.sio.read(offset),
            },
            // `CHIP_ID` of a B2, and `PLATFORM`: a chip, not an FPGA.
            SYSINFO if address & 0xFFF == 0x0 => Ok(0x2000_2927),
            SYSINFO if address & 0xFFF == 0x4 => Ok(2),
            CLOCKS => self.clocks.read(address & 0xFFF),
            RESETS => self.clocks.read_resets(address & 0xFFF),
            IO_BANK0 => self.gpio.read_io(address & 0xFFF),
            PADS_BANK0 => self.gpio.read_pad(address & 0xFFF),
            XOSC => self.clocks.read_xosc(address & 0xFFF),
            PLL_SYS => self.clocks.read_pll(0, address & 0xFFF),
            PLL_USB => self.clocks.read_pll(1, address & 0xFFF),
            // Reading the FIFO takes from it, which can end its interrupt.
            ADC => {
                let value = self.adc.read(address & 0xFFF)?;
                self.touched |= address & 0xFFF == 0x0C;
                Ok(value)
            }
            PWM => self.pwm.read(address & 0xFFF, self.cycle),
            TIMER => self.timer.read(address & 0xFFF, self.cycle),
            WATCHDOG => self.timer.read_watchdog(address & 0xFFF),
            _ if address == USB_SIE_CTRL => Ok(self.usb_control),
            // Its transmit FIFO empty and not full, its receive one with a byte.
            XIP_SSI if address & 0xFFF == 0x28 => Ok(0b1110),
            // The flash's status: quad mode on already.
            XIP_SSI if address & 0xFFF == 0x60 => Ok(2),
            // The cache flushed and its FIFO empty.
            XIP_CTRL if address & 0xFFF == 0x8 => Ok(0b11),
            XIP_CTRL | XIP_SSI | IO_QSPI | PADS_QSPI => Ok(self.flash_register(address)),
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
            block if block >> 20 == 0x400 => {
                let offset = address & 0xFFF;
                let value = match address >> 12 & 3 {
                    0 => value,
                    how => {
                        let old = self.register(block | offset)?;
                        match how {
                            1 => old ^ value,
                            2 => old | value,
                            _ => old & !value,
                        }
                    }
                };
                self.peripheral(block, offset, value)
            }
            _ if address & 0xFFFF_F000 == PPB => self.ppb.write(address, value, self.cycle),
            XIP_CTRL | XIP_SSI => {
                self.set_flash_register(address, value);
                Ok(())
            }
            _ if address & !0x3000 == USB_SIE_CTRL => {
                self.usb_control = match address >> 12 & 3 {
                    0 => value,
                    1 => self.usb_control ^ value,
                    2 => self.usb_control | value,
                    _ => self.usb_control & !value,
                };
                Ok(())
            }
            _ => Err(BusFault),
        }
    }

    fn flash_register(&self, address: u32) -> u32 {
        self.flash_registers.iter().find(|(at, _)| *at == address).map_or(0, |&(_, value)| value)
    }

    fn set_flash_register(&mut self, address: u32, value: u32) {
        match self.flash_registers.iter_mut().find(|(at, _)| *at == address) {
            Some(register) => register.1 = value,
            None => self.flash_registers.push((address, value)),
        }
    }

    fn peripheral(&mut self, block: u32, offset: u32, value: u32) -> Result<(), BusFault> {
        match block {
            IO_QSPI | PADS_QSPI => {
                self.set_flash_register(block | offset, value);
                Ok(())
            }
            CLOCKS => self.clocks.write(offset, value),
            RESETS => self.clocks.write_resets(offset, value),
            IO_BANK0 => self.gpio.write_io(offset, value),
            PADS_BANK0 => self.gpio.write_pad(offset, value),
            XOSC => self.clocks.write_xosc(offset, value),
            PLL_SYS => self.clocks.write_pll(0, offset, value),
            PLL_USB => self.clocks.write_pll(1, offset, value),
            ADC => self.adc.write(offset, value, self.cycle),
            PWM => self.pwm.write(offset, value, self.cycle),
            TIMER => self.timer.write(offset, value, self.cycle),
            WATCHDOG => self.timer.write_watchdog(offset, value, self.cycle),
            _ => Err(BusFault),
        }
    }
}

/// Whether `address` is in the ROM, the flash or the SRAM.
#[inline]
fn in_memory(address: u32) -> bool {
    address < XIP_CTRL || address >> 28 == 2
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
