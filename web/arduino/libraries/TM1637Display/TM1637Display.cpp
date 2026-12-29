// repath's own code under its MIT licence: see TM1637Display.h.

#include "TM1637Display.h"

// The commands of the sheet: write the registers, from an address, and show.
static const uint8_t WRITE = 0x40;
static const uint8_t ADDRESS = 0xc0;
static const uint8_t SHOW = 0x88;
static const uint8_t DARK = 0x80;

static const uint8_t DIGITS[16] = { 0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71 };

TM1637Display::TM1637Display(uint8_t clk, uint8_t dio, unsigned int bitDelay)
	: clk_(clk), dio_(dio), delay_(bitDelay), control_(SHOW | 7) {
	release(clk_);
	release(dio_);
}

// Both wires are only ever pulled low or let go: the module pulls them up.
void TM1637Display::release(uint8_t pin) const {
	pinMode(pin, INPUT);
	delayMicroseconds(delay_);
}

void TM1637Display::low(uint8_t pin) const {
	digitalWrite(pin, LOW);
	pinMode(pin, OUTPUT);
	delayMicroseconds(delay_);
}

void TM1637Display::start() const {
	low(dio_);
}

void TM1637Display::stop() const {
	low(dio_);
	release(clk_);
	release(dio_);
}

// Eight bits, the lowest first, and a ninth clock for the chip's answer.
void TM1637Display::send(uint8_t byte) const {
	for (uint8_t i = 0; i < 8; i++) {
		low(clk_);
		if (byte & (1 << i)) release(dio_);
		else low(dio_);
		release(clk_);
	}
	low(clk_);
	release(dio_);
	release(clk_);
	low(clk_);
}

void TM1637Display::setBrightness(uint8_t brightness, bool on) {
	control_ = on ? SHOW | (brightness & 7) : DARK;
}

void TM1637Display::setSegments(const uint8_t segments[], uint8_t length, uint8_t position) {
	start();
	send(WRITE);
	stop();
	start();
	send(ADDRESS | (position & 3));
	for (uint8_t i = 0; i < length; i++) send(segments[i]);
	stop();
	start();
	send(control_);
	stop();
}

void TM1637Display::clear() {
	const uint8_t blank[4] = { 0, 0, 0, 0 };
	setSegments(blank);
}

void TM1637Display::showNumberDec(int number, bool leadingZeros, uint8_t length, uint8_t position) {
	showNumberDecEx(number, 0, leadingZeros, length, position);
}

void TM1637Display::showNumberDecEx(int number, uint8_t dots, bool leadingZeros, uint8_t length, uint8_t position) {
	if (length > 4) length = 4;
	uint8_t digits[4] = { 0, 0, 0, 0 };
	// No zeros ahead of a negative number: its sign stands just before it.
	const bool negative = number < 0;
	unsigned int left = negative ? 0u - (unsigned int)number : (unsigned int)number;
	bool sign = negative;
	for (int8_t i = length - 1; i >= 0; i--) {
		if (left > 0 || i == length - 1 || (leadingZeros && !negative)) {
			digits[i] = encodeDigit(left % 10);
			left /= 10;
		} else if (sign) {
			digits[i] = SEG_G;
			sign = false;
		}
	}
	for (uint8_t i = 0; i < length; i++) {
		if (dots & (0x80 >> i)) digits[i] |= SEG_DP;
	}
	setSegments(digits, length, position);
}

uint8_t TM1637Display::encodeDigit(uint8_t digit) const {
	return DIGITS[digit & 0x0f];
}
