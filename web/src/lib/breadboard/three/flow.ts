/**
 * Where the current's dots are in 3D: on the jumper or the lead as it is
 * drawn, as far along it as the dot is along the flat one.
 */

import { PHASE_SPAN } from '../../schematic/animate';
import { currentLegs, type BoardCurrent, type BoardPaths, type Stretch } from '../flow';
import type { BoardScene } from './scene';
import { MM, type Vec3 } from './space';

/** A polyline, how far along it each of its points is, and the radius of the wire drawn on it. */
interface Line {
	points: Vec3[];
	along: number[];
	radius: number;
}

const lines = new WeakMap<BoardScene, WeakMap<BoardPaths, Map<Stretch, Line | null>>>();

function lineOf(points: Vec3[], radius: number): Line {
	const along = [0];
	for (let i = 1; i < points.length; i++) {
		const [a, b] = [points[i - 1], points[i]];
		along.push(along[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
	}
	return { points, along, radius };
}

/** The path a stretch's dots go along: its jumper's wire, or the tube of its lead. */
function drawnLine(scene: BoardScene, { id, hole }: Stretch): Line | null {
	for (const item of scene.items) {
		if (item.id !== id) continue;
		for (const piece of item.pieces) {
			if (piece.shape !== 'tube') continue;
			const [x, y, z] = piece.at.position;
			const points = piece.geometry.path.map(([px, py, pz]): Vec3 => [px + x, py + y, pz + z]);
			// The first tube of a jumper is its wire.
			if (!hole) return lineOf(points, piece.geometry.radius);
			const near = ([px, , pz]: Vec3) => Math.hypot(px - hole.x, pz - hole.y) < 1.5 * MM;
			if (near(points[0])) return lineOf(points, piece.geometry.radius);
			if (near(points[points.length - 1])) return lineOf(points.reverse(), piece.geometry.radius);
		}
	}
	return null;
}

function pointAt({ points, along }: Line, fraction: number): Vec3 {
	const s = Math.min(Math.max(fraction, 0), 1) * along[along.length - 1];
	let i = 1;
	while (i < along.length - 1 && along[i] < s) i++;
	const [a, b] = [points[i - 1], points[i]];
	const t = along[i] > along[i - 1] ? (s - along[i - 1]) / (along[i] - along[i - 1]) : 0;
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * How far apart the dots are along a wire, in scene units: every second one of
 * the flat board's, which leaves room for their tails and for the wire's own
 * colour between them.
 */
export const DOT_STEP = PHASE_SPAN / 2;
/** Nearer each other than this on the screen they run together: every fourth is shown. In pixels of the page. */
const LEAST_GAP = 15;

/** How far apart they are seen with `pixels` of the page to one unit. */
export const dotStep = (pixels: number): number => (DOT_STEP * pixels < LEAST_GAP ? PHASE_SPAN : DOT_STEP);

/** A wire shorter than this has its dots nearer together: a jumper to the next row shows little of its wire between its sleeves. */
const SHORT = 3 * DOT_STEP;

/** How long a tail is: this part of the way to the next dot, and so much of it more for the strongest. No longer than bends with a tight arch. */
const TAIL = { part: 0.6, more: 0.15, most: 40 };

/**
 * Every dot of this frame in the scene, as `Dots` takes them: where its head
 * and its tail are, on what wire, how strong and how much of it there is. They
 * are `step` apart along the wire as it is drawn, so that a wire that arches
 * high over a short way carries as many as it has room for, and nearer on a
 * short wire.
 */
export function dotPlaces(scene: BoardScene, current: BoardCurrent, step = DOT_STEP): number[] {
	let byPaths = lines.get(scene);
	if (!byPaths) lines.set(scene, (byPaths = new WeakMap()));
	let drawn = byPaths.get(current.paths);
	if (!drawn) byPaths.set(current.paths, (drawn = new Map()));
	const out: number[] = [];
	currentLegs(current, (leg, { start, way, phase, strength, shown, heading }) => {
		const stretch = current.paths.stretches.get(leg.key)!;
		let line = drawn.get(stretch);
		if (line === undefined) drawn.set(stretch, (line = drawnLine(scene, stretch)));
		if (!line) return;
		const length = line.along[line.along.length - 1];
		// The leg's share of the wire: all of it, but for a jumper that has bends.
		const scale = length / stretch.total;
		const from = stretch.from * scale;
		const to = from + Math.hypot(leg.bx - leg.ax, leg.by - leg.ay) * scale;
		// One more to a span of the phase than on a long wire: only a whole number of them goes on where the phase starts again.
		const apart = length < SHORT ? PHASE_SPAN / (PHASE_SPAN / step + 1) : step;
		const tail = heading * Math.min(apart * (TAIL.part + TAIL.more * strength), TAIL.most);
		const first = from + ((((way * (phase - start) - from) % apart) + apart) % apart);
		for (let at = first; at < to - 1e-6; at += apart) {
			for (const back of [0, tail / 2, tail]) out.push(...pointAt(line, (at - back) / length));
			// A bare lead ends in the open: a dot comes and goes there over its own size.
			const near = Math.min(at, length - at) / (2 * line.radius);
			out.push(line.radius, strength, shown * Math.min(near, 1));
		}
	});
	return out;
}
