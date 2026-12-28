/**
 * A breadboard as a document holds it: read back, checked against the
 * drawing it goes with, and kept in step with that drawing's parts.
 *
 * Reading checks only the shape, as `migrate` does for the rest of the
 * document. Whether every leg names a part on the drawing and a hole that is
 * there is asked where the document is opened, beside the drawing.
 */

import type { Instance, Point, Rotation, Schematic } from '../schematic/model';
import { parseHole, type Board } from './board';
import { footprintFor, socketsOf } from './footprints';
import type { Breadboard, Jumper, JumperColour, LegEnd, Placement } from './lower';

export const JUMPER_COLOURS: readonly JumperColour[] = ['red', 'black', 'blue', 'green', 'yellow', 'orange', 'white'];

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isRotation = (value: unknown): value is Rotation => value === 0 || value === 90 || value === 180 || value === 270;

/** A breadboard that could not be read, by what in it could not. */
export class DamagedBreadboard extends Error {
	constructor(
		readonly what: string,
		detail: string
	) {
		super(`That ${what} has a breadboard that cannot be read (${detail}).`);
	}
}

function readEnd(raw: unknown, fail: (detail: string) => never, where: string): LegEnd {
	if (!isObject(raw)) fail(where);
	if ('on' in raw) {
		if (typeof raw.on !== 'string' || typeof raw.hole !== 'string') fail(where);
		return { on: raw.on, hole: raw.hole };
	}
	if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) fail(where);
	return { x: raw.x, y: raw.y };
}

function readBoard(raw: unknown, fail: (detail: string) => never): Board {
	if (!isObject(raw) || typeof raw.id !== 'string' || raw.id === '') fail('a board');
	if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) fail(`where board ${raw.id} is`);
	// The 830 with unbroken rails is the only board there is yet. A size or
	// rails this build does not know would be a board drawn wrong.
	if (raw.size !== '830') fail(`the size of board ${raw.id}`);
	if (raw.rails !== undefined && raw.rails !== 'continuous') fail(`the rails of board ${raw.id}`);
	return { id: raw.id, x: raw.x, y: raw.y, size: '830', rails: 'continuous' };
}

function readPlacement(raw: unknown, fail: (detail: string) => never): Placement {
	if (!isObject(raw) || typeof raw.part !== 'string' || !isObject(raw.legs)) fail('a placement');
	// Built whole rather than assigned key by key, so a leg named `__proto__`
	// is a leg like any other, and refused as one the part does not have.
	const legs: Record<string, LegEnd> = Object.fromEntries(
		Object.entries(raw.legs).map(([leg, end]) => [leg, readEnd(end, fail, `a leg of ${raw.part}`)])
	);
	const rotation = raw.rotation ?? 0;
	if (!isRotation(rotation)) fail(`how ${raw.part} is turned`);
	return { part: raw.part, legs, rotation };
}

function readJumper(raw: unknown, fail: (detail: string) => never): Jumper {
	if (!isObject(raw) || typeof raw.id !== 'string') fail('a jumper');
	const colour = raw.colour as JumperColour;
	if (!JUMPER_COLOURS.includes(colour)) fail(`the colour of jumper ${raw.id}`);
	const jumper: Jumper = {
		id: raw.id,
		from: readEnd(raw.from, fail, `an end of jumper ${raw.id}`),
		to: readEnd(raw.to, fail, `an end of jumper ${raw.id}`),
		colour
	};
	if (raw.bends !== undefined) {
		if (!Array.isArray(raw.bends)) fail(`the bends of jumper ${raw.id}`);
		jumper.bends = raw.bends.map((bend): Point => {
			if (!isObject(bend) || !isFiniteNumber(bend.x) || !isFiniteNumber(bend.y)) fail(`the bends of jumper ${raw.id}`);
			return { x: bend.x, y: bend.y };
		});
	}
	return jumper;
}

/**
 * A breadboard as a document has it, checked for shape and copied, so nothing
 * of what was read is shared with the document it came from. `what` names the
 * document in the error, as `migrate` does.
 */
export function readBreadboard(raw: unknown, what = 'file'): Breadboard {
	const fail: (detail: string) => never = (detail) => {
		throw new DamagedBreadboard(what, detail);
	};
	if (!isObject(raw)) fail('not a breadboard');
	const list = (key: string): unknown[] => {
		const value = raw[key] ?? [];
		if (!Array.isArray(value)) fail(`its ${key}`);
		return value as unknown[];
	};
	return {
		boards: list('boards').map((board) => readBoard(board, fail)),
		placements: list('placements').map((placement) => readPlacement(placement, fail)),
		jumpers: list('jumpers').map((jumper) => readJumper(jumper, fail))
	};
}

