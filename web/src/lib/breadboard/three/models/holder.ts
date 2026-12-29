/**
 * A part that holds sockets, as an Uno does, as pieces: its circuit board
 * raised from the outline the flat view draws, with that drawing printed on
 * it, a header over each run of sockets with its pins' names on its side,
 * what stands on the board, and the board's own lights. One that plugs in, as
 * a Nano does, is the same on two rows of pins in place of the sockets.
 */

import type { Rect, Vec2 } from '../../../canvas/geometry';
// From `chip-kinds`, so the 3D board does not bring the chips' table with it.
import { isUnused, type BoardShape } from '../../../schematic/chip-kinds';
import { boardHole, chipOf, type Instance, type Point } from '../../../schematic/model';
import { PITCH } from '../../board';
import { BOARD_COLOURS, HOLE_SIZE, lensInk } from '../../colours';
import { boardPlace, pinHole, socketsOf } from '../../footprints';
import { holeKey } from '../../lower';
import { PIXEL, circuitBoard, lookOf, moduleOf } from '../../modules';
import { socketOffset } from '../../table';
import { family } from '../families';
import { holderPrint } from '../labels';
import { SKIN, moved, shadow, slab, turned, upright, type HoleSet, type Piece, type PieceTexture } from '../pieces';
import { JACK_DEPTH, MM, PCB_TOP, SOCKET_TOP } from '../space';
import { SHADOW_MARGIN } from './board';
import { MEGA_STANDING } from './mega';
import { NANO_STANDING } from './nano';
import { PICO_STANDING } from './pico';
import type { LegPoint } from './legs';
import type { Standing } from './soldered';
import { UNO_STANDING } from './uno';

/** What stands on each kind of board, by the chip's id. */
const STANDING: Readonly<Record<string, readonly Standing[]>> = { ArduinoUno: UNO_STANDING, ArduinoNano: NANO_STANDING, ArduinoMega: MEGA_STANDING, RaspberryPiPico: PICO_STANDING };

/** What stands on a board of this kind, besides its headers. */
export function standingOn(kind: string): readonly Standing[] {
	const id = chipOf(kind)?.id ?? '';
	if (Object.hasOwn(STANDING, id)) return STANDING[id];
	const modules = family('modules')?.MODULE_STANDING ?? {};
	return Object.hasOwn(modules, kind) ? modules[kind] : [];
}

/** How round a header's edges are. */
const HEADER_BEVEL = 0.25 * MM;

/** One of a board's own lights: 1.6 mm by 0.8 mm, as a surface-mount LED is. */
const LIGHT = { w: 12, d: 7, height: 0.7 * MM };

/** A WS2812B: 5 mm square and 1.6 mm high, white, with a clear window in its top. */
function pixelPieces({ x, y, turn }: { x: number; y: number; turn: number }, index: number): Piece[] {
	const height = 1.6 * MM;
	// Clockwise as it is seen from above is backwards about the axis that points up.
	const quaternion = [0, -Math.sin(turn / 2), 0, Math.cos(turn / 2)] as const;
	return [
		{
			shape: 'box',
			geometry: { size: [PIXEL.side, height, PIXEL.side], bevel: 0.15 * MM },
			at: { position: [x, PCB_TOP + height / 2, y], quaternion },
			material: 'plastic',
			colour: '#eceef1'
		},
		{
			shape: 'cylinder',
			geometry: { radius: PIXEL.window, height: 0.2 * MM, sides: 16 },
			at: { position: [x, PCB_TOP + height, y] },
			material: 'lens',
			role: 'lens',
			light: String(index),
			colour: '#cfcdbf'
		}
	];
}

/**
 * The corners of an outline given as SVG path data, from the few commands
 * the board art uses. A rounded corner is cut straight across: it is a
 * millimetre wide.
 */
