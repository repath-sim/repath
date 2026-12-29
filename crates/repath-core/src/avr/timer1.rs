//! An ATtiny85's Timer/Counter1 (Atmel-2586, chapters 12 and 14): 8 bits, a
//! prescaler of its own up to 16384, clocked by the CPU's clock or by the PLL,
//! two PWM channels with complementary outputs and a dead time each.
//!
//! It is nothing like the other timers, so it is its own. Its time is counted in
//! edges of its source clock — the CPU's, or the PLL's, several to a CPU cycle —
//! and it is brought up to a CPU cycle when somebody looks. What a pin does
//! between two cycles is seen at the second: a PWM clocked by the PLL has its
//! edges moved to the next CPU cycle.
//!
//! As in `timer.rs`, a flag goes up on the timer clock that moves the counter
//! off the matching value. The synchronisers' delays of a cycle or two are not
//! modelled.

// Bits of TIFR and TIMSK.
pub const OCF1A: u8 = 1 << 6;
pub const OCF1B: u8 = 1 << 5;
pub const TOV1: u8 = 1 << 2;
pub const FLAGS: u8 = OCF1A | OCF1B | TOV1;

// TCCR1's own bits.
const CTC1: u8 = 1 << 7;
/// PWM1A in TCCR1, PWM1B in GTCCR.
const PWM: u8 = 1 << 6;

// PLLCSR's.
const LSM: u8 = 1 << 7;
const PCKE: u8 = 1 << 2;
const PLLE: u8 = 1 << 1;
const PLOCK: u8 = 1 << 0;

/// Seconds the PLL takes to lock.
const LOCK: f64 = 100e-6;

/// The pins of each channel, the output and its complement: OC1A on PB1 and
/// its inverse on PB0, OC1B on PB4 and on PB3.
const PINS: [(u8, u8); 2] = [(1, 0), (4, 3)];

#[derive(Debug, Clone)]
pub struct Timer1 {
    tccr1: u8,
    /// PWM1B and COM1B, of GTCCR.
    control_b: u8,
    count: u8,
    /// OCR1A and OCR1B in force, and as last written: the PWM modes take them
    /// over as the counter wraps.
    ocr: [u8; 2],
    written: [u8; 2],
    /// OCR1C, the top.
    top: u8,
    flags: u8,
    mask: u8,
    /// What compare matches outside PWM have left on OC1A and OC1B.
    latch: [bool; 2],
    /// A write to TCNT1 blocks a compare match on the next timer clock.
    blocked: bool,
    /// DTPS1, DT1A and DT1B.
    dead_prescaler: u8,
    dead: [u8; 2],
    /// The source clock edge up to which each output is held low: OC1A, its
    /// inverse, OC1B and its inverse.
    held: [u64; 4],
    pll: u8,
    /// The CPU cycle the PLL is locked from.
    locked_at: u64,
    /// The CPU's clock and the PLL's, in Hz.
    cpu: u64,
    pck: u64,
    /// The CPU cycle its clock was last changed at, and the PLL edges by then.
    base: (u64, u64),
    /// The source edge brought up to, and the one of the next timer clock.
    now: u64,
    next: u64,
}

impl Timer1 {
    pub fn new(frequency: f64, cycle: u64) -> Self {
        let cpu = (frequency.round() as u64).max(1);
        // A chip at 16 MHz or 16.5 is taken to run on its PLL, a quarter of
        // it: the only way to have either without a crystal. Its PLL is then
        // on from reset.
        let from_pll = cpu == 16_000_000 || cpu == 16_500_000;
        Self {
            tccr1: 0,
            control_b: 0,
            count: 0,
            ocr: [0; 2],
            written: [0; 2],
            top: 0xFF,
            flags: 0,
            mask: 0,
            latch: [false; 2],
            blocked: false,
            dead_prescaler: 0,
            dead: [0; 2],
            held: [0; 4],
            pll: if from_pll { PLLE } else { 0 },
            locked_at: cycle,
            cpu,
            pck: if cpu == 16_500_000 { 66_000_000 } else { 64_000_000 },
            base: (0, 0),
            now: cycle,
            next: cycle,
        }
    }

