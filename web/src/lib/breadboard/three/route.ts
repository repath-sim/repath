/**
 * Keeping wires and legs out of what is in their way on the 3D board: a jumper
 * arches higher over what is under it, or bows to one side of a wire it runs
 * along; a bare leg is pushed up over a body it crosses; and a sleeve in a
 * hole right beside a body leans away from it.
 *
 * The obstacles are the pieces the scene is drawn with, taken as their shapes
 * seen from above and how high each goes. Nothing here changes the document.
 */

import { Quaternion, Vector3 } from 'three';
import type { Instance, Point, Schematic } from '../../schematic/model';
import { edges } from '../bodies';
import { caseKind } from '../footprints';
import { holeKey, type Breadboard } from '../lower';
import { bodiesOn, placeOf } from '../room';
import { thin } from './curve';
import { apexRise, heightAt, highAt, JUMPER_RADIUS, SLEEVE, plugRoot, swungAt, TURN, wireSamples, type Rise, type Tips } from './models/jumper';
import type { Piece } from './pieces';
import type { Flagged, Plate } from './plates';
import { MM, type Vec3 } from './space';

/** A sleeve is this thick, and may stand so far to the side of its hole. */
const PLUG = { radius: 1.2 * MM, give: 1.2 * MM };

/** The air left between a wire and what it goes over. */
const GAP = 0.2 * MM;

/**
 * A thing in the way: a box, or a round bar from one place to another, seen
 * from above; and the heights it is between.
 */
export interface Obstacle {
	owner: string;
	x0: number;
	z0: number;
	x1: number;
	z1: number;
	/** How thick the bar is from its middle; null for a box. */
	radius: number | null;
	bottom: number;
	top: number;
	/** Taken away: still in the index, and in nothing's way. */
	gone?: boolean;
}

/** How far a thing can be from a place that asks about it, and the side of a square of the index. */
const REACH = 1.7 * MM;
const CELL = 2 * MM;

/** The index's name for a square, by how many squares along and down it is. */
const square = (column: number, row: number) => (column + 4096) * 16384 + row + 4096;
const cell = (x: number, z: number) => square(Math.floor(x / CELL), Math.floor(z / CELL));

/** Whether a place is within `reach` of what an obstacle covers, seen from above. */
function near({ x0, z0, x1, z1, radius }: Obstacle, x: number, z: number, reach: number): boolean {
	// Most are nowhere near: that is seen before anything is worked out.
	const margin = reach + (radius ?? 0);
	if (x < Math.min(x0, x1) - margin || x > Math.max(x0, x1) + margin || z < Math.min(z0, z1) - margin || z > Math.max(z0, z1) + margin) return false;
	if (radius === null) return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) < reach;
	const [dx, dz] = [x1 - x0, z1 - z0];
	const long = dx * dx + dz * dz;
	const t = long > 0 ? Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / long)) : 0;
	return Math.hypot(x - x0 - t * dx, z - z0 - t * dz) < reach + radius;
}

/** What is in the way, by where it is. */
export class Obstacles {
	private readonly cells = new Map<number, Obstacle[]>();
	private readonly owned = new Map<string, Obstacle[]>();

	add(obstacles: readonly Obstacle[]): void {
		for (const obstacle of obstacles) {
			const own = this.owned.get(obstacle.owner);
			if (own) own.push(obstacle);
			else this.owned.set(obstacle.owner, [obstacle]);
			const margin = (obstacle.radius ?? 0) + REACH;
			const [left, right] = [Math.min(obstacle.x0, obstacle.x1) - margin, Math.max(obstacle.x0, obstacle.x1) + margin];
			const [up, down] = [Math.min(obstacle.z0, obstacle.z1) - margin, Math.max(obstacle.z0, obstacle.z1) + margin];
			for (let x = Math.floor(left / CELL); x <= Math.floor(right / CELL); x++) {
				for (let z = Math.floor(up / CELL); z <= Math.floor(down / CELL); z++) {
					const key = square(x, z);
					const held = this.cells.get(key);
					if (held) held.push(obstacle);
					else this.cells.set(key, [obstacle]);
				}
			}
		}
	}

	/** Takes away all of one owner's. */
	remove(owner: string): void {
		for (const obstacle of this.owned.get(owner) ?? []) obstacle.gone = true;
		this.owned.delete(owner);
	}

	/** Whose things are within `reach` of a place. */
	owners(x: number, z: number, reach: number): string[] {
		return (this.cells.get(cell(x, z)) ?? []).filter((o) => !o.gone && near(o, x, z, reach)).map((o) => o.owner);
	}

	/** Whether anything but `skip`'s own is within `reach` of a place, between two heights. */
	meets(x: number, z: number, reach: number, low: number, high: number, skip: string): boolean {
		return (this.cells.get(cell(x, z)) ?? []).some((o) => o.top > low && o.bottom < high && o.owner !== skip && !o.gone && near(o, x, z, reach));
	}

