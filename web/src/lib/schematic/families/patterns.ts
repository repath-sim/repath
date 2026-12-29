/**
 * The digital pattern generator: eight lines and their clock, stepping through
 * the bytes set on it, at the levels of a logic family.
 *
 * Its features are a Digilent Analog Discovery 3's pattern generator: custom
 * patterns, run once or repeated, started by an edge. That one has 16 lines at
 * 3.3 V, up to 125 MS/s and 32,768 samples a line.
 *
 * Fetched when a drawing has one: it registers itself in `part-code.ts`.
 */

import '$lib/breadboard/shapes/adapters';
import type { Painter } from '$lib/canvas';
import { later, t } from '$lib/i18n';
import { formatWithUnit } from '$lib/units';
import { PATTERN_KIND, PATTERN_LEGS, PATTERN_SCREEN } from '../instruments';
import { LOGIC_FAMILIES, logicFamily } from '../logic';
import { analog, digitalIn, digitalOut, registerPart, type Instance } from '../model';
import { lone, type Netlisting } from '../netlist';
import { registerNetlist, registerScreen } from '../part-code';
import { DATA_LEGS, MOST_STEPS, parseSteps } from '../pattern-steps';
import { path, rectShape, registerSymbol, type SymbolGeometry } from '../symbols';

function pattern(part: Netlisting): void {
	const { instance, name, connectivity, devices, drives, warnings, analogOf, digitalOf } = part;
	const { steps, bad, over } = parseSteps(String(instance.params.pattern ?? ''));
	if (bad !== null) warnings.push(later('{name}: “{text}” is not a byte in hex. The pattern stops before it.', { name, text: bad }));
	if (over) warnings.push(later('{name}: only the first {most} steps are played.', { name, most: MOST_STEPS }));

	const data = DATA_LEGS.map((leg) => digitalOf(instance, leg));
	const clock = digitalOf(instance, 'CLK');
	const levels = String(instance.params.levels);
	if (levels !== 'drawing') {
		for (const net of [...data, clock]) drives.set(net, logicFamily(levels));
	}

	// Its lines are from 0 V whatever its lead is on.
	if (!lone(connectivity, instance, 'GND') && analogOf(instance, 'GND') !== 'gnd') {
		warnings.push(later('{name}: GND is not on 0 V. Its lines are measured from 0 V.', { name }));
	}

	const trigger = String(instance.params.trigger);
	if (trigger !== 'none' && lone(connectivity, instance, 'TRG')) {
		warnings.push(later('{name}: TRG is not connected, so the pattern does not start.', { name }));
	}
	devices.push({
		type: 'pattern',
		name,
		data,
		clock,
		trigger: trigger === 'none' ? null : digitalOf(instance, 'TRG'),
		falling: trigger === 'falling',
		rate: Number(instance.params.rate),
		steps,
		once: instance.params.mode === 'once'
	});
}

// -- the glass -------------------------------------------------------------------

const GLASS = '#08140f';
const GREEN = '#63e6a5';
/** The steps the glass has room for. */
const SHOWN = 16;

/** The first steps of each line, D0 on top, over the rate they are played at. */
registerScreen(PATTERN_KIND, (painter: Painter, instance: Instance) => {
	const { x, y, w, h } = PATTERN_SCREEN;
	painter.rect(PATTERN_SCREEN, { color: GLASS });
	const { steps } = parseSteps(String(instance.params.pattern ?? ''));
	const shown = steps.slice(0, SHOWN);
	const wide = (w - 6) / SHOWN;
	const lane = (h - 12) / DATA_LEGS.length;
	DATA_LEGS.forEach((_, bit) => {
		const top = y + 2 + bit * lane;
		shown.forEach((step, k) => {
			const high = (step >> bit) & 1;
			const at = top + (high ? 0.5 : lane - 1.5);
			painter.rect({ x: x + 3 + k * wide, y: at, w: wide, h: 0.8 }, { color: GREEN });
			// The edge from the step before.
			if (k > 0 && ((shown[k - 1] >> bit) & 1) !== high) painter.rect({ x: x + 3 + k * wide - 0.4, y: top + 0.5, w: 0.8, h: lane - 1.2 }, { color: GREEN });
		});
	});
	const count = `${steps.length} · ${instance.params.mode === 'once' ? t('Once') : t('Loop')}`;
	const line = { size: 5, color: GREEN, family: 'ui-monospace, Consolas, monospace', weight: '600', align: 'left' as const };
	painter.print(formatWithUnit(Number(instance.params.rate), 'Hz'), { x: x + 3, y: y + h - 3 }, line, w / 2 - 3);
	painter.print(count, { x: x + w - 3, y: y + h - 3 }, { ...line, align: 'right' }, w / 2 - 3);
});

registerNetlist(PATTERN_KIND, pattern);

/** The pattern generator: a case with its glass, the lines and the clock down one side and the trigger on the other. */
function patternSymbol(): SymbolGeometry {
	const rows = PATTERN_LEGS.slice(0, 9).map((leg, i) => ({ leg, y: -80 + 20 * i }));
	return {
		shapes: [
			rectShape({ x: -50, y: -90, w: 100, h: 180 }),
			rectShape(PATTERN_SCREEN),
			...rows.map(({ y }) => path(`M50 ${y} H60`)),
			path('M-60 60 H-50'),
			path('M-60 80 H-50')
		],
		labels: [
			...rows.map(({ leg, y }) => ({ x: 46, y, text: leg as string, size: 7, anchor: 'end' as const, fine: true })),
			{ x: -46, y: 60, text: 'TRG', size: 7, anchor: 'start' as const, fine: true },
			{ x: -46, y: 80, text: 'GND', size: 7, anchor: 'start' as const, fine: true }
		]
	};
}

registerPart({
	kind: PATTERN_KIND,
	box: { x: -60, y: -90, w: 120, h: 180 },
	pins: [
		...PATTERN_LEGS.slice(0, 9).map((leg, i) => digitalOut(leg, 60, -80 + 20 * i)),
		digitalIn('TRG', -60, 60),
		analog('GND', -60, 80)
	],
	params: [
		{ key: 'rate', label: 'Step rate', unit: 'Hz', default: 1e3, min: 1e-3, max: 125e6 },
		{
			key: 'mode',
			label: 'Play',
			unit: '',
			default: 'loop',
			choices: [
				{ value: 'loop', label: 'Loop' },
				{ value: 'once', label: 'Once' }
			]
		},
		{
			key: 'trigger',
			label: 'Trigger',
			unit: '',
			default: 'none',
			choices: [
				{ value: 'none', label: 'None' },
				{ value: 'rising', label: 'Rising edge on TRG' },
				{ value: 'falling', label: 'Falling edge on TRG' }
			]
		},
		{
			key: 'levels',
			label: 'Levels',
			unit: '',
			default: 'drawing',
			choices: [{ value: 'drawing', label: 'As the drawing' }, ...LOGIC_FAMILIES.map(({ value, label }) => ({ value, label }))]
		},
		// A byte for each step, in hex: the pattern has an editor of its own.
		{ key: 'pattern', label: 'Pattern', unit: '', default: '00 01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F', own: true }
	]
});

registerSymbol(PATTERN_KIND, patternSymbol);
