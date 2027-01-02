//! What tells one AVR from another: memory sizes, pins, vectors, and which
//! peripherals there are.
//!
//! The machine is written once and compiled for each chip, every one of these a
//! constant by then: a chip pays nothing for what only another one has. Where a
//! register is the same thing on two chips it is at the same address on both, so
//! a chip says only what it has more of. An ATtiny85 is the exception, and has a
//! map of its own in `machine/tiny.rs`.
//!
//! The numbers are the datasheets': ATmega48A/PA/88A/PA/168A/PA/328/P (DS40002061),
//! ATmega640/1280/1281/2560/2561 (Atmel-2549Q) and ATtiny25/45/85 (Atmel-2586).

use std::fmt::Debug;
use std::ops::{BitAnd, BitAndAssign, BitOr, BitOrAssign, BitXor, IndexMut, Not};

use super::adc::Inputs;
use super::machine::Usart;
use super::timer::{ICF, OCFA, TOV, Timer};
use super::timer1::{OCF1A, TOV1};

/// One bit for each port pin of a chip, pin `port * 8 + bit`.
pub trait Bits:
    Copy
    + Eq
    + Default
    + Debug
    + Not<Output = Self>
    + BitAnd<Output = Self>
    + BitOr<Output = Self>
    + BitXor<Output = Self>
    + BitAndAssign
    + BitOrAssign
    + 'static
{
    fn pin(n: u32) -> Self;
    /// The eight pins of port `p`, as `byte` has them.
    fn port(p: usize, byte: u8) -> Self;
    /// Port `p`'s eight pins.
    fn byte(self, p: usize) -> u8;

    fn any(self) -> bool {
        self != Self::default()
    }

    fn when(self, on: bool) -> Self {
        if on { self } else { Self::default() }
    }
}

macro_rules! bits {
    ($($t:ty),*) => {$(
        impl Bits for $t {
            #[inline]
            fn pin(n: u32) -> Self {
                1 << n
            }
            #[inline]
            fn port(p: usize, byte: u8) -> Self {
                Self::from(byte) << (8 * p)
            }
            #[inline]
            fn byte(self, p: usize) -> u8 {
                (self >> (8 * p)) as u8
            }
        }
    )*};
}
bits!(u32, u128);

/// An array whose length is the chip's.
pub trait Bank<T>: Clone + IndexMut<usize, Output = T> + AsRef<[T]> + AsMut<[T]> {
    fn build(each: impl FnMut(usize) -> T) -> Self;
}

impl<T: Clone, const N: usize> Bank<T> for [T; N] {
    fn build(each: impl FnMut(usize) -> T) -> Self {
        std::array::from_fn(each)
    }
}

/// The pins of the SPI.
#[derive(Debug, Clone, Copy)]
pub struct SpiPins {
    pub ss: u32,
    pub sck: u32,
    pub mosi: u32,
    pub miso: u32,
}

/// What can ask for an interrupt. The number is which of its kind.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    External(u8),
    PinChange(u8),
    Watchdog,
    /// A timer, and its flag.
    Timer(u8, u8),
    Spi,
    Received(u8),
    DataEmpty(u8),
    Sent(u8),
    Adc,
    Eeprom,
    Twi,
    /// An ATtiny85's USI: a START on the wires, and its counter running over.
    UsiStart,
    UsiOverflow,
}

/// The number of the first vector of each kind. Those of one kind follow each
/// other, in the order of [`Source`]'s numbers.
#[derive(Debug, Clone, Copy)]
pub struct Vectors {
    pub external: u8,
    pub pin_change: u8,
    pub watchdog: u8,
    /// By timer: a capture on a 16-bit one, then the compares, then the overflow.
    pub timers: [u8; 6],
    pub spi: u8,
    /// By USART: a byte received, the buffer empty, a byte sent.
    pub usarts: [u8; 4],
    pub adc: u8,
    pub eeprom: u8,
    pub twi: u8,
}

