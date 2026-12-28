//! Where a debugger wants a program stopped, and what it sees there.
//!
//! The engine knows addresses and stack pointers and nothing about source code:
//! which lines there are, and which addresses a step ends at, is worked out by
//! whoever has the program's debug information. See docs/design/debugger.md.

use std::sync::LazyLock;

/// A stack pointer the program is never asked to have.
const NEVER: u16 = u16::MAX;

/// The end of a step: the program is stopped before the first of `targets` it
/// reaches.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Step {
    /// Word addresses, each with the lowest stack pointer to stop there with.
    ///
    /// The stack grows down, so a deeper call of the same function runs the same
    /// addresses with a lower stack pointer: this is what tells the two apart.
    pub targets: Vec<(u32, u16)>,
    /// Stop in an interrupt handler too, if one is run on the way. A handler that
    /// was already running when the step began is not an interruption of it.
    pub interrupts: bool,
}

/// Bits of one byte of the data space that the program is stopped after a
/// change of: a variable in RAM, or a port's `PINx`, `DDRx` or `PORTx`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Watchpoint {
    pub address: u16,
    pub mask: u8,
}

/// The addresses a program is stopped before.
#[derive(Debug, Clone)]
pub(super) struct Traps {
    /// The lowest stack pointer to stop with, for each word of the flash: the
    /// lower of the two below, so that the run loop makes one comparison. Empty
    /// when there is nowhere to stop.
    floors: Box<[u16]>,
    breakpoints: Vec<u32>,
    step: Option<Step>,
    watches: Vec<Watchpoint>,
}

impl Traps {
    /// For a flash of `words`. `None` when there is nothing to stop at, and so
    /// nothing to check.
    pub fn new(
        words: usize,
        breakpoints: Vec<u32>,
        step: Option<Step>,
        watches: Vec<Watchpoint>,
    ) -> Option<Self> {
        if breakpoints.is_empty() && step.is_none() && watches.is_empty() {
            return None;
        }
        let mut floors = vec![NEVER; words].into_boxed_slice();
        let targets = step.iter().flat_map(|s| s.targets.iter().copied());
        for (word, floor) in targets.chain(breakpoints.iter().map(|&word| (word, 0))) {
            if let Some(f) = floors.get_mut(word as usize) {
                *f = (*f).min(floor);
            }
        }
        Some(Self { floors, breakpoints, step, watches })
    }

    /// The addresses of nothing at all, for a run that has to look at each.
    pub fn none() -> &'static Self {
        static NONE: LazyLock<Traps> = LazyLock::new(|| Traps {
            floors: Box::default(),
            breakpoints: Vec::new(),
            step: None,
            watches: Vec::new(),
        });
        &NONE
    }

    pub fn breakpoints(&self) -> &[u32] {
        &self.breakpoints
    }

    pub fn step(&self) -> Option<&Step> {
        self.step.as_ref()
    }

    pub fn watches(&self) -> &[Watchpoint] {
        &self.watches
    }

    /// Whether the program is to be stopped before the instruction at `pc`.
    /// `interrupted` is asked only when that depends on it.
    #[inline]
    pub fn hit(&self, pc: u32, sp: u16, interrupted: impl FnOnce() -> bool) -> bool {
        let floor = self.floors.get(pc as usize).copied().unwrap_or(NEVER);
        if floor == NEVER || sp < floor {
            return false;
        }
        self.breakpoints.contains(&pc)
            || self.step.as_ref().is_some_and(|step| step.interrupts || !interrupted())
    }
}

/// A chip's registers and memory at one instant.
#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot {
    /// Seconds from the start of the run.
    pub time: f64,
    /// Word address of the next instruction.
    pub pc: u32,
    pub sp: u16,
    pub sreg: u8,
    /// The data space as a program reads it: r0 to r31, the I/O registers, RAM.
    pub data: Vec<u8>,
    /// Whether a debugger has the program stopped, rather than looking at it at
    /// an instant another chip was stopped at.
    pub stopped: bool,
    /// What the EEPROM holds.
    pub eeprom: Vec<u8>,
    /// Word address of the instruction before this stop, where the stop is for
    /// a watched byte that changed: the store that did it, or the instruction
    /// that was running when a pin changed.
    pub changed_by: Option<u32>,
}

#[cfg(test)]
mod tests {
    use super::super::asm::*;
    use super::super::chip::{Atmega328p, Chip};
    use super::super::machine::tests::machine;
    use super::super::machine::{Stop, Watch};
    use super::*;

    type Machine = super::super::machine::Machine<Atmega328p>;

    fn traps_at(breakpoints: Vec<u32>, step: Option<Step>) -> Option<Traps> {
        Traps::new(Atmega328p::FLASH_WORDS, breakpoints, step, Vec::new())
    }

    /// `sei`, then nothing but NOPs, with Timer0's overflow interrupt on and its
    /// handler, at word 32, a NOP and a `reti`.
    fn interruptible() -> Machine {
        let mut program = vec![nop(); 40];
        program[0] = sei();
        program[33] = reti();
        let mut m = machine(&program);
        m.write(0x6E, 1);
        m
    }

    fn run(m: &mut Machine, traps: &Option<Traps>) -> (Stop, u32) {
        let stop = m.run_until(30, &Watch::default(), traps.as_ref());
        (stop, m.registers().0)
    }

    #[test]
    fn it_stops_before_the_instruction_and_goes_on_with_it() {
        let mut m = interruptible();
        let traps = traps_at(vec![5, 6], None);
        assert_eq!(run(&mut m, &traps), (Stop::Trap(5), 5));
        // Asked again without being let go, it stays where it is.
        assert_eq!(run(&mut m, &traps), (Stop::Trap(5), 5));
        m.release();
        assert_eq!(run(&mut m, &traps), (Stop::Trap(6), 6));
    }

