//! The chip running: a core, what it reaches, and when an exception or a wait
//! comes between two instructions.
//!
//! It keeps the contract of the AVR's machine: [`Machine::run`] goes until a
//! watched pin changes or a cycle is reached, a clone runs on by itself, and the
//! levels of the pins are given between runs.

use std::sync::Arc;

use super::chip::Chip;
use super::cpu::{Cpu, ENTRY_CYCLES, PC, Trap};
use super::gpio::Pins;
use super::memory::{FLASH_BASE, Memory};
use super::ppb::{HARD_FAULT, SVCALL};
use super::rom;
use crate::i2c::Bus;

/// Where the program's vector table is: past the 256 bytes of the second boot
/// stage, which the boot ROM would run and which leaves the core there.
const VECTORS: u32 = FLASH_BASE + 0x100;

/// What ended a run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    /// A watched pin is driven or pulled differently, since this cycle.
    Changed(u64),
    /// The limit was reached.
    Reached,
    /// A conversion that started at this cycle holds the voltage of an input of
    /// the ADC, which the circuit has to say: [`Machine::give_sample`].
    Sample(u64, usize),
    /// The core stopped for good at this cycle.
    Fault(u64),
}

/// A fault with no handler left to take it: the core locks up.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fault {
    pub cycle: u64,
    /// The instruction that faulted.
    pub pc: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Running,
    /// In `WFI`, or asleep on leaving a handler.
    AwaitingInterrupt,
    AwaitingEvent,
    Locked(Fault),
}

#[derive(Debug, Clone)]
pub struct Machine {
    pub(super) cpu: Cpu,
    pub(super) chip: Chip,
    state: State,
    /// The event register of `WFE` and `SEV`.
    event: bool,
    instructions: u64,
}

/// The pins of `watch` in `pins`.
fn watched(pins: Pins, watch: u32) -> Pins {
    Pins {
        driven: pins.driven & watch,
        high: pins.high & watch,
        pulled_up: pins.pulled_up & watch,
        pulled_down: pins.pulled_down & watch,
    }
}

impl Machine {
    /// A chip just out of reset, with `image` in its flash.
    pub fn new(image: Arc<[u8]>) -> Self {
        let mut chip = Chip::new(Memory::new(image), VECTORS);
        let cpu = Cpu::reset(&mut chip, VECTORS).expect("the vector table is in flash");
        Self { cpu, chip, state: State::Running, event: false, instructions: 0 }
    }

    pub fn cycle(&self) -> u64 {
        self.chip.cycle
    }

    /// How many instructions have run: what it cost to simulate, which the
    /// cycles asleep or in a function of the ROM are not.
    pub fn instructions(&self) -> u64 {
        self.instructions
    }

    /// Put the inputs of `wired`, a bit for each of the ADC's pins, on the
    /// circuit, which is at `temperature` kelvin.
    pub fn connect_adc(&mut self, wired: u32, temperature: f64) {
        self.chip.adc.connect(wired, temperature);
    }

    /// Put `buses` on the two I2C controllers. The pins of `unread` have no net
    /// to read the level of.
    pub fn connect_i2c(&mut self, buses: [Bus; 2], unread: u32) {
        let [first, second] = buses;
        [self.chip.i2cs[0].bus, self.chip.i2cs[1].bus] = [first, second];
        self.chip.unread = unread;
    }

    /// The devices on the bus of controller `n`.
    pub fn i2c_bus(&self, n: usize) -> &Bus {
        &self.chip.i2cs[n].bus
    }

    /// The supply of the device at `target` on bus `n` came or went.
    pub fn set_i2c_power(&mut self, n: usize, target: usize, on: bool) {
        self.chip.i2cs[n].bus.set_power(target, on);
    }

    /// See [`Bus::advance`](crate::i2c::Bus::advance), for both buses.
    pub fn advance_clocks(&mut self, time: f64) {
        self.chip.i2cs.iter_mut().for_each(|i2c| i2c.bus.advance(time));
    }

