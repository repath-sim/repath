/**
 * A jumper, or a battery's lead, as a wire that leaves each end straight up
 * and arches between them, with a sleeve and a pin at each end that plugs in.
 *
 * A jumper's path in the document is two ends and optional bends, points on
 * the table "for drawing only". Here the wire is one arch however many bends
 * it has: each pulls it aside, as on the flat board, but leaves no corner in
 * it, as a real wire has none.
 */

import type { Point } from '../../../schematic/model';
import { BOARD_COLOURS, JUMPER_INK } from '../../colours';
import type { Jumper } from '../../lower';
import { pulledLine, thin, throughStations, unit, type Station } from '../curve';
import { INKS } from '../inks';
import { turnTo, wire, type Piece } from '../pieces';
import { MM, PLUG_LIFT, type Vec3 } from '../space';

/** How far a wire leaves its hole straight up: the length of its sleeve. */
export const SLEEVE = 6 * MM;

/** A jumper's wire, 1.4 mm thick. */
export const JUMPER_RADIUS = 0.7 * MM;

/** How much of the pin shows between the hole and the sleeve. */
const PIN_SHOWN = 1 * MM;
const PIN_RADIUS = 0.32 * MM;

/** A sleeve is moulded: 2.4 mm thick at the pin, a little narrower at the lip the wire comes out of. Heights from the pin. */
const SLEEVE_PROFILE = [
	{ x: 0, y: 0 },
	{ x: 1.2 * MM, y: 0 },
	{ x: 0.98 * MM, y: 4.75 * MM },
	{ x: 0.6 * MM, y: SLEEVE - PIN_SHOWN }
];
const SLEEVE_SIDES = 20;

const TUBE_SIDES = 8;

/**
 * A 4 mm banana plug in its shroud, heights from where the wire has its end:
 * 5 mm of it is in the jack, and a relief round the wire comes out of its top.
 */
const BANANA_PROFILE = [
	{ x: 0, y: -PLUG_LIFT - 5 * MM },
	{ x: 3.6 * MM, y: -PLUG_LIFT - 5 * MM },
	{ x: 3.6 * MM, y: -PLUG_LIFT + 1.5 * MM },
	{ x: 4.3 * MM, y: -PLUG_LIFT + 1.8 * MM },
	{ x: 4.3 * MM, y: -PLUG_LIFT + 4.5 * MM },
	{ x: 3.3 * MM, y: -PLUG_LIFT + 5.5 * MM },
	{ x: 3 * MM, y: 0.6 * MM },
	{ x: 2.6 * MM, y: 1.2 * MM },
	{ x: 0, y: 1.2 * MM }
];
const RELIEF_PROFILE = [
	{ x: 1.7 * MM, y: 1.2 * MM },
	{ x: 1.1 * MM, y: SLEEVE },
	{ x: 0, y: SLEEVE }
];

/** Which way each plug of a jumper leans over, of those that do: a unit way over the table. */
export interface Tips {
	from?: Point;
	to?: Point;
}

/** How far a plug that leans over is from upright, in radians: far enough that the face behind its header is seen over it. */
const TIPPED = (40 * Math.PI) / 180;

/** Which way a plug points: up, or over along `tip`. */
const pointing = (tip?: Point): Vec3 => (tip ? [Math.sin(TIPPED) * tip.x, Math.cos(TIPPED), Math.sin(TIPPED) * tip.y] : [0, 1, 0]);

/**
 * Where a plug's wire is laid from: its hole, or for one that leans over the
 * place an upright plug would be in with its lip where this one has it.
 */
export function wireFoot(end: Vec3, tip?: Point): Vec3 {
	if (!tip) return end;
	const [x, y, z] = pointing(tip);
	return [end[0] + SLEEVE * x, end[1] + SLEEVE * (y - 1), end[2] + SLEEVE * z];
}

/** How far up from the lip a wire out of a plug that leans over is furthest from its own way, and turns back to it. */
export const TURN = 2.5 * MM;

/** How far such a wire is to the side of its own way, so far up from the lip: it leaves the way the plug points. */
const swing = (up: number) => Math.tan(TIPPED) * up * Math.exp(-up / TURN);

/** Where the pin is of a plug whose wire is laid from `foot`: the way back from `wireFoot`. */
export function plugRoot(foot: Vec3, tip?: Point): Vec3 {
	const [x, y, z] = wireFoot([0, 0, 0], tip);
	return [foot[0] - x, foot[1] - y, foot[2] - z];
}

