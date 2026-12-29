/* A blink that starts as a program built with the Pico SDK does: the same
 * registers, in the same order, then GP25 high and low by the timer, asleep in
 * `WFE` between. Written for these tests; none of it is the SDK's code. */
#include "start.h"

#define SET 0x2000
#define CLEAR 0x3000

#define CLOCKS 0x40008000
#define RESETS 0x4000c000
#define IO_BANK0 0x40014000
#define PADS_BANK0 0x4001c000
#define XOSC 0x40024000
#define PLL_SYS 0x40028000
#define PLL_USB 0x4002c000
#define TIMER 0x40054000
#define WATCHDOG 0x40058000
#define USB_SIE_CTRL 0x5011004c
#define SIO 0xd0000000
#define NVIC_ISER 0xe000e100
#define NVIC_ICPR 0xe000e280
#define NVIC_IPR 0xe000e400
#define VTOR 0xe000ed08

/* IO_QSPI, PADS_QSPI, PLL_USB, USBCTRL, SYSCFG and PLL_SYS are left as they
 * are, and ADC, RTC, SPI0, SPI1, UART0 and UART1 wait for their clocks. */
#define EVERY_BLOCK 0x01ffffff
#define KEPT (1 << 6 | 1 << 9 | 1 << 13 | 1 << 24 | 1 << 18 | 1 << 12)
#define AFTER_CLOCKS (1 << 0 | 1 << 15 | 1 << 16 | 1 << 17 | 1 << 22 | 1 << 23)

static u32 table[48] __attribute__((aligned(256)));
u32 float_table[32];
u32 half_a_blink = 250000;

static void unreset(u32 blocks) {
    R(RESETS + CLEAR) = blocks;
    while ((R(RESETS + 8) & blocks) != blocks) {}
}

static void pll(u32 base, u32 reset, u32 feedback, u32 dividers) {
    R(RESETS + SET) = reset;
    unreset(reset);
    R(base) = 1;
    R(base + 8) = feedback;
    R(base + 4 + CLEAR) = 1 << 0 | 1 << 5;
    while (!(R(base) & 1u << 31)) {}
    R(base + 0xc) = dividers;
    R(base + 4 + CLEAR) = 1 << 3;
}

static void clocks_init(void) {
    R(CLOCKS + 0x78) = 0;
    R(CLOCKS + 0x3c + CLEAR) = 1;
    while (R(CLOCKS + 0x44) != 1) {}
    R(CLOCKS + 0x30 + CLEAR) = 3;
    while (R(CLOCKS + 0x38) != 1) {}

    R(XOSC) = 0xaa0;
    R(XOSC + 0xc) = 47;
    R(XOSC + SET) = 0xfab << 12;
    while (!(R(XOSC + 4) & 1u << 31)) {}

    pll(PLL_SYS, 1 << 12, 125, 6 << 16 | 2 << 12);
    pll(PLL_USB, 1 << 13, 100, 5 << 16 | 5 << 12);

    R(CLOCKS + 0x34) = 1 << 8;
    R(CLOCKS + 0x30) = 2;
    while (!(R(CLOCKS + 0x38) & 1 << 2)) {}
    R(CLOCKS + 0x40) = 1 << 8;
    R(CLOCKS + 0x3c) = 1;
    while (!(R(CLOCKS + 0x44) & 1 << 1)) {}
    R(CLOCKS + 0x54 + SET) = 1 << 11;
    R(CLOCKS + 0x60 + SET) = 1 << 11;
    R(CLOCKS + 0x6c + SET) = 1 << 11;
    R(CLOCKS + 0x48 + SET) = 1 << 11;

    R(WATCHDOG + 0x2c) = 12 | 1 << 9;
}

static void alarm_irq(void) {
    R(TIMER + 0x34) = 1 << 3;
    __asm__("sev");
}

static void runtime_init(void) {
    for (u32 i = 0; i < 48; i++) table[i] = (u32)vectors[i];
    R(VTOR) = (u32)table;

    R(RESETS + SET) = EVERY_BLOCK & ~KEPT;
    unreset(EVERY_BLOCK & ~KEPT & ~AFTER_CLOCKS);
    if (R(USB_SIE_CTRL) == 0) R(USB_SIE_CTRL + SET) = 1 << 18;
    clocks_init();
    unreset(EVERY_BLOCK);
    for (u32 n = 0; n < 32; n++) R(SIO + 0x100 + n * 4) = 0;

    /* The ROM's float table, copied, and its memory functions. */
    void *(*copy)(void *, const void *, u32) = rom_function('M', 'C');
    copy(float_table, rom_data('S', 'F'), sizeof float_table);

    for (u32 n = 0; n < 8; n++) R(NVIC_IPR + n * 4) = 0x80808080;
    table[16 + 3] = (u32)alarm_irq;
    R(TIMER + 0x38 + SET) = 1 << 3;
    R(NVIC_ICPR) = 1 << 3;
    R(NVIC_ISER) = 1 << 3;
}

static unsigned long long now(void) {
    u32 high = R(TIMER + 0x24), low = R(TIMER + 0x28);
    while (R(TIMER + 0x24) != high) {
        high = R(TIMER + 0x24);
        low = R(TIMER + 0x28);
    }
    return (unsigned long long)high << 32 | low;
}

static void sleep_us(u32 microseconds) {
    unsigned long long until = now() + microseconds;
    R(TIMER + 0x1c) = (u32)until;
    while (now() < until) __asm__("wfe");
}

int main(void) {
    runtime_init();
    R(SIO + 0x28) = 1 << 25;
    R(SIO + 0x18) = 1 << 25;
    R(PADS_BANK0 + 4 + 25 * 4 + CLEAR) = 1 << 7;
    R(PADS_BANK0 + 4 + 25 * 4 + SET) = 1 << 6;
    R(IO_BANK0 + 25 * 8 + 4) = 5;
    R(SIO + 0x24) = 1 << 25;
    for (;;) {
        R(SIO + 0x14) = 1 << 25;
        sleep_us(half_a_blink);
        R(SIO + 0x18) = 1 << 25;
        sleep_us(half_a_blink);
    }
}

__attribute__((section(".vectors"), used)) const void *const vectors[48] = {
    (void *)0x20042000,
    (void *)reset,
};
