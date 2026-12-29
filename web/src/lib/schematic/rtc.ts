/**
 * The two clock modules: a DS1307 and a DS3231. The engine's `i2c_clock` keeps
 * the time, as the data sheets have the chips (`rtc` in repath-core); here is
 * what is on the board round them, and how it is drawn.
 *
 * Both boards pull SDA and SCL up and leave SQW and 32K open drain, and both
 * have a coin cell, so the time goes on with the board unpowered. A run begins
 * with a clock that was never set.
 */

import type { Rect } from '$lib/canvas';

export const DS1307_KIND = 'ds1307';
export const DS3231_KIND = 'ds3231';

/** The engine's device for the clock `name`, beside its supply current under the name itself. */
export const clockDevice = (name: string) => `${name}:clock`;

export const CLOCKS = {
	/** The Adafruit breakout's header. */
	[DS1307_KIND]: {
		legs: ['GND', 'VCC', 'SDA', 'SCL', 'SQW'],
		/** The chip's own limits: below them it is on its cell and does not answer. */
		supply: { least: 4.5, most: 5.5 },
		/** Standing by, in amps. */
		current: 200e-6
	},
	/** The ZS-042 board's header. */
	[DS3231_KIND]: {
		legs: ['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND'],
		supply: { least: 2.3, most: 5.5 },
		current: 170e-6
	}
} as const;

export type ClockKind = keyof typeof CLOCKS;

/** How far under the least is still taken, as a supply sags a little. */
export const CLOCK_SUPPLY_SLACK = 0.1;
/** The pull-ups on the module, from its supply to SDA and to SCL. */
export const CLOCK_PULL_UP = 4700;
/** The range of the DS3231's thermometer, in degrees Celsius. */
export const CLOCK_COLDEST = -40;
export const CLOCK_HOTTEST = 85;

// ---- geometry ------------------------------------------------------------

export const CLOCK_LEG_X = -60;
export const clockLegY = (kind: ClockKind, index: number) => (index - (CLOCKS[kind].legs.length - 1) / 2) * 20;
export const clockBoard = (kind: ClockKind): Rect => {
	const half = (CLOCKS[kind].legs.length * 20) / 2 + 4;
	return { x: -44, y: -half, w: 104, h: 2 * half };
};