pub trait Chip: Copy + Debug + 'static {
    /// As its datasheet has it.
    const NAME: &'static str;
    const FLASH_WORDS: usize;
    /// The first address of the SRAM and the last. Below it are the registers
    /// and the I/O space.
    const RAMSTART: u16;
    const RAMEND: u16;
    /// The bits of SPH there are.
    const SPH_BITS: u8;
    /// More than 128 KB of flash: a program counter of 22 bits, so a return
    /// address of three bytes and a cycle more to stack it or take it back, and
    /// EIND, RAMPZ and their instructions.
    const LONG_PC: bool;
    /// The peripherals the ATmega2560 has over the ATmega328P: ports A and E to L,
    /// a third compare on the 16-bit timers and three more of those, USART1 to
    /// USART3, and I/O above 0xFF.
    const EXTENDED: bool;

    /// The bits there are in each port, a port to a byte.
    const PORTS: Self::Pins;
    /// The address of the first port's PINx.
    const FIRST_PORT: u8;
    const SPI: SpiPins;
    const SDA: u32;
    const SCL: u32;
    /// RXD and TXD of each USART.
    const USARTS: &'static [(u32, u32)];
    /// INT0 and on.
    const EXTERNAL: &'static [u32];
    /// The input capture pins, ICPn: (timer, pin).
    const CAPTURES: &'static [(usize, u32)];
    /// Which compare output drives which pin: (timer, channel, pin).
    const COMPARE_PINS: &'static [(usize, usize, u32)];
    const VECTORS: Vectors;
    const ADC_INPUTS: Inputs;
    /// The registers are an ATtiny85's: another map, all of it below 0x60. See
    /// `machine/tiny.rs`.
    const TINY: bool = false;
    /// MUL and its kind, and JMP and CALL, which the avr25 core does not have.
    const MUL_AND_JMP: bool = true;
    /// Words of each entry of the vector table.
    const VECTOR_WORDS: u32 = 2;
    /// The register with the sleep enable bit, and that bit.
    const SLEEP_ENABLE: (u8, u8) = (0x53, 0x01);
    /// Where the sleep mode is in that register: its shift and its mask.
    const SLEEP_MODE: (u8, u8) = (1, 0x07);
    /// The external interrupts whose edges the data sheet sees with the I/O
    /// clock stopped, a bit each. For the others it promises only a low level.
    const EDGES_WITHOUT_CLOCK: u8 = 0;
    /// MCUCR's PUD bit.
    const PULL_UP_DISABLE: u8 = 0x10;

    type Pins: Bits;
    /// The registers, the I/O space and the SRAM.
    type Data: Bank<u8>;
    type Eeprom: Bank<u8>;
    /// The compare values of a timer, and their output latches.
    type Compares: Bank<u16>;
    type Latches: Bank<bool>;
    type Timers: Bank<Timer<Self>>;
    type Usarts: Bank<Usart>;

    /// The eight pins pin-change interrupt `group` looks at, as PCMSKn has them.
    fn pin_change(pins: Self::Pins, group: usize) -> u8;

    fn vector(source: Source) -> u8 {
        let v = Self::VECTORS;
        match source {
            Source::External(n) => v.external + n,
            Source::PinChange(n) => v.pin_change + n,
            Source::Watchdog => v.watchdog,
            Source::Timer(t, flag) => {
                let wide = matches!(t, 1 | 3..=5);
                let compares = if wide && Self::EXTENDED { 3 } else { 2 };
                let place = match flag {
                    ICF => 0,
                    TOV => u8::from(wide) + compares,
                    _ => u8::from(wide) + (flag / OCFA).trailing_zeros() as u8,
                };
                v.timers[usize::from(t)] + place
            }
            Source::Spi => v.spi,
            Source::Received(n) => v.usarts[usize::from(n)],
            Source::DataEmpty(n) => v.usarts[usize::from(n)] + 1,
            Source::Sent(n) => v.usarts[usize::from(n)] + 2,
            Source::Adc => v.adc,
            Source::Eeprom => v.eeprom,
            Source::Twi => v.twi,
            // Only an ATtiny85 has one, and says where.
            Source::UsiStart | Source::UsiOverflow => 0,
        }
    }
}

