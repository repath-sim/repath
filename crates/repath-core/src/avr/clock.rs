//! Cycles against time. CLKPR divides the clock while the program runs, so the
//! two are not a fixed ratio: the chip counts its cycles, and this says when
//! each one is.

/// The divider from a cycle and an instant on.
#[derive(Debug, Clone, Copy)]
struct Stretch {
    divider: u16,
    cycle: u64,
    time: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct Clock {
    /// What feeds the prescaler, in Hz.
    source: f64,
    /// The divider a reset leaves, which the CKDIV8 fuse sets.
    fused: u16,
    now: Stretch,
    /// The one before, for what happened ahead of a change and is read after
    /// it. One is enough: a change ends the run it happens in.
    before: Stretch,
}

impl Clock {
    /// `source` divided by `fused`, from the first cycle on.
    pub fn new(source: f64, fused: u16) -> Self {
        let start = Stretch { divider: fused, cycle: 0, time: 0.0 };
        Self { source, fused, now: start, before: start }
    }

    /// The clock a reset leaves the CPU at, in Hz.
    pub fn reset_hz(&self) -> f64 {
        self.source / f64::from(self.fused)
    }

    /// Back to the fused divider at `cycle`, as a reset puts it.
    pub fn reset(&mut self, cycle: u64) {
        self.divide(self.fused, cycle);
    }

    /// The CPU's clock, in Hz.
    pub fn hz(&self) -> f64 {
        self.source / f64::from(self.now.divider)
    }

    /// Divide the source by `divider` from `cycle` on.
    pub fn divide(&mut self, divider: u16, cycle: u64) {
        if divider == self.now.divider {
            return;
        }
        let time = self.time_of(cycle);
        self.before = self.now;
        self.now = Stretch { divider, cycle, time };
    }

    pub fn time_of(&self, cycle: u64) -> f64 {
        let s = if cycle >= self.now.cycle { self.now } else { self.before };
        s.time + (cycle as f64 - s.cycle as f64) * f64::from(s.divider) / self.source
    }

    /// The cycle an instant falls in. A wake-up meant for cycle n arrives as
    /// its time give or take a rounding error, so an instant within a hair of a
    /// boundary counts as on it.
    pub fn cycle_at(&self, time: f64) -> u64 {
        let s = if time >= self.now.time { self.now } else { self.before };
        let x = s.cycle as f64 + (time - s.time) * self.source / f64::from(s.divider);
        let slack = (x.abs() * 1e-12).max(1e-6);
        (x + slack).floor().max(0.0) as u64
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Left alone, a cycle is at the very instant it was before there was a
    /// prescaler to divide it, fused or not.
    #[test]
    fn a_clock_nobody_divides_is_a_fixed_ratio_to_the_bit() {
        for (clock, hz) in [(Clock::new(16e6, 1), 16e6), (Clock::new(8e6, 8), 1e6)] {
            for cycle in [1, 3, 12_345, 987_654_321] {
                assert_eq!(clock.time_of(cycle), cycle as f64 / hz);
                assert_eq!(clock.cycle_at(cycle as f64 / hz), cycle);
            }
        }
    }

    #[test]
    fn a_divided_clock_takes_longer_from_where_it_was_divided() {
        let mut clock = Clock::new(16e6, 1);
        clock.divide(8, 16_000);
        assert_eq!(clock.hz(), 2e6);
        for (cycle, time) in [(8_000, 0.5e-3), (16_000, 1e-3), (18_000, 2e-3)] {
            assert!((clock.time_of(cycle) - time).abs() < 1e-12, "{cycle}");
            assert_eq!(clock.cycle_at(time), cycle);
        }
        clock.divide(1, 18_000);
        assert!((clock.time_of(34_000) - 3e-3).abs() < 1e-12);
        assert_eq!(clock.cycle_at(1.5e-3), 17_000);
    }
}
