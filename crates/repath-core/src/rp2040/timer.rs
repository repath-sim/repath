//! The watchdog's tick and the 64-bit timer it feeds, with its four alarms
//! (data sheet 4.6 and 4.7). The watchdog itself does not bite.

use super::memory::BusFault;

/// The tick divides the crystal's 12 MHz, and the core runs at 125 MHz.
const CRYSTAL_MHZ: u64 = 12;
const CORE_MHZ: u64 = 125;

#[derive(Debug, Clone, Default)]
pub struct Watchdog {
    control: u32,
    load: u32,
    scratch: [u32; 8],
    tick: u32,
}

/// `TICK.ENABLE`, and where `RUNNING` answers it.
const TICK_ENABLE: u32 = 1 << 9;
const TICK_RUNNING: u32 = 1 << 10;

impl Watchdog {
    /// Core cycles between two ticks, or `None` while there is no tick.
    fn period(&self) -> Option<u64> {
        let cycles = u64::from(self.tick & 0x1FF);
        (self.tick & TICK_ENABLE != 0 && cycles != 0)
            .then(|| (cycles * CORE_MHZ / CRYSTAL_MHZ).max(1))
    }
}

#[derive(Debug, Clone, Default)]
pub struct Timer {
    pub watchdog: Watchdog,
    /// The count at cycle `since`, which is where a tick began.
    count: u64,
    since: u64,
    paused: bool,
    /// `TIMEHR`, taken when `TIMELR` was read, and `TIMELW`, kept for `TIMEHW`.
    high: u32,
    low: u32,
    alarms: [u32; 4],
    armed: u32,
    /// The cycle each armed alarm goes off at, `u64::MAX` for never.
    due: [u64; 4],
    raised: u32,
    enabled: u32,
    forced: u32,
}

impl Timer {
    /// Core cycles for each tick of the count, or `None` while it stands.
    fn period(&self) -> Option<u64> {
        self.watchdog.period().filter(|_| !self.paused)
    }

    fn count_at(&self, cycle: u64) -> u64 {
        match self.period() {
            Some(period) => self.count.wrapping_add((cycle - self.since) / period),
            None => self.count,
        }
    }

    /// Before the rate changes: take the count so far, from the last tick.
    fn rebase(&mut self, cycle: u64) {
        if let Some(period) = self.period() {
            let ticks = (cycle - self.since) / period;
            self.count = self.count.wrapping_add(ticks);
            self.since += ticks * period;
        } else {
            self.since = cycle;
        }
    }

    /// When each armed alarm goes off: when the low word of the count comes to
    /// be its value. One that equals the count now waits for it to go round.
    fn schedule(&mut self) {
        for n in 0..4 {
            self.due[n] = match self.period() {
                Some(period) if self.armed & 1 << n != 0 => {
                    let ticks = u64::from(self.alarms[n].wrapping_sub(self.count as u32));
                    let ticks = if ticks == 0 { 1 << 32 } else { ticks };
                    self.since + ticks * period
                }
                _ => u64::MAX,
            };
        }
    }

    #[inline]
    pub fn next_event(&self) -> u64 {
        if self.armed == 0 {
            return u64::MAX;
        }
        self.due.iter().copied().min().unwrap_or(u64::MAX)
    }

    /// Raise the alarms due by `cycle`.
    pub fn advance(&mut self, cycle: u64) {
        for n in 0..4 {
            if self.armed & 1 << n != 0 && self.due[n] <= cycle {
                self.armed &= !(1 << n);
                self.raised |= 1 << n;
            }
        }
    }

    /// The four interrupt lines, a bit for each.
    pub fn lines(&self) -> u32 {
        (self.raised | self.forced) & (self.enabled | self.forced)
    }

    pub fn read(&mut self, offset: u32, cycle: u64) -> Result<u32, BusFault> {
        let count = self.count_at(cycle);
        Ok(match offset {
            0x00 | 0x04 => 0,
            0x08 => self.high,
            0x0C => {
                self.high = (count >> 32) as u32;
                count as u32
            }
            0x10..0x20 => self.alarms[(offset as usize - 0x10) / 4],
            0x20 => self.armed,
            0x24 => (count >> 32) as u32,
            0x28 => count as u32,
            0x2C => 0x7,
            0x30 => u32::from(self.paused),
            0x34 => self.raised,
            0x38 => self.enabled,
            0x3C => self.forced,
            0x40 => self.lines(),
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, offset: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        self.rebase(cycle);
        match offset {
            0x00 => self.count = u64::from(value) << 32 | u64::from(self.low),
            0x04 => self.low = value,
            0x10..0x20 => {
                let n = (offset as usize - 0x10) / 4;
                self.alarms[n] = value;
                self.armed |= 1 << n;
            }
            0x20 => self.armed &= !value,
            // `DBGPAUSE`: there is no debugger to pause for.
            0x2C => {}
            0x30 => self.paused = value & 1 != 0,
            0x34 => self.raised &= !value,
            0x38 => self.enabled = value & 0xF,
            0x3C => self.forced = value & 0xF,
            _ => return Err(BusFault),
        }
        self.schedule();
        Ok(())
    }

    pub fn read_watchdog(&self, offset: u32) -> Result<u32, BusFault> {
        let dog = &self.watchdog;
        Ok(match offset {
            0x00 => dog.control,
            // `REASON`: a power-on reset.
            0x08 => 0,
            0x0C..0x2C => dog.scratch[(offset as usize - 0x0C) / 4],
            0x2C => dog.tick | if dog.period().is_some() { TICK_RUNNING } else { 0 },
            _ => return Err(BusFault),
        })
    }

    pub fn write_watchdog(&mut self, offset: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        match offset {
            0x00 => self.watchdog.control = value & 0x47FF_FFFF,
            0x04 => self.watchdog.load = value & 0x00FF_FFFF,
            0x0C..0x2C => self.watchdog.scratch[(offset as usize - 0x0C) / 4] = value,
            0x2C => {
                self.rebase(cycle);
                self.watchdog.tick = value & 0x3FF;
                self.schedule();
            }
            _ => return Err(BusFault),
        }
        Ok(())
    }
}
