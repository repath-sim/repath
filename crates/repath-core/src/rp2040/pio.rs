//! A block of the PIO (data sheet chapter 3): four state machines that run the
//! instructions of one memory, move data between their FIFOs and the pins, and
//! raise flags. The chip has two.
//!
//! A state machine is not ticked with the core. It keeps when its next
//! instruction starts and [`Pio::run`] takes it from one to the next, up to the
//! cycle asked for or to the first change someone outside can see. One that
//! stalls is left alone until something happens that could let it go on.

use super::memory::BusFault;

const SMS: usize = 4;
const WORDS: usize = 32;
/// Times here are in 256ths of a core cycle, which is what `CLKDIV` counts in.
const PARTS: u64 = 256;
const NEVER: u64 = u64::MAX;
/// The cycles the two flip-flops of an input take.
const SYNC: u64 = 2;

// `EXECCTRL`.
const STATUS_SEL: u32 = 1 << 4;
const SIDE_PINDIR: u32 = 1 << 29;
const SIDE_EN: u32 = 1 << 30;
const EXEC_STALLED: u32 = 1 << 31;
// `SHIFTCTRL`.
const AUTOPUSH: u32 = 1 << 16;
const AUTOPULL: u32 = 1 << 17;
const IN_RIGHT: u32 = 1 << 18;
const OUT_RIGHT: u32 = 1 << 19;
const JOIN_TX: u32 = 1 << 30;
const JOIN_RX: u32 = 1 << 31;
// `FDEBUG`, each a bit for each state machine from here.
const RXSTALL: u32 = 0;
const RXUNDER: u32 = 8;
const TXOVER: u32 = 16;
const TXSTALL: u32 = 24;

#[derive(Debug, Clone, Copy, Default)]
struct Fifo {
    words: [u32; 8],
    head: u8,
    len: u8,
}

impl Fifo {
    fn push(&mut self, word: u32) {
        self.words[usize::from(self.head + self.len) % 8] = word;
        self.len += 1;
    }

    fn pop(&mut self) -> Option<u32> {
        if self.len == 0 {
            return None;
        }
        let word = self.words[usize::from(self.head)];
        self.head = (self.head + 1) % 8;
        self.len -= 1;
        Some(word)
    }
}

#[derive(Debug, Clone, Copy)]
struct StateMachine {
    clkdiv: u32,
    execctrl: u32,
    shiftctrl: u32,
    pinctrl: u32,
    pc: u8,
    x: u32,
    y: u32,
    isr: u32,
    osr: u32,
    /// Bits shifted in, and out: 32 is an `OSR` with nothing left.
    isr_count: u8,
    osr_count: u8,
    tx: Fifo,
    rx: Fifo,
    /// When the next instruction starts, in 256ths of a cycle.
    next: u64,
    /// An instruction to run in place of the one at `pc`: of `OUT EXEC`,
    /// `MOV EXEC` or a write to `INSTR`.
    exec: Option<u16>,
    /// It was written to `INSTR` and has stalled.
    written: bool,
    /// Its instruction cannot go on until something happens.
    stalled: bool,
    /// `IRQ WAIT` has raised its flag and waits for it to be cleared.
    raised: bool,
}

impl Default for StateMachine {
    fn default() -> Self {
        Self {
            clkdiv: 1 << 16,
            execctrl: 31 << 12,
            shiftctrl: IN_RIGHT | OUT_RIGHT,
            pinctrl: 5 << 26,
            pc: 0,
            x: 0,
            y: 0,
            isr: 0,
            osr: 0,
            isr_count: 0,
            osr_count: 32,
            tx: Fifo::default(),
            rx: Fifo::default(),
            next: 0,
            exec: None,
            written: false,
            stalled: false,
            raised: false,
        }
    }
}

impl StateMachine {
    /// 256ths of a cycle for each instruction cycle.
    fn divider(&self) -> u64 {
        let whole = u64::from(self.clkdiv >> 16);
        // A whole part of 0 divides by 65536, with no fraction.
        if whole == 0 { 65536 * PARTS } else { whole * PARTS + u64::from(self.clkdiv >> 8 & 0xFF) }
    }

    /// Its first tick at or after `cycle`.
    fn not_before(&self, cycle: u64) -> u64 {
        let from = cycle * PARTS;
        if self.next >= from {
            self.next
        } else {
            self.next + (from - self.next).div_ceil(self.divider()) * self.divider()
        }
    }

