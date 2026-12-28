/**
 * Holes by name, and the ways a part can sit in them: the app's geometry, asked
 * by name instead of by pointer.
 */

import {
	COLUMNS,
	holeAtOffset,
	holeOffset,
	parseHole,
	PITCH,
	ROWS,
	stripOf,
	STRIPS,
	terminalName
} from '$lib/breadboard/board';
import { caseOutlines } from '$lib/breadboard/cases';
import { packageOf } from '$lib/breadboard/dip';
import { DISPLAY_KINDS } from '$lib/breadboard/displays';
import { turnStep } from '$lib/breadboard/edit';
import { FOOTPRINTS, footprintOf, type Footprint } from '$lib/breadboard/footprints';
import { circuitBoard } from '$lib/breadboard/modules';
import { BUILT_IN } from '$lib/parts/library';
import { CHIP_PREFIX, type Point, type Rotation } from '$lib/schematic/model';
import type { Fault } from './faults';

/** Which hole each leg is in, by leg name. */
export type Holes = Record<string, string>;

export interface Way {
	holes: Holes;
	rotation: Rotation;
}

/** In pitches, from the board's top-left hole. */
export interface Rect {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

const HOLES_ARE = 'Holes are a1 to j63, and on the rails top+1 to top+50, top-, bottom+ and bottom-.';
const ANCHORS = ROWS.flatMap((row) => Array.from({ length: COLUMNS }, (_, i) => terminalName(row, i + 1)));

export function readHole(text: string, at: string, faults: Fault[]): string | null {
	const name = text.replace(/\s+/g, '').toLowerCase();
	if (parseHole(name)) return name;
	const turned = /^(\d+)([a-j])$/.exec(name);
	const near = turned && `${turned[2]}${turned[1]}`;
	faults.push({
		code: 'unknown_hole',
		at,
		message: `There is no hole ${text.slice(0, 40)}. ${HOLES_ARE}`,
		...(near && parseHole(near) ? { did_you_mean: near } : {})
	});
	return null;
}

export function spotOf(hole: string): Point {
	const { x, y } = holeOffset(hole)!;
	return { x: x / PITCH, y: y / PITCH };
}

const apart = (a: string, b: string): number => {
	const [p, q] = [spotOf(a), spotOf(b)];
	return Math.hypot(p.x - q.x, p.y - q.y);
};

/** The strips a column to each side of a hole's. A rail has none. */
export function besides(hole: string): string[] {
	const place = parseHole(hole)!;
	if (place.kind === 'rail') return [];
	return [place.column - 1, place.column + 1]
		.filter((column) => column >= 1 && column <= COLUMNS)
		.map((column) => stripOf(terminalName(place.row, column))!);
}

/** The holes a part's body is over. One whose legs are in a line and do not bend is wider than the line. */
export function bodyOf(kind: string, holes: readonly string[]): Rect {
	const footprint = footprintOf(kind)!;
	const spots = holes.map(spotOf);
	// A part with a case of its own is as large as its case.
	const own = caseOutlines(kind, spots.map((p) => ({ x: p.x * PITCH, y: p.y * PITCH }))).flat();
	if (own.length > 0) {
		const [xs, ys] = [own.map((p) => p.x / PITCH), own.map((p) => p.y / PITCH)];
		return { left: Math.floor(Math.min(...xs)), right: Math.ceil(Math.max(...xs)), top: Math.floor(Math.min(...ys)), bottom: Math.ceil(Math.max(...ys)) };
	}
	const pack = packageOf(kind);
	// How far a package goes past its outer legs, in holes.
	const past = (size: number, legs: number) => Math.max(0, Math.ceil((size / 2.54 - legs) / 2));
	const wide = pack ? past(pack.width, pack.rows) : footprint.shape.kind === 'rigid' && spots.every((p) => p.y === spots[0].y) ? 1 : 0;
	// A Nano is longer than its rows by its USB socket at one end and its screw holes at the other.
	const longer = pack ? past(pack.length, pack.legs.length / 2 - 1) : isLong(footprint) ? 2 : 0;
	return {
		left: Math.min(...spots.map((p) => p.x)) - longer,
		right: Math.max(...spots.map((p) => p.x)) + longer,
		top: Math.min(...spots.map((p) => p.y)) - wide,
		bottom: Math.max(...spots.map((p) => p.y)) + wide
	};
}

/** Every way a part can sit with the legs in `given` where they are. With none, only the ways it is usually put. */
export function waysToSit(footprint: Footprint, given: Holes): Way[] {
	const { legs, shape } = footprint;
	const held = Object.entries(given);
	const matches = (holes: Holes) => held.every(([leg, hole]) => holes[leg] === hole);
	const found: Way[] = [];

	if (shape.kind === 'rigid') {
		const turns = held.length === 0 ? ([0] as const) : shape.long ? ([0, 180] as const) : ([0, 90, 180, 270] as const);
		// A row on each side of the channel: in one strip, two pins of a chip are one.
		const apartEnough = (holes: Holes) => !shape.long || new Set(Object.values(holes).map(stripOf)).size === legs.length;
		for (const rotation of turns) {
			for (const anchor of ANCHORS) {
				const holes: Holes = {};
				legs.forEach((leg, i) => {
					const hole = stepFrom(anchor, turnStep(shape.at[i], rotation));
					if (hole) holes[leg.name] = hole;
				});
				if (Object.keys(holes).length === legs.length && matches(holes) && apartEnough(holes)) found.push({ holes, rotation });
			}
		}
		return found;
	}

	const [a, b] = legs.map((leg) => leg.name);
	const reaches = (from: string, to: string) => {
		const span = apart(from, to);
		return span >= shape.minSpan - 1e-9 && span <= shape.maxSpan + 1e-9;
	};
	if (given[a] && given[b]) return reaches(given[a], given[b]) ? [{ holes: { ...given }, rotation: 0 }] : [];
	if (held.length > 0) {
		const [[leg, hole]] = held;
		const free = leg === a ? b : a;
		return STRIPS.flatMap((strip) => strip.holes)
			.filter((other) => other !== hole && reaches(hole, other))
			.map((other) => ({ holes: { ...given, [free]: other }, rotation: 0 }));
	}
	// Lying along the columns, either way round.
	for (const row of ROWS) {
		for (let column = 1; column <= COLUMNS; column++) {
			for (let span = Math.ceil(shape.minSpan); span <= shape.maxSpan && column + span <= COLUMNS; span++) {
				const [left, right] = [terminalName(row, column), terminalName(row, column + span)];
				found.push({ holes: { [a]: left, [b]: right }, rotation: 0 }, { holes: { [a]: right, [b]: left }, rotation: 0 });
			}
		}
	}
	return found;
}

const stepFrom = (hole: string, step: { col: number; row: number }): string | null => {
	const from = holeOffset(hole)!;
	return holeAtOffset({ x: from.x + step.col * PITCH, y: from.y + step.row * PITCH });
};

const onBoard = (kind: string): boolean => footprintOf(kind) !== undefined || circuitBoard(kind) !== undefined;

/** The types that go on a breadboard, the ones with sockets beside it included. The chips are said as one: there are too many to list. */
export const ON_BOARD: readonly string[] = [
	...Object.keys(FOOTPRINTS),
	...DISPLAY_KINDS,
	...BUILT_IN.map(({ kind }) => kind).filter((kind) => !kind.startsWith(CHIP_PREFIX) && circuitBoard(kind)),
	`every ${CHIP_PREFIX} type`
];

/** The types that do not go on a breadboard: the shorter list. */
export const OFF_BOARD: readonly string[] = BUILT_IN.map(({ kind }) => kind).filter((kind) => !onBoard(kind));

/** How a type goes on a breadboard, in words. */
export function sitting(kind: string): string {
	const footprint = footprintOf(kind);
	if (!footprint) {
		return onBoard(kind)
			? 'Beside the board. Jumpers go in its sockets, which have the names of its pins: "U1.D13".'
			: 'Does not go on a breadboard.';
	}
	const { legs, shape } = footprint;
	const names = legs.map(({ name, pin }) => (name === pin ? name : pin ? `${name} (pin ${pin})` : `${name} (not used)`)).join(', ');
	// The same three legs are other pins in another family.
	const others = kind === 'regulator' ? ['79xx', 'LM317'].map((part) => ` ${part}: ${footprintOf(`regulator-${part}`)!.legs.map((leg) => `${leg.name} (pin ${leg.pin})`).join(', ')}.`).join('') : '';
	if (shape.kind === 'rigid') return `Legs ${names}.${others} They do not bend. ${isLong(footprint) ? ACROSS : ''}${example(footprint, packageOf(kind) || !isLong(footprint) ? 'e10' : 'h10')}`;
	const reach = Number.isFinite(shape.maxSpan) ? `${shape.minSpan} to ${shape.maxSpan} holes apart` : 'any distance apart';
	return `Legs ${names}, ${reach}.`;
}

const isLong = ({ shape }: Footprint) => shape.kind === 'rigid' && Boolean(shape.long);

/** Of a chip, a display, and a Nano. */
const ACROSS = 'It lies across the channel, a row of legs on each side. ';
const FREE = 'Give one leg only, and the rest are found.';

/** Where the other legs of a part that do not bend are, with the first in `hole`. */
function example(footprint: Footprint, hole: string | undefined): string {
	if (hole === undefined) return FREE;
	const { legs, shape } = footprint;
	const steps = shape.kind === 'rigid' ? shape.at : [];
	// A long part may go there the other way round only.
	const way = isLong(footprint) ? waysToSit(footprint, { [legs[0].name]: hole })[0] : undefined;
	let rest = legs.slice(1).map((leg, i) => ({ leg: leg.name, hole: way ? way.holes[leg.name] : stepFrom(hole, steps[i + 1]) }));
	if (rest.some((other) => !other.hole)) return FREE;
	// Two rows: their ends say it.
	const row = legs.length / 2;
	if (isLong(footprint)) rest = [rest[row - 2], rest[row - 1], rest[2 * row - 2]];
	return `With ${legs[0].name} in ${hole}: ${rest.map((other) => `${other.leg} in ${other.hole}`).join(', ')}.`;
}

/** Why these holes do not fit a part, and what would. */
export function misfit(name: string, footprint: Footprint, holes: Holes): string {
	const { legs, shape } = footprint;
	const first = holes[legs[0].name];
	if (shape.kind === 'flexible') {
		const second = holes[legs[1].name];
		const span = Math.round(apart(first, second) * 10) / 10;
		return `The legs of ${name} reach ${shape.minSpan} to ${shape.maxSpan} holes apart. ${first} and ${second} are ${span} apart.`;
	}
	if (!isLong(footprint)) return `The legs of ${name} do not bend, and do not fit there. ${example(footprint, first)}`;
	// An example from the hole given, if its first leg can go there at all.
	const can = first && waysToSit(footprint, { [footprint.legs[0].name]: first }).length > 0;
	return `The legs of ${name} do not bend, and do not fit there. ${ACROSS}${example(footprint, can ? first : 'e10')}`;
}