	/**
	 * The highest of what is within `reach` of a place and starts under
	 * `under`, but for `skip`'s own; -Infinity with nothing there.
	 */
	top(x: number, z: number, reach: number, skip?: string, under = Infinity): number {
		let top = -Infinity;
		for (const obstacle of this.cells.get(cell(x, z)) ?? []) {
			if (obstacle.top > top && obstacle.bottom < under && obstacle.owner !== skip && !obstacle.gone && near(obstacle, x, z, reach)) top = obstacle.top;
		}
		return top;
	}
}

const bar = (owner: string, a: Vec3, b: Vec3, radius: number, bottom: number, top: number): Obstacle => ({ owner, x0: a[0], z0: a[2], x1: b[0], z1: b[2], radius, bottom, top });

/** A part's or a holder's pieces as obstacles. A flat face, and the soft shadow under a thing, are in nothing's way. */
export function obstaclesOf(owner: string, pieces: readonly Piece[]): Obstacle[] {
	const out: Obstacle[] = [];
	const turn = new Quaternion();
	const point = new Vector3();
	for (const piece of pieces) {
		if (piece.material === 'shadow' || piece.shape === 'quad') continue;
		// The slot in a knob turns with it, inside the knob, and so do a trimmer's plates: with it, each turn would lay the wires again.
		if (piece.role === 'shaft' && (piece.shape === 'box' || piece.shape === 'extrude')) continue;
		const [x, y, z] = piece.at.position;
		turn.set(...(piece.at.quaternion ?? ([0, 0, 0, 1] as const)));
		/** A point of the piece's own frame, in the scene. */
		const place = (px: number, py: number, pz: number): Vec3 => {
			point.set(px, py, pz).applyQuaternion(turn);
			return [x + point.x, y + point.y, z + point.z];
		};
		/** A round thing about the piece's up axis, from one height of it to another. */
		const round = (radius: number, low: number, high: number) => {
			const [a, b] = [place(0, low, 0), place(0, high, 0)];
			// Lying down, its side is what is highest; standing, its end.
			const lying = Math.hypot(b[0] - a[0], b[2] - a[2]) > Math.abs(b[1] - a[1]);
			const [from, to] = lying ? [a, b] : [b, b];
			const side = lying ? radius : 0;
			out.push(bar(owner, from, to, radius, Math.min(a[1], b[1]) - side, Math.max(a[1], b[1]) + side));
		};
		/** A box between two corners of the piece's own frame. */
		const box = (low: Vec3, high: Vec3) => {
			const box: Obstacle = { owner, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, radius: null, bottom: Infinity, top: -Infinity };
			for (let i = 0; i < 8; i++) {
				const [px, py, pz] = place(i & 1 ? high[0] : low[0], i & 2 ? high[1] : low[1], i & 4 ? high[2] : low[2]);
				[box.x0, box.x1] = [Math.min(box.x0, px), Math.max(box.x1, px)];
				[box.z0, box.z1] = [Math.min(box.z0, pz), Math.max(box.z1, pz)];
				[box.bottom, box.top] = [Math.min(box.bottom, py), Math.max(box.top, py)];
			}
			out.push(box);
		};
		switch (piece.shape) {
			case 'box': {
				const [w, h, d] = piece.geometry.size;
				box([-w / 2, -h / 2, -d / 2], [w / 2, h / 2, d / 2]);
				break;
			}
			case 'cylinder':
				round(piece.geometry.radius, -piece.geometry.height / 2, piece.geometry.height / 2);
				break;
			case 'lathe': {
				const heights = piece.geometry.profile.map((p) => p.y);
				round(Math.max(...piece.geometry.profile.map((p) => p.x)), Math.min(...heights), Math.max(...heights));
				break;
			}
			case 'sphere': {
				const [sx, sy, sz] = piece.geometry.squash ?? [1, 1, 1];
				const { radius, dome } = piece.geometry;
				out.push(bar(owner, [x, y, z], [x, y, z], radius * Math.max(sx, sz), dome ? y : y - radius * sy, y + radius * sy));
				break;
			}
			case 'extrude': {
				const xs = piece.geometry.outline.map((p) => p.x);
				const zs = piece.geometry.outline.map((p) => p.y);
				box([Math.min(...xs), 0, Math.min(...zs)], [Math.max(...xs), piece.geometry.depth, Math.max(...zs)]);
				break;
			}
			case 'tube': {
				const { path, radius } = piece.geometry;
				for (let i = 1; i < path.length; i++) {
					const [a, b] = [path[i - 1], path[i]];
					out.push(bar(owner, a, b, radius, Math.min(a[1], b[1]) - radius, Math.max(a[1], b[1]) + radius));
				}
				break;
			}
		}
	}
	return out;
}

