/**
 * An infrared receiver and the 21-key remote of the kits: what they are wired
 * by. What the remote has on it and sends comes with the kit's code, in
 * `./infrared-remote.ts`.
 *
 * The remote has no wires: every receiver hears every remote. Light, distance
 * and aim are not modelled, nor the receiver's delay.
 *
 * Figures: the receiver is a TSOP38238 (0.35 mA, 30 kΩ from OUT to its supply,
 * 100 mV at 0.5 mA, low while it sees 38 kHz).
 */

import type { Rect, Vec2 } from '$lib/canvas';

export const IR_RECEIVER_KIND = 'irreceiver';
export const IR_REMOTE_KIND = 'irremote';
export const IR_LEGS = ['OUT', 'GND', 'VCC'] as const;
export const IR_RECEIVER = { current: 0.35e-3, pullUp: 30e3, on: 200 };
export const IR_RECEIVER_BODY: Rect = { x: -20, y: -30, w: 40, h: 60 };

/** A key down from one instant to another, and what it sends. */
export interface Press {
	from: number;
	to: number;
	command: number;
}

/** The remote as a part: its keys, where they are on its symbol, and what it puts in the air. */
export interface Remote {
	/** From the top left, row by row: the name a run is told, the print on the key and the command sent. */
	keys: ReadonlyArray<readonly [key: string, print: string, command: number]>;
	body: Rect;
	keyRadius: number;
	/** How large a key is drawn on the drawing: over its size, for its name. */
	ring: number;
	keyAt: (index: number) => Vec2;
	/** How a receiver's output transistor goes over a run: 0 off and 1 on. */
	points: (presses: readonly Press[]) => Array<[number, number]>;
}

/** No keys and nothing sent, until the kit's code is in: a drawing with a remote on it has loaded it. */
export let remote: Remote = { keys: [], body: { x: 0, y: 0, w: 0, h: 0 }, keyRadius: 0, ring: 0, keyAt: () => ({ x: 0, y: 0 }), points: () => [[0, 0]] };
export const registerRemote = (code: Remote): void => void (remote = code);

/** What a typed text comes to: the names of keys, with spaces or commas between. */
export const typedRemoteKeys = (text: unknown): string[] =>
	String(text ?? '')
		.toUpperCase()
		.split(/[\s,]+/)
		.filter((name) => remote.keys.some(([key]) => key === name));
