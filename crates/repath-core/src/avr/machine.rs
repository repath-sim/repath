//! The chip: register file, memory, I/O, interrupts, and the loop that runs
//! them to a limit.
//!
//! Time here is a cycle count from power-on and nothing else. The instruction
//! set is in `cpu.rs`; the timers in `timer.rs`. What a cycle is in seconds,
//! and what a pin is on a net, is the device's business (`mod.rs`).
//!
//! Two conventions hold everywhere, and the tests are written against them:
//!
//! - An instruction reads the inputs as they are at the cycle it starts on,
//!   and what it writes reaches the pins at the cycle it ends on.
//! - A peripheral event (a timer clock that sets a flag, a serial bit) at or
//!   before an instruction boundary is seen at that boundary, so an interrupt
//!   whose flag rises there is taken before the next instruction.

use std::cell::Cell;
use std::sync::Arc;

use super::adc::{self, Adc, AnalogLevels};
use super::baud::BaudGenerator;
use super::chip::{Bank, Bits, Chip, Source};
use super::clock::Clock;
use super::debug::{Traps, Watchpoint};
use super::eeprom::Eeprom;
use super::receiver::{self, Format, Receiver};
use super::spi::Spi;
use super::timer::{ICF, OCFA, TOV, Timer};
use super::timer1::{OCF1A, OCF1B, TOV1, Timer1};
use super::twi::{Trouble, Twi};
use super::usi::Usi;
use super::watchdog::{Timeout, Watchdog};
use crate::i2c::Bus;
use crate::i2c::wire::Listener;

mod tiny;

// SREG bits.
pub(super) const C: u8 = 0;
pub(super) const Z: u8 = 1;
pub(super) const N: u8 = 2;
pub(super) const V: u8 = 3;
pub(super) const S: u8 = 4;
pub(super) const H: u8 = 5;
pub(super) const T: u8 = 6;
pub(super) const I: u8 = 7;

// Data-space addresses of the registers with behaviour. A chip that has one of
// these has it here, but for an ATtiny85, whose map is in `tiny.rs`.
const TIFR0: u8 = 0x35;
const TIFR2: u8 = 0x37;
const TIFR5: u8 = 0x3A;
const PCIFR: u8 = 0x3B;
const EIFR: u8 = 0x3C;
const EIMSK: u8 = 0x3D;
const EECR: u8 = 0x3F;
const EEDR: u8 = 0x40;
const EEARL: u8 = 0x41;
const EEARH: u8 = 0x42;
const TCCR0A: u8 = 0x44;
const TCCR0B: u8 = 0x45;
const TCNT0: u8 = 0x46;
const OCR0A: u8 = 0x47;
const OCR0B: u8 = 0x48;
const SPCR: u8 = 0x4C;
const SPSR: u8 = 0x4D;
const SPDR: u8 = 0x4E;
const ACSR: u8 = 0x50;
const CLKPR: u8 = 0x61;
const ASSR: u8 = 0xB6;
const TWAR: u8 = 0xBA;
const TWAMR: u8 = 0xBD;
const MCUSR: u8 = 0x54;
/// MCUSR's reset flags: power-on, external, watchdog.
const PORF: u8 = 1 << 0;
pub const EXTRF: u8 = 1 << 1;
const WDRF: u8 = 1 << 3;
const MCUCR: u8 = 0x55;
pub(super) const RAMPZ: u8 = 0x5B;
pub(super) const EIND: u8 = 0x5C;
const SPL: u8 = 0x5D;
const SPH: u8 = 0x5E;
const SREG: u8 = 0x5F;
const WDTCSR: u8 = 0x60;
const PCICR: u8 = 0x68;
const EICRA: u8 = 0x69;
const EICRB: u8 = 0x6A;
const PCMSK0: u8 = 0x6B;
const PCMSK2: u8 = 0x6D;
const TIMSK0: u8 = 0x6E;
const TIMSK2: u8 = 0x70;
const TIMSK5: u8 = 0x73;
/// Where the registers of the 16-bit timers start, and what is where in them.
const TIMER1: u8 = 0x80;
const TIMER3: u8 = 0x90;
const TIMER4: u8 = 0xA0;
const TIMER5: u16 = 0x120;
const TCCRA: u8 = 0x0;
const TCCRB: u8 = 0x1;
const TCCRC: u8 = 0x2;
const TCNTL: u8 = 0x4;
const TCNTH: u8 = 0x5;
const ICRL: u8 = 0x6;
const ICRH: u8 = 0x7;
const OCRAL: u8 = 0x8;
const OCRBH: u8 = 0xB;
const OCRCH: u8 = 0xD;
const TCCR2A: u8 = 0xB0;
const TCCR2B: u8 = 0xB1;
const TCNT2: u8 = 0xB2;
const OCR2A: u8 = 0xB3;
const OCR2B: u8 = 0xB4;
const TWBR: u8 = 0xB8;
const TWSR: u8 = 0xB9;
const TWDR: u8 = 0xBB;
const TWCR: u8 = 0xBC;
/// The same of the USARTs.
const USART0: u8 = 0xC0;
const USART1: u8 = 0xC8;
const USART2: u8 = 0xD0;
const USART3: u16 = 0x130;
const UCSRA: u8 = 0x0;
const UCSRB: u8 = 0x1;
const UCSRC: u8 = 0x2;
const UBRRL: u8 = 0x4;
const UBRRH: u8 = 0x5;
const UDR: u8 = 0x6;
/// Ports H, J, K and L, the eighth on: three registers each, as the others have.
const PINH: u16 = 0x100;
const PORTL: u16 = 0x10B;

/// The levels outside the chip, pin by pin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PinLevels<P = u32> {
    pub high: P,
    /// Pins nothing drives, or that have no net at all: these read what the
    /// chip itself puts on them — its own output, or its pull-up.
    pub floating: P,
}

impl<P: Bits> Default for PinLevels<P> {
    fn default() -> Self {
        Self { high: P::default(), floating: !P::default() }
    }
}

/// What the chip puts on its pins.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PinOutputs<P = u32> {
    /// Pins it drives.
    pub driven: P,
    /// Their levels; zero wherever `driven` is.
    pub level: P,
    /// Pins with the internal pull-up on.
    pub pullup: P,
    /// SDA and SCL with the TWI on, let go and held high: by a port pull-up, or
    /// by the resistors an LCD's backpack carries. What a net with no analog
    /// side shows, there being no resistor on it to do that.
    pub held_up: P,
}

impl<P: Bits> PinOutputs<P> {
    /// Whether anything in `watch` differs between the two.
    pub fn differs(&self, other: &Self, watch: &Watch<P>) -> bool {
        let drive = (self.driven ^ other.driven)
            | (self.level ^ other.level)
            | (self.held_up ^ other.held_up);
        (drive & watch.drive).any() || ((self.pullup ^ other.pullup) & watch.pullup).any()
    }

    /// Give `pin` over to a peripheral, where the port makes it an output.
    fn put(&mut self, pin: P, level: bool) {
        if (self.driven & pin).any() {
            self.level = (self.level & !pin) | pin.when(level);
        }
    }

    /// Make `pin` an input whatever its port says, its pull-up still PORTx's.
    fn let_go(&mut self, pin: P, pull_up: P) {
        self.driven &= !pin;
        self.level &= !pin;
        self.pullup |= pull_up & pin;
    }
}

/// The pins whose drive, and whose pull-up, somebody is listening to. A change
/// on a pin with nothing connected is not worth stopping a run for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Watch<P = u32> {
    pub drive: P,
    pub pullup: P,
}

/// The CPU met an instruction it does not have, and stopped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fault {
    pub cycle: u64,
    /// Word address of the instruction.
    pub pc: u32,
    pub opcode: u16,
}

impl std::fmt::Display for Fault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let at = self.pc * 2;
        let op = self.opcode;
        // MUL, MULS, the fractional ones, JMP and CALL: only an ATtiny85 of the
        // chips here lacks them, so its program was built for another.
        let larger = op & 0xFC00 == 0x9C00
            || op & 0xFE00 == 0x0200
            || matches!(op & 0xFE0E, 0x940C | 0x940E);
        if op == 0xFFFF {
            write!(f, "the program ran into erased flash at 0x{at:04X}")
        } else if larger {
            write!(
                f,
                "this chip has no instruction 0x{op:04X} (at 0x{at:04X}): \
                 the program is built for a larger AVR"
            )
        } else {
            write!(f, "unknown instruction 0x{:04X} at 0x{at:04X}", self.opcode)
        }
    }
}

/// A part of the chip that is not simulated, or not fully, which a program
/// has started to use. Using it is not an error and the program runs on, but
/// what it gets back is not what the silicon would give, and the person
/// reading the results ought to know.
///
/// The set is what a sketch can be caught using cheaply and without crying
/// wolf. Not here: the timers' external clock pins, which count as stopped
/// and show as a timer that never moves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Peripheral {
    /// A conversion of the temperature sensor was started, which reads 0 V.
    Thermometer,
    /// The converter set to be auto triggered by something other than its own
    /// completion: a timer, the comparator, an external interrupt. No such
    /// conversion ever starts.
    AdcTrigger,
    /// The SPI enabled as a slave, which is not simulated: by the program,
    /// or by SS taken low while it was a master (the mode fault), which on a
    /// real board is the usual way to end up there by accident.
    Spi,
    /// An address went unanswered on the I2C bus: nothing on it at the
    /// address the program sent. Not a part left out — the bus is simulated —
    /// but the commonest reason an I2C sketch shows nothing, and silent on a
    /// real board. Timed at the acknowledge nobody gave.
    I2c,
    /// ACSR read, or its interrupt enabled, while the comparator is on.
    Comparator,
    /// The USI clocked by Timer0's compare match: nothing is shifted.
    UsiClock,
    /// An edge on an external interrupt woke the chip from a sleep the data
    /// sheet only promises a low level wakes it from.
    SleepEdge,
    /// Timer2 set to count a watch crystal (ASSR's AS2): it goes on counting
    /// the CPU's clock.
    Timer2Crystal,
    /// The TWI's master has waited a long time for SCL, which somebody else
    /// holds low: about the circuit, not something left out.
    I2cStuck,
    /// The TWI given an address of its own with a Pico's controller on its
    /// lines, which does not hear it.
    I2cPico,
    /// A USART set to clock XCK, synchronous or as an SPI master: it goes on
    /// sending as an asynchronous one.
    UsartClocked,
}

/// What of the chip a sleep mode stops.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Sleep {
    /// The CPU alone.
    Idle,
    /// The CPU and the I/O clock: ADC noise reduction.
    Quiet,
    /// The I/O and ADC clocks: power-down, power-save and the standbys.
    Deep,
}

impl Peripheral {
    pub fn id(self) -> &'static str {
        match self {
            Self::Thermometer => "temperature",
            Self::AdcTrigger => "adc-trigger",
            Self::Spi => "spi",
            Self::I2c => "i2c",
            Self::Comparator => "comparator",
            Self::UsiClock => "usi-clock",
            Self::SleepEdge => "sleep-edge",
            Self::Timer2Crystal => "timer2-crystal",
            Self::I2cStuck => "i2c-stuck",
            Self::I2cPico => "i2c-pico",
            Self::UsartClocked => "usart-clocked",
        }
    }
}

/// Why [`Machine::run_until`] stopped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    /// A watched output changed, a byte finished going out, or the program
    /// first used a peripheral that is not simulated, at this cycle.
    Changed(u64),
    /// A conversion is due to complete at this cycle and nobody has said what
    /// it sampled: [`Machine::adc_sample_needed`] says when that was, and
    /// [`Machine::give_adc_levels`] lets the run go on. Nothing due at the
    /// cycle has been done.
    Sample(u64),
    /// The CPU faulted at this cycle.
    Fault(u64),
    /// The instruction about to start at this cycle is one a debugger stops
    /// before.
    Trap(u64),
    /// The limit was reached.
    Limit,
    /// Asleep or stopped with nothing that could ever wake it: no timer
    /// running, no byte going out. Only an input can change anything now.
    Idle,
}

/// A USART: its registers and transmitter, and the receiver, which is in
/// `receiver.rs`.
#[derive(Debug, Clone)]
pub struct Usart {
    receiver: Receiver,
    /// UCSRnA's own bits: TXCn, U2Xn, MPCMn. UDREn is derived.
    status: u8,
    control_b: u8,
    control_c: u8,
    /// UBRRn and the down-counter it loads, which both halves run off.
    generator: BaudGenerator,
    frame: Option<Frame>,
    /// UDRn's transmit buffer, holding the byte after the one going out.
    buffer: Option<u8>,
    /// The level on TXD.
    line: bool,
}

#[derive(Debug, Clone, Copy)]
struct Frame {
    byte: u8,
    /// Start, data, parity and stop bits, least significant first.
    bits: u16,
    count: u8,
    index: u8,
    /// Whether the start bit is on the wire yet: a frame handed to an idle
    /// transmitter waits for the next edge of its bit clock.
    started: bool,
    next_at: u64,
}

const TXC: u8 = 1 << 6;
const UDRE: u8 = 1 << 5;
const TXEN: u8 = 1 << 3;
const RXEN: u8 = 1 << 4;
const RXCIE: u8 = 1 << 7;
const TXCIE: u8 = 1 << 6;
const UDRIE: u8 = 1 << 5;

impl Usart {
    fn new(cycle: u64) -> Self {
        Self {
            receiver: Receiver::default(),
            status: 0,
            control_b: 0,
            control_c: 0x06,
            generator: BaudGenerator::new(cycle),
            frame: None,
            buffer: None,
            line: true,
        }
    }

    fn status(&self) -> u8 {
        self.status | if self.buffer.is_none() { UDRE } else { 0 }
    }

    fn enabled(&self) -> bool {
        self.control_b & TXEN != 0
    }

    /// Whether the transmitter holds TXD. Clearing TXEN lets go of it only
    /// once the frame on the wire and the one waiting in the buffer are out:
    /// the datasheet's "disabling of the Transmitter (setting the TXEN to
    /// zero) will not become effective until ongoing and pending
    /// transmissions are completed".
    fn driving(&self) -> bool {
        self.enabled() || self.frame.is_some() || self.buffer.is_some()
    }

    fn receiving(&self) -> bool {
        self.control_b & RXEN != 0
    }

    /// The frame the registers describe, as the receiver takes it.
    fn format(&self) -> Format {
        let size = ((self.control_c >> 1) & 3) | (self.control_b & 4);
        let parity = (self.control_c >> 4) & 3;
        Format {
            period: self.generator.period(),
            samples: self.ticks_per_bit(),
            data: match size {
                0 => 5,
                1 => 6,
                2 => 7,
                7 => 9,
                _ => 8,
            },
            parity: (parity >= 2).then_some(parity == 3),
            addresses_only: self.status & 0x01 != 0,
        }
    }

    fn next_event(&self) -> u64 {
        self.frame.map_or(u64::MAX, |f| f.next_at)
    }

    /// Generator ticks a bit lasts: 16, or 8 with U2Xn.
    fn ticks_per_bit(&self) -> u64 {
        if self.status & 0x02 != 0 { 8 } else { 16 }
    }

    /// The first edge of the transmitter's bit clock at or after `cycle`.
    fn bit_edge_from(&self, cycle: u64) -> u64 {
        self.generator.divided_from(cycle, self.ticks_per_bit())
    }

    fn write(&mut self, byte: u8, cycle: u64) {
        if !self.enabled() {
            return;
        }
        if self.frame.is_none() {
            self.start(byte, cycle);
        } else if self.buffer.is_none() {
            self.buffer = Some(byte);
        }
        // With the buffer full the datasheet has the write ignored.
    }

    fn start(&mut self, byte: u8, cycle: u64) {
        let size = ((self.control_c >> 1) & 3) | (self.control_b & 4);
        let data: u16 = match size {
            0 => 5,
            1 => 6,
            2 => 7,
            7 => 9,
            _ => 8,
        };
        let ninth = u16::from(self.control_b & 1);
        let word = u16::from(byte) | ninth << 8;
        let word = word & ((1 << data) - 1);
        let mut bits = word << 1;
        let mut count: u16 = 1 + data;
        let parity = (self.control_c >> 4) & 3;
        if parity >= 2 {
            let odd = word.count_ones() % 2 == 1;
            bits |= u16::from(odd ^ (parity == 3)) << count;
            count += 1;
        }
        let stops: u16 = if self.control_c & 0x08 != 0 { 2 } else { 1 };
        bits |= ((1 << stops) - 1) << count;
        count += stops;
        // The shift register takes the byte at once, but the start bit goes
        // out on the bit clock's next edge, up to a bit after the write.
        let edge = self.bit_edge_from(cycle);
        let mut frame =
            Frame { byte, bits, count: count as u8, index: 0, started: false, next_at: edge };
        if edge == cycle {
            self.begin(&mut frame, cycle);
        }
        self.frame = Some(frame);
    }

    /// Put the start bit on the wire at `at`, an edge of the bit clock.
    fn begin(&mut self, frame: &mut Frame, at: u64) {
        frame.started = true;
        self.line = false;
        frame.next_at = self.bit_edge_from(at + 1);
    }

    /// The bit boundary at `at`. Returns the byte that is finished with it.
    fn event(&mut self, at: u64) -> Option<u8> {
        let mut frame = self.frame?;
        if !frame.started {
            self.begin(&mut frame, at);
            self.frame = Some(frame);
            return None;
        }
        frame.index += 1;
        if frame.index < frame.count {
            self.line = frame.bits >> frame.index & 1 != 0;
            frame.next_at = self.bit_edge_from(at + 1);
            self.frame = Some(frame);
            return None;
        }
        self.line = true;
        self.frame = None;
        match self.buffer.take() {
            Some(next) => self.start(next, at),
            None => self.status |= TXC,
        }
        Some(frame.byte)
    }
}

/// The watched bytes as last seen: part of a chip's state, so that a run ahead
/// that is thrown away is thrown away with what it saw.
#[derive(Debug, Clone, Default)]
struct Watched<P> {
    seen: Vec<u8>,
    /// The port pins among them, for a change outside to be run again for.
    pins: P,
    /// Word address of the last instruction looked ahead of.
    pc: u32,
    by: Option<u32>,
}

/// The chip, from its flash to its pins.
#[derive(Clone)]
pub struct Machine<C: Chip> {
    /// What a debugger's watches have seen.
    watched: Watched<C::Pins>,
    flash: Arc<[u16]>,
    pub(super) data: C::Data,
    /// Word address of the next instruction.
    pub(super) pc: u32,
    pub(super) sp: u16,
    pub(super) sreg: u8,
    /// Cycles since power-on.
    pub cycle: u64,
    /// Instructions, interrupts and peripheral events so far: whether a run did
    /// anything at all.
    progress: u64,
    pub(super) sleeping: bool,
    /// How deep, while asleep.
    sleep: Sleep,
    pub(super) fault: Option<Fault>,
    /// Set by SEI and RETI: one more instruction runs before an interrupt.
    pub(super) inhibit: bool,
    ddr: C::Pins,
    port: C::Pins,
    inputs: PinLevels<C::Pins>,
    timers: C::Timers,
    /// An ATtiny85's second timer, which is nothing like the others.
    timer1: Timer1,
    usarts: C::Usarts,
    twi: Twi,
    spi: Spi,
    /// An ATtiny85's serial interface, and the I2C devices listening to the
    /// wires it or the program moves.
    usi: Usi,
    wire: Listener,
    pub(super) eeprom: Eeprom<C>,
    adc: Adc,
    watchdog: Watchdog,
    /// MCUSR's four reset flags.
    mcusr: u8,
    /// Whether its board's bootloader runs before the program after each reset.
    bootloader: bool,
    /// Cycles against time, which CLKPR changes.
    pub clock: Clock,
    /// The start of the instruction that set CLKPCE, while it might still be set.
    clkpce_at: Option<u64>,
    /// The divider the instruction under way asked for, taken as it ends.
    reclock: Option<u16>,
    /// A reset changed the clock, under a run that has to end for it.
    reclocked: bool,
    /// Cycles the CPU is halted for after the instruction under way, as an
    /// EEPROM access halts it.
    stall: u64,
    /// EICRA, and EICRB above it.
    eicr: u16,
    eimsk: u8,
    eifr: u8,
    pcicr: u8,
    pcifr: u8,
    pcmsk: [u8; 3],
    /// The cycle each of the chip's input captures is due at, in
    /// [`Chip::CAPTURES`]'s order, or `u64::MAX`.
    capture_due: [u64; 4],
    /// The capture pins whose edges the run under way could tell apart.
    captures_seen: C::Pins,
    /// Whether it heard the lines of a shared bus.
    twi_seen: bool,
    /// The earliest cycle at which a peripheral has something to do.
    next_event: u64,
    /// The next cycle a receiver samples its pin at.
    next_sample: u64,
    /// Nothing was asking for an interrupt, and nothing that could make it ask has
    /// happened since. Looking at every source again before every instruction is
    /// most of what a chip with many of them would do.
    none_asking: bool,
    outputs_dirty: bool,
    /// Start cycle of the latest instruction that read a PINx register.
    last_input_read: Option<u64>,
    /// Pins the program has read, or converted, while nothing on the chip held
    /// them, since [`Self::take_loose_reads`]; and the same by converter input.
    read_loose: C::Pins,
    converted_loose: u16,
    /// When the program has had the time to turn its pull-ups on.
    settled: u64,
    /// The latest cycle the SPI sampled MISO at.
    last_miso_read: Option<u64>,
    /// The latest cycle the TWI looked at what holds SDA and SCL high.
    last_twi_read: Option<u64>,
    /// SDA and SCL, each as last seen let go: not high, or held low by something
    /// else.
    twi_unpulled: C::Pins,
    twi_held: C::Pins,
    /// Whether, at any time since [`Self::begin_speculation`], the SPI was a
    /// master with SS an input: then SS going low would have stopped it.
    ss_seen: bool,
    /// Cycles from the start of the instruction under way to where a store
    /// it makes lands: one for `out`, two for `sts` and `st`. Set by the CPU
    /// around those stores, for a peripheral that starts timing from one.
    pub(super) store_lands: u64,
    /// Whether an external or pin-change interrupt was enabled at any time
    /// since [`Self::begin_speculation`]: then any input change matters.
    irq_armed_seen: bool,
    /// The RXD of each receiver that was on at any time since then: it reads it
    /// whether or not the program ever looks at what it got.
    rx_seen: C::Pins,
    /// Bytes sent: the cycle each one's stop bit ended, and the USART it is from.
    pub(super) serial: Vec<(u64, u8, u8)>,
    /// Peripherals noticed so far, one bit each: a program converting in a
    /// loop is noticed once, not on every conversion.
    noticed: u16,
    /// Peripherals first used, with the cycle of the instruction that did it.
    /// Taken away like `serial`, so a notice leaves the chip once.
    pub(super) notices: Vec<(u64, Peripheral)>,
    /// The program counter and stack pointer a debugger let the program go on
    /// from: the instruction there runs, once, whatever stops there. Until it
    /// has run, and not only for the next instruction, since an interrupt can
    /// come first.
    released: Option<(u32, u16)>,
    /// The stack pointer an interrupt was taken at, while the outermost one
    /// taken since [`Self::begin_step`] is being served.
    interrupted_at: Option<u16>,
}

