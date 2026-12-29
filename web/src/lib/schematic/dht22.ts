/**
 * The DHT22 and DHT11 humidity and temperature sensors, on the little board
 * they are mostly sold on: how it is drawn, and what a run reports about it.
 * Both are the kind `dht22`, told apart by the part.
 *
 * The engine (`dht22` in repath-core) times the start on DATA and answers. The
 * humidity and the temperature are set by hand, and reach the engine as the
 * levels of two sources, so moving them does not start the run again.
 *
 * Figures from the maker's AM2302 manual, V1.1 (Aosong).
 */

import type { Rect } from '$lib/canvas';

export const DHT_KIND = 'dht22';

/** The engine's device for sensor `name`, beside its supply current under the name itself. */
export const dhtDevice = (name: string) => `${name}:sensor`;
export const dhtPart = (device: string) => device.replace(/:sensor$/, '');

/** The supply both work from, in volts. */
export const DHT_SUPPLY = { least: 3.3, most: 5.5 };

/**
 * What differs: the current at rest in amps, the shortest start in ms, and the
 * engine's name for it. DHT11 figures from Aosong's DHT11 sheet, V1.3.
 */
export const DHT_MODELS = {
	DHT22: { standby: 15e-6, start: 0.8, model: 'dht22' },
	DHT11: { standby: 60e-6, start: 18, model: 'dht11' }
} as const;

export const dhtModel = (params: Record<string, unknown>) => DHT_MODELS[params.part === 'DHT11' ? 'DHT11' : 'DHT22'];
/** How far under the least the engine still takes, as a 3.3 V supply sags a little. */
export const DHT_SUPPLY_SLACK = 0.1;
/** What it takes for a high and a low on DATA, as shares of its supply. */
export const DHT_HIGH = 0.7;
export const DHT_LOW = 0.3;
/** The pull-up the manual asks for on a wire under 30 m, and the one in the sensor itself (30 to 60 kΩ). */
export const DHT_PULL_UP = 5100;
export const DHT_OWN_PULL_UP = 45e3;

export const DHT_COLDEST = -40;
export const DHT_HOTTEST = 80;

/** Volts on the engine's nodes for each percent and each degree. */
export const DHT_VOLTS_PER_UNIT = 0.01;

// ---- geometry ------------------------------------------------------------

/** The header along the bottom, left to right. */
export const DHT_LEGS = ['VCC', 'DATA', 'GND'] as const;
export const DHT_LEG_Y = 50;
export const dhtLegX = (index: number) => (index - 1) * 20;

/** The circuit board, and the sensor's case on it with the slots the air goes in by. */
export const DHT_BOARD: Rect = { x: -34, y: -46, w: 68, h: 76 };
export const DHT_CASE: Rect = { x: -20, y: -40, w: 40, h: 54 };

/** The slots in the case: `rows` of `columns`, clear of its edges. */
export function dhtSlots({ x, y, w, h }: Rect, columns = 3, rows = 5): Rect[] {
	const [across, down] = [w / (columns + 0.4), h / (rows + 0.6)];
	return Array.from({ length: columns * rows }, (_, i) => ({
		x: x + (0.35 + (i % columns)) * across,
		y: y + (0.6 + Math.floor(i / columns)) * down,
		w: across * 0.7,
		h: down * 0.4
	}));
}

// ---- what a run reports ----------------------------------------------------

/** The sensor at one instant, as the engine's `dht22State` gives it. */
export interface DhtFrame {
	/** The instant any of it last changed, in simulated seconds. */
	time: number;
	version: number;
	/** Whether the supply is one it works from. */
	powered: boolean;
	/** What its last answer said, or null before one. */
	humidity: number | null;
	temperature: number | null;
	/** How many times it was asked: answered, DATA low for too short a time, and too soon. */
	answered: number;
	short: number;
	soon: number;
}

/** How many changes of one sensor a run keeps, oldest dropped first. */
export const DHT_HISTORY = 4000;
