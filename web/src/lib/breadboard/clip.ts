/**
 * Boards clipped together, as real ones are: by the tabs on a long side or on
 * a short one, flush, so they make one larger board on the same lattice.
 * Nothing is joined electrically by it: the rails of two boards are apart
 * until a jumper joins them.
 *
 * Here is where a board can go, and what moving or removing one takes with it.
 */

import type { Rect } from '../canvas/geometry';
import type { Instance, Point, Schematic } from '../schematic/model';
import { PITCH, type Board } from './board';
import { covers, type Body } from './bodies';
import type { Breadboard, Jumper, LegEnd, Placement } from './lower';
import { bodiesOn, placeOf } from './room';
import { BOARD_BODY } from './table';

/** The side of a board another clips to. */
export type Side = 'right' | 'left' | 'below' | 'above';

/** The plastic of a board, on the table. */
export const boardRect = (board: Point): Rect => ({ x: board.x + BOARD_BODY.x, y: board.y + BOARD_BODY.y, w: BOARD_BODY.w, h: BOARD_BODY.h });

/** Where a board goes to be clipped to a side of another. */
export function clippedAt(board: Point, side: Side): Point {
	if (side === 'right') return { x: board.x + BOARD_BODY.w, y: board.y };
	if (side === 'left') return { x: board.x - BOARD_BODY.w, y: board.y };
	return { x: board.x, y: board.y + (side === 'below' ? BOARD_BODY.h : -BOARD_BODY.h) };
}

const overlap = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < BOARD_BODY.w && Math.abs(a.y - b.y) < BOARD_BODY.h;

/** Whether a board can lie at a point: on no other board but `except`, which is the one being put there. */
export const freeAt = (boards: readonly Board[], at: Point, except?: string): boolean =>
	boards.every((board) => board.id === except || !overlap(board, at));

/** Every place a board can be clipped: each side of each other board where there is nothing. */
export function slots(boards: readonly Board[], except?: string): Point[] {
	const found = new Map<string, Point>();
	for (const board of boards) {
		if (board.id === except) continue;
		for (const side of ['right', 'below', 'left', 'above'] as const) {
			const at = clippedAt(board, side);
			if (freeAt(boards, at, except)) found.set(`${at.x},${at.y}`, at);
		}
	}
	return [...found.values()];
}

/** The place to clip that is nearest where a board is held; where it was, when there is nowhere else. */
export function nearestSlot(boards: readonly Board[], id: string, held: Point): Point {
	const own = boards.find((board) => board.id === id)!;
	let best: Point = own;
	let least = Infinity;
	for (const at of slots(boards, id)) {
		const away = Math.hypot(at.x - held.x, at.y - held.y);
		if (away < least) [best, least] = [at, away];
	}
	return { x: best.x, y: best.y };
}

/**
 * The board a new one is clipped to from the side that is asked, and where it
 * goes: under the lowest one, or right of the one furthest right, so the place
 * is always free. With more than one as far, the leftmost or the topmost.
 */
export function addAt(boards: readonly Board[], side: 'below' | 'right'): Point {
	if (boards.length === 0) return { x: 0, y: 0 };
	const [first, then] = side === 'below' ? (['y', 'x'] as const) : (['x', 'y'] as const);
	const last = [...boards].sort((a, b) => b[first] - a[first] || a[then] - b[then])[0];
	return clippedAt(last, side);
}

const isOn = (end: LegEnd | undefined, id: string): boolean => end !== undefined && 'on' in end && end.on === id;

/** What a board holds: the parts with a leg in it, and the jumpers with an end in it. */
export function heldBy(breadboard: Breadboard, id: string): { placements: Placement[]; jumpers: Jumper[] } {
	return {
		placements: breadboard.placements.filter((p) => Object.values(p.legs).some((end) => isOn(end, id))),
		jumpers: breadboard.jumpers.filter((j) => isOn(j.from, id) || isOn(j.to, id))
	};
}

/**
 * A part that keeps a board where it is: one with legs on it and legs on
 * another, which would be pulled out of one of them. Null when there is none.
 */
export function straddling(schematic: Schematic, breadboard: Breadboard, id: string): Instance | null {
	const boards = new Set(breadboard.boards.map((board) => board.id));
	for (const { part, legs } of heldBy(breadboard, id).placements) {
		if (!Object.values(legs).some((end) => 'on' in end && end.on !== id && boards.has(end.on))) continue;
		const instance = schematic.instances.find((i) => i.id === part);
		if (instance) return instance;
	}
	return null;
}

/** Whether two boards share part of a side: clipped to each other. */
const clipped = (a: Point, b: Point): boolean => {
	const [dx, dy] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
	return (dx === BOARD_BODY.w && dy < BOARD_BODY.h) || (dy === BOARD_BODY.h && dx < BOARD_BODY.w);
};

