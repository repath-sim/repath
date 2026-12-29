//! The chip running programs, against the RP2040 datasheet and the ARMv6-M
//! manual: pins, interrupts, SysTick, the waits, and a copy going its own way.

use super::asm::*;
use super::memory::{Bus, BusFault, FLASH_BASE, SRAM_BASE, SRAM_SIZE};
use super::{Machine, Pins, Stop};

const CODE: u32 = FLASH_BASE + 0x200;
const fn handler(number: u32) -> u32 {
    FLASH_BASE + 0x1000 + number * 0x40
}

pub(super) const SIO: u32 = 0xD000_0000;
const GPIO_IN: u32 = SIO + 0x004;
const GPIO_OUT_SET: u32 = SIO + 0x014;
const GPIO_OUT_XOR: u32 = SIO + 0x01C;
const GPIO_OE_SET: u32 = SIO + 0x024;
pub(super) const IO_BANK0: u32 = 0x4001_4000;
const PADS_BANK0: u32 = 0x4001_C000;
const SYST_CSR: u32 = 0xE000_E010;
const SYST_RVR: u32 = 0xE000_E014;
const SYST_CVR: u32 = 0xE000_E018;
const NVIC_ISER: u32 = 0xE000_E100;
const NVIC_ISPR: u32 = 0xE000_E200;
const NVIC_IPR: u32 = 0xE000_E400;
const NVIC_ICPR: u32 = 0xE000_E280;
const SCR: u32 = 0xE000_ED10;

/// A machine at the reset of a flash holding `program` and `handlers`.
pub(super) fn boot(program: &[u16], handlers: &[(u32, &[u16])]) -> Machine {
    let mut image = vec![0u8; 0x2000];
    let mut word = |at: usize, value: u32| image[at..at + 4].copy_from_slice(&value.to_le_bytes());
    word(0x100, SRAM_BASE + SRAM_SIZE);
    word(0x104, CODE | 1);
    for n in 2..48 {
        word(0x100 + n as usize * 4, handler(n) | 1);
    }
    let mut code = |at: u32, halves: &[u16]| {
        let from = (at - FLASH_BASE) as usize;
        for (i, half) in halves.iter().enumerate() {
            image[from + i * 2..from + i * 2 + 2].copy_from_slice(&half.to_le_bytes());
        }
    };
    code(CODE, program);
    for (number, body) in handlers {
        code(handler(*number), body);
    }
    Machine::new(image.into())
}

pub(super) fn write(machine: &mut Machine, address: u32, value: u32) {
    machine.chip.write32(address, value).expect("a register");
}

pub(super) fn read(machine: &mut Machine, address: u32) -> u32 {
    machine.chip.read32(address).expect("a register")
}

/// Give pin `pin` to the SIO, as an output.
pub(super) fn output(machine: &mut Machine, pin: u32) {
    write(machine, IO_BANK0 + pin * 8 + 4, 5);
    write(machine, GPIO_OE_SET, 1 << pin);
}

pub(super) fn set(machine: &mut Machine, registers: &[(usize, u32)]) {
    for &(index, value) in registers {
        machine.cpu.set_register(index, value);
    }
}

/// `str r1, [r0]` for ever, with `between` cycles of NOPs in each turn.
fn toggling(between: usize) -> Vec<u16> {
    let mut program = vec![str_imm(1, 0, 0)];
    program.extend(std::iter::repeat_n(nop(), between));
    program.push(b(-2 * (between as i32 + 1)));
    program
}

fn toggler(between: usize, pin: u32) -> Machine {
    let mut machine = boot(&toggling(between), &[]);
    output(&mut machine, pin);
    set(&mut machine, &[(0, GPIO_OUT_XOR), (1, 1 << pin)]);
    machine
}

#[test]
fn a_run_stops_at_each_change_of_a_watched_pin() {
    let mut machine = toggler(5, 25);
    let watch = 1 << 25;
    // Each turn: the store on the I/O port, 1 cycle, five NOPs and the branch.
    for (turn, high) in [(0, watch), (1, 0), (2, watch)] {
        assert_eq!(machine.run(1000, watch), Stop::Changed(turn * 8 + 1));
        assert_eq!(machine.pins().high, high);
    }
    assert_eq!(machine.run(1000, 0), Stop::Reached);
    assert!((1000..1008).contains(&machine.cycle()));
}

#[test]
fn out_of_reset_every_pin_floats_but_for_its_pull_down() {
    let machine = boot(&[b(0)], &[]);
    let expected = Pins { pulled_down: 0x3FFF_FFFF, ..Pins::default() };
    assert_eq!(machine.pins(), expected);
}