/** How far a wire is from the line it is laid along, for its plugs that lean over: at a part `t` of it, at this height. */
export function swungAt(from: Vec3, to: Vec3, tips: Tips, t: number, height: number): Point {
	const [end, tip] = t < 0.5 ? [from, tips.from] : [to, tips.to];
	if (!tip) return STRAIGHT;
	const by = swing(Math.max(0, height - end[1] - SLEEVE));
	return { x: by * tip.x, y: by * tip.y };
}

/** How far the arch's top is above the higher end, for a span: a short jumper sits low, a long one arches. */
export function apexRise(span: number): number {
	return Math.min(Math.max(0.3 * span, 9 * MM), 30 * MM);
}

/** How much higher than its plain arch a wire goes: before it leans over at each end, and at its top. */
export interface Rise {
	from: number;
	to: number;
	top: number;
}

export const NO_RISE: Rise = { from: 0, to: 0, top: 0 };

const DOWN: Vec3 = [0, -1, 0];

const STRAIGHT: Point = { x: 0, y: 0 };

/** How tight a wire turns over from going straight up, where it is lifted high over its sleeve. */
export const BEND = 4 * MM;

/**
 * A wire held upright at both ends is a cubic between them, its handles
 * straight up. For a part `t` of it: how far along it is over the table, and
 * how high, both 0 to 1. It leans over as soon as it is free, with no corner
 * over its sleeve.
 */
const alongAt = (t: number) => t * t * (3 - 2 * t);
export const highAt = (t: number) => 4 * t * (1 - t);
/** Which part of it is so far along: the way back. */
const partAt = (s: number) => 0.5 - Math.sin(Math.asin(Math.min(Math.max(1 - 2 * s, -1), 1)) / 3);

/** Points along an arch, before those its shape does not need are left out. */
const ARCH_STEPS = 96;
const PLAN_STEPS = 128;
const LIFT_STEPS = 8;
/** Enough to tell what a bent wire passes over. */
const SAMPLE_STEPS = 32;

/** A wire seen from above, how far along it each of its points is, and which of them each bend pulls. */
function plan(from: Vec3, to: Vec3, bends: readonly Point[], steps = PLAN_STEPS): { points: Vec3[]; along: number[]; pulls: number[] } {
	const through: Vec3[] = [[from[0], 0, from[2]], ...bends.map((bend): Vec3 => [bend.x, 0, bend.y]), [to[0], 0, to[2]]];
	// With no bend it is straight, and needs no curve worked out.
	const { line, pulls } = bends.length === 0 ? { line: through, pulls: [] } : pulledLine(through, steps);
	const along = [0];
	for (let i = 1; i < line.length; i++) along.push(along[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][2] - line[i - 1][2]));
	return { points: line, along, pulls };
}

/**
 * The height of a wire between two ends, at a part `t` of it. An end that is
 * lifted has little of its arch left to lean over with, and would turn at a
 * corner: it goes a quarter round first, never lower than the arch alone.
 */
export function heightAt(from: Vec3, to: Vec3, rise: Rise, t: number): number {
	const span = Math.hypot(to[0] - from[0], to[2] - from[2]);
	const top = Math.max(from[1], to[1]) + apexRise(span) + rise.top;
	const [end, up] = t < 0.5 ? [from, rise.from] : [to, rise.to];
	const foot = end[1] + SLEEVE + up;
	// No wider than three eighths of the span, or the arch alone would be the higher.
	const bend = up > 0 ? Math.max(0, Math.min(BEND, top - foot, 0.375 * span)) : 0;
	const along = bend > 0 ? Math.min((alongAt(t < 0.5 ? t : 1 - t) * span) / bend, 1) : 0;
	return foot + bend * Math.sqrt(along * (2 - along)) + (top - foot - bend) * highAt(t);
}

/**
 * Places along a wire seen from above, from one end to the other, so far apart
 * at most, each with the part of the arch that is over it.
 */
export function wireSamples(from: Vec3, to: Vec3, bends: readonly Point[], step: number): Array<{ x: number; z: number; t: number }> {
	const { points, along } = plan(from, to, bends, SAMPLE_STEPS);
	const total = along[along.length - 1];
	const count = Math.min(Math.max(Math.ceil(total / step), 16), 512);
	let k = 1;
	return Array.from({ length: count + 1 }, (_, i) => {
		const far = (i / count) * total;
		while (k < along.length - 1 && along[k] < far) k++;
		const piece = along[k] - along[k - 1];
		const f = piece > 0 ? Math.min((far - along[k - 1]) / piece, 1) : 0;
		const [a, b] = [points[k - 1], points[k]];
		return { x: a[0] + (b[0] - a[0]) * f, z: a[2] + (b[2] - a[2]) * f, t: partAt(i / count) };
	});
}