/** The boards as they hold together, each group reached through the sides its boards share. */
function groupsOf(boards: readonly Board[]): Board[][] {
	const left = [...boards];
	const groups: Board[][] = [];
	while (left.length > 0) {
		const group = [left.shift()!];
		for (const board of group) {
			for (let i = left.length - 1; i >= 0; i--) if (clipped(board, left[i])) group.push(...left.splice(i, 1));
		}
		groups.push(group);
	}
	return groups;
}

/**
 * The breadboard with some of its boards moved by one amount, and what is
 * plugged in them gone with them: legs and jumper ends are in their holes, so
 * only what is in the air or drawn as corners has to be moved. A jumper to a
 * board that stays loses its corners, which were drawn for where this one was.
 */
function shifted(breadboard: Breadboard, ids: ReadonlySet<string>, dx: number, dy: number): Breadboard {
	const shift = <T extends Point>(p: T): T => ({ ...p, x: p.x + dx, y: p.y + dy });
	/** An end in the air that hangs from something on these boards. */
	const follow = (end: LegEnd): LegEnd => ('on' in end ? end : shift(end));
	const moves = (end: LegEnd) => 'on' in end && ids.has(end.on);
	const stays = (end: LegEnd) => 'on' in end && !ids.has(end.on);
	return {
		boards: breadboard.boards.map((board) => (ids.has(board.id) ? shift(board) : board)),
		placements: breadboard.placements.map((p) =>
			Object.values(p.legs).some(moves)
				? { ...p, legs: Object.fromEntries(Object.entries(p.legs).map(([leg, end]) => [leg, follow(end)])) }
				: p
		),
		jumpers: breadboard.jumpers.map((jumper) => {
			const ends = [jumper.from, jumper.to];
			if (!ends.some(moves)) return jumper;
			const { bends, ...rest } = jumper;
			const moved: Jumper = { ...rest, from: follow(jumper.from), to: follow(jumper.to) };
			if (bends && !ends.some(stays)) moved.bends = bends.map(shift);
			return moved;
		})
	};
}

/**
 * The boards one group again after one was taken from between them: what was
 * left apart slides, with what is in it, to the nearest side of the largest
 * group. Of two as large, the one with `keep` stays where it is.
 */
function closedUp(breadboard: Breadboard, keep?: string): Breadboard {
	const groups = groupsOf(breadboard.boards);
	if (groups.length < 2) return breadboard;
	const kept = (group: readonly Board[]) => (group.some((board) => board.id === keep) ? 1 : 0);
	const [main, apart] = [...groups].sort((a, b) => b.length - a.length || kept(b) - kept(a));
	const ids = new Set(apart.map((board) => board.id));
	const others = breadboard.boards.filter((board) => !ids.has(board.id));
	let best: Point = { x: 0, y: 0 };
	let least = Infinity;
	for (const side of ['right', 'below', 'left', 'above'] as const) {
		for (const host of main) {
			const at = clippedAt(host, side);
			for (const board of apart) {
				const by = { x: at.x - board.x, y: at.y - board.y };
				const away = Math.hypot(by.x, by.y);
				if (away < least && apart.every((b) => freeAt(others, { x: b.x + by.x, y: b.y + by.y }))) [best, least] = [by, away];
			}
		}
	}
	return closedUp(shifted(breadboard, ids, best.x, best.y), keep);
}

/** The breadboard with a board clipped somewhere else, what is plugged in it with it. */
export function movedBoard(breadboard: Breadboard, id: string, to: Point): Breadboard {
	const was = breadboard.boards.find((board) => board.id === id);
	if (!was) return breadboard;
	const moved = shifted(breadboard, new Set([id]), to.x - was.x, to.y - was.y);
	// Boards a file has apart already are left as they are.
	return groupsOf(breadboard.boards).length > 1 ? moved : closedUp(moved, id);
}

/** The breadboard without a board, and without what is plugged in it. */
export function removedBoard(breadboard: Breadboard, id: string): Breadboard {
	const held = heldBy(breadboard, id);
	const [placements, jumpers] = [new Set(held.placements), new Set(held.jumpers)];
	const left = {
		boards: breadboard.boards.filter((board) => board.id !== id),
		placements: breadboard.placements.filter((p) => !placements.has(p)),
		jumpers: breadboard.jumpers.filter((j) => !jumpers.has(j))
	};
	return groupsOf(breadboard.boards).length > 1 ? left : closedUp(left);
}

/** What going over a part adds to a path's length, in holes: enough that going a long way round is better. */
const OVER = 60;
/** The lines of a board a jumper can run along between the parts: the gaps by its rails, and the channel. */
const LANES = [2, 8.5, 15];

const lengthOf = (path: readonly Point[]) => path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - path[i].x, p.y - path[i].y), 0) / PITCH;

