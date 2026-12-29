/**
 * A tool's preview as things of the 3D scene: the part or jumper being held,
 * drawn lifted with its legs out of the holes, and where it would land.
 *
 * The tools say what is previewed (`BoardPreview`) and this says how it looks
 * here. It is drawing only: lifting a part is a way of showing which holes
 * its legs are over, and nothing of it is stored. Pure, as the models are: a
 * test reads the pieces without a GPU.
 */

import type { Rect, Vec2 } from '../../canvas/geometry';
import type { Schematic } from '../../schematic/model';
import { STRIPS, holeOffset, stripOf } from '../board';
import { footprintFor } from '../footprints';
import { holeKey, type Breadboard, type Jumper, type LegEnd } from '../lower';
import type { BoardPreview } from '../preview';
import type { Table } from '../table';
import { FRAME, frame, socketFrame } from './marks';
import { jumperPieces, wireFoot } from './models/jumper';
import { partPieces, type LegPoint } from './models/parts';
import type { Piece } from './pieces';
import { PLAIN_PLATE } from './plates';
import { routeWire } from './route';
import type { BoardScene } from './scene';
import { BOARD_TOP, MM, PLUG_LIFT, endHeight, endScenePoint, socketTop, surfaceHeight, toScene, type Vec3 } from './space';
import { tipOf } from './tips';

/** How far a held part or end is drawn above where it would go. */
export const LIFT = 4 * MM;

export interface GhostInput {
	schematic: Schematic;
	breadboard: Breadboard;
	table: Table;
	/** The board as it is drawn: what a held wire goes over. */
	scene?: Pick<BoardScene, 'obstacles' | 'wires'>;
}

export interface GhostColours {
	/** A hole that takes what is held. */
	accent: string;
	/** A hole that refuses it. */
	danger: string;
}

/** Where the pointer is on the table and how high the plane it is read on is: what an end in the air is at. */
export interface Tip {
	point: Vec2;
	height: number;
}

export interface Ghost {
	/** The part or jumper the held one is a new place for: not drawn while it is held. */
	hides: string[];
	/** What is held, lifted. */
	pieces: Piece[];
	/** The strips and holes it would land in, as frames. */
	marks: Piece[];
	/** The holes it would land in, by `holeKey`, each in the colour that says whether it takes it. */
	holes: Map<string, string>;
	/** A finger is dragging an end: the point it is at on the table, and the finger on the screen. */
	inset: { at: Vec2; finger: Vec2 } | null;
}

/** Nothing held. */
export const NO_GHOST: Ghost = { hides: [], pieces: [], marks: [], holes: new Map(), inset: null };

/** A strip's place on the table, round its holes. */
function stripRect(board: { x: number; y: number }, holes: readonly string[]): Rect {
	const first = holeOffset(holes[0])!;
	const last = holeOffset(holes[holes.length - 1])!;
	const pad = FRAME.pad;
	return {
		x: board.x + Math.min(first.x, last.x) - pad,
		y: board.y + Math.min(first.y, last.y) - pad,
		w: Math.abs(last.x - first.x) + 2 * pad,
		h: Math.abs(last.y - first.y) + 2 * pad
	};
}

/** The frames round where an end would go: its strip, and the hole itself. */
function endFrames({ breadboard, table }: GhostInput, end: LegEnd, colour: string): Piece[] {
	if (!('on' in end)) return [];
	const at = table.holes.get(holeKey(end.on, end.hole));
	if (!at) return [];
	const board = breadboard.boards.find((b) => b.id === end.on);
	if (!board) return socketFrame(table, end.on, at, colour);
	const pad = FRAME.pad;
	const hole = frame({ x: at.x - pad, y: at.y - pad, w: 2 * pad, h: 2 * pad }, BOARD_TOP, colour);
	const name = stripOf(end.hole);
	const strip = name ? STRIPS.find((s) => s.name === name) : undefined;
	return strip ? [...frame(stripRect(board, strip.holes), BOARD_TOP, colour), ...hole] : hole;
}

/** The hole or socket a point of the table is, or null. */
function endAt({ table }: GhostInput, point: Vec2): { on: string; hole: string } | null {
	for (const [key, at] of table.holes) {
		if (at.x !== point.x || at.y !== point.y) continue;
		const colon = key.indexOf(':');
		return { on: key.slice(0, colon), hole: key.slice(colon + 1) };
	}
	return null;
}

/** Whose it is. */
const holderAt = (input: GhostInput, point: Vec2): string | null => endAt(input, point)?.on ?? null;

