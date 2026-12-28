/**
 * Where the current's dots are in 3D: on the jumper or the lead as it is
 * drawn, as far along it as the dot is along the flat one.
 */

import { DOT_SPACING, PHASE_SPAN } from '../../schematic/animate';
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

/** Where a dot is fading: the flat board's alpha under that of a dot that still flows. */
const FULL = 0.55;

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

/** Dots nearer each other than this on the screen run together: fewer are shown. In pixels of the page. */
const LEAST_GAP = 11;

/** How far apart the dots are along a wire, seen with `pixels` of the page to one unit: the flat board's spacing, or some of them. */
export function dotStep(pixels: number): number {
	let step = DOT_SPACING;
	while (step < PHASE_SPAN && step * pixels < LEAST_GAP) step *= 2;
	return step;
}

/**
 * Every dot of this frame in the scene, as `Dots` takes them: where each is, on
 * what wire and how much of it there is. They are `step` apart along the wire
 * as it is drawn, so that a wire that arches high over a short way carries as
 * many as it has room for.
 */
export function dotPlaces(scene: BoardScene, current: BoardCurrent, step = DOT_SPACING): number[] {
	let byPaths = lines.get(scene);
	if (!byPaths) lines.set(scene, (byPaths = new WeakMap()));
	let drawn = byPaths.get(current.paths);
	if (!drawn) byPaths.set(current.paths, (drawn = new Map()));
	const out: number[] = [];
	currentLegs(current, (leg, { start, way, phase, alpha }) => {
		const stretch = current.paths.stretches.get(leg.key)!;
		let line = drawn.get(stretch);
		if (line === undefined) drawn.set(stretch, (line = drawnLine(scene, stretch)));
		if (!line) return;
		const length = line.along[line.along.length - 1];
		// The leg's share of the wire: all of it, but for a jumper that has bends.
		const scale = length / stretch.total;
		const from = stretch.from * scale;
		const to = from + Math.hypot(leg.bx - leg.ax, leg.by - leg.ay) * scale;
		const first = from + ((((way * (phase - start) - from) % step) + step) % step);
		for (let at = first; at < to - 1e-6; at += step) {
			const [px, py, pz] = pointAt(line, at / length);
			// What fades on the flat board shrinks here: the dots are one opaque mesh.
			out.push(px, py, pz, line.radius, Math.min(alpha / FULL, 1));
		}
	});
	return out;
}
