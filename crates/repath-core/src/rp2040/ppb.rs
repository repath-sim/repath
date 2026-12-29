//! What sits on a core's private peripheral bus: the NVIC, SysTick and the
//! system control block, as the ARMv6-M Architecture Reference Manual has them
//! and with the two priority bits of the RP2040.

use super::memory::BusFault;

pub const HARD_FAULT: u32 = 3;
pub const SVCALL: u32 = 11;
pub const PENDSV: u32 = 14;
pub const SYSTICK: u32 = 15;
/// The exception number of interrupt 0.
pub const IRQ0: u32 = 16;
/// The priority of a thread: below every exception.
const THREAD: i32 = 256;

/// SysTick's reference clock is the 1 MHz tick of the watchdog.
const CYCLES_PER_REFERENCE_TICK: u64 = 125;

const PRIORITY_BITS: u32 = 0xC0C0_C0C0;

#[derive(Debug, Clone)]
pub struct Ppb {
    /// Exceptions waiting and being handled, a bit for each exception number.
    pending: u64,
    active: u64,
    /// `NVIC_ISER`, a bit for each interrupt.
    enabled: u32,
    /// The level of each interrupt line of the chip's peripherals.
    lines: u32,
    /// `NVIC_IPR0` to `7`, then `SHPR2` and `SHPR3`.
    priorities: [u32; 8],
    system_priorities: [u32; 2],
    vectors: u32,
    /// `SCR`: `SLEEPONEXIT` and `SEVONPEND`.
    control: u32,
    /// Something became pending with `SEVONPEND` set, and the core has not
    /// been told.
    event: bool,
    tick: SysTick,
}

#[derive(Debug, Clone, Default)]
struct SysTick {
    /// `CSR`'s `ENABLE`, `TICKINT` and `CLKSOURCE`.
    control: u32,
    count_flag: bool,
    reload: u32,
    /// The count while it is stopped.
    frozen: u32,
    /// The cycle the count next reaches 0, while it runs.
    zero_at: u64,
}

const ENABLE: u32 = 1;
const TICKINT: u32 = 2;
const CLKSOURCE: u32 = 4;

impl SysTick {
    fn cycles_per_tick(&self) -> u64 {
        if self.control & CLKSOURCE != 0 { 1 } else { CYCLES_PER_REFERENCE_TICK }
    }

    fn running(&self) -> bool {
        self.control & ENABLE != 0 && self.zero_at != u64::MAX
    }

    fn count(&self, cycle: u64) -> u32 {
        if !self.running() {
            return self.frozen;
        }
        let left = self.zero_at.saturating_sub(cycle);
        let ticks = left.div_ceil(self.cycles_per_tick());
        // Just past a zero the next one is a whole period and a tick away, and
        // the count in that tick is still 0.
        if ticks == u64::from(self.reload) + 1 { 0 } else { ticks as u32 }
    }

    /// Count on from `count`: from 0 the first tick loads the reload value.
    fn start(&mut self, cycle: u64, count: u32) {
        let ticks = if count != 0 {
            u64::from(count)
        } else if self.reload != 0 {
            u64::from(self.reload) + 1
        } else {
            self.zero_at = u64::MAX;
            self.frozen = 0;
            return;
        };
        self.zero_at = cycle + ticks * self.cycles_per_tick();
    }
}

impl Ppb {
    pub fn new(vectors: u32) -> Self {
        Self {
            pending: 0,
            active: 0,
            enabled: 0,
            lines: 0,
            priorities: [0; 8],
            system_priorities: [0; 2],
            vectors,
            control: 0,
            event: false,
            tick: SysTick { zero_at: u64::MAX, ..SysTick::default() },
        }
    }

    pub fn vectors(&self) -> u32 {
        self.vectors
    }

    pub fn sleeps_on_exit(&self) -> bool {
        self.control & 0x02 != 0
    }

    /// Whether an event is due for something that became pending, with
    /// `SEVONPEND` set. Once for each.
    #[inline]
    pub fn take_event(&mut self) -> bool {
        std::mem::take(&mut self.event)
    }

