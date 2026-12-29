//! A hand assembler for the tests: each function is one encoding of the ARMv6-M
//! Architecture Reference Manual, chapter A6, with its operand bits where that
//! page puts them. No toolchain is needed to write a test program.

/// Three registers or fields of three bits: `second` at bit 3, `third` at bit 6.
fn three(base: u16, first: u16, second: u16, third: u16) -> u16 {
    base | third << 6 | second << 3 | first
}

/// A register at bit 8 and an eight-bit immediate.
fn wide_imm(base: u16, d: u16, imm8: u16) -> u16 {
    base | d << 8 | imm8
}

pub fn lsls(d: u16, m: u16, by: u16) -> u16 {
    three(0x0000, d, m, by & 31)
}
/// `by` is 1 to 32.
pub fn lsrs(d: u16, m: u16, by: u16) -> u16 {
    three(0x0800, d, m, by & 31)
}
pub fn asrs(d: u16, m: u16, by: u16) -> u16 {
    three(0x1000, d, m, by & 31)
}
pub fn adds(d: u16, n: u16, m: u16) -> u16 {
    three(0x1800, d, n, m)
}
pub fn subs(d: u16, n: u16, m: u16) -> u16 {
    three(0x1A00, d, n, m)
}
pub fn adds3(d: u16, n: u16, imm3: u16) -> u16 {
    three(0x1C00, d, n, imm3)
}
pub fn subs3(d: u16, n: u16, imm3: u16) -> u16 {
    three(0x1E00, d, n, imm3)
}
pub fn movs(d: u16, imm8: u16) -> u16 {
    wide_imm(0x2000, d, imm8)
}
pub fn cmp_imm(n: u16, imm8: u16) -> u16 {
    wide_imm(0x2800, n, imm8)
}
pub fn adds8(d: u16, imm8: u16) -> u16 {
    wide_imm(0x3000, d, imm8)
}
pub fn subs8(d: u16, imm8: u16) -> u16 {
    wide_imm(0x3800, d, imm8)
}

/// The data-processing group: `0100 00 opcode m dn`.
fn data(opcode: u16, dn: u16, m: u16) -> u16 {
    0x4000 | opcode << 6 | m << 3 | dn
}
pub fn ands(dn: u16, m: u16) -> u16 {
    data(0, dn, m)
}
pub fn eors(dn: u16, m: u16) -> u16 {
    data(1, dn, m)
}
pub fn lsls_reg(dn: u16, m: u16) -> u16 {
    data(2, dn, m)
}
pub fn lsrs_reg(dn: u16, m: u16) -> u16 {
    data(3, dn, m)
}
pub fn asrs_reg(dn: u16, m: u16) -> u16 {
    data(4, dn, m)
}
pub fn adcs(dn: u16, m: u16) -> u16 {
    data(5, dn, m)
}
pub fn sbcs(dn: u16, m: u16) -> u16 {
    data(6, dn, m)
}
pub fn rors(dn: u16, m: u16) -> u16 {
    data(7, dn, m)
}
pub fn tst(n: u16, m: u16) -> u16 {
    data(8, n, m)
}
pub fn rsbs(d: u16, n: u16) -> u16 {
    data(9, d, n)
}
pub fn cmp(n: u16, m: u16) -> u16 {
    data(10, n, m)
}
pub fn cmn(n: u16, m: u16) -> u16 {
    data(11, n, m)
}
pub fn orrs(dn: u16, m: u16) -> u16 {
    data(12, dn, m)
}
pub fn muls(dn: u16, m: u16) -> u16 {
    data(13, dn, m)
}
pub fn bics(dn: u16, m: u16) -> u16 {
    data(14, dn, m)
}
pub fn mvns(d: u16, m: u16) -> u16 {
    data(15, d, m)
}