/** Where on a wire each of its bends pulls it: what a pointer takes hold of. */
export function bendPlaces(from: Vec3, to: Vec3, bends: readonly Point[], rise: Rise = NO_RISE, tips: Tips = {}): Vec3[] {
	const { points, along, pulls } = plan(from, to, bends);
	const total = along[along.length - 1] || 1;
	return pulls.map((i) => {
		const t = partAt(along[i] / total);
		const height = heightAt(from, to, rise, t);
		const { x, y } = swungAt(from, to, tips, t, height);
		return [points[i][0] + x, height, points[i][2] + y];
	});
}

/**
 * The points of a wire from one end to another, led round its bends, each
 * end at its own height. It starts and ends on the ends, goes straight up out
 * of each through a point over it, and is one arch between those: highest
 * half way along, whatever the bends. Out of a plug that leans over it first
 * goes the way that points.
 */
export function wirePath(from: Vec3, to: Vec3, bends: readonly Point[] = [], rise: Rise = NO_RISE, tips: Tips = {}): Vec3[] {
	const { points: line, along } = plan(from, to, bends);
	const total = along[along.length - 1];
	let k = 1;
	const points = Array.from({ length: ARCH_STEPS + 1 }, (_, i): Vec3 => {
		const t = i / ARCH_STEPS;
		const far = alongAt(t) * total;
		while (k < along.length - 1 && along[k] < far) k++;
		const step = along[k] - along[k - 1];
		const f = step > 0 ? Math.min((far - along[k - 1]) / step, 1) : 0;
		const [a, b] = [line[k - 1], line[k]];
		const height = heightAt(from, to, rise, t);
		const { x, y } = swungAt(from, to, tips, t, height);
		return [a[0] + (b[0] - a[0]) * f + x, height, a[2] + (b[2] - a[2]) * f + y];
	});
	/** Between its lip and where it leans over, for one that is lifted out of a plug that leans. */
	const lifted = (end: Vec3, up: number, tip: Point | undefined, t: number): Vec3[] =>
		tip && up > 0
			? Array.from({ length: LIFT_STEPS }, (_, i) => {
					const height = end[1] + SLEEVE + (up * i) / LIFT_STEPS;
					const { x, y } = swungAt(from, to, tips, t, height);
					return [end[0] + x, height, end[2] + y];
				})
			: [];
	// The top of the arch is a point of it, however straight it is there.
	return [from, ...lifted(from, rise.from, tips.from, 0), ...thin(points, new Set([ARCH_STEPS / 2])), ...lifted(to, rise.to, tips.to, 1).reverse(), to];
}

/** How close to the snap and to what it climbs a long lead leaves the table. */
const LIE = 18 * MM;

/**
 * A lead from a battery's snap to its end. It leaves the snap along `out`
 * and comes down into its hole from above, over the edge of what that is on.
 * One with far to go lies on the table on the way. `ground` is how high the
 * surface is under a table point: the lead never goes through it. `round` is
 * a place it goes by first, to be clear of the battery it comes from.
 */
export function leadPath(from: Vec3, out: Vec3, to: Vec3, ground: (x: number, z: number) => number, round?: Vec3): Vec3[] {
	const start: Vec3 = [from[0] + out[0], from[1] + out[1], from[2] + out[2]];
	const begin = round ?? start;
	const way = unit([to[0] - begin[0], 0, to[2] - begin[2]]);
	const span = Math.hypot(to[0] - begin[0], to[2] - begin[2]);
	// Where the straight way there first meets something to climb, or short of the end with nothing to.
	const STEPS = 96;
	let climb = span * 0.75;
	for (let i = 1; i < STEPS; i++) {
		const d = (span * i) / STEPS;
		if (ground(begin[0] + way[0] * d, begin[2] + way[2] * d) <= 0) continue;
		climb = (span * (i - 1)) / STEPS;
		break;
	}
	const at = (d: number, height: number): Vec3 => [begin[0] + way[0] * d, height, begin[2] + way[2] * d];
	const stations: Station[] = [{ at: start, way: unit(out) }];
	if (round) stations.push({ at: round, way: unit([to[0] - start[0], 0, to[2] - start[2]]) });
	if (climb > 2.5 * LIE) {
		stations.push({ at: at(LIE, JUMPER_RADIUS), way });
		stations.push({ at: at(climb - LIE, JUMPER_RADIUS), way });
	}
	// With the climb right at its start it goes up on its way over: a place above another makes a kink.
	const over = Math.max(climb, 0.45 * span);
	stations.push({ at: at(over, to[1] + Math.max(apexRise(span - over), SLEEVE + 2 * MM)), way });
	stations.push({ at: [to[0], to[1] + SLEEVE, to[2]], way: DOWN });
	const path = throughStations(stations, (p) => [p[0], Math.max(p[1], ground(p[0], p[2]) + JUMPER_RADIUS), p[2]]);
	return [from, ...path, to];
}