export function outlineOf(path: string): Vec2[] {
	const points: Vec2[] = [];
	let at = { x: 0, y: 0 };
	for (const [, command, rest] of path.matchAll(/([MLHVAZ])([^MLHVAZ]*)/g)) {
		const n = rest.trim().split(/[\s,]+/).filter(Boolean).map(Number);
		if (command === 'M' || command === 'L') at = { x: n[0], y: n[1] };
		else if (command === 'H') at = { x: n[0], y: at.y };
		else if (command === 'V') at = { x: at.x, y: n[0] };
		else if (command === 'A') at = { x: n[5], y: n[6] };
		else continue;
		points.push(at);
	}
	// A path that comes back to where it began says that corner once.
	const [first, last] = [points[0], points[points.length - 1]];
	if (points.length > 1 && first.x === last.x && first.y === last.y) points.pop();
	return points;
}

/** Each socket's place from the part's centre, by name. */
function sockets(instance: Instance): Array<{ name: string; at: Point }> {
	return socketsOf(instance).flatMap((name) => {
		const at = socketOffset(instance, name);
		return at ? [{ name, at }] : [];
	});
}

/** The runs of sockets along the board that are in a header: one line each, a pitch apart, with no gap. */
export function headerRuns(instance: Instance): Array<{ x: number; y: number; count: number }> {
	const bare = moduleOf(lookOf(instance))?.bare ?? [];
	const rows = new Map<number, number[]>();
	for (const { name, at } of sockets(instance)) if (!bare.includes(name)) rows.set(at.y, [...(rows.get(at.y) ?? []), at.x]);
	const runs: Array<{ x: number; y: number; count: number }> = [];
	for (const [y, xs] of rows) {
		xs.sort((a, b) => a - b);
		let from = 0;
		for (let i = 1; i <= xs.length; i++) {
			if (i < xs.length && xs[i] - xs[i - 1] <= PITCH + 1e-6) continue;
			runs.push({ x: xs[from], y, count: i - from });
			from = i;
		}
	}
	return runs;
}

/** A header: its first place, how many it has along the board, and how many rows of them. */
export interface HeaderBlock {
	x: number;
	y: number;
	count: number;
	rows: number;
}

/**
 * The blocks those runs are moulded in: each run, and with it any place beside
 * it that has no socket, as the power header's first. Runs one under another
 * are one block: a Mega's double header is 18 of two.
 */
export function headerBlocks(instance: Instance): HeaderBlock[] {
	const blank = holderSheet(lookOf(instance)).rows.flatMap(({ y, names }) => names.filter(({ name }) => isUnused(name)).map(({ x }) => ({ x, y })));
	const blocks: HeaderBlock[] = [];
	for (const run of headerRuns(instance).sort((a, b) => a.y - b.y)) {
		const over = blocks.find((block) => block.x === run.x && block.count === run.count && Math.abs(block.y + block.rows * PITCH - run.y) < 1e-6);
		if (over) {
			over.rows += 1;
			continue;
		}
		const block = { ...run, rows: 1 };
		const at = (x: number) => blank.some((place) => place.y === run.y && Math.abs(place.x - x) < 1e-6);
		while (at(block.x - PITCH)) {
			block.x -= PITCH;
			block.count += 1;
		}
		while (at(block.x + block.count * PITCH)) block.count += 1;
		blocks.push(block);
	}
	return blocks;
}

/** The outline of a kind of board, from its art, about its centre; empty for a part that is not one. */
export function holderOutline(kind: string): Vec2[] {
	const outline = outlineOf(circuitBoard(kind)?.art.strokes[0] ?? '');
	return outline.length >= 3 ? outline : [];
}

