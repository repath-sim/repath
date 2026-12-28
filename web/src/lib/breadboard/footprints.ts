/**
 * How a catalog part sits in a breadboard: its physical legs, the pin each
 * one is, and how far apart they may be.
 *
 * A part with no footprint is not offered on the board. Ideal sources, gate
 * symbols, blocks and imported subcircuits have no physical shape and stay on
 * the schematic.
 *
 * Two legs that name the same pin are joined inside the part, as a board's
 * three GND pins are. That is the push button: four legs in two pairs, so
 * turning it a quarter turn on the board is the mistake it is on the bench.
 */

import type { BoardShape } from '../schematic/chips';
import { boardHole, chipOf, definitionFor, type Instance, type Point, type Rotation } from '../schematic/model';
import { PITCH } from './board';
import { packageOf } from './dip';
import { holderShape, lookOf } from './modules';

/** One place on the hole lattice, in pitches from a part's first leg; `row` grows down the board. */
export interface LatticeStep {
	col: number;
	row: number;
}

export interface Footprint {
	/** Each physical leg, in order, and the catalog pin it is. */
	legs: ReadonlyArray<{ name: string; pin: string }>;
	/**
	 * Rigid: the legs keep fixed offsets, one per leg. Flexible: each leg goes
	 * where it is put, its ends between the spans apart, in pitches. Long: it
	 * only fits along the board, so it is held by its middle and turned end for
	 * end, as a Nano and every chip are.
	 */
	shape:
		| { kind: 'rigid'; at: readonly LatticeStep[]; long?: boolean }
		| { kind: 'flexible'; minSpan: number; maxSpan: number };
}

/** A two-legged part whose legs are its two pins, under the same names. */
const pair = (a: string, b: string, minSpan: number, maxSpan: number): Footprint => ({
	legs: [
		{ name: a, pin: a },
		{ name: b, pin: b }
	],
	shape: { kind: 'flexible', minSpan, maxSpan }
});

/** A TO-92 with its legs spread to the holes: 1, 2 and 3 from the left, seen from its flat side. */
const to92 = (...pins: [string, string, string]): Footprint => ({
	legs: pins.map((pin) => ({ name: pin, pin })),
	shape: { kind: 'rigid', at: [0, 1, 2].map((col) => ({ col, row: 0 })) }
});

/** The first set, chosen for a first Arduino lesson. */
export const FOOTPRINTS: Readonly<Record<string, Footprint>> = {
	// 0.3 in to 1 in: lying flat over three columns, up to bent out wide.
	resistor: pair('a', 'b', 3, 10),
	// The cathode is the end with the band.
	diode: pair('anode', 'cathode', 3, 10),
	// The anode is the long leg, the cathode the short one by the flat side.
	led: pair('anode', 'cathode', 1, 5),
	// A ceramic disc.
	capacitor: pair('a', 'b', 1, 3),
	// Two flying leads, red and black, each end plugged in anywhere.
	battery: pair('plus', 'minus', 1, Infinity),
	// 0.3 in by 0.2 in, made to straddle the channel: legs 1 and 2 are one
	// side of the switch across the channel, 3 and 4 the other side.
	pushbutton: {
		legs: [
			{ name: '1', pin: 'a' },
			{ name: '2', pin: 'a' },
			{ name: '3', pin: 'b' },
			{ name: '4', pin: 'b' }
		],
		shape: {
			kind: 'rigid',
			at: [
				{ col: 0, row: 0 },
				{ col: 0, row: 3 },
				{ col: 2, row: 0 },
				{ col: 2, row: 3 }
			]
		}
	},
	temperature: to92('VCC', 'OUT', 'GND'),
	// As a 2N3904, a 2N3906, a 2N7000 and a TP2104 have them. Other parts in the same case differ.
	npn: to92('emitter', 'base', 'collector'),
	pnp: to92('emitter', 'base', 'collector'),
	nmos: to92('source', 'gate', 'drain'),
	pmos: to92('source', 'gate', 'drain'),
	// Three legs in a row, 0.2 in apart.
	potentiometer: {
		legs: [
			{ name: 'a', pin: 'a' },
			{ name: 'wiper', pin: 'wiper' },
			{ name: 'b', pin: 'b' }
		],
		shape: {
			kind: 'rigid',
			at: [
				{ col: 0, row: 0 },
				{ col: 2, row: 0 },
				{ col: 4, row: 0 }
			]
		}
	}
};

