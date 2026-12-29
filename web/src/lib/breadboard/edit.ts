/**
 * The geometry of editing a breadboard: where a part's legs land when it is
 * dropped, moved, bent or turned, and what is under a point.
 *
 * Pure functions of the board as it is, so the tools that call them can be
 * driven with synthetic pointers and the answers checked without a browser.
 * Whether a hole may take a leg is not asked here: `plugRefusal` and the
 * app's `plug` say that, with the reason.
 */

import type { Rect } from '../canvas/geometry';
import type { Instance, Point, Rotation, Schematic } from '../schematic/model';
import { COLUMNS, PITCH, holeOffset, railName, stripOf, terminalName, type Row } from './board';
import { footprintFor, footprintOf, type LatticeStep, liesUnder, turnOf } from './footprints';
import { holeKey, type Breadboard, type Jumper, type LegEnd, type Placement } from './lower';
import { holderShape } from './modules';
import { endPoint, holeAt, type Table } from './table';

/**
 * Where a flexible part's second leg goes from its first when it is placed:
 * along the columns, at the span it is usually bent to. A battery's leads go
 * one above the other, so dropped on a rail its minus is in the rail beside.
 */
const USUAL: Readonly<Record<string, LatticeStep>> = {
	resistor: { col: 4, row: 0 },
	led: { col: 2, row: 0 },
	bicolour: { col: 2, row: 0 },
	phototransistor: { col: 2, row: 0 },
	capacitor: { col: 2, row: 0 },
	electrolytic: { col: 2, row: 0 },
	battery: { col: 0, row: 1 }
};

/** Can a part of this kind go on the board view: one with a footprint, or one that holds sockets, as an Uno does. */
export function onBoard(kind: string): boolean {
	return footprintOf(kind) !== undefined || holderShape(kind) !== undefined;
}

/** Each leg's place from the first leg, in pitches, as a part of this kind is placed; null with no footprint. */
export function restingSteps(kind: string): LatticeStep[] | null {
	const footprint = footprintOf(kind);
	if (!footprint) return null;
	if (footprint.shape.kind === 'rigid') return [...footprint.shape.at];
	return [{ col: 0, row: 0 }, USUAL[kind] ?? { col: Math.max(footprint.shape.minSpan, 1), row: 0 }];
}

/** A lattice step turned a quarter turn at a time, clockwise as the board is drawn. */
export function turnStep(step: LatticeStep, rotation: Rotation): LatticeStep {
	let { col, row } = step;
	for (let turn = 0; turn < rotation / 90; turn++) [col, row] = [-row, col];
	// No negative zero: it would compare unequal in a deep check.
	return { col: col + 0, row: row + 0 };
}

/** The nearest point on the board's lattice, counted from the first board. */
export function latticePoint(breadboard: Breadboard, point: Point): Point {
	const origin = breadboard.boards[0] ?? { x: 0, y: 0 };
	return {
		x: origin.x + Math.round((point.x - origin.x) / PITCH) * PITCH,
		y: origin.y + Math.round((point.y - origin.y) / PITCH) * PITCH
	};
}

/**
 * How many rows a part with two rows of legs has to go down, or up, for one of
 * them to be on each side of the channel: 0 when it is so already, when it is
 * not over a board's holes, or when it is turned across. Along the board it
 * stays where it was put, off its end included.
 */
function acrossChannel(breadboard: Breadboard, points: readonly Point[]): number {
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
	const middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (top + bottom) / 2 };
	const board = breadboard.boards.find((b) => {
		const [x, y] = [middle.x - b.x, middle.y - b.y];
		return x >= 0 && x <= (COLUMNS - 1) * PITCH && y >= -PITCH && y <= LAST_ROW + PITCH;
	});
	const apart = (bottom - top) / PITCH;
	const row = (name: Row) => holeOffset(terminalName(name, 1))!.y / PITCH;
	if (!board || new Set(ys).size !== 2 || apart < row('e') - row('f') || apart > row('a') - row('j')) return 0;
	const at = (top - board.y) / PITCH;
	const least = Math.max(row('j'), row('e') - apart);
	const most = Math.min(row('f'), row('a') - apart);
	return Math.min(Math.max(at, least), most) - at;
}

/** Down to the last line of holes, from the first. */
const LAST_ROW = holeOffset(railName('bottom', '-', 1))!.y;

/** What an end at a point is in: the hole or socket there, or the air. */
export function endAt(table: Table, breadboard: Breadboard, point: Point): LegEnd {
	return holeAt(table, breadboard, point) ?? { x: point.x, y: point.y };
}