    #[test]
    fn an_interrupt_ahead_of_the_instruction_does_not_stop_it_there_twice() {
        // Let go with an interrupt waiting: the handler comes first, and then the
        // instruction it was stopped before, which has been stopped at already.
        let mut m = interruptible();
        let traps = traps_at(vec![5, 7], None);
        assert_eq!(run(&mut m, &traps), (Stop::Trap(5), 5));
        m.raise_timer_flags(0, 1);
        m.release();
        // Four cycles to the vector, a NOP, four of `reti`, then words 5 and 6.
        assert_eq!(run(&mut m, &traps), (Stop::Trap(5 + 4 + 1 + 4 + 2), 7));
    }

    #[test]
    fn an_instruction_let_go_with_nowhere_left_to_stop_is_stopped_at_the_next_time() {
        // Word 1 jumps to itself: every pass is at one address with one stack pointer.
        let mut m = machine(&[nop(), rjmp(-1)]);
        let traps = traps_at(vec![1], None);
        assert_eq!(run(&mut m, &traps), (Stop::Trap(1), 1));
        m.release();
        assert_eq!(m.run_until(9, &Watch::default(), None), Stop::Limit);
        assert_eq!(run(&mut m, &traps), (Stop::Trap(9), 1));
    }

    #[test]
    fn a_step_passes_over_a_handler_run_on_the_way_and_a_breakpoint_does_not() {
        let step = |interrupts| Some(Step { targets: vec![(32, 0), (8, 0)], interrupts });
        for (breakpoints, step, pc) in [
            (vec![], step(false), 8),
            (vec![], step(true), 32),
            (vec![32], step(false), 32),
            (vec![32], None, 32),
        ] {
            let mut m = interruptible();
            assert_eq!(run(&mut m, &traps_at(vec![5], None)), (Stop::Trap(5), 5));
            m.raise_timer_flags(0, 1);
            m.release();
            m.begin_step();
            assert_eq!(run(&mut m, &traps_at(breakpoints, step)).1, pc);
        }
    }

    #[test]
    fn a_target_is_not_one_with_the_stack_too_deep() {
        let mut m = interruptible();
        let (_, sp, _) = m.registers();
        let at = |floor| Some(Step { targets: vec![(5, floor)], interrupts: false });
        assert_eq!(run(&mut m, &traps_at(vec![], at(sp + 1))).0, Stop::Limit);
        let mut m = interruptible();
        assert_eq!(run(&mut m, &traps_at(vec![], at(sp))).0, Stop::Trap(5));
    }

    #[test]
    fn a_watch_is_for_the_bits_under_its_mask_and_stops_once_for_a_change() {
        // DDRB, written 0x01 and then 0x03: bit 1 changes at the second write.
        let mut m = machine(&[ldi(16, 1), out(0x04, 16), ldi(16, 3), out(0x04, 16), rjmp(-1)]);
        let watches = vec![Watchpoint { address: 0x24, mask: 0x02 }];
        m.sync_watches(&watches);
        let traps = Traps::new(Atmega328p::FLASH_WORDS, Vec::new(), None, watches);
        assert_eq!(run(&mut m, &traps), (Stop::Trap(4), 4));
        assert_eq!(m.changed_by(), Some(3));
        m.release();
        assert_eq!(run(&mut m, &traps).0, Stop::Limit);
    }

    #[test]
    fn a_run_ahead_depends_on_the_pins_that_are_watched() {
        // Nothing here reads a pin: only the watch makes PD2 matter.
        let mut m = machine(&[rjmp(-1)]);
        m.sync_watches(&[Watchpoint { address: 0x29, mask: 1 << 2 }]);
        m.begin_speculation();
        run(&mut m, &None);
        assert!(m.depends_on_inputs_from(10, 1 << 18));
        assert!(!m.depends_on_inputs_from(10, 1 << 19));
    }

    #[test]
    fn an_int_stored_by_two_sts_is_looked_at_after_the_second() {
        // 0x0101 to 0x0102 changes both bytes of the two at 0x0200, high first.
        let mut program = vec![ldi(16, 1), ldi(17, 2)];
        program.extend(sts(0x0201, 16));
        program.extend(sts(0x0200, 17));
        program.push(rjmp(-1));
        let mut m = machine(&program);
        let watches: Vec<_> =
            [0x0200, 0x0201].iter().map(|&address| Watchpoint { address, mask: 0xFF }).collect();
        m.sync_watches(&watches);
        let traps = Traps::new(Atmega328p::FLASH_WORDS, Vec::new(), None, watches);
        assert!(matches!(run(&mut m, &traps), (Stop::Trap(_), 6)));
        assert_eq!(m.changed_by(), Some(4));
    }

    #[test]
    fn the_eeprom_is_what_was_written_to_it() {
        // EEARL = 5, EEDR = 0x42, EEMPE then EEPE.
        let mut m = machine(&[
            ldi(16, 5),
            out(0x21, 16),
            ldi(16, 0x42),
            out(0x20, 16),
            sbi(0x1F, 2),
            sbi(0x1F, 1),
            rjmp(-1),
        ]);
        run(&mut m, &None);
        let eeprom = m.eeprom();
        assert_eq!(eeprom.len(), 1024);
        assert_eq!((eeprom[4], eeprom[5], eeprom[6]), (0xFF, 0x42, 0xFF));
    }

    #[test]
    fn nothing_to_stop_at_is_nothing_to_check() {
        assert!(traps_at(Vec::new(), None).is_none());
    }
}
