/* Arithmetic, memory, calls and an interrupt, with a hash of what comes of it
 * sent out on the pins: every word the emulated chip sends must be the one the
 * same code prints on a PC (`clang -DHOST -O1 compute.c`). */
typedef unsigned int u32;
typedef int s32;
typedef unsigned long long u64;
typedef long long s64;
typedef unsigned short u16;
typedef short s16;
typedef unsigned char u8;
typedef signed char s8;

#ifdef HOST
int printf(const char *, ...);
static void emit(u32 v) { printf("%08x\n", v); }
static u32 popcount(u32 v) { return __builtin_popcount(v); }
static u32 clz(u32 v) { return v ? __builtin_clz(v) : 32; }
static void rom_init(void) {}
#else
#include "start.h"
static u32 strobes;
static void half(u32 h) { R(0xd0000010) = h | (++strobes & 1) << 16; }
static void emit(u32 v) { half(v & 0xffff); half(v >> 16); }

static u32 (*rom_popcount)(u32);
static u32 (*rom_clz)(u32);
static void *(*rom_memcpy)(void *, const void *, u32);
static void *(*rom_memset)(void *, int, u32);
static u32 floats[32];
static u32 doubles[32];
static void rom_init(void) {
    rom_popcount = rom_function('P', '3');
    rom_clz = rom_function('L', '3');
    rom_memcpy = rom_function('M', 'C');
    rom_memset = rom_function('M', 'S');
    rom_memcpy(floats, rom_data('S', 'F'), 0x80);
    rom_memcpy(doubles, rom_data('S', 'D'), 0x80);
}
static u32 popcount(u32 v) { return rom_popcount(v); }
static u32 clz(u32 v) { return rom_clz(v); }

void *memcpy(void *d, const void *s, u32 n) { return rom_memcpy(d, s, n); }
void *memset(void *d, int c, u32 n) { return rom_memset(d, c, n); }
void __aeabi_memcpy(void *d, const void *s, u32 n) { memcpy(d, s, n); }
void __aeabi_memcpy4(void *d, const void *s, u32 n) { memcpy(d, s, n); }
void __aeabi_memcpy8(void *d, const void *s, u32 n) { memcpy(d, s, n); }
void __aeabi_memset(void *d, u32 n, int c) { memset(d, c, n); }
void __aeabi_memset4(void *d, u32 n, int c) { memset(d, c, n); }
void __aeabi_memclr(void *d, u32 n) { memset(d, 0, n); }
void __aeabi_memclr4(void *d, u32 n) { memset(d, 0, n); }
void __aeabi_memclr8(void *d, u32 n) { memset(d, 0, n); }

/* Division is the SIO's, as the SDK has it. The quotient comes back in r0 and
 * the remainder in r1. */
__attribute__((naked)) void __aeabi_uidivmod(void) {
    __asm__("ldr r2, =0xd0000000\n str r0, [r2, #0x60]\n str r1, [r2, #0x64]\n"
            "ldr r1, [r2, #0x74]\n ldr r0, [r2, #0x70]\n bx lr\n .ltorg\n");
}
__attribute__((naked)) void __aeabi_idivmod(void) {
    __asm__("ldr r2, =0xd0000000\n str r0, [r2, #0x68]\n str r1, [r2, #0x6c]\n"
            "ldr r1, [r2, #0x74]\n ldr r0, [r2, #0x70]\n bx lr\n .ltorg\n");
}
__attribute__((naked)) void __aeabi_uidiv(void) { __asm__("b __aeabi_uidivmod\n"); }
__attribute__((naked)) void __aeabi_idiv(void) { __asm__("b __aeabi_idivmod\n"); }