#[test]
fn a_pin_is_driven_only_once_given_to_the_sio_and_enabled() {
    let mut machine = boot(&[b(0)], &[]);
    write(&mut machine, GPIO_OUT_SET, 1 << 3);
    write(&mut machine, GPIO_OE_SET, 1 << 3);
    assert_eq!(machine.pins().driven, 0);
    write(&mut machine, IO_BANK0 + 3 * 8 + 4, 5);
    assert_eq!((machine.pins().driven, machine.pins().high), (8, 8));
    // The pad's output disable is above all of it.
    write(&mut machine, PADS_BANK0 + 4 + 3 * 4, 0xD6);
    assert_eq!(machine.pins().driven, 0);
}

#[test]
fn a_register_of_the_apb_is_written_by_xor_set_and_clear() {
    let mut machine = boot(&[b(0)], &[]);
    let pad = PADS_BANK0 + 4;
    assert_eq!(read(&mut machine, pad), 0x56);
    write(&mut machine, pad + 0x2000, 0x08);
    write(&mut machine, pad + 0x3000, 0x04);
    assert_eq!(read(&mut machine, pad), 0x5A);
    write(&mut machine, pad + 0x1000, 0x18);
    assert_eq!(read(&mut machine, pad), 0x42);
    assert_eq!(machine.pins().pulled_up & 1, 0);
}

#[test]
fn an_input_is_read_through_an_enabled_pad() {
    let mut machine = boot(&[ldr_imm(1, 0, 0), b(-2)], &[]);
    set(&mut machine, &[(0, GPIO_IN)]);
    machine.set_inputs(1 << 7 | 1 << 8);
    write(&mut machine, PADS_BANK0 + 4 + 8 * 4, 0x16);
    machine.run(10, 0);
    assert_eq!(machine.cpu.register(1), 1 << 7);
}

#[test]
fn the_divider_gives_quotient_and_remainder_and_says_it_was_used() {
    let mut machine = boot(&[b(0)], &[]);
    let cases = [
        (0x60, 100, 7, 14, 2),
        (0x68, -100i32 as u32, 7, -14i32 as u32, -2i32 as u32),
        (0x60, 5, 0, u32::MAX, 5),
        (0x68, -5i32 as u32, 0, 1, -5i32 as u32),
        (0x68, 0x8000_0000, u32::MAX, 0x8000_0000, 0),
    ];
    for (base, dividend, divisor, quotient, remainder) in cases {
        write(&mut machine, SIO + base, dividend);
        write(&mut machine, SIO + base + 4, divisor);
        assert_eq!(read(&mut machine, SIO + 0x78), 3);
        assert_eq!(read(&mut machine, SIO + 0x74), remainder);
        assert_eq!(read(&mut machine, SIO + 0x70), quotient);
        assert_eq!(read(&mut machine, SIO + 0x78), 1);
    }
}

#[test]
fn a_spinlock_is_taken_once_until_it_is_released() {
    let mut machine = boot(&[b(0)], &[]);
    let lock = SIO + 0x100 + 31 * 4;
    assert_eq!(read(&mut machine, lock), 1 << 31);
    assert_eq!(read(&mut machine, lock), 0);
    assert_eq!(read(&mut machine, SIO + 0x5C), 1 << 31);
    write(&mut machine, lock, 1);
    assert_eq!(read(&mut machine, lock), 1 << 31);
}

#[test]
fn what_is_not_simulated_faults_the_program_that_reaches_for_it() {
    let mut machine = boot(&[ldr_imm(1, 0, 0), b(-2)], &[(3, &[movs(7, 9), b(0)])]);
    // The DMA controller.
    set(&mut machine, &[(0, 0x5000_0000)]);
    machine.run(100, 0);
    assert_eq!(machine.cpu.register(7), 9);
    assert_eq!(machine.fault(), None);
}

#[test]
fn a_fault_in_the_hard_fault_handler_locks_the_core() {
    let mut machine = boot(&[udf(0)], &[(3, &[udf(0)])]);
    assert_eq!(machine.run(100, 0), Stop::Fault(15));
    assert_eq!(machine.fault().map(|f| f.pc), Some(handler(3)));
    assert_eq!(machine.run(100, 0), Stop::Fault(15));
}