    fn tx_depth(&self) -> u8 {
        match (self.shiftctrl & JOIN_TX != 0, self.shiftctrl & JOIN_RX != 0) {
            (false, false) => 4,
            (true, false) => 8,
            _ => 0,
        }
    }

    fn rx_depth(&self) -> u8 {
        match (self.shiftctrl & JOIN_TX != 0, self.shiftctrl & JOIN_RX != 0) {
            (false, false) => 4,
            (false, true) => 8,
            _ => 0,
        }
    }

    fn push_threshold(&self) -> u8 {
        threshold(self.shiftctrl >> 20)
    }

    fn pull_threshold(&self) -> u8 {
        threshold(self.shiftctrl >> 25)
    }

    /// Autopull fills an emptied `OSR` as soon as there is a word for it.
    fn refill(&mut self) {
        if self.shiftctrl & AUTOPULL != 0
            && self.osr_count >= self.pull_threshold()
            && let Some(word) = self.tx.pop()
        {
            self.osr = word;
            self.osr_count = 0;
        }
    }

    fn restart(&mut self) {
        self.isr = 0;
        self.isr_count = 0;
        self.osr_count = 32;
        self.exec = None;
        self.written = false;
        self.stalled = false;
        self.raised = false;
    }
}

fn threshold(field: u32) -> u8 {
    match field & 0x1F {
        0 => 32,
        n => n as u8,
    }
}

/// The low `count` bits.
fn low(count: u32) -> u32 {
    if count >= 32 { u32::MAX } else { (1 << count) - 1 }
}

/// What an instruction came to.
enum Outcome {
    Next,
    /// It went somewhere else: the program counter is not moved on.
    Jumped,
    /// Again in the next cycle.
    Again,
    /// Again once something has happened.
    Stall,
}

#[derive(Debug, Clone)]
pub struct Pio {
    memory: [u16; WORDS],
    machines: [StateMachine; SMS],
    /// The state machines that are enabled, a bit for each.
    enabled: u8,
    irq: u8,
    fdebug: u32,
    bypass: u32,
    /// The level it has for each pin, and the pins it drives.
    out: u32,
    enable: u32,
    /// The levels at the pins, those before the last change, and its cycle.
    levels: u32,
    before: u32,
    changed: u64,
    /// `IRQ0_INTE`, `IRQ0_INTF` and those of `IRQ1`.
    inte: [u32; 2],
    intf: [u32; 2],
    /// Instructions run, which the simulation pays for.
    steps: u64,
}

impl Pio {
    pub fn new(levels: u32) -> Self {
        Self {
            memory: [0; WORDS],
            machines: [StateMachine::default(); SMS],
            enabled: 0,
            irq: 0,
            fdebug: 0,
            bypass: 0,
            out: 0,
            enable: 0,
            levels,
            before: levels,
            changed: 0,
            inte: [0; 2],
            intf: [0; 2],
            steps: 0,
        }
    }

    /// What it puts on the pins given to it: the levels, and which it drives.
    pub fn pins(&self) -> (u32, u32) {
        (self.out, self.enable)
    }

    /// Instructions run since the last call.
    pub fn take_steps(&mut self) -> u64 {
        std::mem::take(&mut self.steps)
    }

    /// `INTR`: a FIFO with something to read, one with room, and flags 0 to 3.
    fn raw(&self) -> u32 {
        let mut raw = u32::from(self.irq & 0xF) << 8;
        for (n, sm) in self.machines.iter().enumerate() {
            raw |= u32::from(sm.rx.len > 0) << n;
            raw |= u32::from(sm.tx.len < sm.tx_depth()) << (4 + n);
        }
        raw
    }

    fn status(&self, line: usize) -> u32 {
        (self.raw() | self.intf[line]) & self.inte[line]
    }

    /// Whether `IRQ_0` and `IRQ_1` of the block are asserted.
    pub fn lines(&self) -> [bool; 2] {
        [0, 1].map(|line| self.inte[line] != 0 && self.status(line) != 0)
    }

    /// The cycle of the next instruction of any state machine.
    pub fn next_event(&self) -> u64 {
        let due = self.machines.iter().enumerate().filter(|&(n, _)| self.runs(n));
        due.map(|(_, sm)| sm.next / PARTS).min().unwrap_or(NEVER)
    }

