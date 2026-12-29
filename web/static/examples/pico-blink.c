/*
 * The program of the "Raspberry Pi Pico: blink" example of repath. It blinks
 * the LED of the board (GP25) and one on GP15 once a second, and says blink on
 * UART0 (GP0, 115200 baud) each time they light. The registers are those of the
 * RP2040 data sheet.
 *
 * It runs in repath only: it has no boot stage and sets up no clocks, so a real
 * Pico does not start it. repath starts the core at 125 MHz, at the vector
 * table 0x100 into the flash.
 *
 * Built with clang, next to pico-blink.ld:
 *   clang --target=thumbv6m-none-eabi -mcpu=cortex-m0plus -Os -ffreestanding -c pico-blink.c
 *   ld.lld -T pico-blink.ld pico-blink.o -o pico-blink.elf
 *   llvm-objcopy -O binary pico-blink.elf pico-blink.bin
 * The example holds 256 zero bytes and then pico-blink.bin, in base64.
 */
typedef unsigned int u32;
#define REG(a) (*(volatile u32 *)(a))
#define RESET_CLR REG(0x4000F000)
#define RESET_DONE REG(0x4000C008)
#define GPIO_CTRL(n) REG(0x40014004 + (n) * 8)
#define SIO_OUT_XOR REG(0xD000001C)
#define SIO_OE_SET REG(0xD0000024)
#define UART_DR REG(0x40034000)
#define UART_IBRD REG(0x40034024)
#define UART_FBRD REG(0x40034028)
#define UART_LCR_H REG(0x4003402C)
#define UART_CR REG(0x40034030)
#define SYST_CSR REG(0xE000E010)
#define SYST_RVR REG(0xE000E014)
#define SYST_CVR REG(0xE000E018)

#define LEDS ((1u << 25) | (1u << 15))

/* Six bytes fit the 32 of the transmit FIFO: nothing to wait for. */
static void say(const char *s) {
	while (*s) UART_DR = *s++;
}

static void tick(void) {
	static int lit;
	SIO_OUT_XOR = LEDS;
	lit = !lit;
	if (lit) say("blink\n");
}

static void reset(void) {
	/* Out of reset: IO bank 0, pads bank 0 and UART0. */
	u32 blocks = (1u << 5) | (1u << 8) | (1u << 22);
	RESET_CLR = blocks;
	while ((RESET_DONE & blocks) != blocks) {}
	GPIO_CTRL(25) = 5;
	GPIO_CTRL(15) = 5;
	GPIO_CTRL(0) = 2;
	SIO_OE_SET = LEDS;
	/* 115200 baud from a 125 MHz peripheral clock. */
	UART_IBRD = 67;
	UART_FBRD = 52;
	UART_LCR_H = 0x70;
	UART_CR = 0x301;
	tick();
	/* SysTick every half second, in steps of 100 ms: its counter is 24 bits. */
	SYST_RVR = 12500000 - 1;
	SYST_CVR = 0;
	SYST_CSR = 7;
	for (;;) __asm__ volatile("wfi");
}

static void systick(void) {
	static int count;
	if (++count == 5) {
		count = 0;
		tick();
	}
}

__attribute__((section(".vectors"), used)) static void *const vectors[16] = {
	(void *)0x20042000,
	(void *)reset,
	[15] = (void *)systick,
};
