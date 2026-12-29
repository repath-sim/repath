//! Start-up and time: resets, clocks, the watchdog's tick and the timer,
//! against the RP2040 datasheet and the order the SDK sets them up in.

use super::asm::*;
use super::machine_tests::{IO_BANK0, SIO, boot, output, read, set, write};
use super::{Machine, Stop};

const CLOCKS: u32 = 0x4000_8000;
const RESETS: u32 = 0x4000_C000;
const XOSC: u32 = 0x4002_4000;
const PLL_SYS: u32 = 0x4002_8000;
const WATCHDOG: u32 = 0x4005_8000;
const TIMER: u32 = 0x4005_4000;
const TICK: u32 = WATCHDOG + 0x2C;
const TIMELR: u32 = TIMER + 0x0C;
const TIMEHR: u32 = TIMER + 0x08;
const ALARM0: u32 = TIMER + 0x10;
const ARMED: u32 = TIMER + 0x20;
const TIMERAWL: u32 = TIMER + 0x28;
const INTR: u32 = TIMER + 0x34;
const INTE: u32 = TIMER + 0x38;
/// Above a register, the address that sets bits of it, and the one that clears.
const SET: u32 = 0x2000;
const CLEAR: u32 = 0x3000;
const NVIC_ISER: u32 = 0xE000_E100;

/// The tick the SDK starts: a microsecond from the crystal's 12 MHz.
const MICROSECOND: u32 = 1 << 9 | 12;

#[test]
fn a_block_is_done_resetting_as_soon_as_it_is_let_out() {
    let mut machine = boot(&[b(0)], &[]);
    assert_eq!(read(&mut machine, RESETS), 0x01FF_FFFF);
    assert_eq!(read(&mut machine, RESETS + 8), 0);
    write(&mut machine, RESETS + CLEAR, 1 << 5 | 1 << 8);
    assert_eq!(read(&mut machine, RESETS + 8), 1 << 5 | 1 << 8);
    write(&mut machine, RESETS + SET, 1 << 8);
    assert_eq!(read(&mut machine, RESETS + 8), 1 << 5);
}

#[test]
fn the_crystal_the_pll_and_the_clock_switches_answer_once_told() {
    let selected = |machine: &mut Machine, at: u32| read(machine, CLOCKS + at);
    let mut machine = boot(&[b(0)], &[]);
    assert_eq!(read(&mut machine, XOSC + 4) >> 31, 0);
    write(&mut machine, XOSC, 0xAA0);
    write(&mut machine, XOSC + SET, 0xFAB << 12);
    assert_eq!(read(&mut machine, XOSC + 4) >> 31, 1);

    assert_eq!(read(&mut machine, PLL_SYS) >> 31, 0);
    write(&mut machine, PLL_SYS, 1);
    write(&mut machine, PLL_SYS + 4 + CLEAR, 1 << 5 | 1);
    assert_eq!(read(&mut machine, PLL_SYS) >> 31, 1);

    // `clk_ref` and `clk_sys` say which source they are on; `clk_peri` has no
    // such switch.
    assert_eq!([0x38, 0x44, 0x50].map(|at| selected(&mut machine, at)), [1, 1, 1]);
    write(&mut machine, CLOCKS + 0x30, 2);
    write(&mut machine, CLOCKS + 0x3C, 1);
    assert_eq!([0x38, 0x44].map(|at| selected(&mut machine, at)), [4, 2]);
}

#[test]
fn the_timer_counts_microseconds_once_the_tick_runs() {
    let mut machine = boot(&[b(0)], &[]);
    machine.run(1000, 0);
    assert_eq!(read(&mut machine, TIMERAWL), 0);
    write(&mut machine, TICK, MICROSECOND);
    assert_eq!(read(&mut machine, TICK) >> 10 & 1, 1);
    let started = machine.cycle();
    machine.run(started + 125 * 500, 0);
    assert_eq!(read(&mut machine, TIMERAWL), ((machine.cycle() - started) / 125) as u32);
    // Paused, it stands.
    write(&mut machine, TIMER + 0x30, 1);
    let stood = read(&mut machine, TIMERAWL);
    machine.run(machine.cycle() + 10_000, 0);
    assert_eq!(read(&mut machine, TIMERAWL), stood);
}

#[test]
fn reading_the_low_word_of_the_time_keeps_the_high_one() {
    let mut machine = boot(&[b(0)], &[]);
    write(&mut machine, TIMER + 4, 0xFFFF_FFFF);
    write(&mut machine, TIMER, 7);
    write(&mut machine, TICK, MICROSECOND);
    assert_eq!(read(&mut machine, TIMELR), 0xFFFF_FFFF);
    machine.run(machine.cycle() + 1000, 0);
    assert_eq!(read(&mut machine, TIMEHR), 7);
    assert_eq!(read(&mut machine, TIMER + 0x24), 8);
}