/** The box around an outline. */
export function boundsOf(outline: readonly Vec2[]): Rect {
	const xs = outline.map((p) => p.x);
	const ys = outline.map((p) => p.y);
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** The holes through a kind of board that a screw goes in: the circles its art draws with nothing standing on them. */
export function mountingHoles(kind: string): Array<{ x: number; y: number; radius: number }> {
	const covered = (x: number, y: number) => standingOn(kind).some(({ box }) => x > box[0] && x < box[2] && y > box[1] && y < box[3]);
	return (circuitBoard(kind)?.art.strokes ?? []).flatMap((stroke) => {
		// A circle in the art is two half turns from one side of it and back, and no more than that.
		const n = /^M(\S+) (\S+) A(\S+) \3 0 0 0 (\S+) \2 A\3 \3 0 0 0 \1 \2$/.exec(stroke)?.slice(1).map(Number);
		return n && !covered((n[0] + n[3]) / 2, n[1]) ? [{ x: (n[0] + n[3]) / 2, y: n[1], radius: n[2] }] : [];
	});
}

/** A place in a row or a column of sockets: which pin, and what is printed by it. */
export interface PinName {
	name: string;
	x: number;
	y: number;
	text: string;
	/** How far along its strip it is printed, from the left of someone who reads it: on the far side a row runs the other way. */
	along: number;
}

/** A row's pin names, printed to go on the outside of its headers: how tall that strip is. */
export const NAME_STRIP = 34;

/**
 * What a kind of board's texture has on it, one above another: the top of the
 * circuit board, then for each row of sockets a strip of its pins' names, and
 * then for each column of a header that stands across the board. A column's
 * `side` is the one its names are on: 1 to the right.
 */
export function holderSheet(kind: string): {
	top: Rect;
	rows: Array<{ y: number; names: PinName[] }>;
	columns: Array<{ x: number; side: 1 | -1; names: PinName[] }>;
	height: number;
} {
	const shape = circuitBoard(kind);
	const outline = holderOutline(kind);
	const top = outline.length > 0 ? boundsOf(outline) : { x: 0, y: 0, w: 1, h: 1 };
	const rows = new Map<number, PinName[]>();
	const columns = new Map<number, PinName[]>();
	// A board on pins has no header to print them on, and nor has a case with jacks.
	for (const [name, tip] of Object.entries(shape?.plugs || moduleOf(kind)?.casing ? {} : (shape?.pins ?? {}))) {
		const { x, y } = boardHole(shape!, tip);
		const [lines, at] = (tip.faces ?? shape!.faces) === 'x' ? [columns, x] : [rows, y];
		lines.set(at, [...(lines.get(at) ?? []), { name, x, y, text: shape!.silkscreen[name] ?? '', along: 0 }]);
	}
	// Read from outside: along the bottom from the left, along the top from the right.
	for (const [y, names] of rows) for (const name of names) name.along = y > 0 ? name.x - top.x : top.x + top.w - name.x;
	// Of two columns side by side, each has its names on the side that is not the other's; one down the left edge, on the outside.
	const sided = [...columns].map(([x, names]) => ({ x, side: columns.has(x + PITCH) || x < 0 ? (-1 as const) : (1 as const), names }));
	for (const { side, names } of sided) for (const name of names) name.along = side > 0 ? top.y + top.h - name.y : name.y - top.y;
	return { top, rows: [...rows].map(([y, names]) => ({ y, names })), columns: sided, height: top.h + (rows.size + columns.size) * NAME_STRIP };
}

/** The outsides of a header, with its pins' names on them: what is printed on the board by them is behind it from there. */
function nameStrips(instance: Instance, block: HeaderBlock): Piece[] {
	const sheet = holderSheet(lookOf(instance));
	const { top } = sheet;
	const v = (strip: number) => (top.h + strip * NAME_STRIP) / sheet.height;
	const out = PITCH / 2 + 0.05 * MM;
	const height = SOCKET_TOP - HEADER_BEVEL - NAME_STRIP / 2;
	/** One side: how long it is, its left edge as it is read, along the strip as `PinName.along` is, and where it goes. Never read backwards: that mirrors the letters. */
	const side = (strip: number, width: number, start: number, x: number, z: number, facing: readonly [number, number]): Piece => {
		const texture: PieceTexture = { name: holderPrint(lookOf(instance)), region: [start / top.w, v(strip), (start + width) / top.w, v(strip + 1)] };
		return {
			shape: 'quad',
			geometry: { width, depth: NAME_STRIP, texture },
			at: { position: [x, height, z], quaternion: upright(...facing) },
			material: 'print',
			colour: BOARD_COLOURS.header
		};
	};
	// The first row of a header that stands across the board can be in line with the ones along its edge.
	const row = block.rows > 1 ? -1 : sheet.rows.findIndex((r) => r.y === block.y);
	if (row >= 0) {
		const width = block.count * PITCH - 2 * HEADER_BEVEL;
		const left = block.x - PITCH / 2 + HEADER_BEVEL;
		const facing = Math.sign(block.y) || 1;
		return [side(row, width, facing > 0 ? left - top.x : top.x + top.w - left - width, left + width / 2, block.y + facing * out, [0, facing])];
	}
	const width = block.rows * PITCH - 2 * HEADER_BEVEL;
	const near = block.y - PITCH / 2 + HEADER_BEVEL;
	return sheet.columns.flatMap(({ x, side: facing }, i) =>
		x < block.x || x > block.x + block.count * PITCH
			? []
			: [side(sheet.rows.length + i, width, facing > 0 ? top.y + top.h - near - width : near - top.y, x + facing * out, near + width / 2, [facing, 0])]
	);
}

/** Points round a screw hole. */
const HOLE_SIDES = 12;
/** And round the middle of a ring, by its radius: a screw hole's twelve are plain to see there. */
const holeSides = (radius: number) => Math.max(HOLE_SIDES, Math.round(radius / 3));

/** A circuit board with what is on it, about its centre and with its underside at no height. */
function bareBoard(instance: Instance, shape: BoardShape): Piece[] {
	const outline = holderOutline(lookOf(instance));
	const pieces: Piece[] = [];
	const module = moduleOf(lookOf(instance));
	if (outline.length >= 3 && !module?.casing) {
		const holes = mountingHoles(lookOf(instance)).map(({ x, y, radius }) =>
			Array.from({ length: holeSides(radius) }, (_, i) => {
				const angle = (i / holeSides(radius)) * 2 * Math.PI;
				return { x: x + radius * Math.cos(angle), y: y + radius * Math.sin(angle) };
			})
		);
		const sheet = holderSheet(lookOf(instance));
		pieces.push({
			shape: 'extrude',
			geometry: {
				outline,
				depth: PCB_TOP,
				...(holes.length > 0 ? { holes } : {}),
				texture: { name: holderPrint(lookOf(instance)), region: [0, 0, 1, sheet.top.h / sheet.height] }
			},
			at: { position: [0, 0, 0] },
			material: 'print',
			colour: module?.colour ?? shape.colour ?? BOARD_COLOURS.pcb
		});
	}
	for (const thing of standingOn(lookOf(instance))) for (const piece of thing.pieces) pieces.push(moved(piece, [0, PCB_TOP, 0]));
	for (const { rect, height } of module?.tops ?? []) {
		const { top, height: whole } = holderSheet(lookOf(instance));
		pieces.push({
			shape: 'quad',
			geometry: {
				width: rect.w,
				depth: rect.h,
				texture: { name: holderPrint(lookOf(instance)), region: [(rect.x - top.x) / top.w, (rect.y - top.y) / whole, (rect.x + rect.w - top.x) / top.w, (rect.y + rect.h - top.y) / whole] }
			},
			at: { position: [rect.x + rect.w / 2, PCB_TOP + height + SKIN / 2, rect.y + rect.h / 2] },
			material: 'print',
			colour: module!.colour
		});
	}
	const modules = family('modules');
	pieces.push(...[...(modules?.dialPieces(instance) ?? []), ...(modules?.capPieces(instance) ?? [])].map((piece) => moved(piece, [0, PCB_TOP, 0])));
	for (const light of shape.lights) {
		// On the circuit board, or on the case that is over it there.
		const over = module?.tops?.find(({ rect: { x, y, w, h } }) => light.x > x && light.x < x + w && light.y > y && light.y < y + h);
		const from = PCB_TOP + (over?.height ?? 0);
		pieces.push({
			...slab(light.x - LIGHT.w / 2, light.y - LIGHT.d / 2, LIGHT.w, LIGHT.d, from, from + LIGHT.height, lensInk(light.colour), 0.12 * MM),
			material: 'lens',
			role: 'lens',
			light: light.name
		});
	}
	for (const [i, pixel] of (module?.pixels ?? []).entries()) pieces.push(...pixelPieces(pixel, i));
	return pieces;
}

/** The shadow under a board, on the table or on what it is plugged into. */
function shadowUnder(kind: string): Piece[] {
	const outline = holderOutline(kind);
	if (outline.length === 0) return [];
	return (moduleOf(kind)?.covers ?? [boundsOf(outline)]).map(({ x, y, w, h }) => shadow(x, y, w, h, SHADOW_MARGIN));
}

export function holderPieces(instance: Instance, at: Point): Piece[] {
	const kind = lookOf(instance);
	const shape = circuitBoard(kind);
	if (!shape) return [];
	const pieces = [...shadowUnder(kind), ...bareBoard(instance, shape)].map((piece) => moved(piece, [at.x, 0, at.y]));
	if (moduleOf(kind)?.casing) return pieces;
	for (const block of headerBlocks(instance)) {
		const { x, y, count, rows } = block;
		pieces.push(slab(at.x + x - PITCH / 2, at.y + y - PITCH / 2, count * PITCH, rows * PITCH, PCB_TOP, SOCKET_TOP, BOARD_COLOURS.header, HEADER_BEVEL));
		for (const strip of nameStrips(instance, block)) pieces.push(moved(strip, [at.x, 0, at.y]));
	}
	return pieces;
}

/** The plastic a row of pins is held in, under the board it is soldered to. */
export const PIN_STRIP = 2.5 * MM;

/** A board that is plugged in: on its two strips of pins, over the holes its legs are in. */
export function pluggedPieces(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	const kind = lookOf(instance);
	const shape = circuitBoard(kind);
	if (!shape || legs.length < 2) return [];
	const { at, rotation } = boardPlace(legs.map((leg) => ({ x: leg.at[0], y: leg.at[2] })));
	const surface = Math.max(...legs.map((leg) => leg.at[1]));
	const rows = new Map<number, number[]>();
	for (const { name } of legs) {
		const hole = pinHole(shape, name);
		if (hole) rows.set(hole.y, [...(rows.get(hole.y) ?? []), hole.x]);
	}
	const strips = [...rows].map(([y, xs]) => {
		const x = Math.min(...xs) - PITCH / 2;
		return slab(x, y - PITCH / 2, Math.max(...xs) + PITCH / 2 - x, PITCH, 0, PIN_STRIP, BOARD_COLOURS.header, HEADER_BEVEL);
	});
	return [...shadowUnder(kind), ...strips, ...bareBoard(instance, shape).map((piece) => moved(piece, [0, PIN_STRIP, 0]))].map((piece) =>
		moved(turned(piece, rotation), [at.x, surface, at.y])
	);
}

/** The part's sockets, each a mark on the top of its header, or on the contact in its jack. */
export function holderHoles(instance: Instance, at: Point): HoleSet {
	const all = sockets(instance);
	const casing = moduleOf(lookOf(instance))?.casing;
	const height = casing ? casing.sockets - JACK_DEPTH : SOCKET_TOP;
	return {
		holder: instance.id,
		keys: all.map((socket) => holeKey(instance.id, socket.name)),
		points: all.map((socket) => [at.x + socket.at.x, height + SKIN, at.y + socket.at.y]),
		size: HOLE_SIZE
	};
}
