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
import type { Board } from './board';
import type { Breadboard, Jumper, LegEnd, Placement } from './lower';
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