impl<C: Chip> std::fmt::Debug for Machine<C> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Machine")
            .field("cycle", &self.cycle)
            .field("pc", &self.pc)
            .field("sp", &self.sp)
            .field("sreg", &self.sreg)
            .field("sleeping", &self.sleeping)
            .field("fault", &self.fault)
            .finish_non_exhaustive()
    }
}

/// Flash words from a byte image, little-endian, padded with erased flash. What
/// does not fit is dropped.
pub fn flash_words<C: Chip>(image: &[u8]) -> Arc<[u16]> {
    let mut words = vec![0xFFFF; C::FLASH_WORDS];
    for (word, pair) in words.iter_mut().zip(image.chunks(2)) {
        *word = u16::from_le_bytes([pair[0], pair.get(1).copied().unwrap_or(0xFF)]);
    }
    words.into()
}

impl<C: Chip> Machine<C> {
    pub(super) const PC_MASK: u32 = C::FLASH_WORDS as u32 - 1;

    /// The chip at power-on, `cycle` cycles into the run, clocked at
    /// `frequency` — which only the EEPROM's programming time, set in
    /// milliseconds, and the I2C devices, which keep time in seconds, need to
    /// know. Its EEPROM is erased: a reset that is not a power-on keeps the
    /// old one's.
    pub fn new(flash: Arc<[u16]>, cycle: u64, frequency: f64) -> Self {
        // A part set to 1 MHz is taken for a chip as bought: its 8 MHz
        // oscillator behind the CKDIV8 fuse, which CLKPR starts from.
        let select = if frequency == 1e6 { 3 } else { 0 };
        let mut machine = Self {
            flash,
            data: C::Data::build(|_| 0),
            pc: 0,
            sp: C::RAMEND,
            sreg: 0,
            cycle,
            progress: 0,
            sleeping: false,
            sleep: Sleep::Idle,
            fault: None,
            inhibit: false,
            ddr: C::Pins::default(),
            port: C::Pins::default(),
            inputs: PinLevels::default(),
            timers: C::Timers::build(|n| Timer::new(n).starting_at(cycle)),
            timer1: Timer1::new(frequency, cycle),
            usarts: C::Usarts::build(|_| Usart::new(cycle)),
            twi: Twi::new(),
            spi: Spi::new(),
            usi: Usi::default(),
            wire: Listener::default(),
            eeprom: Eeprom::new(frequency),
            adc: Adc::new::<C>(),
            watchdog: Watchdog::new(frequency, cycle),
            // Power-on reset is the reason for the last reset.
            mcusr: PORF,
            bootloader: false,
            clock: Clock::new(frequency * f64::from(1 << select), 1 << select),
            clkpce_at: None,
            reclock: None,
            reclocked: false,
            stall: 0,
            eicr: 0,
            eimsk: 0,
            eifr: 0,
            pcicr: 0,
            pcifr: 0,
            pcmsk: [0; 3],
            capture_due: [u64::MAX; 4],
            captures_seen: C::Pins::default(),
            twi_seen: false,
            next_event: u64::MAX,
            next_sample: u64::MAX,
            none_asking: false,
            outputs_dirty: false,
            last_input_read: None,
            read_loose: C::Pins::default(),
            converted_loose: 0,
            settled: cycle + (frequency / 20.0) as u64,
            last_miso_read: None,
            last_twi_read: None,
            twi_unpulled: C::Pins::default(),
            twi_held: C::Pins::default(),
            ss_seen: false,
            store_lands: 1,
            irq_armed_seen: false,
            rx_seen: C::Pins::default(),
            serial: Vec::new(),
            noticed: 0,
            notices: Vec::new(),
            released: None,
            interrupted_at: None,
            watched: Watched::default(),
        };
        let clkpr = if C::TINY { tiny::CLKPR } else { CLKPR };
        machine.data.as_mut()[usize::from(clkpr)] = select;
        if !C::TINY {
            // TWAR is all ones out of reset.
            machine.data.as_mut()[usize::from(TWAR)] = 0xFE;
        }
        machine
    }

    pub fn fault(&self) -> Option<Fault> {
        self.fault
    }

    /// The chip reset at `cycle` by `cause`, one of MCUSR's flags, as it
    /// comes out of reset: every I/O register back to its reset value, but
    /// not the EEPROM, which is non-volatile, nor the register file and the
    /// SRAM, which a reset does not clear — avr-gcc's start-up clears what
    /// it needs, and a `.noinit` variable keeps its value — nor the devices
    /// on the I2C bus, powered apart, nor MCUSR, whose flags only a power-on
    /// or the program clears. What was sent and noticed before is kept for
    /// whoever takes it, and so is what a speculation has seen of the inputs.
    pub fn reset(&mut self, cycle: u64, cause: u8) {
        let mut fresh = Self::new(self.flash.clone(), cycle, self.clock.reset_hz());
        // CLKPR is back to what the fuse gives it.
        fresh.clock = self.clock;
        fresh.clock.reset(cycle);
        fresh.reclocked = fresh.clock.hz() != self.clock.hz();
        for kept in [0..0x20, usize::from(C::RAMSTART)..usize::from(C::RAMEND) + 1] {
            fresh.data.as_mut()[kept.clone()].copy_from_slice(&self.data.as_ref()[kept]);
        }
        fresh.eeprom.cells = self.eeprom.cells.clone();
        fresh.watched = self.watched.clone();
        fresh.twi.bus = std::mem::take(&mut self.twi.bus);
        fresh.twi.draw(self.twi.drawn(), cycle);
        fresh.twi.keep_unseen(&mut self.twi, cycle);
        fresh.inputs = self.inputs;
        fresh.mcusr = self.mcusr | cause;
        // While WDRF is set WDE is too: a watchdog reset leaves the watchdog
        // on, at 16 ms, until the program clears WDRF and switches it off.
        fresh.watchdog.set_forced(fresh.mcusr & WDRF != 0, cycle);
        fresh.progress = self.progress;
        fresh.serial = std::mem::take(&mut self.serial);
        fresh.notices = std::mem::take(&mut self.notices);
        fresh.noticed = self.noticed;
        fresh.last_input_read = self.last_input_read;
        (fresh.read_loose, fresh.converted_loose) = (self.read_loose, self.converted_loose);
        fresh.last_miso_read = self.last_miso_read;
        fresh.last_twi_read = self.last_twi_read;
        (fresh.twi_unpulled, fresh.twi_held) = (self.twi_unpulled, self.twi_held);
        fresh.ss_seen = self.ss_seen;
        fresh.irq_armed_seen = self.irq_armed_seen;
        fresh.captures_seen = self.captures_seen;
        fresh.twi_seen = self.twi_seen;
        fresh.rx_seen = self.rx_seen;
        fresh.bootloader = self.bootloader;
        fresh.refresh_next_event();
        *self = fresh;
        if self.bootloader {
            self.run_bootloader();
        }
    }

    /// Put its board's bootloader in front of the program, from this power-on
    /// on.
    pub fn set_bootloader(&mut self) {
        self.bootloader = true;
        self.run_bootloader();
    }

    /// What Optiboot 4.4, the one the Arduino AVR core flashes on an Uno,
    /// leaves the chip as when it starts the program: it reads MCUSR and
    /// clears it, and after anything but an external reset switches the
    /// watchdog off (WDCE | WDE, then 0) and jumps to address 0. After an
    /// external reset it waits a second for an upload first and leaves by
    /// its own watchdog's reset, which ends the same way; that second is not
    /// waited here, nor the dozen cycles the rest takes, so the program
    /// starts at once with MCUSR clear and the watchdog off whatever reset
    /// it. Unlike later Optiboots, 4.4 does not hand the old MCUSR over in r2.
    ///
    /// The stk500v2 one of a Mega 2560 ends the same way: MCUSR and the watchdog
    /// cleared first thing, then straight to the program after a watchdog reset
    /// and a wait for an upload after any other. It leaves USART0 on besides,
    /// which the Arduino core's `init()` switches off before `setup()`, and here
    /// it never was.
    fn run_bootloader(&mut self) {
        self.mcusr = 0;
        self.watchdog = Watchdog::new(self.clock.hz(), self.cycle);
        self.refresh_next_event();
    }

    /// `wdr`.
    pub(super) fn watchdog_restart(&mut self) {
        self.watchdog.restart(self.cycle);
        self.refresh_next_event();
    }

    pub fn progress(&self) -> u64 {
        self.progress
    }

    /// The devices on the I2C bus, as this machine has left them.
    pub fn i2c(&self) -> &Bus {
        &self.twi.bus
    }

    /// Put devices on the bus. A reset that is not a power cycle hands the
    /// old machine's to the new one, since they are powered apart from the
    /// chip.
    pub fn set_i2c(&mut self, bus: Bus) {
        self.twi.bus = bus;
    }

    /// The supply of the device at `index` on the bus came or went.
    pub fn set_i2c_power(&mut self, index: usize, on: bool) {
        self.twi.bus.set_power(index, on);
    }

    /// Show what the TWI does on SDA and SCL, or stop showing it.
    /// The transfers its TWI did not draw: see [`Twi::unseen`].
    pub fn unseen(&self) -> (&[(u64, u64)], Option<u64>) {
        (self.twi.unseen(), self.twi.unseen_since())
    }

