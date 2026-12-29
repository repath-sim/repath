/**
 * An infrared receiver and the 21-key remote of the kits: what they are wired
 * by, how they are drawn, and what a receiver puts out for the keys pressed.
 *
 * The remote has no wires: every receiver hears every remote. Light, distance
 * and aim are not modelled, nor the receiver's delay.
 *
 * Figures: the receiver is a TSOP38238 (0.35 mA, 30 kΩ from OUT to its supply,
 * 100 mV at 0.5 mA, low while it sees 38 kHz). The frames are NEC, address 0:
 * units of 562.5 µs, and a repeat every 108 ms while a key is held. The codes
 * are those of the "car MP3" remote (its LIRC file).
 */

import type { Rect, Vec2 } from '$lib/canvas';

export const IR_RECEIVER_KIND = 'irreceiver';
export const IR_REMOTE_KIND = 'irremote';
export const IR_LEGS = ['OUT', 'GND', 'VCC'] as const;
export const IR_RECEIVER = { current: 0.35e-3, pullUp: 30e3, on: 200 };
export const IR_RECEIVER_BODY: Rect = { x: -20, y: -30, w: 40, h: 60 };

/** The keys from the top left, row by row: the name a run is told, the print on the key and the command sent. */
export const REMOTE_KEYS: ReadonlyArray<readonly [key: string, print: string, command: number]> = [
	['CH-', 'CH-', 0x45],
	['CH', 'CH', 0x46],
	['CH+', 'CH+', 0x47],
	['PREV', '|<<', 0x44],
	['NEXT', '>>|', 0x40],
	['PLAY', '>||', 0x43],
	['VOL-', '-', 0x07],
	['VOL+', '+', 0x15],
	['EQ', 'EQ', 0x09],
	['0', '0', 0x16],
	['100+', '100+', 0x19],
	['200+', '200+', 0x0d],
	['1', '1', 0x0c],
	['2', '2', 0x18],
	['3', '3', 0x5e],
	['4', '4', 0x08],
	['5', '5', 0x1c],
	['6', '6', 0x5a],
	['7', '7', 0x42],
	['8', '8', 0x52],
	['9', '9', 0x4a]
];

/** The remote on its symbol, at two units a millimetre. */
export const REMOTE_BODY: Rect = { x: -40, y: -86, w: 80, h: 172 };
export const REMOTE_KEY_RADIUS = 7.4;
export const remoteKeyAt = (index: number): Vec2 => ({ x: ((index % 3) - 1) * 23, y: -62 + Math.floor(index / 3) * 20.4 });

/** What a typed text comes to: the names of keys, with spaces or commas between. */
export const typedRemoteKeys = (text: unknown): string[] =>
	String(text ?? '')
		.toUpperCase()
		.split(/[\s,]+/)
		.filter((name) => REMOTE_KEYS.some(([key]) => key === name));

export const NEC_UNIT = 562.5e-6;
/** From the start of a frame to the start of the repeat after it. */
export const NEC_PERIOD = 192 * NEC_UNIT;
/** A key that is never let go stops repeating after this long. */
const HELD_MOST = 10;
const EDGE = 1e-7;
/** A remote scans its keys before it sends: the frame starts this long after one goes down. */
const SCAN = 2e-3;

/** A key down from one instant to another, and what it sends. */
export interface Press {
	from: number;
	to: number;
	command: number;
}

/** The bursts of one frame: the lead, then the address, the command and each one's inverse, lowest bit first. */
function frame(command: number, at: number): Array<[number, number]> {
	const bursts: Array<[number, number]> = [[at, at + 16 * NEC_UNIT]];
	let t = at + 24 * NEC_UNIT;
	const burst = (gap: number) => {
		bursts.push([t, t + NEC_UNIT]);
		t += gap * NEC_UNIT;
	};
	for (const byte of [0x00, 0xff, command, command ^ 0xff]) for (let bit = 0; bit < 8; bit++) burst((byte >> bit) & 1 ? 4 : 2);
	burst(0);
	return bursts;
}

/** Every burst sent for these presses. A remote sends one thing at a time: a key pressed meanwhile waits. */
export function irBursts(presses: readonly Press[]): Array<[number, number]> {
	const bursts: Array<[number, number]> = [];
	let free = 0;
	for (const { from, to, command } of [...presses].sort((a, b) => a.from - b.from)) {
		const start = Math.max(from + SCAN, free);
		bursts.push(...frame(command, start));
		let next = start + NEC_PERIOD;
		for (; next < Math.min(to, from + HELD_MOST); next += NEC_PERIOD) {
			bursts.push([next, next + 16 * NEC_UNIT], [next + 20 * NEC_UNIT, next + 21 * NEC_UNIT]);
		}
		free = next;
	}
	return bursts;
}

/** How the receiver's output transistor goes over a run: 0 off and 1 on. */
export function irPoints(presses: readonly Press[]): Array<[number, number]> {
	const points: Array<[number, number]> = [[0, 0]];
	for (const [from, to] of irBursts(presses)) points.push([from - EDGE, 0], [from, 1], [to - EDGE, 1], [to, 0]);
	return points;
}
