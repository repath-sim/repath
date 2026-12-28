/**
 * The flags with the names of the probes. Probes are often in holes side by
 * side, as on the pins of a chip, so flags that would cover each other are
 * stacked one above the other.
 */

import type { Instance, Point } from '../schematic/model';

export const probeName = (instance: Instance): string => String(instance.params.label ?? '').trim() || instance.name;

/** How big a probe's flag is, in table units. */
export const flagSize = (name: string) => ({ w: 5.6 * name.length + 8, h: 12 });

/** Where a probe's flag is, for its hole, `row` flags up; `grow` keeps it readable from far out. */
export function probeFlag(name: string, at: Point, grow = 1, row = 0) {
	const { w, h } = flagSize(name);
	return { x: at.x + 6 * grow, y: at.y - (4 + h + row * (h + 1)) * grow, w: w * grow, h: h * grow };
}

/**
 * A probe's flag in 3D, seen from above: a plate over its hole, bigger than the
 * flat flag, and `row` plates further back.
 */
export function probePlate(name: string, at: Point, grow = 1, row = 0) {
	const size = flagSize(name);
	const [w, h] = [1.4 * size.w * grow, 1.4 * size.h * grow];
	return { x: at.x - 4 * grow, y: at.y - h / 2 - row * (h + 2 * grow), w, h };
}

/** How many flags up each probe's flag stands for none to cover another. */
export function flagRows(probes: ReadonlyArray<{ id: string; name: string; at: Point }>, grow = 1, flagOf = probeFlag): Map<string, number> {
	const rows = new Map<string, number>();
	const placed: ReturnType<typeof probeFlag>[] = [];
	for (const { id, name, at } of [...probes].sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x)) {
		let row = 0;
		let flag = flagOf(name, at, grow);
		while (placed.some((o) => flag.x < o.x + o.w && o.x < flag.x + flag.w && flag.y < o.y + o.h && o.y < flag.y + flag.h)) {
			flag = flagOf(name, at, grow, ++row);
		}
		placed.push(flag);
		rows.set(id, row);
	}
	return rows;
}