/** A jumper to be drawn, between where its sleeves stand: for one that leans over, where its wire is laid from. */
export interface Wire {
	id: string;
	from: Vec3;
	to: Vec3;
	bends: readonly Point[];
	/** Which way each of its plugs leans over, of those that do. */
	tips?: Tips;
}

/** The way a wire goes: how much higher than its plain arch, and the bends it is drawn with. */
export interface Route {
	rise: Rise;
	bends: readonly Point[];
}

/** A way for a wire while it is being laid, with the places along it. */
interface Laying extends Route {
	samples: ReturnType<typeof wireSamples>;
}

/** How far apart the places a wire is looked at are. */
const STEP = 0.7 * MM;

/** Lower on the arch than this, the wire is by one of its ends: it goes straight up higher there before it leans over. */
const NEAR = 0.6;

/** The most a wire goes up: at an end, and at the top of its arch; and how far its top stays over a raised end. */
const MOST = { end: 20 * MM, top: 25 * MM, head: 3 * MM };

/**
 * How high a wire has to go to be over what is along its way. What starts
 * higher than `under` says for a place along it, it goes under.
 */
function riseOver({ id, from, to }: Wire, samples: Laying['samples'], obstacles: Obstacles, under?: (t: number) => number): Rise {
	const needs = samples.map(({ x, z, t }, i) => {
		// The place at the very end is where the pin goes in: the sleeve's lean sees to what is there.
		if (i === 0 || i === samples.length - 1) return -Infinity;
		return obstacles.top(x, z, JUMPER_RADIUS + GAP, id, under?.(t)) + JUMPER_RADIUS + GAP;
	});
	// The part of the arch that is over a place, taken a step nearer its end: the lower of the two.
	const low = (i: number) => (samples[i].t < 0.5 ? samples[i - 1].t : samples[i + 1].t);
	const rise = { from: 0, to: 0, top: 0 };
	needs.forEach((need, i) => {
		if (need === -Infinity || highAt(low(i)) >= NEAR) return;
		const [side, end] = samples[i].t < 0.5 ? (['from', from] as const) : (['to', to] as const);
		rise[side] = Math.min(Math.max(rise[side], need - end[1] - SLEEVE), MOST.end);
	});
	const plain = Math.max(from[1], to[1]) + apexRise(Math.hypot(to[0] - from[0], to[2] - from[2]));
	const [left, right] = [from[1] + SLEEVE + rise.from, to[1] + SLEEVE + rise.to];
	let top = Math.max(plain, rise.from > 0 ? left + MOST.head : 0, rise.to > 0 ? right + MOST.head : 0);
	needs.forEach((need, i) => {
		const height = need === -Infinity ? 0 : highAt(low(i));
		if (height < NEAR) return;
		const foot = samples[i].t < 0.5 ? left : right;
		top = Math.max(top, foot + (need - foot) / height);
	});
	rise.top = Math.min(top - plain, MOST.top);
	return rise;
}

/** How long one bar along a wire is at most, and how far the wire in it may rise or be off it. */
const BAR = { long: 2.5 * MM, rise: 0.6 * MM, off: 0.15 * MM };

/** The ends of a wire that go straight up over their sleeves first, how far, and which end of the arch each is. */
const lifts = ({ from, to }: Wire, rise: Rise) =>
	[
		{ end: from, up: rise.from, t: 0 },
		{ end: to, up: rise.to, t: 1 }
	].filter(({ up }) => up > 0);

/** A place along a wire, moved by what its plugs lean over. */
function swungTo({ from, to, tips = {} }: Wire, t: number, [x, , z]: Vec3, height: number): Vec3 {
	const by = swungAt(from, to, tips, t, height);
	return [x + by.x, height, z + by.y];
}

/** A plug's sleeve as an obstacle: a bar from over its pin to its lip. */
function sleeve({ id, tips }: Wire, foot: Vec3, end: 'from' | 'to'): Obstacle {
	const root = plugRoot(foot, tips?.[end]);
	return bar(id, root, foot, PLUG.radius, root[1], foot[1] + SLEEVE);
}