    /// Whether state machine `n` has an instruction to run.
    fn runs(&self, n: usize) -> bool {
        let sm = &self.machines[n];
        !sm.stalled && (self.enabled >> n & 1 != 0 || sm.written)
    }

    /// Run up to and including `until`, or to the first cycle that changes a
    /// pin or an interrupt line, which is given.
    pub fn run(&mut self, until: u64) -> Option<u64> {
        loop {
            let cycle = self.next_event();
            if cycle > until || cycle == NEVER {
                return None;
            }
            let seen = (self.out, self.enable, self.lines());
            // In order, so that of two that write a pin in one cycle the
            // higher numbered is left on it.
            for n in 0..SMS {
                if self.runs(n) && self.machines[n].next / PARTS == cycle {
                    self.step(n, cycle);
                }
            }
            if (self.out, self.enable, self.lines()) != seen {
                return Some(cycle);
            }
        }
    }

    /// The levels at the pins from `cycle` on.
    pub fn observe(&mut self, cycle: u64, levels: u32) {
        if levels != self.levels {
            if cycle >= self.changed + SYNC {
                self.before = self.levels;
            }
            self.levels = levels;
            self.changed = cycle;
            self.wake(cycle + SYNC);
        }
    }

    /// The pins as a state machine reads them in `cycle`.
    fn input(&self, cycle: u64) -> u32 {
        if cycle >= self.changed + SYNC {
            self.levels
        } else {
            self.before & !self.bypass | self.levels & self.bypass
        }
    }

    /// Something happened in `cycle` that a stalled one could be waiting for.
    fn wake(&mut self, cycle: u64) {
        for sm in &mut self.machines {
            if sm.stalled {
                sm.stalled = false;
                sm.next = sm.not_before(cycle);
            }
        }
    }

    /// One instruction cycle of state machine `n`.
    fn step(&mut self, n: usize, cycle: u64) {
        self.steps += 1;
        let sm = &mut self.machines[n];
        let (instruction, injected) = match sm.exec {
            Some(instruction) => (instruction, true),
            None => (self.memory[usize::from(sm.pc)], false),
        };
        // An `OUT` does its own refill, and takes a cycle for it.
        if instruction >> 13 != 3 {
            sm.refill();
        }
        match self.execute(n, instruction, cycle) {
            Outcome::Stall => {
                let sm = &mut self.machines[n];
                sm.stalled = true;
                sm.next += sm.divider();
            }
            Outcome::Again => {
                let sm = &mut self.machines[n];
                sm.next += sm.divider();
            }
            outcome => {
                let sm = &mut self.machines[n];
                // The delay of an instruction that hands on to another is lost,
                // as is that of one written to `INSTR`.
                let hands_on = sm.exec.is_some() && !injected
                    || injected && sm.exec != Some(instruction);
                let written = std::mem::take(&mut sm.written);
                if injected && sm.exec == Some(instruction) {
                    sm.exec = None;
                }
                if !injected && matches!(outcome, Outcome::Next) {
                    let wrap_top = (sm.execctrl >> 12 & 0x1F) as u8;
                    sm.pc = if sm.pc == wrap_top {
                        (sm.execctrl >> 7 & 0x1F) as u8
                    } else {
                        (sm.pc + 1) & 0x1F
                    };
                }
                let delay = if hands_on || written { 0 } else { self.delay(n, instruction) };
                let sm = &mut self.machines[n];
                sm.next += (1 + delay) * sm.divider();
            }
        }
    }

    fn delay(&self, n: usize, instruction: u16) -> u64 {
        let side = self.machines[n].pinctrl >> 29;
        u64::from(instruction >> 8) & u64::from(low(5 - side.min(5)))
    }

    /// The flag an index of `WAIT` or `IRQ` names: with bit 4, the two low bits
    /// count on from the state machine's number.
    fn flag(index: u16, n: usize) -> u8 {
        if index & 0x10 != 0 {
            1 << (index & 4 | (index + n as u16) & 3)
        } else {
            1 << (index & 7)
        }
    }

    fn execute(&mut self, n: usize, instruction: u16, cycle: u64) -> Outcome {
        let outcome = self.operate(n, instruction, cycle);
        // At the start of the instruction, also of one that stalls, and over
        // what it writes itself.
        self.side_set(n, instruction);
        outcome
    }