/** How high a point of the table is where a jumper's end is drawn: the hole there, the pointer's own place, or what is under it. */
function endHeightAt(input: GhostInput, point: Vec2, tip: Tip | null): number {
	const { breadboard, table } = input;
	const on = holderAt(input, point);
	if (on !== null) return table.jacks.has(on) ? socketTop(table, on) + PLUG_LIFT : endHeight(table, breadboard, { on, hole: '' });
	if (tip && tip.point.x === point.x && tip.point.y === point.y) return tip.height;
	return surfaceHeight(breadboard, point);
}

/** The part of a preview that is held, as pieces. */
function heldPart(input: GhostInput, part: NonNullable<BoardPreview['part']>): Piece[] {
	const { breadboard } = input;
	const table = part.table ?? input.table;
	const footprint = footprintFor(part.instance);
	if (!footprint) return [];
	const legs: LegPoint[] = [];
	for (const leg of footprint.legs) {
		const end = part.placement.legs[leg.name];
		const at = end && endScenePoint(table, breadboard, end);
		// Out of its hole: the part is held.
		if (at) legs.push({ name: leg.name, at: [at[0], at[1] + LIFT, at[2]], plugged: false });
	}
	if (legs.length !== footprint.legs.length) return [];
	const ground = (x: number, z: number) => surfaceHeight(breadboard, { x, y: z });
	return partPieces(part.instance, legs, { body: table.batteries.get(part.instance.id), ground, plate: PLAIN_PLATE });
}

/** The jumper of a preview, as pieces: its held end lifted, and a plug in a module's header leaning over as it will when it is let go. */
function heldJumper(input: GhostInput, preview: NonNullable<BoardPreview['jumper']>, tip: Tip | null): Piece[] {
	const { path } = preview;
	if (path.length < 2) return [];
	const lift = (point: Vec2, held: boolean): Vec3 => {
		const at = toScene(point, endHeightAt(input, point, tip));
		return held ? [at[0], at[1] + LIFT, at[2]] : at;
	};
	const from = lift(path[0], preview.held === 'start');
	const to = lift(path[path.length - 1], preview.held === 'end');
	const wire: Jumper = {
		id: 'ghost',
		from: { x: path[0].x, y: path[0].y },
		to: { x: path[path.length - 1].x, y: path[path.length - 1].y },
		colour: preview.colour,
		bends: path.slice(1, -1).map((p) => ({ x: p.x, y: p.y }))
	};
	// Over what is on the board, the wire it is a new place for apart.
	const id = preview.replaces ?? wire.id;
	const instances = new Map(input.schematic.instances.map((instance) => [instance.id, instance]));
	const leaning = (point: Vec2, at: Vec3, far: Vec3) => {
		const end = endAt(input, point);
		return end ? tipOf(input.table, instances, end, at, far) : undefined;
	};
	const tips = { from: leaning(path[0], from, to), to: leaning(path[path.length - 1], to, from) };
	const route = input.scene && routeWire({ id, from: wireFoot(from, tips.from), to: wireFoot(to, tips.to), bends: wire.bends ?? [], tips }, input.scene.obstacles, input.scene.wires.filter((other) => other.id !== id));
	const jack = (point: Vec2) => input.table.jacks.has(holderAt(input, point) ?? '');
	return jumperPieces(wire, from, to, { ...route, tips, jacks: { from: jack(path[0]), to: jack(path[path.length - 1]) } });
}

/** A preview as it is drawn on the 3D board; nothing with no preview. */
export function ghostOf(preview: BoardPreview | null, input: GhostInput, colours: GhostColours, tip: Tip | null = null): Ghost {
	if (!preview) return NO_GHOST;
	const hides: string[] = [];
	const pieces: Piece[] = [];
	for (const { part, jumper } of [preview, ...(preview.others ?? [])]) {
		if (part) {
			pieces.push(...heldPart(input, part));
			// A part of the document is moved; one that is being placed has no other self.
			if (input.schematic.instances.some((i) => i.id === part.instance.id)) hides.push(part.instance.id);
		}
		if (jumper) {
			pieces.push(...heldJumper(input, jumper, tip));
			if (jumper.replaces) hides.push(jumper.replaces);
		}
	}
	const marks: Piece[] = [];
	if (preview.box) marks.push(...frame(preview.box, BOARD_TOP, colours.accent));
	const holes = new Map<string, string>();
	for (const { end, refused } of preview.ends) {
		const colour = refused ? colours.danger : colours.accent;
		marks.push(...endFrames(input, end, colour));
		if ('on' in end) holes.set(holeKey(end.on, end.hole), colour);
	}
	return { hides, pieces, marks, holes, inset: preview.inset ?? null };
}
