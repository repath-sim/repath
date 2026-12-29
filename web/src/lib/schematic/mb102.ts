/**
 * The MB102, the little supply that plugs into the end of a breadboard: a
 * barrel jack or USB in, and each side's rails at 5 V, 3.3 V or nothing, as its
 * jumper says, up to 700 mA. It is drawn as fed.
 */

export const MB102_KIND = 'mb102';

export const MB102_LEGS = ['A+', 'A-', 'B+', 'B-'] as const;

export const MB102 = {
	limit: 0.7,
	/** A jumper and its track. */
	jumper: 0.01,
	/** The green LED with its resistor, about 3 mA at 5 V. */
	led: 1600
};

/** What a jumper's setting puts on its side, 0 for none. */
export const mb102Volts = (setting: string) => (setting === 'off' ? 0 : Number(setting));
