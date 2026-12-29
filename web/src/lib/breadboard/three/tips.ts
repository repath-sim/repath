/**
 * Which plugs lean over: those in the header along the near edge of a module,
 * whose wire goes on over that edge. Upright they stand between the reader and
 * the module's face. A plug whose wire goes along the header stays upright: its
 * wire would only have to go higher to be clear of the plugs beside it.
 */

import type { Instance, Point } from '../../schematic/model';
import type { LegEnd } from '../lower';
import { lookOf, moduleOf } from '../modules';
import type { Table } from '../table';
import { inJack, type Vec3 } from './space';

const NEARER: Point = { x: 0, y: 1 };

/** Which way the plug at an end leans over, its wire's other end at `far`; undefined for one that stands upright. */
export function tipOf(table: Table, instances: ReadonlyMap<string, Instance>, end: LegEnd, at: Vec3, far: Vec3): Point | undefined {
	const holder = 'on' in end ? instances.get(end.on) : undefined;
	const pins = holder && !inJack(table, end) ? moduleOf(lookOf(holder))?.pins : undefined;
	const pin = pins && 'on' in end ? pins[end.hole] : undefined;
	if (!pins || !pin || pin.y <= 0) return undefined;
	const rows = Object.values(pins).map(({ y }) => y);
	// In a row along the near edge, and not the last of a column down one side.
	const near = pin.y === Math.max(...rows) && rows.filter((y) => y === pin.y).length > 1;
	return near && far[2] - at[2] > Math.abs(far[0] - at[0]) ? NEARER : undefined;
}