/** Where a part's legs go, by leg name, for its first leg (or its centre) at a point. */
export interface Drop {
	legs: Record<string, LegEnd>;
	/** Each leg's point, in the footprint's order. */
	points: Point[];
}

/**
 * Where the legs of a part of `kind` land when it is dropped at `at`. With a
 * mouse the first leg goes in the hole under the pointer. With a finger,
 * which hides that hole, the part's centre goes under it and each leg in the
 * hole nearest where it falls; a long part is held so with a mouse too, and
 * goes to the nearest rows that are across the channel.
 * `swapped` puts a flexible part's legs the other way round, which is what
 * turning one does.
 */
export function dropLegs(
	table: Table,
	breadboard: Breadboard,
	kind: string,
	at: Point,
	options: { rotation?: Rotation; swapped?: boolean; fromCentre?: boolean } = {}
): Drop | null {
	const footprint = footprintOf(kind);
	const resting = restingSteps(kind);
	if (!footprint || !resting) return null;
	const long = turnOf(kind) === 180;
	const steps = resting.map((step) => turnStep(step, options.rotation ?? 0));
	if (options.swapped && footprint.shape.kind === 'flexible') steps.reverse();
	let anchor = at;
	if (options.fromCentre || long) {
		const col = steps.reduce((sum, s) => sum + s.col, 0) / steps.length;
		const row = steps.reduce((sum, s) => sum + s.row, 0) / steps.length;
		anchor = { x: at.x - col * PITCH, y: at.y - row * PITCH };
	}
	// Over a hole, from the hole itself: a second board need not sit on the first one's lattice.
	const hole = holeAt(table, breadboard, anchor);
	anchor = (hole && endPoint(table, hole)) ?? latticePoint(breadboard, anchor);
	const landed = steps.map((step) => ({ x: anchor.x + step.col * PITCH, y: anchor.y + step.row * PITCH }));
	const down = long ? acrossChannel(breadboard, landed) * PITCH : 0;
	const points = landed.map(({ x, y }) => ({ x, y: y + down }));
	const legs: Record<string, LegEnd> = {};
	footprint.legs.forEach((leg, i) => (legs[leg.name] = endAt(table, breadboard, points[i])));
	return { legs, points };
}

/** Each leg's point as it is now, by leg name; a leg in a hole not on the table has none. */
function legPointsByName(table: Table, placement: Placement): Map<string, Point> {
	const points = new Map<string, Point>();
	for (const [leg, end] of Object.entries(placement.legs)) {
		const at = endPoint(table, end);
		if (at) points.set(leg, at);
	}
	return points;
}

/**
 * A placement moved by a number of pitches, its legs keeping their shape: each
 * leg goes in the hole it is over after the move, or into the air. A `long`
 * part stays across the channel.
 */
export function movedPlacement(table: Table, breadboard: Breadboard, placement: Placement, by: LatticeStep, long = false): Placement {
	const points = legPointsByName(table, placement);
	const down = long ? acrossChannel(breadboard, [...points.values()].map(({ x, y }) => ({ x: x + by.col * PITCH, y: y + by.row * PITCH }))) : 0;
	const legs: Record<string, LegEnd> = {};
	for (const [leg, end] of Object.entries(placement.legs)) {
		const at = points.get(leg);
		legs[leg] = at ? endAt(table, breadboard, { x: at.x + by.col * PITCH, y: at.y + (by.row + down) * PITCH }) : end;
	}
	return { ...placement, legs };
}

/**
 * A flexible part with one leg bent to a point: the hole or socket there, or
 * the lattice point nearest it, kept between the footprint's spans from the
 * other leg. Too far and it stops at the longest span towards the point; too
 * near and at the shortest. Null for a part that does not bend, or a point on
 * the other leg itself.
 */
