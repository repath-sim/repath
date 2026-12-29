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
	COUNTER_KIND,
	COUNTER_SCREEN,
	WATTMETER_KIND,
	WATTMETER_SCREEN,
	PATTERN_KIND,
	PATTERN_SCREEN,
	TRACER_KIND,
	TRACER_SCREEN,
	GENERATOR_KIND,
	GENERATOR_SCREEN,
	GENERATOR_WAVES,
	METER_KIND,
	METER_SCREEN,
	POST_INK,
	SUPPLY_KIND,
	SUPPLY_SCREEN,
	generatorSettings,
	meterJack,
	meterMode,
	supplySettings,
	type GeneratorWave
} from './instruments';
import type { Instance } from './model';
import { screenOf } from './part-code';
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

/** The bars of a digit, a to g, each by its two ends: across in widths of the digit, and down in heights. */
const BARS: ReadonlyArray<readonly [number, number, number, number]> = [
	[0, 0, 1, 0],
	[1, 0, 1, 0.5],
	[1, 0.5, 1, 1],
	[0, 1, 1, 1],
	[0, 0.5, 0, 1],
	[0, 0, 0, 0.5],
	[0, 0.5, 1, 0.5]
];
/** Which bars each character lights, a first. */
const LIT: Readonly<Record<string, string>> = {
	'0': '1111110',
	'1': '0110000',
	'2': '1101101',
	'3': '1111001',
	'4': '0110011',
	'5': '1011011',
	'6': '1011111',
	'7': '1110000',
	'8': '1111111',
	'9': '1111011',
	'−': '0000001'
};

/** A bar with its pointed ends, a little short of the bars it meets. */
function barPath(x1: number, y1: number, x2: number, y2: number, thick: number): string {
	const t = thick / 2;
	const gap = t * 0.7;
	return y1 === y2
		? `M${x1 + gap} ${y1} l${t} ${-t} H${x2 - gap - t} l${t} ${t} l${-t} ${t} H${x1 + gap + t} Z`
		: `M${x1} ${y1 + gap} l${t} ${t} V${y2 - gap - t} l${-t} ${t} l${-t} ${-t} V${y1 + gap + t} Z`;
}

/**
 * A figure in seven segments, as path data: the bars that are lit and those
 * that are not, which are seen as shadows on a real one. It ends at `right`,
 * about the height `middle`; more than four digits are set narrower, in the
 * room of four.
 */
export function segments(text: string, right: number, middle: number, height: number): { lit: string; dark: string } {
	const digits = [...text].filter((c) => c !== '.');
	const pitch = (height * 0.68 * 4) / Math.max(digits.length, 4);
	const [width, thick] = [pitch * 0.62, height * 0.13];
	const top = middle - height / 2;
	let [lit, dark] = ['', ''];
	let place = -1;
	for (const character of text) {
		const x = right - pitch * (digits.length - place) + (pitch - width) / 2;
		if (character === '.') {
			const at = x + width + (pitch - width) / 2;
			lit += `M${at - thick / 2} ${top + height - thick / 2} h${thick} v${thick} h${-thick} Z`;
			continue;
		}
		place++;
		const left = right - pitch * (digits.length - place) + (pitch - width) / 2;
		BARS.forEach(([x1, y1, x2, y2], bar) => {
			const d = barPath(left + x1 * width, top + y1 * height, left + x2 * width, top + y2 * height, thick);
			if (LIT[character]?.[bar] === '1') lit += d;
			else dark += d;
		});
	}
	return { lit, dark };
}

/** A supply's glass, and what is on it: green for volts and their lamp, amber for amperes, red for the lamp of the limit. */
const SUPPLY_INK = { glass: '#070a0d', volts: '#5dffa0', amps: '#ffb638', limit: '#ff4a3d', out: '#3a424b', word: '#c9d1d9' };

/**
 * What a supply reads on each channel, in seven segments, with a lamp for what
 * holds it: CV by the volts and CC by the amperes. With no reading it is what
 * is set, dimmer, and no lamp.
 */