/// `ADD`, `CMP` and `MOV` on any of the sixteen registers.
fn high(base: u16, dn: u16, m: u16) -> u16 {
    base | (dn & 8) << 4 | m << 3 | (dn & 7)
}
pub fn add_any(dn: u16, m: u16) -> u16 {
    high(0x4400, dn, m)
}
pub fn cmp_any(n: u16, m: u16) -> u16 {
    high(0x4500, n, m)
}
pub fn mov(d: u16, m: u16) -> u16 {
    high(0x4600, d, m)
}
pub fn bx(m: u16) -> u16 {
    0x4700 | m << 3
}
pub fn blx(m: u16) -> u16 {
    0x4780 | m << 3
}

/// `words` words past the instruction's address plus four, rounded down.
pub fn ldr_literal(t: u16, words: u16) -> u16 {
    wide_imm(0x4800, t, words)
}
pub fn str_reg(t: u16, n: u16, m: u16) -> u16 {
    three(0x5000, t, n, m)
}
pub fn strh_reg(t: u16, n: u16, m: u16) -> u16 {
    three(0x5200, t, n, m)
}
pub fn strb_reg(t: u16, n: u16, m: u16) -> u16 {
    three(0x5400, t, n, m)
}
pub fn ldrsb_reg(t: u16, n: u16, m: u16) -> u16 {
    three(0x5600, t, n, m)
}
pub fn ldr_reg(t: u16, n: u16, m: u16) -> u16 {
    three(0x5800, t, n, m)
}
pub fn ldrh_reg(t: u16, n: u16, m: u16) -> u16 {
    three(0x5A00, t, n, m)
}
pub fn ldrb_reg(t: u16, n: u16, m: u16) -> u16 {
    three(0x5C00, t, n, m)
}
pub fn ldrsh_reg(t: u16, n: u16, m: u16) -> u16 {
    three(0x5E00, t, n, m)
}

/// Offsets are in bytes, a multiple of the size.
fn offset(base: u16, t: u16, n: u16, imm5: u16) -> u16 {
    base | imm5 << 6 | n << 3 | t
}
pub fn str_imm(t: u16, n: u16, at: u16) -> u16 {
    offset(0x6000, t, n, at / 4)
}
pub fn ldr_imm(t: u16, n: u16, at: u16) -> u16 {
    offset(0x6800, t, n, at / 4)
}
pub fn strb_imm(t: u16, n: u16, at: u16) -> u16 {
    offset(0x7000, t, n, at)
}
pub fn ldrb_imm(t: u16, n: u16, at: u16) -> u16 {
    offset(0x7800, t, n, at)
}
pub fn strh_imm(t: u16, n: u16, at: u16) -> u16 {
    offset(0x8000, t, n, at / 2)
}
pub fn ldrh_imm(t: u16, n: u16, at: u16) -> u16 {
    offset(0x8800, t, n, at / 2)
}
pub fn str_sp(t: u16, at: u16) -> u16 {
    wide_imm(0x9000, t, at / 4)
}
pub fn ldr_sp(t: u16, at: u16) -> u16 {
    wide_imm(0x9800, t, at / 4)
}
pub fn adr(d: u16, words: u16) -> u16 {
    wide_imm(0xA000, d, words)
}
pub fn add_from_sp(d: u16, bytes: u16) -> u16 {
    wide_imm(0xA800, d, bytes / 4)
}
pub fn add_sp(bytes: u16) -> u16 {
    0xB000 | (bytes / 4)
}
pub fn sub_sp(bytes: u16) -> u16 {
    0xB080 | (bytes / 4)
}
pub fn sxth(d: u16, m: u16) -> u16 {
    three(0xB200, d, m, 0)
}
pub fn sxtb(d: u16, m: u16) -> u16 {
    three(0xB240, d, m, 0)
}
pub fn uxth(d: u16, m: u16) -> u16 {
    three(0xB280, d, m, 0)
}
pub fn uxtb(d: u16, m: u16) -> u16 {
    three(0xB2C0, d, m, 0)
}
/// `list` has a bit for each of R0 to R7.
pub fn push(list: u16, lr: bool) -> u16 {
    0xB400 | u16::from(lr) << 8 | list
}
pub fn pop(list: u16, pc: bool) -> u16 {
    0xBC00 | u16::from(pc) << 8 | list
}
pub fn cpsie() -> u16 {
    0xB662
}
pub fn cpsid() -> u16 {
    0xB672
}
pub fn rev(d: u16, m: u16) -> u16 {
    three(0xBA00, d, m, 0)
}
pub fn rev16(d: u16, m: u16) -> u16 {
    three(0xBA40, d, m, 0)
}
pub fn revsh(d: u16, m: u16) -> u16 {
    three(0xBAC0, d, m, 0)
}
pub fn bkpt(imm8: u16) -> u16 {
    0xBE00 | imm8
}
pub fn nop() -> u16 {
    0xBF00
}
pub fn wfe() -> u16 {
    0xBF20
}
pub fn wfi() -> u16 {
    0xBF30
}
pub fn sev() -> u16 {
    0xBF40
}
pub fn stmia(n: u16, list: u16) -> u16 {
    wide_imm(0xC000, n, list)
}
pub fn ldmia(n: u16, list: u16) -> u16 {
    wide_imm(0xC800, n, list)
}