const fn at(port: u32, bit: u32) -> u32 {
    port * 8 + bit
}

/// An Uno's and a Nano's. Ports B, C and D.
#[derive(Debug, Clone, Copy)]
pub struct Atmega328p;

impl Atmega328p {
    const B: u32 = 0;
    const C: u32 = 1;
    const D: u32 = 2;
}

impl Chip for Atmega328p {
    const NAME: &'static str = "ATmega328P";
    const FLASH_WORDS: usize = 16 * 1024;
    const RAMSTART: u16 = 0x100;
    const RAMEND: u16 = 0x8FF;
    const SPH_BITS: u8 = 0x0F;
    const LONG_PC: bool = false;
    const EXTENDED: bool = false;

    /// PC6 is RESET and there is no PC7.
    const PORTS: u32 = 0xFF_7F_FF;
    const FIRST_PORT: u8 = 0x23;
    const SPI: SpiPins = SpiPins {
        ss: at(Self::B, 2),
        mosi: at(Self::B, 3),
        miso: at(Self::B, 4),
        sck: at(Self::B, 5),
    };
    const SDA: u32 = at(Self::C, 4);
    const SCL: u32 = at(Self::C, 5);
    const USARTS: &'static [(u32, u32)] = &[(at(Self::D, 0), at(Self::D, 1))];
    const EXTERNAL: &'static [u32] = &[at(Self::D, 2), at(Self::D, 3)];
    const CAPTURES: &'static [(usize, u32)] = &[(1, at(Self::B, 0))];
    const COMPARE_PINS: &'static [(usize, usize, u32)] = &[
        (0, 0, at(Self::D, 6)),
        (0, 1, at(Self::D, 5)),
        (1, 0, at(Self::B, 1)),
        (1, 1, at(Self::B, 2)),
        (2, 0, at(Self::B, 3)),
        (2, 1, at(Self::D, 3)),
    ];
    const VECTORS: Vectors = Vectors {
        external: 1,
        pin_change: 3,
        watchdog: 6,
        timers: [14, 10, 7, 0, 0, 0],
        spi: 17,
        usarts: [18, 0, 0, 0],
        adc: 21,
        eeprom: 22,
        twi: 24,
    };
    const ADC_INPUTS: Inputs = Inputs::Eight;

    type Pins = u32;
    type Data = [u8; 0x900];
    type Eeprom = [u8; 1024];
    type Compares = [u16; 2];
    type Latches = [bool; 2];
    type Timers = [Timer<Self>; 3];
    type Usarts = [Usart; 1];

    #[inline]
    fn pin_change(pins: u32, group: usize) -> u8 {
        pins.byte(group)
    }
}

/// An ATtiny85. Port B: PB0 to PB4, PB5 being RESET.
#[derive(Debug, Clone, Copy)]
pub struct Attiny85;

impl Chip for Attiny85 {
    const NAME: &'static str = "ATtiny85";
    const FLASH_WORDS: usize = 4 * 1024;
    const RAMSTART: u16 = 0x60;
    const RAMEND: u16 = 0x25F;
    const SPH_BITS: u8 = 0x03;
    const LONG_PC: bool = false;
    const EXTENDED: bool = false;
    const TINY: bool = true;
    const MUL_AND_JMP: bool = false;
    const VECTOR_WORDS: u32 = 1;
    const SLEEP_ENABLE: (u8, u8) = (0x55, 0x20);
    const SLEEP_MODE: (u8, u8) = (3, 0x03);
    const PULL_UP_DISABLE: u8 = 0x40;

