/**
 * How a catalog part sits in a breadboard: its physical legs, the pin each
 * one is, and how far apart they may be.
 *
 * A part with no footprint is not offered on the board. What has no package of
 * its own, a gate, a source, an imported subcircuit, is on a carrier
 * (`carriers.ts`). Blocks and the symbols of connections stay on the schematic.
 *
 * Two legs that name the same pin are joined inside the part, as a board's
 * three GND pins are. That is the push button: four legs in two pairs, so
 * turning it a quarter turn on the board is the mistake it is on the bench.
 */

import type { BoardShape } from '../schematic/chips';
import { boardHole, chipOf, definitionFor, numberedTransistor, SUBCIRCUIT_PREFIX, TRANSISTORS, type Instance, type Point, type Rotation } from '../schematic/model';
import { DS_LEGS } from '../schematic/ds18b20';
import { PITCH } from './board';
import { carrierOf, isCarried, type Carrier } from './carriers';
import { packageOf } from './dip';
import { ACTIVE_BUZZER, BUZZER_KIND } from '../schematic/buzzer';
import { DIP_KIND, DIP_MOST, dipCount } from '../schematic/dip-switch';
import { BRIDGE_KIND, FLAT_BRIDGE } from '../schematic/bridge';
import { ELECTROLYTIC_KIND } from '../schematic/electrolytic';
import { electrolyticCase } from './cases';
import { holderShape, lookOf } from './modules';

/** One place on the hole lattice, in pitches from a part's first leg; `row` grows down the board. */
export interface LatticeStep {
	col: number;
	row: number;
}

