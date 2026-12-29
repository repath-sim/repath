/**
 * Where a curve tracer's curves fall on a plot, for its glass and its panel.
 */

import type { Rect } from './canvas';
import type { Family } from './tracer';

export interface CurvePlot {
	/** Each curve's points across `rect`, sizes from its lower left corner: a PNP's are drawn as an NPN's. */
	lines: Array<Array<{ x: number; y: number }>>;
	/** The ends of the axes, signed as the part has them. */
	volts: number;
	amps: number;
}

export function curvePlot({ curves }: Family, rect: Rect): CurvePlot {
	const furthest = (all: number[]) => all.reduce((most, value) => (Math.abs(value) > Math.abs(most) ? value : most), 0);
	const volts = furthest(curves.flatMap((curve) => curve.v));
	const amps = furthest(curves.flatMap((curve) => curve.i));
	const across = (value: number, end: number) => (end === 0 ? 0 : Math.max(value / end, 0));
	const lines = curves.map((curve) =>
		curve.v.map((v, k) => ({ x: rect.x + rect.w * across(v, volts), y: rect.y + rect.h * (1 - across(curve.i[k], amps)) }))
	);
	return { lines, volts, amps };
}