    const PORTS: u32 = 0x1F;
    const FIRST_PORT: u8 = 0x36;
    /// It has none: pins that no port has.
    const SPI: SpiPins = SpiPins { ss: 31, sck: 31, mosi: 31, miso: 31 };
    /// The USI's two-wire pins, PB0 and PB2.
    const SDA: u32 = 0;
    const SCL: u32 = 2;
    const USARTS: &'static [(u32, u32)] = &[];
    const EXTERNAL: &'static [u32] = &[2];
    const CAPTURES: &'static [(usize, u32)] = &[];
    const COMPARE_PINS: &'static [(usize, usize, u32)] = &[(0, 0, 0), (0, 1, 1)];
    /// Unused: [`Chip::vector`] is its own, the vectors of one kind not
    /// following each other here.
    const VECTORS: Vectors = Vectors {
        external: 1,
        pin_change: 2,
        watchdog: 12,
        timers: [0; 6],
        spi: 0,
        usarts: [0; 4],
        adc: 8,
        eeprom: 6,
        twi: 0,
    };
    const ADC_INPUTS: Inputs = Inputs::Four;

    type Pins = u32;
    type Data = [u8; 0x260];
    type Eeprom = [u8; 512];
    type Compares = [u16; 2];
    type Latches = [bool; 2];
    type Timers = [Timer<Self>; 1];
    type Usarts = [Usart; 0];

    #[inline]
    fn pin_change(pins: u32, group: usize) -> u8 {
        if group == 0 { pins as u8 } else { 0 }
    }

    fn vector(source: Source) -> u8 {
        let v = Self::VECTORS;
        match source {
            Source::External(_) => v.external,
            Source::PinChange(_) => v.pin_change,
            Source::Watchdog => v.watchdog,
            Source::Timer(0, TOV) => 5,
            Source::Timer(0, OCFA) => 10,
            Source::Timer(0, _) => 11,
            // Timer1's, by their bits of TIFR.
            Source::Timer(_, OCF1A) => 3,
            Source::Timer(_, TOV1) => 4,
            Source::Timer(_, _) => 9,
            Source::Adc => v.adc,
            Source::Eeprom => v.eeprom,
            Source::UsiStart => 13,
            Source::UsiOverflow => 14,
            // It has no SPI, USART or TWI to ask.
            _ => 0,
        }
    }
}

/// An Arduino Mega 2560's. Ports A to L, with no I.
#[derive(Debug, Clone, Copy)]
pub struct Atmega2560;

impl Atmega2560 {
    const B: u32 = 1;
    const D: u32 = 3;
    const E: u32 = 4;
    const G: u32 = 6;
    const H: u32 = 7;
    const J: u32 = 8;
    const K: u32 = 9;
    const L: u32 = 10;
}

impl Chip for Atmega2560 {
    const NAME: &'static str = "ATmega2560";
    const FLASH_WORDS: usize = 128 * 1024;
    const RAMSTART: u16 = 0x200;
    const RAMEND: u16 = 0x21FF;
    const SPH_BITS: u8 = 0xFF;
    const LONG_PC: bool = true;
    const EXTENDED: bool = true;