export interface Footprint {
	/** Each physical leg, in order, and the catalog pin it is; none for a leg the part has and the simulation does not. */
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

/** Legs in one row, so far apart, in holes. */
const row = (apart: number, ...legs: ReadonlyArray<string | { name: string; pin: string }>): Footprint => ({
	legs: legs.map((leg) => (typeof leg === 'string' ? { name: leg, pin: leg } : leg)),
	shape: { kind: 'rigid', at: legs.map((_, i) => ({ col: i * apart, row: 0 })) }
});

/** A DIP switch straddles the gap: A1 and on along one row, B1 across from it, 7.6 mm away. */
const dipSwitch = (positions: number): Footprint => {
	const side = Array.from({ length: positions }, (_, i) => i + 1);
	const legs = [...side.map((n) => `A${n}`), ...side.toReversed().map((n) => `B${n}`)];
	return {
		legs: legs.map((name) => ({ name, pin: name })),
		shape: { kind: 'rigid', long: true, at: legs.map((_, i) => (i < positions ? { col: i, row: 0 } : { col: 2 * positions - 1 - i, row: -3 })) }
	};
};

/** The pin of a leg that is not on one. */
export const NO_PIN = '';

/**
 * A three-terminal regulator's legs from the left, its print facing you. The
 * order is the family's: a 79xx has its common where a 78xx has its input,
 * an LM317 and an AMS1117 have their output in the middle, and a 78L05 has it
 * first, unlike the 7805.
 */
function regulatorPins(part: string): [string, string, string] {
	if (part.startsWith('79')) return ['com', 'in', 'out'];
	if (part === '78L05') return ['out', 'com', 'in'];
	return part === 'LM317' || part.startsWith('AMS1117') ? ['com', 'out', 'in'] : ['in', 'com', 'out'];
}

/** A TO-220 by its part. Its legs are numbered, so another part in the same holes has other pins there. */
const to220 = (part: string): Footprint => row(1, ...regulatorPins(part).map((pin, i) => ({ name: String(i + 1), pin })));

/** What is by a regulator's leg: a common that sets the output of an LM317 is its ADJ. */
export const regulatorPrint = (part: string): string[] => regulatorPins(part).map((pin) => (pin === 'com' ? (part === 'LM317' ? 'ADJ' : 'GND') : pin.toUpperCase()));

/** The first set, chosen for a first Arduino lesson, and the other parts with a package of their own. */
export const FOOTPRINTS: Readonly<Record<string, Footprint>> = {
	// 0.3 in to 1 in: lying flat over three columns, up to bent out wide.
	resistor: pair('a', 'b', 3, 10),
	// The cathode is the end with the band.
	diode: pair('anode', 'cathode', 3, 10),
	// The anode is the long leg, the cathode the short one by the flat side.
	led: pair('anode', 'cathode', 1, 5),
	bicolour: pair('a', 'b', 1, 5),
	// As an LED, with its collector the short leg by the flat side.
	phototransistor: pair('emitter', 'collector', 1, 5),
	// The common leg is the longest, and red is by the flat side.
	rgbled: row(1, 'red', 'common', 'green', 'blue'),
	// 3 mm from wire to wire, and thin wire: it lies with its face up.
	ldr: pair('a', 'b', 1, 3),
	thermistor: pair('a', 'b', 1, 4),
	// Its legs go down past its two sides, 0.2 in apart.
	photodiode: pair('anode', 'cathode', 2, 3),
	// A ceramic disc.
	capacitor: pair('a', 'b', 1, 3),
	// A round bridge's legs are a square of 5.1 mm, bent out to straddle the
	// channel: two of them in one column of one side would be joined.
	[BRIDGE_KIND]: {
		legs: ['plus', 'ac1', 'minus', 'ac2'].map((pin) => ({ name: pin, pin })),
		shape: { kind: 'rigid', long: true, at: [{ col: 0, row: 0 }, { col: 2, row: 0 }, { col: 2, row: -3 }, { col: 0, row: -3 }] }
	},
	darlington: to92('base', 'collector', 'emitter'),
	darlingtonp: to92('base', 'collector', 'emitter'),
	// A radial can: its leads are 2 to 12.5 mm apart by its width, and bend.
	electrolytic: pair('plus', 'minus', 1, 5),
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
	ds18b20: to92(...DS_LEGS),
	// Of one with no number: as a 2N3904, a 2N3906, a 2N7000 and a TP2104 have them.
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
	},
	// A slide switch with three legs, the middle one common. The slider joins it to the leg it is at: 1 is closed.
	switch: row(1, { name: '1', pin: 'a' }, { name: '2', pin: 'b' }, { name: '3', pin: NO_PIN }),
	spdt: row(1, 'no', 'com', 'nc'),
	// Two stiff wires out of the bottom of each, 5 mm apart.
	inductor: pair('a', 'b', 2, 3),
	crystal: pair('a', 'b', 2, 3),
	buzzer: row(2, 'plus', 'minus'),
	// An SW-520D's pins are 2.4 mm apart.
	tilt: row(1, 'a', 'b'),
	// A receiver's three legs are a tenth of an inch apart.
	irreceiver: row(1, 'OUT', 'GND', 'VCC'),
	// As an LED: its wires bend to a tenth of an inch.
	lamp: pair('a', 'b', 1, 5),
	// A 5 x 20 mm fuse in an open holder, 22.5 mm from pin to pin.
	fuse: row(9, 'a', 'b'),
	// A probe clips onto one hole, or the leg that is in it.
	probe: {
		legs: [{ name: 'p', pin: 'p' }],
		shape: { kind: 'rigid', at: [{ col: 0, row: 0 }] }
	},
	// A film trimmer: two legs are the rotor, and the stator is across the channel from them.
	varcap: {
		legs: [
			{ name: 'a', pin: 'a' },
			{ name: 'a2', pin: 'a' },
			{ name: 'b', pin: 'b' }
		],
		shape: {
			kind: 'rigid',
			at: [
				{ col: 0, row: 0 },
				{ col: 2, row: 0 },
				{ col: 1, row: 3 }
			]
		}
	},
	// Pins 1 to 3 are the primary and 4 to 6 the secondary, with 1 and 4 the dotted ends. 2 and 5 are taps.
	transformer: {
		legs: ['p1', NO_PIN, 'p2', 's1', NO_PIN, 's2'].map((pin, i) => ({ name: String(i + 1), pin })),
		shape: { kind: 'rigid', long: true, at: [0, 1, 2, 3, 4, 5].map((i) => (i < 3 ? { col: i, row: 0 } : { col: 5 - i, row: -5 })) }
	},
	regulator: to220('7805'),
	[DIP_KIND]: dipSwitch(DIP_MOST)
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

const carrierFootprints = new WeakMap<Carrier, Footprint>();

/** A carrier: a leg under each pin of its part, by the pin's name. */
function carrierFootprint(look: string): Footprint | undefined {
	const carrier = carrierOf(look);
	if (!carrier) return undefined;
	let made = carrierFootprints.get(carrier);
	if (!made) {
		const [first] = carrier.pins;
		made = {
			legs: carrier.pins.map(({ name, pin }) => ({ name, pin })),
			shape: { kind: 'rigid', long: true, at: carrier.pins.map(({ x, y }) => ({ col: (x - first.x) / PITCH, row: (y - first.y) / PITCH })) }
		};
		carrierFootprints.set(carrier, made);
	}
	return made;
}

/**
 * How a part of this look (`lookOf`) sits in holes, or undefined if it cannot
 * go on a board. A kind alone is as it is new: which pin a leg is can depend
 * on more than the kind, so a part is asked for with `footprintFor`.
 */
export function footprintOf(look: string): Footprint | undefined {
	if (Object.hasOwn(FOOTPRINTS, look)) return FOOTPRINTS[look];
	const known = madeFootprints.get(look);
	if (known) return known;
	const [, regulator] = /^regulator-(.+)$/.exec(look) ?? [];
	const [, kind, number] = /^(npn|pnp|nmos|darlington|darlingtonp)-(.+)$/.exec(look) ?? [];
	const transistor = kind ? TRANSISTORS[kind][number] : undefined;
	// The active buzzer's pins are 7.6 mm apart.
	const active = look === `${BUZZER_KIND}-${ACTIVE_BUZZER.part}` ? row(3, 'plus', 'minus') : undefined;
	const four = look === `${DIP_KIND}-4` ? dipSwitch(4) : undefined;
	// The flat bridge's legs are in a row 3.85 mm apart, spread here to every other column.
	const flat = look === `${BRIDGE_KIND}-${FLAT_BRIDGE}` ? row(2, 'plus', 'ac1', 'ac2', 'minus') : undefined;
	const made = regulator ? to220(regulator) : transistor ? to92(...transistor.legs) : (active ?? four ?? flat ?? boardFootprint(look) ?? dipFootprint(look));
	if (made) madeFootprints.set(look, made);
	// Not kept by its look: a subcircuit imported again has other pins under the same one.
	return made ?? carrierFootprint(look);
}

/** How this part sits in holes: each leg on the pin it has with the values the part has. */
export const footprintFor = (part: Pick<Instance, 'kind' | 'params'>): Footprint | undefined => footprintOf(lookOf(part));

/**
 * The case a part is drawn in and takes room as, where its kind does not say
 * it: `to92`, `regulator` for a TO-220, or `sot223` for one of those soldered
 * to a board with three pins. A transistor with a metal tab is in the second, a
 * 78L05 in the first and an AMS1117 in the third.
 */
export function caseKind(part: Pick<Instance, 'kind' | 'params'>): string {
	const { kind, params } = part;
	if (kind === BUZZER_KIND && params.part === ACTIVE_BUZZER.part) return 'tmb12a05';
	if (kind === DIP_KIND) return `dip${dipCount(part)}`;
	if (kind === BRIDGE_KIND) return params.part === FLAT_BRIDGE ? 'kbpm' : 'wob';
	if (kind === ELECTROLYTIC_KIND) return electrolyticCase(Number(params.capacitance), Number(params.rated_voltage));
	if (kind === 'temperature' || kind === 'ds18b20' || (kind === 'regulator' && params.part === '78L05')) return 'to92';
	if (kind === 'regulator' && String(params.part).startsWith('AMS1117')) return 'sot223';
	if (kind === 'npn' || kind === 'pnp' || kind === 'darlington' || kind === 'darlingtonp' || kind === 'nmos' || kind === 'pmos') return numberedTransistor(part)?.tab ? 'regulator' : 'to92';
	return kind;
}

/** What a TO-92 has on its flat face: the part's number, or with none its kind. */
export const to92Print = (part: Pick<Instance, 'kind' | 'params'>): string =>
	part.kind === 'temperature' || part.kind === 'regulator' || numberedTransistor(part) ? String(part.params.part) : part.kind.toUpperCase();

/** The lines on the flat face of a TO-92, where it is seen upright: a DS18B20 has its maker over its number. */
export const to92Lines = (part: Pick<Instance, 'kind' | 'params'>): string[] => (part.kind === 'ds18b20' ? ['DALLAS', '18B20'] : [to92Print(part)]);

/** What a TO-220 or a SOT-223 has on its face: its number, the voltage after it if it says one, and by each leg from the left what it is. */
export function to220Print(part: Pick<Instance, 'kind' | 'params'>): { name: string; volts?: string; legs: string[] } {
	const name = String(part.params.part);
	// A voltage after a dash is what it is called and not what is printed large.
	const [number, volts] = name.split('-');
	return { name: number, volts, legs: part.kind === 'regulator' ? regulatorPrint(name) : numberedTransistor(part)!.legs.map((pin) => pin[0].toUpperCase()) };
}

/** A leg as it is called: its name, and for one that is numbered what it is, `1 (IN)`. */
export function legLabel(part: Pick<Instance, 'kind' | 'params'>, leg: string): string {
	if (part.kind === 'regulator') return `${leg} (${regulatorPrint(String(part.params.part))[Number(leg) - 1]})`;
	if (isCarried(part.kind)) return part.kind.startsWith(SUBCIRCUIT_PREFIX) ? leg : (carrierOf(lookOf(part))?.pins.find(({ name }) => name === leg)?.print || leg);
	const pin = footprintFor(part)?.legs.find(({ name }) => name === leg)?.pin;
	return part.kind === 'transformer' && pin ? `${leg} (${pin.toUpperCase()})` : leg;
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
