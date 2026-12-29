/**
 * The two sensor modules of a kit with no comparator: the water level board and
 * the TTP223 touch key. Like the others, what they sense is a setting.
 *
 * The water board is a transistor that follows what the water lets through to
 * its base, into 100 Ω: S goes from nothing to 3.85 V on 5 V as the traces go
 * under (Circuit Digest, Interfacing Water Level Sensor). Here it goes in a
 * straight line with the level, and draws from VCC what the 100 Ω takes.
 *
 * The TTP223's output is push-pull and high while the pad is touched
 * (SunFounder, Touch Sensor Module).
 */

export const WATER_KIND = 'watersensor';
export const TOUCH_KIND = 'touchsensor';

export const WATER_SENSOR = {
	/** The share of the supply on S with the whole board under. */
	full: 0.77,
	/** The resistor from S to ground. */
	low: 100
};

export const TOUCH_SENSOR = {
	/** The output's side that is on, and the one that is off. */
	on: 150,
	off: 1e9
};

/** Each LED with its resistor, as on the boards with a comparator. */
export const PAD_LED = 1600;

/** The one LED of each, and where it is on the symbol. */
export const PAD_LIGHTS: Readonly<Record<string, string>> = { [WATER_KIND]: 'PWR', [TOUCH_KIND]: 'OUT' };

export const PAD_FLOWS: Readonly<Record<string, Array<[pin: string, sign: number, series?: string]>>> = {
	// The first two are the way through it.
	[WATER_KIND]: [
		['VCC', -1, ':PWR'],
		['GND', 1, ':PWR'],
		['VCC', -1, ':over'],
		['S', 1, ':over'],
		['S', -1, ':low'],
		['GND', 1, ':low']
	],
	[TOUCH_KIND]: [
		['VCC', -1, ':high'],
		['GND', 1, ':low'],
		['IO', 1, ':high'],
		['IO', -1, ':low'],
		['IO', -1, ':OUT'],
		['GND', 1, ':OUT']
	]
};
