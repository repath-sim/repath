//! An ATtiny85's registers: where each one is, and which bit is which in those
//! it has in common with the others. The peripherals behind them are the
//! machine's; only the map differs, and all of it is below 0x60.
//!
//! The addresses are of the data space, the datasheet's (Atmel-2586) I/O
//! addresses plus 0x20. Timer1, the converter and the USI are not here yet:
//! their registers hold what is written to them and nothing more.

use super::{Bits, Chip, MCUCR, MCUSR, Machine, OCFA, SPH, SPL, SREG, Source, TOV, WDRF};

const DIDR0: u8 = 0x34;
const PCMSK: u8 = 0x35;
const PINB: u8 = 0x36;
const DDRB: u8 = 0x37;
const PORTB: u8 = 0x38;
const EECR: u8 = 0x3C;
const EEDR: u8 = 0x3D;
const EEARL: u8 = 0x3E;
const EEARH: u8 = 0x3F;
const WDTCR: u8 = 0x41;
const OCR0B: u8 = 0x48;
const OCR0A: u8 = 0x49;
const TCCR0A: u8 = 0x4A;
const TCNT0: u8 = 0x52;
const TCCR0B: u8 = 0x53;
const TIFR: u8 = 0x58;
const TIMSK: u8 = 0x59;
const GIFR: u8 = 0x5A;
const GIMSK: u8 = 0x5B;

/// Timer0's bits of TIFR and TIMSK, which it shares with Timer1: TOV0 is bit 1,
/// OCF0B bit 3 and OCF0A bit 4. The timer has them as TIFR0 of the others does:
/// overflow, compare A, compare B.
fn shared(flags: u8) -> u8 {
    (flags & 1) << 1 | (flags & 2) << 3 | (flags & 4) << 1
}

fn timer0(bits: u8) -> u8 {
    (bits >> 1) & 1 | (bits >> 3) & 2 | (bits >> 1) & 4
}

impl<C: Chip> Machine<C> {
    pub(super) fn read_tiny(&mut self, a: u8) -> u8 {
        match a {
            PINB => self.read_pins(0),
            DDRB => self.ddr.byte(0),
            PORTB => self.port.byte(0),
            DIDR0 => self.adc.didr0,
            PCMSK => self.pcmsk[0],
            EECR => self.eeprom.control(self.cycle),
            EEDR => self.eeprom.data,
            EEARL => self.eeprom.address_byte(false),
            EEARH => self.eeprom.address_byte(true),
            WDTCR => self.watchdog.control(self.cycle),
            TCCR0A => self.timers[0].control_a(),
            TCCR0B => self.timers[0].control_b(),
            TCNT0 => self.timer(0).count() as u8,
            OCR0A => self.timers[0].compare_value(0) as u8,
            OCR0B => self.timers[0].compare_value(1) as u8,
            TIFR => shared(self.timer(0).flags()),
            TIMSK => shared(self.timers[0].mask()),
            GIFR => (self.eifr & 1) << 6 | (self.pcifr & 1) << 5,
            GIMSK => (self.eimsk & 1) << 6 | (self.pcicr & 1) << 5,
            MCUSR => self.mcusr,
            SPL => self.sp as u8,
            SPH => (self.sp >> 8) as u8,
            SREG => self.sreg,
            _ => self.data[usize::from(a)],
        }
    }

    pub(super) fn write_tiny(&mut self, a: u8, v: u8) {
        match a {
            PINB => self.write_port(0, 0, v),
            DDRB => self.write_port(0, 1, v),
            PORTB => self.write_port(0, 2, v),
            DIDR0 => self.adc.didr0 = v & 0x3F,
            PCMSK => self.pcmsk[0] = v & 0x3F,
            EECR => {
                let cycle = self.cycle;
                self.stall = self.eeprom.write_control(v, cycle);
            }
            EEDR => self.eeprom.data = v,
            EEARL => self.eeprom.set_address_byte(false, v),
            EEARH => self.eeprom.set_address_byte(true, v),
            WDTCR => self.watchdog.write_control(v, self.cycle),
            TCCR0A => self.timer(0).set_control_a(v),
            TCCR0B => {
                let timer = self.timer(0);
                timer.set_control_b(v & 0x3F);
                Self::force(timer, 2, v);
            }
            TCNT0 => self.timer(0).set_count(u16::from(v)),
            OCR0A => self.timer(0).set_compare_value(0, u16::from(v)),
            OCR0B => self.timer(0).set_compare_value(1, u16::from(v)),
            TIFR => self.timer(0).clear_flags(timer0(v)),
            TIMSK => self.timers[0].set_mask(timer0(v)),
            GIFR => {
                self.eifr &= !(v >> 6 & 1);
                self.pcifr &= !(v >> 5 & 1);
            }
            GIMSK => {
                self.eimsk = v >> 6 & 1;
                self.pcicr = v >> 5 & 1;
            }
            // ISC01 and ISC00, INT0's edge, are its low bits.
            MCUCR => {
                self.data[usize::from(MCUCR)] = v;
                self.eicr = u16::from(v & 3);
            }
            MCUSR => {
                self.mcusr &= v;
                self.watchdog.set_forced(self.mcusr & WDRF != 0, self.cycle);
            }
            SPL => self.sp = (self.sp & 0xFF00) | u16::from(v),
            SPH => self.sp = (self.sp & 0x00FF) | u16::from(v & C::SPH_BITS) << 8,
            SREG => self.sreg = v,
            _ => self.data[usize::from(a)] = v,
        }
    }

    /// [`Self::pending_interrupt`] in the order of an ATtiny85's vectors.
    pub(super) fn pending_tiny(&self) -> Option<Source> {
        if self.eimsk != 0
            && let Some(source) = self.pending_external()
        {
            return Some(source);
        }
        if self.pcifr & self.pcicr != 0 {
            return Some(Source::PinChange(0));
        }
        let timer = self.timers[0].pending();
        if timer & TOV != 0 {
            return Some(Source::Timer(0, TOV));
        }
        if self.eeprom.interrupt() {
            return Some(Source::Eeprom);
        }
        for compare in [OCFA, OCFA << 1] {
            if timer & compare != 0 {
                return Some(Source::Timer(0, compare));
            }
        }
        self.watchdog.pending().then_some(Source::Watchdog)
    }
}