    // -----------------------------------------------------------------------
    // Time
    // -----------------------------------------------------------------------

    fn fast(&self) -> Option<u64> {
        let slow = u64::from(self.pll & LSM != 0);
        (self.pll & PCKE != 0).then_some(self.pck >> slow)
    }

    /// Source edges up to and including `cycle`.
    fn edges(&self, cycle: u64) -> u64 {
        match self.fast() {
            Some(hz) => self.pll_edges(cycle, hz),
            None => cycle,
        }
    }

    fn pll_edges(&self, cycle: u64, hz: u64) -> u64 {
        let (from, edges) = self.base;
        let since = u128::from(cycle.saturating_sub(from)) * u128::from(hz) / u128::from(self.cpu);
        edges + since as u64
    }

    /// The first cycle by which there have been `edges`.
    fn cycle_of(&self, edges: u64) -> u64 {
        match self.fast() {
            Some(hz) => {
                let (from, before) = self.base;
                let left = u128::from(edges.saturating_sub(before)) * u128::from(self.cpu);
                from + left.div_ceil(u128::from(hz)) as u64
            }
            None => edges,
        }
    }

    /// The CPU runs at `frequency` from `cycle` on; the PLL goes on as it was.
    pub fn set_clock(&mut self, frequency: f64, cycle: u64) {
        self.sync(cycle);
        let hz = self.fast().unwrap_or(self.pck);
        self.base = (cycle, self.pll_edges(cycle, hz));
        self.cpu = (frequency.round() as u64).max(1);
    }

    /// Source edges to a timer clock, none while stopped.
    fn divider(&self) -> Option<u64> {
        let select = self.tccr1 & 0x0F;
        (select != 0).then(|| 1 << (select - 1))
    }

    /// The first edge after `now` that the prescaler clocks the timer on.
    fn after(&self, divider: u64) -> u64 {
        (self.now / divider + 1) * divider
    }

    /// The clock was stopped from where the timer was last synced to `cycle`:
    /// nothing of that stretch is counted.
    pub fn stand_until(&mut self, cycle: u64) {
        self.now = self.edges(cycle).max(self.now);
        if let Some(divider) = self.divider() {
            self.next = self.next.max(self.after(divider));
        }
    }

    pub fn sync(&mut self, cycle: u64) {
        let to = self.edges(cycle).max(self.now);
        let Some(divider) = self.divider() else {
            self.now = to;
            return;
        };
        let mut ticked = 0;
        while self.next <= to {
            // Two periods on, everything a period does has been done and the
            // rest only repeats it: all but one of those left are skipped.
            if ticked == 512 {
                let period = u64::from(self.wraps_at()) + 1;
                let periods = (to - self.next) / divider / period;
                // An even number, to leave a latch that toggles as it was.
                self.next += (periods.saturating_sub(1) & !1) * period * divider;
                ticked = 0;
            }
            self.tick(self.next);
            self.next += divider;
            ticked += 1;
        }
        self.now = to;
    }

    // -----------------------------------------------------------------------
    // Counting
    // -----------------------------------------------------------------------

    fn pwm(&self, channel: usize) -> bool {
        [self.tccr1, self.control_b][channel] & PWM != 0
    }

    fn compare_output(&self, channel: usize) -> u8 {
        ([self.tccr1, self.control_b][channel] >> 4) & 3
    }

    /// Whether a match with OCR1C clears the counter.
    fn clears(&self) -> bool {
        self.tccr1 & CTC1 != 0 || self.pwm(0) || self.pwm(1)
    }

    /// The value the counter goes back to zero from, as it stands.
    fn wraps_at(&self) -> u8 {
        if self.clears() && self.count <= self.top { self.top } else { 0xFF }
    }

