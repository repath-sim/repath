/**
 * The flags with the names of the probes. Probes are often in holes side by
 * side, as on the pins of a chip, so flags that would cover each other are
 * stacked one above the other.
 */

import type { Rect } from '../canvas/geometry';
import type { Instance, Point } from '../schematic/model';

export const probeName = (instance: Instance): string => String(instance.params.label ?? '').trim() || instance.name;

/** How big a probe's flag is, in table units. */
export const flagSize = (name: string) => ({ w: 5.6 * name.length + 8, h: 12 });

/** Where a probe's flag is, for its hole, `row` flags up; `grow` keeps it readable from far out. */
export function probeFlag(name: string, at: Point, grow = 1, row = 0) {
	const { w, h } = flagSize(name);
	return { x: at.x + 6 * grow, y: at.y - (4 + h + row * (h + 1)) * grow, w: w * grow, h: h * grow };
}

const covers = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** How many flags up each probe's flag stands for none to cover another. */
export function flagRows(probes: ReadonlyArray<{ id: string; name: string; at: Point }>, grow = 1): Map<string, number> {
	const rows = new Map<string, number>();
	const placed: ReturnType<typeof probeFlag>[] = [];
	for (const { id, name, at } of [...probes].sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x)) {
		let row = 0;
		let flag = probeFlag(name, at, grow);
		while (placed.some((other) => covers(flag, other))) flag = probeFlag(name, at, grow, ++row);
		placed.push(flag);
		rows.set(id, row);
	}
	return rows;
}

/** How far a flag in 3D leans back from lying flat, in radians: about square to the first camera, and still read from the top and from low. */
export const PLATE_LEAN = 0.7;

/** How a probe's flag stands in 3D: how many flags up it is, and how much larger than the smallest. */
export interface Plate {
	row: number;
	grow: number;
}

/** With room round it a flag is this much larger: its name is read from the first camera in a narrow window. */
const ROOMY = 1.5;

/** How large a plate is, for its name, and how large its letters are, in scene units. */
export const plateSize = (name: string, grow = 1) => ({ w: (9.6 * name.length + 16) * grow, h: 21 * grow });
export const PLATE_LETTERS = 16;

/**
 * A probe's flag in 3D as it is seen from square in front of it: down is down
 * the plate. It starts over its hole, and goes up a plate a row.
 */
export function probePlate(name: string, at: Point, { row, grow }: Plate): Rect {
	const { w, h } = plateSize(name, grow);
	return { x: at.x - 4, y: at.y * Math.cos(PLATE_LEAN) - h - row * (h + 2), w, h };
}

/** How each probe's flag stands in 3D, for none to cover another from in front: large where it is clear of all the rest. */
export function plateRows(probes: ReadonlyArray<{ id: string; name: string; at: Point }>): Map<string, Plate> {
	const plates = new Map<string, Plate>();
	const placed: Rect[] = [];
	const put = (id: string, plate: Plate, rect: Rect) => {
		plates.set(id, plate);
		placed.push(rect);
	};
	const large = probes.map((probe) => ({ ...probe, rect: probePlate(probe.name, probe.at, { row: 0, grow: ROOMY }) }));
	const near = large.filter((one) => {
		if (large.some((other) => other !== one && covers(one.rect, other.rect))) return true;
		put(one.id, { row: 0, grow: ROOMY }, one.rect);
		return false;
	});
	for (const { id, name, at } of near.sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x)) {
		const plate = { row: 0, grow: 1 };
		let rect = probePlate(name, at, plate);
		while (placed.some((other) => covers(rect, other))) {
			plate.row++;
			rect = probePlate(name, at, plate);
		}
		put(id, plate, rect);
	}
	return plates;
}