    /// The next cycle at which something here happens on its own.
    pub fn next_event(&self) -> u64 {
        if self.tick.control & ENABLE != 0 { self.tick.zero_at } else { u64::MAX }
    }

    /// Do what is due by `cycle`.
    pub fn advance(&mut self, cycle: u64) {
        while self.next_event() <= cycle {
            self.tick.count_flag = true;
            if self.tick.control & TICKINT != 0 {
                self.pend(SYSTICK);
            }
            let at = self.tick.zero_at;
            self.tick.start(at, 0);
        }
    }

    pub fn pend(&mut self, number: u32) {
        self.pend_all(1 << number);
    }

    /// Pend a bit's worth of exceptions. With `SEVONPEND`, one that was neither
    /// pending nor being handled is an event, enabled or not.
    fn pend_all(&mut self, exceptions: u64) {
        if self.control & 0x10 != 0 && exceptions & !self.pending & !self.active != 0 {
            self.event = true;
        }
        self.pending |= exceptions;
    }

    /// Set the level of interrupt `irq`'s line. A line that is high pends it,
    /// and pends it again when its handler returns.
    pub fn set_line(&mut self, irq: u32, high: bool) {
        if high {
            if self.lines & 1 << irq == 0 {
                self.pend(IRQ0 + irq);
            }
            self.lines |= 1 << irq;
        } else {
            self.lines &= !(1 << irq);
        }
    }

    fn priority(&self, number: u32) -> i32 {
        let byte = |word: u32, at: u32| (word >> (at * 8) & 0xC0) as i32;
        match number {
            2 => -2,
            HARD_FAULT => -1,
            SVCALL => byte(self.system_priorities[0], 3),
            PENDSV => byte(self.system_priorities[1], 2),
            SYSTICK => byte(self.system_priorities[1], 3),
            _ => {
                let irq = number - IRQ0;
                byte(self.priorities[(irq / 4) as usize], irq % 4)
            }
        }
    }

    /// The priority of what is running: that of the most urgent exception being
    /// handled, raised to 0 by `PRIMASK`.
    pub fn execution_priority(&self, masked: bool) -> i32 {
        let mut priority = if masked { 0 } else { THREAD };
        let mut left = self.active;
        while left != 0 {
            let number = left.trailing_zeros();
            priority = priority.min(self.priority(number));
            left &= left - 1;
        }
        priority
    }

    /// Whether anything waits that the NVIC would pass on: cheap, to be asked
    /// after every instruction.
    #[inline]
    pub fn waiting(&self) -> bool {
        self.pending & (u64::from(self.enabled) << IRQ0 | 0xFFFF) != 0
    }

    /// The most urgent exception waiting and enabled, the lowest number first.
    fn most_urgent(&self) -> Option<u32> {
        let mut left = self.pending & (u64::from(self.enabled) << IRQ0 | 0xFFFF);
        let mut best: Option<(i32, u32)> = None;
        while left != 0 {
            let number = left.trailing_zeros();
            let priority = self.priority(number);
            if best.is_none_or(|(p, _)| priority < p) {
                best = Some((priority, number));
            }
            left &= left - 1;
        }
        best.map(|(_, number)| number)
    }

    /// The exception to take now, if one is urgent enough.
    pub fn preempting(&self, masked: bool) -> Option<u32> {
        self.most_urgent().filter(|&n| self.priority(n) < self.execution_priority(masked))
    }

    /// Whether `number` would be taken at once by a core not masking it.
    pub fn can_take(&self, number: u32, masked: bool) -> bool {
        self.priority(number) < self.execution_priority(masked)
    }

    pub fn entered(&mut self, number: u32) {
        self.pending &= !(1 << number);
        self.active |= 1 << number;
    }

    pub fn returned(&mut self, number: u32) {
        self.active &= !(1 << number);
        if number >= IRQ0 && self.lines & 1 << (number - IRQ0) != 0 {
            self.pend(number);
        }
    }

