// repath's own code under its MIT licence: see Stepper.h.

#include "Stepper.h"

// Which pins are high in each of the four states, the first pin in bit 0.
// Four pins are the two ends of one winding and then of the other, both
// windings on: each state turns one of them round. Two pins drive the same
// states through an inverter each.
static const uint8_t FOUR[4] = { 0b0101, 0b0110, 0b1010, 0b1001 };
static const uint8_t TWO[4] = { 0b10, 0b11, 0b01, 0b00 };

Stepper::Stepper(int steps, int pin1, int pin2)
	: count_(2), phase_(0), steps_(steps), interval_(0), last_(0) {
	pins_[0] = pin1;
	pins_[1] = pin2;
	for (uint8_t i = 0; i < count_; i++) pinMode(pins_[i], OUTPUT);
}

Stepper::Stepper(int steps, int pin1, int pin2, int pin3, int pin4)
	: count_(4), phase_(0), steps_(steps), interval_(0), last_(0) {
	pins_[0] = pin1;
	pins_[1] = pin2;
	pins_[2] = pin3;
	pins_[3] = pin4;
	for (uint8_t i = 0; i < count_; i++) pinMode(pins_[i], OUTPUT);
}

void Stepper::setSpeed(long rpm) {
	if (rpm > 0 && steps_ > 0) interval_ = 60000000UL / ((unsigned long)steps_ * (unsigned long)rpm);
}

void Stepper::step(int steps) {
	const uint8_t onward = steps < 0 ? 3 : 1;
	for (long left = labs((long)steps); left > 0; left--) {
		while (micros() - last_ < interval_) {}
		last_ = micros();
		phase_ = (phase_ + onward) & 3;
		drive();
	}
}

void Stepper::drive() {
	const uint8_t high = count_ == 4 ? FOUR[phase_] : TWO[phase_];
	for (uint8_t i = 0; i < count_; i++) digitalWrite(pins_[i], (high >> i) & 1);
}
