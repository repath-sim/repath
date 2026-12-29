// repath's own code under its MIT licence: an independent implementation,
// written from the public documentation of the interface of the Keypad library
// for Arduino, whose names it keeps so that sketches written for it build. None
// of that library's code is in it. It follows one key at a time: the functions
// for several at once are not here.

#ifndef REPATH_KEYPAD_H
#define REPATH_KEYPAD_H

#include <Arduino.h>

#define NO_KEY '\0'
#define makeKeymap(map) ((char *)(map))

enum KeyState { IDLE, PRESSED, HOLD, RELEASED };
typedef char KeypadEvent;

class Keypad {
public:
	// `keymap` has the character of each key, a row after another.
	Keypad(char *keymap, byte *rowPins, byte *columnPins, byte rows, byte columns);

	void begin(char *keymap);

	// The key that has just gone down, once for each press, or NO_KEY.
	char getKey();
	// Wait for a press, and return its key.
	char waitForKey();

	KeyState getState() const { return state_; }
	// Whether the last look at the keys changed the state.
	bool keyStateChanged() const { return changed_; }

	// The least time between two looks at the keys, 10 ms unless set.
	void setDebounceTime(unsigned int ms) { debounce_ = ms; }
	// How long a key is down before it is held, 1000 ms unless set.
	void setHoldTime(unsigned int ms) { hold_ = ms; }
	// Called with the key at each change of state.
	void addEventListener(void (*listener)(KeypadEvent)) { listener_ = listener; }

private:
	void look();
	char down(char wanted);
	void become(KeyState state);

	const char *keymap_;
	const byte *rowPins_;
	const byte *columnPins_;
	byte rows_;
	byte columns_;
	char key_;
	KeyState state_;
	bool changed_;
	bool looked_;
	unsigned int debounce_;
	unsigned int hold_;
	unsigned long lookedAt_;
	unsigned long since_;
	void (*listener_)(KeypadEvent);
};

#endif