/** A routed wire as obstacles: bars along it, each as high as the highest of the wire in it. */
function obstaclesAlong(wire: Wire, { rise, samples }: Laying): Obstacle[] {
	const { id, from, to } = wire;
	const heights = samples.map(({ t }) => heightAt(from, to, rise, t));
	const out: Obstacle[] = [];
	// Straight up over a sleeve, where it goes higher before it leans over.
	for (const { end, up, t } of lifts(wire, rise)) {
		// Out of a plug that leans over, by way of where it is the furthest over.
		const foot = end[1] + SLEEVE;
		const over = swungTo(wire, t, end, foot + Math.min(up, TURN));
		out.push(bar(id, end, over, JUMPER_RADIUS, foot, foot + up + JUMPER_RADIUS));
	}
	let start = 0;
	let [low, high] = [heights[0], heights[0]];
	for (let i = 1; i < samples.length; i++) {
		[low, high] = [Math.min(low, heights[i]), Math.max(high, heights[i])];
		// Goes on while the next place is still near the bar's line, level and short of its length.
		const next = samples[i + 1];
		if (next) {
			const a = samples[start];
			const long = Math.hypot(next.x - a.x, next.z - a.z);
			const off = long > 0 ? Math.abs((samples[i].x - a.x) * (next.z - a.z) - (samples[i].z - a.z) * (next.x - a.x)) / long : 0;
			if (long <= BAR.long && off <= BAR.off && Math.max(high, heights[i + 1]) - Math.min(low, heights[i + 1]) <= BAR.rise) continue;
		}
		const [a, b] = [samples[start], samples[i]];
		out.push({ owner: id, x0: a.x, z0: a.z, x1: b.x, z1: b.z, radius: JUMPER_RADIUS, bottom: low - JUMPER_RADIUS, top: high + JUMPER_RADIUS });
		start = i;
		[low, high] = [heights[i], heights[i]];
	}
	return out;
}

/** How far a wire bows to clear one it runs along: the point it is pulled towards. */
const BOW = 4 * MM;

/** A point to pull a wire to one side with, `by` from the middle of it. */
function aside({ from, to }: Wire, by: number): Point {
	const [dx, dz] = [to[0] - from[0], to[2] - from[2]];
	const length = Math.hypot(dx, dz) || 1;
	return { x: (from[0] + to[0]) / 2 - (dz / length) * by, y: (from[2] + to[2]) / 2 + (dx / length) * by };
}

/**
 * The wires that run along an earlier one, over some of its length, each with
 * a bend that takes it to one side. Only one with no bend of its own.
 */
function bows(wires: readonly Wire[]): Map<string, Point> {
	const out = new Map<string, Point>();
	const straight = wires.filter((wire) => wire.bends.length === 0);
	straight.forEach((wire, i) => {
		const [dx, dz] = [wire.to[0] - wire.from[0], wire.to[2] - wire.from[2]];
		const length = Math.hypot(dx, dz);
		if (length === 0) return;
		const [ux, uz] = [dx / length, dz / length];
		/** How far along this wire's line a point is, and how far to its side. */
		const on = (p: Vec3) => ({ along: (p[0] - wire.from[0]) * ux + (p[2] - wire.from[2]) * uz, off: (p[2] - wire.from[2]) * ux - (p[0] - wire.from[0]) * uz });
		for (const other of straight.slice(0, i)) {
			if (out.has(other.id)) continue;
			const [a, b] = [on(other.from), on(other.to)];
			const beside = Math.max(Math.abs(a.off), Math.abs(b.off)) < 2 * JUMPER_RADIUS + GAP;
			const shared = Math.min(length, Math.max(a.along, b.along)) - Math.max(0, Math.min(a.along, b.along));
			if (!beside || shared < 3 * MM) continue;
			out.set(wire.id, aside(wire, BOW));
			break;
		}
	});
	return out;
}

/**
 * The order wires are laid in, each over those before it: one that passes over
 * another's hole goes over that one, and of the rest the shorter is under.
 */
function order(wires: readonly Wire[], routes: ReadonlyMap<string, readonly Point[]>): Wire[] {
	const ends = new Obstacles();
	for (const { id, from, to } of wires) ends.add([bar(id, from, from, 0, 0, 1), bar(id, to, to, 0, 0, 1)]);
	const reach = 2 * JUMPER_RADIUS + GAP;
	/** For each wire, those it has to be over. */
	const over = new Map<string, Set<string>>();
	for (const { id, from, to } of wires) {
		const under = new Set<string>();
		for (const { x, z, t } of wireSamples(from, to, routes.get(id)!, STEP)) {
			if (highAt(t) < NEAR) continue;
			for (const other of ends.owners(x, z, reach)) if (other !== id) under.add(other);
		}
		over.set(id, under);
	}
	const span = ({ from, to }: Wire) => Math.hypot(to[0] - from[0], to[2] - from[2]);
	const waiting = [...wires].sort((a, b) => span(a) - span(b));
	const laid = new Set<string>();
	const out: Wire[] = [];
	while (waiting.length > 0) {
		// The shortest with nothing still to go under it; the shortest of all where they go round in a ring.
		const free = waiting.findIndex((wire) => [...over.get(wire.id)!].every((other) => laid.has(other)));
		const [wire] = waiting.splice(Math.max(free, 0), 1);
		laid.add(wire.id);
		out.push(wire);
	}
	return out;
}