/** The footprints made from the catalog, by kind. */
const madeFootprints = new Map<string, Footprint>();

/** A board that plugs in: a leg under each of its pins, by the pin's name. */
function boardFootprint(kind: string): Footprint | undefined {
	const chip = chipOf(kind);
	const shape = chip?.board;
	if (!chip || !shape?.plugs) return undefined;
	const places = chip.layout.map((name) => pinHole(shape, name)!);
	const [first] = places;
	return {
		legs: chip.layout.map((name) => ({ name, pin: name })),
		shape: { kind: 'rigid', long: true, at: places.map(({ x, y }) => ({ col: (x - first.x) / PITCH, row: (y - first.y) / PITCH })) }
	};
}

/**
 * A chip or a display: a leg for each name of its pinout. A chip's notch is at
 * the left and pin 1 under it, in the lower row, which reads to the right; the
 * upper one goes on from its right end back to the left. That is
 * counterclockwise from above. A display is the same with its digits upright.
 * A leg that is not connected inside is a leg all the same, on no pin.
 */
function dipFootprint(kind: string): Footprint | undefined {
	const pack = packageOf(kind);
	if (!pack) return undefined;
	const { legs, rows } = pack;
	const side = legs.length / 2;
	return {
		legs,
		shape: { kind: 'rigid', long: true, at: legs.map((_, i) => (i < side ? { col: i, row: 0 } : { col: legs.length - 1 - i, row: -rows })) }
	};
}

/** How a part of this kind sits in holes, or undefined if it cannot go on a board. */
export function footprintOf(kind: string): Footprint | undefined {
	if (Object.hasOwn(FOOTPRINTS, kind)) return FOOTPRINTS[kind];
	const known = madeFootprints.get(kind);
	if (known) return known;
	const made = boardFootprint(kind) ?? dipFootprint(kind);
	if (made) madeFootprints.set(kind, made);
	return made;
}

/** How far a turn of a part of this kind takes it: a long one has no use for a quarter. */
export const turnOf = (kind: string): Rotation => {
	const shape = footprintOf(kind)?.shape;
	return shape?.kind === 'rigid' && shape.long ? 180 : 90;
};

/** Whether jumpers are drawn over a part of this kind: a chip, a display or a Nano, long and low, which they have to cross. */
export const liesUnder = (kind: string): boolean => turnOf(kind) === 180;

/** Where one of a circuit board's pins is on it, from its centre: its tip, moved in by the lead. Null for a pin it has not. */
export function pinHole(board: BoardShape, name: string): Point | null {
	const pin = board.pins[name];
	return pin ? boardHole(board, pin) : null;
}

/**
 * Where a board that is plugged in is, or a chip: the middle of its legs, and
 * how it is turned, read off its first two, which are side by side.
 */
export function boardPlace(legs: readonly Point[]): { at: Point; rotation: Rotation } {
	const xs = legs.map((p) => p.x);
	const ys = legs.map((p) => p.y);
	const quarters = Math.round(Math.atan2(legs[1].y - legs[0].y, legs[1].x - legs[0].x) / (Math.PI / 2));
	return {
		at: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 },
		rotation: (((quarters + 4) % 4) * 90) as Rotation
	};
}

/**
 * The sockets of a part that holds them, an Uno or a module: one per header pin,
 * by the catalog's pin name (`D13`, `GND`, `GND2`), never by its print. Three
 * sockets are printed `GND`, and by print two jumpers in two of them would be
 * in one socket. Empty for a part that is not a board.
 */
export function socketsOf(instance: Instance): string[] {
	if (!holderShape(lookOf(instance))) return [];
	return definitionFor(instance).pins.map((pin) => pin.name);
}

/** What a socket has printed by it: `13` for `D13`, `GND` for `GND2`. */
export function socketPrint(instance: Instance, socket: string): string {
	return holderShape(lookOf(instance))?.silkscreen[socket] ?? socket;
}
