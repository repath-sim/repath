/**
 * The flag with a probe's name in 3D: how large it is, and where it stands. A
 * probe is clipped where the parts and the jumpers are, so its flag is put
 * last, over all that: on the side of its stem, and as far up, where it goes
 * through nothing and its name is read.
 */

import type { Rect } from '../../canvas/geometry';
import type { Point } from '../../schematic/model';
import { PRESET_TILT } from './camera';
import type { Obstacle, Obstacles } from './route';
import { MM, type Vec3 } from './space';

/** How far a flag leans back from lying flat, in radians: about square to the first camera, and still read from the top and from low. */
export const PLATE_LEAN = 0.7;
const [SIN, COS] = [Math.sin(PLATE_LEAN), Math.cos(PLATE_LEAN)];

/** How high over its hole a flag's stem starts, in the plunger of the probe, and how high its foot is, just over it. */
const START = 9.7 * MM;
const FOOT = 11 * MM;

/** How thick a flag's stem is from its middle. */
export const STEM = 0.28 * MM;
/** How far behind the flags under it the stem of one higher up goes. */
const CLEAR = 1.2 * MM;

/** How a probe's flag stands. */
export interface Plate {
	/** To the left of its stem, not to the right. */
	left: boolean;
	/** How many flags up it is, along the lean of the ones under it. */
	row: number;
	/** How much longer its stem is, straight up. */
	lift: number;
	/** How far its stem steps to the side, across and down the board, before it goes up. */
	aside: Point;
	/** How much larger than the smallest. */
	grow: number;
}

export const PLAIN_PLATE: Plate = { left: false, row: 0, lift: 0, aside: { x: 0, y: 0 }, grow: 1 };

/** With room round it a flag is this much larger: its name is read from the first camera in a narrow window. */
const ROOMY = 1.5;

/** How large a flag is, for its name, and how large its letters are, in scene units. */
export const plateSize = (name: string, grow = 1) => ({ w: (9.6 * name.length + 16) * grow, h: 21 * grow });
export const PLATE_LETTERS = 16;

/** How far past its stem a flag starts. */
const PAST = 4;

/** Where a flag stands, for the hole its probe is in. */
export interface Standing {
	/** The flag as it is seen from square in front of it: down is down the flag. */
	face: Rect;
	/** The same, with how high it stands in it: two flags with room between these cover nothing of each other. */
	seen: Rect;
	/** Its stem: out of the plunger, up, and up the back of the flag, behind those under it. */
	stem: Vec3[];
	/** A point so far across and down that face, and so far off its back, in the scene. */
	place(across: number, down: number, off?: number): Vec3;
}

export function standing(name: string, hole: Vec3, { left, row, lift, aside, grow }: Plate): Standing {
	const { w, h } = plateSize(name, grow);
	const [x, y, z] = [hole[0] + aside.x, hole[1], hole[2] + aside.y];
	const foot = y + FOOT + lift;
	const face = { x: left ? x + PAST - w : x - PAST, y: z * COS - h - row * (h + 2), w, h };
	const place = (across: number, down: number, off = 0): Vec3 => {
		const rise = z * COS - down;
		return [across, foot + rise * SIN - off * COS, z - rise * COS - off * SIN];
	};
	// Clear of the flags under it until it is at its own.
	const behind = row > 0 ? [place(x, z * COS, CLEAR), place(x, face.y + h, CLEAR)] : [place(x, z * COS, STEM)];
	const step: Vec3[] = lift > 0 || aside.x !== 0 || aside.y !== 0 ? [[x, y + FOOT, z]] : [];
	return {
		face,
		seen: { ...face, y: face.y - foot * SIN },
		stem: [[hole[0], y + START, hole[2]], ...step, ...behind, place(x, face.y + 0.3 * h, STEM)],
		place
	};
}

const covers = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The air left round a flag, and round its stem, which has to go between the wires of two pins side by side. */
const AIR = 0.6 * MM;
const STEM_AIR = 0.15 * MM;

/** At how many of the places along a flag and its stem it goes through what is over the board, or is too near it. */
function touching({ face, stem, place }: Standing, id: string, over: Obstacles): number {
	const across = Math.ceil(face.w / (1.2 * MM));
	const down = Math.ceil(face.h / (1.2 * MM));
	let met = 0;
	const ask = ([x, y, z]: Vec3, air: number) => {
		if (over.meets(x, z, air, y - air, y + air, id)) met++;
	};
	for (let i = 0; i <= across; i++) for (let j = 0; j <= down; j++) ask(place(face.x + (face.w * i) / across, face.y + (face.h * j) / down), AIR);
	// Its stem, from its foot: what is lower is in the probe's own clip, or steps out of it.
	for (let i = stem.length - 2; i > 0; i--) {
		const [a, b] = [stem[i], stem[i + 1]];
		const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / MM);
		const part = (n: 0 | 1 | 2, k: number) => a[n] + ((b[n] - a[n]) * k) / steps;
		for (let k = 0; k <= steps; k++) ask([part(0, k), part(1, k), part(2, k)], STEM + STEM_AIR);
	}
	return met;
}