/** How much of a routed wire is still in something: the places along it, and up from its two ends, that are. */
function blocked(wire: Wire, { rise, samples }: Laying, obstacles: Obstacles): number {
	const { id, from, to } = wire;
	let met = 0;
	for (let i = 1; i < samples.length - 1; i++) {
		const { x, z, t } = samples[i];
		const height = heightAt(from, to, rise, t);
		if (obstacles.meets(x, z, JUMPER_RADIUS, height - JUMPER_RADIUS, height + JUMPER_RADIUS, id)) met++;
	}
	for (const { end, up, t } of lifts(wire, rise)) {
		const foot = end[1] + SLEEVE;
		const over = swungTo(wire, t, end, foot + Math.min(up, TURN));
		if ([end, over].some(([x, , z]) => obstacles.meets(x, z, JUMPER_RADIUS, foot + JUMPER_RADIUS, foot + up, id))) met++;
	}
	return met;
}

/** How far to each side a wire that is in something is tried. */
const ASIDE = [BOW, -BOW, 2 * BOW, -2 * BOW];

/** What a wire is seen to be over: its two sleeves and its length. */
function laid(wire: Wire, route: Laying): Obstacle[] {
	return [sleeve(wire, wire.from, 'from'), sleeve(wire, wire.to, 'to'), ...obstaclesAlong(wire, route)];
}

/**
 * The way one jumper goes over `obstacles`: higher, and if that does not take
 * it out of everything and nothing has bent it, to one side or the other.
 */
export function routeWire(wire: Wire, obstacles: Obstacles, others: readonly Wire[]): Route {
	const bow = bows([...others, wire]).get(wire.id);
	const { rise, bends } = bow ? over(wire, [bow], obstacles) : lay(wire, obstacles);
	return { rise, bends };
}

/** The way over `obstacles` with some bends, however much it is still in. */
function over(wire: Wire, bends: readonly Point[], obstacles: Obstacles, under?: (t: number) => number): Laying {
	const line = wireSamples(wire.from, wire.to, bends, STEP);
	const rise = riseOver(wire, line, obstacles, under);
	if (!wire.tips?.from && !wire.tips?.to) return { rise, bends, samples: line };
	/** The places along it as it goes with a rise, out of its plugs that lean. */
	const swung = (rise: Rise) =>
		line.map(({ x, z, t }) => {
			const at = swungTo(wire, t, [x, 0, z], heightAt(wire.from, wire.to, rise, t));
			return { x: at[0], z: at[2], t };
		});
	// How far it is to the side goes by how high it is: what is under it is looked for again where that puts it.
	const again = riseOver(wire, swung(rise), obstacles, under);
	return { rise: again, bends, samples: swung(again) };
}

/** With the way it went `before`, a wire goes under what passes over it, not over. */
function lay(wire: Wire, obstacles: Obstacles, before?: Laying): Laying {
	const { from, to } = wire;
	const under = before && ((t: number) => heightAt(from, to, before.rise, t) + JUMPER_RADIUS);
	const way = (bends: readonly Point[]) => over(wire, bends, obstacles, under);
	let best = way(before?.bends ?? wire.bends);
	let met = blocked(wire, best, obstacles);
	// A wire someone has bent goes where they led it.
	if (met === 0 || wire.bends.length > 0) return best;
	for (const by of ASIDE) {
		const route = way([aside(wire, by)]);
		const still = blocked(wire, route, obstacles);
		if (still < met) [best, met] = [route, still];
		if (met === 0) break;
	}
	return best;
}

/**
 * What `lay` makes of the parts and jumpers, or what it made last time of the
 * same ones: turning a knob draws the board again, with nothing moved.
 */
export function remembered(wires: readonly Wire[], solids: readonly Obstacle[], flags: readonly Flagged[], lay: () => Laid): Laid {
	const key = JSON.stringify([wires, solids, flags]);
	if (last?.key !== key) last = { key, laid: lay() };
	return last.laid;
}

/** The jumpers' ways, and everything that is over the board with them in it. */
export interface Laid {
	/** The jumpers that were laid, as they were asked for. */
	wires: readonly Wire[];
	routes: Map<string, Route>;
	/** How the flags of the probes stand, over all of it. */
	plates: Map<string, Plate>;
	obstacles: Obstacles;
}

let last: { key: string; laid: Laid } | null = null;

/**
 * The way each jumper goes, over `obstacles` and over one another; `obstacles`
 * is added their sleeves and wires, for what is held over the board later.
 */