    fn side_set(&mut self, n: usize, instruction: u16) {
        let sm = &self.machines[n];
        let bits = (sm.pinctrl >> 29).min(5);
        let optional = sm.execctrl & SIDE_EN != 0;
        let data = bits.saturating_sub(u32::from(optional));
        let field = u32::from(instruction >> 8) & 0x1F;
        if data == 0 || optional && field & 0x10 == 0 {
            return;
        }
        let value = field >> (5 - bits) & low(data);
        let base = sm.pinctrl >> 10 & 0x1F;
        let directions = sm.execctrl & SIDE_PINDIR != 0;
        self.write_pins(base, data, value, directions);
    }

    fn write_pins(&mut self, base: u32, count: u32, value: u32, directions: bool) {
        let mask = low(count).rotate_left(base);
        let bits = (value & low(count)).rotate_left(base);
        let target = if directions { &mut self.enable } else { &mut self.out };
        *target = *target & !mask | bits;
    }

    fn operate(&mut self, n: usize, instruction: u16, cycle: u64) -> Outcome {
        let arg = u32::from(instruction >> 5 & 7);
        let low_bits = u32::from(instruction & 0x1F);
        match instruction >> 13 {
            // JMP
            0 => {
                let input = self.input(cycle);
                let sm = &mut self.machines[n];
                let jump = match arg {
                    0 => true,
                    1 => sm.x == 0,
                    2 => {
                        let jump = sm.x != 0;
                        sm.x = sm.x.wrapping_sub(1);
                        jump
                    }
                    3 => sm.y == 0,
                    4 => {
                        let jump = sm.y != 0;
                        sm.y = sm.y.wrapping_sub(1);
                        jump
                    }
                    5 => sm.x != sm.y,
                    6 => input >> (sm.execctrl >> 24 & 0x1F) & 1 != 0,
                    _ => sm.osr_count < sm.pull_threshold(),
                };
                if !jump {
                    return Outcome::Next;
                }
                sm.pc = low_bits as u8;
                Outcome::Jumped
            }
            // WAIT
            1 => {
                let want = instruction & 0x80 != 0;
                let level = match arg & 3 {
                    0 => self.input(cycle) >> low_bits & 1 != 0,
                    1 => {
                        let pin = (low_bits + (self.machines[n].pinctrl >> 15 & 0x1F)) % 32;
                        self.input(cycle) >> pin & 1 != 0
                    }
                    2 => {
                        let flag = Self::flag(instruction & 0x1F, n);
                        let level = self.irq & flag != 0;
                        // Waiting for a flag to be set takes it.
                        if level && want {
                            self.irq &= !flag;
                            self.wake(cycle + 1);
                        }
                        level
                    }
                    // Reserved on the RP2040.
                    _ => want,
                };
                if level == want { Outcome::Next } else { Outcome::Stall }
            }
            // IN
            2 => {
                let count = if low_bits == 0 { 32 } else { low_bits };
                let input = self.input(cycle);
                let sm = &mut self.machines[n];
                let value = match arg {
                    0 => input.rotate_right(sm.pinctrl >> 15 & 0x1F),
                    1 => sm.x,
                    2 => sm.y,
                    6 => sm.isr,
                    7 => sm.osr,
                    _ => 0,
                } & low(count);
                let shifted = if count == 32 {
                    value
                } else if sm.shiftctrl & IN_RIGHT != 0 {
                    sm.isr >> count | value << (32 - count)
                } else {
                    sm.isr << count | value
                };
                let filled = (u32::from(sm.isr_count) + count).min(32) as u8;
                if sm.shiftctrl & AUTOPUSH == 0 || filled < sm.push_threshold() {
                    (sm.isr, sm.isr_count) = (shifted, filled);
                } else if sm.rx.len < sm.rx_depth() {
                    sm.rx.push(shifted);
                    (sm.isr, sm.isr_count) = (0, 0);
                } else {
                    // Nothing is taken in: the whole instruction is run again,
                    // and reads the pins as they are when there is room.
                    self.fdebug |= 1 << (RXSTALL + n as u32);
                    return Outcome::Stall;
                }
                Outcome::Next
            }
            // OUT
            3 => {
                let count = if low_bits == 0 { 32 } else { low_bits };
                let sm = &mut self.machines[n];
                if sm.shiftctrl & AUTOPULL != 0 && sm.osr_count >= sm.pull_threshold() {
                    if sm.tx.len == 0 {
                        self.fdebug |= 1 << (TXSTALL + n as u32);
                        return Outcome::Stall;
                    }
                    sm.refill();
                    return Outcome::Again;
                }
                let value = if count == 32 {
                    std::mem::take(&mut sm.osr)
                } else if sm.shiftctrl & OUT_RIGHT != 0 {
                    let value = sm.osr & low(count);
                    sm.osr >>= count;
                    value
                } else {
                    let value = sm.osr >> (32 - count);
                    sm.osr <<= count;
                    value
                };
                sm.osr_count = (u32::from(sm.osr_count) + count).min(32) as u8;
                sm.refill();
                self.put(n, arg, value, count)
            }
            // PUSH and PULL
            4 => {
                let (conditional, block) = (instruction & 0x40 != 0, instruction & 0x20 != 0);
                let sm = &mut self.machines[n];
                if instruction & 0x80 == 0 {
                    if conditional && sm.isr_count < sm.push_threshold() {
                        return Outcome::Next;
                    }
                    if sm.rx.len < sm.rx_depth() {
                        sm.rx.push(sm.isr);
                    } else {
                        self.fdebug |= 1 << (RXSTALL + n as u32);
                        if block {
                            return Outcome::Stall;
                        }
                    }
                    let sm = &mut self.machines[n];
                    (sm.isr, sm.isr_count) = (0, 0);
                } else {
                    let automatic = sm.shiftctrl & AUTOPULL != 0;
                    // With autopull a `PULL` of a full `OSR` does nothing.
                    if automatic && sm.osr_count == 0
                        || conditional && sm.osr_count < sm.pull_threshold()
                    {
                        return Outcome::Next;
                    }
                    match sm.tx.pop() {
                        Some(word) => (sm.osr, sm.osr_count) = (word, 0),
                        None if block => {
                            self.fdebug |= 1 << (TXSTALL + n as u32);
                            return Outcome::Stall;
                        }
                        None => (sm.osr, sm.osr_count) = (sm.x, 0),
                    }
                }
                Outcome::Next
            }
            // MOV
            5 => {
                let input = self.input(cycle);
                let sm = &self.machines[n];
                let value = match low_bits & 7 {
                    0 => input.rotate_right(sm.pinctrl >> 15 & 0x1F),
                    1 => sm.x,
                    2 => sm.y,
                    5 => {
                        let level =
                            if sm.execctrl & STATUS_SEL != 0 { sm.rx.len } else { sm.tx.len };
                        if u32::from(level) < sm.execctrl & 0xF { u32::MAX } else { 0 }
                    }
                    6 => sm.isr,
                    7 => sm.osr,
                    _ => 0,
                };
                let value = match low_bits >> 3 {
                    1 => !value,
                    2 => value.reverse_bits(),
                    _ => value,
                };
                let sm = &mut self.machines[n];
                match arg {
                    0 => {
                        let (base, count) = (sm.pinctrl & 0x1F, sm.pinctrl >> 20 & 0x3F);
                        self.write_pins(base, count, value, false);
                    }
                    1 => sm.x = value,
                    2 => sm.y = value,
                    4 => sm.exec = Some(value as u16),
                    5 => {
                        sm.pc = (value & 0x1F) as u8;
                        return Outcome::Jumped;
                    }
                    6 => (sm.isr, sm.isr_count) = (value, 0),
                    7 => (sm.osr, sm.osr_count) = (value, 0),
                    _ => {}
                }
                Outcome::Next
            }
            // IRQ
            6 => {
                let flag = Self::flag(instruction & 0x1F, n);
                if instruction & 0x40 != 0 {
                    self.irq &= !flag;
                } else if self.machines[n].raised {
                    if self.irq & flag != 0 {
                        return Outcome::Stall;
                    }
                    self.machines[n].raised = false;
                    return Outcome::Next;
                } else {
                    self.irq |= flag;
                    if instruction & 0x20 != 0 {
                        self.machines[n].raised = true;
                        self.wake(cycle + 1);
                        return Outcome::Stall;
                    }
                }
                self.wake(cycle + 1);
                Outcome::Next
            }
            // SET
            _ => {
                let sm = &mut self.machines[n];
                let (base, count) = (sm.pinctrl >> 5 & 0x1F, sm.pinctrl >> 26 & 7);
                match arg {
                    0 => self.write_pins(base, count, low_bits, false),
                    1 => sm.x = low_bits,
                    2 => sm.y = low_bits,
                    4 => self.write_pins(base, count, low_bits, true),
                    _ => {}
                }
                Outcome::Next
            }
        }
    }

