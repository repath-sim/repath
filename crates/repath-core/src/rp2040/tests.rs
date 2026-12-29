//! The core against the ARMv6-M manual: what each instruction leaves in the
//! registers, the flags and memory, what it costs, and how exceptions stack.

use super::asm::*;
use super::{Bus, Cpu, FLASH_BASE, LR, Memory, PC, SP, SRAM_BASE, SRAM_SIZE, Trap};

/// Where a test program starts, past a vector table of 48 words.
const CODE: u32 = FLASH_BASE + 0x100;
const STACK: u32 = SRAM_BASE + SRAM_SIZE;
/// Where the handler of exception `n` is put: a kilobyte apart from the program.
const fn handler(n: u32) -> u32 {
    FLASH_BASE + 0x1000 + n * 0x40
}

struct Core {
    cpu: Cpu,
    memory: Memory,
}

/// A core at the reset of a flash holding `program` at [`CODE`] and `handlers`.
fn boot_with(program: &[u16], handlers: &[(u32, &[u16])]) -> Core {
    let mut image = vec![0u8; 0x2000];
    let mut word = |at: usize, value: u32| image[at..at + 4].copy_from_slice(&value.to_le_bytes());
    word(0, STACK);
    word(4, CODE | 1);
    for n in 2..48 {
        word(n as usize * 4, handler(n) | 1);
    }
    let mut code = |at: u32, halves: &[u16]| {
        let from = (at - FLASH_BASE) as usize;
        for (i, half) in halves.iter().enumerate() {
            image[from + i * 2..from + i * 2 + 2].copy_from_slice(&half.to_le_bytes());
        }
    };
    code(CODE, program);
    for (n, body) in handlers {
        code(handler(*n), body);
    }
    let mut memory = Memory::new(image.into());
    let cpu = Cpu::reset(&mut memory, FLASH_BASE).expect("a vector table");
    Core { cpu, memory }
}

fn boot(program: &[u16]) -> Core {
    boot_with(program, &[])
}

impl Core {
    fn step(&mut self) -> (u32, Trap) {
        self.cpu.step(&mut self.memory)
    }

    /// Run `count` instructions that only do their own work, and say the cycles.
    fn run(&mut self, count: usize) -> u32 {
        (0..count)
            .map(|i| {
                let (cycles, trap) = self.step();
                assert_eq!(trap, Trap::None, "instruction {i}");
                cycles
            })
            .sum()
    }

    fn set(&mut self, registers: &[(usize, u32)]) {
        for &(index, value) in registers {
            self.cpu.set_register(index, value);
        }
    }

    fn reg(&self, index: usize) -> u32 {
        self.cpu.register(index)
    }

    /// N, Z, C and V, in the four low bits.
    fn flags(&self) -> u32 {
        self.cpu.xpsr() >> 28
    }

    fn word(&mut self, address: u32) -> u32 {
        self.memory.read32(address).expect("memory")
    }
}

/// The registers and flags after one instruction on `registers`.
fn after(op: u16, registers: &[(usize, u32)]) -> Core {
    let mut core = boot(&[op]);
    core.set(registers);
    core.run(1);
    core
}

const N: u32 = 0b1000;
const Z: u32 = 0b0100;
const C: u32 = 0b0010;
const V: u32 = 0b0001;

#[test]
fn a_reset_takes_the_stack_and_the_entry_from_the_vector_table() {
    let core = boot(&[nop()]);
    assert_eq!(core.reg(SP), STACK);
    assert_eq!(core.reg(PC), CODE);
    assert_eq!(core.reg(LR), u32::MAX);
    assert_eq!(core.cpu.exception(), 0);
}