function supplyScreen(painter: Painter, instance: Instance, reading: SupplyReading | null): void {
	const settings = supplySettings(instance.params);
	const { x, y, w, h } = SUPPLY_SCREEN;
	painter.rect(SUPPLY_SCREEN, { color: SUPPLY_INK.glass });
	const figure = (text: string, unit: string, right: number, middle: number, height: number, color: string, alpha: number) => {
		const { lit, dark } = segments(text, right, middle, height);
		painter.fillPath(new Path2D(dark), { color, alpha: 0.09 });
		painter.fillPath(new Path2D(lit), { color, alpha });
		painter.print(unit, { x: right + height * 0.32, y: middle + height / 2 }, { size: height * 0.52, color, weight: '700' });
	};
	/** A lamp with its word, beside it or under it. */
	const lamp = (word: string, on: boolean, color: string, at: { x: number; y: number }, beside: boolean) => {
		if (on) painter.fillPath(new Path2D(disc(at.x, at.y, 2.3)), { color, alpha: 0.3 });
		painter.fillPath(new Path2D(disc(at.x, at.y, 1.45)), { color: on ? color : SUPPLY_INK.out });
		const text = { size: 4, color: on ? color : '#68727d', weight: '700' };
		if (beside) painter.print(word, { x: at.x + 2.8, y: at.y + 1.45 }, { ...text, align: 'left' });
		else painter.print(word, { x: at.x, y: at.y + 5.4 }, text);
	};
	const alone = settings.length === 1;
	settings.forEach((set, i) => {
		const channel = reading?.channels[i];
		const figures = supplyText(channel ?? { volts: set.voltage, amps: set.limit });
		const state = channel ? channel.state : set.on ? 'SET' : 'OFF';
		const alpha = channel && state !== 'OFF' ? 1 : 0.65;
		if (alone) {
			figure(figures.volts, 'V', x + 29, y + 8.6, 11, SUPPLY_INK.volts, alpha);
			figure(figures.amps, 'A', x + 65, y + 8.6, 11, SUPPLY_INK.amps, alpha);
			const wanted = supplyText({ volts: set.voltage, amps: set.limit });
			painter.print(`${state === 'OFF' ? 'OFF' : 'SET'} ${wanted.volts} V ${wanted.amps} A`, { x: x + 3, y: y + h - 2.4 }, { size: 4, color: SUPPLY_INK.word, weight: '600', align: 'left' }, 40);
			lamp('CV', state === 'CV', SUPPLY_INK.volts, { x: x + w - 23, y: y + h - 3.8 }, true);
			lamp('CC', state === 'CC', SUPPLY_INK.limit, { x: x + w - 10.5, y: y + h - 3.8 }, true);
			return;
		}
		const left = x + (w / 2) * i;
		if (i > 0) painter.rect({ x: left - 0.2, y: y + 1.5, w: 0.4, h: h - 3 }, { color: SUPPLY_INK.out });
		figure(figures.volts, 'V', left + 25, y + 6.3, 8.6, SUPPLY_INK.volts, alpha);
		figure(figures.amps, 'A', left + 25, y + 17.7, 8.6, SUPPLY_INK.amps, alpha);
		const lamps = left + 32.4;
		lamp('CV', state === 'CV', SUPPLY_INK.volts, { x: lamps, y: y + 3.2 }, false);
		lamp('CC', state === 'CC', SUPPLY_INK.limit, { x: lamps, y: y + 16.4 }, false);
		painter.print(state === 'OFF' || state === 'SET' ? state : `CH${i + 1}`, { x: lamps, y: y + 12.9 }, { size: 3, color: SUPPLY_INK.word, weight: '600' });
	});
}
const disc = (x: number, y: number, r: number) => `M${x - r} ${y} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z`;

/** Marks a supply's terminals on its symbol as its posts are: red for + and black for −, whatever the ink of the sheet. */
export function drawInstrumentPosts(painter: Painter, instance: Instance): void {
	if (instance.kind !== SUPPLY_KIND) return;
	painter.placed(instance, () => {
		for (const x of [-20, 20].slice(0, supplySettings(instance.params).length)) {
			painter.circle({ x, y: -30 }, 3, { color: POST_INK.plus });
			painter.circle({ x, y: 30 }, 3, { color: POST_INK.minus }, { color: '#8b949e', width: 1 });
		}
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
	else if (instance.kind === COUNTER_KIND || instance.kind === WATTMETER_KIND) {
		// Painted by the code that reads it, which comes with the part: dark until it has.
		const rect = instance.kind === COUNTER_KIND ? COUNTER_SCREEN : WATTMETER_SCREEN;
		const current = reading?.mode === 'readout' ? reading : null;
		onScreen(painter, instance, rect, angle, () => screenOf(instance.kind)?.(painter, instance, current));
	}
	else if (instance.kind === PATTERN_KIND) onScreen(painter, instance, PATTERN_SCREEN, angle, () => screenOf(instance.kind)?.(painter, instance, null));
	else if (instance.kind === TRACER_KIND) {
		const current = reading?.mode === 'curves' ? reading : null;
		onScreen(painter, instance, TRACER_SCREEN, angle, () => screenOf(instance.kind)?.(painter, instance, current));
	}
	else if (instance.kind === SUPPLY_KIND) {
		const current = reading?.mode === 'supply' ? reading : null;
		onScreen(painter, instance, SUPPLY_SCREEN, angle, () => supplyScreen(painter, instance, current));
	}
}