    /// Where an `OUT` puts what it shifted.
    fn put(&mut self, n: usize, destination: u32, value: u32, count: u32) -> Outcome {
        let sm = &mut self.machines[n];
        let (base, pins) = (sm.pinctrl & 0x1F, sm.pinctrl >> 20 & 0x3F);
        match destination {
            0 => self.write_pins(base, pins, value, false),
            1 => sm.x = value,
            2 => sm.y = value,
            4 => self.write_pins(base, pins, value, true),
            5 => {
                sm.pc = (value & 0x1F) as u8;
                return Outcome::Jumped;
            }
            6 => (sm.isr, sm.isr_count) = (value, count as u8),
            7 => sm.exec = Some(value as u16),
            _ => {}
        }
        Outcome::Next
    }

    /// The register at `offset`, with nothing taken or cleared by the reading.
    fn peek(&self, offset: u32) -> Result<u32, BusFault> {
        let each = |test: &dyn Fn(&StateMachine) -> bool| {
            (0..SMS).fold(0, |bits, n| bits | u32::from(test(&self.machines[n])) << n)
        };
        Ok(match offset {
            0x000 => u32::from(self.enabled),
            // `RXFULL`, `RXEMPTY`, `TXFULL` and `TXEMPTY`.
            0x004 => {
                each(&|sm| sm.rx.len >= sm.rx_depth())
                    | each(&|sm| sm.rx.len == 0) << 8
                    | each(&|sm| sm.tx.len >= sm.tx_depth()) << 16
                    | each(&|sm| sm.tx.len == 0) << 24
            }
            0x008 => self.fdebug,
            0x00C => (0..SMS).fold(0, |levels, n| {
                let sm = &self.machines[n];
                levels | u32::from(sm.tx.len | sm.rx.len << 4) << (8 * n)
            }),
            0x020..=0x02C => {
                let sm = &self.machines[(offset as usize - 0x20) / 4];
                if sm.rx.len == 0 { 0 } else { sm.rx.words[usize::from(sm.rx.head)] }
            }
            0x030 => u32::from(self.irq),
            0x038 => self.bypass,
            0x03C => self.out,
            0x040 => self.enable,
            // 32 words of memory, 4 state machines and FIFOs of 4.
            0x044 => 0x0020_0404,
            0x010..=0x01C | 0x034 | 0x048..=0x0C4 => 0,
            0x0C8..=0x124 => {
                let (sm, register) = ((offset - 0xC8) / 0x18, (offset - 0xC8) % 0x18);
                let sm = &self.machines[sm as usize];
                match register {
                    0x00 => sm.clkdiv,
                    0x04 => sm.execctrl | if sm.written { EXEC_STALLED } else { 0 },
                    0x08 => sm.shiftctrl,
                    0x0C => u32::from(sm.pc),
                    0x10 => u32::from(sm.exec.unwrap_or(self.memory[usize::from(sm.pc)])),
                    _ => sm.pinctrl,
                }
            }
            0x128 => self.raw(),
            0x12C => self.inte[0],
            0x130 => self.intf[0],
            0x134 => self.status(0),
            0x138 => self.inte[1],
            0x13C => self.intf[1],
            0x140 => self.status(1),
            _ => return Err(BusFault),
        })
    }

