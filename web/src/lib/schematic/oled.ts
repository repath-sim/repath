/**
 * The 128×64 OLED module with an SSD1306, 0.96 inches across: how it is drawn,
 * and what a run reports about it.
 *
 * The four-pin I²C board nearly everybody buys: the panel, a 3.3 V regulator
 * and the pull-ups on SDA and SCL. The engine simulates the controller
 * (`ssd1306` in repath-core), down to which dots it lights; the editor places
 * it, wires it, and paints them.
 *
 * Figures from the SSD1306 datasheet and the UG-2864HSWEG01 panel's.
 */

import type { Rect } from '$lib/canvas';

export const OLED_KIND = 'ssd1306';

/** The engine's device for display `name`, beside its supply current under the name itself. */
export const oledDevice = (name: string) => `${name}:oled`;
export const oledPart = (device: string) => device.replace(/:oled$/, '');

export const OLED_COLUMNS = 128;
export const OLED_ROWS = 64;

/** The supply the module works from, in volts: the least its regulator passes on, and the most. */
export const OLED_SUPPLY = { least: 3.3, most: 5.5 };
/** How far under the least the engine still takes, as a 3.3 V supply sags a little. */
export const OLED_SUPPLY_SLACK = 0.1;
/** What it draws switched off, in amps, which is how it powers up. */
export const OLED_ASLEEP = 15e-6;
/** The pull-ups on the module, from its supply to SDA and to SCL. */
export const OLED_PULL_UP = 4700;

export const OLED_ADDRESSES = ['0x3C', '0x3D'] as const;

/** The 7-bit address the parameter names; the usual one for anything unreadable. */
export const oledAddress = (value: unknown): number => (String(value) === '0x3D' ? 0x3d : 0x3c);

// ---- geometry ------------------------------------------------------------

/** The header along the top, left to right, in the order most boards have it. */
export const OLED_LEGS = ['GND', 'VCC', 'SCL', 'SDA'] as const;
export const OLED_LEG_Y = -70;
export const oledLegX = (index: number) => (index - 2) * 20 + 10;

/** The circuit board, the glass on it, and the dots in the glass, one unit each. */
export const OLED_BOARD: Rect = { x: -74, y: -50, w: 148, h: 104 };
export const OLED_GLASS: Rect = { x: -70, y: -30, w: 140, h: 78 };
export const OLED_DOTS: Rect = { x: -OLED_COLUMNS / 2, y: -26, w: OLED_COLUMNS, h: OLED_ROWS };

// ---- what a run reports ----------------------------------------------------

/** The display at one instant, as the engine's `oledState` and `oledPixels` give it. */
export interface OledFrame {
	/** The instant it is as of, in simulated seconds. */
	time: number;
	/** Another string whenever the picture is another. */
	look: string;
	/** Whether the supply is one it works from. */
	powered: boolean;
	/** What the program switched on: it is dark without both. */
	on: boolean;
	pump: boolean;
	/** 0 to 255. */
	contrast: number;
	/** The dots that are lit: 8 lines of 128 bytes, each byte eight dots down, the top one as bit 0. */
	pixels: Uint8Array;
}

/** How many pictures of one display a run keeps, oldest dropped first: 1 kB each. */
export const OLED_HISTORY = 4000;

export function oledLit(pixels: Uint8Array, column: number, row: number): boolean {
	return ((pixels[(row >> 3) * OLED_COLUMNS + column] >> (row & 7)) & 1) === 1;
}

/** The runs of lit dots in a picture, row by row: what is painted, as a dot at a time is eight thousand. */
export function oledRuns(pixels: Uint8Array): Array<{ column: number; row: number; length: number }> {
	const runs = [];
	for (let row = 0; row < OLED_ROWS; row++) {
		for (let column = 0; column < OLED_COLUMNS; column++) {
			const from = column;
			while (column < OLED_COLUMNS && oledLit(pixels, column, row)) column++;
			if (column > from) runs.push({ column: from, row, length: column - from });
		}
	}
	return runs;
}

/** How many dots are lit. */
export function oledCount(pixels: Uint8Array): number {
	return oledRuns(pixels).reduce((sum, run) => sum + run.length, 0);
}

/** The panels sold: one colour all over, or yellow in the top sixteen rows and blue under them. */
export const OLED_COLOURS = [
	{ value: 'white', label: 'White' },
	{ value: 'blue', label: 'Blue' },
	{ value: 'yellow-blue', label: 'Yellow and blue' }
] as const;

const INK = { white: '#f2f7ff', blue: '#58b4ff', yellow: '#ffe14d' };

/** The colour of each band of rows of a panel, from the top. */
export function oledBands(colour: unknown): ReadonlyArray<{ to: number; ink: string }> {
	if (colour === 'yellow-blue') return [{ to: 16, ink: INK.yellow }, { to: OLED_ROWS, ink: INK.blue }];
	return [{ to: OLED_ROWS, ink: colour === 'blue' ? INK.blue : INK.white }];
}