export function routeWires(wires: readonly Wire[], obstacles: Obstacles): Map<string, Route> {
	const bowed = bows(wires);
	const bends = new Map(wires.map((wire) => [wire.id, bowed.has(wire.id) ? [bowed.get(wire.id)!] : wire.bends]));
	for (const wire of wires) obstacles.add([sleeve(wire, wire.from, 'from'), sleeve(wire, wire.to, 'to')]);
	const routes = new Map<string, Laying>();
	const laying = order(wires, bends);
	for (const wire of laying) {
		// One that bows beside another has its way; the rest find theirs.
		const route = bowed.has(wire.id) ? over(wire, bends.get(wire.id)!, obstacles) : lay(wire, obstacles);
		routes.set(wire.id, route);
		obstacles.add(obstaclesAlong(wire, route));
	}
	// Two that each pass over the other's end: the one laid first only now sees what it is in.
	for (const wire of laying) {
		const route = routes.get(wire.id)!;
		const met = blocked(wire, route, obstacles);
		if (met === 0) continue;
		const again = lay(wire, obstacles, route);
		if (blocked(wire, again, obstacles) >= met) continue;
		routes.set(wire.id, again);
		obstacles.remove(wire.id);
		obstacles.add(laid(wire, again));
	}
	return new Map([...routes].map(([id, { rise, bends }]) => [id, { rise, bends }]));
}

/** How steeply a leg climbs to what it goes over, and how near its holes it is left alone. */
const LEG = { slope: 6, hole: 0.6 * MM, step: 0.4 * MM };

/** A leg's path, up over the bodies it crosses. Its ends stay in their places. */
export function overBodies(path: Vec3[], radius: number, bodies: Obstacles, own: string): Vec3[] {
	const points: Vec3[] = [path[0]];
	const along = [0];
	for (let i = 1; i < path.length; i++) {
		const [a, b] = [path[i - 1], path[i]];
		const flat = Math.hypot(b[0] - a[0], b[2] - a[2]);
		const steps = Math.max(1, Math.ceil(flat / LEG.step));
		const before = along[along.length - 1];
		for (let k = 1; k <= steps; k++) {
			points.push([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps, a[2] + ((b[2] - a[2]) * k) / steps]);
			along.push(before + (flat * k) / steps);
		}
	}
	const total = along[along.length - 1];
	const needs = points.map((p, i) => {
		if (along[i] < LEG.hole || along[i] > total - LEG.hole) return -Infinity;
		// A body the leg runs into: one that starts over its head, it goes under.
		const top = bodies.top(p[0], p[2], radius + GAP, own, p[1] + radius) + radius + GAP;
		return top > p[1] ? top : -Infinity;
	});
	if (needs.every((need) => need === -Infinity)) return path;
	// Up to each and down again, no steeper than a leg bends: from one side, then the other.
	const up = [...needs];
	for (let i = 1; i < up.length; i++) up[i] = Math.max(up[i], up[i - 1] - LEG.slope * (along[i] - along[i - 1]));
	for (let i = up.length - 2; i >= 0; i--) up[i] = Math.max(up[i], up[i + 1] - LEG.slope * (along[i + 1] - along[i]));
	// Only the points its shape needs: a leg's tube is as many triangles as it has points.
	return thin(points.map((p, i): Vec3 => (i === 0 || i === points.length - 1 ? p : [p[0], Math.max(p[1], up[i]), p[2]])));
}

/** How far a point is from an outline, less than none inside it, and the unit way out of it from there. */
function clearance(outline: readonly Point[], sides: ReturnType<typeof edges>, p: Point): { by: number; x: number; y: number } {
	let out = -Infinity;
	let side = sides[0];
	for (const edge of sides) {
		const past = p.x * edge.x + p.y * edge.y - edge.at;
		if (past > out) [out, side] = [past, edge];
	}
	if (out <= 0) return { by: out, x: side.x, y: side.y };
	// Outside it: from the nearest point of its edge, which past a corner is the corner.
	let best = { by: Infinity, x: side.x, y: side.y };
	outline.forEach((a, i) => {
		const b = outline[(i + 1) % outline.length];
		const [dx, dy] = [b.x - a.x, b.y - a.y];
		const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
		const [x, y] = [p.x - a.x - t * dx, p.y - a.y - t * dy];
		const by = Math.hypot(x, y);
		if (by < best.by) best = { by, x: by > 1e-9 ? x / by : side.x, y: by > 1e-9 ? y / by : side.y };
	});
	return best;
}

/** How far a case can be leaned, and the air it is left with. */
const CASE = { give: 1.2 * MM, gap: 0.05 * MM };

const shifted = (outline: readonly Point[], by: Point = { x: 0, y: 0 }) => outline.map((p) => ({ x: p.x + by.x, y: p.y + by.y }));