static u64 pair(u32 lo, u32 hi) { union { u32 w[2]; u64 d; } u = {{lo, hi}}; return u.d; }
static void split(u64 v, u32 *lo, u32 *hi) { union { u64 d; u32 w[2]; } u = {v}; *lo = u.w[0]; *hi = u.w[1]; }
u64 __aeabi_llsl(u64 v, s32 n) {
    u32 lo, hi; split(v, &lo, &hi);
    if (n == 0) return v;
    if (n >= 32) return pair(0, lo << (n - 32));
    return pair(lo << n, hi << n | lo >> (32 - n));
}
u64 __aeabi_llsr(u64 v, s32 n) {
    u32 lo, hi; split(v, &lo, &hi);
    if (n == 0) return v;
    if (n >= 32) return pair(hi >> (n - 32), 0);
    return pair(lo >> n | hi << (32 - n), hi >> n);
}
s64 __aeabi_lasr(s64 v, s32 n) {
    u32 lo, hi; split(v, &lo, &hi);
    if (n == 0) return v;
    if (n >= 32) return pair((s32)hi >> (n - 32), (s32)hi >> 31);
    return pair(lo >> n | hi << (32 - n), (s32)hi >> n);
}
u64 __aeabi_lmul(u64 a, u64 b) {
    u32 al, ah, bl, bh; split(a, &al, &ah); split(b, &bl, &bh);
    u32 x0 = al & 0xffff, x1 = al >> 16, y0 = bl & 0xffff, y1 = bl >> 16;
    u32 p00 = x0 * y0, p01 = x0 * y1, p10 = x1 * y0, p11 = x1 * y1;
    u32 mid = (p00 >> 16) + (p01 & 0xffff) + (p10 & 0xffff);
    u32 lo = (p00 & 0xffff) | mid << 16;
    u32 hi = p11 + (p01 >> 16) + (p10 >> 16) + (mid >> 16) + al * bh + ah * bl;
    return pair(lo, hi);
}

typedef float (*f2)(float, float);
typedef s32 (*f1i)(float);
typedef float (*i1f)(s32);
typedef double (*d2)(double, double);
float __aeabi_fadd(float a, float b) { return ((f2)floats[0])(a, b); }
float __aeabi_fsub(float a, float b) { return ((f2)floats[1])(a, b); }
float __aeabi_fmul(float a, float b) { return ((f2)floats[2])(a, b); }
float __aeabi_fdiv(float a, float b) { return ((f2)floats[3])(a, b); }
float __aeabi_i2f(s32 v) { return ((i1f)floats[11])(v); }
float __aeabi_ui2f(u32 v) { return ((i1f)floats[13])(v); }
typedef double (*f1d)(float);
typedef double (*u1d)(u32);
typedef double (*i1d)(s32);
typedef float (*d1f)(double);
double __aeabi_f2d(float v) { return ((f1d)floats[31])(v); }
float __aeabi_d2f(double v) { return ((d1f)doubles[31])(v); }
double __aeabi_ui2d(u32 v) { return ((u1d)doubles[13])(v); }
double __aeabi_i2d(s32 v) { return ((i1d)doubles[11])(v); }
void *memmove(void *d, const void *s, u32 n) {
    u8 *to = d; const u8 *from = s;
    if (to < from) for (u32 i = 0; i < n; i++) to[i] = from[i];
    else while (n--) to[n] = from[n];
    return d;
}
void __aeabi_memmove(void *d, const void *s, u32 n) { memmove(d, s, n); }
void __aeabi_memmove4(void *d, const void *s, u32 n) { memmove(d, s, n); }
double __aeabi_dadd(double a, double b) { return ((d2)doubles[0])(a, b); }
double __aeabi_dmul(double a, double b) { return ((d2)doubles[2])(a, b); }
double __aeabi_ddiv(double a, double b) { return ((d2)doubles[3])(a, b); }
#endif

static u32 state;
static u32 next(void) {
    state ^= state << 13;
    state ^= state >> 17;
    state ^= state << 5;
    return state;
}

static u32 hash;
static u32 tracing;
static void mix(u32 v) { hash = (hash ^ v) * 16777619u; if (tracing) emit(v); }

static volatile u32 ticks;
void tick(void) { ticks++; }

typedef struct { u32 a; u16 b; s8 c; u8 d[9]; s16 e; } record;
static record table[8];

__attribute__((noinline)) static u32 choose(u32 k, u32 x) {
    switch (k) {
    case 0: return x + 1;
    case 1: return x * 3;
    case 2: return x >> 3;
    case 3: return x ^ 0x5a5a5a5a;
    case 4: return -x;
    case 5: return ~x;
    case 6: return x << 7;
    case 7: return x / 7;
    case 8: return x % 1000;
    case 9: return x > 100 ? x - 100 : 100 - x;
    case 10: return popcount(x);
    case 11: return clz(x);
    default: return x;
    }
}
__attribute__((noinline)) static u32 depth(u32 n, u32 a, u32 b, u32 c, u32 d, u32 e) {
    if (n == 0) return a + 2 * b + 3 * c + 5 * d + 7 * e;
    return depth(n - 1, b, c, d, e, a ^ n) + (a >> (n & 31));
}


