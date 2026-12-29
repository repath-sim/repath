/*
 * tone() and noTone() for an ATtiny85, in place of the arduino:avr core's Tone.cpp,
 * which has no timer for them on this chip and makes no sound there. Timer1 toggles the
 * pin from its compare interrupt, one pin at a time as on an Uno. Timer0, which millis()
 * and analogWrite() use, is left alone.
 *
 * Written for repath, for the arduino:avr core. MIT licence, as repath.
 */

#include "Arduino.h"

static volatile uint8_t toneMask;          // The pin's bit in PORTB; 0 while quiet.
static volatile unsigned long toneToggles; // Left to make; 0 for no end.
static uint8_t tonePin;

void tone(uint8_t pin, unsigned int frequency, unsigned long duration)
{
	// The timer is taken until noTone(), or until the duration ends.
	if (toneMask && pin != tonePin) return;
	if (frequency == 0 || tinyPin(pin) >= NUM_DIGITAL_PINS) return;

	// Clock cycles between two toggles, then the smallest prescaler that counts them
	// in eight bits: CS1[3:0] = 1 is the clock itself, and each next one half of it.
	unsigned long cycles = (F_CPU + frequency) / 2 / frequency;
	unsigned long count = cycles;
	uint8_t select = 1;
	while (count > 256 && select < 15) {
		select++;
		count = (cycles + (1UL << (select - 2))) >> (select - 1);
	}
	if (count == 0) count = 1;
	if (count > 256) count = 256;

	unsigned long toggles = 0;
	if (duration) {
		// 2 * frequency * duration / 1000, in parts that do not overflow.
		toggles = duration / 500 * frequency + duration % 500 * frequency / 500;
		if (toggles == 0) toggles = 1;
	}

	pinMode(pin, OUTPUT);
	uint8_t status = SREG;
	cli();
	tonePin = pin;
	toneMask = digitalPinToBitMask(pin);
	toneToggles = toggles;
	TCCR1 = 0;
	TCNT1 = 0;
	OCR1C = count - 1;
	OCR1A = count - 1;
	TIFR = _BV(OCF1A);
	TIMSK |= _BV(OCIE1A);
	TCCR1 = _BV(CTC1) | select;
	SREG = status;
}

void noTone(uint8_t pin)
{
	uint8_t status = SREG;
	cli();
	if (toneMask && pin == tonePin) {
		TIMSK &= ~_BV(OCIE1A);
		TCCR1 = _BV(CS11) | _BV(CS10); // As init() leaves it.
		toneMask = 0;
	}
	SREG = status;
	digitalWrite(pin, LOW);
}

ISR(TIMER1_COMPA_vect)
{
	PINB = toneMask; // A 1 written to PINx toggles the pin.
	if (toneToggles && --toneToggles == 0) noTone(tonePin);
}