#[test]
fn an_alarm_interrupts_at_its_microsecond_and_disarms() {
    // The handler toggles pin 0 and acknowledges the alarm.
    let handler: &[u16] = &[str_imm(1, 0, 0), str_imm(3, 2, 0), bx(14)];
    let mut machine = boot(&[wfi(), b(-2)], &[(16, handler)]);
    output(&mut machine, 0);
    set(&mut machine, &[(0, SIO + 0x1C), (1, 1), (2, INTR), (3, 1)]);
    write(&mut machine, TICK, MICROSECOND);
    write(&mut machine, INTE, 1);
    write(&mut machine, NVIC_ISER, 1);
    write(&mut machine, ALARM0, 40);
    assert_eq!(read(&mut machine, ARMED), 1);
    let Stop::Changed(at) = machine.run(100_000, 1) else {
        panic!("the alarm did not ring");
    };
    // The entry and the store of the handler, after the fortieth tick.
    assert!((40 * 125..40 * 125 + 30).contains(&at), "{at}");
    assert_eq!(read(&mut machine, ARMED), 0);
    assert_eq!(machine.run(100_000, 1), Stop::Reached);
    assert_eq!(read(&mut machine, INTR), 0);
}

#[test]
fn an_alarm_for_the_time_it_already_is_waits_for_the_count_to_go_round() {
    let mut machine = boot(&[wfi(), b(-2)], &[]);
    write(&mut machine, TICK, MICROSECOND);
    write(&mut machine, ALARM0, 0);
    machine.run(1_000_000, 0);
    assert_eq!(read(&mut machine, INTR), 0);
    assert_eq!(read(&mut machine, ARMED), 1);
    // Writing the bit disarms it.
    write(&mut machine, ARMED, 1);
    assert_eq!(read(&mut machine, ARMED), 0);
}

/// Instructions that write and wait as start-up code does, with the words they
/// load kept after them.
#[derive(Default)]
struct Script {
    code: Vec<u16>,
    words: Vec<(usize, u16, u32)>,
}

impl Script {
    fn load(&mut self, register: u16, value: u32) {
        self.words.push((self.code.len(), register, value));
        self.code.push(0);
    }

    fn write(&mut self, address: u32, value: u32) {
        self.load(0, address);
        self.load(1, value);
        self.code.push(str_imm(1, 0, 0));
    }

    /// `while (!(*address & mask));`
    fn wait(&mut self, address: u32, mask: u32) {
        self.load(0, address);
        self.load(1, mask);
        self.code.extend([ldr_imm(2, 0, 0), tst(2, 1), b_if(0, -4)]);
    }

    fn finish(mut self) -> Vec<u16> {
        if self.code.len() % 2 == 1 {
            self.code.push(nop());
        }
        for (at, register, value) in std::mem::take(&mut self.words) {
            let base = (at * 2 + 4) & !3;
            self.code[at] = ldr_literal(register, ((self.code.len() * 2 - base) / 4) as u16);
            self.code.extend([value as u16, (value >> 16) as u16]);
        }
        self.code
    }
}

#[test]
fn a_start_up_in_the_sdk_s_order_comes_to_an_alarm() {
    let mut s = Script::default();
    // `runtime_init`: everything into reset, then what needs no clock out.
    s.write(RESETS + SET, 0x01FF_FFFF & !0x0002_3240);
    s.write(RESETS + CLEAR, 1 << 0);
    s.wait(RESETS + 8, 1 << 0);
    // The crystal.
    s.write(CLOCKS + 0x78, 0);
    s.write(XOSC, 0xAA0);
    s.write(XOSC + 0x0C, 47);
    s.write(XOSC + SET, 0xFAB << 12);
    s.wait(XOSC + 4, 1 << 31);
    // The system's PLL.
    s.write(RESETS + CLEAR, 1 << 12);
    s.wait(RESETS + 8, 1 << 12);
    s.write(PLL_SYS, 1);
    s.write(PLL_SYS + 8, 125);
    s.write(PLL_SYS + 4 + CLEAR, 1 << 5 | 1);
    s.wait(PLL_SYS, 1 << 31);
    s.write(PLL_SYS + 0x0C, 6 << 16 | 2 << 12);
    s.write(PLL_SYS + 4 + CLEAR, 1 << 3);
    // `clk_ref` to the crystal, `clk_sys` to the PLL.
    s.write(CLOCKS + 0x30, 2);
    s.wait(CLOCKS + 0x38, 1 << 2);
    s.write(CLOCKS + 0x3C, 1);
    s.wait(CLOCKS + 0x44, 1 << 1);
    s.write(TICK, MICROSECOND);
    s.write(RESETS + CLEAR, 0x01FF_FFFF);
    s.wait(RESETS + 8, 1 << 24);
    // Then the program: pin 25 high when an alarm has rung, 100 us on.
    s.write(IO_BANK0 + 25 * 8 + 4, 5);
    s.write(SIO + 0x24, 1 << 25);
    s.write(INTE + SET, 1);
    s.write(ALARM0, 100);
    s.wait(INTR, 1);
    s.write(SIO + 0x14, 1 << 25);
    s.code.push(b(0));
    let mut machine = boot(&s.finish(), &[]);

    let Stop::Changed(driven) = machine.run(100_000, 1 << 25) else {
        panic!("stuck at {:#010x}: {:?}", machine.cpu.register(15), machine.fault());
    };
    assert!(driven < 500, "{driven}");
    let Stop::Changed(high) = machine.run(100_000, 1 << 25) else {
        panic!("stuck at {:#010x}: {:?}", machine.cpu.register(15), machine.fault());
    };
    assert!(machine.pins().high >> 25 & 1 == 1);
    assert!((100 * 125..100 * 125 + 500).contains(&high), "{high}");
}
