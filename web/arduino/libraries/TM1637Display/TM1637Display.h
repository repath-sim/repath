// repath's own code under its MIT licence: an independent implementation,
// written from the TM1637 datasheet and the public documentation of the
// interface of the TM1637Display library, whose names it keeps so that sketches
// written for it build. None of that library's code is in it.

#ifndef REPATH_TM1637DISPLAY_H
#define REPATH_TM1637DISPLAY_H

#include <Arduino.h>

// The segments of a digit, to make shapes of one's own.
#define SEG_A 0x01
#define SEG_B 0x02
#define SEG_C 0x04
#define SEG_D 0x08
#define SEG_E 0x10
#define SEG_F 0x20
#define SEG_G 0x40
#define SEG_DP 0x80

class TM1637Display {
public:
	// `bitDelay` is how long each half of a clock pulse lasts, in µs.
	TM1637Display(uint8_t clk, uint8_t dio, unsigned int bitDelay = 100);

	// 0 to 7, from the next write on. Full until set.
	void setBrightness(uint8_t brightness, bool on = true);

	void setSegments(const uint8_t segments[], uint8_t length = 4, uint8_t position = 0);
	void clear();

	// A number against the right of `length` digits from `position`.
	void showNumberDec(int number, bool leadingZeros = false, uint8_t length = 4, uint8_t position = 0);
	// The same with dots: 0x80 after the first digit of the four, 0x40 after
	// the second, which on a clock module is the colon, and so on.
	void showNumberDecEx(int number, uint8_t dots = 0, bool leadingZeros = false, uint8_t length = 4, uint8_t position = 0);

	uint8_t encodeDigit(uint8_t digit) const;

private:
	void release(uint8_t pin) const;
	void low(uint8_t pin) const;
	void start() const;
	void stop() const;
	void send(uint8_t byte) const;

	uint8_t clk_;
	uint8_t dio_;
	unsigned int delay_;
	uint8_t control_;
};

#endif
