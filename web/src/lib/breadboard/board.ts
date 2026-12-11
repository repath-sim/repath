/**
 * The breadboard itself: where its holes are, what each is called, and which
 * of them are one strip of metal.
 *
 * The common 830-hole board. 63 columns, numbered 1 to 63, and ten rows, a to
 * j, split by a centre channel: the five holes a to e of one column are one
 * strip, f to j another. Along each long side run two rails of 50 holes, in
 * ten groups of five, each rail one conductor end to end.
 *
 * Everything sits on one lattice of 0.1 in, 20 world units, the pitch of a
 * chip's legs and of the Uno's headers. Rows e and f are three pitches apart,
 * so a DIP straddles the channel as it does on the bench. The rail holes are
 * on the same lattice as the columns, where many real boards set them half a
 * pitch over: nothing is ever plugged across a rail and a column, so nothing
 * electrical changes, and snapping stays one lattice.
 *
 * Holes are known by their printed names, `c12` and `top+7`, which is what a
 * document stores and what an error says.
 */

import type { Point } from '../schematic/model';

/** One hole to the next, a tenth of an inch. */
export const PITCH = 20;

/** Columns of terminal holes, numbered from 1. */
export const COLUMNS = 63;

/** The terminal rows, in the order they are printed from the bottom edge up. */
export const ROWS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] as const;
export type Row = (typeof ROWS)[number];

/** Holes along one rail. */
export const RAIL_HOLES = 50;

/** Holes in one rail group; one empty place separates two groups. */
const RAIL_GROUP = 5;

/**
 * The column the first rail hole is over. Fifty holes and nine gaps take 59
 * places, which leaves two empty at each end of the 63.
 */
const RAIL_FIRST = 3;

export type Side = 'top' | 'bottom';
export type Sign = '+' | '-';

/**
 * How far down the board each line of holes is, in pitches from the top rail.
 * Top to bottom as the board is drawn: the top rails, j to f, the channel, e
 * to a, then the bottom rails with + on the inside, as they are printed.
 */
const ROW_Y: Readonly<Record<Row, number>> = { j: 3, i: 4, h: 5, g: 6, f: 7, e: 10, d: 11, c: 12, b: 13, a: 14 };
const RAIL_Y: Readonly<Record<Side, Readonly<Record<Sign, number>>>> = {
	top: { '-': 0, '+': 1 },
	bottom: { '+': 16, '-': 17 }
};

/** A board on the table, by its top-left hole. Only the 830 with unbroken rails for now. */
export interface Board {
	id: string;
	x: number;
	y: number;
	size: '830';
	rails: 'continuous';
}

/** A hole, read from its name. */
export type HolePlace =
	| { kind: 'terminal'; row: Row; column: number }
	| { kind: 'rail'; side: Side; sign: Sign; place: number };

const TERMINAL = /^([a-j])([1-9]\d?)$/;
const RAIL = /^(top|bottom)([+-])([1-9]\d?)$/;

/** What a hole name says, or null for a name no hole has. */
export function parseHole(name: string): HolePlace | null {
	const terminal = TERMINAL.exec(name);
	if (terminal) {
		const column = Number(terminal[2]);
		return column <= COLUMNS ? { kind: 'terminal', row: terminal[1] as Row, column } : null;
	}
	const rail = RAIL.exec(name);
	if (rail) {
		const place = Number(rail[3]);
		return place <= RAIL_HOLES ? { kind: 'rail', side: rail[1] as Side, sign: rail[2] as Sign, place } : null;
	}
	return null;
}

/** The terminal hole at a row and column: `c12`. */
export function terminalName(row: Row, column: number): string {
	return `${row}${column}`;
}

/** The rail hole at a place along its rail, from 1: `top+7`. */
export function railName(side: Side, sign: Sign, place: number): string {
	return `${side}${sign}${place}`;
}

/** The column a rail hole sits over. */
function railColumn(place: number): number {
	return RAIL_FIRST + (place - 1) + Math.floor((place - 1) / RAIL_GROUP);
}

/** Where a hole is from the board's top-left corner hole, or null for a name no hole has. */
export function holeOffset(name: string): Point | null {
	const place = parseHole(name);
	if (!place) return null;
	if (place.kind === 'terminal') {
		return { x: (place.column - 1) * PITCH, y: ROW_Y[place.row] * PITCH };
	}
	return { x: (railColumn(place.place) - 1) * PITCH, y: RAIL_Y[place.side][place.sign] * PITCH };
}

/**
 * The hole nearest a place on the board, from its top-left corner hole, or
 * null where none is within half a pitch: the inverse of `holeOffset`.
 */
export function holeAtOffset(offset: Point): string | null {
	const column = Math.round(offset.x / PITCH) + 1;
	const line = Math.round(offset.y / PITCH);
	const dx = offset.x - (column - 1) * PITCH;
	const dy = offset.y - line * PITCH;
	if (Math.hypot(dx, dy) > PITCH / 2 || column < 1 || column > COLUMNS) return null;
	const row = ROWS.find((r) => ROW_Y[r] === line);
	if (row) return terminalName(row, column);
	for (const side of ['top', 'bottom'] as const) {
		for (const sign of ['+', '-'] as const) {
			if (RAIL_Y[side][sign] !== line) continue;
			// A column between two groups of five has no rail hole over it.
			const index = column - RAIL_FIRST;
			const place = index - Math.floor(index / (RAIL_GROUP + 1)) + 1;
			if (index < 0 || index % (RAIL_GROUP + 1) === RAIL_GROUP || place > RAIL_HOLES) return null;
			return railName(side, sign, place);
		}
	}
	return null;
}

/** The strip a hole is in, as printed for a person: `12 a-e`, `12 f-j`, `top +`. */
export function stripOf(name: string): string | null {
	const place = parseHole(name);
	if (!place) return null;
	if (place.kind === 'rail') return `${place.side} ${place.sign}`;
	return `${place.column} ${'abcde'.includes(place.row) ? 'a-e' : 'f-j'}`;
}

export interface Strip {
	name: string;
	/** Its holes, in order along it. */
	holes: string[];
}

/** Every strip on the board: the 126 terminal strips by column, then the four rails. */
export const STRIPS: readonly Strip[] = (() => {
	const strips: Strip[] = [];
	for (let column = 1; column <= COLUMNS; column++) {
		for (const [name, rows] of [
			['a-e', ROWS.slice(0, 5)],
			['f-j', ROWS.slice(5)]
		] as const) {
			strips.push({ name: `${column} ${name}`, holes: rows.map((row) => terminalName(row, column)) });
		}
	}
	for (const side of ['top', 'bottom'] as const) {
		for (const sign of ['+', '-'] as const) {
			const holes = Array.from({ length: RAIL_HOLES }, (_, i) => railName(side, sign, i + 1));
			strips.push({ name: `${side} ${sign}`, holes });
		}
	}
	return strips;
})();

/** Every hole on the board by name: 630 terminal holes and 200 rail holes. */
export const HOLES: readonly string[] = STRIPS.flatMap((strip) => strip.holes);

/** Where a hole is on the table, for a board placed there. */
export function holePoint(board: Board, name: string): Point | null {
	const offset = holeOffset(name);
	return offset && { x: board.x + offset.x, y: board.y + offset.y };
}