#[test]
fn adding_sets_carry_out_and_signed_overflow() {
    let cases = [
        (1, 1, 2, 0),
        (0xFFFF_FFFF, 1, 0, Z | C),
        (0x7FFF_FFFF, 1, 0x8000_0000, N | V),
        (0x8000_0000, 0x8000_0000, 0, Z | C | V),
    ];
    for (a, b, sum, flags) in cases {
        for op in [adds(0, 1, 2), cmn(1, 2)] {
            let core = after(op, &[(1, a), (2, b)]);
            assert_eq!(core.flags(), flags, "{a:#x} + {b:#x}");
            let kept = if op == cmn(1, 2) { 0 } else { sum };
            assert_eq!(core.reg(0), kept);
        }
    }
}

#[test]
fn subtracting_leaves_the_carry_clear_on_a_borrow() {
    let cases = [
        (5, 5, 0, Z | C),
        (0, 1, 0xFFFF_FFFF, N),
        (0x8000_0000, 1, 0x7FFF_FFFF, C | V),
        (1, 0x8000_0000, 0x8000_0001, N | V),
    ];
    for (a, b, difference, flags) in cases {
        let core = after(subs(0, 1, 2), &[(1, a), (2, b)]);
        assert_eq!((core.reg(0), core.flags()), (difference, flags), "{a:#x} - {b:#x}");
        let core = after(cmp(1, 2), &[(1, a), (2, b)]);
        assert_eq!((core.reg(1), core.flags()), (a, flags));
    }
    assert_eq!(after(rsbs(0, 1), &[(1, 1)]).reg(0), 0xFFFF_FFFF);
    assert_eq!(after(rsbs(0, 1), &[(1, 0)]).flags(), Z | C);
}

#[test]
fn the_immediate_forms_add_and_subtract_and_move() {
    assert_eq!(after(adds3(0, 1, 7), &[(1, 10)]).reg(0), 17);
    assert_eq!(after(subs3(0, 1, 7), &[(1, 10)]).reg(0), 3);
    assert_eq!(after(adds8(3, 255), &[(3, 1)]).reg(3), 256);
    assert_eq!(after(subs8(3, 255), &[(3, 255)]).flags(), Z | C);
    assert_eq!(after(cmp_imm(3, 4), &[(3, 3)]).flags(), N);
    let core = after(movs(5, 200), &[]);
    assert_eq!((core.reg(5), core.flags()), (200, 0));
}

#[test]
fn a_carry_runs_through_a_long_addition_and_subtraction() {
    // {r1, r0} + {r3, r2}, then back.
    let mut core = boot(&[adds(0, 0, 2), adcs(1, 3), subs(0, 0, 2), sbcs(1, 3)]);
    core.set(&[(0, 0xFFFF_FFFF), (1, 1), (2, 2), (3, 3)]);
    core.run(2);
    assert_eq!((core.reg(1), core.reg(0)), (5, 1));
    core.run(2);
    assert_eq!((core.reg(1), core.reg(0)), (1, 0xFFFF_FFFF));
}

#[test]
fn shifts_by_an_immediate_put_the_last_bit_out_in_the_carry() {
    let core = after(lsls(0, 1, 4), &[(1, 0x1800_0001)]);
    assert_eq!((core.reg(0), core.flags()), (0x8000_0010, N | C));
    // By 32, which the encoding writes as 0.
    let core = after(lsrs(0, 1, 32), &[(1, 0x8000_0000)]);
    assert_eq!((core.reg(0), core.flags()), (0, Z | C));
    let core = after(asrs(0, 1, 32), &[(1, 0x8000_0000)]);
    assert_eq!((core.reg(0), core.flags()), (0xFFFF_FFFF, N | C));
    let core = after(asrs(0, 1, 1), &[(1, 0x8000_0003)]);
    assert_eq!((core.reg(0), core.flags()), (0xC000_0001, N | C));
}

