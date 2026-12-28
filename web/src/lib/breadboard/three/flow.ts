/**
 * Where the current's dots are in 3D: on the jumper or the lead as it is
 * drawn, as far along it as the dot is along the flat one.
 */

import { currentDots, type BoardCurrent, type BoardPaths, type Stretch } from '../flow';
import type { BoardScene } from './scene';
import { JUMPER_RADIUS } from './models/jumper';
import { MM, type Vec3 } from './space';

/** A polyline and how far along it each of its points is. */
interface Line {
	points: Vec3[];
	along: number[];
}

const lines = new WeakMap<BoardScene, WeakMap<BoardPaths, Map<Stretch, Line | null>>>();

function lineOf(points: Vec3[]): Line {
	const along = [0];
	for (let i = 1; i < points.length; i++) {
		const [a, b] = [points[i - 1], points[i]];
		along.push(along[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
	}
	return { points, along };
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
			if (!hole) return lineOf(points);
			const near = ([px, , pz]: Vec3) => Math.hypot(px - hole.x, pz - hole.y) < 1.5 * MM;
			if (near(points[0])) return lineOf(points);
			if (near(points[points.length - 1])) return lineOf(points.reverse());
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

/** Every dot of this frame in the scene: x, y, z and its radius, one after another. */
export function dotPlaces(scene: BoardScene, current: BoardCurrent): number[] {
	let byPaths = lines.get(scene);
	if (!byPaths) lines.set(scene, (byPaths = new WeakMap()));
	let drawn = byPaths.get(current.paths);
	if (!drawn) byPaths.set(current.paths, (drawn = new Map()));
	const out: number[] = [];
	currentDots(current, (x, y, radius, alpha, leg) => {
		const stretch = current.paths.stretches.get(leg.key)!;
		let line = drawn.get(stretch);
		if (line === undefined) drawn.set(stretch, (line = drawnLine(scene, stretch)));
		if (!line) return;
		const [px, py, pz] = pointAt(line, (stretch.from + Math.hypot(x - leg.ax, y - leg.ay)) / stretch.total);
		// A little proud of the wire it is on, or it would be inside it.
		// The dots are one opaque mesh: what fades on the flat board shrinks here.
		out.push(px, py, pz, (stretch.hole ? 0.2 * MM + radius : JUMPER_RADIUS + radius * 0.4) * Math.sqrt(alpha));
	});
	return out;
}
