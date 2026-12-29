/**
 * The curve tracer's own code: see `../part-code.ts`. What traces its curves is
 * `$lib/tracer`; in a run it is three open leads and adds nothing.
 *
 * Fetched when a drawing has one: it registers itself in `part-code.ts`.
 */

import '$lib/breadboard/shapes/adapters';
import type { Painter } from '$lib/canvas';
import { curvePlot } from '$lib/curve-plot';
import { formatWithUnit } from '$lib/units';
import { TRACER_BASE_AMPS, TRACER_CURVES, TRACER_KIND, TRACER_LEGS, TRACER_SCREEN, TRACER_VOLTS } from '../instruments';
import { analog, registerPart, type Instance } from '../model';
import { registerNetlist, registerScreen } from '../part-code';
import { readoutSymbol } from '../readout-symbol';
import { registerSymbol } from '../symbols';

const GLASS = '#08140f';
const GREEN = '#63e6a5';
const GRID = '#1d3b2e';

registerScreen(TRACER_KIND, (painter: Painter, instance: Instance, reading) => {
	const { x, y, w, h } = TRACER_SCREEN;
	painter.rect(TRACER_SCREEN, { color: GLASS });
	const plot = { x: x + 3, y: y + 3, w: w - 6, h: h - 12 };
	// A stroke is told its width in pixels: as much wider as the glass is larger, and never finer than on the sheet.
	const larger = Math.max(1, painter.viewport.scale);
	for (let k = 0; k <= 4; k++) {
		const at = plot.x + (k * plot.w) / 4;
		const up = plot.y + (k * plot.h) / 4;
		painter.line({ x: at, y: plot.y }, { x: at, y: plot.y + plot.h }, { color: GRID, width: 0.4 * larger });
		painter.line({ x: plot.x, y: up }, { x: plot.x + plot.w, y: up }, { color: GRID, width: 0.4 * larger });
	}
	const line = { size: 5, color: GREEN, family: 'ui-monospace, Consolas, monospace', weight: '600', align: 'left' as const };
	const foot = y + h - 4;
	const family = reading?.mode === 'curves' && 'curves' in reading.traced ? reading.traced : null;
	if (!family) {
		painter.print(String(instance.params.device ?? 'npn').toUpperCase(), { x: x + 3, y: foot }, line, w - 6);
		return;
	}
	const { lines, volts, amps } = curvePlot(family, plot);
	for (const points of lines) painter.polyline(points, { color: GREEN, width: 0.7 * larger });
	painter.print(formatWithUnit(amps, 'A'), { x: x + 3, y: foot }, line, w / 2 - 3);
	painter.print(formatWithUnit(volts, 'V'), { x: x + w - 3, y: foot }, { ...line, align: 'right' }, w / 2 - 3);
});

registerNetlist(TRACER_KIND, () => {});

registerPart({
	kind: TRACER_KIND,
	box: { x: -40, y: -50, w: 80, h: 100 },
	pins: TRACER_LEGS.map((leg, i) => analog(leg, (i - 1) * 20, 50)),
	params: [
		{
			key: 'device',
			label: 'Device',
			unit: '',
			default: 'npn',
			choices: [
				{ value: 'npn', label: 'NPN transistor' },
				{ value: 'pnp', label: 'PNP transistor' },
				{ value: 'nfet', label: 'N-channel FET' },
				{ value: 'pfet', label: 'P-channel FET' },
				{ value: 'diode', label: 'Diode' }
			]
		},
		{ key: 'volts', label: 'Sweep to', unit: 'V', default: 10, min: 0.5, max: TRACER_VOLTS },
		{ key: 'base_step', label: 'Base step', unit: 'A', default: 20e-6, min: 1e-7, max: TRACER_BASE_AMPS, visibleWhen: { key: 'device', values: ['npn', 'pnp'] } },
		{ key: 'gate_start', label: 'First gate voltage', unit: 'V', default: 2, min: -10, max: 10, visibleWhen: { key: 'device', values: ['nfet', 'pfet'] } },
		{ key: 'gate_step', label: 'Gate step', unit: 'V', default: 0.5, min: 0.05, max: 5, visibleWhen: { key: 'device', values: ['nfet', 'pfet'] } },
		{ key: 'curves', label: 'Curves', unit: '', default: 5, plain: true, min: 1, max: TRACER_CURVES, visibleWhen: { key: 'device', values: ['npn', 'pnp', 'nfet', 'pfet'] } }
	]
});

registerSymbol(TRACER_KIND, () => readoutSymbol(TRACER_SCREEN, TRACER_LEGS, TRACER_LEGS, -50));