#[test]
fn shifts_by_a_register_take_its_low_byte_and_go_past_32() {
    // Value, amount, then result and carry of LSL, LSR, ASR and ROR, starting
    // with the carry set.
    let value = 0x8000_0001;
    let cases: [(u32, [(u32, bool); 4]); 5] = [
        (0, [(value, true); 4]),
        (1, [(2, true), (0x4000_0000, true), (0xC000_0000, true), (0xC000_0000, true)]),
        (32, [(0, true), (0, true), (0xFFFF_FFFF, true), (value, true)]),
        (33, [(0, false), (0, false), (0xFFFF_FFFF, true), (0xC000_0000, true)]),
        (0x100, [(value, true); 4]),
    ];
    for (by, expected) in cases {
        let ops = [lsls_reg(0, 1), lsrs_reg(0, 1), asrs_reg(0, 1), rors(0, 1)];
        for (op, (result, carry)) in ops.into_iter().zip(expected) {
            // CMP r2, r2 sets the carry.
            let mut core = boot(&[cmp(2, 2), op]);
            core.set(&[(0, value), (1, by)]);
            core.run(2);
            assert_eq!((core.reg(0), core.flags() & C != 0), (result, carry), "{op:#06x} by {by}");
        }
    }
}

#[test]
fn logic_and_multiplication_set_n_and_z_alone() {
    let registers = [(0, 0xF0F0_0000), (1, 0xFF00_0000)];
    for (op, result) in [
        (ands(0, 1), 0xF000_0000),
        (eors(0, 1), 0x0FF0_0000),
        (orrs(0, 1), 0xFFF0_0000),
        (bics(0, 1), 0x00F0_0000),
        (mvns(0, 1), 0x00FF_FFFF),
    ] {
        let core = after(op, &registers);
        assert_eq!(core.reg(0), result, "{op:#06x}");
        assert_eq!(core.flags(), if result >> 31 != 0 { N } else { 0 });
    }
    let core = after(tst(0, 1), &[(0, 1), (1, 2)]);
    assert_eq!((core.reg(0), core.flags()), (1, Z));
    assert_eq!(after(muls(0, 1), &[(0, 0x1_0001), (1, 0x1_0001)]).reg(0), 0x2_0001);
}

#[test]
fn the_high_registers_move_add_and_compare_without_flags_but_cmp() {
    let core = after(mov(8, 1), &[(1, 7)]);
    assert_eq!((core.reg(8), core.flags()), (7, 0));
    assert_eq!(after(add_any(8, 9), &[(8, 2), (9, 3)]).reg(8), 5);
    assert_eq!(after(cmp_any(8, 9), &[(8, 3), (9, 3)]).flags(), Z | C);
    // The program counter reads as the instruction's address plus four.
    assert_eq!(after(mov(0, 15), &[]).reg(0), CODE + 4);
    // The stack pointer keeps to words.
    assert_eq!(after(mov(13, 0), &[(0, STACK - 5)]).reg(SP), STACK - 8);
    let mut core = boot(&[mov(15, 0)]);
    core.set(&[(0, CODE + 0x41)]);
    assert_eq!(core.run(1), 2);
    assert_eq!(core.reg(PC), CODE + 0x40);
}

#[test]
fn loads_and_stores_of_each_size_extend_as_they_say() {
    let at = SRAM_BASE + 0x100;
    let mut core = boot(&[
        str_reg(0, 1, 2),
        ldrb_reg(3, 1, 2),
        ldrsb_reg(4, 1, 2),
        ldrh_reg(5, 1, 2),
        ldrsh_reg(6, 1, 2),
        ldr_reg(7, 1, 2),
    ]);
    core.set(&[(0, 0x1234_F6F5), (1, at - 4), (2, 4)]);
    core.run(6);
    assert_eq!(core.reg(3), 0xF5);
    assert_eq!(core.reg(4), 0xFFFF_FFF5);
    assert_eq!(core.reg(5), 0xF6F5);
    assert_eq!(core.reg(6), 0xFFFF_F6F5);
    assert_eq!(core.reg(7), 0x1234_F6F5);

    let mut core = boot(&[
        str_imm(0, 1, 8),
        strh_imm(0, 1, 12),
        strb_imm(0, 1, 15),
        strh_reg(0, 1, 2),
        strb_reg(0, 1, 3),
        ldr_imm(4, 1, 8),
        ldr_imm(5, 1, 12),
        ldrh_imm(6, 1, 16),
        ldrb_imm(7, 1, 19),
    ]);
    core.set(&[(0, 0xAABB_CCDD), (1, at), (2, 16), (3, 19)]);
    core.run(9);
    assert_eq!(core.reg(4), 0xAABB_CCDD);
    assert_eq!(core.reg(5), 0xDD00_CCDD);
    assert_eq!(core.reg(6), 0xCCDD);
    assert_eq!(core.reg(7), 0xDD);
}