export function bentPlacement(
	table: Table,
	breadboard: Breadboard,
	placement: Placement,
	instance: Instance,
	leg: string,
	to: Point
): Placement | null {
	const footprint = footprintFor(instance);
	if (footprint?.shape.kind !== 'flexible') return null;
	const { minSpan, maxSpan } = footprint.shape;
	const hole = holeAt(table, breadboard, to);
	let target = hole ? endPoint(table, hole)! : latticePoint(breadboard, to);
	const other = footprint.legs.find((l) => l.name !== leg);
	const fixed = other && placement.legs[other.name] && endPoint(table, placement.legs[other.name]);
	if (fixed) {
		const dx = (target.x - fixed.x) / PITCH;
		const dy = (target.y - fixed.y) / PITCH;
		const span = Math.hypot(dx, dy);
		if (span === 0) return null;
		if (span > maxSpan || span < minSpan) {
			const scale = (span > maxSpan ? maxSpan : minSpan) / span;
			// Towards the fixed leg when it is too long, away from it when too
			// short, so the step that is left is still within the spans.
			const round = span > maxSpan ? Math.trunc : (v: number) => Math.sign(v) * Math.ceil(Math.abs(v));
			const col = round(dx * scale);
			const row = round(dy * scale);
			const kept = Math.hypot(col, row);
			if (kept < minSpan || kept > maxSpan || kept === 0) return null;
			target = { x: fixed.x + col * PITCH, y: fixed.y + row * PITCH };
		}
	}
	const end = endAt(table, breadboard, target);
	// The hole the point snaps to may be a little further than the point: the span is checked where the leg lands.
	const landed = fixed && endPoint(table, end);
	if (fixed && landed) {
		const span = Math.hypot(landed.x - fixed.x, landed.y - fixed.y) / PITCH;
		if (span > maxSpan + 1e-9 || span < minSpan - 1e-9) return null;
	}
	return { ...placement, legs: { ...placement.legs, [leg]: end } };
}

/**
 * A placement turned as `R` turns it: a rigid part a quarter turn about its
 * first leg, a long one end for end, a flexible one with its two legs swapped. Null for a part with
 * no footprint or a first leg with no place.
 */
export function turnedPlacement(
	table: Table,
	breadboard: Breadboard,
	placement: Placement,
	instance: Instance
): Placement | null {
	const footprint = footprintFor(instance);
	if (!footprint) return null;
	if (footprint.shape.kind === 'flexible') {
		const [a, b] = footprint.legs.map((leg) => leg.name);
		const legs: Record<string, LegEnd> = { ...placement.legs };
		delete legs[a];
		delete legs[b];
		if (placement.legs[b]) legs[a] = placement.legs[b];
		if (placement.legs[a]) legs[b] = placement.legs[a];
		return { ...placement, legs };
	}
	const shape = footprint.shape.at;
	const first = placement.legs[footprint.legs[0].name];
	const start = first && endPoint(table, first);
	if (!start) return null;
	const origin = { ...start };
	const rotation = ((placement.rotation + turnOf(instance.kind)) % 360) as Rotation;
	const steps = shape.map((step) => turnStep(step, rotation));
	// A long part turns about its middle: its first leg goes as far past that as it was before it.
	if (turnOf(instance.kind) === 180) {
		const before = shape.map((step) => turnStep(step, placement.rotation));
		const ends = (axis: 'col' | 'row') => before.map((step) => step[axis]);
		origin.x += (Math.min(...ends('col')) + Math.max(...ends('col'))) * PITCH;
		origin.y += (Math.min(...ends('row')) + Math.max(...ends('row'))) * PITCH;
	}
	const legs: Record<string, LegEnd> = {};
	footprint.legs.forEach((leg, i) => {
		legs[leg.name] = endAt(table, breadboard, { x: origin.x + steps[i].col * PITCH, y: origin.y + steps[i].row * PITCH });
	});
	return { ...placement, legs, rotation };
}

/** The strips a set of ends would join, by `holeKey` of each strip's first hole: what is lit while a part is dragged. */
export function stripsOf(ends: readonly LegEnd[]): Array<{ on: string; strip: string }> {
	const strips: Array<{ on: string; strip: string }> = [];
	for (const end of ends) {
		if (!('on' in end)) continue;
		const strip = stripOf(end.hole);
		if (strip) strips.push({ on: end.on, strip });
	}
	return strips;
}

/** What a press can land on, most particular first. */
export type Pick =
	| { kind: 'leg'; part: string; leg: string }
	| { kind: 'jumper-end'; jumper: string; end: 'from' | 'to' }
	| { kind: 'bend'; jumper: string; index: number }
	| { kind: 'part'; part: string }
	| { kind: 'jumper'; jumper: string }
	| { kind: 'hole'; end: { on: string; hole: string } };

/** A part's body as the hit test sees it: its box, and whether a point is on it. */
export interface Body {
	bounds: Rect;
	hit(point: Point, tolerance: number): boolean;
}

const near = (a: Point, b: Point, reach: number) => Math.hypot(a.x - b.x, a.y - b.y) <= reach;