/// Start SysTick on the processor clock with its interrupt, then wait for ever.
fn ticking(reload: u32) -> Machine {
    // Toggle pin 0 from the handler: r0 and r1 are what was stacked.
    let handle: &[u16] = &[str_imm(1, 0, 0), bx(14)];
    let mut machine = boot(&[wfi(), b(-2)], &[(15, handle)]);
    output(&mut machine, 0);
    set(&mut machine, &[(0, GPIO_OUT_XOR), (1, 1)]);
    write(&mut machine, SYST_RVR, reload);
    write(&mut machine, SYST_CVR, 0);
    write(&mut machine, SYST_CSR, 7);
    machine
}

#[test]
fn systick_interrupts_once_a_period_and_a_sleeping_core_wakes_for_it() {
    let mut machine = ticking(999);
    // The period, the entry and the store.
    for turn in 1..=4 {
        assert_eq!(machine.run(1 << 30, 1), Stop::Changed(turn * 1000 + 16));
    }
}

#[test]
fn a_long_sleep_costs_no_instructions() {
    let mut machine = ticking(0x00FF_FFFF);
    // Ten seconds of the chip: 75 periods and a part.
    assert_eq!(machine.run(1_250_000_000, 0), Stop::Reached);
    assert_eq!(machine.cycle(), 1_250_000_000);
}

#[test]
fn systick_counts_down_and_says_when_it_passed_zero() {
    let mut machine = boot(&[b(0)], &[]);
    write(&mut machine, SYST_RVR, 3);
    write(&mut machine, SYST_CVR, 0);
    write(&mut machine, SYST_CSR, 5);
    let mut seen = Vec::new();
    for cycle in 0..10 {
        machine.chip.cycle = cycle;
        seen.push(read(&mut machine, SYST_CVR));
    }
    assert_eq!(seen, [0, 3, 2, 1, 0, 3, 2, 1, 0, 3]);
    assert_eq!(read(&mut machine, SYST_CSR), 0x1_0005);
    assert_eq!(read(&mut machine, SYST_CSR), 5);
    // Stopped, it holds its count; the reference clock counts microseconds.
    write(&mut machine, SYST_CSR, 0);
    machine.chip.cycle = 500;
    assert_eq!(read(&mut machine, SYST_CVR), 3);
    write(&mut machine, SYST_CSR, 1);
    machine.chip.cycle = 500 + 125;
    assert_eq!(read(&mut machine, SYST_CVR), 2);
}

#[test]
fn an_edge_on_a_pin_interrupts_a_sleeping_core() {
    // The handler clears the edge it was taken for, then toggles pin 0.
    let handle: &[u16] = &[str_imm(3, 2, 0), str_imm(1, 0, 0), bx(14)];
    let mut machine = boot(&[wfi(), b(-2)], &[(16 + 13, handle)]);
    output(&mut machine, 0);
    let rise = 8 << (6 * 4);
    set(&mut machine, &[(0, GPIO_OUT_XOR), (1, 1), (2, IO_BANK0 + 0xF0), (3, rise)]);
    write(&mut machine, IO_BANK0 + 0x100, rise);
    write(&mut machine, NVIC_ISER, 1 << 13);
    assert_eq!(machine.run(1000, 1), Stop::Reached);
    machine.set_inputs(1 << 6);
    // Woken at once: 15 cycles of entry, then the two stores.
    assert_eq!(machine.run(2000, 1), Stop::Changed(1000 + 15 + 2 + 1));
    // Still high: no edge, and it sleeps again.
    assert_eq!(machine.run(3000, 1), Stop::Reached);
}

#[test]
fn a_level_interrupt_comes_back_while_its_line_is_high() {
    let handle: &[u16] = &[str_imm(1, 0, 0), bx(14)];
    let mut machine = boot(&[b(0)], &[(16 + 13, handle)]);
    output(&mut machine, 0);
    set(&mut machine, &[(0, GPIO_OUT_XOR), (1, 1)]);
    write(&mut machine, IO_BANK0 + 0x100, 2 << (6 * 4));
    write(&mut machine, NVIC_ISER, 1 << 13);
    machine.set_inputs(1 << 6);
    for _ in 0..3 {
        assert!(matches!(machine.run(1000, 1), Stop::Changed(_)));
    }
    // Down while the handler runs: it is not taken again after it returns.
    machine.set_inputs(0);
    assert_eq!(machine.run(1000, 1), Stop::Reached);
}

