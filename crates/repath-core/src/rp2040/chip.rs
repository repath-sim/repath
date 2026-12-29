//! Everything a core reaches: memory, the SIO, the pins' registers and its own
//! private peripherals. An address of anything else faults.

use std::sync::Arc;

use super::adc::Adc;
use super::clocks::Clocks;
use super::gpio::{FUNCSEL_I2C, FUNCSEL_PWM, FUNCSEL_SPI, FUNCSEL_UART, Gpio};
use super::i2c::I2c;
use super::memory::{Bus, BusFault, Memory, USB_DPRAM};
use super::ppb::Ppb;
use super::pwm::Pwm;
use super::sio::Sio;
use super::spi::Spi;
use super::timer::Timer;
use super::uart::Uart;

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
const UART0: u32 = 0x4003_4000;
const UART1: u32 = 0x4003_8000;
const SPI0: u32 = 0x4003_C000;
const SPI1: u32 = 0x4004_0000;
const I2C0: u32 = 0x4004_4000;
const I2C1: u32 = 0x4004_8000;
const TIMER: u32 = 0x4005_4000;
const WATCHDOG: u32 = 0x4005_8000;
/// The registers of the USB controller, to `INTS`. No computer is on the port:
/// what a program sets is kept and read back, and no status or interrupt comes.
const USB: u32 = 0x5011_0000;
const USB_REGISTERS: usize = 0x9C / 4 + 1;
/// `MAIN_CTRL`, whose first bit turns the controller on.
const USB_MAIN_CTRL: usize = 0x40 / 4;
/// `SIE_STATUS`, `BUFF_STATUS`, `INTR` and `INTS`: what a computer would set.
const USB_STATUS: [usize; 4] = [0x50 / 4, 0x58 / 4, 0x8C / 4, 0x98 / 4];
/// `IO_IRQ_BANK0`. The timer's four alarms are the first four.
const GPIO_IRQ: u32 = 13;
const ADC_IRQ: u32 = 22;
const PWM_IRQ: u32 = 4;
const SPI_IRQ: u32 = 18;
const UART_IRQ: u32 = 20;
const I2C_IRQ: u32 = 23;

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
    pub uarts: [Uart; 2],
    spis: [Spi; 2],
    pub i2cs: [I2c; 2],
    /// The pins with no net to read, which are taken to be high.
    pub unread: u32,
    /// The pins of the functions in use, kept so as not to find them again.
    on_pwm: u32,
    on_uart: u32,
    on_spi: u32,
    on_i2c: u32,
    /// The cycle of a change on a pin that was made by time and not by the
    /// program, which the core may have run a little past.
    pub changed_at: Option<u64>,
    usb: Arc<[u32; USB_REGISTERS]>,
    /// The cycle at which the program turned the USB controller on.
    pub usb_since: Option<u64>,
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
            uarts: Default::default(),
            spis: Default::default(),
            i2cs: Default::default(),
            unread: 0,
            on_pwm: 0,
            on_uart: 0,
            on_spi: 0,
            on_i2c: 0,
            changed_at: None,
            usb: Arc::new([0; USB_REGISTERS]),
            usb_since: None,
            flash_registers: Vec::new(),
            cycle: 0,
            running: 0,
            touched: false,
        }
    }

    /// Bring the pins and the interrupt lines up to what the peripherals say.
    pub fn settle(&mut self) {
        self.pwm.connect(self.on_pwm, self.cycle);
        // With an edge still to come out, the pins stay as the one before it
        // left them: [`Self::advance`] puts each out in turn.
        if self.next_edge() > self.cycle {
            self.drive(self.cycle);
        }
        let levels = self.gpio.read_pins();
        for n in 0..self.uarts.len() {
            // Of the pins given to it, the lowest it receives on.
            let pins = self.on_uart & uart_pins(n, 1);
            let level = pins == 0 || levels & pins & pins.wrapping_neg() != 0;
            self.uarts[n].input(level, self.cycle);
        }
        self.interrupt_lines();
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
        self.ppb.next_event().min(peripherals).min(self.next_edge())
    }

    /// Do what is due by now.
    pub fn advance(&mut self) {
        self.ppb.advance(self.cycle);
        // One edge of the PWM or a serial port at a time, each at its own
        // cycle, so that none is lost to a core that went past it.
        let edge = self.next_edge();
        if edge <= self.cycle {
            if self.pwm.next_event() <= edge {
                self.pwm.sync(edge);
            }
            for uart in &mut self.uarts {
                if uart.next_event() <= edge {
                    uart.advance(edge);
                }
            }
            for n in 0..self.spis.len() {
                if self.spis[n].next_event() <= edge {
                    // The level on the pin it receives on, the lowest of them.
                    let pins = self.on_spi & spi_pins(n, 0);
                    let input = self.gpio.read_pins() & pins & pins.wrapping_neg() != 0;
                    self.spis[n].advance(edge, input);
                }
            }
            for n in 0..self.i2cs.len() {
                if self.i2cs[n].next_event() <= edge {
                    // Both its lines high where it does not pull them itself:
                    // one it does says nothing about its pull-up.
                    let high = self.gpio.read_pins() | self.gpio.pulled_up() | self.unread;
                    let (sda, scl) = self.i2cs[n].pulls();
                    let up = [(0, sda), (1, scl)].into_iter().all(|(signal, pulled)| {
                        let pins = self.on_i2c & i2c_pins(n, signal);
                        pulled || pins == 0 || high & pins != 0
                    });
                    self.i2cs[n].advance(edge, up);
                }
            }
            self.drive(edge);
            self.interrupt_lines();
            self.changed_at = Some(edge);
            self.touched = true;
        }
        if self.timer.next_event().min(self.adc.next_event()) <= self.cycle {
            self.timer.advance(self.cycle);
            self.adc.advance(self.cycle);
            self.settle();
        }
    }

    /// The next thing the PWM or a serial port does.
    fn next_edge(&self) -> u64 {
        let uarts = self.uarts[0].next_event().min(self.uarts[1].next_event());
        let spis = self.spis[0].next_event().min(self.spis[1].next_event());
        let i2cs = self.i2cs[0].next_event().min(self.i2cs[1].next_event());
        self.pwm.next_event().min(uarts).min(spis).min(i2cs)
    }

    /// Put what the peripherals put out on their pins, as of `cycle`.
    fn drive(&mut self, cycle: u64) {
        let mut enable = self.on_pwm;
        let mut out = if self.on_pwm != 0 { self.pwm.levels(cycle) } else { 0 };
        for n in 0..self.uarts.len() {
            let pins = self.on_uart & uart_pins(n, 0);
            enable |= pins;
            if self.uarts[n].output() {
                out |= pins;
            }
        }
        for (n, spi) in self.spis.iter().enumerate() {
            let levels = [(1, spi.select()), (2, spi.clock()), (3, spi.output())];
            for (signal, level) in levels {
                let pins = self.on_spi & spi_pins(n, signal);
                enable |= pins;
                if level {
                    out |= pins;
                }
            }
        }
        // I2C's lines are pulled low or let go.
        for (n, i2c) in self.i2cs.iter().enumerate() {
            let (sda, scl) = i2c.pulls();
            for (signal, pulled) in [(0, sda), (1, scl)] {
                if pulled {
                    enable |= self.on_i2c & i2c_pins(n, signal);
                }
            }
        }
        self.gpio.set_peripherals(enable, out);
    }

    fn interrupt_lines(&mut self) {
        self.ppb.set_line(PWM_IRQ, self.pwm.interrupting());
        for n in 0..self.uarts.len() {
            self.ppb.set_line(UART_IRQ + n as u32, self.uarts[n].interrupting());
            self.ppb.set_line(SPI_IRQ + n as u32, self.spis[n].interrupting());
            self.ppb.set_line(I2C_IRQ + n as u32, self.i2cs[n].interrupting());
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
            // Reading takes a byte or clears a flag.
            I2C0 | I2C1 => {
                let n = usize::from(address & 0xFFFF_C000 == I2C1);
                let value = self.i2cs[n].read(address & 0xFFF)?;
                self.touched |= matches!(address & 0xFFF, 0x10 | 0x40..=0x68);
                Ok(value)
            }
            SPI0 | SPI1 => {
                let n = usize::from(address & 0xFFFF_C000 == SPI1);
                let value = self.spis[n].read(address & 0xFFF)?;
                self.touched |= address & 0xFFF == 8;
                Ok(value)
            }
            // Reading `DR` takes a byte, which can end an interrupt.
            UART0 | UART1 => {
                let n = usize::from(address & 0xFFFF_C000 == UART1);
                let value = self.uarts[n].read(address & 0xFFF)?;
                self.touched |= address & 0xFFF == 0;
                Ok(value)
            }
            TIMER => self.timer.read(address & 0xFFF, self.cycle),
            WATCHDOG => self.timer.read_watchdog(address & 0xFFF),
            // Its transmit FIFO empty and not full, its receive one with a byte.
            XIP_SSI if address & 0xFFF == 0x28 => Ok(0b1110),
            // The flash's status: quad mode on already.
            XIP_SSI if address & 0xFFF == 0x60 => Ok(2),
            // The cache flushed and its FIFO empty.
            XIP_CTRL if address & 0xFFF == 0x8 => Ok(0b11),
            XIP_CTRL | XIP_SSI | IO_QSPI | PADS_QSPI => Ok(self.flash_register(address)),
            _ if address & 0xFFFF_F000 == PPB => self.ppb.read(address, self.cycle, self.running),
            _ => usb_register(address)
                .map(|n| if USB_STATUS.contains(&n) { 0 } else { self.usb[n] })
                .ok_or(BusFault),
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
            _ => {
                let n = usb_register(address).ok_or(BusFault)?;
                let register = &mut Arc::make_mut(&mut self.usb)[n];
                *register = match address >> 12 & 3 {
                    0 => value,
                    1 => *register ^ value,
                    2 => *register | value,
                    _ => *register & !value,
                };
                if n == USB_MAIN_CTRL && *register & 1 != 0 {
                    self.usb_since.get_or_insert(self.cycle);
                }
                Ok(())
            }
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
            IO_BANK0 => {
                self.gpio.write_io(offset, value)?;
                self.on_pwm = self.gpio.on(FUNCSEL_PWM);
                self.on_uart = self.gpio.on(FUNCSEL_UART);
                self.on_spi = self.gpio.on(FUNCSEL_SPI);
                self.on_i2c = self.gpio.on(FUNCSEL_I2C);
                Ok(())
            }
            PADS_BANK0 => self.gpio.write_pad(offset, value),
            XOSC => self.clocks.write_xosc(offset, value),
            PLL_SYS => self.clocks.write_pll(0, offset, value),
            PLL_USB => self.clocks.write_pll(1, offset, value),
            ADC => self.adc.write(offset, value, self.cycle),
            PWM => self.pwm.write(offset, value, self.cycle),
            UART0 => self.uarts[0].write(offset, value, self.cycle),
            UART1 => self.uarts[1].write(offset, value, self.cycle),
            SPI0 => self.spis[0].write(offset, value, self.cycle),
            SPI1 => self.spis[1].write(offset, value, self.cycle),
            I2C0 => self.i2cs[0].write(offset, value, self.cycle),
            I2C1 => self.i2cs[1].write(offset, value, self.cycle),
            TIMER => self.timer.write(offset, value, self.cycle),
            WATCHDOG => self.timer.write_watchdog(offset, value, self.cycle),
            _ => Err(BusFault),
        }
    }
}