/** How far a point is from a segment. */
export function segmentDistance(p: Point, a: Point, b: Point): number {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const length = dx * dx + dy * dy;
	const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
	return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** A jumper's points, end to end, through its bends; null with an end not on the table. */
export function jumperPath(table: Table, jumper: Jumper): Point[] | null {
	const from = endPoint(table, jumper.from);
	const to = endPoint(table, jumper.to);
	return from && to ? [from, ...(jumper.bends ?? []), to] : null;
}

/** Whether a point is on a jumper's wire. */
export function onJumper(path: readonly Point[], point: Point, tolerance: number): boolean {
	for (let i = 1; i < path.length; i++) {
		if (segmentDistance(point, path[i - 1], path[i]) <= tolerance + 3) return true;
	}
	return false;
}

/**
 * What is under a point, most particular first: a leg's end, a jumper's end
 * or bend, a part's body, a jumper's wire, then the hole itself. `bodyOf`
 * gives each placed part's body and each part that holds sockets its board.
 */
export function pickAt(
	table: Table,
	breadboard: Breadboard,
	schematic: Schematic,
	point: Point,
	tolerance: number,
	bodyOf: (instance: Instance) => Body | null
): Pick | null {
	const reach = Math.max(tolerance, 3);
	const instances = new Map(schematic.instances.map((i) => [i.id, i] as const));
	const placements = breadboard.placements.filter((p) => instances.has(p.part));

	// A probe is clipped on top of whatever is in its hole.
	const probe = placements.findLast(({ part }) => {
		const instance = instances.get(part)!;
		return instance.kind === 'probe' && bodyOf(instance)?.hit(point, tolerance);
	});
	if (probe) return { kind: 'part', part: probe.part };

	for (const placement of [...placements].reverse()) {
		// A probe is taken by its clip or its flag only: the holes round it stay holes.
		if (instances.get(placement.part)!.kind === 'probe') continue;
		for (const [leg, at] of legPointsByName(table, placement)) {
			if (near(at, point, reach)) return { kind: 'leg', part: placement.part, leg };
		}
	}
	for (const jumper of [...breadboard.jumpers].reverse()) {
		for (const end of ['from', 'to'] as const) {
			const at = endPoint(table, jumper[end]);
			if (at && near(at, point, reach)) return { kind: 'jumper-end', jumper: jumper.id, end };
		}
		const index = (jumper.bends ?? []).findIndex((bend) => near(bend, point, reach));
		if (index >= 0) return { kind: 'bend', jumper: jumper.id, index };
	}
	const partAt = (under: boolean): Pick | null => {
		const found = placements.findLast(({ part }) => {
			const instance = instances.get(part)!;
			return liesUnder(instance.kind) === under && bodyOf(instance)?.hit(point, tolerance);
		});
		return found ? { kind: 'part', part: found.part } : null;
	};
	const jumperAt = (): Pick | null => {
		const found = breadboard.jumpers.findLast((jumper) => {
			const path = jumperPath(table, jumper);
			return path && onJumper(path, point, tolerance);
		});
		return found ? { kind: 'jumper', jumper: found.id } : null;
	};
	const over = partAt(false);
	if (over) return over;
	// What is drawn over is taken first: a jumper that crosses a chip before the chip.
	const under = partAt(true);
	if (under) return jumperAt() ?? under;
	for (const id of [...table.holders.keys()].reverse()) {
		const holder = instances.get(id);
		// A socket is a hole to draw a jumper from, not the board to pick up.
		if (holder && !holeAt(table, breadboard, point) && bodyOf(holder)?.hit(point, tolerance)) {
			return { kind: 'part', part: id };
		}
	}
	const jumper = jumperAt();
	if (jumper) return jumper;
	const hole = holeAt(table, breadboard, point);
	return hole ? { kind: 'hole', end: hole } : null;
}

/** The index in a jumper's bends that a new bend at a point goes in: on the run it is nearest. */
export function bendIndex(path: readonly Point[], point: Point): number {
	let best = 0;
	let distance = Infinity;
	for (let i = 1; i < path.length; i++) {
		const d = segmentDistance(point, path[i - 1], path[i]);
		if (d < distance) {
			distance = d;
			best = i - 1;
		}
	}
	return best;
}

/** Whether two ends are the same hole, or the same point in the air. */
export function sameEnd(a: LegEnd, b: LegEnd): boolean {
	if ('on' in a && 'on' in b) return a.on === b.on && a.hole === b.hole;
	if ('on' in a || 'on' in b) return false;
	return a.x === b.x && a.y === b.y;
}

/** A hole's key, or null for an end in the air. */
export const endKey = (end: LegEnd): string | null => ('on' in end ? holeKey(end.on, end.hole) : null);