#[test]
fn a_more_urgent_interrupt_takes_over_a_handler_and_an_equal_one_waits() {
    // Interrupt 0 pends 1 and then 2, and marks r7; 1 is its equal, 2 is above.
    let first: &[u16] = &[str_imm(1, 0, 0), str_imm(2, 0, 0), adds8(7, 1), bx(14)];
    // The log: each handler puts its number at the low end of r6.
    let log = |number: u16| [lsls(6, 6, 4), adds8(6, number), bx(14)];
    let outer: Vec<u16> = [&first[..3], &log(1)].concat();
    let mut machine = boot(&[b(0)], &[(16, &outer), (17, &log(2)), (18, &log(3))]);
    set(&mut machine, &[(0, NVIC_ISPR), (1, 1 << 1), (2, 1 << 2), (6, 0), (7, 0)]);
    write(&mut machine, NVIC_IPR, 0x00_40_80_80);
    write(&mut machine, NVIC_ISER, 7);
    write(&mut machine, NVIC_ISPR, 1);
    machine.run(200, 0);
    // 2 ran inside 0, then 0 ended, then 1.
    assert_eq!(machine.cpu.register(6), 0x312);
    assert_eq!(machine.cpu.exception(), 0);
}

#[test]
fn primask_holds_a_handler_back_but_not_the_waking() {
    let handle: &[u16] = &[movs(7, 1), bx(14)];
    let mut machine = boot(&[cpsid(), wfi(), movs(6, 1), cpsie(), b(0)], &[(16, handle)]);
    write(&mut machine, NVIC_ISER, 1);
    set(&mut machine, &[(6, 0), (7, 0)]);
    machine.run(100, 0);
    assert_eq!(machine.cpu.register(6), 0);
    write(&mut machine, NVIC_ISPR, 1);
    machine.run(200, 0);
    assert_eq!((machine.cpu.register(6), machine.cpu.register(7)), (1, 1));
}

#[test]
fn wfe_passes_once_after_an_event() {
    let mut machine = boot(&[sev(), wfe(), movs(6, 1), wfe(), movs(6, 2), b(0)], &[]);
    set(&mut machine, &[(6, 0)]);
    machine.run(100, 0);
    assert_eq!(machine.cpu.register(6), 1);
}

#[test]
fn svc_is_taken_at_once_and_returns_past_itself() {
    let handle: &[u16] = &[movs(7, 1), bx(14)];
    let mut machine = boot(&[svc(0), movs(6, 1), b(0)], &[(11, handle)]);
    set(&mut machine, &[(6, 0), (7, 0)]);
    machine.run(100, 0);
    assert_eq!((machine.cpu.register(6), machine.cpu.register(7)), (1, 1));
}

#[test]
fn a_copy_runs_on_without_touching_the_original() {
    // Count in SRAM and toggle a pin, each turn.
    let program = [ldr_imm(3, 2, 0), adds8(3, 1), str_imm(3, 2, 0), str_imm(1, 0, 0), b(-8)];
    let mut machine = boot(&program, &[]);
    output(&mut machine, 2);
    set(&mut machine, &[(0, GPIO_OUT_XOR), (1, 4), (2, SRAM_BASE)]);
    machine.run(1000, 4);
    let mut copy = machine.clone();
    copy.run(1000, 4);
    copy.run(1000, 4);
    assert_eq!(read(&mut machine, SRAM_BASE), 1);
    assert_eq!(read(&mut copy, SRAM_BASE), 3);
    assert_eq!(machine.pins().high, 4);
    // The original goes over the same ground and arrives at the same state.
    machine.run(1000, 4);
    machine.run(1000, 4);
    assert_eq!(read(&mut machine, SRAM_BASE), 3);
    assert_eq!((machine.cycle(), machine.pins()), (copy.cycle(), copy.pins()));
}

#[test]
fn with_sevonpend_a_disabled_interrupt_becoming_pending_ends_a_wfe() {
    let program = [wfe(), adds8(6, 1), b(-4)];
    for (sevonpend, woken) in [(0x10, 1), (0, 0)] {
        let mut machine = boot(&program, &[]);
        set(&mut machine, &[(6, 0)]);
        write(&mut machine, SCR, sevonpend);
        machine.run(100, 0);
        // Pended by a program, then by a pin's line: neither is enabled.
        write(&mut machine, NVIC_ISPR, 1 << 3);
        machine.run(200, 0);
        assert_eq!(machine.cpu.register(6), woken);
        write(&mut machine, IO_BANK0 + 0x100, 2 << (6 * 4));
        machine.set_inputs(1 << 6);
        machine.run(300, 0);
        assert_eq!(machine.cpu.register(6), 2 * woken);
        // Still pending: that is no new event.
        write(&mut machine, NVIC_ISPR, 1 << 3);
        machine.run(400, 0);
        assert_eq!(machine.cpu.register(6), 2 * woken);
    }
}

