//! The PWM (data sheet 4.5): eight slices, each a counter and two outputs, A on
//! an even pin and B on the odd one after it.
//!
//! A counter is not stepped: where it is follows from when its period began.
//! Only what someone can see is scheduled, an edge on a pin given to the PWM or
//! a wrap that interrupts.

use super::memory::BusFault;

const SLICES: usize = 8;
/// `CSR`: `EN`, `PH_CORRECT`, `A_INV`, `B_INV`, `DIVMODE`, `PH_RET`, `PH_ADV`.
const EN: u32 = 1 << 0;
const PHASE_CORRECT: u32 = 1 << 1;
const A_INVERTED: u32 = 1 << 2;
const DIVMODE: u32 = 3 << 4;
const PH_RET: u32 = 1 << 6;
const PH_ADV: u32 = 1 << 7;

/// Times here are in sixteenths of a core cycle, which is what `DIV` counts in.
const SIXTEENTHS: u64 = 16;

#[derive(Debug, Clone, Copy)]
struct Slice {
    control: u32,
    divider: u32,
    /// `CC` and `TOP` as written, and as counted with: they change at a wrap.
    compare: u32,
    top: u32,
    level: u32,
    wrap: u32,
    /// When tick 0 of the period under way was.
    origin: u64,
    /// The count while stopped.
    stopped_at: u32,
}

impl Default for Slice {
    fn default() -> Self {
        Self {
            control: 0,
            divider: 0x10,
            compare: 0,
            top: 0xFFFF,
            level: 0,
            wrap: 0xFFFF,
            origin: 0,
            stopped_at: 0,
        }
    }
}

impl Slice {
    fn running(&self) -> bool {
        self.control & EN != 0
    }

    fn phase_correct(&self) -> bool {
        self.control & PHASE_CORRECT != 0
    }

    /// Sixteenths of a cycle for each tick.
    fn tick(&self) -> u64 {
        let divider = u64::from(self.divider);
        // An integer part of 0 divides by 256.
        if divider >> 4 == 0 { divider + (256 << 4) } else { divider }
    }

    /// Ticks in a period.
    fn period(&self) -> u64 {
        let up = u64::from(self.wrap) + 1;
        if self.phase_correct() { 2 * up } else { up }
    }

    fn latch(&mut self) {
        self.level = self.compare;
        self.wrap = self.top;
    }

    /// Bring the period under way up to `time`, and say whether it wrapped.
    fn sync(&mut self, time: u64) -> bool {
        let first = self.period() * self.tick();
        if !self.running() || time < self.origin + first {
            return false;
        }
        self.latch();
        let length = self.period() * self.tick();
        let after = self.origin + first;
        self.origin = after + (time - after) / length * length;
        true
    }

    /// Ticks into the period at `time`, which it is synced to.
    fn position(&self, time: u64) -> u64 {
        if self.running() {
            time.saturating_sub(self.origin) / self.tick()
        } else {
            self.stopped_at.into()
        }
    }

    fn count(&self, position: u64) -> u32 {
        let top = u64::from(self.wrap);
        // Phase correct counts up and then back down.
        let count =
            if position > top && self.phase_correct() { 2 * top + 1 - position } else { position };
        count as u32
    }

    /// The level of output A, 0, or of B, 1.
    fn output(&self, channel: u32, position: u64) -> bool {
        let level = self.level >> (16 * channel) & 0xFFFF;
        let inverted = self.control & A_INVERTED << channel != 0;
        (self.count(position) < level) != inverted
    }

    /// Whether channel `channel` changes within a period.
    fn switches(&self, channel: u32) -> bool {
        let level = self.level >> (16 * channel) & 0xFFFF;
        level != 0 && level <= self.wrap
    }

    /// The next time after `time` that something seen may happen: an edge on a
    /// channel of `channels`, a wrap that `interrupts`, or new values for them.
    fn next(&self, time: u64, channels: u32, interrupts: bool) -> Option<u64> {
        if !self.running() {
            return None;
        }
        let seen = |channel: u32| channels >> channel & 1 != 0;
        let changes = channels != 0 && (self.level != self.compare || self.wrap != self.top);
        let edges = (0..2).any(|channel| seen(channel) && self.switches(channel));
        if !(edges || changes || interrupts) {
            return None;
        }
        let (period, position) = (self.period(), self.position(time));
        let mut next = period;
        for channel in (0..2).filter(|&c| seen(c) && self.switches(c)) {
            let level = u64::from(self.level >> (16 * channel) & 0xFFFF);
            let down = self.phase_correct().then(|| period - level);
            for edge in [Some(level), down].into_iter().flatten() {
                if edge > position {
                    next = next.min(edge);
                }
            }
        }
        Some(self.origin + next * self.tick())
    }

    /// Count on from `position` as of `time`.
    fn place(&mut self, position: u64, time: u64) {
        self.origin = time.saturating_sub(position * self.tick());
    }
}

#[derive(Debug, Clone)]
pub struct Pwm {
    slices: [Slice; SLICES],
    raised: u32,
    enabled: u32,
    forced: u32,
    /// The pins given to the PWM.
    pins: u32,
    /// The cycle something seen is next due at, `u64::MAX` for never.
    due: u64,
}

impl Default for Pwm {
    fn default() -> Self {
        Self {
            slices: [Slice::default(); SLICES],
            raised: 0,
            enabled: 0,
            forced: 0,
            pins: 0,
            due: u64::MAX,
        }
    }
}

