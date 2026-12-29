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

/// One side of a [`Check`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Operand {
    Constant(f64),
    /// A whole number of `size` bytes of the data space, the lowest first.
    Unsigned {
        address: u16,
        size: u8,
    },
    Signed {
        address: u16,
        size: u8,
    },
    /// A `float`, or a `double`, which on an AVR is the same four bytes.
    Float {
        address: u16,
    },
    /// One bit of a byte: a pin.
    Bit {
        address: u16,
        bit: u8,
    },
}

impl Operand {
    fn value(self, byte: &impl Fn(u16) -> u8) -> f64 {
        let whole = |address: u16, size: u8| {
            (0..size.min(4))
                .rev()
                .fold(0u32, |value, k| value << 8 | u32::from(byte(address.wrapping_add(k.into()))))
        };
        match self {
            Self::Constant(n) => n,
            Self::Unsigned { address, size } => f64::from(whole(address, size)),
            Self::Signed { address, size } => {
                let unused = 32 - 8 * u32::from(size.clamp(1, 4));
                f64::from((whole(address, size) << unused) as i32 >> unused)
            }
            Self::Float { address } => f64::from(f32::from_bits(whole(address, 4))),
            Self::Bit { address, bit } => f64::from(byte(address) >> (bit & 7) & 1),
        }
    }