/// The condition codes of `B<c>`, in order from 0.
pub const CONDITIONS: [&str; 14] =
    ["eq", "ne", "cs", "cc", "mi", "pl", "vs", "vc", "hi", "ls", "ge", "lt", "gt", "le"];
/// `bytes` from the branch's own address.
pub fn b_if(condition: u16, bytes: i32) -> u16 {
    0xD000 | condition << 8 | ((bytes - 4) >> 1) as u16 & 0xFF
}
pub fn udf(imm8: u16) -> u16 {
    0xDE00 | imm8
}
pub fn svc(imm8: u16) -> u16 {
    0xDF00 | imm8
}
pub fn b(bytes: i32) -> u16 {
    0xE000 | ((bytes - 4) >> 1) as u16 & 0x7FF
}

pub fn bl(bytes: i32) -> [u16; 2] {
    let offset = (bytes - 4) as u32;
    let s = offset >> 24 & 1;
    let j1 = !(offset >> 23 & 1 ^ s) & 1;
    let j2 = !(offset >> 22 & 1 ^ s) & 1;
    [
        (0xF000 | s << 10 | (offset >> 12 & 0x3FF)) as u16,
        (0xD000 | j1 << 13 | j2 << 11 | (offset >> 1 & 0x7FF)) as u16,
    ]
}

/// The special registers of `MRS` and `MSR`.
pub const APSR: u16 = 0;
pub const IPSR: u16 = 5;
pub const XPSR: u16 = 3;
pub const MSP: u16 = 8;
pub const PSP: u16 = 9;
pub const PRIMASK: u16 = 16;
pub const CONTROL: u16 = 20;

pub fn msr(special: u16, n: u16) -> [u16; 2] {
    [0xF380 | n, 0x8800 | special]
}
pub fn mrs(d: u16, special: u16) -> [u16; 2] {
    [0xF3EF, 0x8000 | d << 8 | special]
}
pub fn dsb() -> [u16; 2] {
    [0xF3BF, 0x8F4F]
}
pub fn dmb() -> [u16; 2] {
    [0xF3BF, 0x8F5F]
}
pub fn isb() -> [u16; 2] {
    [0xF3BF, 0x8F6F]
}

/// Bytes as GNU binutils prints them in a listing, against the functions above.
#[test]
fn the_encodings_are_the_ones_a_toolchain_emits() {
    assert_eq!(bx(14), 0x4770);
    assert_eq!(push(1 << 4, true), 0xB510);
    assert_eq!(pop(1 << 4, true), 0xBD10);
    assert_eq!(movs(0, 0), 0x2000);
    assert_eq!(adds(0, 1, 2), 0x1888);
    assert_eq!(ldr_literal(0, 0), 0x4800);
    assert_eq!(mov(8, 0), 0x4680);
    assert_eq!(bl(0), [0xF7FF, 0xFFFE]);
    assert_eq!(b(0), 0xE7FE);
    assert_eq!(b_if(1, -2), 0xD1FD);
    assert_eq!(mrs(0, PRIMASK), [0xF3EF, 0x8010]);
    assert_eq!(msr(MSP, 0), [0xF380, 0x8808]);
}