    /// OC1x of a PWM channel, before its dead time. At 0 it stays low and at
    /// OCR1C high; COM1x = 3 inverts it.
    fn signal(&self, channel: usize) -> bool {
        let ocr = self.ocr[channel];
        let high = ocr != 0 && (ocr >= self.top || self.count <= ocr);
        high != (self.compare_output(channel) == 3)
    }

    fn tick(&mut self, edge: u64) {
        let before = [self.signal(0), self.signal(1)];
        let value = self.count;
        if !std::mem::take(&mut self.blocked) {
            for (channel, flag) in [OCF1A, OCF1B].into_iter().enumerate() {
                if value != self.ocr[channel] {
                    continue;
                }
                self.flags |= flag;
                if !self.pwm(channel) {
                    self.act(channel);
                }
            }
        }
        if value == self.wraps_at() {
            self.count = 0;
            let pwm = self.pwm(0) || self.pwm(1);
            // An overflow is from 0xFF, and in PWM from OCR1C too.
            if value == 0xFF || pwm {
                self.flags |= TOV1;
            }
            for channel in 0..2 {
                if self.pwm(channel) {
                    self.ocr[channel] = self.written[channel];
                }
            }
        } else {
            self.count = value.wrapping_add(1);
        }
        for (channel, was) in before.into_iter().enumerate() {
            let now = self.signal(channel);
            if self.pwm(channel) && now != was {
                // The dead time holds back whichever of the pair now rises.
                let side = usize::from(!now);
                let nibble = if now { self.dead[channel] >> 4 } else { self.dead[channel] & 0x0F };
                let clocks = u64::from(nibble) << self.dead_prescaler;
                self.held[2 * channel + side] = edge + clocks;
            }
        }
    }

    /// What COM1x does to its latch on a match, outside PWM.
    fn act(&mut self, channel: usize) {
        match self.compare_output(channel) {
            1 => self.latch[channel] = !self.latch[channel],
            2 => self.latch[channel] = false,
            3 => self.latch[channel] = true,
            _ => {}
        }
    }

    // -----------------------------------------------------------------------
    // Pins and events
    // -----------------------------------------------------------------------

    /// The pins of port B it has taken over, and their levels.
    pub fn pins(&self) -> (u8, u8) {
        let (mut taken, mut level) = (0, 0);
        let mut put = |pin: u8, high: bool| {
            taken |= 1 << pin;
            level |= u8::from(high) << pin;
        };
        for (channel, &(pin, inverse)) in PINS.iter().enumerate() {
            let mode = self.compare_output(channel);
            if mode == 0 {
                continue;
            }
            if !self.pwm(channel) {
                put(pin, self.latch[channel]);
                continue;
            }
            let signal = self.signal(channel);
            put(pin, signal && self.now >= self.held[2 * channel]);
            if mode == 1 {
                put(inverse, !signal && self.now >= self.held[2 * channel + 1]);
            }
        }
        (taken, level)
    }

    /// The next cycle at which it raises a flag somebody waits for or moves a
    /// pin.
    pub fn next_event(&self) -> u64 {
        // A dead time running out is clocked by the source, counting or not.
        let held = (0..4)
            .filter(|&k| self.held[k] > self.now && self.compare_output(k / 2) != 0)
            .map(|k| self.held[k])
            .min();
        let counted = self.divider().and_then(|divider| {
            let wraps = self.wraps_at();
            // Clocks until the one that moves the counter off `value`.
            let until = |value: u8| {
                if value >= self.count {
                    u64::from(value - self.count)
                } else {
                    u64::from(wraps - self.count) + 1 + u64::from(value)
                }
            };
            let waited = self.mask & !self.flags;
            let connected = (0..2).any(|channel| self.compare_output(channel) != 0);
            let compares = [OCF1A, OCF1B]
                .into_iter()
                .enumerate()
                .filter(|&(channel, flag)| waited & flag != 0 || self.compare_output(channel) != 0)
                .map(|(channel, _)| self.ocr[channel])
                // Above where it wraps a value is never reached.
                .filter(|&value| value <= wraps)
                .map(until)
                .min();
            let wrap = (waited & TOV1 != 0 || connected).then(|| until(wraps));
            compares.into_iter().chain(wrap).min().map(|clocks| self.next + clocks * divider)
        });
        held.into_iter().chain(counted).min().map_or(u64::MAX, |edge| self.cycle_of(edge))
    }