/** The shortest way to take one convex outline out of another, or null when they are apart. */
function wayOut(one: readonly Point[], other: readonly Point[]): Point | null {
	let best: Point | null = null;
	let least = Infinity;
	for (const { x, y } of [...edges(one), ...edges(other)]) {
		const [p, q] = [one, other].map((outline) => outline.map((v) => v.x * x + v.y * y));
		// Out to whichever side is the nearer.
		const [down, up] = [Math.max(...p) - Math.min(...q), Math.max(...q) - Math.min(...p)];
		const by = Math.min(down, up);
		if (by <= 0) return null;
		if (by < least) [best, least] = [down < up ? { x: -x * (by + CASE.gap), y: -y * (by + CASE.gap) } : { x: x * (by + CASE.gap), y: y * (by + CASE.gap) }, by];
	}
	return best;
}

/**
 * How far each TO-92, up on its three thin legs, is leaned from a body it would be in. The room
 * rule lets legs give, and drawn upright the two would be in each other.
 */
export function caseLeans(schematic: Schematic, breadboard: Breadboard): Map<string, Point> {
	const bodies = bodiesOn(schematic, breadboard).map(({ part, body }) => ({ id: part.id, loose: caseKind(part) === 'to92', body, by: { x: 0, y: 0 } }));
	// A few times round: two that lean take half each, and one can come up against a third.
	for (let round = 0; round < 4; round++) {
		for (const one of bodies.filter((body) => body.loose)) {
			for (const other of bodies) {
				if (other === one || Math.min(one.body.to, other.body.to) <= Math.max(one.body.from, other.body.from)) continue;
				for (const a of one.body.outlines) {
					for (const b of other.body.outlines) {
						const way = wayOut(shifted(a, one.by), shifted(b, other.by));
						if (!way) continue;
						const share = other.loose ? 0.5 : 1;
						const [x, y] = [one.by.x + way.x * share, one.by.y + way.y * share];
						const far = Math.min(1, CASE.give / (Math.hypot(x, y) || 1));
						one.by = { x: x * far, y: y * far };
					}
				}
			}
		}
	}
	return new Map(bodies.filter(({ by }) => by.x !== 0 || by.y !== 0).map(({ id, by }) => [id, by]));
}

/** An outline with its edges, and the box a sleeve that is against it is in. */
function reached(outline: readonly Point[]) {
	const xs = outline.map((p) => p.x);
	const ys = outline.map((p) => p.y);
	const [x0, x1] = [Math.min(...xs) - PLUG.radius, Math.max(...xs) + PLUG.radius];
	const [y0, y1] = [Math.min(...ys) - PLUG.radius, Math.max(...ys) + PLUG.radius];
	const sides = edges(outline);
	return {
		outline,
		/** How far a sleeve there is in it, and the way out; null for one that is clear of it. */
		meets(at: Point): { into: number; x: number; y: number } | null {
			if (at.x < x0 || at.x > x1 || at.y < y0 || at.y > y1) return null;
			const { by, x, y } = clearance(outline, sides, at);
			return by < PLUG.radius ? { into: PLUG.radius - by, x, y } : null;
		}
	};
}

/** The cases that stand high on thin legs, which give to one side: a transistor's and a 5 mm LED's. */
const LOOSE: ReadonlySet<string> = new Set(['to92', 'led', 'bicolour', 'phototransistor', 'rgbled']);

/**
 * How far each case is leaned, by its part, and each sleeve, by its hole. A
 * sleeve in a hole between two bodies has no side to go to: what it is still in
 * leans away from it, if it stands on legs that give.
 */
