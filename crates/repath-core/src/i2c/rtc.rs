//! The clocks of the hobby modules: a DS1307 and a DS3231, as their datasheets
//! have them.
//!
//! Both count on simulated time, from a second that begins when the seconds are
//! written, and both have a cell of their own: they go on counting with the
//! module unpowered, and answer only with it powered. A run begins with one that
//! was never set: 2000-01-01 00:00:00, a DS1307 halted, a DS3231 running with
//! its flag saying that the oscillator had stopped.
//!
//! The crystal is exact, so a DS1307 does not gain or lose, and a DS3231's aging
//! register only keeps what it is told.

use serde::{Deserialize, Serialize};

/// Which clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClockChip {
    Ds1307,
    Ds3231,
}

/// A pin the clock pulls low. Both are open drain.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClockPin {
    /// SQW of a DS3231, which is also its alarm interrupt; SQW/OUT of a DS1307.
    Sqw,
    /// The 32 kHz output of a DS3231.
    ThirtyTwoK,
}

pub const ADDRESS: u8 = 0x68;

/// What a pin does from here on, until the clock is told otherwise.
enum Wave {
    Low,
    Released,
    /// Low for the first half of each cycle, counted from the second.
    Square(f64),
    Interrupt,
}

/// What time changes: apart from the rest so that a look ahead can take a copy.
#[derive(Debug, Clone, Copy)]
struct State {
    registers: [u8; 64],
    /// When the seconds last counted, or were written.
    counted: f64,
}

#[derive(Debug, Clone)]
pub struct Rtc {
    pub name: String,
    chip: ClockChip,
    state: State,
    pointer: u8,
    /// Whether the next byte written sets the pointer.
    pointing: bool,
    /// The time and date as they were at the START, which is what is read.
    latched: [u8; 7],
    powered: bool,
}

// DS1307 registers.
const CLOCK_HALT: u8 = 0x80;
const CONTROL_1307: usize = 0x07;
const OUT: u8 = 0x80;
const SQWE: u8 = 0x10;

// DS3231 registers.
const CONTROL_3231: usize = 0x0E;
const STATUS: usize = 0x0F;
const TEMPERATURE: usize = 0x11;
const CONVERT: u8 = 0x20;
const INTERRUPT_CONTROL: u8 = 0x04;
const ALARM_FLAGS: u8 = 0x03;
const ENABLE_32K: u8 = 0x08;
const STOPPED: u8 = 0x80;
const CENTURY: u8 = 0x80;

const TWELVE_HOUR: u8 = 0x40;
const PM: u8 = 0x20;

fn number(bcd: u8) -> u8 {
    (bcd >> 4) * 10 + (bcd & 0x0F)
}

fn bcd(number: u8) -> u8 {
    ((number / 10) << 4) | (number % 10)
}