    pub fn take_unseen(&mut self) -> std::vec::Drain<'_, (u64, u64)> {
        self.twi.take_unseen()
    }

    pub fn draw_i2c(&mut self, on: bool) {
        self.twi.draw(on, self.cycle);
        self.refresh_next_event();
    }

    pub(super) fn fetch(&self, pc: u32) -> u16 {
        self.flash[(pc & Self::PC_MASK) as usize]
    }

    pub(super) fn flash_byte(&self, address: u32) -> u8 {
        let word = self.fetch(address >> 1);
        if address & 1 == 0 { word as u8 } else { (word >> 8) as u8 }
    }

    // -----------------------------------------------------------------------
    // Pins
    // -----------------------------------------------------------------------

    /// What the chip puts on its pins right now.
    pub fn outputs(&self) -> PinOutputs<C::Pins> {
        let mut out = self.own_outputs();
        // An acknowledge, or a bit being read, from a device that listens to
        // the wires.
        if C::TINY && self.wire.pulls() {
            let sda = C::Pins::pin(C::SDA);
            out.let_go(sda, C::Pins::default());
            out.pullup &= !sda;
            out.held_up &= !sda;
            out.driven |= sda;
        }
        out
    }

    /// The same without what a device on the chip's own wires pulls.
    fn own_outputs(&self) -> PinOutputs<C::Pins> {
        let pin = C::Pins::pin;
        let pull_ups_off = self.data[usize::from(MCUCR)] & C::PULL_UP_DISABLE != 0;
        // What PORTx pulls up wherever the pin is an input.
        let pull_ups = self.port.when(!pull_ups_off);
        let mut out = PinOutputs {
            driven: self.ddr,
            level: self.ddr & self.port,
            pullup: pull_ups & !self.ddr,
            held_up: C::Pins::default(),
        };
        // A connected compare output takes the pin over from PORTx, but only
        // while DDRx makes it an output: the datasheet's "the OC0A pin must be
        // set as output".
        for &(t, ch, n) in C::COMPARE_PINS {
            if let Some(level) = self.timers[t].pin(ch) {
                out.put(pin(n), level);
            }
        }
        // An ATtiny85's Timer1 shares PB0 and PB1 with Timer0: with both on a
        // pin it carries either, the datasheet's "OC0A + OC1A".
        if C::TINY {
            let (taken, level) = self.timer1.pins();
            for n in (0..6).filter(|n| taken >> n & 1 != 0) {
                let shared = C::COMPARE_PINS.iter().find(|&&(_, _, at)| at == n);
                let other = shared.and_then(|&(t, ch, _)| self.timers[t].pin(ch));
                out.put(pin(n), level >> n & 1 != 0 || other.unwrap_or(false));
            }
            self.usi_outputs(&mut out);
        }
        // An ATmega2560 has OC0A and OC1C on one pin. Both connected, they
        // modulate each other: PORTB7 says whether by OR or by AND.
        if C::EXTENDED
            && let (Some(a), Some(b)) = (self.timers[0].pin(0), self.timers[1].pin(2))
        {
            let both = pin(C::COMPARE_PINS[0].2);
            out.put(both, if (self.port & both).any() { a | b } else { a & b });
        }
        // A master's SCK and MOSI take the pins over as a compare output
        // does, only where DDRx makes them outputs; MISO is an input whatever
        // DDRx says, its pull-up still PORTx's.
        if let Some((sck, mosi)) = self.spi.pins() {
            out.put(pin(C::SPI.sck), sck);
            out.put(pin(C::SPI.mosi), mosi);
            out.let_go(pin(C::SPI.miso), pull_ups);
        }
        // Switched on, the TWI has SDA and SCL whatever DDRx says: it pulls
        // each low or lets it go, and PORTx's pull-ups stay.
        if self.twi.enabled() {
            let low = self.twi.low();
            out.let_go(Self::twi_pins(), pull_ups);
            out.driven |= pin(C::SDA).when(low.sda) | pin(C::SCL).when(low.scl);
            // Drawn or not: a program reads its idle lines the same either way.
            let up = if self.twi.bus.has_pull_ups() { Self::twi_pins() } else { out.pullup };
            out.held_up = up & Self::twi_pins() & !out.driven;
        } else if self.twi.bus.is_shared() {
            // The modules on the lines answer from this chip, its TWI off or not.
            let low = self.twi.low();
            out.driven |= C::Pins::pin(C::SDA).when(low.sda) | C::Pins::pin(C::SCL).when(low.scl);
        }
        for (usart, &(rxd, txd)) in self.usarts.as_ref().iter().zip(C::USARTS) {
            // The receiver makes RXD an input whatever DDRx says, its pull-up
            // still PORTx's.
            if usart.receiving() {
                out.let_go(pin(rxd), pull_ups);
            }
            // The transmitter overrides TXD whatever DDRx says.
            if usart.driving() {
                let bit = pin(txd);
                out.driven |= bit;
                out.pullup &= !bit;
                out.put(bit, usart.line);
            }
        }
        out
    }

    fn twi_pins() -> C::Pins {
        C::Pins::pin(C::SDA) | C::Pins::pin(C::SCL)
    }

    /// The level each pin reads as, on every port.
    fn pin_bits(&self) -> C::Pins {
        let out = self.outputs();
        let own = out.level | (out.pullup & !out.driven);
        (self.inputs.high & !self.inputs.floating) | (own & self.inputs.floating)
    }

    /// Apply new levels from outside, as they are from cycle `at` on,
    /// catching the edges the external and pin-change interrupts and the
    /// receiver look for.
    ///
    /// `at` matters only to the receiver, which times a frame from its start
    /// edge. The machine can stand a few cycles past `at`, an instruction
    /// being atomic, but the receiver never samples past the limit of a run,
    /// so no sample it took after `at` was of the old level.
    pub fn set_inputs(&mut self, levels: PinLevels<C::Pins>, at: u64) {
        let before = self.pin_bits();
        self.inputs = levels;
        let after = self.pin_bits();
        let changed = before ^ after;
        if !changed.any() {
            return;
        }
        for (usart, &(rxd, _)) in self.usarts.as_mut().iter_mut().zip(C::USARTS) {
            if usart.receiving() && (changed & !after & C::Pins::pin(rxd)).any() {
                let first = usart.generator.tick_from(at).at;
                usart.receiver.falling_edge(first, usart.format());
            }
        }
        self.pin_edges(changed, after, at);
        if C::TINY {
            self.settle_tiny(after);
        }
        // An edge on a capture pin is an event to come.
        self.refresh_next_event();
        if (changed & C::Pins::pin(C::SPI.ss)).any() {
            self.check_ss(at);
        }
    }

    /// Raise the external and pin-change flags the edges in `changed` ask
    /// for, `after` being the pins' new levels. Whoever moved the pin — the
    /// outside world or the chip's own output — the datasheet has these
    /// interrupts trigger alike: "even if the INT0 and INT1 or PCINT23..0
    /// pins are configured as outputs. This feature provides a way of
    /// generating a software interrupt."
    fn pin_edges(&mut self, changed: C::Pins, after: C::Pins, at: u64) {
        if C::TINY {
            self.usi_edges(changed, after);
        }
        self.capture_edges(changed, after, at);
        self.twi_edges(changed, after, at);
        // A flag goes up whether or not its interrupt is enabled: enabling it
        // afterwards runs the vector at once, and a program may only poll.
        for (n, &pin) in C::EXTERNAL.iter().enumerate() {
            let bit = C::Pins::pin(pin);
            if !(changed & bit).any() {
                continue;
            }
            let high = (after & bit).any();
            let hit = match (self.eicr >> (2 * n)) & 3 {
                1 => true,
                2 => !high,
                3 => high,
                // Low level: no flag, it is pending for as long as it is low.
                _ => false,
            };
            if hit {
                // With the I/O clock stopped the data sheet promises a wake-up
                // for a low level only. That these edges wake a chip too is from
                // what people report, not from the sheet: sketches rely on it,
                // so the edge is taken, and said.
                if self.io_stopped() && C::EDGES_WITHOUT_CLOCK & (1 << n) == 0 {
                    // Unless it is to wake the chip, nothing sees it.
                    if self.eimsk & (1 << n) == 0 {
                        continue;
                    }
                    self.note(Peripheral::SleepEdge);
                }
                self.eifr |= 1 << n;
            }
        }
        for group in 0..3 {
            let changed = C::pin_change(changed, group) & self.pcmsk[group];
            if changed != 0 {
                self.pcifr |= 1 << group;
            }
        }
    }

    /// SDA and SCL of a bus another chip is on moved: what listens here hears it.
    fn twi_edges(&mut self, changed: C::Pins, after: C::Pins, at: u64) {
        if !self.twi.hears() || !(changed & Self::twi_pins()).any() {
            return;
        }
        let high = |pin| (after & C::Pins::pin(pin)).any();
        let (sda, scl) = (high(C::SDA), high(C::SCL));
        let registers = self.data.as_ref();
        let (address, mask) = (registers[usize::from(TWAR)], registers[usize::from(TWAMR)]);
        let time = self.clock.time_of(at);
        self.twi.see(sda, scl, address, mask, at, time);
    }

    /// The input capture's side of an edge: the one ICESn asks for is taken
    /// three cycles later, through the pin's synchroniser, or seven with the
    /// noise canceller, which drops a level that did not last its four samples.
    fn capture_edges(&mut self, changed: C::Pins, after: C::Pins, at: u64) {
        // Its clock is the I/O one, and with ACIC the comparator takes the pin's place.
        if self.io_stopped() || self.data.as_ref()[usize::from(ACSR)] & 0x04 != 0 && !C::TINY {
            return;
        }
        for (k, &(t, pin)) in C::CAPTURES.iter().enumerate() {
            let bit = C::Pins::pin(pin);
            if !(changed & bit).any() {
                continue;
            }
            let control = self.timers[t].control_b();
            let quiet = control & 0x80 != 0;
            if quiet && at + 3 < self.capture_due[k] {
                self.capture_due[k] = u64::MAX;
            }
            if (after & bit).any() == (control & 0x40 != 0) {
                self.capture_due[k] = at + if quiet { 7 } else { 3 };
            }
        }
    }

    /// Whether a write to `address` can move a capture pin from inside: it is
    /// a register of that pin's port. No timer or serial port drives one.
    fn moves_a_capture_pin(&self, address: u16) -> bool {
        Self::port_register(address)
            .is_some_and(|(port, _)| (self.capturing() & C::Pins::port(port, 0xFF)).any())
    }

    /// The capture pins that are connected. An edge on one moves ICRn and ICFn
    /// whether or not the program has asked for anything, so a run ahead
    /// cannot be kept past it.
    fn capturing(&self) -> C::Pins {
        let mut pins = C::Pins::default();
        for &(t, pin) in C::CAPTURES {
            pins |= C::Pins::pin(pin).when(self.timers[t].icp_connected());
        }
        pins
    }

    /// What each external interrupt senses, as EICRA and EICRB have it. A
    /// flag "is always cleared when INTn is configured as a level interrupt".
    pub(super) fn set_sense(&mut self, eicr: u16) {
        self.eicr = eicr;
        for n in 0..C::EXTERNAL.len() {
            if (eicr >> (2 * n)) & 3 == 0 {
                self.eifr &= !(1 << n);
            }
        }
    }

    /// Whether SS going low would stop the SPI's master: it is one, and SS
    /// is an input.
    fn ss_listening(&self) -> bool {
        self.spi.master() && !(self.ddr & C::Pins::pin(C::SPI.ss)).any()
    }

    /// The datasheet's mode fault: a master whose SS is an input that reads
    /// low becomes a slave, with SPIF set. It is a level, not an edge, so it
    /// is checked whenever the level, the pin's direction or the mode changes.
    fn check_ss(&mut self, at: u64) {
        if self.ss_listening() && !(self.pin_bits() & C::Pins::pin(C::SPI.ss)).any() {
            self.spi.mode_fault();
            self.note_at(at, Peripheral::Spi);
            self.refresh_next_event();
        }
    }

    /// Whether a pin moving could leave a mark: an interrupt is on, or a flag
    /// would go up for it.
    fn pin_irqs_armed(&self) -> bool {
        self.eimsk != 0 || self.pcicr != 0 || self.eicr != 0 || self.pcmsk != [0; 3]
    }

    /// The RXD of every receiver that is on.
    fn receiving(&self) -> C::Pins {
        let mut pins = C::Pins::default();
        for (usart, &(rxd, _)) in self.usarts.as_ref().iter().zip(C::USARTS) {
            pins |= C::Pins::pin(rxd).when(usart.receiving());
        }
        pins
    }

    /// Forget what was read so far: the start of a run whose inputs might be
    /// changed under it.
    pub fn begin_speculation(&mut self) {
        self.last_input_read = None;
        self.last_miso_read = None;
        self.last_twi_read = None;
        self.ss_seen = self.ss_listening();
        self.irq_armed_seen = self.pin_irqs_armed() || C::TINY && self.usi.active();
        self.rx_seen = self.receiving();
        self.captures_seen = self.capturing();
        self.twi_seen = self.twi.hears();
        self.reclocked = false;
    }

    /// Whether this run would have gone differently had the pins in
    /// `changed` changed at `cycle`: it read a pin at or after it, a pin
    /// could have interrupted or been captured, the receiver was listening to RXD, the SPI
    /// sampled MISO, SS could have stopped the SPI's master, or the TWI looked at
    /// what holds its lines high.
    pub fn depends_on_inputs_from(&self, cycle: u64, changed: C::Pins) -> bool {
        let pin = C::Pins::pin;
        self.irq_armed_seen
            || (self.watched.pins & changed).any()
            || self.last_input_read.is_some_and(|at| at >= cycle)
            || (self.rx_seen & changed).any()
            || (self.captures_seen & changed).any()
            || self.twi_seen && (changed & Self::twi_pins()).any()
            || self.last_miso_read.is_some_and(|at| at >= cycle)
                && (changed & pin(C::SPI.miso)).any()
            || self.ss_seen && (changed & pin(C::SPI.ss)).any()
            || self.last_twi_read.is_some_and(|at| at >= cycle)
                && (changed & Self::twi_pins()).any()
    }

    /// CPU cycles a bit lasts at the rate the receiver of USART `n` is set to,
    /// while it is on.
    pub fn receive_bit_cycles(&self, n: usize) -> Option<u64> {
        let usart = self.usarts.as_ref().get(n)?;
        usart.receiving().then(|| usart.format().bit_cycles())
    }

    // -----------------------------------------------------------------------
    // Data space
    // -----------------------------------------------------------------------

    pub(super) fn read(&mut self, address: u16) -> u8 {
        match address {
            0x00..=0x1F => self.data[usize::from(address)],
            0x20..=0xFF if !C::TINY => self.read_io(address as u8),
            0x20..=0x5F if C::TINY => self.read_tiny(address as u8),
            _ if C::EXTENDED && address < C::RAMSTART => self.read_high_io(address),
            _ => self.data.as_ref().get(usize::from(address)).copied().unwrap_or(0),
        }
    }

    pub(super) fn write(&mut self, address: u16, value: u8) {
        match address {
            0x00..=0x1F => self.data[usize::from(address)] = value,
            _ if address < C::RAMSTART => {
                // A pin no net drives reads the chip's own output, so a write
                // that moves that output is an edge on it like any other.
                // Pins on a net see the change when the net answers.
                let watching = self.pin_irqs_armed()
                    || self.moves_a_capture_pin(address)
                    || C::TINY && self.wired(address);
                let before = if watching { self.pin_bits() } else { C::Pins::default() };
                if C::TINY {
                    self.write_tiny(address as u8, value);
                } else if C::EXTENDED && address > 0xFF {
                    self.write_high_io(address, value);
                } else {
                    self.write_io(address as u8, value);
                }
                self.after_write();
                self.outputs_dirty = true;
                if watching {
                    let after = self.pin_bits();
                    if before != after {
                        self.pin_edges(before ^ after, after, self.cycle);
                        self.refresh_next_event();
                    }
                    if C::TINY && self.wired(address) {
                        self.settle_tiny(after);
                    }
                }
            }
            _ => {
                if let Some(cell) = self.data.as_mut().get_mut(usize::from(address)) {
                    *cell = value;
                }
            }
        }
    }

    /// SBI and CBI. On these parts they touch only their own bit, so on a
    /// register where writing a one does something — PINx toggles, a flag
    /// clears — the other bits are not written back as they were read.
    pub(super) fn write_bit(&mut self, address: u16, bit: u8, set: bool) {
        let mask = 1 << bit;
        let strobe = match address as u8 {
            // PINB is all an ATtiny85 has of these within SBI's reach.
            a if C::TINY => a == C::FIRST_PORT,
            0x23 | 0x26 | 0x29 | TIFR0..=TIFR2 | PCIFR | EIFR => true,
            0x20 | 0x2C | 0x2F | 0x32 | 0x38..=TIFR5 => C::EXTENDED,
            _ => false,
        };
        // SBI and CBI touch their own bit of the USI's registers too: its
        // status keeps the counter and clears no other flag, and its control
        // strobes nothing else. The converter's flag, which an ATtiny85 has
        // within reach, is cleared by a one written, not by one read back.
        let kept = match address as u8 {
            tiny::ADCSRA if C::TINY => Some(self.adc.status() & !adc::ADIF),
            tiny::USISR if C::TINY => Some(self.usi.counter()),
            tiny::USICR if C::TINY => Some(self.usi.stored_control()),
            _ => None,
        };
        let value = if let Some(kept) = kept {
            kept & !mask | if set { mask } else { 0 }
        } else if strobe {
            if set { mask } else { 0 }
        } else {
            // `sbi ACSR, ACD` switches the comparator off; the read it does on
            // the way is not the program looking at the comparator's output.
            let comparator = if C::TINY { tiny::ACSR } else { ACSR };
            let old = if address == u16::from(comparator) {
                self.data[usize::from(comparator)]
            } else {
                self.read(address)
            };
            if set { old | mask } else { old & !mask }
        };
        self.write(address, value);
    }

    fn timer(&mut self, t: usize) -> &mut Timer<C> {
        let cycle = self.cycle;
        let timer = &mut self.timers[t];
        timer.sync(cycle);
        timer
    }

    fn read_io(&mut self, a: u8) -> u8 {
        match a {
            0x23 | 0x26 | 0x29 => self.read_pins(Self::port_at(a)),
            0x24 | 0x27 | 0x2A => self.ddr.byte(Self::port_at(a)),
            0x25 | 0x28 | 0x2B => self.port.byte(Self::port_at(a)),
            0x20..=0x34 if C::EXTENDED => match (a - C::FIRST_PORT) % 3 {
                0 => self.read_pins(Self::port_at(a)),
                1 => self.ddr.byte(Self::port_at(a)),
                _ => self.port.byte(Self::port_at(a)),
            },
            TIFR0..=TIFR2 => self.timer(usize::from(a - TIFR0)).flags(),
            0x38..=TIFR5 if C::EXTENDED => self.timer(usize::from(a - TIFR0)).flags(),
            PCIFR => self.pcifr,
            EIFR => self.eifr,
            EIMSK => self.eimsk,
            EECR => self.eeprom.control(self.cycle),
            EEDR => self.eeprom.data,
            EEARL => self.eeprom.address_byte(false),
            EEARH => self.eeprom.address_byte(true),
            TCCR0A => self.timers[0].control_a(),
            TCCR0B => self.timers[0].control_b(),
            TCNT0 => self.timer(0).count() as u8,
            OCR0A => self.timers[0].compare_value(0) as u8,
            OCR0B => self.timers[0].compare_value(1) as u8,
            SPCR => self.spi.control(),
            SPSR => self.spi.status(),
            SPDR => self.spi.read_data(),
            ACSR => {
                if self.data[usize::from(ACSR)] & 0x80 == 0 {
                    self.note(Peripheral::Comparator);
                }
                self.data[usize::from(ACSR)]
            }
            MCUSR => self.mcusr,
            SPL => self.sp as u8,
            SPH => (self.sp >> 8) as u8,
            SREG => self.sreg,
            WDTCSR => self.watchdog.control(self.cycle),
            PCICR => self.pcicr,
            EICRA => self.eicr as u8,
            EICRB if C::EXTENDED => (self.eicr >> 8) as u8,
            PCMSK0..=PCMSK2 => self.pcmsk[usize::from(a - PCMSK0)],
            TIMSK0..=TIMSK2 => self.timers[usize::from(a - TIMSK0)].mask(),
            0x71..=TIMSK5 if C::EXTENDED => self.timers[usize::from(a - TIMSK0)].mask(),
            TIMER1..=0x8D => self.read_wide(1, a & 0x0F, u16::from(a)),
            TIMER3..=0x9D if C::EXTENDED => self.read_wide(3, a & 0x0F, u16::from(a)),
            TIMER4..=0xAD if C::EXTENDED => self.read_wide(4, a & 0x0F, u16::from(a)),
            adc::ADCL => self.adc.read_low(),
            adc::ADCH => self.adc.read_high(),
            adc::ADCSRA => self.adc.status(),
            adc::ADCSRB => self.adc.adcsrb,
            adc::ADMUX => self.adc.admux,
            adc::DIDR0 => self.adc.didr0,
            adc::DIDR2 if C::EXTENDED => self.adc.didr2,
            TCCR2A => self.timers[2].control_a(),
            TCCR2B => self.timers[2].control_b(),
            TCNT2 => self.timer(2).count() as u8,
            OCR2A => self.timers[2].compare_value(0) as u8,
            OCR2B => self.timers[2].compare_value(1) as u8,
            USART0..=0xC6 => self.read_usart(0, a & 7, u16::from(a)),
            USART1..=0xCE if C::EXTENDED => self.read_usart(1, a & 7, u16::from(a)),
            USART2..=0xD6 if C::EXTENDED => self.read_usart(2, a & 7, u16::from(a)),
            TWBR => self.twi.bit_rate,
            TWSR => self.twi.status(),
            TWDR => self.twi.data,
            TWCR => self.twi.control(),
            _ => self.data[usize::from(a)],
        }
    }

    /// The I/O above 0xFF, on a chip that has any.
    fn read_high_io(&mut self, address: u16) -> u8 {
        match address {
            PINH..=PORTL => {
                let (p, register) = Self::high_port_at(address);
                match register {
                    0 => self.read_pins(p),
                    1 => self.ddr.byte(p),
                    _ => self.port.byte(p),
                }
            }
            TIMER5..=0x12D => self.read_wide(5, address as u8 & 0x0F, address),
            USART3..=0x136 => self.read_usart(3, address as u8 & 7, address),
            _ => self.data[usize::from(address)],
        }
    }

    /// The port one of the first registers belongs to.
    #[inline]
    fn port_at(a: u8) -> usize {
        usize::from((a - C::FIRST_PORT) / 3)
    }

    /// The same above 0xFF, and which of the three registers it is.
    fn high_port_at(address: u16) -> (usize, u16) {
        (7 + usize::from((address - PINH) / 3), (address - PINH) % 3)
    }

    /// PINx.
    fn read_pins(&mut self, p: usize) -> u8 {
        self.last_input_read = Some(self.cycle);
        if self.cycle >= self.settled {
            let loose = self.loose_pins();
            // A port taken whole and pulled up somewhere is taken to be read
            // for those pins: the others on it may be anything, as the rows of
            // a keypad are while its columns are read.
            let pulled = self.port.byte(p) & !self.ddr.byte(p) & !loose.byte(p);
            let looked = match self.bits_looked_at() {
                Some(bits) => bits,
                None if pulled != 0 => 0,
                None => 0xFF,
            };
            self.read_loose |= C::Pins::port(p, looked) & loose;
        }
        self.pin_byte(p)
    }

    /// Inputs with no pull-up: what only the circuit can hold at a level.
    pub fn loose_pins(&self) -> C::Pins {
        let pulled = self.port.when(self.data[usize::from(MCUCR)] & C::PULL_UP_DISABLE == 0);
        !(self.ddr | pulled) & C::PORTS
    }

    /// Which bits of the port being read the program goes on to look at, from
    /// the instruction reading and the one after it: `digitalRead` loads a whole
    /// port and masks one pin out of it, so a read is not eight reads. None
    /// where they do not say.
    fn bits_looked_at(&self) -> Option<u8> {
        let at = |n: u32| self.flash.get(n as usize).copied().unwrap_or(0);
        let reading = at(self.pc.wrapping_sub(1));
        // SBIC and SBIS name their bit.
        if reading & 0xFD00 == 0x9900 {
            return Some(1 << (reading & 7));
        }
        // The register read into. The word before the program counter is an
        // LDS's address, and its opcode is the one before that.
        let long = at(self.pc.wrapping_sub(2));
        let into = if long & 0xFE0F == 0x9000 { long } else { reading } >> 4 & 0x1F;
        let next = at(self.pc);
        // ANDI, whose register is one of the upper sixteen.
        if next & 0xF000 == 0x7000 && 16 + (next >> 4 & 0xF) == into {
            return Some((next >> 4 & 0xF0) as u8 | (next & 0xF) as u8);
        }
        if next & 0xFC00 == 0x2000 {
            let (d, r) = (next >> 4 & 0x1F, (next & 0xF) | (next >> 5 & 0x10));
            if d == into {
                return Some(self.data[usize::from(r)]);
            }
            if r == into {
                return Some(self.data[usize::from(d)]);
            }
        }
        // SBRC and SBRS.
        if next & 0xFC08 == 0xFC00 && next >> 4 & 0x1F == into {
            return Some(1 << (next & 7));
        }
        None
    }

    /// What [`Self::read_pins`] and the converter have met loose since the last
    /// time this was asked: port pins, and converter inputs.
    pub fn take_loose_reads(&mut self) -> (C::Pins, u16) {
        (std::mem::take(&mut self.read_loose), std::mem::take(&mut self.converted_loose))
    }

    /// The loose pins with an interrupt armed on them, which watches a pin as a
    /// read does.
    pub fn armed_loose_pins(&self) -> C::Pins {
        let mut pins = C::Pins::default();
        if self.cycle >= self.settled && self.pin_irqs_armed() {
            let loose = self.loose_pins();
            for (n, &pin) in C::EXTERNAL.iter().enumerate() {
                if self.eimsk >> n & 1 != 0 {
                    pins |= C::Pins::pin(pin) & loose;
                }
            }
            for (group, &mask) in self.pcmsk.iter().enumerate() {
                if self.pcicr >> group & 1 == 0 {
                    continue;
                }
                for n in 0..8 * std::mem::size_of::<C::Pins>() as u32 {
                    let one = C::Pins::pin(n) & loose;
                    if one.any() && C::pin_change(one, group) & mask != 0 {
                        pins |= one;
                    }
                }
            }
        }
        pins
    }

    fn pin_byte(&self, p: usize) -> u8 {
        let bits = (self.pin_bits() & C::PORTS).byte(p);
        // A pin whose digital input DIDRn disables reads zero.
        bits & !match (C::EXTENDED, p) {
            // DIDR0's bit n is PBn's.
            (false, 0) if C::TINY => self.adc.didr0,
            (false, 1) | (true, 5) => self.adc.didr0,
            (true, 9) => self.adc.didr2,
            _ => 0,
        }
    }

    /// Register `r` of 16-bit timer `t`, which is at `address`.
    #[inline]
    fn read_wide(&mut self, t: usize, r: u8, address: u16) -> u8 {
        match r {
            TCCRA => self.timers[t].control_a(),
            TCCRB => self.timers[t].control_b(),
            TCCRC => 0,
            // Reading the low byte of TCNTn or ICRn latches the high byte into
            // TEMP, so the pair reads as one value even as it counts.
            TCNTL => {
                let timer = self.timer(t);
                let v = timer.count();
                timer.temp = (v >> 8) as u8;
                v as u8
            }
            ICRL => {
                let timer = &mut self.timers[t];
                let v = timer.capture();
                timer.temp = (v >> 8) as u8;
                v as u8
            }
            TCNTH | ICRH => self.timers[t].temp,
            // The compare registers read directly, without TEMP.
            OCRAL..=OCRBH => self.read_compare(t, r),
            OCRAL..=OCRCH if C::EXTENDED => self.read_compare(t, r),
            _ => self.data[usize::from(address)],
        }
    }

    #[inline]
    fn read_compare(&self, t: usize, r: u8) -> u8 {
        let v = self.timers[t].compare_value(usize::from((r - OCRAL) / 2));
        if r & 1 == 0 { v as u8 } else { (v >> 8) as u8 }
    }

    /// Register `r` of USART `n`, which is at `address`.
    #[inline]
    fn read_usart(&mut self, n: usize, r: u8, address: u16) -> u8 {
        let usart = &mut self.usarts[n];
        match r {
            UCSRA => usart.status() | usart.receiver.status(),
            UCSRB => usart.control_b | usart.receiver.ninth_bit(),
            UCSRC => usart.control_c,
            UBRRL => usart.generator.register() as u8,
            UBRRH => (usart.generator.register() >> 8) as u8,
            UDR => usart.receiver.read(),
            _ => self.data[usize::from(address)],
        }
    }

    fn write_io(&mut self, a: u8, v: u8) {
        match a {
            0x23 | 0x26 | 0x29 => self.write_port(Self::port_at(a), 0, v),
            0x24 | 0x27 | 0x2A => self.write_port(Self::port_at(a), 1, v),
            0x25 | 0x28 | 0x2B => self.write_port(Self::port_at(a), 2, v),
            0x20..=0x34 if C::EXTENDED => {
                self.write_port(Self::port_at(a), u16::from((a - C::FIRST_PORT) % 3), v);
            }
            TIFR0..=TIFR2 => self.timer(usize::from(a - TIFR0)).clear_flags(v),
            0x38..=TIFR5 if C::EXTENDED => self.timer(usize::from(a - TIFR0)).clear_flags(v),
            PCIFR => self.pcifr &= !v,
            EIFR => self.eifr &= !v,
            EIMSK => self.eimsk = v & Self::external_mask(),
            // An EEPROM read or write completes at once; see BACKLOG.md.
            EECR => {
                let cycle = self.cycle;
                self.stall = self.eeprom.write_control(v, cycle);
            }
            EEDR => self.eeprom.data = v,
            EEARL => self.eeprom.set_address_byte(false, v),
            EEARH => self.eeprom.set_address_byte(true, v),
            TCCR0A => self.timer(0).set_control_a(v),
            TCCR0B => {
                let timer = self.timer(0);
                timer.set_control_b(v & 0x3F);
                Self::force(timer, 2, v);
            }
            TCNT0 => self.timer(0).set_count(u16::from(v)),
            OCR0A => self.timer(0).set_compare_value(0, u16::from(v)),
            OCR0B => self.timer(0).set_compare_value(1, u16::from(v)),
            SPCR => {
                self.spi.write_control(v);
                if self.spi.slave() {
                    self.note(Peripheral::Spi);
                }
            }
            SPSR => self.spi.write_status(v),
            // The clock starts as the store ends.
            SPDR => self.spi.write_data(v, self.cycle + self.store_lands),
            ACSR => {
                // ACD is bit 7, ACIE bit 3. The comparator is on from reset,
                // so being on says nothing; an interrupt asked of it does.
                if v & 0x88 == 0x08 {
                    self.note(Peripheral::Comparator);
                }
                self.data[usize::from(ACSR)] = v;
            }
            // A flag is cleared by writing a zero to it, and cannot be set.
            MCUSR => {
                self.mcusr &= v;
                self.watchdog.set_forced(self.mcusr & WDRF != 0, self.cycle);
            }
            // As many bits as address the 256 KB: RAMPZ goes with a byte
            // address and EIND with a word one.
            RAMPZ if C::LONG_PC => self.data[usize::from(RAMPZ)] = v & 0x03,
            EIND if C::LONG_PC => self.data[usize::from(EIND)] = v & 0x01,
            SPL => self.sp = (self.sp & 0xFF00) | u16::from(v),
            // An ATmega328P has only the bits that address its SRAM, SP11..SP8
            // for RAMEND 0x08FF, the rest reading zero.
            SPH => self.sp = (self.sp & 0x00FF) | u16::from(v & C::SPH_BITS) << 8,
            SREG => self.sreg = v,
            WDTCSR => self.watchdog.write_control(v, self.cycle),
            PCICR => self.pcicr = v & 7,
            EICRA => {
                let bits = if C::EXTENDED { 0xFF } else { 0x0F };
                self.set_sense((self.eicr & 0xFF00) | u16::from(v & bits));
            }
            EICRB if C::EXTENDED => self.set_sense((self.eicr & 0x00FF) | u16::from(v) << 8),
            PCMSK0..=PCMSK2 => self.pcmsk[usize::from(a - PCMSK0)] = v,
            TIMSK0..=TIMSK2 => self.timers[usize::from(a - TIMSK0)].set_mask(v),
            0x71..=TIMSK5 if C::EXTENDED => self.timers[usize::from(a - TIMSK0)].set_mask(v),
            CLKPR => self.write_clock_prescaler(usize::from(a), v),
            ASSR => {
                if v & 0x20 != 0 {
                    self.note(Peripheral::Timer2Crystal);
                }
                // The rest are the busy flags, which read 0: nothing is slow.
                self.data[usize::from(a)] = v & 0x60;
            }
            // Extended I/O, like UDRn: the write lands as the store ends, and
            // the converter's clock edges are counted from there.
            adc::ADCSRA => {
                let started = self.adc.write_status(v, self.cycle + 2);
                if started && self.adc.on_thermometer() {
                    self.note(Peripheral::Thermometer);
                }
                if self.adc.foreign_trigger() {
                    self.note(Peripheral::AdcTrigger);
                }
            }
            adc::ADCSRB => {
                self.adc.write_trigger(v, self.cycle + 2);
                if self.adc.foreign_trigger() {
                    self.note(Peripheral::AdcTrigger);
                }
            }
            adc::ADMUX => self.adc.write_mux(v, self.cycle + 2),
            adc::DIDR0 => self.adc.didr0 = if C::EXTENDED { v } else { v & 0x3F },
            adc::DIDR2 if C::EXTENDED => self.adc.didr2 = v,
            // The result registers are read-only.
            adc::ADCL | adc::ADCH => {}
            TIMER1..=0x8D => self.write_wide(1, a & 0x0F, u16::from(a), v),
            TIMER3..=0x9D if C::EXTENDED => self.write_wide(3, a & 0x0F, u16::from(a), v),
            TIMER4..=0xAD if C::EXTENDED => self.write_wide(4, a & 0x0F, u16::from(a), v),
            TCCR2A => self.timer(2).set_control_a(v),
            TCCR2B => {
                let timer = self.timer(2);
                timer.set_control_b(v & 0x3F);
                Self::force(timer, 2, v);
            }
            TCNT2 => self.timer(2).set_count(u16::from(v)),
            OCR2A => self.timer(2).set_compare_value(0, u16::from(v)),
            OCR2B => self.timer(2).set_compare_value(1, u16::from(v)),
            USART0..=0xC6 => self.write_usart(0, a & 7, u16::from(a), v),
            USART1..=0xCE if C::EXTENDED => self.write_usart(1, a & 7, u16::from(a), v),
            USART2..=0xD6 if C::EXTENDED => self.write_usart(2, a & 7, u16::from(a), v),
            TWBR => self.twi.bit_rate = v,
            TWSR => self.twi.set_status(v),
            TWDR => self.twi.write_data(v),
            TWAR => {
                // 0xFE is what it holds at reset.
                if v != 0xFE && self.twi.bus.has_pico() {
                    self.note(Peripheral::I2cPico);
                }
                self.data[usize::from(a)] = v;
            }
            // Extended I/O again: the bus starts as the store ends.
            TWCR => self.twi.write_control(v, self.cycle + 2),
            _ => self.data[usize::from(a)] = v,
        }
    }

    /// The I/O above 0xFF, on a chip that has any.
    fn write_high_io(&mut self, address: u16, v: u8) {
        match address {
            PINH..=PORTL => {
                let (p, register) = Self::high_port_at(address);
                self.write_port(p, register, v);
            }
            TIMER5..=0x12D => self.write_wide(5, address as u8 & 0x0F, address, v),
            USART3..=0x136 => self.write_usart(3, address as u8 & 7, address, v),
            _ => self.data[usize::from(address)] = v,
        }
    }

    /// EIMSK's bits: one for each external interrupt.
    fn external_mask() -> u8 {
        ((1u16 << C::EXTERNAL.len()) - 1) as u8
    }

    /// PINx, DDRx or PORTx, by `register`.
    #[inline]
    fn write_port(&mut self, p: usize, register: u16, v: u8) {
        let (written, value) = (C::Pins::port(p, 0xFF), C::Pins::port(p, v) & C::PORTS);
        match register {
            0 => self.port = self.port ^ value,
            1 => self.ddr = (self.ddr & !written) | value,
            _ => self.port = (self.port & !written) | value,
        }
    }

    /// See [`Self::read_wide`].
    #[inline]
    fn write_wide(&mut self, t: usize, r: u8, address: u16, v: u8) {
        let timer = self.timer(t);
        // Writing a high byte only fills TEMP; the low byte writes both.
        let value = u16::from(timer.temp) << 8 | u16::from(v);
        let compare = usize::from(r.saturating_sub(OCRAL) / 2);
        match r {
            TCCRA => timer.set_control_a(v),
            TCCRB => timer.set_control_b(v),
            TCCRC => Self::force(timer, if C::EXTENDED { 3 } else { 2 }, v),
            TCNTL => timer.set_count(value),
            ICRL => timer.set_capture(value),
            0x8 | 0xA => timer.set_compare_value(compare, value),
            0xC if C::EXTENDED => timer.set_compare_value(compare, value),
            TCNTH | ICRH | 0x9 | OCRBH => timer.temp = v,
            OCRCH if C::EXTENDED => timer.temp = v,
            _ => self.data[usize::from(address)] = v,
        }
    }

    /// See [`Self::read_usart`].
    #[inline]
    fn write_usart(&mut self, n: usize, r: u8, address: u16, v: u8) {
        let usart = &mut self.usarts[n];
        match r {
            UCSRA => {
                let kept = usart.status & TXC & !v;
                usart.status = kept | (v & 0x03);
            }
            UCSRB => {
                if v & RXEN == 0 {
                    usart.receiver.disable();
                }
                // RXB8n is the receiver's to set.
                usart.control_b = v & !0x02;
            }
            UCSRC => {
                usart.control_c = v;
                // UMSELn1:0, asynchronous at 0.
                if v & 0xC0 != 0 {
                    self.note(Peripheral::UsartClocked);
                }
            }
            UBRRL => usart.generator.write_low(v, self.cycle + self.store_lands),
            UBRRH => usart.generator.write_high(v, self.cycle + self.store_lands),
            // Extended I/O is reached only by the two-cycle stores, and a
            // write lands as the instruction ends.
            UDR => usart.write(v, self.cycle + 2),
            _ => self.data[usize::from(address)] = v,
        }
    }

    /// CLKPR. CLKPCE alone unlocks it, and a divider written without it within
    /// four cycles, counted between the starts of the two instructions, takes:
    /// 0 to 8 divide by 1 to 256, and the rest are reserved and change nothing.
    fn write_clock_prescaler(&mut self, at: usize, v: u8) {
        if v == 0x80 {
            // Writing it again does not stretch the four cycles.
            if self.clkpce_at.is_none_or(|armed| self.cycle > armed + 4) {
                self.clkpce_at = Some(self.cycle);
            }
        } else if v & 0x80 == 0
            && self.clkpce_at.take().is_some_and(|armed| self.cycle <= armed + 4)
            && v & 0x0F <= 8
        {
            self.data.as_mut()[at] = v & 0x0F;
            self.reclock = Some(1 << (v & 0x0F));
        }
    }

    /// Everything that keeps its own time is told of the CPU's new clock. The
    /// timers, the serial ports and the converter count CPU cycles, and need
    /// nothing.
    fn divide_clock(&mut self, divider: u16) {
        let cycle = self.cycle;
        self.clock.divide(divider, cycle);
        let hz = self.clock.hz();
        self.watchdog.set_clock(hz, cycle);
        self.eeprom.set_clock(hz, cycle);
        if C::TINY {
            self.timer1.set_clock(hz, cycle);
        }
        self.refresh_next_event();
    }

    /// What a write to any I/O register can have changed.
    fn after_write(&mut self) {
        // A USI in a wire mode, or on an outside clock, takes what the pins do.
        if self.pin_irqs_armed() || C::TINY && self.usi.active() {
            self.irq_armed_seen = true;
        }
        self.rx_seen |= self.receiving();
        self.captures_seen |= self.capturing();
        self.twi_seen |= self.twi.hears();
        if self.ss_listening() {
            self.ss_seen = true;
            self.check_ss(self.cycle);
        }
        self.refresh_next_event();
    }

    /// Record the first use of a peripheral that is not simulated.
    fn note(&mut self, peripheral: Peripheral) {
        self.note_at(self.cycle, peripheral);
    }

    fn note_at(&mut self, cycle: u64, peripheral: Peripheral) {
        let bit = 1 << peripheral as u8;
        if self.noticed & bit == 0 {
            self.noticed |= bit;
            self.notices.push((cycle, peripheral));
        }
    }

    /// The FOCnA, FOCnB and FOCnC strobes, from bit 7 down of whichever register
    /// has them. FOCnC is there on `channels` of three.
    fn force(timer: &mut Timer<C>, channels: usize, v: u8) {
        for ch in 0..channels {
            if v & 0x80 >> ch != 0 {
                timer.force(ch);
            }
        }
    }

    /// To be called when a peripheral's registers or its state changed.
    fn refresh_next_event(&mut self) {
        self.none_asking = false;
        self.next_sample = self.sample_due();
        // A timer with its clock stopped has nothing coming.
        let stopped = self.io_stopped();
        let timers = self.timers.as_ref().iter().map(Timer::next_event);
        self.next_event = timers
            .filter(|_| !stopped)
            .chain(self.usarts.as_ref().iter().map(Usart::next_event))
            .chain(self.capture_due.iter().copied().filter(|_| !stopped))
            .chain([
                self.twi.next_event(),
                self.spi.next_event(),
                self.eeprom.next_event(),
                self.adc.next_event(),
                self.watchdog.next_event(self.cycle),
                if C::TINY && !stopped { self.timer1.next_event() } else { u64::MAX },
            ])
            .min()
            .unwrap_or(u64::MAX);
    }

    /// Do whatever the peripherals have to do at `at`.
    fn process_events(&mut self, at: u64) {
        if !self.io_stopped() {
            for timer in self.timers.as_mut() {
                if timer.next_event() <= at {
                    timer.sync(at);
                }
            }
            if C::TINY && self.timer1.next_event() <= at {
                self.timer1.sync(at);
            }
            for (k, &(t, _)) in C::CAPTURES.iter().enumerate() {
                if self.capture_due[k] <= at {
                    self.capture_due[k] = u64::MAX;
                    self.timers[t].sync(at);
                    self.timers[t].capture_count();
                }
            }
        }
        for (n, usart) in self.usarts.as_mut().iter_mut().enumerate() {
            if usart.next_event() <= at
                && let Some(byte) = usart.event(at)
            {
                self.serial.push((at, n as u8, byte));
            }
        }
        if self.twi.next_event() <= at {
            if !self.twi.bus.is_empty() && !self.twi.bus.is_shared() {
                self.last_twi_read = Some(at);
                let out = self.outputs();
                let PinLevels { high, floating } = self.inputs;
                let up = (high & !floating) | (out.pullup & floating);
                // A line this pulls low says nothing: the last word on it stands.
                let looked = Self::twi_pins() & !out.driven;
                self.twi_unpulled = (self.twi_unpulled & !looked) | (!up & looked);
                self.twi_held = (self.twi_held & !looked) | (!high & !floating & looked);
                // A backpack's resistors are on the lines whether or not anything draws them.
                let floating = !self.twi.bus.has_pull_ups() && self.twi_unpulled.any();
                self.twi.bus.set_floating(floating);
                self.twi.bus.set_held(self.twi_held.any());
            }
            match self.twi.event(self.clock.time_of(at)) {
                Some(Trouble::Unanswered) => self.note_at(at, Peripheral::I2c),
                Some(Trouble::Stuck) => self.note_at(at, Peripheral::I2cStuck),
                None => {}
            }
        }
        if self.spi.next_event() <= at {
            let miso = self.spi.samples_next() && {
                self.last_miso_read = Some(at);
                (self.pin_bits() & C::Pins::pin(C::SPI.miso)).any()
            };
            self.spi.event(miso);
        }
        if self.eeprom.next_event() <= at {
            self.eeprom.event();
        }
        if self.adc.next_event() <= at {
            self.adc.complete();
        }
        if self.watchdog.next_event(at) <= at
            && self.watchdog.event(at) == Some(Timeout::Reset)
            // A CPU stopped on a fault stays stopped where it said it did.
            && self.fault.is_none()
        {
            // At the instruction boundary the time-out is seen at, which an
            // instruction under way can have run a few cycles past.
            self.reset(self.cycle.max(at), WDRF);
        }
        self.progress += 1;
        self.refresh_next_event();
    }

    // -----------------------------------------------------------------------
    // Stack and interrupts
    // -----------------------------------------------------------------------

    pub(super) fn push(&mut self, value: u8) {
        self.write(self.sp, value);
        self.sp = self.sp.wrapping_sub(1);
    }

    pub(super) fn pop(&mut self) -> u8 {
        self.sp = self.sp.wrapping_add(1);
        self.read(self.sp)
    }

    /// A return address, as the hardware stacks it: low byte at the higher
    /// address, pushed first.
    pub(super) fn push_pc(&mut self, pc: u32) {
        self.push(pc as u8);
        self.push((pc >> 8) as u8);
        if C::LONG_PC {
            self.push((pc >> 16) as u8);
        }
    }

    pub(super) fn pop_pc(&mut self) -> u32 {
        let top = if C::LONG_PC { self.pop() } else { 0 };
        let high = self.pop();
        let low = self.pop();
        u32::from_be_bytes([0, top, high, low]) & Self::PC_MASK
    }

    /// The highest-priority interrupt asking to be served, the one with the lowest
    /// vector — whatever the I flag says.
    fn pending_interrupt(&self) -> Option<Source> {
        if C::TINY {
            return self.pending_tiny();
        }
        if self.eimsk != 0
            && let Some(source) = self.pending_external()
        {
            return Some(source);
        }
        let changed = self.pcifr & self.pcicr;
        if changed != 0 {
            return Some(Source::PinChange(changed.trailing_zeros() as u8));
        }
        if self.watchdog.pending() {
            return Some(Source::Watchdog);
        }
        if let Some(source) = self.pending_timer(2).or_else(|| self.pending_timer(1)) {
            return Some(source);
        }
        if let Some(source) = self.pending_timer(0) {
            return Some(source);
        }
        if self.spi.interrupt() {
            return Some(Source::Spi);
        }
        if let Some(source) = self.pending_usart(0) {
            return Some(source);
        }
        if self.adc.interrupt() {
            return Some(Source::Adc);
        }
        if self.eeprom.interrupt() {
            return Some(Source::Eeprom);
        }
        if C::EXTENDED
            && let Some(source) = self.pending_timer(3).or_else(|| self.pending_usart(1))
        {
            return Some(source);
        }
        if self.twi.interrupt() {
            return Some(Source::Twi);
        }
        if C::EXTENDED {
            let timers = self.pending_timer(4).or_else(|| self.pending_timer(5));
            return timers.or_else(|| self.pending_usart(2)).or_else(|| self.pending_usart(3));
        }
        None
    }

    /// The same, looked for only where it can have changed.
    #[inline]
    fn asking(&mut self) -> Option<Source> {
        if self.none_asking {
            return None;
        }
        let source = self.pending_interrupt();
        self.none_asking = source.is_none();
        source
    }

    fn pending_external(&self) -> Option<Source> {
        let mut external = self.eifr & self.eimsk;
        for (n, &pin) in C::EXTERNAL.iter().enumerate() {
            let low_level = (self.eicr >> (2 * n)) & 3 == 0;
            if low_level
                && self.eimsk & (1 << n) != 0
                && !(self.pin_bits() & C::Pins::pin(pin)).any()
            {
                external |= 1 << n;
            }
        }
        (external != 0).then(|| Source::External(external.trailing_zeros() as u8))
    }

    /// A capture first, then the compares, then the overflow.
    #[inline]
    fn pending_timer(&self, t: usize) -> Option<Source> {
        let pending = self.timers[t].pending();
        if pending == 0 {
            return None;
        }
        let compares = pending & (OCFA | OCFA << 1 | OCFA << 2);
        let flag = if pending & ICF != 0 {
            ICF
        } else if compares != 0 {
            1 << compares.trailing_zeros()
        } else {
            TOV
        };
        Some(Source::Timer(t as u8, flag))
    }

    #[inline]
    fn pending_usart(&self, n: usize) -> Option<Source> {
        let usart = &self.usarts[n];
        if usart.control_b & (RXCIE | TXCIE | UDRIE) == 0 {
            return None;
        }
        let status = usart.status();
        if usart.receiver.status() & receiver::RXC != 0 && usart.control_b & RXCIE != 0 {
            return Some(Source::Received(n as u8));
        }
        if status & UDRE != 0 && usart.control_b & UDRIE != 0 {
            return Some(Source::DataEmpty(n as u8));
        }
        if status & TXC != 0 && usart.control_b & TXCIE != 0 {
            return Some(Source::Sent(n as u8));
        }
        None
    }

    /// The flag the hardware clears when it runs a vector. UDRE stays: it is a
    /// state, not an event, and the handler has to fill the buffer to end it.
    /// So does the TWI's TWINT, which holds the bus until the handler writes it.
    fn acknowledge(&mut self, source: Source) {
        match source {
            Source::External(n) => self.eifr &= !(1 << n),
            Source::PinChange(n) => self.pcifr &= !(1 << n),
            Source::Watchdog => self.watchdog.acknowledge(),
            Source::Timer(1, flag) if C::TINY => self.timer1.clear_flags(flag),
            Source::Timer(t, flag) => self.timers[usize::from(t)].clear_flags(flag),
            Source::Spi => self.spi.acknowledge(),
            Source::Sent(n) => self.usarts[usize::from(n)].status &= !TXC,
            Source::Adc => self.adc.acknowledge(),
            // The USI's flags stay until the program writes them.
            Source::Received(_) | Source::DataEmpty(_) | Source::Eeprom | Source::Twi => {}
            Source::UsiStart | Source::UsiOverflow => {}
        }
    }

    /// Four cycles to stack the return address, clear I and jump to the vector,
    /// or five with one of three bytes; as many more when the interrupt is also
    /// what woke the CPU.
    fn interrupt(&mut self, source: Source, waking: bool) {
        self.acknowledge(source);
        self.interrupted_at.get_or_insert(self.sp);
        self.push_pc(self.pc);
        self.sreg &= !(1 << I);
        self.pc = u32::from(C::vector(source)) * C::VECTOR_WORDS;
        let response = if C::LONG_PC { 5 } else { 4 };
        self.cycle += if waking { 2 * response } else { response };
        self.progress += 1;
    }

    // -----------------------------------------------------------------------
    // Sleep
    // -----------------------------------------------------------------------

    fn io_stopped(&self) -> bool {
        self.sleeping && self.sleep != Sleep::Idle
    }

    /// `sleep`, with the sleep enable bit set.
    pub(super) fn fall_asleep(&mut self) {
        let (shift, mask) = C::SLEEP_MODE;
        let mode = (self.data[usize::from(C::SLEEP_ENABLE.0)] >> shift) & mask;
        self.sleeping = true;
        self.sleep = match mode {
            0 => Sleep::Idle,
            1 => Sleep::Quiet,
            _ => Sleep::Deep,
        };
        if self.sleep == Sleep::Idle {
            return;
        }
        // The timers count up to here and stand.
        let cycle = self.cycle;
        for timer in self.timers.as_mut() {
            timer.sync(cycle);
        }
        if C::TINY {
            self.timer1.sync(cycle);
        }
        // Entering noise reduction starts a conversion by itself.
        if self.sleep == Sleep::Quiet && self.adc.start(cycle) && self.adc.on_thermometer() {
            self.note(Peripheral::Thermometer);
        }
        self.refresh_next_event();
    }

    /// Whether something now asking for an interrupt ends the sleep. None does
    /// with interrupts off, and a mode that stops a clock is ended only by what
    /// can ask without it.
    fn wakes(&mut self) -> bool {
        if self.sreg & (1 << I) == 0 {
            return false;
        }
        if self.sleep == Sleep::Idle {
            return self.asking().is_some();
        }
        // The external interrupts, the pin changes, the watchdog and the USI's
        // start detector work without a clock.
        self.eimsk != 0 && self.pending_external().is_some()
            || self.pcifr & self.pcicr != 0
            || self.watchdog.pending()
            // A TWI's address is matched with no clock.
            || self.twi.addressed_interrupt()
            || C::TINY && self.usi.start_interrupt()
            || self.sleep == Sleep::Quiet && (self.adc.interrupt() || self.eeprom.interrupt())
    }

    fn wake(&mut self) {
        let stopped = self.io_stopped();
        self.sleeping = false;
        if stopped {
            let cycle = self.cycle;
            for timer in self.timers.as_mut() {
                timer.stand_until(cycle);
            }
            if C::TINY {
                self.timer1.stand_until(cycle);
            }
            self.refresh_next_event();
        }
    }

    // -----------------------------------------------------------------------
    // Running
    // -----------------------------------------------------------------------

    /// [`Self::run_until`] with no debugger.
    #[cfg(test)]
    pub fn run(&mut self, limit: u64, watch: &Watch<C::Pins>) -> Stop {
        self.run_until(limit, watch, None)
    }

    /// Run until a watched output changes, the CPU faults, `limit` is reached,
    /// or nothing could ever happen again — or, for a debugger, until the
    /// instruction about to run is one of `traps`.
    ///
    /// Instructions are atomic, so the run can end up to a few cycles past
    /// `limit`: one that starts before it is finished.
    pub fn run_until(&mut self, limit: u64, watch: &Watch<C::Pins>, traps: Option<&Traps>) -> Stop {
        // An instruction let go is looked for even with nowhere to stop: missed here,
        // it would be let go the next time the program came to it.
        let traps = traps.or_else(|| self.released.is_some().then(Traps::none));
        let mut seen = self.outputs();
        loop {
            while self.next_event <= self.cycle {
                let at = self.next_event;
                // An SPI edge that samples MISO reads a pin, and what the pin
                // does from `limit` on is not known yet: held to the limit, as
                // the receiver is below, rather than to the end of the
                // instruction that crossed it.
                if at >= limit && self.spi.next_event() == at && self.spi.samples_next() {
                    break;
                }
                // The same for what holds SDA and SCL.
                if at >= limit && self.twi.next_event() == at && self.twi.bus.is_attached() {
                    break;
                }
                // A conversion cannot finish without what it sampled, and only
                // the analog side knows that.
                if self.adc.waiting(at) {
                    return Stop::Sample(at);
                }
                let sent = self.serial.len();
                let noticed = self.notices.len();
                self.process_events(at);
                if std::mem::take(&mut self.reclocked) {
                    return Stop::Changed(self.cycle);
                }
                let now = self.outputs();
                // A byte is worth stopping for too: it is the one thing a
                // serial monitor shows, and otherwise it would be seen only
                // when the run next stopped for something else. So is a
                // notice, for the same reason.
                if now.differs(&seen, watch)
                    || self.serial.len() > sent
                    || self.notices.len() > noticed
                {
                    return Stop::Changed(at);
                }
                seen = now;
            }
            // The receiver reads a pin, and what the pin does from `limit` on
            // is not known yet: it is the one peripheral held to the limit
            // rather than to the end of the instruction that crossed it.
            let known = self.cycle.min(limit.saturating_sub(1));
            if self.next_sample <= known {
                self.receive_until(known);
            }
            if self.cycle >= limit {
                return Stop::Limit;
            }
            if self.fault.is_some() || self.sleeping {
                if self.fault.is_none() && self.wakes() {
                    self.wake();
                    if let Some(source) = self.asking() {
                        self.interrupt(source, true);
                    }
                    continue;
                }
                let next = self.next_event.min(self.next_sample);
                if next == u64::MAX {
                    return Stop::Idle;
                }
                self.cycle = next.min(limit);
                continue;
            }
            let enabled = self.sreg & (1 << I) != 0 && !self.inhibit;
            match enabled.then(|| self.asking()).flatten() {
                Some(source) => self.interrupt(source, false),
                None => {
                    // One loop with this test in it, and not two loops: the
                    // CPU is no longer inlined into either of two, and that
                    // cost a run without a debugger a quarter of its speed.
                    if let Some(traps) = traps
                        && self.trapped(traps)
                    {
                        return Stop::Trap(self.cycle);
                    }
                    self.inhibit = false;
                    let noticed = self.notices.len();
                    let cycles = self.execute();
                    self.progress += 1;
                    if self.fault.is_some() {
                        return Stop::Fault(self.cycle);
                    }
                    self.cycle += cycles + std::mem::take(&mut self.stall);
                    // A run ends where the clock changes, so that no run
                    // spans two: its cycles are not the same time.
                    if let Some(divider) = self.reclock.take() {
                        self.divide_clock(divider);
                        return Stop::Changed(self.cycle);
                    }
                    // Worth stopping for, as a byte is: otherwise the notice
                    // would wait for whatever next ends the run, up to a
                    // horizon, before anyone outside saw it.
                    if self.notices.len() > noticed {
                        return Stop::Changed(self.cycle);
                    }
                }
            }
            if std::mem::take(&mut self.outputs_dirty) {
                let now = self.outputs();
                if now.differs(&seen, watch) {
                    return Stop::Changed(self.cycle);
                }
                seen = now;
            }
        }
    }

    /// Whether the instruction about to run is one to stop before.
    fn trapped(&mut self, traps: &Traps) -> bool {
        let changed = !traps.watches().is_empty() && self.observe(traps.watches());
        if self.released == Some((self.pc, self.sp)) {
            self.released = None;
            if !changed {
                return false;
            }
        }
        if changed {
            return true;
        }
        let pin_looked = Cell::new(false);
        let hit = traps.hit(
            self.pc,
            self.sp,
            || self.interrupted_at.is_some(),
            |at| {
                pin_looked.set(pin_looked.get() || matches!(Self::port_register(at), Some((_, 0))));
                self.peek(at)
            },
        );
        // A check that looks at a pin makes the run depend on it, as a read does.
        if pin_looked.get() {
            self.last_input_read = Some(self.cycle);
        }
        hit
    }

    /// Look at the watched bytes, ahead of an instruction. True if one is not
    /// what it was ahead of the one before.
    fn observe(&mut self, watches: &[Watchpoint]) -> bool {
        // Between the two stores of an `int` a watched variable is neither the
        // old value nor the new: looked at once the last `sts` to it has run.
        let flash = |at: u32| self.flash[(at & Self::PC_MASK) as usize];
        let storing = flash(self.pc) & 0xFE0F == 0x9200;
        if storing && watches.iter().any(|w| w.address == flash(self.pc + 1)) {
            self.watched.pc = self.pc;
            return false;
        }
        let mut changed = false;
        for (k, watch) in watches.iter().enumerate() {
            let now = self.peek(watch.address) & watch.mask;
            if let Some(seen) = self.watched.seen.get_mut(k) {
                changed |= std::mem::replace(seen, now) != now;
            }
        }
        self.watched.by = changed.then_some(self.watched.pc);
        self.watched.pc = self.pc;
        changed
    }

    /// Take the watched bytes as they are now for what has been seen of them:
    /// after they are set, and after a stretch run with nowhere to stop.
    pub fn sync_watches(&mut self, watches: &[Watchpoint]) {
        let seen: Vec<u8> = watches.iter().map(|w| self.peek(w.address) & w.mask).collect();
        let mut pins = C::Pins::default();
        for watch in watches {
            if let Some((port, 0)) = Self::port_register(watch.address) {
                pins |= C::Pins::port(port, watch.mask);
            }
        }
        self.watched = Watched { seen, pins, pc: self.pc, by: None };
    }

    /// Word address of the instruction before the last stop for a change.
    pub fn changed_by(&self) -> Option<u32> {
        self.watched.by
    }

    /// The port and register of one of `PINx` (0), `DDRx` (1) and `PORTx` (2).
    fn port_register(address: u16) -> Option<(usize, u16)> {
        let first = u16::from(C::FIRST_PORT);
        let low = match (C::TINY, C::EXTENDED) {
            (true, _) => first + 2,
            (_, true) => 0x34,
            _ => 0x2B,
        };
        if (first..=low).contains(&address) {
            let at = address - first;
            Some((usize::from(at / 3), at % 3))
        } else if C::EXTENDED && (PINH..=PORTL).contains(&address) {
            Some(Self::high_port_at(address))
        } else {
            None
        }
    }

    /// A byte of RAM or of a port's registers, read without doing to the chip
    /// what the program reading it would. Anything else reads 0 here.
    fn peek(&self, address: u16) -> u8 {
        match Self::port_register(address) {
            Some((port, 0)) => self.pin_byte(port),
            Some((port, 1)) => self.ddr.byte(port),
            Some((port, _)) => self.port.byte(port),
            None if address >= C::RAMSTART => {
                self.data.as_ref().get(usize::from(address)).copied().unwrap_or(0)
            }
            None => 0,
        }
    }

    /// What the EEPROM holds.
    pub fn eeprom(&self) -> Vec<u8> {
        self.eeprom.cells.as_ref().to_vec()
    }

    /// Let the program go on from an instruction it was stopped before.
    pub fn release(&mut self) {
        self.released = Some((self.pc, self.sp));
    }

    /// From here on, an interrupt is an interruption of the step now begun.
    pub fn begin_step(&mut self) {
        self.interrupted_at = None;
    }

    /// Back from an interrupt: from all of them, if the stack is where it was.
    pub(super) fn returned_from_interrupt(&mut self) {
        if self.interrupted_at.is_some_and(|sp| self.sp >= sp) {
            self.interrupted_at = None;
        }
    }

    /// The program counter, the stack pointer and SREG.
    pub fn registers(&self) -> (u32, u16, u8) {
        (self.pc, self.sp, self.sreg)
    }

    /// The whole data space as the program would read it now. Reading some of
    /// the I/O registers changes them, so this is for a copy that is thrown away.
    pub fn into_data(mut self) -> Vec<u8> {
        (0..=C::RAMEND).map(|address| self.read(address)).collect()
    }

    /// When a receiver samples its pin next.
    fn sample_due(&self) -> u64 {
        let mut next = u64::MAX;
        for usart in self.usarts.as_ref() {
            next = next.min(usart.receiver.next_at());
        }
        next
    }

    /// Take every receiver sample due at or before `cycle`.
    fn receive_until(&mut self, cycle: u64) {
        for n in 0..C::USARTS.len() {
            while self.usarts[n].receiver.next_at() <= cycle {
                let high = (self.pin_bits() & C::Pins::pin(C::USARTS[n].0)).any();
                let usart = &mut self.usarts[n];
                let at = usart.receiver.next_at();
                if usart.receiver.sample(high) {
                    let next = usart.generator.tick_from(at + 1).at;
                    usart.receiver.falling_edge(next, usart.format());
                }
                self.progress += 1;
            }
        }
        self.none_asking = false;
        self.next_sample = self.sample_due();
    }

    #[cfg(test)]
    pub(super) fn raise_timer_flags(&mut self, t: usize, flags: u8) {
        self.timers[t].raise(flags);
        self.none_asking = false;
    }

    /// The sample-and-hold cycle of the conversion under way, if it has not
    /// been given what it sampled.
    pub fn adc_sample_needed(&self) -> Option<u64> {
        self.adc.sample_needed()
    }

    /// What the conversion under way sampled, for a run stopped with
    /// [`Stop::Sample`] to go on.
    pub fn give_adc_levels(&mut self, levels: AnalogLevels) {
        if let Some(channel) = self.adc.single_ended().filter(|_| self.cycle >= self.settled) {
            self.converted_loose |= 1 << channel;
        }
        self.adc.give(levels);
    }

    /// Stand idle up to `cycle`: what an [`Stop::Idle`] machine does while
    /// time passes outside it.
    pub fn idle_until(&mut self, cycle: u64) {
        self.cycle = self.cycle.max(cycle);
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::super::asm::*;
    use super::super::chip::Atmega328p;
    use super::*;
    use crate::i2c::{Ssd1306, Target};

    /// An ATmega328P, which every test here is about unless it says otherwise.
    type Machine = super::Machine<Atmega328p>;
    const RAMEND: u16 = Atmega328p::RAMEND;
    const PB2: u32 = 2;
    const PB3: u32 = 3;
    const PB4: u32 = 4;
    const PB5: u32 = 5;
    const PD0: u32 = 16;
    const PD1: u32 = 17;
    const PD2: u32 = 18;
    const UCSR0A: u8 = USART0 + UCSRA;
    const UCSR0B: u8 = USART0 + UCSRB;
    const UCSR0C: u8 = USART0 + UCSRC;
    const UBRR0L: u8 = USART0 + UBRRL;
    const UDR0: u8 = USART0 + UDR;

    pub fn machine(words: &[u16]) -> Machine {
        let image: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
        Machine::new(flash_words::<Atmega328p>(&image), 0, 16e6)
    }

    /// Run until the program counter reaches word `pc`, returning the cycle.
    pub fn run_to(m: &mut Machine, pc: u32, limit: u64) -> u64 {
        let all = Watch { drive: !0, pullup: !0 };
        while m.pc != pc || m.sleeping {
            assert!(m.cycle < limit, "never reached {pc:#x}: {m:?}");
            let _ = m.run(m.cycle + 1, &all);
            assert!(m.fault.is_none(), "{m:?}");
        }
        m.cycle
    }

    /// Every way a program looks at a pin of port D, and the bits it looks at.
    #[test]
    fn a_read_of_a_loose_pin_is_reported_by_the_bits_looked_at() {
        const PIND: u16 = 0x09;
        const PORTD_IO: u16 = 0x0B;
        let read = |program: &[u16], settled: bool| {
            let mut words = program.to_vec();
            words.extend([nop(), rjmp(-1)]);
            let mut m = machine(&words);
            if settled {
                m.cycle = 1_000_000;
            }
            let limit = m.cycle + 100;
            run_to(&mut m, words.len() as u32 - 1, limit);
            (m.take_loose_reads().0 >> 16) as u8
        };
        // What `digitalRead` compiles to: the port through a pointer, then AND.
        let pointer = [ldi(18, 0x04), ldi(30, 0x29), ldi(31, 0), ldd(24, false, 0)];
        assert_eq!(read(&[&pointer[..], &[and(18, 24)]].concat(), true), 0x04);
        assert_eq!(read(&[ldi(18, 0x08), in_(24, PIND), and(24, 18)], true), 0x08);
        assert_eq!(read(&[in_(24, PIND), andi(24, 0x90)], true), 0x90);
        assert_eq!(read(&[sbic(PIND, 3)], true), 0x08);
        assert_eq!(read(&[sbis(PIND, 5)], true), 0x20);
        assert_eq!(read(&[in_(24, PIND), sbrc(24, 7)], true), 0x80);
        let [first, address] = lds(20, 0x29);
        assert_eq!(read(&[first, address, sbrs(20, 1)], true), 0x02);
        // Kept whole, or followed by something about another register.
        assert_eq!(read(&[in_(24, PIND)], true), 0xFF);
        assert_eq!(read(&[in_(24, PIND), andi(25, 0x04)], true), 0xFF);
        // A pull-up, an output, or no time yet to set one up: nothing to say.
        let pulled = [ldi(16, 0x04), out(PORTD_IO, 16), in_(24, PIND), andi(24, 0x0C)];
        assert_eq!(read(&pulled, true), 0x08);
        // Kept whole with a pull-up on the port: it is read for that pin.
        assert_eq!(read(&[ldi(16, 0x04), out(PORTD_IO, 16), in_(24, PIND)], true), 0);
        assert_eq!(read(&[in_(24, PIND)], false), 0);
    }

    #[test]
    fn a_slave_address_and_a_clocked_usart_are_said() {
        let said = |writes: &[(u8, u8)]| {
            let mut m = machine(&[0xCFFF]);
            for &(register, v) in writes {
                m.write(u16::from(register), v);
            }
            m.notices.iter().map(|n| n.1).collect::<Vec<_>>()
        };
        // A master's Wire.begin() and Serial.begin() with each frame it has.
        assert_eq!(said(&[(TWAR, 8 << 1), (UCSR0C, 0x06), (UCSR0C, 0x3E)]), []);
        let mut beside_a_pico = machine(&[0xCFFF]);
        beside_a_pico.twi.bus.set_pico(true);
        beside_a_pico.write(u16::from(TWAR), 8 << 1);
        assert_eq!(beside_a_pico.notices[0].1, Peripheral::I2cPico);
        assert_eq!(said(&[(UCSR0C, 0x46)]), [Peripheral::UsartClocked], "synchronous");
        assert_eq!(said(&[(UCSR0C, 0xC0)]), [Peripheral::UsartClocked], "SPI master");
    }

    #[test]
    fn what_is_not_simulated_of_the_clocks_and_the_capture_is_said() {
        const TIMSK1: u8 = TIMSK0 + 1;
        let said = |writes: &[(u8, u8)]| {
            let mut m = machine(&[0xCFFF]);
            for &(register, v) in writes {
                m.write(u16::from(register), v);
            }
            m.notices.iter().map(|n| n.1).collect::<Vec<_>>()
        };
        // What a sketch's set-up writes: no crystal, other interrupts.
        let ordinary = [
            (CLKPR, 0x80),
            (CLKPR, 0x00),
            (ASSR, 0x00),
            (TIMSK0, 0x27),
            (TIMSK1, 0x07),
            (TIMSK2, 0x27),
        ];
        assert_eq!(said(&ordinary), []);
        assert_eq!(said(&[(ASSR, 0x20)]), [Peripheral::Timer2Crystal]);
    }

    #[test]
    fn the_avr_gcc_startup_sets_the_stack_and_clears_sreg() {
        // The opening of every avr-gcc program, as the bytes appear in any
        // ATmega328P disassembly:
        //   eor r1, r1 / out 0x3f, r1 / ldi r28, 0xFF / ldi r29, 0x08
        //   out 0x3e, r29 / out 0x3d, r28
        let mut m = machine(&[0x2411, 0xBE1F, 0xEFCF, 0xE0D8, 0xBFDE, 0xBFCD, 0xCFFF]);
        m.data[1] = 0x55;
        m.sreg = 0xFF;
        m.sp = 0;
        assert_eq!(run_to(&mut m, 6, 100), 6, "six one-cycle instructions");
        assert_eq!(m.data[1], 0);
        assert_eq!(m.sreg, 0);
        assert_eq!(m.sp, RAMEND);
    }

    #[test]
    fn writing_a_one_to_pin_toggles_only_that_bit() {
        // ldi r16, 0x21 / out DDRB, r16 / out PORTB, r16 / sbi PINB, 5
        let mut m = machine(&[ldi(16, 0x21), out(0x04, 16), out(0x05, 16), sbi(0x03, 5), idle()]);
        run_to(&mut m, 4, 100);
        assert_eq!(m.port, 0x01, "PB5 toggled off, PB0 left alone");
    }

    #[test]
    fn a_floating_input_reads_its_pull_up() {
        // Port B all inputs; PORTB bit 3 turns PB3's pull-up on.
        // ldi r16, 0x08 / out PORTB, r16 / in r17, PINB
        let mut m = machine(&[ldi(16, 0x08), out(0x05, 16), in_(17, 0x03), idle()]);
        m.set_inputs(PinLevels { high: 0x01, floating: !0x03 }, 0);
        run_to(&mut m, 3, 100);
        // PB0 is driven high outside, PB1 low; PB3 floats onto its pull-up and
        // the rest float with nothing to pull them.
        assert_eq!(m.data[17], 0x09);
        assert_eq!(m.outputs().pullup, 0x08);
    }

    /// Run the idle chip on to `cycle`, put `high` on ICP1 (PB0) there, and
    /// run past what that takes to be captured.
    fn icp1(m: &mut Machine, high: bool, cycle: u64) {
        let all = Watch { drive: !0, pullup: !0 };
        while m.cycle < cycle {
            let _ = m.run(cycle, &all);
        }
        m.set_inputs(PinLevels { high: u32::from(high), floating: !1 }, cycle);
    }

    fn icr1(m: &mut Machine, after: u64) -> u16 {
        let all = Watch { drive: !0, pullup: !0 };
        while m.cycle < after {
            let _ = m.run(after, &all);
        }
        u16::from(m.read(0x86)) | u16::from(m.read(0x87)) << 8
    }

    const TCCR1B: u16 = 0x81;
    const TIFR1: u16 = 0x36;

    #[test]
    fn an_edge_on_icp1_copies_the_count_three_cycles_later() {
        let mut m = machine(&[idle()]);
        // ICES1, a rising edge, and no prescaler.
        m.write(TCCR1B, 0x41);
        icp1(&mut m, true, 100);
        assert_eq!(icr1(&mut m, 200), 103);
        assert_ne!(m.read(TIFR1) & ICF, 0);
        m.write(TIFR1, ICF);
        // The other edge was not asked for.
        icp1(&mut m, false, 300);
        assert_eq!((icr1(&mut m, 400), m.read(TIFR1) & ICF), (103, 0));
        // Falling now: two captures are a pulse's width apart, to the count.
        icp1(&mut m, true, 500);
        let rise = icr1(&mut m, 600);
        m.write(TCCR1B, 0x01);
        icp1(&mut m, false, 500 + 1234);
        assert_eq!(icr1(&mut m, 2000) - rise, 1234);
    }

    #[test]
    fn the_noise_canceller_drops_a_short_pulse_and_takes_four_cycles_more() {
        let mut m = machine(&[idle()]);
        m.write(TCCR1B, 0xC1);
        icp1(&mut m, true, 100);
        icp1(&mut m, false, 102);
        assert_eq!((icr1(&mut m, 200), m.read(TIFR1) & ICF), (0, 0));
        icp1(&mut m, true, 300);
        assert_eq!(icr1(&mut m, 400), 307);
    }

    #[test]
    fn icr1_as_top_leaves_icp1_disconnected() {
        let mut m = machine(&[idle()]);
        // Mode 12, CTC to ICR1.
        m.write(TCCR1B, 0x59);
        m.write(0x87, 0x12);
        m.write(0x86, 0x34);
        icp1(&mut m, true, 100);
        assert_eq!(icr1(&mut m, 200), 0x1234);
    }

    #[test]
    fn a_capture_interrupts_and_a_write_to_the_port_triggers_one() {
        let mut m = machine(&[idle()]);
        m.write(TCCR1B, 0x41);
        m.write(0x6F, 0x20); // TIMSK1, ICIE1
        assert_eq!(m.pending_interrupt(), None);
        // PB0 an output: the program's own edge is one.
        m.write(0x24, 0x01);
        icr1(&mut m, 50);
        m.write(0x25, 0x01);
        icr1(&mut m, 90);
        assert_eq!(m.pending_interrupt(), Some(Source::Timer(1, ICF)));
    }

    /// A run ahead does not outlive an edge on a connected capture pin, asked
    /// for or not.
    #[test]
    fn a_run_depends_on_icp1_unless_icr1_is_top() {
        let mut m = machine(&[idle()]);
        m.begin_speculation();
        assert!(m.depends_on_inputs_from(0, 1));
        assert!(!m.depends_on_inputs_from(0, 2), "another pin");
        // Mode 12, CTC to ICR1: the pin is disconnected.
        m.write(TCCR1B, 0x19);
        m.begin_speculation();
        assert!(!m.depends_on_inputs_from(0, 1));
    }

    /// CLKPCE written to CLKPR, then `select` `between` instructions later:
    /// the CPU's clock after that.
    fn clock_after(first: u8, between: &[u16], select: u8) -> f64 {
        let mut program = vec![ldi(16, first), ldi(17, select)];
        program.extend(sts(0x61, 16));
        program.extend_from_slice(between);
        program.extend(sts(0x61, 17));
        program.push(idle());
        let mut m = machine(&program);
        run_until(&mut m, 100);
        m.clock.hz()
    }

    #[test]
    fn clkpr_divides_within_four_cycles_of_clkpce() {
        assert_eq!(clock_after(0x80, &[], 3), 2e6);
        assert_eq!(clock_after(0x80, &[nop(), nop()], 8), 62_500.0);
        // Too late, not unlocked, and a reserved value.
        assert_eq!(clock_after(0x80, &[nop(), nop(), nop()], 3), 16e6);
        assert_eq!(clock_after(0x00, &[], 3), 16e6);
        assert_eq!(clock_after(0x80, &[], 9), 16e6);
        // Writing CLKPCE again does not stretch the four cycles.
        let again = sts(0x61, 16);
        assert_eq!(clock_after(0x80, &[nop(), again[0], again[1], nop()], 3), 16e6);
    }

    #[test]
    fn a_watchdog_reset_that_takes_the_division_off_ends_the_run() {
        let mut program = vec![ldi(16, 0x80), ldi(17, 1)];
        program.extend(sts(0x61, 16));
        program.extend(sts(0x61, 17));
        // WDCE | WDE, then WDE at 16 ms.
        program.extend([ldi(16, 0x18), ldi(17, 0x08)]);
        program.extend(sts(0x60, 16));
        program.extend(sts(0x60, 17));
        program.push(idle());
        let mut m = machine(&program);
        run_until(&mut m, 100);
        assert_eq!(m.clock.hz(), 8e6);
        // Run on to the reset, which comes before the limit.
        let mut stop = Stop::Changed(0);
        for _ in 0..4 {
            stop = m.run(200_000, &Watch::default());
            if m.clock.hz() != 8e6 || stop == Stop::Limit {
                break;
            }
        }
        assert_eq!(stop, Stop::Changed(m.cycle));
        assert_eq!(m.clock.hz(), 16e6);
    }

    /// At 1 MHz CLKPR starts at 8 on 8 MHz: writing 8 again changes nothing,
    /// writing 1 gives the oscillator's 8 MHz, and a reset the 1 MHz back.
    #[test]
    fn a_chip_at_1_mhz_has_ckdiv8_programmed() {
        for (select, hz) in [(3, 1e6), (0, 8e6)] {
            let mut program = vec![ldi(16, 0x80), ldi(17, select)];
            program.extend(sts(0x61, 16));
            program.extend(sts(0x61, 17));
            program.push(idle());
            let image: Vec<u8> = program.iter().flat_map(|w| w.to_le_bytes()).collect();
            let mut m = Machine::new(flash_words::<Atmega328p>(&image), 0, 1e6);
            assert_eq!((m.clock.hz(), m.read(0x61)), (1e6, 3));
            run_until(&mut m, 100);
            assert_eq!(m.clock.hz(), hz, "{select}");
            m.reset(m.cycle, EXTRF);
            assert_eq!((m.clock.hz(), m.read(0x61)), (1e6, 3));
        }
    }

    #[test]
    fn a_reset_takes_the_division_off() {
        let mut program = vec![ldi(16, 0x80), ldi(17, 3)];
        program.extend(sts(0x61, 16));
        program.extend(sts(0x61, 17));
        program.push(idle());
        let mut m = machine(&program);
        run_until(&mut m, 100);
        m.reset(m.cycle, EXTRF);
        assert_eq!(m.clock.hz(), 16e6);
    }

    #[test]
    fn a_compare_output_overrides_the_port_only_when_an_output() {
        // Timer0 in CTC, toggling OC0A (PD6) every compare.
        let mut m = machine(&[idle()]);
        m.write(0x44, 0x42);
        assert_eq!(m.outputs().driven & 1 << 22, 0, "PD6 still an input");
        m.write(0x2A, 0x40);
        assert_ne!(m.outputs().driven & 1 << 22, 0);
        m.timers[0].force(0);
        assert_ne!(m.outputs().level & 1 << 22, 0, "the latch, not PORTD, drives it");
    }

    /// What micros() does: read TCNT0, and TOV0 with interrupts off, and
    /// work out the time from them. Both have to be current at the cycle the
    /// `in` runs, however long the timer was left alone.
    #[test]
    fn timer0_reads_as_counted_whenever_it_is_read() {
        let program = [
            ldi(16, 3),    // ldi r16, 3            ; 0..1
            out(0x25, 16), // out TCCR0B, r16       ; 1..2  clk/64
            ldi(24, 250),  // ldi r24, 250          ; 2..3
            dec(24),       // dec r24               ; 3 * 250 - 1
            brne(-2),      // brne .-4              ;   = 749, to 752
            in_(17, 0x26), // in r17, TCNT0         ; at 752
            in_(20, 0x15), // in r20, TIFR0         ; at 753
            ldi(24, 0x04), // ldi r24, lo(4100)     ; 754..755
            ldi(25, 0x10), // ldi r25, hi(4100)     ; 755..756
            sbiw(24, 1),   // sbiw r24, 1           ; 4 * 4100 - 1
            brne(-2),      // brne .-4              ;   = 16 399, to 17 155
            in_(18, 0x26), // in r18, TCNT0         ; at 17 155
            in_(19, 0x15), // in r19, TIFR0         ; at 17 156
            idle(),
        ];
        let mut m = machine(&program);
        run_to(&mut m, 13, 20_000);
        // Counts at every multiple of 64: 752 / 64 = 11.75, so 11, and no
        // overflow yet; 17 155 / 64 = 268.05, so 268 counts, 12 past the
        // overflow at 256 counts — which TOV0 says happened.
        assert_eq!(m.data[17], 11);
        assert_eq!(m.data[20] & 1, 0);
        assert_eq!(m.data[18], 12);
        assert_eq!(m.data[19] & 1, 1);
    }

    #[test]
    fn timer1_sixteen_bit_registers_go_through_temp() {
        let mut m = machine(&[idle()]);
        // High byte first on a write: it waits in TEMP until the low byte.
        m.write(0x89, 0x12);
        assert_eq!(m.read(0x88), 0x00, "nothing written yet");
        m.write(0x88, 0x34);
        assert_eq!((m.read(0x89), m.read(0x88)), (0x12, 0x34));
        // TCNT1 = 0x00FE, then running at clk/1 from cycle 0.
        m.write(0x85, 0x00);
        m.write(0x84, 0xFE);
        m.write(0x81, 0x01);
        // Low byte first on a read: it latches the high byte, so the pair is
        // one value even when the counter carries between the two reads.
        m.cycle = 1;
        assert_eq!(m.read(0x84), 0xFF);
        m.cycle = 10;
        assert_eq!(m.read(0x85), 0x00, "the latched high byte, not 0x01");
        assert_eq!(m.read(0x84), 0x08);
        assert_eq!(m.read(0x85), 0x01);
    }

    #[test]
    fn a_pin_flag_goes_up_with_its_interrupt_still_disabled() {
        // ATmega328P datasheet, PCIFR and EIFR: a change that "triggers an
        // interrupt request" sets the flag; PCICR, EIMSK and the I bit only
        // decide whether the vector is run.
        let mut m = machine(&[idle()]);
        let levels = |high: u32| PinLevels { high, floating: 0 };
        m.set_inputs(levels(0), 0);
        m.set_inputs(levels(1), 0);
        assert_eq!(m.pcifr, 0, "nothing in PCMSK");
        m.write(0x6B, 0x01); // PCMSK0: PB0
        m.set_inputs(levels(1 << 1), 0);
        assert_eq!(m.pcifr, 0x01, "PB0 fell");
        assert_eq!(m.pending_interrupt(), None);
        m.write(0x68, 0x01); // PCICR: PCIE0
        assert_eq!(m.pending_interrupt(), Some(Source::PinChange(0)));
        m.write(0x3B, 0x01);
        m.set_inputs(levels((1 << 1) | (1 << 8)), 0);
        assert_eq!(m.pcifr, 0, "PB1 and PC0 are not in the masks");

        // INT0 on a falling edge, with EIMSK still clear. A run ahead of the
        // pins has to be done again for it.
        m.set_inputs(levels(1 << PD2), 0);
        assert_eq!(m.eifr, 0, "low level mode raises no flag");
        m.write(u16::from(EICRA), 0x02);
        m.begin_speculation();
        assert!(m.depends_on_inputs_from(0, 1 << PD2));
        m.set_inputs(levels(0), 0);
        assert_eq!(m.eifr, 0x01);
        assert_eq!(m.pending_interrupt(), None);
        m.write(0x3D, 0x01); // EIMSK: INT0
        assert_eq!(m.pending_interrupt(), Some(Source::External(0)));

        // As a level interrupt it has no flag, the old one included.
        m.set_inputs(levels(1 << PD2), 0);
        m.write(u16::from(EICRA), 0x00);
        assert_eq!(m.eifr, 0);
        assert_eq!(m.pending_interrupt(), None);
    }

    #[test]
    fn the_transmitter_shifts_a_frame_out_lsb_first() {
        // 8N1 with UBRR0 = 0: sixteen cycles a bit, ten bits a frame.
        let mut m = machine(&[idle()]);
        m.write(u16::from(UCSR0B), TXEN);
        m.write(u16::from(UDR0), 0x48);
        let mut line = Vec::new();
        while m.next_event != u64::MAX {
            let at = m.next_event;
            m.cycle = at;
            m.process_events(at);
            line.push((at, m.usarts[0].line));
        }
        // 'H' is 0x48, 0b0100_1000: the start bit, then 0 0 0 1 0 0 1 0,
        // then the stop bit.
        let bits: Vec<bool> = line.iter().map(|b| b.1).collect();
        assert_eq!(bits, [false, false, false, false, true, false, false, true, false, true, true]);
        // The write lands at 2, when the two-cycle store doing it ends. The
        // generator has ticked every cycle since reset (UBRR0 = 0), and the
        // transmitter's bit clock is every sixteenth tick: 0, 16, 32… So the
        // start bit waits for 16, and every bit after it is on that clock.
        assert!(line.iter().enumerate().all(|(i, (at, _))| *at == 16 * (i as u64 + 1)));
        assert_eq!(m.serial, vec![(176, 0, 0x48)]);
        assert_ne!(m.usarts[0].status() & TXC, 0);
    }

    #[test]
    fn a_second_byte_waits_in_the_buffer() {
        let mut m = machine(&[idle()]);
        m.write(u16::from(UCSR0B), TXEN);
        m.write(u16::from(UDR0), b'a');
        assert_ne!(m.read(u16::from(UCSR0A)) & UDRE, 0, "the first goes straight out");
        m.write(u16::from(UDR0), b'b');
        assert_eq!(m.read(u16::from(UCSR0A)) & UDRE, 0, "the second fills the buffer");
        let none = Watch::default();
        while m.run(10_000, &none) != Stop::Limit {}
        // The first starts on the bit clock's edge at 16; the second
        // follows its stop bit with no gap.
        assert_eq!(m.serial, vec![(176, 0, b'a'), (336, 0, b'b')]);
        assert_eq!(m.read(u16::from(UCSR0A)) & (UDRE | TXC), UDRE | TXC);
    }

    /// What the Arduino `Wire` library does, cut down: an interrupt handler
    /// that answers a START with an address, and anything else with a STOP.
    /// With nobody on the bus, the address is NACKed and the handler is
    /// entered twice, when each action's bit times say.
    #[test]
    fn the_twi_interrupt_walks_an_empty_bus_through_start_address_and_stop() {
        let mut program = vec![nop(); 76];
        program[0] = rjmp(49); // reset -> main, word 50
        program[48] = rjmp(11); // TWI, vector 24 -> isr, word 60
        let main = [
            ldi(30, 0x00), // ldi r30, lo(0x100)    ; 2..3   Z: where statuses go
            ldi(31, 0x01), // ldi r31, hi(0x100)    ; 3..4
            ldi(16, 72),   // ldi r16, 72           ; 4..5   160 cycles a bit
            sts(0xB8, 16)[0],
            0x00B8,        // sts TWBR, r16         ; 5..7
            ldi(16, 0xA5), // ldi r16, TWINT | TWSTA | TWEN | TWIE
            sts(0xBC, 16)[0],
            0x00BC, // sts TWCR, r16         ; 8..10  START from 10
            sei(),  // sei                   ; 10..11
            idle(), // rjmp .                ; from 11, every 2
            // isr:
            lds(20, 0xB9)[0],
            0x00B9,        // lds r20, TWSR
            st_z_inc(20),  // st Z+, r20
            sbrs(20, 3),   // sbrs r20, 3          ; a START is 0x08
            rjmp(7),       // rjmp stop
            ldi(16, 0x4E), // ldi r16, 0x27 << 1   ; SLA+W
            sts(0xBB, 16)[0],
            0x00BB,        // sts TWDR, r16
            ldi(16, 0x85), // ldi r16, TWINT | TWEN | TWIE
            sts(0xBC, 16)[0],
            0x00BC,        // sts TWCR, r16
            reti(),        // reti
            ldi(16, 0x95), // stop: ldi r16, TWINT | TWSTO | TWEN | TWIE
            sts(0xBC, 16)[0],
            0x00BC, // sts TWCR, r16
            reti(), // reti
        ];
        program[50..76].copy_from_slice(&main);
        let mut m = machine(&program);
        // SCL = 16 MHz / (16 + 2 · 72) = 100 kHz: 160 cycles a bit.
        //
        // The START goes from 10 and is done a bit later, at 170; the idle
        // loop's boundaries are odd, so it is served at 171: 4 cycles of
        // response and `rjmp isr` 2.
        assert_eq!(run_to(&mut m, 60, 10_000), 170 + 1 + 4 + 2);
        // lds 2, st 2, sbrs skipping 2, ldi 1, sts 2, ldi 1, sts 2: the
        // address goes from 177 + 12 = 189, nine bits to the NACK at 1629 —
        // a boundary of the idle loop again after `reti` — and the handler
        // starts 4 + 2 later.
        let _ = m.run(m.cycle + 1, &Watch::default());
        assert_eq!(run_to(&mut m, 60, 10_000), 189 + 9 * 160 + 4 + 2);
        // lds 2, st 2, sbrs 1, rjmp 2, ldi 1, sts 2: the STOP from 1645.
        run_to(&mut m, 75, 10_000);
        assert_eq!(m.cycle, 1635 + 10);
        assert_eq!(m.twi.next_event(), 1645 + 160);
        assert_ne!(m.read(u16::from(TWCR)) & 0x10, 0, "TWSTO stays until the STOP is out");
        while m.run(5_000, &Watch::default()) != Stop::Limit {}
        assert_eq!(m.read(u16::from(TWCR)) & 0x90, 0, "TWSTO cleared, and TWINT never set");
        assert_eq!(m.read(u16::from(TWSR)) & 0xF8, 0xF8);
        assert_eq!(&m.data[0x100..0x103], &[0x08, 0x20, 0x00], "a START, an SLA+W NACK, no more");
        // Noticed at the acknowledge nobody gave, not at switching it on.
        assert_eq!(m.notices, vec![(1629, Peripheral::I2c)]);
    }

    /// avr-libc's way: read a byte, write one and poll EEPE until the write
    /// is done, read it back. A read halts the CPU four cycles and a write
    /// two, and the write takes 3.4 ms: 54 400 cycles at 16 MHz.
    #[test]
    fn an_eeprom_write_holds_eepe_for_the_programming_time() {
        let program = [
            ldi(16, 5),    // ldi r16, 5            ; 0..1
            out(0x21, 16), // out EEARL, r16        ; 1..2
            sbi(0x1F, 0),  // sbi EECR, EERE        ; 2..4, halted to 8
            in_(17, 0x20), // in r17, EEDR          ; 8..9
            ldi(16, 42),   // ldi r16, 42           ; 9..10
            out(0x20, 16), // out EEDR, r16         ; 10..11
            sbi(0x1F, 2),  // sbi EECR, EEMPE       ; 11..13
            sbi(0x1F, 1),  // sbi EECR, EEPE        ; 13..15, halted to 17
            sbic(0x1F, 1), // wait: sbic EECR, EEPE ; 1, or 2 skipping
            rjmp(-2),      // rjmp wait             ; 2
            sbi(0x1F, 0),  // sbi EECR, EERE
            in_(18, 0x20), // in r18, EEDR
            idle(),
        ];
        let mut m = machine(&program);
        assert_eq!(run_to(&mut m, 3, 100), 8, "the `in` waits out the halt");
        run_to(&mut m, 4, 100);
        assert_eq!(m.data[17], 0xFF, "erased");
        assert_eq!(run_to(&mut m, 8, 100), 17);
        // The write began at 13 and is done at 13 + 54 400 = 54 413. The poll
        // loop is 3 cycles from 17, so an `sbic` starts on 54 413 exactly,
        // sees EEPE clear and skips.
        assert_eq!(run_to(&mut m, 10, 100_000), 54_413 + 2);
        run_to(&mut m, 12, 100_000);
        assert_eq!(m.data[18], 42);
    }

    #[test]
    fn ee_ready_interrupts_when_the_write_is_done() {
        let mut program = vec![nop(); 55];
        program[0] = rjmp(45); // reset -> main, word 46
        program[44] = rjmp(8); // EE_READY, vector 22 -> isr, word 53
        let main = [
            ldi(16, 42),   // ldi r16, 42           ; 2..3
            out(0x20, 16), // out EEDR, r16         ; 3..4
            sbi(0x1F, 2),  // sbi EECR, EEMPE       ; 4..6
            sbi(0x1F, 1),  // sbi EECR, EEPE        ; 6..8, halted to 10
            sbi(0x1F, 3),  // sbi EECR, EERIE       ; 10..12
            sei(),         // sei                   ; 12..13
            idle(),        // rjmp .                ; from 13, every 2
            cbi(0x1F, 3),  // isr: cbi EECR, EERIE
            reti(),
        ];
        program[46..55].copy_from_slice(&main);
        let mut m = machine(&program);
        // Done at 6 + 54 400 = 54 406, served at the idle loop's next
        // boundary, 54 407: 4 cycles of response, `rjmp isr` 2.
        assert_eq!(run_to(&mut m, 53, 100_000), 54_407 + 4 + 2);
        // The handler turned it off, so it does not come round again.
        while m.run(60_000, &Watch::default()) != Stop::Limit {}
        assert_eq!(m.pc, 52);
    }

    #[test]
    fn a_peripheral_is_noticed_once_at_the_instruction_that_first_used_it() {
        let mut m = machine(&[idle()]);
        let at = |m: &mut Machine, cycle: u64, address: u8, value: u8| {
            m.cycle = cycle;
            m.write(u16::from(address), value);
        };
        // A conversion of ADC0 is simulated; one of the temperature sensor is
        // not, and is noticed when it starts — twice is not news.
        at(&mut m, 10, adc::ADMUX, 0x40);
        at(&mut m, 11, adc::ADCSRA, 0xC7);
        at(&mut m, 12, adc::ADCSRA, 0x00);
        at(&mut m, 19, adc::ADMUX, 0xC8);
        at(&mut m, 20, adc::ADCSRA, 0xC7);
        at(&mut m, 30, adc::ADCSRA, 0x00);
        at(&mut m, 31, adc::ADCSRA, 0xC7);
        // `sbi ACSR, ACD` switches the comparator off, and reading it off is
        // not using it.
        m.cycle = 50;
        m.write_bit(u16::from(ACSR), 7, true);
        let _ = m.read(u16::from(ACSR));
        assert_eq!(m.notices, vec![(20, Peripheral::Thermometer)]);
        // SPI as a master is simulated, SS an output as SPI.begin() leaves
        // it; as a slave it is not.
        at(&mut m, 68, 0x24, 0x04);
        at(&mut m, 69, SPCR, 0x50);
        at(&mut m, 70, SPCR, 0x40);
        // The TWI switched on is not a notice: the bus is simulated, and only
        // an address nobody answers is.
        at(&mut m, 80, TWCR, 0x45);
        // On again, the comparator's output is read.
        at(&mut m, 90, ACSR, 0x00);
        m.cycle = 91;
        let _ = m.read(u16::from(ACSR));
        let _ = m.read(u16::from(ACSR));
        // Free running is simulated; a timer as the trigger is not.
        at(&mut m, 100, adc::ADCSRA, 0xA7);
        at(&mut m, 101, adc::ADCSRB, 0x05);
        assert_eq!(
            m.notices,
            vec![
                (20, Peripheral::Thermometer),
                (70, Peripheral::Spi),
                (91, Peripheral::Comparator),
                (101, Peripheral::AdcTrigger),
            ]
        );
    }

    const WDR: u16 = 0x95A8;

    /// 16 ms at 16 MHz: 2048 ticks of 125 cycles.
    const WDT_16MS: u64 = 256_000;

    /// `wdt_enable()` as avr-libc writes it, from word 26: `wdr`, then WDCE |
    /// WDE and `setting` by two `sts`, `gap` cycles of `nop` between them,
    /// then `tail`. From power-on the `wdr` finds the watchdog off, so the
    /// count starts at 5, with the first `sts` switching it on. Vector 6, word 12, jumps to a handler at word 40 that
    /// counts in r20 and returns.
    fn watchdog_program(setting: u8, gap: usize, tail: &[u16]) -> Vec<u16> {
        let mut program = vec![nop(); 42];
        program[0] = rjmp(25); // reset -> main, word 26
        program[12] = rjmp(27); // WDT, vector 6 -> isr, word 40
        let [s1, s2] = sts(u16::from(WDTCSR), 16);
        let mut main = vec![
            ldi(16, 0x18),    // ldi r16, WDCE | WDE  ; 2..3
            ldi(17, setting), // ldi r17, setting     ; 3..4
            WDR,              // wdr                  ; 4..5
            s1,               // sts WDTCSR, r16      ; 5..7, switched on
            s2,
        ];
        main.extend(std::iter::repeat_n(nop(), gap));
        main.extend(sts(u16::from(WDTCSR), 17)); // sts WDTCSR, r17 ; from 7 + gap
        main.extend(tail);
        program[26..26 + main.len()].copy_from_slice(&main);
        program[40] = inc(20);
        program[41] = reti();
        program
    }

    /// `sei`, and `rjmp .` from 10 + gap.
    const IDLE: [u16; 2] = [0x9478, 0xCFFF];

    #[test]
    fn the_watchdog_resets_the_chip_and_says_so_in_mcusr() {
        // WDE, 16 ms. The idle loop starts at 10, so its boundaries are even.
        let mut m = machine(&watchdog_program(0x08, 0, &IDLE));
        run_to(&mut m, 34, 100);
        assert_eq!(m.read(u16::from(WDTCSR)), 0x08);
        assert_eq!(m.read(u16::from(MCUSR)), PORF);
        // Due 16 ms after the first `sts`, and seen a cycle later.
        let first = run_to(&mut m, 0, 2 * WDT_16MS);
        assert_eq!(first, 5 + WDT_16MS + 1);
        assert_eq!(m.read(u16::from(MCUSR)), PORF | WDRF, "WDRF set, PORF kept");
        assert_eq!(m.read(u16::from(WDTCSR)), 0x08, "WDRF holds WDE on, at 16 ms");
        // The program runs again, on now from the reset, and its `wdr` four
        // cycles in restarts the count; the next reset is 16 ms on from there.
        run_to(&mut m, 34, first + 100);
        let second = run_to(&mut m, 0, first + 2 * WDT_16MS);
        assert_eq!(second, first + 4 + WDT_16MS);
    }

    #[test]
    fn the_second_write_has_to_come_within_four_cycles() {
        // WDE at 1 s. Two `nop`s between the `sts`: the second starts four
        // cycles after the first, and makes it.
        let mut m = machine(&watchdog_program(0x0E, 2, &IDLE));
        run_to(&mut m, 36, 100);
        assert_eq!(m.read(u16::from(WDTCSR)), 0x0E);
        // Three: five cycles, too late. The first write's WDE stands, at the
        // reset value of 16 ms, and resets the chip on time.
        let mut m = machine(&watchdog_program(0x0E, 3, &IDLE));
        run_to(&mut m, 37, 100);
        assert_eq!(m.read(u16::from(WDTCSR)), 0x08);
        // The idle loop is at 13, odd, and sees it on its cycle.
        assert_eq!(run_to(&mut m, 0, 2 * WDT_16MS), 5 + WDT_16MS);
    }

    #[test]
    fn wdr_keeps_the_watchdog_from_resetting() {
        // WDE at 16 ms, and a loop that runs `wdr` every 3 cycles.
        let mut m = machine(&watchdog_program(0x08, 0, &[WDR, rjmp(-2)]));
        let _ = m.run(4 * WDT_16MS, &Watch::default());
        assert!(m.cycle >= 4 * WDT_16MS);
        assert_eq!(m.read(u16::from(MCUSR)), PORF, "never reset");
        // Without it, the same program resets.
        let mut m = machine(&watchdog_program(0x08, 0, &[nop(), rjmp(-2)]));
        let _ = m.run(4 * WDT_16MS, &Watch::default());
        assert_eq!(m.read(u16::from(MCUSR)), PORF | WDRF);
    }

    #[test]
    fn wde_cannot_be_cleared_while_wdrf_is_set() {
        let mut m = machine(&[idle()]);
        m.reset(0, WDRF);
        assert_eq!(m.read(u16::from(WDTCSR)), 0x08, "on, at 16 ms, after the reset");
        m.cycle = 10;
        m.write(u16::from(WDTCSR), 0x18);
        m.write(u16::from(WDTCSR), 0x00);
        assert_eq!(m.read(u16::from(WDTCSR)), 0x08);
        // `MCUSR = 0` first, as avr-libc's documentation says to.
        m.cycle = 20;
        m.write(u16::from(MCUSR), 0x00);
        m.write(u16::from(WDTCSR), 0x18);
        m.write(u16::from(WDTCSR), 0x00);
        assert_eq!(m.read(u16::from(WDTCSR)), 0x00);
        assert_eq!(m.watchdog.next_event(m.cycle), u64::MAX);
        // A flag cannot be set by writing a one.
        m.write(u16::from(MCUSR), 0x0F);
        assert_eq!(m.read(u16::from(MCUSR)), 0x00);
    }

    #[test]
    fn optiboot_clears_mcusr_and_switches_the_watchdog_off_after_every_reset() {
        let mut m = machine(&[idle()]);
        m.set_bootloader();
        assert_eq!(m.read(u16::from(MCUSR)), 0, "from power-on");
        m.cycle = 10;
        m.write(u16::from(WDTCSR), 0x18);
        m.write(u16::from(WDTCSR), 0x48);
        for cause in [WDRF, EXTRF] {
            m.reset(100, cause);
            assert_eq!(m.read(u16::from(MCUSR)), 0);
            assert_eq!(m.read(u16::from(WDTCSR)), 0);
            assert_eq!(m.watchdog.next_event(100), u64::MAX);
        }
    }

    #[test]
    fn the_watchdog_interrupt_comes_every_period_from_its_vector() {
        // WDIE, 16 ms: due at 5 + 256 000 and seen a cycle later, four
        // cycles to the vector and two for its `rjmp`.
        let mut m = machine(&watchdog_program(0x40, 0, &IDLE));
        assert_eq!(run_to(&mut m, 40, 2 * WDT_16MS), 5 + WDT_16MS + 1 + 4 + 2);
        assert_eq!(m.read(u16::from(WDTCSR)) & 0xC0, 0x40, "WDIF cleared, WDIE kept");
        // The count went on from the time-out, not from when it was seen, so
        // the next is one period after it; the `inc` and `reti` have left
        // the idle loop on odd boundaries, and that one is seen on its cycle.
        run_to(&mut m, 34, 2 * WDT_16MS);
        assert_eq!(run_to(&mut m, 40, 3 * WDT_16MS), 5 + 2 * WDT_16MS + 4 + 2);
        assert_eq!(m.data[20], 1, "the first handler ran; the second is about to");
        assert_eq!(m.read(u16::from(MCUSR)), PORF, "and no reset");
    }

    #[test]
    fn interrupt_and_reset_mode_interrupts_first_then_resets() {
        // WDIE | WDE, 16 ms; the handler does not set WDIE again.
        let mut m = machine(&watchdog_program(0x48, 0, &IDLE));
        assert_eq!(run_to(&mut m, 40, 2 * WDT_16MS), 5 + WDT_16MS + 1 + 4 + 2);
        assert_eq!(m.read(u16::from(WDTCSR)), 0x08, "the vector cleared WDIE");
        run_to(&mut m, 34, 2 * WDT_16MS);
        assert_eq!(run_to(&mut m, 0, 3 * WDT_16MS), 5 + 2 * WDT_16MS);
        assert_eq!(m.read(u16::from(MCUSR)), PORF | WDRF);
        assert_eq!(m.data[20], 1, "a reset does not clear the registers");
    }

    #[test]
    fn the_watchdog_interrupt_wakes_the_chip_from_power_down() {
        // WDIE at 1 s, then SMCR = SE | power-down and `sleep` in a loop.
        let tail = [
            ldi(18, 0x05), // ldi r18, SE | SM1    ; 9..10
            out(0x33, 18), // out SMCR, r18        ; 10..11
            sei(),         // sei                  ; 11..12
            sleep(),       // sleep                ; 12..13
            rjmp(-2),      // rjmp .-2
        ];
        let mut m = machine(&watchdog_program(0x46, 0, &tail));
        assert_eq!(m.run(100, &Watch::default()), Stop::Limit);
        assert!(m.sleeping);
        // 1 s is 64 × 16 ms. Woken by the time-out, with four cycles more to
        // the vector for having been asleep, then two for its `rjmp`.
        for n in 1..=2 {
            let due = 5 + 64 * n * WDT_16MS;
            assert_eq!(m.run(due, &Watch::default()), Stop::Limit);
            assert!(m.sleeping, "asleep until {due}");
            assert_eq!(run_to(&mut m, 40, due + 100), due + 8 + 2);
        }
        assert_eq!(m.data[20], 1, "the first handler ran; the second is about to");
    }

    /// Timer0 overflowing every 256 cycles with its interrupt on, PD2 as INT0
    /// with `eicra`, PB0 as a pin change, then `sleep` under `smcr`. Every
    /// vector returns, and r20 says the program got past the `sleep`.
    fn sleeper(smcr: u8, eicra: u8, interrupts: u16) -> Machine {
        let mut program = vec![reti(); 52];
        program[0] = rjmp(51);
        let timsk = sts(0x6E, 16);
        let eicr = sts(u16::from(EICRA), 17);
        let pcicr = sts(u16::from(PCICR), 16);
        let pcmsk = sts(u16::from(PCMSK0), 16);
        program.extend([ldi(16, 1), timsk[0], timsk[1], out(0x25, 16)]);
        program.extend([ldi(17, eicra), eicr[0], eicr[1], out(0x1D, 16)]);
        program.extend([pcicr[0], pcicr[1], pcmsk[0], pcmsk[1]]);
        program.extend([ldi(18, smcr), out(0x33, 18), interrupts, sleep(), ldi(20, 1), rjmp(-1)]);
        let mut m = machine(&program);
        // PB0 low and PD2 high from outside.
        m.set_inputs(PinLevels { high: 1 << PD2, floating: !(1 | 1 << PD2) }, 0);
        // Timer0's flag is left out of the runs that are about pins.
        m.run(100, &Watch::default());
        m
    }

    #[test]
    fn only_idle_sleep_leaves_the_timers_running() {
        // ATmega328P datasheet, table 10-1: Timer0 runs, and can wake, in idle
        // alone. The others are noise reduction, power-down, power-save and
        // the two standbys.
        let mut idle = sleeper(0x01, 0, sei());
        idle.run(2_000, &Watch::default());
        assert_eq!(idle.data[20], 1);
        for mode in [1u8, 2, 3, 6, 7] {
            let mut m = sleeper(mode << 1 | 1, 0, sei());
            let count = m.timers[0].count();
            m.run(5_000, &Watch::default());
            assert!(m.sleeping && m.data[20] == 0, "mode {mode}");
            // A pin change needs no clock, and the timer goes on from where
            // it stood.
            m.idle_until(5_000);
            m.set_inputs(PinLevels { high: 1 | 1 << PD2, floating: !(1 | 1 << PD2) }, 5_000);
            m.run(5_030, &Watch::default());
            assert_eq!(m.data[20], 1, "mode {mode}");
            let after = m.timer(0).count();
            assert!(after - count < 40, "mode {mode}: {count} to {after}");
        }
    }

    #[test]
    fn nothing_wakes_a_sleep_with_interrupts_off() {
        let mut m = sleeper(0x01, 0, nop());
        m.run(2_000, &Watch::default());
        assert!(m.sleeping && m.data[20] == 0);
    }

    #[test]
    fn an_edge_that_wakes_from_power_down_is_said() {
        let low = PinLevels { high: 0, floating: !(1 | 1 << PD2) };
        // INT0 on a falling edge from idle and from power-down, and on its low
        // level from power-down. The sheet promises all but the second.
        for (smcr, eicra, said) in [(0x01, 0x02, false), (0x05, 0x02, true), (0x05, 0x00, false)] {
            let mut m = sleeper(smcr, eicra, sei());
            m.set_inputs(low, 1_000);
            m.run(2_000, &Watch::default());
            assert_eq!(m.data[20], 1, "SMCR {smcr:#x}, EICRA {eicra:#x}");
            let notices: Vec<_> = m.notices.iter().map(|n| n.1).collect();
            let expected: &[Peripheral] = if said { &[Peripheral::SleepEdge] } else { &[] };
            assert_eq!(notices, expected, "SMCR {smcr:#x}, EICRA {eicra:#x}");
        }
    }

    #[test]
    fn noise_reduction_sleep_starts_a_conversion_and_wakes_on_it() {
        let [a, b] = sts(u16::from(adc::ADCSRA), 16);
        let mut program = vec![reti(); 52];
        program[0] = rjmp(51);
        // ADEN and ADIE at clock / 128, then sleep in noise reduction.
        program.extend([ldi(16, 0x8F), a, b, ldi(18, 0x03), out(0x33, 18), sei(), sleep()]);
        program.extend([ldi(20, 1), rjmp(-1)]);
        let mut m = machine(&program);
        // The first conversion: 25 ADC clocks of 128 cycles.
        assert!(matches!(m.run(10_000, &Watch::default()), Stop::Sample(_)));
        m.give_adc_levels(AnalogLevels::default());
        m.run(10_000, &Watch::default());
        assert_eq!(m.data[20], 1);
    }

    #[test]
    fn a_notice_ends_a_run_like_a_byte_does() {
        // ldi r16, SPE / out SPCR, r16 / idle.
        let mut m = machine(&[ldi(16, 0x40), out(0x2C, 16), idle()]);
        assert_eq!(m.run(1_000, &Watch::default()), Stop::Changed(2));
        assert_eq!(m.notices, vec![(1, Peripheral::Spi)]);
    }

    /// `SPI.begin()` and `SPI.transfer(0xA5)` cut down: SS, MOSI and SCK
    /// outputs, master in mode 0 at fosc/4, SPDR written, SPIF polled, SPDR
    /// read. MISO is held high outside.
    fn spi_transfer() -> Machine {
        let mut m = machine(&[
            ldi(16, 0x2C), // ldi r16, DDB2 | DDB3 | DDB5   ; 0..1
            out(0x04, 16), // out DDRB, r16                 ; 1..2
            ldi(16, 0x50), // ldi r16, SPE | MSTR           ; 2..3
            out(0x2C, 16), // out SPCR, r16                 ; 3..4
            ldi(16, 0xA5), // ldi r16, 0xA5                 ; 4..5
            out(0x2E, 16), // out SPDR, r16                 ; 5..6
            in_(17, 0x2D), // wait: in r17, SPSR
            sbrs(17, 7),   // sbrs r17, SPIF
            rjmp(-3),      // rjmp wait
            in_(18, 0x2E), // in r18, SPDR
            idle(),
        ]);
        m.set_inputs(PinLevels { high: 1 << PB4, floating: !(1 << PB4) }, 0);
        m
    }

    /// The SPI's byte on SCK and MOSI, edge by edge: each stop of the run is
    /// one change of the two pins, at the cycle it happened.
    #[test]
    fn an_spi_transfer_drives_sck_and_mosi_edge_by_edge() {
        let mut m = spi_transfer();
        let watch = Watch { drive: 1 << PB3 | 1 << PB5, pullup: 0 };
        let mut seen = Vec::new();
        while m.pc != 10 {
            match m.run(1_000, &watch) {
                Stop::Changed(at) => {
                    let out = m.outputs();
                    seen.push((at, out.level >> PB5 & 1, out.level >> PB3 & 1));
                }
                Stop::Limit if m.pc == 10 => break,
                stop => panic!("{stop:?} at {m:?}"),
            }
        }
        // DDRB makes the pins outputs at 2, both low. The SPDR write lands at
        // 6 with the first bit, a one, on MOSI; the clock runs from two
        // cycles later, rising every four, and each falling edge puts the
        // next bit of 1010_0101 out with it, the last leaving MOSI as it is.
        let bits = [1, 0, 1, 0, 0, 1, 0, 1];
        let mut expected = vec![(2, 0, 0), (6, 0, 1)];
        for (n, bit) in bits.iter().enumerate() {
            let rise = 8 + 4 * n as u64;
            expected.push((rise, 1, *bit));
            expected.push((rise + 2, 0, *bits.get(n + 1).unwrap_or(bit)));
        }
        assert_eq!(seen, expected);
        // The loop saw SPIF and the read cleared it; MISO read high throughout.
        assert_eq!(m.data[18], 0xFF);
        assert_eq!(m.read(u16::from(SPSR)) & 0x80, 0);
        assert!(m.notices.is_empty(), "master mode is simulated: {:?}", m.notices);
    }

    #[test]
    fn spi_pins_follow_ddrb_and_miso_is_always_an_input() {
        let mut m = machine(&[idle()]);
        // MOSI and SCK not outputs yet, MISO made one with its pull-up bit set.
        m.write(0x24, 1 << PB2 | 1 << PB4);
        m.write(0x25, 1 << PB4);
        m.write(u16::from(SPCR), 0x58); // SPE | MSTR | CPOL
        let out = m.outputs();
        assert_eq!(out.driven & (1 << PB3 | 1 << PB4 | 1 << PB5), 0);
        assert_eq!(out.pullup & 1 << PB4, 1 << PB4, "PORTB4 is still its pull-up");
        m.write(0x24, 1 << PB2 | 1 << PB3 | 1 << PB5);
        let out = m.outputs();
        assert_eq!(out.level & (1 << PB3 | 1 << PB5), 1 << PB5, "SCK idles at CPOL");
        // Off, the port has the pins back.
        m.write(u16::from(SPCR), 0x00);
        assert_eq!(m.outputs().level & 1 << PB5, 0);
    }

    #[test]
    fn running_the_spi_interrupt_clears_spif() {
        let mut m = machine(&[idle()]);
        m.write(0x24, 1 << PB2);
        m.write(u16::from(SPCR), 0xD0); // SPIE | SPE | MSTR
        m.write(u16::from(SPDR), 0x00);
        let _ = m.run(100, &Watch::default());
        assert_eq!(m.pending_interrupt(), Some(Source::Spi));
        m.acknowledge(Source::Spi);
        assert_eq!(m.pending_interrupt(), None);
    }

    /// SS an input and low while the SPI is a master: it drops to slave
    /// mode with SPIF set, and says so. With the pull-up on it stays a master
    /// until something outside pulls SS down.
    #[test]
    fn ss_low_as_an_input_drops_the_master_to_slave() {
        let mut m = machine(&[idle()]);
        m.write(0x24, 1 << PB3 | 1 << PB5);
        m.cycle = 7;
        m.write(u16::from(SPCR), 0x50);
        assert_eq!(m.read(u16::from(SPCR)), 0x40, "MSTR cleared");
        assert_eq!(m.read(u16::from(SPSR)) & 0x80, 0x80);
        assert_eq!(m.notices, vec![(7, Peripheral::Spi)]);

        let mut m = machine(&[idle()]);
        m.write(0x25, 1 << PB2);
        m.write(u16::from(SPCR), 0x50);
        assert_eq!(m.read(u16::from(SPCR)), 0x50, "the pull-up holds SS high");
        m.begin_speculation();
        assert!(m.depends_on_inputs_from(0, 1 << PB2), "SS low would change the run");
        m.set_inputs(PinLevels { high: 0, floating: !(1 << PB2) }, 40);
        assert_eq!(m.read(u16::from(SPCR)), 0x40);
        assert_eq!(m.notices, vec![(40, Peripheral::Spi)]);
    }

    /// An address ends at a run's limit and SDA lets go there: the TWI must
    /// look at the lines as they are from then on, not as they were.
    #[test]
    fn the_twi_does_not_look_at_its_lines_past_the_limit_of_a_run() {
        let mut m = machine(&[idle()]);
        m.twi.bus.targets.push(Target::Oled(Ssd1306::new("U2", 0x3C)));
        m.set_inputs(PinLevels { high: Machine::twi_pins(), floating: !Machine::twi_pins() }, 0);
        m.write(u16::from(TWBR), 72);
        m.write(u16::from(TWCR), 0xA4); // TWINT | TWSTA | TWEN
        let _ = m.run(1_000, &Watch::default());
        m.begin_speculation();
        m.write(u16::from(TWDR), 0x3C << 1);
        m.write(u16::from(TWCR), 0x84); // TWINT | TWEN
        let done = m.twi.next_event();
        assert_eq!(m.run(done, &Watch::default()), Stop::Limit);
        // SDA is PC4; SCL stays high.
        let (sda, scl) = (1 << 12, 1 << 13);
        m.set_inputs(PinLevels { high: scl, floating: !scl }, done);
        let _ = m.run(done + 2, &Watch::default());
        assert_eq!(m.read(u16::from(TWSR)) & 0xF8, 0x20, "SLA+W, not acknowledged");
        assert!(m.depends_on_inputs_from(done, sda), "it looked at SDA there");
        assert!(!m.depends_on_inputs_from(done + 1, sda));
    }

    /// Levels with ADC0 at `volts` and AVCC at 5 V.
    fn on_adc0(volts: f64) -> AnalogLevels {
        AnalogLevels {
            channels: std::array::from_fn(|n| if n == 0 { volts } else { 0.0 }),
            avcc: 5.0,
            ..Default::default()
        }
    }

    /// `analogRead()` as the Arduino core has it, cut down: ADMUX, ADSC, wait
    /// for ADSC to clear, ADCL then ADCH. The run stops where the conversion
    /// is to complete, having said when it sampled, and goes on once told.
    #[test]
    fn a_conversion_waits_at_its_end_for_what_it_sampled() {
        let program = [
            ldi(16, 0x87), // ldi r16, ADEN | 128         ; 0..1
            sts(0x7A, 16)[0],
            0x007A,        // sts ADCSRA, r16             ; 1..3   prescaler from 3
            ldi(16, 0x40), // ldi r16, REFS0              ; 3..4
            sts(0x7C, 16)[0],
            0x007C,        // sts ADMUX, r16              ; 4..6
            ldi(16, 0xC7), // ldi r16, ADEN | ADSC | 128  ; 6..7
            sts(0x7A, 16)[0],
            0x007A, //        sts ADCSRA, r16             ; 7..9
            lds(17, 0x7A)[0],
            0x007A,      //   wait: lds r17, ADCSRA       ; 2
            sbrc(17, 6), //   sbrc r17, ADSC              ; 1, or 2 skipping
            rjmp(-4),    //   rjmp wait                   ; 2
            lds(18, 0x78)[0],
            0x0078, //        lds r18, ADCL
            lds(19, 0x79)[0],
            0x0079, //        lds r19, ADCH
            idle(),
        ];
        let mut m = machine(&program);
        let all = Watch { drive: !0, pullup: !0 };
        // ADEN lands at 3 and ADSC at 9: the conversion starts on the ADC
        // clock edge after 9, at 3 + 128 = 131. It is the first since the
        // converter was switched on, so it samples 13.5 ADC clocks in and is
        // done 25 in.
        let done = 131 + 25 * 128;
        assert_eq!(m.run(100_000, &all), Stop::Sample(done));
        assert_eq!(m.adc_sample_needed(), Some(131 + 27 * 64));
        assert_eq!(m.data[18], 0, "nothing read yet");
        m.give_adc_levels(on_adc0(3.0));
        // 3 · 1024 / 5 = 614.4: 0x266.
        run_to(&mut m, 17, 100_000);
        assert_eq!((m.data[18], m.data[19]), (0x66, 0x02));
        // The wait loop is 5 cycles a pass from 9, and the `lds` of the first
        // pass to start at or after `done` sees ADSC clear: it, the skipping
        // `sbrc`, and the two reads.
        let last = 9 + 5 * (done - 9).div_ceil(5);
        assert_eq!(m.cycle, last + 2 + 2 + 2 + 2);
    }

    #[test]
    fn the_adc_interrupt_is_vector_21() {
        let mut program = vec![nop(); 52];
        program[0] = rjmp(43); // reset -> main, word 44
        program[42] = rjmp(6); // ADC, vector 21 -> isr, word 49
        let main = [
            sei(),         // sei                               ; 2..3
            ldi(16, 0xCC), // ldi r16, ADEN | ADSC | ADIE | 16  ; 3..4
            sts(0x7A, 16)[0],
            0x007A, //        sts ADCSRA, r16                   ; 4..6
            idle(), //        rjmp .
            lds(20, 0x79)[0],
            0x0079, //        isr: lds r20, ADCH
            idle(),
        ];
        program[44..52].copy_from_slice(&main);
        let mut m = machine(&program);
        // ADSC lands at 6, the prescaler released at 6 too, and the first
        // edge 16 later: done 25 ADC clocks after 22.
        let done = 22 + 25 * 16;
        assert_eq!(m.run(100_000, &Watch::default()), Stop::Sample(done));
        m.give_adc_levels(on_adc0(5.0));
        run_to(&mut m, 51, 100_000);
        // 5 V against AVCC at 5 V reads all ones, and running the vector
        // cleared ADIF.
        assert_eq!(m.data[20], 0x03);
        assert!(!m.adc.interrupt());
        assert_eq!(m.read(u16::from(adc::ADCSRA)) & 0x50, 0);
    }

    #[test]
    fn didr0_makes_a_port_c_pin_read_zero() {
        let mut m = machine(&[idle()]);
        m.set_inputs(PinLevels { high: 0x3F << 8, floating: 0 }, 0);
        assert_eq!(m.read(0x26), 0x3F);
        m.write(u16::from(adc::DIDR0), 0x05);
        assert_eq!(m.read(0x26), 0x3A);
    }

    // -----------------------------------------------------------------------
    // The receiver
    // -----------------------------------------------------------------------

    /// RXD high or low, every other pin left to the chip.
    fn rxd(high: bool) -> PinLevels {
        PinLevels { high: if high { 1 << PD0 } else { 0 }, floating: !(1 << PD0) }
    }

    /// Run to `cycle`, however little there is to do on the way.
    fn run_until(m: &mut Machine, cycle: u64) {
        loop {
            match m.run(cycle, &Watch::default()) {
                Stop::Limit => return,
                Stop::Idle => return m.idle_until(cycle),
                _ => {}
            }
        }
    }

    /// Put levels on RXD at the cycles given the way the device does: the
    /// machine run up to each change, then told of it.
    fn drive_rxd(m: &mut Machine, levels: &[(u64, bool)]) {
        for &(at, high) in levels {
            run_until(m, at);
            m.set_inputs(rxd(high), at);
        }
    }

    /// A frame from `start`, `bit` cycles a bit: the start bit, `width` bits
    /// of `data` least significant first, then `tail` — parity, stop.
    fn frame(start: u64, bit: u64, data: u16, width: u16, tail: &[bool]) -> Vec<(u64, bool)> {
        std::iter::once(false)
            .chain((0..width).map(|i| data >> i & 1 != 0))
            .chain(tail.iter().copied())
            .enumerate()
            .map(|(i, level)| (start + i as u64 * bit, level))
            .collect()
    }

    /// A chip listening on an idle line, its USART set up as given.
    fn listening(a: u8, b: u8, c: u8, ubrr: u8) -> Machine {
        let mut m = machine(&[idle()]);
        m.set_inputs(rxd(true), 0);
        m.write(u16::from(UCSR0A), a);
        m.write(u16::from(UCSR0C), c);
        m.write(u16::from(UBRR0L), ubrr);
        m.write(u16::from(UCSR0B), RXEN | b);
        m
    }

    const RXC0: u8 = 0x80;
    const FE0: u8 = 0x10;
    const DOR0: u8 = 0x08;
    const UPE0: u8 = 0x04;

    #[test]
    fn a_byte_is_complete_at_the_stop_bits_last_vote() {
        // UBRR0 = 0 at normal speed: a sample every cycle, sixteen a bit, and
        // samples 8, 9 and 10 vote — 7, 8 and 9 cycles into each bit. The stop
        // bit is the tenth, from 100 + 9 · 16 = 244: its last vote at 253.
        let mut m = listening(0, 0, 0x06, 0);
        drive_rxd(&mut m, &frame(100, 16, 0xA5, 8, &[true]));
        run_until(&mut m, 253);
        assert_eq!(m.read(u16::from(UCSR0A)) & RXC0, 0, "an instruction at 252 does not see it");
        run_until(&mut m, 254);
        assert_eq!(m.read(u16::from(UCSR0A)) & (RXC0 | FE0 | DOR0 | UPE0), RXC0);
        assert_eq!(m.read(u16::from(UDR0)), 0xA5);
        assert_eq!(m.read(u16::from(UCSR0A)) & RXC0, 0, "reading UDR0 empties it");

        // U2X0 with UBRR0 = 1: a sample every two cycles, eight a bit — the
        // same sixteen cycles — and samples 4, 5 and 6 vote, at 6, 8 and 10.
        let mut m = listening(0x02, 0, 0x06, 1);
        drive_rxd(&mut m, &frame(100, 16, 0x3C, 8, &[true]));
        run_until(&mut m, 254);
        assert_eq!(m.read(u16::from(UCSR0A)) & RXC0, 0);
        run_until(&mut m, 255);
        assert_eq!(m.read(u16::from(UDR0)), 0x3C);
    }

    #[test]
    fn two_of_three_samples_in_the_middle_of_a_bit_decide_it() {
        // A byte of zeros with high glitches inside some of its bits, placed
        // against the three voting samples 7, 8 and 9 cycles into each bit:
        // before them, on one, on two, on the last two, on the last one.
        let mut m = listening(0, 0, 0x06, 0);
        let bit = |i: u64| 100 + 16 * (i + 1);
        let mut levels = vec![(100, false)];
        for (i, from, to) in [(0, 0, 7), (1, 8, 9), (2, 7, 9), (5, 8, 16), (7, 9, 15)] {
            levels.push((bit(i) + from, true));
            levels.push((bit(i) + to, false));
        }
        levels.push((244, true));
        drive_rxd(&mut m, &levels);
        run_until(&mut m, 300);
        // Bits 2 and 5 had two votes high.
        assert_eq!(m.read(u16::from(UCSR0A)) & (RXC0 | FE0), RXC0);
        assert_eq!(m.read(u16::from(UDR0)), 0x24);
    }

    #[test]
    fn a_start_bit_that_does_not_last_to_its_middle_is_noise() {
        // Low for eight cycles: the first vote, at 107, reads low and the
        // other two high, so it is not a start bit; a real frame after it is
        // received as if it had not happened.
        let mut m = listening(0, 0, 0x06, 0);
        drive_rxd(&mut m, &[(100, false), (108, true)]);
        drive_rxd(&mut m, &frame(200, 16, 0x5A, 8, &[true]));
        run_until(&mut m, 400);
        assert_eq!(m.read(u16::from(UDR0)), 0x5A);
        assert_eq!(m.read(u16::from(UCSR0A)) & RXC0, 0, "one byte, not two");
    }

    #[test]
    fn a_low_stop_bit_is_a_framing_error() {
        let mut m = listening(0, 0, 0x06, 0);
        // The stop bit low, and the line back up a bit later.
        drive_rxd(&mut m, &frame(100, 16, 0x41, 8, &[false, true]));
        drive_rxd(&mut m, &frame(400, 16, 0x42, 8, &[true]));
        run_until(&mut m, 600);
        assert_eq!(m.read(u16::from(UCSR0A)) & (RXC0 | FE0), RXC0 | FE0);
        assert_eq!(m.read(u16::from(UDR0)), 0x41, "the data is kept all the same");
        assert_eq!(m.read(u16::from(UCSR0A)) & (RXC0 | FE0), RXC0, "the flag goes with its byte");
        assert_eq!(m.read(u16::from(UDR0)), 0x42);
    }

    #[test]
    fn a_fourth_byte_unread_loses_the_third() {
        // Two bytes fit in UDR0's buffer and a third waits in the shift
        // register; the fourth's start bit finds nowhere for it and it is
        // lost. The fourth goes in when there is room, marked with DOR0.
        let mut m = listening(0, 0, 0x06, 0);
        for (k, byte) in b"abcd".iter().copied().enumerate() {
            drive_rxd(&mut m, &frame(100 + 160 * k as u64, 16, byte.into(), 8, &[true]));
        }
        run_until(&mut m, 1_000);
        let mut read = Vec::new();
        while m.read(u16::from(UCSR0A)) & RXC0 != 0 {
            let dor = m.read(u16::from(UCSR0A)) & DOR0 != 0;
            read.push((m.read(u16::from(UDR0)), dor));
        }
        assert_eq!(read, vec![(b'a', false), (b'b', false), (b'd', true)]);
    }

    #[test]
    fn parity_is_checked_against_the_data() {
        // 8E1: the parity bit makes the number of ones even. 0x03 has two,
        // so its parity bit is 0; 0x07 has three, so a 0 is wrong.
        let mut m = listening(0, 0, 0x26, 0);
        drive_rxd(&mut m, &frame(100, 16, 0x03, 8, &[false, true]));
        drive_rxd(&mut m, &frame(300, 16, 0x07, 8, &[false, true]));
        run_until(&mut m, 500);
        assert_eq!(m.read(u16::from(UCSR0A)) & UPE0, 0);
        assert_eq!(m.read(u16::from(UDR0)), 0x03);
        assert_eq!(m.read(u16::from(UCSR0A)) & UPE0, UPE0);
        assert_eq!(m.read(u16::from(UDR0)), 0x07);
        // 8O1: odd, so for 0x07 a parity bit of 0 is right.
        let mut m = listening(0, 0, 0x36, 0);
        drive_rxd(&mut m, &frame(100, 16, 0x07, 8, &[false, true]));
        run_until(&mut m, 300);
        assert_eq!(m.read(u16::from(UCSR0A)) & (RXC0 | UPE0), RXC0);
    }

    #[test]
    fn a_ninth_bit_lands_in_rxb8() {
        // UCSZ0 = 7: nine data bits, the ninth read from UCSR0B.
        let mut m = listening(0, 0x04, 0x06, 0);
        drive_rxd(&mut m, &frame(100, 16, 0x1A5, 9, &[true]));
        run_until(&mut m, 300);
        assert_eq!(m.read(u16::from(UCSR0B)) & 0x02, 0x02);
        assert_eq!(m.read(u16::from(UDR0)), 0xA5);
        assert_eq!(m.read(u16::from(UCSR0B)) & 0x02, 0, "with the buffer empty");
    }

    #[test]
    fn switching_the_receiver_off_flushes_it_and_stops_it_listening() {
        let mut m = listening(0, 0, 0x06, 0);
        drive_rxd(&mut m, &frame(100, 16, 0x11, 8, &[true]));
        run_until(&mut m, 300);
        m.write(u16::from(UCSR0B), 0);
        assert_eq!(m.read(u16::from(UCSR0A)) & RXC0, 0, "flushed");
        drive_rxd(&mut m, &frame(300, 16, 0x22, 8, &[true]));
        run_until(&mut m, 500);
        m.write(u16::from(UCSR0B), RXEN);
        assert_eq!(m.read(u16::from(UCSR0A)) & RXC0, 0, "nothing was received while off");
    }

    #[test]
    fn the_receiver_makes_rxd_an_input_whatever_ddrd_says() {
        // DDRD0 and PORTD0 set: a high output, until RXEN0 makes it an input
        // with its pull-up on.
        let mut m = machine(&[idle()]);
        m.write(0x2A, 0x01);
        m.write(0x2B, 0x01);
        assert_ne!(m.outputs().driven & 1 << PD0, 0);
        m.write(u16::from(UCSR0B), RXEN);
        let out = m.outputs();
        assert_eq!(out.driven & 1 << PD0, 0);
        assert_ne!(out.pullup & 1 << PD0, 0);
    }
    /// Step the machine's peripherals event by event up to `until`.
    fn events_to(m: &mut Machine, until: u64) {
        while m.next_event <= until {
            let at = m.next_event;
            m.cycle = at;
            m.process_events(at);
        }
    }

    #[test]
    fn an_output_pin_raises_its_own_external_and_pin_change_interrupts() {
        // The datasheet: INT0/INT1 and PCINT23..0 "will trigger even if the
        // pins are configured as outputs. This feature provides a way of
        // generating a software interrupt." PD2 is INT0 and PCINT18, with no
        // net on it, so it reads what the chip drives.
        let mut m = machine(&[idle()]);
        m.write(u16::from(EICRA), 0x01); // INT0 on any change
        m.write(u16::from(EIMSK), 0x01);
        m.write(u16::from(PCMSK2), 0x04);
        m.write(u16::from(PCICR), 0x04);
        m.write(0x2A, 0x04); // DDRD: PD2 an output, still low
        assert_eq!((m.eifr, m.pcifr), (0, 0), "no edge yet");
        m.write(0x2B, 0x04); // PORTD: PD2 high
        assert_eq!((m.eifr, m.pcifr), (0x01, 0x04));
        m.eifr = 0;
        m.pcifr = 0;
        m.write(0x29, 0x04); // PIND: writing a one toggles PD2 back low
        assert_eq!((m.eifr, m.pcifr), (0x01, 0x04));

        // Rising edge only: the falling write leaves INT0 alone.
        m.eifr = 0;
        m.write(u16::from(EICRA), 0x03);
        m.write(0x2B, 0x04);
        assert_eq!(m.eifr, 0x01, "rising");
        m.eifr = 0;
        m.write(0x2B, 0x00);
        assert_eq!(m.eifr, 0, "falling is not a rising edge");
    }

    #[test]
    fn a_pin_on_a_net_takes_its_edge_from_the_net() {
        // The same write on a pin something outside holds low changes
        // nothing the pin reads, so it raises nothing; the net's answer is
        // what an edge would come from.
        let mut m = machine(&[idle()]);
        m.set_inputs(PinLevels { high: 0, floating: !(1 << PD2) }, 0);
        m.write(u16::from(EICRA), 0x01);
        m.write(u16::from(EIMSK), 0x01);
        m.write(0x2A, 0x04);
        m.write(0x2B, 0x04);
        assert_eq!(m.eifr, 0);
        m.set_inputs(PinLevels { high: 1 << PD2, floating: !(1 << PD2) }, 0);
        assert_eq!(m.eifr, 0x01);
    }

    #[test]
    fn clearing_txen_waits_for_the_frames_already_sent() {
        // "Disabling of the Transmitter (setting the TXEN to zero) will not
        // become effective until ongoing and pending transmissions are
        // completed": two bytes written, TXEN cleared in the first one's
        // start bit. TXD stays the transmitter's, both frames go out on the
        // wire, and only then is the pin the port's again.
        let mut m = machine(&[idle()]);
        m.write(u16::from(UCSR0B), TXEN);
        m.write(u16::from(UDR0), 0x00);
        m.write(u16::from(UDR0), 0x55);
        // The start bit waits for the bit clock's edge at 16 (every sixteenth
        // tick of a generator ticking every cycle since reset): mid-bit is 24.
        let mid = 24;
        events_to(&mut m, mid);
        m.write(u16::from(UCSR0B), 0);
        let out = m.outputs();
        assert_ne!(out.driven & 1 << PD1, 0, "TXD still driven");
        assert_eq!(out.level & 1 << PD1, 0, "still in the start bit");
        // UBRR0 = 0: 16 cycles a bit, 10 bits a frame.
        let mut levels = Vec::new();
        while m.next_event != u64::MAX {
            let at = m.next_event;
            m.cycle = at;
            m.process_events(at);
            let out = m.outputs();
            levels.push((at, out.driven >> PD1 & 1, out.level >> PD1 & 1));
        }
        // The first frame started on that edge, `t0`.
        let t0 = 16;
        assert_eq!(m.serial, vec![(t0 + 160, 0, 0x00), (t0 + 320, 0, 0x55)]);
        // 0x55 LSB first, between its start bit and its stop bit.
        let second: Vec<u32> =
            levels.iter().filter(|l| l.0 > t0 + 160 && l.0 < t0 + 304).map(|l| l.2).collect();
        assert_eq!(second, vec![1, 0, 1, 0, 1, 0, 1, 0]);
        assert!(levels.iter().all(|l| l.1 == 1 || l.0 >= t0 + 320), "{levels:?}");
        let out = m.outputs();
        assert_eq!(out.driven & 1 << PD1, 0, "released once both are out");
        // And with TXEN clear a new byte is refused.
        m.write(u16::from(UDR0), 0x12);
        assert!(m.usarts[0].frame.is_none());
    }

    #[test]
    fn every_two_cycle_store_starts_the_spi_clock_alike() {
        // ST and STD take two cycles whichever pointer they use, the write
        // landing as the second ends; OUT takes one. The master's clock at
        // fosc/4 starts two cycles after SPDR is written, so its first edge
        // is at 3 after OUT and at 4 after every store.
        let z = 0x8200 | (16 << 4); // st Z, r16
        let y = std_(16, true, 0); // std Y+0, r16
        let z2 = std_(16, false, 2); // std Z+2, r16, Z pointing two below
        let cases = [
            ("out", out(0x2E, 16), 3),
            ("st X", st_x(16), 4),
            ("st Z", z, 4),
            ("std Y", y, 4),
            ("std Z+2", z2, 4),
        ];
        for (name, op, first) in cases {
            let mut m = machine(&[op, idle()]);
            m.write(0x24, 0x2C);
            m.write(u16::from(SPCR), 0x50);
            m.data[26] = 0x4E;
            m.data[28] = 0x4E;
            m.data[30] = if name == "std Z+2" { 0x4C } else { 0x4E };
            m.data[16] = 0xA5;
            let _ = m.run(1, &Watch::default());
            assert_eq!(m.spi.next_event(), first, "{name}");
        }
    }

    #[test]
    fn sph_keeps_only_the_bits_that_address_the_sram() {
        // "Only the number of bits required to address the available SRAM
        // is implemented ... Unused bits will always read as zero." RAMEND
        // is 0x08FF, twelve bits: SPH holds SP11..SP8.
        let mut m = machine(&[idle()]);
        m.write(u16::from(SPH), 0xFF);
        m.write(u16::from(SPL), 0x34);
        assert_eq!(m.read(u16::from(SPH)), 0x0F);
        assert_eq!(m.sp, 0x0F34);
        m.write(u16::from(SPH), 0x08);
        assert_eq!(m.sp, 0x0834);
    }

    /// The cycle the transmitter puts the start bit of a byte written to UDR0
    /// at `write` on the wire, UBRR0L having been written at each of `reloads`.
    fn start_bit_after(reloads: &[(u64, u8)], write: u64) -> u64 {
        let mut m = machine(&[idle()]);
        m.write(u16::from(UCSR0B), TXEN);
        for &(at, value) in reloads {
            m.cycle = at;
            m.write(u16::from(UBRR0L), value);
        }
        m.cycle = write;
        m.write(u16::from(UDR0), 0x00);
        let mut at = write;
        while m.usarts[0].line {
            at = m.next_event;
            m.cycle = at;
            m.process_events(at);
        }
        at
    }

    #[test]
    fn a_frame_from_idle_starts_on_the_next_edge_of_the_bit_clock() {
        // Out of reset UBRR0 = 0: a tick every cycle, 0 through 98. UBRR0L =
        // 3 written at 98 lands at 99 and reloads the down-counter, which
        // reaches zero at 99 + 3 = 102 and every 4 cycles after. Those are
        // ticks 99, 100, 101… counted since reset, and the bit clock is every
        // sixteenth: tick 112, at 102 + 13 · 4 = 154, then every 64 cycles.
        let reload = [(98, 3)];
        for write in (150u64..400).step_by(7) {
            // UDR0 is extended I/O, reached by a two-cycle store: it lands two
            // cycles on.
            let lands = write + 2;
            let edge = 154 + (lands.saturating_sub(154)).div_ceil(64) * 64;
            assert_eq!(start_bit_after(&reload, write), edge, "written at {write}");
        }
    }

    #[test]
    fn writing_ubrr0l_again_moves_the_bit_clock() {
        // The same value written again at 119 (landing at 120) reloads the
        // counter: the ticks at 102, 106, 110, 114 and 118 — 104 since reset
        // by then — are followed by one at 123, not 122, and every 4 after.
        // The sixteenth-tick edge is tick 112, at 123 + 8 · 4 = 155.
        assert_eq!(start_bit_after(&[(98, 3)], 140), 154);
        assert_eq!(start_bit_after(&[(98, 3), (119, 3)], 140), 155);
    }

    #[test]
    fn the_receiver_samples_on_the_generators_ticks() {
        // UBRR0 = 3 from 99: ticks at 102, 106, 110… A start edge between two
        // ticks is first sampled at the next one, and the first vote is
        // sample 8, seven ticks later.
        for edge in 200..=212 {
            let mut m = machine(&[idle()]);
            m.cycle = 98;
            m.write(u16::from(UBRR0L), 3);
            m.write(u16::from(UCSR0B), RXEN);
            m.set_inputs(PinLevels { high: 1 << PD0, floating: !(1 << PD0) }, 150);
            m.set_inputs(PinLevels { high: 0, floating: !(1 << PD0) }, edge);
            let first = 102 + (edge - 102).div_ceil(4) * 4;
            assert_eq!(m.usarts[0].receiver.next_at(), first + 7 * 4, "edge at {edge}");
        }
    }
}