    /// Port G has six pins; the others have eight.
    const PORTS: u128 = 0xFF_FF_FF_FF_3F_FF_FF_FF_FF_FF_FF;
    const FIRST_PORT: u8 = 0x20;
    const SPI: SpiPins = SpiPins {
        ss: at(Self::B, 0),
        sck: at(Self::B, 1),
        mosi: at(Self::B, 2),
        miso: at(Self::B, 3),
    };
    const SDA: u32 = at(Self::D, 1);
    const SCL: u32 = at(Self::D, 0);
    const USARTS: &'static [(u32, u32)] = &[
        (at(Self::E, 0), at(Self::E, 1)),
        (at(Self::D, 2), at(Self::D, 3)),
        (at(Self::H, 0), at(Self::H, 1)),
        (at(Self::J, 0), at(Self::J, 1)),
    ];
    const EXTERNAL: &'static [u32] = &[
        at(Self::D, 0),
        at(Self::D, 1),
        at(Self::D, 2),
        at(Self::D, 3),
        at(Self::E, 4),
        at(Self::E, 5),
        at(Self::E, 6),
        at(Self::E, 7),
    ];
    const CAPTURES: &'static [(usize, u32)] =
        &[(1, at(Self::D, 4)), (3, at(Self::E, 7)), (4, at(Self::L, 0)), (5, at(Self::L, 1))];
    /// INT3:0; INT7:4 need the clock.
    const EDGES_WITHOUT_CLOCK: u8 = 0x0F;
    /// OC0A and OC1C are both on PB7: see `Machine::outputs`.
    const COMPARE_PINS: &'static [(usize, usize, u32)] = &[
        (0, 0, at(Self::B, 7)),
        (0, 1, at(Self::G, 5)),
        (1, 0, at(Self::B, 5)),
        (1, 1, at(Self::B, 6)),
        (1, 2, at(Self::B, 7)),
        (2, 0, at(Self::B, 4)),
        (2, 1, at(Self::H, 6)),
        (3, 0, at(Self::E, 3)),
        (3, 1, at(Self::E, 4)),
        (3, 2, at(Self::E, 5)),
        (4, 0, at(Self::H, 3)),
        (4, 1, at(Self::H, 4)),
        (4, 2, at(Self::H, 5)),
        (5, 0, at(Self::L, 3)),
        (5, 1, at(Self::L, 4)),
        (5, 2, at(Self::L, 5)),
    ];
    const VECTORS: Vectors = Vectors {
        external: 1,
        pin_change: 9,
        watchdog: 12,
        timers: [21, 16, 13, 31, 41, 46],
        spi: 24,
        usarts: [25, 36, 51, 54],
        adc: 29,
        eeprom: 30,
        twi: 39,
    };
    const ADC_INPUTS: Inputs = Inputs::Sixteen;

    type Pins = u128;
    type Data = [u8; 0x2200];
    type Eeprom = [u8; 4096];
    type Compares = [u16; 3];
    type Latches = [bool; 3];
    type Timers = [Timer<Self>; 6];
    type Usarts = [Usart; 4];

    /// PCINT0 to 7 are port B, 8 is PE0 and 9 to 15 are PJ0 to PJ6, 16 to 23 are
    /// port K.
    #[inline]
    fn pin_change(pins: u128, group: usize) -> u8 {
        match group {
            0 => pins.byte(Self::B as usize),
            1 => pins.byte(Self::E as usize) & 1 | pins.byte(Self::J as usize) << 1,
            _ => pins.byte(Self::K as usize),
        }
    }
}

/// Which chip a netlist asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Model {
    Atmega328p,
    Atmega2560,
    Attiny85,
}

impl Model {
    pub const ALL: [Model; 3] = [Model::Atmega328p, Model::Atmega2560, Model::Attiny85];

    pub fn parse(name: &str) -> Option<Model> {
        Self::ALL.into_iter().find(|m| m.name().eq_ignore_ascii_case(name))
    }