    /// From its kind and two numbers, as the page sends it.
    fn decode(kind: f64, at: f64, of: f64) -> Option<Self> {
        let address = at as u16;
        Some(match kind as u8 {
            0 => Self::Constant(at),
            1 => Self::Unsigned { address, size: of as u8 },
            2 => Self::Signed { address, size: of as u8 },
            3 => Self::Float { address },
            4 => Self::Bit { address, bit: of as u8 },
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Compare {
    Equal,
    NotEqual,
    Less,
    AtMost,
    Greater,
    AtLeast,
}

/// What the breakpoint at the word address `word` stops on. The engine looks
/// itself, so that a line gone through often costs no more than the comparison.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Check {
    pub word: u32,
    pub left: Operand,
    pub compare: Compare,
    pub right: Operand,
}

impl Check {
    /// The numbers one is sent as: the word, the comparison in the order of
    /// [`Compare`], and a kind and two numbers for each side.
    pub const NUMBERS: usize = 8;

    /// Those in a list of such numbers. One that is not understood is left out,
    /// and its breakpoint stops every time.
    pub fn decode_all(numbers: &[f64]) -> Vec<Self> {
        numbers
            .as_chunks::<{ Self::NUMBERS }>()
            .0
            .iter()
            .filter_map(|n| {
                let compare = match n[1] as u8 {
                    0 => Compare::Equal,
                    1 => Compare::NotEqual,
                    2 => Compare::Less,
                    3 => Compare::AtMost,
                    4 => Compare::Greater,
                    5 => Compare::AtLeast,
                    _ => return None,
                };
                Some(Self {
                    word: n[0] as u32,
                    left: Operand::decode(n[2], n[3], n[4])?,
                    compare,
                    right: Operand::decode(n[5], n[6], n[7])?,
                })
            })
            .collect()
    }

    fn holds(&self, byte: &impl Fn(u16) -> u8) -> bool {
        let (left, right) = (self.left.value(byte), self.right.value(byte));
        match self.compare {
            Compare::Equal => left == right,
            Compare::NotEqual => left != right,
            Compare::Less => left < right,
            Compare::AtMost => left <= right,
            Compare::Greater => left > right,
            Compare::AtLeast => left >= right,
        }
    }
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
    checks: Vec<Check>,
}

impl Traps {
    /// For a flash of `words`. `None` when there is nothing to stop at, and so
    /// nothing to check.
    pub fn new(
        words: usize,
        breakpoints: Vec<u32>,
        step: Option<Step>,
        watches: Vec<Watchpoint>,
        checks: Vec<Check>,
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
        Some(Self { floors, breakpoints, step, watches, checks })
    }

    /// The addresses of nothing at all, for a run that has to look at each.
    pub fn none() -> &'static Self {
        static NONE: LazyLock<Traps> = LazyLock::new(|| Traps {
            floors: Box::default(),
            breakpoints: Vec::new(),
            step: None,
            watches: Vec::new(),
            checks: Vec::new(),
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

    pub fn checks(&self) -> &[Check] {
        &self.checks
    }

    /// Whether the program is to be stopped before the instruction at `pc`.
    /// `interrupted` is asked only when that depends on it, and `byte`, which
    /// reads the data space, only at a breakpoint that has a check.
    #[inline]
    pub fn hit(
        &self,
        pc: u32,
        sp: u16,
        interrupted: impl FnOnce() -> bool,
        byte: impl Fn(u16) -> u8,
    ) -> bool {
        let floor = self.floors.get(pc as usize).copied().unwrap_or(NEVER);
        if floor == NEVER || sp < floor {
            return false;
        }
        let breaks = self.breakpoints.contains(&pc)
            && self.checks.iter().find(|check| check.word == pc).is_none_or(|c| c.holds(&byte));
        // A step's own floor: a breakpoint here has lowered the one in the table.
        breaks
            || self.step.as_ref().is_some_and(|step| {
                step.targets.iter().any(|&(word, floor)| word == pc && sp >= floor)
                    && (step.interrupts || !interrupted())
            })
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
        Traps::new(Atmega328p::FLASH_WORDS, breakpoints, step, Vec::new(), Vec::new())
    }

    /// A breakpoint at `word` with one check, as the page sends it: the
    /// comparison, and a kind and two numbers for each side.
    fn checked(word: u32, numbers: [f64; 7]) -> Option<Traps> {
        let mut sent = vec![f64::from(word)];
        sent.extend(numbers);
        let checks = Check::decode_all(&sent);
        assert_eq!(checks.len(), 1);
        Traps::new(Atmega328p::FLASH_WORDS, vec![word], None, Vec::new(), checks)
    }

    fn run_to(m: &mut Machine, limit: u64, traps: &Option<Traps>) -> Stop {
        m.run_until(limit, &Watch::default(), traps.as_ref())
    }

    /// A count at 0x0100 from 250, one more each time round, read at word 5.
    fn counting() -> Machine {
        let mut program = vec![ldi(16, 250)];
        program.extend(sts(0x0100, 16)); // words 1 and 2
        program.extend([inc(16), rjmp(-4)]); // words 3 and 4: back to the store
        machine(&program)
    }

    #[test]
    fn a_check_stops_only_where_it_holds_and_reads_its_bytes_as_their_type() {
        // Word 3 comes after each store: 250, 251 and so on to 255, then 0 again.
        let (equal, less, greater) = (0.0, 2.0, 4.0);
        let (unsigned, signed, address) = (1.0, 2.0, f64::from(0x0100u16));
        for (compare, kind, against, at) in [
            (equal, unsigned, 253.0, 253u8),
            // As an `int8_t` the same bytes are -6 to -1, and then 0 and up.
            (equal, signed, -3.0, 253),
            (greater, signed, 0.0, 1),
            (less, unsigned, 100.0, 0),
        ] {
            let mut m = counting();
            let traps = checked(3, [compare, kind, address, 1.0, 0.0, against, 0.0]);
            assert!(matches!(run_to(&mut m, 1000, &traps), Stop::Trap(_)));
            assert_eq!((m.registers().0, m.read(0x0100)), (3, at), "{compare} {kind} {against}");
        }
    }

    #[test]
    fn the_sides_of_a_check_are_floats_bits_and_numbers_as_written() {
        let bytes = [1.5f32.to_le_bytes(), [0x08, 0, 0, 0]].concat();
        let byte = |at: u16| bytes[usize::from(at)];
        let holds = |numbers: [f64; 7]| {
            let mut sent = vec![0.0];
            sent.extend(numbers);
            Check::decode_all(&sent)[0].holds(&byte)
        };
        let number = |n: f64| (0.0, n);
        for (compare, (kind, at, of), (other, n), expected) in [
            (0, (3.0, 0.0, 0.0), number(1.5), true),
            (4, (3.0, 0.0, 0.0), number(1.5), false),
            (5, (3.0, 0.0, 0.0), number(1.5), true),
            (1, (4.0, 4.0, 3.0), number(0.0), true),
            (1, (4.0, 4.0, 2.0), number(0.0), false),
            // 0x3FC00000, the float, as a `uint32_t` and as its top two bytes.
            (0, (1.0, 0.0, 4.0), number(1_069_547_520.0), true),
            (3, (1.0, 2.0, 2.0), number(16_320.0), true),
            (2, (1.0, 2.0, 2.0), number(16_320.0), false),
        ] {
            let sent = [f64::from(compare), kind, at, of, other, n, 0.0];
            assert_eq!(holds(sent), expected, "{sent:?}");
        }
    }

    #[test]
    fn a_step_ends_at_a_breakpoint_whose_check_is_false() {
        let mut m = counting();
        // 1 == 2.
        let never = checked(3, [0.0, 0.0, 1.0, 0.0, 0.0, 2.0, 0.0]);
        assert_eq!(run_to(&mut m, 1000, &never), Stop::Limit);
        let checks = never.unwrap().checks().to_vec();
        let stepping = |target| {
            let step = Some(Step { targets: vec![(target, 0)], interrupts: false });
            Traps::new(Atmega328p::FLASH_WORDS, vec![3], step, Vec::new(), checks.clone())
        };
        // A step that ends elsewhere does not end here, and one that ends here does.
        assert_eq!(run_to(&mut counting(), 1000, &stepping(30)), Stop::Limit);
        let mut m = counting();
        assert!(matches!(run_to(&mut m, 1000, &stepping(3)), Stop::Trap(_)));
        assert_eq!(m.registers().0, 3);
    }

    #[test]
    fn a_run_ahead_depends_on_a_pin_a_check_looks_at() {
        // PIND2, at 0x29, which nothing drives high, and a byte of RAM: never one.
        for (side, depends) in [([4.0, f64::from(0x29u8), 2.0], true), ([1.0, 256.0, 1.0], false)] {
            let mut m = machine(&[nop(), rjmp(-1)]);
            let [kind, at, of] = side;
            let traps = checked(1, [0.0, kind, at, of, 0.0, 1.0, 0.0]);
            m.begin_speculation();
            assert_eq!(run_to(&mut m, 100, &traps), Stop::Limit);
            assert_eq!(m.depends_on_inputs_from(90, 1 << 18), depends);
            assert!(!m.depends_on_inputs_from(1000, 1 << 18));
        }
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
        let traps = Traps::new(Atmega328p::FLASH_WORDS, Vec::new(), None, watches, Vec::new());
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
        let traps = Traps::new(Atmega328p::FLASH_WORDS, Vec::new(), None, watches, Vec::new());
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
