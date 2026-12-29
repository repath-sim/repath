//! An ATtiny85's registers: where each one is, and which bit is which in those
//! it has in common with the others. The peripherals behind them are the
//! machine's; only the map differs, and all of it is below 0x60.
//!
//! The addresses are of the data space, the datasheet's (Atmel-2586) I/O
//! addresses plus 0x20.

use super::{
    Bits, Chip, MCUCR, MCUSR, Machine, OCF1A, OCF1B, OCFA, Peripheral, PinOutputs, SPH, SPL, SREG,
    Source, TOV, TOV1, Timer1, WDRF,
};
use crate::avr::timer1::FLAGS;

const DTPS1: u8 = 0x43;
const DT1B: u8 = 0x44;
const DT1A: u8 = 0x45;
const PLLCSR: u8 = 0x47;
const OCR1B: u8 = 0x4B;
const GTCCR: u8 = 0x4C;
const OCR1C: u8 = 0x4D;
const OCR1A: u8 = 0x4E;
const TCNT1: u8 = 0x4F;
const TCCR1: u8 = 0x50;
const ADCSRB: u8 = 0x23;
const ADCL: u8 = 0x24;
const ADCH: u8 = 0x25;
pub(super) const ADCSRA: u8 = 0x26;
const ADMUX: u8 = 0x27;
pub(super) const ACSR: u8 = 0x28;
pub(super) const USICR: u8 = 0x2D;
pub(super) const USISR: u8 = 0x2E;
const USIDR: u8 = 0x2F;
const USIBR: u8 = 0x30;
/// The USI's pins: DI or SDA on PB0, DO on PB1 and USCK or SCL on PB2.
const DI: u32 = 0;
const DO: u32 = 1;
const USCK: u32 = 2;
const CLKPR: u8 = 0x46;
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
    /// Whether a write to `address` may move what the USI, or an I2C device
    /// on the chip's own wires, is listening to.
    pub(super) fn wired(&self, address: u16) -> bool {
        self.usi.active() || !self.twi.bus.is_empty() || address == u16::from(USICR)
    }

    /// What the USI's wire modes make of its pins.
    pub(super) fn usi_outputs(&self, out: &mut PinOutputs<C::Pins>) {
        let pin = C::Pins::pin;
        if self.usi.three_wire() {
            out.put(pin(DO), self.usi.output());
        }
        let lines = pin(DI) | pin(USCK);
        if self.usi.two_wire() {
            // Open drain: each pin that is an output pulls low or lets go, and
            // neither has its pull-up.
            out.driven &= !lines;
            out.level &= !lines;
            out.pullup &= !lines;
            let kept_low = |n| !(self.port & pin(n)).any();
            let sda = !self.usi.output() || kept_low(DI);
            let scl = kept_low(USCK) || self.usi.holds_clock();
            out.driven |= (pin(DI).when(sda) | pin(USCK).when(scl)) & self.ddr;
        }
        // A backpack's pull-ups are on the lines whoever moves them.
        if self.twi.bus.has_pull_ups() {
            out.held_up = lines & !out.driven;
        }
    }

    /// Tell the USI of the edges on its pins, `after` being their new levels.
    pub(super) fn usi_edges(&mut self, changed: C::Pins, after: C::Pins) {
        let at = |n| (after & C::Pins::pin(n)).any();
        let moved = |n| (changed & C::Pins::pin(n)).any();
        if moved(DI) || moved(USCK) {
            self.usi.pins(at(USCK), at(DI), moved(USCK), moved(DI));
        }
    }

    /// What follows a write or a change outside, once the edges are seen:
    /// the USI counts its strobe and the I2C devices hear the wires. `seen`
    /// is what the pins read when the edges were last looked at.
    pub(super) fn settle_tiny(&mut self, seen: C::Pins) {
        self.usi.settle();
        if !self.twi.bus.is_empty() {
            let out = self.own_outputs();
            let low = out.driven & !out.level;
            let up = |n| !(low & C::Pins::pin(n)).any();
            let time = self.cycle as f64 / self.frequency;
            // No pull-ups and nothing holding the lines up: an OLED is not heard.
            let resting = self.inputs.high | self.inputs.floating;
            if up(USCK) && up(DI) && !self.twi.bus.has_pull_ups() {
                let lines = C::Pins::pin(DI) | C::Pins::pin(USCK);
                self.twi.bus.set_floating(resting & lines != lines);
            }
            if self.wire.lines(up(USCK), up(DI), &mut self.twi.bus, time) {
                self.note(Peripheral::I2c);
            }
        }
        let now = self.pin_bits();
        if now != seen {
            self.pin_edges(now ^ seen, now, self.cycle);
            self.outputs_dirty = true;
        }
        self.refresh_next_event();
    }

    fn timer1(&mut self) -> &mut Timer1 {
        let cycle = self.cycle;
        self.timer1.sync(cycle);
        &mut self.timer1
    }

    pub(super) fn read_tiny(&mut self, a: u8) -> u8 {
        match a {
            ADCSRB => self.adc.adcsrb,
            ADCL => self.adc.read_low(),
            ADCH => self.adc.read_high(),
            ADCSRA => self.adc.status(),
            ADMUX => self.adc.admux,
            ACSR => {
                if self.data[usize::from(ACSR)] & 0x80 == 0 {
                    self.note(Peripheral::Comparator);
                }
                self.data[usize::from(ACSR)]
            }
            USICR => self.usi.control(),
            USISR => {
                let sda = (self.pin_bits() & C::Pins::pin(DI)).any();
                self.usi.status(sda)
            }
            USIDR => self.usi.data,
            USIBR => self.usi.buffer,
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
            TIFR => shared(self.timer(0).flags()) | self.timer1().flags(),
            TIMSK => shared(self.timers[0].mask()) | self.timer1.mask(),
            TCCR1 => self.timer1.control(),
            GTCCR => self.timer1.general_control(),
            TCNT1 => self.timer1().count(),
            OCR1A => self.timer1.compare(0),
            OCR1B => self.timer1.compare(1),
            OCR1C => self.timer1.top(),
            PLLCSR => self.timer1.pll(self.cycle),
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
            ADCSRA => {
                let lands = self.cycle + self.store_lands;
                if self.adc.write_status(v, lands) && self.adc.on_thermometer() {
                    self.note(Peripheral::Thermometer);
                }
                if self.adc.foreign_trigger() {
                    self.note(Peripheral::AdcTrigger);
                }
            }
            ADCSRB => {
                self.adc.write_trigger(v, self.cycle + self.store_lands);
                if self.adc.foreign_trigger() {
                    self.note(Peripheral::AdcTrigger);
                }
            }
            ADMUX => self.adc.write_mux(v, self.cycle + self.store_lands),
            // The result registers are read-only.
            ADCL | ADCH => {}
            ACSR => {
                // As on the others: an interrupt asked of it says it is in use.
                if v & 0x88 == 0x08 {
                    self.note(Peripheral::Comparator);
                }
                self.data[usize::from(ACSR)] = v;
            }
            USICR => {
                let pins = self.pin_bits();
                let at = |n| (pins & C::Pins::pin(n)).any();
                let strobe = self.usi.write_control(v, at(USCK), at(DI));
                if strobe.toggle {
                    self.write_port(0, 0, 1 << USCK);
                }
                if strobe.timer_clock {
                    self.note(Peripheral::UsiClock);
                }
            }
            CLKPR => {
                // CLKPCE, bit 7, only unlocks: the divisor comes without it.
                if v & 0x80 == 0 && v & 0x0F != 0 {
                    self.note(Peripheral::ClockPrescaler);
                }
                self.data.as_mut()[usize::from(CLKPR)] = v & 0x0F;
            }
            USISR => self.usi.write_status(v),
            USIDR => self.usi.data = v,
            USIBR => {}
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
            TIFR => {
                self.timer(0).clear_flags(timer0(v));
                self.timer1().clear_flags(v & FLAGS);
            }
            TIMSK => {
                self.timers[0].set_mask(timer0(v));
                self.timer1().set_mask(v);
            }
            TCCR1 => self.timer1().set_control(v),
            GTCCR => self.timer1().set_general_control(v),
            TCNT1 => self.timer1().set_count(v),
            OCR1A => self.timer1().set_compare(0, v),
            OCR1B => self.timer1().set_compare(1, v),
            OCR1C => self.timer1().set_top(v),
            DTPS1 => self.timer1().set_dead_prescaler(v),
            DT1A => self.timer1().set_dead_time(0, v),
            DT1B => self.timer1().set_dead_time(1, v),
            PLLCSR => {
                let cycle = self.cycle;
                self.timer1().set_pll(v, cycle);
            }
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
                self.set_sense(u16::from(v & 3));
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
        let second = self.timer1.pending();
        for flag in [OCF1A, TOV1] {
            if second & flag != 0 {
                return Some(Source::Timer(1, flag));
            }
        }
        let timer = self.timers[0].pending();
        if timer & TOV != 0 {
            return Some(Source::Timer(0, TOV));
        }
        if self.eeprom.interrupt() {
            return Some(Source::Eeprom);
        }
        if self.adc.interrupt() {
            return Some(Source::Adc);
        }
        if second & OCF1B != 0 {
            return Some(Source::Timer(1, OCF1B));
        }
        for compare in [OCFA, OCFA << 1] {
            if timer & compare != 0 {
                return Some(Source::Timer(0, compare));
            }
        }
        if self.watchdog.pending() {
            return Some(Source::Watchdog);
        }
        if self.usi.start_interrupt() {
            return Some(Source::UsiStart);
        }
        self.usi.overflow_interrupt().then_some(Source::UsiOverflow)
    }
}
