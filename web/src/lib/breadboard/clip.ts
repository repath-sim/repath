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

/**
 * The breadboard with a board clipped somewhere else, and what is plugged in
 * it gone with it: legs and jumper ends are in its holes, so only what is in
 * the air or drawn as corners has to be moved. A jumper to another board
 * loses its corners, which were drawn for where this one was.
 */
export function movedBoard(breadboard: Breadboard, id: string, to: Point): Breadboard {
	const was = breadboard.boards.find((board) => board.id === id);
	if (!was) return breadboard;
	const [dx, dy] = [to.x - was.x, to.y - was.y];
	const shift = <T extends Point>(p: T): T => ({ ...p, x: p.x + dx, y: p.y + dy });
	/** An end in the air that hangs from something on this board. */
	const follow = (end: LegEnd): LegEnd => ('on' in end ? end : shift(end));
	const held = heldBy(breadboard, id);
	const placements = new Set(held.placements);
	const jumpers = new Set(held.jumpers);
	return {
		boards: breadboard.boards.map((board) => (board.id === id ? { ...board, x: to.x, y: to.y } : board)),
		placements: breadboard.placements.map((p) =>
			placements.has(p) ? { ...p, legs: Object.fromEntries(Object.entries(p.legs).map(([leg, end]) => [leg, follow(end)])) } : p
		),
		jumpers: breadboard.jumpers.map((jumper) => {
			if (!jumpers.has(jumper)) return jumper;
			const elsewhere = [jumper.from, jumper.to].some((end) => 'on' in end && end.on !== id);
			const { bends, ...rest } = jumper;
			const moved: Jumper = { ...rest, from: follow(jumper.from), to: follow(jumper.to) };
			if (bends && !elsewhere) moved.bends = bends.map(shift);
			return moved;
		})
	};
}

/** The breadboard without a board, and without what is plugged in it. */
export function removedBoard(breadboard: Breadboard, id: string): Breadboard {
	const held = heldBy(breadboard, id);
	const [placements, jumpers] = [new Set(held.placements), new Set(held.jumpers)];
	return {
		boards: breadboard.boards.filter((board) => board.id !== id),
		placements: breadboard.placements.filter((p) => !placements.has(p)),
		jumpers: breadboard.jumpers.filter((j) => !jumpers.has(j))
	};
}