export function leansOn(schematic: Schematic, breadboard: Breadboard): { cases: Map<string, Point>; sleeves: Map<string, Point> } {
	const cases = caseLeans(schematic, breadboard);
	const bodies = bodiesOn(schematic, breadboard).filter(({ body }) => body.from < SLEEVE);
	const gives = ({ part }: { part: Instance }) => LOOSE.has(caseKind(part));
	const loose = bodies.filter(gives).map((one) => ({ ...one, outlines: one.body.outlines.map(reached) }));
	let sleeves = sleeveLeans(schematic, breadboard, cases);
	if (loose.length === 0) return { cases, sleeves };
	/** Where each would stand if only what does not give were there. */
	const fixed = bodies.filter((one) => !gives(one));
	const best = sleeveLeans(schematic, breadboard, cases, fixed);
	const firm = fixed.flatMap(({ body }) => body.outlines.map(reached));
	const holes = breadboard.jumpers
		.flatMap((jumper) => [jumper.from, jumper.to])
		.flatMap((end) => {
			const hole = 'on' in end ? placeOf(breadboard, end) : null;
			return hole && 'on' in end ? [{ key: holeKey(end.on, end.hole), hole }] : [];
		});
	for (let round = 0; round < 3; round++) {
		let moved = false;
		const stands = holes.map(({ key, hole }) => {
			const lean = sleeves.get(key) ?? { x: 0, y: 0 };
			return { key, hole, lean, x: hole.x + lean.x, y: hole.y + lean.y };
		});
		// One that leaned out of a case that gives into something that does not is taken back to where it stood.
		const crowded = new Set(
			stands
				.filter(
					(one) =>
						stands.some((other) => other !== one && Math.hypot(other.x - one.x, other.y - one.y) < 2 * PLUG.radius - CASE.gap) ||
						firm.some((outline) => (outline.meets(one)?.into ?? 0) > CASE.gap)
				)
				.map(({ key }) => key)
		);
		for (const { part, body, outlines } of loose) {
			for (const { key, hole, lean: leaned } of stands) {
				const lean = crowded.has(key) ? (best.get(key) ?? { x: 0, y: 0 }) : leaned;
				for (const { outline, meets } of outlines) {
					const by = cases.get(part.id) ?? { x: 0, y: 0 };
					const near = meets({ x: hole.x + lean.x - by.x, y: hole.y + lean.y - by.y });
					if (!near || near.into < CASE.gap) continue;
					const [x, y] = [by.x - near.x * near.into, by.y - near.y * near.into];
					const far = Math.min(1, CASE.give / Math.hypot(x, y));
					const to = { x: x * far, y: y * far };
					// Not out of a sleeve and into another body.
					const lands = bodies.some(
						(other) =>
							other.part !== part &&
							Math.min(body.to, other.body.to) > Math.max(body.from, other.body.from) &&
							other.body.outlines.some((o) => wayOut(shifted(outline, to), shifted(o, cases.get(other.part.id))) !== null)
					);
					if (lands || Math.hypot(to.x - by.x, to.y - by.y) < CASE.gap) continue;
					cases.set(part.id, to);
					moved = true;
				}
			}
		}
		if (!moved) break;
		sleeves = sleeveLeans(schematic, breadboard, cases);
	}
	return { cases, sleeves };
}

/**
 * How far to one side of its hole each jumper's sleeve stands, by `holeKey`:
 * a hole beside a body takes a pin but not the sleeve over it, which leans
 * away, and pushes the sleeve beside it if it must. Those that stand straight
 * are left out.
 */
export function sleeveLeans(
	schematic: Schematic,
	breadboard: Breadboard,
	cases: ReadonlyMap<string, Point> = new Map(),
	bodies: ReturnType<typeof bodiesOn> = bodiesOn(schematic, breadboard)
): Map<string, Point> {
	const plugs = breadboard.jumpers
		.flatMap((jumper) => [jumper.from, jumper.to])
		.flatMap((end) => {
			const hole = 'on' in end ? placeOf(breadboard, end) : null;
			return hole && 'on' in end ? [{ key: holeKey(end.on, end.hole), hole, x: 0, y: 0 }] : [];
		});
	// Each body's outlines that reach down to a sleeve, where its case is leaned to.
	const outlines = bodies
		.filter(({ body }) => body.from < SLEEVE)
		.flatMap(({ part, body }) => body.outlines.map((outline) => reached(shifted(outline, cases.get(part.id)))));
	let moved = true;
	const push = (plug: (typeof plugs)[number], x: number, y: number) => {
		moved ||= Math.hypot(x, y) > CASE.gap;
		const scale = Math.min(1, PLUG.give / (Math.hypot(plug.x + x, plug.y + y) || 1));
		[plug.x, plug.y] = [(plug.x + x) * scale, (plug.y + y) * scale];
	};
	// A few times round: one that moved can come up against another. One that still has no room is then left half way
	// between what it is in, and not all of the way into the last of them.
	for (let round = 0; round < 12 && moved; round++) {
		moved = false;
		for (const plug of plugs) {
			for (const other of plugs) {
				const x = plug.hole.x + plug.x - other.hole.x - other.x;
				const y = plug.hole.y + plug.y - other.hole.y - other.y;
				if (other === plug || Math.abs(x) >= 2 * PLUG.radius || Math.abs(y) >= 2 * PLUG.radius) continue;
				const apart = Math.hypot(x, y);
				// The one that has not moved gives way.
				if (apart > 0 && apart < 2 * PLUG.radius && Math.hypot(plug.x, plug.y) <= Math.hypot(other.x, other.y)) {
					push(plug, (x / apart) * (2 * PLUG.radius - apart), (y / apart) * (2 * PLUG.radius - apart));
				}
			}
			const half = { x: 0, y: 0 };
			for (const { meets } of outlines) {
				const near = meets({ x: plug.hole.x + plug.x, y: plug.hole.y + plug.y });
				if (!near) continue;
				if (round < 6) push(plug, near.x * near.into, near.y * near.into);
				else {
					half.x += (near.x * near.into) / 2;
					half.y += (near.y * near.into) / 2;
				}
			}
			if (round >= 6) push(plug, half.x, half.y);
		}
	}
	return new Map(plugs.filter((p) => Math.hypot(p.x, p.y) > 0.05 * MM).map(({ key, x, y }) => [key, { x, y }]));
}