    /// The transfers of controller `n` that were not drawn: see [`I2c::unseen`](super::i2c::I2c::unseen).
    pub fn i2c_unseen(&self, n: usize) -> (&[(u64, u64)], Option<u64>) {
        self.chip.i2cs[n].unseen()
    }

    pub fn take_i2c_unseen(&mut self, n: usize) -> std::vec::Drain<'_, (u64, u64)> {
        self.chip.i2cs[n].take_unseen()
    }

    /// Show what the I2C controllers do on their lines, or stop showing it.
    pub fn draw_i2c(&mut self, on: bool) {
        for i2c in &mut self.chip.i2cs {
            i2c.draw(on, self.chip.cycle);
        }
        self.chip.settle();
    }

    /// Take what has gone out of the UARTs since the last call: the cycle each
    /// byte's frame ended, the UART and the byte.
    pub fn take_serial(&mut self) -> impl Iterator<Item = (u64, u8, u8)> {
        let [first, second] = &mut self.chip.uarts;
        let first = first.sent.drain(..).map(|(cycle, byte)| (cycle, 0, byte));
        first.chain(second.sent.drain(..).map(|(cycle, byte)| (cycle, 1, byte)))
    }

    /// The baud rate the receiver of UART `n` is set to, or `None` while it is off.
    pub fn listening(&self, n: usize) -> Option<f64> {
        let quarters = self.chip.uarts.get(n)?.listening()?;
        Some(super::FREQUENCY * 4.0 / quarters as f64)
    }

    /// The input a conversion is waiting for, and the cycle it started at.
    pub fn sample_wanted(&self) -> Option<(u64, usize)> {
        self.chip.adc.wanted()
    }

    /// The voltage the waiting conversion holds.
    pub fn give_sample(&mut self, volts: f64) {
        self.chip.adc.give(volts);
    }

    pub fn pins(&self) -> Pins {
        self.chip.gpio.pins()
    }

    /// The levels the circuit puts on the pins, from this cycle on.
    pub fn set_inputs(&mut self, levels: u32) {
        self.set_floating_inputs(levels, 0);
    }

    /// The same, with the pins of `floating` driven by nothing.
    pub fn set_floating_inputs(&mut self, levels: u32, floating: u32) {
        self.chip.gpio.set_outside(levels, floating);
        self.chip.settle();
    }

    pub fn fault(&self) -> Option<Fault> {
        match self.state {
            State::Locked(fault) => Some(fault),
            _ => None,
        }
    }

    /// Run until a pin in `watch` changes or the cycle `limit` is reached. An
    /// instruction is atomic: the run can end a few cycles past the limit.
    pub fn run(&mut self, limit: u64, watch: u32) -> Stop {
        let before = watched(self.pins(), watch);
        loop {
            if self.chip.touched {
                self.chip.touched = false;
                let at = self.chip.changed_at.take();
                // An edge of the PWM has put its own levels on the pins, and
                // settling here would skip the ones between it and now.
                if at.is_none() {
                    self.chip.settle();
                }
                if watched(self.pins(), watch) != before {
                    return Stop::Changed(at.unwrap_or(self.chip.cycle));
                }
                if at.is_some() {
                    continue;
                }
            }
            if let Some((at, input)) = self.chip.adc.wanted() {
                return Stop::Sample(at, input);
            }
            if self.chip.cycle >= self.chip.next_event() {
                self.chip.advance();
                // An edge to report, or a conversion that finished and the next
                // one begun.
                if self.chip.touched || self.chip.adc.wanted().is_some() {
                    continue;
                }
            }
            if self.chip.ppb.take_event() {
                self.event = true;
            }
            if self.state == State::AwaitingEvent && self.event {
                self.event = false;
                self.state = State::Running;
            }
            if self.chip.ppb.waiting() {
                self.interrupt();
            }
            match self.state {
                State::Running => {}
                State::Locked(fault) => return Stop::Fault(fault.cycle),
                State::AwaitingInterrupt | State::AwaitingEvent => {
                    // Asleep: nothing happens until the next thing due.
                    let until = self.chip.next_event().min(limit);
                    self.chip.cycle = self.chip.cycle.max(until);
                    if self.chip.cycle >= limit {
                        return Stop::Reached;
                    }
                    continue;
                }
            }
            if self.chip.cycle >= limit {
                return Stop::Reached;
            }
            self.execute(limit);
        }
    }

    /// Instructions one after another while nothing but them can happen: up to
    /// the next thing due, a trap or a write to a peripheral. With something
    /// pending that is not being taken, one at a time, as any of them may
    /// unmask it.
    fn execute(&mut self, limit: u64) {
        let until = if self.chip.ppb.waiting() {
            self.chip.cycle + 1
        } else {
            limit.min(self.chip.next_event())
        };
        // Counted apart and added once, to keep the loop short.
        let mut run = 0;
        while self.chip.cycle < until && !self.chip.touched {
            let (cycles, trap) = self.cpu.step(&mut self.chip);
            self.chip.cycle += u64::from(cycles);
            run += 1;
            if trap != Trap::None {
                self.instructions += run;
                self.trap(trap);
                return;
            }
        }
        self.instructions += run;
    }

    /// Something is pending: take it, or wake for it.
    fn interrupt(&mut self) {
        if let Some(number) = self.chip.ppb.preempting(self.cpu.masked()) {
            self.enter(number);
            return;
        }
        // `PRIMASK` keeps the handler from running, not the core from waking
        // out of `WFI`.
        if self.state == State::AwaitingInterrupt && self.chip.ppb.preempting(false).is_some() {
            self.state = State::Running;
        }
    }

    fn enter(&mut self, number: u32) {
        let vectors = self.chip.ppb.vectors();
        if self.cpu.enter(&mut self.chip, number, vectors).is_err() {
            self.lock();
            return;
        }
        self.chip.ppb.entered(number);
        self.chip.running = number;
        self.chip.cycle += u64::from(ENTRY_CYCLES);
        self.state = State::Running;
        self.event = true;
    }

    fn lock(&mut self) {
        self.state =
            State::Locked(Fault { cycle: self.chip.cycle, pc: self.cpu.register(super::cpu::PC) });
    }

    fn hard_fault(&mut self) {
        if self.chip.ppb.can_take(HARD_FAULT, self.cpu.masked()) {
            self.enter(HARD_FAULT);
        } else {
            self.lock();
        }
    }

    /// What an instruction asked of the chip.
    #[inline(never)]
    fn trap(&mut self, trap: Trap) {
        match trap {
            Trap::None => {}
            Trap::Wfi => self.state = State::AwaitingInterrupt,
            Trap::Wfe => {
                if !std::mem::take(&mut self.event) {
                    self.state = State::AwaitingEvent;
                }
            }
            Trap::Sev => {
                self.event = true;
            }
            Trap::Svc => {
                // Not urgent enough to be taken here, it is a HardFault.
                if self.chip.ppb.can_take(SVCALL, self.cpu.masked()) {
                    self.enter(SVCALL);
                } else {
                    self.hard_fault();
                }
            }
            Trap::Bkpt => match rom::function_at(self.cpu.register(PC)) {
                // A function of the ROM, which the simulator does.
                Some(n) => match rom::call(n, &mut self.cpu, &mut self.chip) {
                    Ok(cycles) => {
                        self.chip.cycle += cycles;
                        self.cpu.set_register(PC, self.cpu.register(PC) + 2);
                    }
                    Err(_) => self.hard_fault(),
                },
                None => self.hard_fault(),
            },
            Trap::HardFault => self.hard_fault(),
            Trap::Returned(number) => {
                self.chip.ppb.returned(number);
                self.chip.running = self.cpu.exception();
                self.event = true;
                if self.cpu.exception() == 0 && self.chip.ppb.sleeps_on_exit() {
                    self.state = State::AwaitingInterrupt;
                }
            }
        }
    }
}