    // -----------------------------------------------------------------------
    // Registers: the machine has synced it to the cycle of the access.
    // -----------------------------------------------------------------------

    pub fn control(&self) -> u8 {
        self.tccr1
    }

    pub fn set_control(&mut self, v: u8) {
        let before = self.divider();
        self.tccr1 = v;
        if let Some(divider) = self.divider()
            && before != Some(divider)
        {
            self.next = self.after(divider);
        }
    }

    /// PWM1B and COM1B, then the strobes: FOC1B and FOC1A force a match on a
    /// channel not in PWM, and PSR1 restarts the prescaler.
    pub fn set_general_control(&mut self, v: u8) {
        self.control_b = v & 0x70;
        for (channel, strobe) in [(0, 0x04), (1, 0x08)] {
            if v & strobe != 0 && !self.pwm(channel) {
                self.act(channel);
            }
        }
        if v & 0x02 != 0
            && let Some(divider) = self.divider()
        {
            // The prescaler's own edges are counted from the source's, so a
            // reset is as long as the source to its next clock.
            self.next = self.now + divider;
        }
    }

    pub fn general_control(&self) -> u8 {
        self.control_b
    }

    pub fn count(&self) -> u8 {
        self.count
    }

    pub fn set_count(&mut self, v: u8) {
        self.count = v;
        self.blocked = true;
    }

    /// OCR1A or OCR1B, which read as last written.
    pub fn compare(&self, channel: usize) -> u8 {
        self.written[channel]
    }

    pub fn set_compare(&mut self, channel: usize, v: u8) {
        self.written[channel] = v;
        if !self.pwm(channel) {
            self.ocr[channel] = v;
        }
    }

    pub fn top(&self) -> u8 {
        self.top
    }

    pub fn set_top(&mut self, v: u8) {
        self.top = v;
    }

    pub fn flags(&self) -> u8 {
        self.flags
    }

    pub fn clear_flags(&mut self, v: u8) {
        self.flags &= !v;
    }

    pub fn mask(&self) -> u8 {
        self.mask
    }

    pub fn set_mask(&mut self, v: u8) {
        self.mask = v & FLAGS;
    }

    pub fn pending(&self) -> u8 {
        self.flags & self.mask
    }

    pub fn set_dead_prescaler(&mut self, v: u8) {
        self.dead_prescaler = v & 0x03;
    }

    /// DT1A and DT1B.
    pub fn set_dead_time(&mut self, channel: usize, v: u8) {
        self.dead[channel] = v;
    }

    pub fn pll(&self, cycle: u64) -> u8 {
        let locked = self.pll & PLLE != 0 && cycle >= self.locked_at;
        self.pll | if locked { PLOCK } else { 0 }
    }

    /// PLLCSR, written at `cycle`. PCKE is taken only with the PLL already on.
    pub fn set_pll(&mut self, v: u8, cycle: u64) {
        let was_on = self.pll & PLLE != 0;
        let before = self.fast();
        self.pll = v & (LSM | PLLE) | if was_on { v & PCKE } else { 0 };
        if v & PLLE == 0 {
            self.pll &= !PCKE;
        } else if !was_on {
            self.locked_at = cycle + (self.cpu as f64 * LOCK).ceil() as u64;
        }
        if self.fast() != before {
            // Another source: its edges are numbered on their own.
            self.now = self.edges(cycle);
            self.held = [0; 4];
            if let Some(divider) = self.divider() {
                self.next = self.after(divider);
            }
        }
    }
}
