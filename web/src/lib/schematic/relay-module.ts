/**
 * A one-relay module of the Arduino kits (KY-019): an SRD-05VDC relay on a
 * board with its driver. A high on IN pulls the relay in.
 *
 * Figures: the coil is 70 Ω and pulls in at 75 % of 5 V and lets go at 10 %
 * (Songle SRD series); the contacts are at most 100 mΩ. The driver is a
 * transistor behind 1 kΩ, as sellers of the board draw it; its base is taken
 * as one diode, and the transistor as a switch.
 */

export const RELAY_MODULE_KIND = 'relaymodule';

export const RELAY_MODULE = {
	coil: 70,
	inductance: 0.2,
	pullIn: 3.75,
	dropOut: 0.5,
	on: 0.1,
	off: 1e12,
	base: 1000,
	/** IN turns the transistor on above this, and off under the lower one. */
	input: [1.4, 1.0] as const,
	/** Each of its two LEDs with its resistor, about 3 mA at 5 V. */
	led: 1600
};

/** The current of its relay LED above which the board is drawn with the contact closed. */
export const RELAY_LED_ON = 1e-3;