    /// The register at `offset` as the program reads it, in `cycle`.
    pub fn read(&mut self, offset: u32, cycle: u64) -> Result<u32, BusFault> {
        let value = self.peek(offset)?;
        if let 0x020..=0x02C = offset {
            let n = (offset as usize - 0x20) / 4;
            if self.machines[n].rx.pop().is_none() {
                self.fdebug |= 1 << (RXUNDER + n as u32);
            }
            self.wake(cycle);
        }
        Ok(value)
    }

    /// Write the register at `offset`, or with `how` 1 to 3 its exclusive or,
    /// set or clear alias.
    pub fn write(&mut self, offset: u32, value: u32, how: u32, cycle: u64) -> Result<(), BusFault> {
        // In the FIFOs and the flags a write is not a value to be kept, and
        // the alias has nothing to work on.
        let value = match (how, offset) {
            (0, _) | (_, 0x008 | 0x010..=0x01C | 0x030) => value,
            (1, _) => self.peek(offset)? ^ value,
            (2, _) => self.peek(offset)? | value,
            _ => self.peek(offset)? & !value,
        };
        match offset {
            0x000 => self.control(value, cycle),
            0x008 => self.fdebug &= !value,
            0x010..=0x01C => {
                let n = (offset as usize - 0x10) / 4;
                let sm = &mut self.machines[n];
                if sm.tx.len < sm.tx_depth() {
                    sm.tx.push(value);
                    // Between two instructions autopull takes it at once.
                    if !sm.stalled {
                        sm.refill();
                    }
                } else {
                    self.fdebug |= 1 << (TXOVER + n as u32);
                }
            }
            0x030 => self.irq &= !(value as u8),
            0x034 => self.irq |= value as u8,
            0x038 => self.bypass = value,
            0x048..=0x0C4 => self.memory[(offset as usize - 0x48) / 4] = value as u16,
            0x0C8..=0x124 => {
                let (n, register) = ((offset - 0xC8) / 0x18, (offset - 0xC8) % 0x18);
                let n = n as usize;
                let sm = &mut self.machines[n];
                match register {
                    0x00 => sm.clkdiv = value & 0xFFFF_FF00,
                    0x04 => sm.execctrl = value & !EXEC_STALLED,
                    0x08 => {
                        // Joining or parting the FIFOs empties them.
                        if (sm.shiftctrl ^ value) & (JOIN_TX | JOIN_RX) != 0 {
                            (sm.tx, sm.rx) = (Fifo::default(), Fifo::default());
                        }
                        sm.shiftctrl = value & 0xFFFF_0000;
                    }
                    0x10 => self.inject(n, value as u16, cycle),
                    0x14 => sm.pinctrl = value,
                    _ => {}
                }
            }
            0x12C => self.inte[0] = value & 0xFFF,
            0x130 => self.intf[0] = value & 0xFFF,
            0x138 => self.inte[1] = value & 0xFFF,
            0x13C => self.intf[1] = value & 0xFFF,
            0x004 | 0x00C | 0x020..=0x02C | 0x03C..=0x044 | 0x128 | 0x134 | 0x140 => {}
            _ => return Err(BusFault),
        }
        self.wake(cycle + 1);
        Ok(())
    }