#[test]
fn an_event_that_comes_while_awake_passes_the_next_wfe() {
    let mut machine = boot(&[nop(), wfe(), movs(6, 1), wfe(), movs(6, 2), b(0)], &[]);
    set(&mut machine, &[(6, 0)]);
    write(&mut machine, SCR, 0x10);
    write(&mut machine, NVIC_ISPR, 1);
    machine.run(100, 0);
    assert_eq!(machine.cpu.register(6), 1);
}

#[test]
fn clearing_a_pending_interrupt_whose_line_is_high_leaves_it_pending() {
    let handle: &[u16] = &[str_imm(1, 0, 0), bx(14)];
    let mut machine = boot(&[b(0)], &[(16 + 13, handle)]);
    output(&mut machine, 0);
    set(&mut machine, &[(0, GPIO_OUT_XOR), (1, 1)]);
    write(&mut machine, IO_BANK0 + 0x100, 2 << (6 * 4));
    machine.set_inputs(1 << 6);
    write(&mut machine, NVIC_ICPR, 1 << 13);
    assert_eq!(read(&mut machine, NVIC_ISPR), 1 << 13);
    write(&mut machine, NVIC_ISER, 1 << 13);
    assert!(matches!(machine.run(1000, 1), Stop::Changed(_)));
    // With the line down it clears.
    write(&mut machine, 0xE000_E180, 1 << 13);
    machine.set_inputs(0);
    write(&mut machine, NVIC_ICPR, 1 << 13);
    assert_eq!(read(&mut machine, NVIC_ISPR), 0);
}

#[test]
fn a_pin_nothing_drives_reads_as_its_pad_pulls_it() {
    let mut machine = boot(&[b(-2)], &[]);
    // GP2's pad: an input, pulling up, down, neither and both.
    let pad = 0x4001_C00C;
    let level = |machine: &mut Machine| read(machine, SIO + 4) >> 2 & 1;
    machine.set_floating_inputs(0, 1 << 2);
    assert_eq!(level(&mut machine), 0);
    for (value, high) in [(0x48, 1), (0x44, 0), (0x40, 0)] {
        write(&mut machine, pad, value);
        assert_eq!(level(&mut machine), high, "pad {value:#x}");
    }
    // The bus keeper keeps what was last driven there.
    write(&mut machine, pad, 0x4C);
    for (driven, high) in [(1 << 2, 1), (0, 0)] {
        machine.set_inputs(driven);
        machine.set_floating_inputs(0, 1 << 2);
        assert_eq!(level(&mut machine), high);
    }
}

/// What TinyUSB's `rp2040_usb_init` does, with no computer on the port.
#[test]
fn a_program_that_sets_up_usb_carries_on_with_no_computer_on_the_port() {
    const REGISTERS: u32 = 0x5011_0000;
    const PACKETS: u32 = 0x5010_0000;
    const SET: u32 = 0x2000;
    let mut machine = boot(&[b(-2)], &[]);
    for at in (0..0x9C).step_by(4) {
        write(&mut machine, REGISTERS + at, 0);
    }
    for at in (0..0x1000).step_by(4) {
        write(&mut machine, PACKETS + at, 0);
    }
    machine.chip.write8(PACKETS + 0x101, 7).unwrap();
    assert_eq!(machine.chip.read16(PACKETS + 0x100), Ok(0x0700));
    assert_eq!(machine.chip.write8(PACKETS + 0x1000, 0), Err(BusFault));
    // A copy taken before a write keeps what it had.
    let before = machine.clone();
    write(&mut machine, PACKETS + 0x100, 1);
    assert_eq!(read(&mut before.clone(), PACKETS + 0x100), 0x0700);

    // Powering the port down is not using it.
    write(&mut machine, REGISTERS + 0x4C, 1 << 18);
    write(&mut machine, REGISTERS + SET + 0x4C, 1 << 16);
    assert_eq!(read(&mut machine, REGISTERS + 0x4C), 1 << 18 | 1 << 16);
    assert_eq!(machine.usb_since(), None);
    write(&mut machine, REGISTERS + 0x40, 1);
    assert_eq!(machine.usb_since(), Some(machine.cycle()));
    // Nothing is connected: no status and no interrupt.
    write(&mut machine, REGISTERS + 0x50, u32::MAX);
    assert_eq!(read(&mut machine, REGISTERS + 0x50), 0);
    assert_eq!(read(&mut machine, REGISTERS + 0x98), 0);
}