#[test]
fn literals_and_addresses_count_from_the_next_word() {
    // From an address that is not a multiple of four: the base rounds down.
    let mut core =
        boot(&[nop(), ldr_literal(0, 2), adr(1, 2), nop(), nop(), nop(), 0x5678, 0x1234]);
    core.run(3);
    assert_eq!(core.reg(0), 0x1234_5678);
    assert_eq!(core.reg(1), CODE + 16);
}

#[test]
fn the_stack_pointer_is_added_to_and_stored_through() {
    let mut core = boot(&[sub_sp(16), str_sp(0, 4), add_from_sp(1, 4), ldr_sp(2, 4), add_sp(16)]);
    core.set(&[(0, 99)]);
    core.run(5);
    assert_eq!(core.reg(1), STACK - 12);
    assert_eq!(core.reg(2), 99);
    assert_eq!(core.reg(SP), STACK);
}

#[test]
fn a_push_puts_the_lowest_register_lowest_and_a_pop_gives_them_back() {
    let mut core = boot(&[push(0b1010_0010, true), pop(0b0001_1100, false)]);
    core.set(&[(1, 11), (5, 55), (7, 77), (LR, 141)]);
    assert_eq!(core.run(1), 5);
    assert_eq!(core.reg(SP), STACK - 16);
    for (i, value) in [11, 55, 77, 141].into_iter().enumerate() {
        assert_eq!(core.word(STACK - 16 + i as u32 * 4), value);
    }
    assert_eq!(core.run(1), 4);
    assert_eq!([core.reg(2), core.reg(3), core.reg(4)], [11, 55, 77]);
    assert_eq!(core.reg(SP), STACK - 4);
}

#[test]
fn a_pop_of_the_program_counter_branches_to_thumb_code() {
    let mut core = boot(&[pop(1, true)]);
    core.set(&[(SP, STACK - 8)]);
    core.memory.write32(STACK - 8, 5).unwrap();
    core.memory.write32(STACK - 4, CODE + 0x21).unwrap();
    assert_eq!(core.run(1), 5);
    assert_eq!((core.reg(0), core.reg(PC), core.reg(SP)), (5, CODE + 0x20, STACK));
}

#[test]
fn a_load_or_store_of_several_writes_the_base_back_unless_it_was_loaded() {
    let at = SRAM_BASE + 0x200;
    let mut core = boot(&[stmia(0, 0b0110), ldmia(3, 0b0001_1000), ldmia(1, 0b0110_0000)]);
    core.set(&[(0, at), (1, 10), (2, 20), (3, at)]);
    assert_eq!(core.run(1), 3);
    assert_eq!(core.reg(0), at + 8);
    assert_eq!([core.word(at), core.word(at + 4)], [10, 20]);
    // R3 is the base and in the list: it keeps the word it loaded.
    core.run(1);
    assert_eq!((core.reg(3), core.reg(4)), (10, 20));
    core.set(&[(1, at)]);
    core.run(1);
    assert_eq!((core.reg(5), core.reg(6), core.reg(1)), (10, 20, at + 8));
}

#[test]
fn extensions_and_byte_reversals() {
    let registers = [(1, 0x1122_C384)];
    for (op, result) in [
        (sxth(0, 1), 0xFFFF_C384),
        (sxtb(0, 1), 0xFFFF_FF84),
        (uxth(0, 1), 0x0000_C384),
        (uxtb(0, 1), 0x0000_0084),
        (rev(0, 1), 0x84C3_2211),
        (rev16(0, 1), 0x2211_84C3),
        (revsh(0, 1), 0xFFFF_84C3),
    ] {
        assert_eq!(after(op, &registers).reg(0), result, "{op:#06x}");
    }
}

