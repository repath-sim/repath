/**
 * The L298N motor driver module of the kits: ST's L298 dual H-bridge, its
 * eight clamp diodes, a 78M05 that makes 5 V from the motor supply, and a
 * power LED.
 *
 * A transistor that is on is a junction and a resistance, to drop what the L298
 * typically does: 1.35 V at 1 A and 2 V at 2 A on the source side, 1.2 V and
 * 1.7 V on the sink side. An input is low under 1.5 V and high over 2.3 V, and
 * takes about 30 µA when high. The logic draws 24 mA and the motor side 13 mA
 * at rest; the real one's figures move with what it is doing.
 */

export const L298N_KIND = 'l298n';

/** The screw terminal and the header, as they are printed. */
export const L298N_POWER = ['12V', 'GND', '5V'] as const;
export const L298N_INPUTS = ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'] as const;
export const L298N_OUTPUTS = ['OUT1', 'OUT2', 'OUT3', 'OUT4'] as const;

export const L298N = {
	high: 2.3,
	low: 1.5,
	/** 30 µA in at 5 V. */
	input: 150e3,
	/** The junction of a transistor that is on, and each side's resistance with it. */
	junction: 1.75e-12,
	source: 0.65,
	sink: 0.5,
	logic: 24e-3,
	motor: 13e-3,
	led: 1600,
	/** The 78M05: 5 V, at most 500 mA, from 2 V over that. */
	regulator: { volts: 5, limit: 0.5 }
};
