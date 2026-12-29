// repath's own code under its MIT licence: an independent implementation,
// written from the public documentation of the interface of the Arduino
// Stepper library, whose names it keeps so that sketches written for it build.
// None of that library's code is in it.

#ifndef REPATH_STEPPER_H
#define REPATH_STEPPER_H

#include <Arduino.h>

class Stepper {
public:
	// A motor of `steps` a turn on two pins, through inverters, or on four.
	Stepper(int steps, int pin1, int pin2);
	Stepper(int steps, int pin1, int pin2, int pin3, int pin4);

	// Turns a minute, for the steps to come.
	void setSpeed(long rpm);

	// Turn so many steps, back with a negative number. Returns when it has.
	void step(int steps);

private:
	void drive();

	uint8_t pins_[4];
	uint8_t count_;
	uint8_t phase_;
	int steps_;
	unsigned long interval_;
	unsigned long last_;
};

#endif