/**
 * The end of a wire that plugs in: a metal pin into the hole, and a sleeve over
 * where the wire meets it, to the side of the hole by `lean`, the pin bent to it.
 * With a `tip` both lean over that way.
 * In a jack it is a banana plug, in the colour of its wire.
 */
export function plugPieces(end: Vec3, lean: Point = STRAIGHT, banana?: string, tip?: Point): Piece[] {
	if (banana) {
		// As many pieces as a pin and its sleeve: `plugEnd` counts them.
		return [
			{ shape: 'lathe', geometry: { profile: BANANA_PROFILE, sides: SLEEVE_SIDES }, at: { position: end }, material: 'plastic', colour: banana },
			{ shape: 'lathe', geometry: { profile: RELIEF_PROFILE, sides: 12 }, at: { position: end }, material: 'plastic', colour: BOARD_COLOURS.sleeve }
		];
	}
	const way = pointing(tip);
	const neck: Vec3 = [end[0] + lean.x + PIN_SHOWN * way[0], end[1] + PIN_SHOWN * way[1], end[2] + lean.y + PIN_SHOWN * way[2]];
	return [
		wire(end, neck, PIN_RADIUS, 'metal', INKS.gold),
		{
			shape: 'lathe',
			geometry: { profile: SLEEVE_PROFILE, sides: SLEEVE_SIDES },
			at: { position: neck, ...(tip ? { quaternion: turnTo(way) } : {}) },
			material: 'plastic',
			colour: BOARD_COLOURS.sleeve
		}
	];
}

/**
 * Which end of a jumper a piece of `jumperPieces` belongs to: the wire first,
 * then the pieces of each end's plug, in the order `jumperPieces` lays them.
 * Null for the wire itself.
 */
export function plugEnd(index: number): 'from' | 'to' | null {
	const per = plugPieces([0, 0, 0]).length;
	if (index < 1) return null;
	return index <= per ? 'from' : 'to';
}

/** A wire along a path whose ends plug in or not: one that does starts inside its sleeve, where its pin leaves off. */
export function wireTube(path: readonly Vec3[], colour: string, plugged: { from: boolean; to: boolean }, tips: Tips = {}): Piece {
	const inside = (end: Vec3, tip?: Point): Vec3 => {
		const [x, y, z] = pointing(tip);
		return [end[0] - x * MM, end[1] + SLEEVE - y * MM, end[2] - z * MM];
	};
	const points = [...path];
	const last = points.length - 1;
	if (plugged.from) points[0] = inside(points[0], tips.from);
	if (plugged.to) points[last] = inside(points[last], tips.to);
	return {
		shape: 'tube',
		geometry: { path: points, radius: JUMPER_RADIUS, sides: TUBE_SIDES },
		at: { position: [0, 0, 0] },
		material: 'plastic',
		colour
	};
}

/** How a jumper is drawn out of the way of what is near it: what `route.ts` finds. */
export interface Course {
	/** How far to the side of its hole each sleeve stands. */
	leans?: { from?: Point; to?: Point };
	/** Which of its ends are in a 4 mm jack. */
	jacks?: { from?: boolean; to?: boolean };
	tips?: Tips;
	rise?: Rise;
	/** The bends it is drawn with; its own when there are none here. */
	bends?: readonly Point[];
}

/** A jumper between two scene points: its wire first, then each end's pin and sleeve. The wire leaves each sleeve where it leans to. */
export function jumperPieces(jumper: Jumper, from: Vec3, to: Vec3, { leans = {}, jacks = {}, tips = {}, rise, bends = jumper.bends }: Course = {}): Piece[] {
	const colour = JUMPER_INK[jumper.colour];
	const foot = ([x, y, z]: Vec3, lean: Point = STRAIGHT, tip?: Point): Vec3 => wireFoot([x + lean.x, y, z + lean.y], tip);
	return [
		wireTube(wirePath(foot(from, leans.from, tips.from), foot(to, leans.to, tips.to), bends, rise, tips), colour, { from: true, to: true }, tips),
		...plugPieces(from, leans.from, jacks.from ? colour : undefined, tips.from),
		...plugPieces(to, leans.to, jacks.to ? colour : undefined, tips.to)
	];
}