    pub fn name(self) -> &'static str {
        match self {
            Model::Atmega328p => Atmega328p::NAME,
            Model::Atmega2560 => Atmega2560::NAME,
            Model::Attiny85 => Attiny85::NAME,
        }
    }

    pub fn flash_bytes(self) -> usize {
        2 * match self {
            Model::Atmega328p => Atmega328p::FLASH_WORDS,
            Model::Atmega2560 => Atmega2560::FLASH_WORDS,
            Model::Attiny85 => Attiny85::FLASH_WORDS,
        }
    }

    /// Its ports' letters, in the order of their pins' numbers, and the bits
    /// each has.
    fn ports(self) -> (&'static [u8], impl Fn(usize) -> u8) {
        let letters: &[u8] = match self {
            Model::Atmega328p => b"BCD",
            Model::Atmega2560 => b"ABCDEFGHJKL",
            Model::Attiny85 => b"B",
        };
        (letters, move |p| match self {
            // PC6 is a bit of its register and not a pin: it is RESET.
            Model::Atmega328p => Atmega328p::PORTS.byte(p) & if p == 1 { 0x3F } else { 0xFF },
            Model::Atmega2560 => Atmega2560::PORTS.byte(p),
            // PB5 is RESET, and not a pin either.
            Model::Attiny85 => Attiny85::PORTS.byte(p),
        })
    }

    /// The port pin called `name`: `PB5`.
    pub fn pin(self, name: &str) -> Option<Pin> {
        let name = name.trim().to_ascii_uppercase();
        let [b'P', letter, bit @ b'0'..=b'7'] = *name.as_bytes() else { return None };
        let (letters, bits) = self.ports();
        let port = letters.iter().position(|&l| l == letter)?;
        let bit = bit - b'0';
        (bits(port) >> bit & 1 != 0).then_some(Pin(port as u8 * 8 + bit))
    }

    /// Every port pin the chip has a leg for.
    pub fn pins(self) -> impl Iterator<Item = Pin> {
        let ports = self.ports().0.len() as u8;
        (0..8 * ports).map(Pin).filter(move |&pin| self.pin(&self.pin_name(pin)) == Some(pin))
    }

    pub fn pin_name(self, pin: Pin) -> String {
        format!("P{}{}", char::from(self.ports().0[usize::from(pin.0 / 8)]), pin.0 % 8)
    }

    /// The converter input a leg is. A Nano's ADC6 and ADC7 are on no port: only
    /// the surface-mount packages of an ATmega328P have them.
    pub fn adc_channel(self, name: &str) -> Option<usize> {
        if self == Model::Atmega328p {
            match name {
                "ADC6" => return Some(6),
                "ADC7" => return Some(7),
                _ => {}
            }
        }
        let pin = usize::from(self.pin(name)?.0);
        if self == Model::Attiny85 {
            // ADC1 to ADC3; ADC0 is on RESET.
            return [None, None, Some(1), Some(3), Some(2)].get(pin).copied().flatten();
        }
        match (self, pin / 8) {
            (Model::Atmega328p, 1) | (Model::Atmega2560, 5) => Some(pin % 8),
            (Model::Atmega2560, 9) => Some(8 + pin % 8),
            _ => None,
        }
    }

    /// SDA and SCL.
    pub fn i2c_pins(self) -> [Pin; 2] {
        let (sda, scl) = match self {
            Model::Atmega328p => (Atmega328p::SDA, Atmega328p::SCL),
            Model::Atmega2560 => (Atmega2560::SDA, Atmega2560::SCL),
            Model::Attiny85 => (Attiny85::SDA, Attiny85::SCL),
        };
        [Pin(sda as u8), Pin(scl as u8)]
    }

    /// The bootloader its board has, as a netlist names it, if one is simulated.
    pub fn bootloader(self) -> Option<&'static str> {
        match self {
            Model::Atmega328p => Some("optiboot"),
            Model::Atmega2560 => Some("stk500v2"),
            Model::Attiny85 => None,
        }
    }

    /// Its pins in words, for whoever asked for one it does not have.
    pub fn describe_pins(self) -> &'static str {
        match self {
            Model::Atmega328p => {
                "PB0-PB7, PC0-PC5 and PD0-PD7, and its analog inputs ADC6 and ADC7"
            }
            Model::Atmega2560 => "PA0-PF7, PG0-PG5, PH0-PH7 and PJ0-PL7",
            Model::Attiny85 => "PB0-PB4; PB5 is its RESET",
        }
    }

    /// The converter's inputs in words.
    pub fn describe_channels(self) -> &'static str {
        match self {
            Model::Atmega328p => "PC0-PC5 are",
            Model::Atmega2560 => "PF0-PF7 and PK0-PK7 are",
            Model::Attiny85 => "PB2, PB3 and PB4 are",
        }
    }
}

/// A port pin of a chip, by its number. PC6 of an ATmega328P is RESET, wired
/// separately; its PB6 and PB7 are the crystal on an Uno, but a pin all the same
/// on a chip clocked another way.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Pin(u8);

impl Pin {
    pub(super) fn number(self) -> u32 {
        u32::from(self.0)
    }
}