/** A flag and its stem as obstacles: the flag in strips across it, as it leans. */
function inTheWay({ face, stem, place }: Standing, owner: string): Obstacle[] {
	const bar = (a: Vec3, b: Vec3, radius: number): Obstacle => ({ owner, x0: a[0], z0: a[2], x1: b[0], z1: b[2], radius, bottom: Math.min(a[1], b[1]) - radius, top: Math.max(a[1], b[1]) + radius });
	const strips = Math.ceil(face.h / MM);
	const half = face.h / strips / 2;
	return [
		...stem.slice(1).map((to, i) => bar(stem[i], to, STEM)),
		...Array.from({ length: strips }, (_, i) => {
			const down = face.y + (2 * i + 1) * half;
			return bar(place(face.x + half, down), place(face.x + face.w - half, down), half);
		})
	];
}

/** How far toward the eye a flag is looked past, and in what steps: under the thickness of a wire. */
const LOOK = { far: 45 * MM, step: 1.1 * MM };

/** How much each view a board has a button for counts when a name is hidden in it. */
const VIEWS = [
	{ tilt: PRESET_TILT.angle, weight: 3 },
	{ tilt: PRESET_TILT.top, weight: 1 },
	{ tilt: PRESET_TILT.low, weight: 0.5 }
].map(({ tilt, weight }) => ({ up: Math.cos(tilt), near: Math.sin(tilt), weight }));

/** How much of a name is behind something, over the views. */
function hidden({ face, place }: Standing, id: string, over: Obstacles): number {
	const across = Math.ceil(face.w / (2 * MM));
	let sum = 0;
	for (const { up, near, weight } of VIEWS) {
		let behind = 0;
		for (let i = 0; i < across; i++) {
			for (const j of [0.3, 0.7]) {
				const [x, y, z] = place(face.x + (face.w * (i + 0.5)) / across, face.y + face.h * j);
				if (near === 0) {
					if (over.meets(x, z, 0, y, Infinity, id)) behind++;
					continue;
				}
				for (let far = LOOK.step; far < LOOK.far; far += LOOK.step) {
					const high = y + far * up;
					if (!over.meets(x, z + far * near, 0, high - LOOK.step / 2, high + LOOK.step / 2, id)) continue;
					behind++;
					break;
				}
			}
		}
		sum += (weight * behind) / (2 * across);
	}
	return sum;
}

/** How much longer a stem can be made, and what each way to stand costs, against a name that is wholly hidden in a view. */
const LIFTS = [0, 4.5, 9, 13.5, 18].map((n) => n * MM);
/** Half way to the next hole across; down the board, so far that the whole flag is in front of a row of wires; or up it, behind them. */
const ASIDE: readonly Point[] = [
	{ x: 0, y: 0 },
	...[1.27 * MM, -1.27 * MM].map((x) => ({ x, y: 0 })),
	...[3.7 * MM, -2.2 * MM].map((y) => ({ x: 0, y }))
];
const COST = { small: 0.6, left: 0.1, aside: 0.12, row: 0.25, lift: 0.12, through: 10 };

/** A probe that has a flag, with the hole it is in. */
export interface Flagged {
	id: string;
	name: string;
	at: Vec3;
}

/** The ways a flag can stand, the plainest first. */
function ways(roomy: boolean, rows: number): Array<{ plate: Plate; cost: number }> {
	const out: Array<{ plate: Plate; cost: number }> = [];
	for (const grow of roomy ? [ROOMY, 1] : [1]) {
		for (const left of [false, true]) {
			for (let row = 0; row <= rows; row++) {
				LIFTS.forEach((lift, i) => {
					ASIDE.forEach((aside, k) => {
						const cost = (roomy && grow === 1 ? COST.small : 0) + (left ? COST.left : 0) + (k > 0 ? COST.aside : 0) + row * COST.row + i * COST.lift;
						out.push({ plate: { left, row, lift, aside, grow }, cost });
					});
				});
			}
		}
	}
	return out.sort((a, b) => a.cost - b.cost);
}

/**
 * How each probe's flag stands over what is on the board, which it is added
 * to. No two cover each other from in front. Those side by side are all of
 * the smaller size.
 */
export function standPlates(probes: readonly Flagged[], over: Obstacles): Map<string, Plate> {
	const plates = new Map<string, Plate>();
	const placed: Rect[] = [];
	const large = new Map(probes.map(({ id, name, at }) => [id, standing(name, at, { ...PLAIN_PLATE, grow: ROOMY }).seen]));
	const roomy = (id: string) => [...large].every(([other, rect]) => other === id || !covers(rect, large.get(id)!));
	const sized = probes.map((probe) => ({ ...probe, roomy: roomy(probe.id) }));
	// Those with room first, then from the back of the board to its front.
	for (const { id, name, at, roomy } of sized.sort((a, b) => Number(b.roomy) - Number(a.roomy) || a.at[2] - b.at[2] || a.at[0] - b.at[0])) {
		let best = { plate: PLAIN_PLATE, cost: Infinity };
		for (const { plate, cost } of ways(roomy, probes.length)) {
			if (cost >= best.cost) break;
			const stand = standing(name, at, plate);
			if (placed.some((other) => covers(stand.seen, other))) continue;
			let all = cost + COST.through * touching(stand, id, over);
			if (all < best.cost) all += hidden(stand, id, over);
			if (all < best.cost) best = { plate, cost: all };
		}
		plates.set(id, best.plate);
		const stand = standing(name, at, best.plate);
		placed.push(stand.seen);
		over.add(inTheWay(stand, id));
	}
	return plates;
}