__attribute__((noinline)) static u32 compare(u32 a, u32 b) {
    s32 x = a, y = b, spare;
    return (a < b) | (a <= b) << 1 | (a > b) << 2 | (a >= b) << 3 | (x < y) << 4 |
           (x <= y) << 5 | (x > y) << 6 | (x >= y) << 7 | (a == b) << 8 | (x < 0) << 9 |
           (((u64)a + b) >> 32) << 10 | ((a - b) > a) << 11 | __builtin_add_overflow(x, y, &spare) << 12 |
           __builtin_sub_overflow(x, y, &spare) << 13;
}

void program(void) {
    rom_init();
    state = 0x2545f491;
    for (u32 round = 0; round < 400; round++) {
#ifdef TRACE
        tracing = round < 3;
#endif
        u32 a = next(), b = next(), n = a & 31;
        if (round % 7 == 0) b = a;
        if (round % 11 == 0) a = 0x80000000u;
        if (round % 13 == 0) b = 0xffffffffu;
        mix(a + b); mix(a - b); mix(a * b); mix(a & b); mix(a | b);
        mix(a << n); mix(a >> n); mix((u32)((s32)a >> n)); mix(a >> ((n + 1) & 31) | a << (31 - n));
        mix(compare(a, b));
        mix(compare(b, a));
        if (b) { mix(a / b); mix(a % b); }
        if (b && !(a == 0x80000000u && b == 0xffffffffu)) { mix((s32)a / (s32)b); mix((s32)a % (s32)b); }
        u64 wa = (u64)a << 32 | b, wb = (u64)b << 7 | a;
        u64 r = wa + wb; mix(r); mix(r >> 32);
        r = wa - wb; mix(r); mix(r >> 32);
        r = wa * wb; mix(r); mix(r >> 32);
        r = wa >> (n + 7); mix(r); mix(r >> 32);
        r = wa << (n + 1); mix(r); mix(r >> 32);
        r = (s64)wa >> (n + 20); mix(r); mix(r >> 32);
        mix(wa < wb); mix((s64)wa < (s64)wb); mix(wa == wb);
        mix(choose(a % 14, b));
        mix(depth(a % 6, a, b, n, round, 9));
        record *t = &table[a & 7];
        t->a = b; t->b = b >> 3; t->c = a >> 5; t->e = a >> 11;
        t->d[b % 9] = a;
        record copy = *t;
        table[b & 7] = copy;
        for (int i = 0; i < 8; i++) mix(table[i].a + table[i].b + table[i].c + table[i].d[i] + table[i].e);
        mix(__builtin_bswap32(a)); mix(__builtin_bswap16((u16)a)); mix((s8)a); mix((s16)a); mix((u8)a); mix((u16)a);
        volatile u8 bytes[16];
        for (int i = 0; i < 16; i++) bytes[i] = next();
        mix(bytes[a & 15]); mix((s8)bytes[b & 15]);
        mix(*(volatile u16 *)&bytes[(a & 7) * 2]); mix(*(volatile s16 *)&bytes[(b & 7) * 2]);
        mix(*(volatile u32 *)&bytes[(a & 3) * 4]);
        float f = (float)(s32)(a >> 8), g = (float)(b >> 12) + 1.5f;
        union { float f; u32 u; } out;
        out.f = f + g; mix(out.u); out.f = f - g; mix(out.u); out.f = f * g; mix(out.u); out.f = f / g; mix(out.u);
        union { double d; u64 u; } wide;
        wide.d = (double)f * (double)g; mix(wide.u); mix(wide.u >> 32);
        wide.d = (double)g / 3.0 + (double)f; mix(wide.u); mix(wide.u >> 32);
#ifndef HOST
        R(0xe000e200) = 1 << 2;
#else
        ticks++;
#endif
        if (round % 20 == 19) emit(hash);
    }
    emit(ticks);
    emit(0xd0d0d0d0);
}

#ifdef HOST
int main(void) { program(); return 0; }
#else
void fault(void) { R(0xd0000010) = 0xdead; for (;;) {} }
int main(void) {
    for (u32 n = 0; n < 17; n++) R(0x40014004 + n * 8) = 5;
    R(0xd0000024) = 0x1ffff;
    /* IRQ 2 is the one the loop pends. */
    R(0xe000e100) = 1 << 2;
    program();
    for (;;) __asm__("wfi");
}
__attribute__((section(".vectors"), used)) const void *const vectors[48] = {
    (void *)0x20042000, (void *)reset, (void *)fault, (void *)fault,
    [18] = (void *)tick,
};
#endif
