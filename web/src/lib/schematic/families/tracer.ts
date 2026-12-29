/**
 * The curve tracer's glass, and where its curves fall on a plot. What traces
 * them is `$lib/tracer`; in a run it is three open leads and adds nothing.
 *
 * Fetched when a drawing has one: it registers itself in `part-code.ts`.
 */

import type { Painter, Rect } from '$lib/canvas';
import { formatWithUnit } from '$lib/units';
import type { Family } from '$lib/tracer';
import { TRACER_KIND, TRACER_SCREEN } from '../instruments';
import type { Instance } from '../model';
import { registerNetlist, registerScreen } from '../part-code';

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

const GLASS = '#08140f';
const GREEN = '#63e6a5';
const GRID = '#1d3b2e';

registerScreen(TRACER_KIND, (painter: Painter, instance: Instance, reading) => {
	const { x, y, w, h } = TRACER_SCREEN;
	painter.rect(TRACER_SCREEN, { color: GLASS });
	const plot = { x: x + 3, y: y + 3, w: w - 6, h: h - 12 };
	for (let k = 0; k <= 4; k++) {
		const at = plot.x + (k * plot.w) / 4;
		const up = plot.y + (k * plot.h) / 4;
		painter.line({ x: at, y: plot.y }, { x: at, y: plot.y + plot.h }, { color: GRID, width: 0.4 });
		painter.line({ x: plot.x, y: up }, { x: plot.x + plot.w, y: up }, { color: GRID, width: 0.4 });
	}
	const line = { size: 5, color: GREEN, family: 'ui-monospace, Consolas, monospace', weight: '600', align: 'left' as const };
	const foot = y + h - 4;
	const family = reading?.mode === 'curves' && 'curves' in reading.traced ? reading.traced : null;
	if (!family) {
		painter.print(String(instance.params.device ?? 'npn').toUpperCase(), { x: x + 3, y: foot }, line, w - 6);
		return;
	}
	const { lines, volts, amps } = curvePlot(family, plot);
	for (const points of lines) painter.polyline(points, { color: GREEN, width: 0.7 });
	painter.print(formatWithUnit(amps, 'A'), { x: x + 3, y: foot }, line, w / 2 - 3);
	painter.print(formatWithUnit(volts, 'V'), { x: x + w - 3, y: foot }, { ...line, align: 'right' }, w / 2 - 3);
});

registerNetlist(TRACER_KIND, () => {});