    /// The word at `address`, at `cycle`. `running` is the exception the core is
    /// handling.
    pub fn read(&mut self, address: u32, cycle: u64, running: u32) -> Result<u32, BusFault> {
        self.advance(cycle);
        Ok(match address {
            0xE000_E010 => {
                let flag = u32::from(std::mem::take(&mut self.tick.count_flag));
                self.tick.control | flag << 16
            }
            0xE000_E014 => self.tick.reload,
            0xE000_E018 => self.tick.count(cycle),
            0xE000_E01C => 0,
            0xE000_E100 | 0xE000_E180 => self.enabled,
            0xE000_E200 | 0xE000_E280 => (self.pending >> IRQ0) as u32,
            0xE000_E400..=0xE000_E41C => self.priorities[(address as usize - 0xE000_E400) / 4],
            // CPUID: a Cortex-M0+ r0p1.
            0xE000_ED00 => 0x410C_C601,
            0xE000_ED04 => {
                let waiting = self.most_urgent().unwrap_or(0);
                let bit = |number: u32, at: u32| ((self.pending >> number & 1) as u32) << at;
                running
                    | waiting << 12
                    | u32::from(self.pending >> IRQ0 != 0) << 22
                    | bit(SYSTICK, 26)
                    | bit(PENDSV, 28)
                    | bit(2, 31)
            }
            0xE000_ED08 => self.vectors,
            0xE000_ED0C => 0xFA05_0000,
            0xE000_ED10 => self.control,
            0xE000_ED14 => 0x208,
            0xE000_ED1C => self.system_priorities[0],
            0xE000_ED20 => self.system_priorities[1],
            0xE000_ED24 => 0,
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, address: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        self.advance(cycle);
        match address {
            0xE000_E010 => {
                let count = self.tick.count(cycle);
                let was_running = self.tick.control & ENABLE != 0;
                self.tick.frozen = count;
                self.tick.control = value & (ENABLE | TICKINT | CLKSOURCE);
                if value & ENABLE == 0 {
                    self.tick.zero_at = u64::MAX;
                } else if !was_running || self.tick.zero_at != u64::MAX {
                    self.tick.start(cycle, count);
                }
            }
            0xE000_E014 => {
                self.tick.reload = value & 0x00FF_FFFF;
                // A count that had stopped at 0 for want of a reload value starts.
                if self.tick.control & ENABLE != 0 && self.tick.zero_at == u64::MAX {
                    self.tick.start(cycle, 0);
                }
            }
            0xE000_E018 => {
                self.tick.count_flag = false;
                self.tick.frozen = 0;
                if self.tick.control & ENABLE != 0 {
                    self.tick.start(cycle, 0);
                }
            }
            0xE000_E100 => self.enabled |= value,
            0xE000_E180 => self.enabled &= !value,
            0xE000_E200 => self.pend_all(u64::from(value) << IRQ0),
            // A line that is still high pends its interrupt again at once, unless
            // its handler is running: then when it returns.
            0xE000_E280 => {
                self.pending &= !(u64::from(value) << IRQ0);
                self.pending |= u64::from(self.lines) << IRQ0 & !self.active;
            }
            0xE000_E400..=0xE000_E41C => {
                self.priorities[(address as usize - 0xE000_E400) / 4] = value & PRIORITY_BITS;
            }
            0xE000_ED04 => {
                if value & 1 << 31 != 0 {
                    self.pend(2);
                }
                for (number, set) in [(PENDSV, 28), (SYSTICK, 26)] {
                    if value & 1 << set != 0 {
                        self.pend(number);
                    }
                    if value & 1 << (set - 1) != 0 {
                        self.pending &= !(1 << number);
                    }
                }
            }
            0xE000_ED08 => self.vectors = value & 0xFFFF_FF00,
            0xE000_ED10 => self.control = value & 0x16,
            0xE000_ED1C => self.system_priorities[0] = value & 0xC000_0000,
            0xE000_ED20 => self.system_priorities[1] = value & 0xC0C0_0000,
            0xE000_ED14 | 0xE000_ED24 => {}
            _ => return Err(BusFault),
        }
        Ok(())
    }
}