#[test]
fn each_condition_branches_when_the_comparison_it_names_holds() {
    let values: [u32; 6] = [0, 1, 2, 0x7FFF_FFFF, 0x8000_0000, 0xFFFF_FFFF];
    for a in values {
        for b in values {
            let (sa, sb) = (a as i32, b as i32);
            let difference = a.wrapping_sub(b) as i32;
            let overflow = sa.checked_sub(sb).is_none();
            let holds = [
                a == b,
                a != b,
                a >= b,
                a < b,
                difference < 0,
                difference >= 0,
                overflow,
                !overflow,
                a > b,
                a <= b,
                sa >= sb,
                sa < sb,
                sa > sb,
                sa <= sb,
            ];
            for (condition, holds) in (0..).zip(holds) {
                let mut core = boot(&[cmp(0, 1), b_if(condition, 0x40)]);
                core.set(&[(0, a), (1, b)]);
                core.run(1);
                let cycles = core.run(1);
                let target = if holds { CODE + 2 + 0x40 } else { CODE + 4 };
                assert_eq!(
                    (core.reg(PC), cycles),
                    (target, if holds { 2 } else { 1 }),
                    "b{} after comparing {a:#x} with {b:#x}",
                    CONDITIONS[condition as usize]
                );
            }
        }
    }
}

#[test]
fn branches_and_calls_go_forwards_and_back() {
    let mut core = boot(&[movs(0, 3), subs8(0, 1), b_if(1, -2), b(-2)]);
    core.run(1 + 3 * 2);
    assert_eq!((core.reg(0), core.reg(PC)), (0, CODE + 6));

    for far in [0x40, -0x40, 0x12_3456, -0x40_0000, 0xC0_0000] {
        let [first, second] = bl(far);
        let mut core = boot(&[first, second]);
        assert_eq!(core.run(1), 3);
        assert_eq!(core.reg(PC), CODE.wrapping_add(far as u32), "bl {far:#x}");
        assert_eq!(core.reg(LR), (CODE + 4) | 1);
    }

    let mut core = boot(&[blx(0), nop(), bx(LR as u16)]);
    core.set(&[(0, (CODE + 4) | 1)]);
    assert_eq!(core.run(1), 2);
    assert_eq!(core.reg(LR), (CODE + 2) | 1);
    core.run(1);
    assert_eq!(core.reg(PC), CODE + 2);
}

/// A program and the registers it starts with.
type Faulting<'a> = (&'a [u16], &'a [(usize, u32)]);

#[test]
fn what_does_not_exist_or_cannot_be_reached_faults_where_it_is() {
    let programs: [Faulting; 8] = [
        (&[udf(0)], &[]),
        (&[0xE800, 0], &[]),
        (&[0xF7F0, 0xA000], &[]),
        (&[bx(0)], &[(0, CODE)]),
        (&[blx(0)], &[(0, CODE)]),
        (&[ldr_imm(0, 1, 0)], &[(1, SRAM_BASE + 2)]),
        (&[strh_imm(0, 1, 0)], &[(1, SRAM_BASE + 1)]),
        (&[ldr_imm(0, 1, 0)], &[(1, 0x6000_0000)]),
    ];
    for (program, registers) in programs {
        let mut core = boot(program);
        core.set(registers);
        assert_eq!(core.step(), (0, Trap::HardFault), "{program:x?}");
        assert_eq!(core.reg(PC), CODE);
    }
    let mut core = boot(&[bkpt(0)]);
    assert_eq!(core.step(), (0, Trap::Bkpt));
    assert_eq!(core.reg(PC), CODE);
}