    /// `CTRL`: enable, restart and restart the dividers.
    fn control(&mut self, value: u32, cycle: u64) {
        let enabled = (value & 0xF) as u8;
        for (n, sm) in self.machines.iter_mut().enumerate() {
            if value >> (4 + n) & 1 != 0 {
                sm.restart();
            }
            if value >> (8 + n) & 1 != 0 {
                sm.next = (cycle + 1) * PARTS;
            }
            if enabled >> n & 1 != 0 && self.enabled >> n & 1 == 0 {
                sm.next = sm.not_before(cycle + 1);
                sm.refill();
            }
        }
        self.enabled = enabled;
    }

    /// An instruction written to `INSTR` runs at once, enabled or not, and
    /// does not move the program counter.
    fn inject(&mut self, n: usize, instruction: u16, cycle: u64) {
        let sm = &mut self.machines[n];
        sm.exec = Some(instruction);
        (sm.stalled, sm.raised) = (false, false);
        sm.refill();
        match self.execute(n, instruction, cycle) {
            outcome @ (Outcome::Stall | Outcome::Again) => {
                let sm = &mut self.machines[n];
                sm.written = true;
                sm.stalled = matches!(outcome, Outcome::Stall);
                sm.next = sm.not_before(cycle + 1);
            }
            _ => {
                let sm = &mut self.machines[n];
                // An `OUT` or `MOV` to `EXEC` leaves its own here.
                if sm.exec == Some(instruction) {
                    sm.exec = None;
                }
                sm.written = false;
                sm.next = sm.not_before(cycle + 1);
            }
        }
    }
}
