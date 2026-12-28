/**
 * What an instrument's glass says, painted in its symbol's own frame: by the
 * drawing at rest, by the live layer with a reading, and by both views of a
 * breadboard.
 */

import type { Painter } from '$lib/canvas';
import { tr } from '$lib/i18n';
import { formatWithUnit } from '$lib/units';
import { onRange, supplyText, type InstrumentReading, type MeterReading, type SupplyReading } from '../meter';
import {
	GENERATOR_KIND,
	GENERATOR_SCREEN,
	GENERATOR_WAVES,
	METER_KIND,
	METER_SCREEN,
	SUPPLY_KIND,
	generatorSettings,
	meterJack,
	meterMode,
	supplySettings,
	type GeneratorWave
} from './instruments';
import type { Instance } from './model';
import { onScreen } from './screen';

const MONO = 'ui-monospace, Consolas, monospace';
/** A meter's grey-green glass and its black segments; a generator's dark one. */
const PAPER = '#b9c7a9';
const BLACK = '#151c14';
const DARK = '#08140f';
const GREEN = '#63e6a5';

/** One period of each wave, in a box 12 wide and 8 high about the origin. */
const TRACES: Readonly<Record<GeneratorWave, string>> = {
	sine: 'M-6 0 C-4 -5.3 -2 -5.3 0 0 S4 5.3 6 0',
	square: 'M-6 4 V-4 H0 V4 H6 V-4',
	triangle: 'M-6 4 L0 -4 L6 4',
	ramp: 'M-6 4 L0 -4 V4 L6 -4'
};

/** What the meter shows with nothing read yet: its digits blank, its unit that of the function. */
function blank(instance: Instance): MeterReading {
	const mode = meterMode(instance.params.mode);
	const { unit } = onRange(mode === 'vdc' || mode === 'vac' ? 1 : mode === 'adc' || mode === 'aac' ? 0.1 : 100, mode, meterJack(instance.params.input));
	return { text: '– – – –', unit, value: 0, beep: false, mode };
}

function meterScreen(painter: Painter, instance: Instance, reading: MeterReading): void {
	const mode = meterMode(instance.params.mode);
	const { x, y, w, h } = METER_SCREEN;
	const small = { size: 7, color: BLACK, family: MONO, weight: '600', baseline: 'alphabetic' as const };
	painter.rect(METER_SCREEN, { color: PAPER });
	const kind = mode === 'vdc' || mode === 'adc' ? 'DC' : mode === 'vac' || mode === 'aac' ? 'AC' : mode === 'cont' ? (reading.beep ? '•)))' : '•))') : '';
	painter.print(kind, { x: x + 4, y: y + 9 }, { ...small, align: 'left', color: mode === 'cont' && !reading.beep ? '#6d7866' : BLACK });
	painter.print(reading.text, { x: x + w - 4, y: y + 24 }, { ...small, size: 17, align: 'right' }, w - 8);
	painter.print(reading.unit, { x: x + w - 4, y: y + h - 3 }, { ...small, align: 'right' });
}

function generatorScreen(painter: Painter, instance: Instance): void {
	const settings = generatorSettings(instance.params);
	const { x, y, w, h } = GENERATOR_SCREEN;
	const line = { size: 6, color: GREEN, family: MONO, weight: '600', align: 'left' as const };
	painter.rect(GENERATOR_SCREEN, { color: DARK });
	// As wide as the letters are, however much larger the screen is than the sheet: a stroke is told its width in pixels.
	painter.transformed({ x: x + 9, y: y + 9 }, 0, () => painter.strokePath(new Path2D(TRACES[settings.wave]), { color: GREEN, width: 0.9 * painter.viewport.scale }));
	const name = tr(GENERATOR_WAVES.find((wave) => wave.value === settings.wave)!.label);
	painter.print(name, { x: x + 18, y: y + 11 }, line, w - 20);
	painter.print(formatWithUnit(settings.frequency, 'Hz'), { x: x + 4, y: y + 20 }, line, w - 8);
	painter.print(`${formatWithUnit(settings.amplitude, 'V')}pp ${settings.offset < 0 ? '−' : '+'}${formatWithUnit(Math.abs(settings.offset), 'V')}`, { x: x + 4, y: y + 27 }, line, w - 8);
	painter.print(settings.load === '50' ? '50 Ω' : 'High-Z', { x: x + w - 3, y: y + h - 2 }, { ...line, size: 5, align: 'right' });
}

/**
 * A line a channel on a supply's glass: what it reads and which of its limits
 * holds, or with no reading what it is set to.
 */
function supplyScreen(painter: Painter, instance: Instance, reading: SupplyReading | null): void {
	const settings = supplySettings(instance.params);
	const { x, y, w, h } = GENERATOR_SCREEN;
	const line = { size: 5.5, color: GREEN, family: MONO, weight: '600', align: 'left' as const };
	painter.rect(GENERATOR_SCREEN, { color: DARK });
	settings.forEach((set, i) => {
		const channel = reading?.channels[i];
		const figures = supplyText(channel ?? { volts: set.voltage, amps: set.limit });
		const state = channel ? channel.state : set.on ? 'SET' : 'OFF';
		const at = y + (h / (settings.length + 1)) * (i + 1) + 2;
		painter.print(`${figures.volts}V ${figures.amps}A`, { x: x + 3, y: at }, line, w - 17);
		painter.print(state, { x: x + w - 2, y: at }, { ...line, size: 5, align: 'right' });
	});
}

/** The glass of an instrument that is a part. A meter with no reading shows dashes. */
export function drawInstrumentScreen(painter: Painter, instance: Instance, reading?: InstrumentReading | null): void {
	// Text, so it reads as the rest of the sheet's does: level, or from the bottom up.
	const angle = instance.rotation % 180 === 0 ? 0 : -90;
	if (instance.kind === METER_KIND) {
		const current = reading && reading.mode !== 'supply' && reading.mode === meterMode(instance.params.mode) ? reading : blank(instance);
		onScreen(painter, instance, METER_SCREEN, angle, () => meterScreen(painter, instance, current));
	}
	else if (instance.kind === GENERATOR_KIND) onScreen(painter, instance, GENERATOR_SCREEN, angle, () => generatorScreen(painter, instance));
	else if (instance.kind === SUPPLY_KIND) {
		const current = reading?.mode === 'supply' ? reading : null;
		onScreen(painter, instance, GENERATOR_SCREEN, angle, () => supplyScreen(painter, instance, current));
	}
}