/** How many of these parts a path goes over, looked at every half hole along it. */
function crossed(path: readonly Point[], bodies: readonly Body[]): number {
	const met = new Set<Body>();
	for (let i = 1; i < path.length; i++) {
		const [a, b] = [path[i - 1], path[i]];
		const steps = Math.max(1, Math.ceil((Math.hypot(b.x - a.x, b.y - a.y) / PITCH) * 2));
		for (let k = 0; k <= steps; k++) {
			const at = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
			for (const body of bodies) if (!met.has(body) && covers(body, at)) met.add(body);
		}
	}
	return met.size;
}

/** What a path costs: its length, its corners, its slants, and what it goes over. */
function cost(path: readonly Point[], bodies: readonly Body[]): number {
	let sum = lengthOf(path) + 2 * (path.length - 2) + OVER * crossed(path, bodies);
	for (let i = 1; i < path.length; i++) {
		const [dx, dy] = [Math.abs(path[i].x - path[i - 1].x), Math.abs(path[i].y - path[i - 1].y)];
		if (dx > 0 && dy > 0) sum += 3 + Math.min(dx, dy) / PITCH;
	}
	return sum;
}

/** The corners of the cheapest way from one end to the other: none, one, or two by a line. */
function way(a: Point, b: Point, boards: readonly Board[], bodies: readonly Body[]): Point[] {
	const ways: Point[][] = [[], [{ x: a.x, y: b.y }], [{ x: b.x, y: a.y }]];
	for (const board of boards) {
		for (const lane of LANES) {
			const y = board.y + lane * PITCH;
			ways.push([{ x: a.x, y }, { x: b.x, y }]);
		}
		// Between two boards side by side.
		for (const x of [board.x - 2 * PITCH, board.x + BOARD_BODY.w - 2 * PITCH]) ways.push([{ x, y: a.y }, { x, y: b.y }]);
	}
	let best = ways[0];
	let least = Infinity;
	for (const bends of ways) {
		const of = cost([a, ...bends, b], bodies);
		if (of < least) [best, least] = [bends, of];
	}
	// A corner on an end is no corner.
	return best.filter((p, i) => [a, b, ...best.slice(0, i)].every((q) => q.x !== p.x || q.y !== p.y));
}

/**
 * New corners for the jumpers between two boards that are now placed another
 * way to each other: the old ones, and the straight line, were for where the
 * boards were.
 */
export function rerouted(schematic: Schematic, before: Breadboard, after: Breadboard): Breadboard {
	const boardOf = (breadboard: Breadboard, end: LegEnd) => ('on' in end ? breadboard.boards.find((b) => b.id === end.on) : undefined);
	const apart = (breadboard: Breadboard, jumper: Jumper) => {
		const [a, b] = [boardOf(breadboard, jumper.from), boardOf(breadboard, jumper.to)];
		return a && b && a !== b ? `${b.x - a.x},${b.y - a.y}` : null;
	};
	const were = new Map(before.jumpers.map((jumper) => [jumper.id, apart(before, jumper)] as const));
	let bodies: Body[] | null = null;
	return {
		...after,
		jumpers: after.jumpers.map((jumper) => {
			const now = apart(after, jumper);
			if (now === null || now === were.get(jumper.id)) return jumper;
			const [from, to] = [placeOf(after, jumper.from), placeOf(after, jumper.to)];
			if (!from || !to) return jumper;
			bodies ??= bodiesOn(schematic, after).map(({ body }) => body);
			const bends = way(from, to, [boardOf(after, jumper.from)!, boardOf(after, jumper.to)!], bodies);
			const { bends: _old, ...rest } = jumper;
			return bends.length > 0 ? { ...rest, bends } : rest;
		})
	};
}

/**
 * A part that boards closing up would pull apart: one with legs on two boards
 * that would end another way to each other, as one laid from a corner to the
 * opposite one when the board between them goes. Null when there is none.
 * Legs on a board that is being taken off do not count: the part goes with it.
 */
export function pulled(schematic: Schematic, before: Breadboard, after: Breadboard): Instance | null {
	const at = (breadboard: Breadboard) => new Map(breadboard.boards.map((board) => [board.id, board] as const));
	const [was, now] = [at(before), at(after)];
	for (const { part, legs } of after.placements) {
		const boards = [...new Set(Object.values(legs).flatMap((end) => ('on' in end && now.has(end.on) ? [end.on] : [])))];
		const [first, ...others] = boards;
		const apart = (positions: Map<string, Board>, other: string) =>
			`${positions.get(other)!.x - positions.get(first)!.x},${positions.get(other)!.y - positions.get(first)!.y}`;
		if (others.some((other) => apart(was, other) !== apart(now, other))) {
			return schematic.instances.find((i) => i.id === part) ?? null;
		}
	}
	return null;
}