/**
 * Why a breadboard does not go with this drawing, or null when it does. Every
 * placement is of a part on the drawing that has a footprint, once, with no
 * leg it does not have; every end in a hole names a board or a part that
 * holds sockets and a hole it has; no hole has two ends in it. A document is
 * never written otherwise, so one that is has been damaged on the way.
 */
export function breadboardRefusal(schematic: Schematic, breadboard: Breadboard): string | null {
	const instances = new Map(schematic.instances.map((instance) => [instance.id, instance] as const));
	const boards = new Set<string>();
	for (const board of breadboard.boards) {
		if (boards.has(board.id) || instances.has(board.id)) return `Two things on the breadboard are both ${board.id}.`;
		boards.add(board.id);
	}

	const taken = new Set<string>();
	// A probe shares a hole with what is in it, but not with another probe.
	const probed = new Set<string>();
	const plugged = (end: LegEnd, whose: string, holes = taken): string | null => {
		if (!('on' in end)) return null;
		const holder: Instance | undefined = instances.get(end.on);
		const exists = holder ? socketsOf(holder).includes(end.hole) : boards.has(end.on) && parseHole(end.hole) !== null;
		if (!exists) return `${whose} is in a hole that is not there (${end.on} ${end.hole}).`;
		const key = `${end.on}:${end.hole}`;
		if (holes.has(key)) return `Two ends are in one hole (${end.on} ${end.hole}).`;
		holes.add(key);
		return null;
	};

	const placed = new Set<string>();
	for (const placement of breadboard.placements) {
		const part = instances.get(placement.part);
		if (!part) return `A part on the breadboard is not in the circuit (${placement.part}).`;
		const footprint = footprintFor(part);
		if (!footprint) return `${part.name} cannot go on a breadboard.`;
		if (placed.has(part.id)) return `${part.name} is on the breadboard twice.`;
		placed.add(part.id);
		const legs = new Set(footprint.legs.map((leg) => leg.name));
		for (const [leg, end] of Object.entries(placement.legs)) {
			if (!legs.has(leg)) return `${part.name} has no leg ${leg}.`;
			const refused = plugged(end, `${part.name}'s leg ${leg}`, part.kind === 'probe' ? probed : taken);
			if (refused) return refused;
		}
	}

	const jumpers = new Set<string>();
	for (const jumper of breadboard.jumpers) {
		if (jumpers.has(jumper.id)) return `Two jumpers are both ${jumper.id}.`;
		jumpers.add(jumper.id);
		const refused = plugged(jumper.from, 'A jumper') ?? plugged(jumper.to, 'A jumper');
		if (refused) return refused;
	}
	return null;
}

/**
 * The breadboard without what a part deleted from the drawing leaves behind:
 * what goes into a document, and what a new leg is checked against. The part
 * takes its placement with it. A jumper into a part that is gone goes too,
 * since the socket it was in is. A leg in such a socket is left out of its
 * placement, which keeps its other legs and the holes they are in. Until
 * then the editor keeps all of it, so undoing the delete finds it there.
 */
export function keptBreadboard(schematic: Schematic, breadboard: Breadboard): Breadboard {
	const ids = new Set(schematic.instances.map((instance) => instance.id));
	const boards = new Set(breadboard.boards.map((board) => board.id));
	const there = (end: LegEnd) => !('on' in end) || boards.has(end.on) || ids.has(end.on);
	return {
		boards: breadboard.boards,
		placements: breadboard.placements
			.filter((placement) => ids.has(placement.part))
			.map((placement) => ({
				...placement,
				legs: Object.fromEntries(Object.entries(placement.legs).filter(([, end]) => there(end)))
			})),
		jumpers: breadboard.jumpers.filter((jumper) => there(jumper.from) && there(jumper.to))
	};
}

/** The breadboard with its parts, boards and jumpers renamed: what follows a re-keyed drawing. */
export function rekeyBreadboard(
	breadboard: Breadboard,
	remap: ReadonlyMap<string, string>,
	fresh: () => string
): Breadboard {
	const ids = new Map(remap);
	for (const board of breadboard.boards) ids.set(board.id, fresh());
	const end = (at: LegEnd): LegEnd => ('on' in at ? { on: ids.get(at.on) ?? at.on, hole: at.hole } : { ...at });
	return {
		boards: breadboard.boards.map((board) => ({ ...board, id: ids.get(board.id)! })),
		placements: breadboard.placements.map((placement) => ({
			part: ids.get(placement.part) ?? placement.part,
			legs: Object.fromEntries(Object.entries(placement.legs).map(([leg, at]) => [leg, end(at)])),
			rotation: placement.rotation
		})),
		jumpers: breadboard.jumpers.map((jumper) => ({
			...jumper,
			id: fresh(),
			from: end(jumper.from),
			to: end(jumper.to),
			...(jumper.bends ? { bends: jumper.bends.map((bend) => ({ ...bend })) } : {})
		}))
	};
}
