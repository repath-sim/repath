/**
 * The legs of a part, bare tinned wire, and the ways over the table they are
 * bent along: what every model of a part is made with.
 */

import { rounded } from '../curve';
import { INKS } from '../inks';
import type { Piece, Quat } from '../pieces';
import { MM, type Vec3 } from '../space';

/** A leg's end in the scene: on its hole, or on the surface under an end in the air. */
export interface LegPoint {
	name: string;
	at: Vec3;
	/** Whether the end is in a hole or a socket. */
	plugged: boolean;
}

/** A part's leg, 0.6 mm wire, and how round its bends are. */
export const LEG = { radius: 0.3 * MM, sides: 7, bend: 0.8 * MM };

/** How far a leg goes into the body it holds, so the two meet with no gap. */
export const INTO = 0.4 * MM;

/** A leg through some points, its bends rounded. Closed at its ends when one of them is seen. */
export const leg = (points: readonly Vec3[], capped = false, radius = LEG.radius): Piece => ({
	shape: 'tube',
	geometry: { path: rounded(points, Math.max(LEG.bend, 1.5 * radius)), radius, sides: radius > LEG.radius ? 2 * LEG.sides : LEG.sides, ...(capped ? { capped } : {}) },
	at: { position: [0, 0, 0] },
	material: 'metal',
	colour: INKS.tin
});

export const mid = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** The way from one point to another over the table, as a unit step; along x for two at one place. */
export function along(a: Vec3, b: Vec3): { x: number; z: number; span: number } {
	const span = Math.hypot(b[0] - a[0], b[2] - a[2]);
	return span > 1e-9 ? { x: (b[0] - a[0]) / span, z: (b[2] - a[2]) / span, span } : { x: 1, z: 0, span: 0 };
}

/** A turn about the vertical that takes the x axis to a direction over the table. */
export function facing(x: number, z: number): Quat {
	const angle = Math.atan2(-z, x);
	return [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];
}