fn days_in(month: u8, year: u8) -> u8 {
    match month {
        // Every fourth year, which holds from 2000 to 2099.
        2 => 28 + u8::from(year.is_multiple_of(4)),
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

impl State {
    fn halted(&self, chip: ClockChip) -> bool {
        chip == ClockChip::Ds1307 && self.registers[0] & CLOCK_HALT != 0
    }

    /// Count the seconds that have gone by up to `time`.
    fn count(&mut self, chip: ClockChip, time: f64) {
        if self.halted(chip) {
            return;
        }
        while self.counted + 1.0 <= time {
            self.counted += 1.0;
            self.second(chip);
            if chip == ClockChip::Ds3231 {
                self.alarms();
            }
        }
    }

    fn second(&mut self, chip: ClockChip) {
        let r = &mut self.registers;
        for unit in [0, 1] {
            let next = number(r[unit] & 0x7F) + 1;
            r[unit] = bcd(next % 60);
            if next < 60 {
                return;
            }
        }
        let hours = r[2];
        if hours & TWELVE_HOUR != 0 {
            let hour = number(hours & 0x1F);
            // 12, 1, 2 … 11, and AM turns into PM on the way to 12.
            let mode = if hour == 11 {
                (hours & (TWELVE_HOUR | PM)) ^ PM
            } else {
                hours & (TWELVE_HOUR | PM)
            };
            r[2] = mode | bcd(hour % 12 + 1);
            if !(hour == 11 && hours & PM != 0) {
                return;
            }
        } else {
            let next = number(hours & 0x3F) + 1;
            r[2] = bcd(next % 24);
            if next < 24 {
                return;
            }
        }
        r[3] = r[3] % 7 + 1;
        let (month, year) = (number(r[5] & 0x1F), number(r[6]));
        let date = number(r[4]) + 1;
        if date <= days_in(month, year) {
            r[4] = bcd(date);
            return;
        }
        r[4] = 0x01;
        let century = r[5] & CENTURY;
        if month < 12 {
            r[5] = century | bcd(month + 1);
            return;
        }
        r[6] = bcd((year + 1) % 100);
        let over = chip == ClockChip::Ds3231 && year == 99;
        r[5] = (century ^ if over { CENTURY } else { 0 }) | 0x01;
    }

    /// Set the flags of the DS3231's alarms that the time now matches.
    fn alarms(&mut self) {
        let r = self.registers;
        // Bit 7 of an alarm register leaves that field out.
        let same = |alarm: u8, now: u8| alarm & 0x80 != 0 || alarm & 0x7F == now;
        let day = |alarm: u8| {
            alarm & 0x80 != 0
                || if alarm & 0x40 != 0 { alarm & 0x0F == r[3] } else { alarm & 0x3F == r[4] }
        };
        if same(r[7], r[0]) && same(r[8], r[1]) && same(r[9], r[2]) && day(r[10]) {
            self.registers[STATUS] |= 0x01;
        }
        // The second alarm has no seconds: it matches at the top of a minute.
        if r[0] == 0 && same(r[11], r[1]) && same(r[12], r[2]) && day(r[13]) {
            self.registers[STATUS] |= 0x02;
        }
    }
}

impl Rtc {
    /// One that was never set, in a room at `temperature` degrees Celsius.
    pub fn new(name: impl Into<String>, chip: ClockChip, temperature: f64) -> Self {
        let mut registers = [0; 64];
        // Sunday or Monday is the program's choice: the day is just 1.
        registers[3..6].fill(0x01);
        match chip {
            ClockChip::Ds1307 => {
                registers[0] = CLOCK_HALT;
                registers[CONTROL_1307] = 0x03;
            }
            ClockChip::Ds3231 => {
                registers[CONTROL_3231] = 0x1C;
                registers[STATUS] = STOPPED | ENABLE_32K;
                // Two's complement in quarters of a degree, ten bits of it.
                let quarters = (temperature.clamp(-40.0, 85.0) * 4.0).floor() as i16;
                registers[TEMPERATURE] = (quarters >> 2) as u8;
                registers[TEMPERATURE + 1] = ((quarters & 3) << 6) as u8;
            }
        }
        Self {
            name: name.into(),
            chip,
            state: State { registers, counted: 0.0 },
            pointer: 0,
            pointing: false,
            latched: [0; 7],
            powered: true,
        }
    }

    pub fn chip(&self) -> ClockChip {
        self.chip
    }

    pub fn powered(&self) -> bool {
        self.powered
    }

    pub fn set_power(&mut self, on: bool) {
        self.powered = on;
        if !on {
            self.pointer = 0;
        }
    }

    fn size(&self) -> u8 {
        match self.chip {
            ClockChip::Ds1307 => 64,
            ClockChip::Ds3231 => 19,
        }
    }

    fn latch(&mut self) {
        self.latched.copy_from_slice(&self.state.registers[..7]);
    }

    /// Bring it up to `time` seconds into the run.
    pub fn advance(&mut self, time: f64) {
        self.state.count(self.chip, time);
    }

    /// Its address was on the bus.
    pub fn start(&mut self, time: f64) {
        self.advance(time);
        self.latch();
        self.pointing = true;
    }

    /// The pointer goes on, and round to the time, which is taken again.
    fn step(&mut self) {
        self.pointer = (self.pointer + 1) % self.size();
        if self.pointer == 0 {
            self.latch();
        }
    }

    pub fn write(&mut self, byte: u8, time: f64) -> bool {
        self.advance(time);
        if self.pointing {
            self.pointer = byte % self.size();
            self.pointing = false;
        } else {
            self.store(byte, time);
            self.step();
        }
        true
    }

    fn store(&mut self, byte: u8, time: f64) {
        let at = usize::from(self.pointer);
        if at == 0 {
            // Writing the seconds starts the second again.
            self.state.counted = time;
        }
        let registers = &mut self.state.registers;
        // Bits that always read as zero are not kept.
        let kept = match (self.chip, at) {
            (ClockChip::Ds1307, 0) => 0xFF,
            (_, 0..=2) => 0x7F,
            (_, 3) => 0x07,
            (_, 4) => 0x3F,
            (ClockChip::Ds1307, 5) => 0x1F,
            (ClockChip::Ds3231, 5) => 0x9F,
            (ClockChip::Ds1307, CONTROL_1307) => OUT | SQWE | 0x03,
            // A conversion asked for is over at once, and the bit clear again.
            (ClockChip::Ds3231, CONTROL_3231) => !CONVERT,
            (ClockChip::Ds3231, STATUS) => {
                // The flags can only be cleared; the 32 kHz enable is a plain bit.
                registers[at] =
                    (registers[at] & byte & (STOPPED | ALARM_FLAGS)) | (byte & ENABLE_32K);
                return;
            }
            (ClockChip::Ds3231, TEMPERATURE..) => return,
            _ => 0xFF,
        };
        registers[at] = byte & kept;
    }

    /// The byte it has ready: what a read would give, changing nothing.
    pub fn peek(&self) -> u8 {
        let at = usize::from(self.pointer);
        self.latched.get(at).copied().unwrap_or(self.state.registers[at])
    }

    pub fn read(&mut self, time: f64) -> u8 {
        self.advance(time);
        let byte = self.peek();
        self.step();
        byte
    }

    fn wave(&self, state: &State, pin: ClockPin) -> Wave {
        match (self.chip, pin) {
            (ClockChip::Ds1307, ClockPin::Sqw) => {
                let control = state.registers[CONTROL_1307];
                if control & SQWE == 0 {
                    if control & OUT == 0 { Wave::Low } else { Wave::Released }
                } else if state.halted(self.chip) {
                    Wave::Released
                } else {
                    Wave::Square([1.0, 4096.0, 8192.0, 32768.0][usize::from(control & 3)])
                }
            }
            (ClockChip::Ds1307, ClockPin::ThirtyTwoK) => Wave::Released,
            (ClockChip::Ds3231, ClockPin::Sqw) => {
                let control = state.registers[CONTROL_3231];
                if control & INTERRUPT_CONTROL == 0 {
                    Wave::Square([1.0, 1024.0, 4096.0, 8192.0][usize::from(control >> 3 & 3)])
                } else {
                    Wave::Interrupt
                }
            }
            (ClockChip::Ds3231, ClockPin::ThirtyTwoK) => {
                if state.registers[STATUS] & ENABLE_32K != 0 {
                    Wave::Square(32768.0)
                } else {
                    Wave::Released
                }
            }
        }
    }

    /// Whether it holds `pin` low at `time`.
    pub fn pulls(&self, pin: ClockPin, time: f64) -> bool {
        let mut state = self.state;
        state.count(self.chip, time);
        match self.wave(&state, pin) {
            Wave::Low => true,
            Wave::Released => false,
            Wave::Square(hz) => ((time - state.counted) * hz).rem_euclid(1.0) < 0.5,
            Wave::Interrupt => {
                state.registers[STATUS] & state.registers[CONTROL_3231] & ALARM_FLAGS != 0
            }
        }
    }

    /// When `pin` may next change by itself, after `time`.
    pub fn next_edge(&self, pin: ClockPin, time: f64) -> Option<f64> {
        let mut state = self.state;
        state.count(self.chip, time);
        match self.wave(&state, pin) {
            Wave::Low | Wave::Released => None,
            Wave::Square(hz) => {
                let half = 0.5 / hz;
                let mut k = ((time - state.counted) / half).floor() + 1.0;
                if state.counted + k * half <= time {
                    k += 1.0;
                }
                Some(state.counted + k * half)
            }
            Wave::Interrupt => {
                let enabled = state.registers[CONTROL_3231] & ALARM_FLAGS;
                // An alarm that has gone off holds the pin until it is cleared.
                let waiting = enabled != 0 && state.registers[STATUS] & enabled == 0;
                waiting.then_some(state.counted + 1.0)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A write of `bytes` from register `at`, ending at `time`.
    fn set(rtc: &mut Rtc, at: u8, bytes: &[u8], time: f64) {
        rtc.start(time);
        rtc.write(at, time);
        for &byte in bytes {
            rtc.write(byte, time);
        }
    }

    fn get(rtc: &mut Rtc, at: u8, n: usize, time: f64) -> Vec<u8> {
        set(rtc, at, &[], time);
        rtc.start(time);
        (0..n).map(|_| rtc.read(time)).collect()
    }

    #[test]
    fn a_new_ds1307_is_halted_until_the_seconds_are_written() {
        let mut rtc = Rtc::new("U1", ClockChip::Ds1307, 25.0);
        assert_eq!(get(&mut rtc, 0, 8, 100.0), [0x80, 0, 0, 1, 1, 1, 0, 0x03]);
        set(&mut rtc, 0, &[0x05], 100.0);
        assert_eq!(get(&mut rtc, 0, 1, 100.999), [0x05]);
        assert_eq!(get(&mut rtc, 0, 1, 101.0), [0x06]);
    }

    #[test]
    fn the_calendar_rolls_over_a_leap_day_and_a_century() {
        let mut rtc = Rtc::new("U1", ClockChip::Ds3231, 25.0);
        // 23:59:59 on 28 February 2028, a leap year, day 1.
        set(&mut rtc, 0, &[0x59, 0x59, 0x23, 0x01, 0x28, 0x02, 0x28], 0.0);
        assert_eq!(get(&mut rtc, 0, 7, 1.0), [0, 0, 0, 0x02, 0x29, 0x02, 0x28]);
        set(&mut rtc, 0, &[0x59, 0x59, 0x23, 0x07, 0x28, 0x02, 0x27], 2.0);
        assert_eq!(get(&mut rtc, 0, 7, 3.0), [0, 0, 0, 0x01, 0x01, 0x03, 0x27]);
        set(&mut rtc, 0, &[0x59, 0x59, 0x23, 0x01, 0x31, 0x12, 0x99], 4.0);
        assert_eq!(get(&mut rtc, 0, 7, 5.0), [0, 0, 0, 0x02, 0x01, 0x81, 0x00]);
    }

    #[test]
    fn twelve_hour_mode_turns_over_at_noon_and_midnight() {
        let mut rtc = Rtc::new("U1", ClockChip::Ds3231, 25.0);
        // 11:59:59 AM, then 12:59:59 PM, then 11:59:59 PM.
        for (from, to, day) in [(0x51, 0x72, 1), (0x72, 0x61, 1), (0x71, 0x52, 2)] {
            set(&mut rtc, 0, &[0x59, 0x59, from, 0x01], 0.0);
            assert_eq!(get(&mut rtc, 2, 2, 1.0), [to, day], "from {from:#x}");
        }
    }

    #[test]
    fn a_read_is_of_the_time_at_its_start_and_the_pointer_goes_round() {
        let mut rtc = Rtc::new("U1", ClockChip::Ds3231, 25.0);
        set(&mut rtc, 0, &[0x10], 0.0);
        set(&mut rtc, 0x12, &[], 0.5);
        rtc.start(0.5);
        // The last register, then the time again, taken as the pointer passed it.
        rtc.read(3.0);
        assert_eq!(rtc.read(5.0), 0x13);
        set(&mut rtc, 0, &[], 5.0);
        rtc.start(5.0);
        assert_eq!(rtc.read(8.0), 0x15);
        let mut old = Rtc::new("U1", ClockChip::Ds1307, 25.0);
        set(&mut old, 0x3F, &[0xAB, 0x42], 0.0);
        assert_eq!(get(&mut old, 0x3F, 2, 0.0), [0xAB, 0x42]);
    }

    #[test]
    fn alarms_match_the_fields_their_mask_bits_keep() {
        let mut rtc = Rtc::new("U1", ClockChip::Ds3231, 25.0);
        // Alarm 1 at second 03 of any minute; alarm 2 once a minute.
        set(&mut rtc, 0x07, &[0x03, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80], 0.0);
        set(&mut rtc, 0x0F, &[0x00], 0.0);
        set(&mut rtc, 0, &[0x00], 0.0);
        assert_eq!(get(&mut rtc, 0x0F, 1, 2.9), [0x00]);
        assert_eq!(get(&mut rtc, 0x0F, 1, 3.0), [0x01]);
        assert_eq!(get(&mut rtc, 0x0F, 1, 60.0), [0x03]);
        // Writing ones to the flags leaves them; zeros clear them.
        set(&mut rtc, 0x0F, &[0x02], 61.0);
        assert_eq!(get(&mut rtc, 0x0F, 1, 61.0), [0x02]);
    }

    #[test]
    fn the_interrupt_holds_sqw_low_and_needs_its_enable() {
        let mut rtc = Rtc::new("U1", ClockChip::Ds3231, 25.0);
        set(&mut rtc, 0x07, &[0x02, 0x80, 0x80, 0x80], 0.0);
        set(&mut rtc, 0, &[0x00], 0.0);
        // Flagged but not enabled: the pin stays let go.
        assert!(!rtc.pulls(ClockPin::Sqw, 2.5));
        assert_eq!(rtc.next_edge(ClockPin::Sqw, 0.5), None);
        set(&mut rtc, 0x0E, &[0x05], 0.0);
        assert!(!rtc.pulls(ClockPin::Sqw, 1.9));
        assert_eq!(rtc.next_edge(ClockPin::Sqw, 0.5), Some(1.0));
        assert!(rtc.pulls(ClockPin::Sqw, 2.0));
        assert_eq!(rtc.next_edge(ClockPin::Sqw, 2.0), None);
    }

    #[test]
    fn the_square_waves_fall_with_the_second() {
        let mut rtc = Rtc::new("U1", ClockChip::Ds1307, 25.0);
        // As it powers up, OUT is 0 and the pin is held low.
        assert!(rtc.pulls(ClockPin::Sqw, 0.0));
        set(&mut rtc, 0, &[0x00], 0.25);
        set(&mut rtc, 0x07, &[0x10], 0.25);
        assert!(rtc.pulls(ClockPin::Sqw, 0.5));
        assert!(!rtc.pulls(ClockPin::Sqw, 0.9));
        assert!(rtc.pulls(ClockPin::Sqw, 1.3));
        assert_eq!(rtc.next_edge(ClockPin::Sqw, 0.3), Some(0.75));
        assert_eq!(rtc.next_edge(ClockPin::Sqw, 0.75), Some(1.25));
    }

    #[test]
    fn the_temperature_is_in_quarters_of_a_degree() {
        for (degrees, registers) in [(25.25, [0x19, 0x40]), (-10.5, [0xF5, 0x80]), (0.0, [0, 0])] {
            let mut rtc = Rtc::new("U1", ClockChip::Ds3231, degrees);
            assert_eq!(get(&mut rtc, 0x11, 2, 0.0), registers, "{degrees}");
        }
    }
}