/// The pins UART `n` can use for its signal: 0 to send, 1 to receive.
fn uart_pins(n: usize, signal: u32) -> u32 {
    // UART0 on GP0, GP12, GP16 and GP28 with the pins after them, UART1 on GP4,
    // GP8, GP20 and GP24.
    let first: u32 = if n == 0 { 0x1001_1001 } else { 0x0110_0110 };
    first << signal
}

/// The pins SPI port `n` can use for its signal: 0 `RX`, 1 `CSn`, 2 `SCK`,
/// 3 `TX`.
fn spi_pins(n: usize, signal: u32) -> u32 {
    // SPI0 on GP0 to GP7 and GP16 to GP23, SPI1 on the rest, four by four.
    let first: u32 = if n == 0 { 0x0011_0011 } else { 0x1100_1100 };
    first << signal
}

/// The pins I2C controller `n` can use for its signal: 0 `SDA`, 1 `SCL`.
fn i2c_pins(n: usize, signal: u32) -> u32 {
    // Every fourth pin, `SDA` on the even ones of GP0 to GP29.
    (0x1111_1111 << (2 * n as u32 + signal)) & 0x3FFF_FFFF
}

/// Whether `address` is in the ROM, the flash or the SRAM.
#[inline]
fn in_memory(address: u32) -> bool {
    address < XIP_CTRL || address >> 28 == 2 || address >> 12 == USB_DPRAM >> 12
}

/// The register of the USB controller at `address` or at one of its aliases.
fn usb_register(address: u32) -> Option<usize> {
    let n = (address & !0x3000).wrapping_sub(USB) as usize / 4;
    (n < USB_REGISTERS).then_some(n)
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