#[test]
fn waits_events_and_supervisor_calls_are_left_to_the_chip() {
    let mut core = boot(&[wfi(), wfe(), sev(), svc(1), nop()]);
    assert_eq!(core.step(), (2, Trap::Wfi));
    assert_eq!(core.step(), (2, Trap::Wfe));
    assert_eq!(core.step(), (1, Trap::Sev));
    assert_eq!(core.step(), (0, Trap::Svc));
    assert_eq!(core.reg(PC), CODE + 8);
    assert_eq!(core.run(1), 1);
}

#[test]
fn the_special_registers_are_read_and_written() {
    let program = [
        &msr(APSR, 0)[..],
        &mrs(1, XPSR),
        &[cpsid()],
        &mrs(2, PRIMASK),
        &[cpsie()],
        &mrs(3, PRIMASK),
        &msr(PSP, 4),
        &mrs(5, PSP),
        &msr(CONTROL, 6),
        &[mov(7, 13)],
        &mrs(8, MSP),
        &mrs(9, IPSR),
        &dsb(),
        &dmb(),
        &isb(),
    ]
    .concat();
    let mut core = boot(&program);
    core.set(&[(0, 0xF000_0000), (4, SRAM_BASE + 0x1003), (6, 2)]);
    // Twelve of the 32-bit instructions at 3 cycles, and CPSID, CPSIE and MOV at 1.
    assert_eq!(core.run(15), 39);
    assert_eq!(core.reg(1), 0xF000_0000);
    assert_eq!((core.reg(2), core.reg(3)), (1, 0));
    assert_eq!(core.reg(5), SRAM_BASE + 0x1000);
    // SPSEL: the thread is now on the process stack.
    assert_eq!(core.reg(7), SRAM_BASE + 0x1000);
    assert_eq!(core.reg(8), STACK);
    assert_eq!(core.reg(9), 0);
    assert_eq!(core.cpu.control(), 2);
}

#[test]
fn an_unprivileged_thread_cannot_mask_or_move_the_main_stack() {
    let program = [
        &msr(CONTROL, 0)[..],
        &[cpsid()],
        &msr(PRIMASK, 1),
        &msr(MSP, 1),
        &msr(CONTROL, 2),
        &mrs(3, MSP),
    ]
    .concat();
    let mut core = boot(&program);
    core.set(&[(0, 1), (1, 1)]);
    core.run(6);
    assert!(!core.cpu.masked());
    assert_eq!(core.cpu.main_stack(), STACK);
    assert_eq!(core.cpu.control(), 1);
    assert_eq!(core.reg(3), 0);
}

#[test]
fn an_exception_stacks_eight_words_and_its_return_restores_them() {
    let mut core = boot_with(&[cmp(0, 0), nop()], &[(11, &[movs(0, 0), bx(LR as u16)])]);
    core.set(&[(0, 10), (1, 11), (2, 12), (3, 13), (12, 22), (LR, 24)]);
    core.run(1);
    core.cpu.enter(&mut core.memory, 11, FLASH_BASE).unwrap();
    let frame = STACK - 32;
    let stacked: Vec<u32> = (0..8).map(|i| core.word(frame + i * 4)).collect();
    // R0-R3, R12, LR, the return address and xPSR with Z, C and the T bit.
    assert_eq!(stacked, [10, 11, 12, 13, 22, 24, CODE + 2, 0x6100_0000]);
    assert_eq!(core.reg(LR), 0xFFFF_FFF9);
    assert_eq!((core.reg(PC), core.reg(SP)), (handler(11), frame));
    assert_eq!(core.cpu.exception(), 11);

    core.run(1);
    core.set(&[(1, 0), (12, 0)]);
    assert_eq!(core.step(), (15, Trap::Returned(11)));
    assert_eq!([core.reg(0), core.reg(1), core.reg(12), core.reg(LR)], [10, 11, 22, 24]);
    assert_eq!((core.reg(PC), core.reg(SP)), (CODE + 2, STACK));
    assert_eq!((core.cpu.exception(), core.flags()), (0, Z | C));
}

