// repath's own code under its MIT licence: see Keypad.h.

#include "Keypad.h"

Keypad::Keypad(char *keymap, byte *rowPins, byte *columnPins, byte rows, byte columns)
	: keymap_(keymap), rowPins_(rowPins), columnPins_(columnPins), rows_(rows), columns_(columns),
	  key_(NO_KEY), state_(IDLE), changed_(false), looked_(false), debounce_(10), hold_(1000),
	  lookedAt_(0), since_(0), listener_(nullptr) {}

void Keypad::begin(char *keymap) {
	keymap_ = keymap;
}

// Each column is taken low in turn, and a row that reads low has its key down.
// A column not being asked is left floating, so two keys down short nothing.
// Returns `wanted` if it is down, else the first key that is, or NO_KEY.
char Keypad::down(char wanted) {
	for (byte row = 0; row < rows_; row++) pinMode(rowPins_[row], INPUT_PULLUP);
	char first = NO_KEY;
	for (byte column = 0; column < columns_; column++) {
		pinMode(columnPins_[column], OUTPUT);
		digitalWrite(columnPins_[column], LOW);
		delayMicroseconds(5);
		for (byte row = 0; row < rows_; row++) {
			if (digitalRead(rowPins_[row]) != LOW) continue;
			const char key = keymap_[row * columns_ + column];
			if (key == wanted) first = key;
			else if (first == NO_KEY) first = key;
		}
		pinMode(columnPins_[column], INPUT);
	}
	return first;
}

void Keypad::become(KeyState state) {
	state_ = state;
	changed_ = true;
	since_ = millis();
	if (listener_) listener_(key_);
}

void Keypad::look() {
	changed_ = false;
	if (looked_ && millis() - lookedAt_ < debounce_) return;
	looked_ = true;
	lookedAt_ = millis();
	const char now = down(key_);
	const bool still = key_ != NO_KEY && now == key_;
	switch (state_) {
		case IDLE:
			if (now != NO_KEY) {
				key_ = now;
				become(PRESSED);
			}
			break;
		case PRESSED:
			if (!still) become(RELEASED);
			else if (millis() - since_ >= hold_) become(HOLD);
			break;
		case HOLD:
			if (!still) become(RELEASED);
			break;
		case RELEASED:
			become(IDLE);
			key_ = NO_KEY;
			break;
	}
}

char Keypad::getKey() {
	look();
	return changed_ && state_ == PRESSED ? key_ : NO_KEY;
}

char Keypad::waitForKey() {
	char key;
	do {
		key = getKey();
	} while (key == NO_KEY);
	return key;
}
