/**
 * WS2812B addressable LEDs: one, a strip of them, or a ring. How they are
 * drawn, and what a run reports about them.
 *
 * The engine (`ws2812` in repath-core) reads the bits on DIN and has the
 * datasheet's figures; here are the ones the drawing needs.
 */

import type { Vec2 } from '$lib/canvas';

export const PIXELS_KIND = 'ws2812';

/** The engine's device for part `name`, beside its supply current under the name itself. */
export const pixelsDevice = (name: string) => `${name}:pixels`;
export const pixelsPart = (device: string) => device.replace(/:pixels$/, '');

/** The supply it works from, in volts, and what one LED draws dark, in amps (WS2812B-V5/W, V6.1). */
export const PIXEL_SUPPLY = { least: 3.7, most: 5.3 };
export const PIXEL_QUIESCENT = 0.6e-3;
/**
 * What DIN takes for a high and a low, as shares of the supply: at least 0.63 of
 * it, and at most 0.7 V, which the datasheet gives at 5 V.
 */
export const PIXEL_HIGH = 0.63;
export const PIXEL_LOW = 0.7 / 5;

/** The most LEDs one part has. For more, wire DOUT to the next one's DIN. */
export const PIXELS_MOST = 60;

/** A part's own settings: `count` and `shape`. */
export type PixelParams = Record<string, number | string>;

export type PixelShape = 'strip' | 'ring';

export function pixelCount(params: PixelParams): number {
	const count = Math.round(Number(params.count ?? 8));
	return Number.isFinite(count) ? Math.min(Math.max(count, 1), PIXELS_MOST) : 1;
}

/** One or two LEDs make no ring. */
export const pixelShape = (params: PixelParams): PixelShape =>
	params.shape === 'ring' && pixelCount(params) > 2 ? 'ring' : 'strip';

/** Where each LED of a ring is about its centre, the first at the top and the rest clockwise. */
export function ringSpots(count: number, radius: number): Array<Vec2 & { turn: number }> {
	return Array.from({ length: count }, (_, i) => {
		const turn = (i / count) * 2 * Math.PI;
		return { x: radius * Math.sin(turn), y: -radius * Math.cos(turn), turn };
	});
}

// ---- the symbol ------------------------------------------------------------

export const PIXEL_LEGS = ['VCC', 'DIN', 'GND'] as const;
export const PIXEL_LEG_X = -80;
export const PIXEL_OUT_X = 80;
export const pixelLegY = (index: number) => (index - 1) * 10;
export const PIXEL_BOARD = { x: -62, y: -40, w: 124, h: 80 };

/** LEDs side by side on the symbol before a new row. */
const ACROSS = 8;

/** Where each LED is on the symbol, and how big: a strip in rows, however long it is. */
export function symbolPixels(params: PixelParams): { spots: Vec2[]; radius: number } {
	const count = pixelCount(params);
	if (pixelShape(params) === 'ring') {
		const radius = 32;
		return { spots: ringSpots(count, radius), radius: Math.min(4, (0.42 * 2 * Math.PI * radius) / count) };
	}
	if (count === 1) return { spots: [{ x: 0, y: 0 }], radius: 12 };
	const columns = Math.min(count, ACROSS);
	const rows = Math.ceil(count / ACROSS);
	const pitch = 9.2;
	const spots = Array.from({ length: count }, (_, i) => ({
		x: ((i % ACROSS) - (columns - 1) / 2) * pitch,
		y: (Math.floor(i / ACROSS) - (rows - 1) / 2) * pitch
	}));
	return { spots, radius: 3.6 };
}

// ---- what a run reports ----------------------------------------------------

/** The LEDs at one instant, as the engine's `ws2812State` gives them. */
export interface PixelFrame {
	/** The instant the colours or the supply last changed, in simulated seconds; or that `doubtful` was seen to have. */
	time: number;
	version: number;
	/** `0xRRGGBB` for each LED, the nearest to DIN first. */
	colours: number[];
	/** Whether the supply is one they work from. */
	powered: boolean;
	/** Bits so far that were neither a good 0 nor a good 1. */
	doubtful: number;
}

/** How many changes of one part a run keeps, oldest dropped first. */
export const PIXEL_HISTORY = 4000;

/** Whether two frames show the same. */
export const samePixels = (a: PixelFrame, b: PixelFrame): boolean =>
	a.powered === b.powered && a.doubtful === b.doubtful && a.colours.every((colour, i) => colour === b.colours[i]);

/** A share of the light, 0 to 1, as the share of a screen's level that gives off as much (sRGB). */
const onScreen = (light: number) => (light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055);

/**
 * What one LED looks like: its hue at full strength, and how bright it is.
 *
 * The number a sketch sends is a share of the time the LED is on, so of its
 * light. A screen's numbers are not: painted as it is, a colour at 20 would be
 * black, and the LED at 20 is hard to look at.
 */
export function pixelLight(colour: number): { rgb: readonly [number, number, number]; lit: number } {
	const channels = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
	const most = Math.max(...channels);
	if (most === 0) return { rgb: [0, 0, 0], lit: 0 };
	const [r, g, b] = channels.map((c) => Math.round(255 * onScreen(c / most)));
	return { rgb: [r, g, b], lit: onScreen(most / 255) };
}