#[test]
fn a_frame_on_a_stack_off_eight_bytes_is_aligned_and_marked() {
    let mut core = boot_with(&[nop()], &[(15, &[bx(LR as u16)])]);
    core.set(&[(SP, STACK - 4)]);
    core.cpu.enter(&mut core.memory, 15, FLASH_BASE).unwrap();
    assert_eq!(core.reg(SP), STACK - 40);
    assert_eq!(core.word(STACK - 40 + 28), 0x0100_0200);
    core.step();
    assert_eq!(core.reg(SP), STACK - 4);
}

#[test]
fn a_thread_on_its_process_stack_comes_back_to_it() {
    let process = SRAM_BASE + 0x1000;
    let program = [&msr(PSP, 0)[..], &msr(CONTROL, 1), &[nop()]].concat();
    let mut core = boot_with(&program, &[(16, &[push(0, true), pop(0, true)])]);
    core.set(&[(0, process), (1, 2)]);
    core.run(2);
    core.cpu.enter(&mut core.memory, 16, FLASH_BASE).unwrap();
    assert_eq!(core.reg(LR), 0xFFFF_FFFD);
    // The handler is on the main stack; the frame is on the process one.
    assert_eq!(core.reg(SP), STACK);
    assert_eq!(core.cpu.process_stack(), process - 32);
    assert_eq!(core.cpu.control(), 0);
    core.run(1);
    assert_eq!(core.step(), (15, Trap::Returned(16)));
    assert_eq!(core.reg(SP), process);
    assert_eq!(core.cpu.main_stack(), STACK);
    assert_eq!(core.cpu.control(), 2);
}

#[test]
fn a_handler_taken_over_returns_to_the_handler() {
    let mut core = boot_with(&[nop()], &[(3, &[bx(LR as u16)]), (16, &[nop()])]);
    core.cpu.enter(&mut core.memory, 16, FLASH_BASE).unwrap();
    core.cpu.enter(&mut core.memory, 3, FLASH_BASE).unwrap();
    assert_eq!(core.reg(LR), 0xFFFF_FFF1);
    assert_eq!(core.step(), (15, Trap::Returned(3)));
    assert_eq!(core.cpu.exception(), 16);
    assert_eq!(core.reg(PC), handler(16));
}

#[test]
fn the_cycles_are_those_of_the_cortex_m0_plus() {
    let port = 0xD000_0000;
    let cases: [(u16, u32); 9] = [
        (nop(), 1),
        (adds(0, 0, 0), 1),
        (muls(0, 0), 1),
        (ldr_imm(0, 1, 0), 2),
        (str_imm(0, 1, 0), 2),
        (stmia(1, 0b111), 4),
        (push(0b11, false), 3),
        (b(8), 2),
        (cpsid(), 1),
    ];
    for (op, cycles) in cases {
        let mut core = boot(&[op]);
        core.set(&[(1, SRAM_BASE)]);
        assert_eq!(core.run(1), cycles, "{op:#06x}");
    }
    // The I/O port is reached in one cycle.
    let mut core = boot(&[ldr_imm(0, 1, 0)]);
    core.set(&[(1, port)]);
    let mut port_bus = Port(core.memory.clone());
    assert_eq!(core.cpu.step(&mut port_bus), (1, Trap::None));
}

/// The memory with a word of zeros at the I/O port.
struct Port(Memory);

impl Bus for Port {
    fn read8(&mut self, address: u32) -> Result<u8, super::BusFault> {
        self.0.read8(address)
    }
    fn read16(&mut self, address: u32) -> Result<u16, super::BusFault> {
        self.0.read16(address)
    }
    fn read32(&mut self, address: u32) -> Result<u32, super::BusFault> {
        if address == 0xD000_0000 {
            return Ok(0);
        }
        self.0.read32(address)
    }
    fn write8(&mut self, address: u32, value: u8) -> Result<(), super::BusFault> {
        self.0.write8(address, value)
    }
    fn write16(&mut self, address: u32, value: u16) -> Result<(), super::BusFault> {
        self.0.write16(address, value)
    }
    fn write32(&mut self, address: u32, value: u32) -> Result<(), super::BusFault> {
        self.0.write32(address, value)
    }
}