impl Pwm {
    #[inline]
    pub fn next_event(&self) -> u64 {
        self.due
    }

    /// The channels of slice `n` that are on a pin, a bit for each.
    fn channels(&self, n: usize) -> u32 {
        // Pins 0 to 15 and again from 16.
        let pins = self.pins >> (2 * n) | self.pins >> (2 * n + 16);
        pins & 3
    }

    fn schedule(&mut self, cycle: u64) {
        let time = cycle * SIXTEENTHS;
        let next = (0..SLICES).filter_map(|n| {
            let interrupts = (self.enabled & !self.raised) >> n & 1 != 0;
            self.slices[n].next(time, self.channels(n), interrupts)
        });
        self.due = next.min().map_or(u64::MAX, |time| time.div_ceil(SIXTEENTHS).max(cycle + 1));
    }

    /// Bring every slice up to `cycle`.
    pub fn sync(&mut self, cycle: u64) {
        for (n, slice) in self.slices.iter_mut().enumerate() {
            if slice.sync(cycle * SIXTEENTHS) {
                self.raised |= 1 << n;
            }
        }
        self.schedule(cycle);
    }

    /// Give the pins of `pins` to the PWM, as of `cycle`.
    pub fn connect(&mut self, pins: u32, cycle: u64) {
        if self.pins != pins {
            self.pins = pins;
            self.sync(cycle);
        }
    }

    /// The level of each pin's channel at `cycle`, which it is synced to.
    pub fn levels(&self, cycle: u64) -> u32 {
        let mut pins = self.pins;
        let mut levels = 0;
        while pins != 0 {
            let pin = pins.trailing_zeros();
            let slice = &self.slices[(pin >> 1) as usize % SLICES];
            let position = slice.position(cycle * SIXTEENTHS);
            levels |= u32::from(slice.output(pin & 1, position)) << pin;
            pins &= pins - 1;
        }
        levels
    }

    pub fn interrupting(&self) -> bool {
        self.status() != 0
    }

    /// `INTS`.
    fn status(&self) -> u32 {
        self.raised & self.enabled | self.forced
    }

    /// Read a register as of `cycle`. It works on copies of the slices: a
    /// read must not take an edge that is still to be put on the pins.
    pub fn read(&self, offset: u32, cycle: u64) -> Result<u32, BusFault> {
        let time = cycle * SIXTEENTHS;
        let mut raised = self.raised;
        let mut slices = self.slices;
        for (n, slice) in slices.iter_mut().enumerate() {
            raised |= u32::from(slice.sync(time)) << n;
        }
        let slice = &slices[(offset as usize / 0x14) % SLICES];
        Ok(match offset {
            0x00..0xA0 => match offset % 0x14 {
                0x00 => slice.control,
                0x04 => slice.divider,
                0x08 => slice.count(slice.position(time)),
                0x0C => slice.compare,
                _ => slice.top,
            },
            0xA0 => (0..SLICES).fold(0, |bits, n| bits | u32::from(slices[n].running()) << n),
            0xA4 => raised,
            0xA8 => self.enabled,
            0xAC => self.forced,
            0xB0 => raised & self.enabled | self.forced,
            _ => return Err(BusFault),
        })
    }

    pub fn write(&mut self, offset: u32, value: u32, cycle: u64) -> Result<(), BusFault> {
        self.sync(cycle);
        let time = cycle * SIXTEENTHS;
        match offset {
            0x00..0xA0 => {
                let slice = &mut self.slices[offset as usize / 0x14];
                match offset % 0x14 {
                    // Counting the edges of pin B is not simulated.
                    0x00 if value & DIVMODE != 0 => return Err(BusFault),
                    0x00 => {
                        control(slice, value & 0xF, time);
                        if value & PH_ADV != 0 {
                            slice.origin = slice.origin.saturating_sub(slice.tick());
                        }
                        if value & PH_RET != 0 {
                            slice.origin += slice.tick();
                        }
                    }
                    0x04 => {
                        let position = slice.position(time);
                        slice.divider = value & 0xFFF;
                        slice.place(position, time);
                    }
                    0x08 => {
                        slice.stopped_at = value & 0xFFFF;
                        slice.place((value & 0xFFFF).into(), time);
                    }
                    0x0C => slice.compare = value,
                    _ => slice.top = value & 0xFFFF,
                }
                if !slice.running() {
                    slice.latch();
                }
            }
            0xA0 => {
                for (n, slice) in self.slices.iter_mut().enumerate() {
                    let on = value >> n & 1;
                    control(slice, slice.control & !EN | on, time);
                }
            }
            0xA4 => self.raised &= !value,
            0xA8 => self.enabled = value & 0xFF,
            0xAC => self.forced = value & 0xFF,
            _ => return Err(BusFault),
        }
        self.schedule(cycle);
        Ok(())
    }
}

/// Write `CSR`, keeping the count where it is.
fn control(slice: &mut Slice, value: u32, time: u64) {
    let position = slice.position(time);
    let was = slice.running();
    slice.control = value;
    match (was, slice.running()) {
        (false, true) => {
            slice.latch();
            slice.place(position, time);
        }
        (true, false) => slice.stopped_at = position as u32,
        _ => slice.place(position, time),
    }
}
