/**
 * The two instruments that are parts of a circuit: a handheld multimeter and a
 * bench signal generator. A voltmeter loads what it measures and a generator
 * has an output resistance, so both are in the netlist like anything else.
 *
 * The meter's figures are those of the Fluke 175 (Users Manual, "Electrical
 * Specifications"). What it shows is worked out in `meter.ts`.
 */

import type { Rect } from '$lib/canvas';

export const METER_KIND = 'multimeter';
export const GENERATOR_KIND = 'generator';
export const INSTRUMENT_KINDS: ReadonlySet<string> = new Set([METER_KIND, GENERATOR_KIND]);

/** The three jacks, left to right. */
export const METER_LEGS = ['A', 'COM', 'V'] as const;
export const GENERATOR_LEGS = ['OUT', 'GND'] as const;

/**
 * The glass of each, in its symbol's own frame. Everything that shows a screen
 * takes it from here: the drawing, the module beside a breadboard (scaled by
 * its `face`) and the painter of the reading.
 */
export const METER_SCREEN: Rect = { x: -32, y: -50, w: 64, h: 36 };
export const GENERATOR_SCREEN: Rect = { x: -34, y: -17.5, w: 60, h: 35 };

export type MeterMode = 'vdc' | 'vac' | 'adc' | 'aac' | 'ohm' | 'cont';
export const METER_MODES: ReadonlyArray<{ value: MeterMode; label: string }> = [
	{ value: 'vdc', label: 'DC volts' },
	{ value: 'vac', label: 'AC volts' },
	{ value: 'adc', label: 'DC amperes' },
	{ value: 'aac', label: 'AC amperes' },
	{ value: 'ohm', label: 'Resistance' },
	{ value: 'cont', label: 'Continuity' }
];
export const meterMode = (value: unknown): MeterMode => METER_MODES.find((m) => m.value === value)?.value ?? 'vdc';

/** Which current jack the red lead is in. Each has its own fuse and shunt. */
export type MeterJack = '400mA' | '10A';
export const meterJack = (value: unknown): MeterJack => (value === '10A' ? '10A' : '400mA');

/** The jack a function leaves empty, where a bare lead is no fault. */
export function spareJack(params: Record<string, unknown>): 'A' | 'V' {
	const mode = meterMode(params.mode);
	return mode === 'adc' || mode === 'aac' ? 'V' : 'A';
}

/** Across V and COM in the voltage functions. */
export const METER_INPUT = 10e6;
/** Burden voltage per ampere: 2 mV/mA on the 400 mA jack, 37 mV/A on the 10 A jack. */
export const METER_SHUNT: Readonly<Record<MeterJack, number>> = { '400mA': 2, '10A': 0.037 };
/**
 * The ohms source: no more than 660 mV across the part up to 600 kΩ, and no
 * more than 1.1 mA into a short. So 0.66 V behind 600 Ω, which leaves a
 * silicon junction all but off.
 */
export const METER_TEST_VOLTS = 0.66;
export const METER_TEST_OHMS = 600;
/** Where nothing is: the V jack in the current functions. */
export const METER_OPEN = 1e12;
/** The beeper starts under this and stops over that. */
export const BEEP_ON = 25;
export const BEEP_OFF = 250;

/** The generator's own resistance. */
/** Whether a part drives a frequency sweep: a source with an AC magnitude, and a signal generator always. */
export const drivesSweep = ({ kind, params }: { kind: string; params: Record<string, unknown> }): boolean =>
	kind === GENERATOR_KIND || ((kind === 'vsource' || kind === 'isource') && Number(params.ac) > 0);

export const GENERATOR_OHMS = 50;
/** The most its source reaches either side of 0 V: 20 Vpp into an open circuit. */
export const GENERATOR_PEAK = 10;

export type GeneratorWave = 'sine' | 'square' | 'triangle' | 'ramp';
export const GENERATOR_WAVES: ReadonlyArray<{ value: GeneratorWave; label: string }> = [
	{ value: 'sine', label: 'Sine' },
	{ value: 'square', label: 'Square' },
	{ value: 'triangle', label: 'Triangle' },
	{ value: 'ramp', label: 'Ramp' }
];
export const generatorWave = (value: unknown): GeneratorWave =>
	GENERATOR_WAVES.find((w) => w.value === value)?.value ?? 'sine';

export interface GeneratorSettings {
	wave: GeneratorWave;
	/** Hz. */
	frequency: number;
	/** Peak to peak and mean, into the load `load` names. */
	amplitude: number;
	offset: number;
	/** Of a square: the share of the period it is high. */
	duty: number;
	/** Of a square: how long it stays low before the first rise. */
	delay: number;
	load: 'hiz' | '50';
}

const finite = (value: unknown, fallback: number) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

export function generatorSettings(params: Record<string, unknown>): GeneratorSettings {
	return {
		wave: generatorWave(params.waveform),
		frequency: Math.max(finite(params.frequency, 1000), 1e-6),
		amplitude: Math.abs(finite(params.amplitude, 5)),
		offset: finite(params.offset, 0),
		duty: Math.min(Math.max(finite(params.duty, 0.5), 0.01), 0.99),
		delay: Math.max(finite(params.delay, 0), 0),
		load: params.load === '50' ? '50' : 'hiz'
	};
}

/**
 * What the source behind the 50 Ω does. A level set for a 50 Ω load is half
 * what the source makes, as half is lost inside; set for high-Z, it is all of
 * it. Held to what the output stage reaches: the offset first, then the swing.
 */
export function generatorEmf(settings: GeneratorSettings): { peak: number; offset: number; limited: boolean } {
	const times = settings.load === '50' ? 2 : 1;
	const offset = Math.min(Math.max(settings.offset * times, -GENERATOR_PEAK), GENERATOR_PEAK);
	const peak = Math.min((settings.amplitude * times) / 2, GENERATOR_PEAK - Math.abs(offset));
	return { peak, offset, limited: offset !== settings.offset * times || peak !== (settings.amplitude * times) / 2 };
}

/** Its waveform, as the engine takes one: the same sine and pulse a voltage source uses. */
export function generatorWaveform(params: Record<string, unknown>): unknown {
	const settings = generatorSettings(params);
	const { peak, offset } = generatorEmf(settings);
	const { wave, frequency, duty } = settings;
	if (wave === 'sine') {
		return { type: 'sine', offset, amplitude: peak, frequency, delay: 0, damping: 0, phase: 0 };
	}
	const period = 1 / frequency;
	const edge = period / 1000;
	const swing = { type: 'pulse', v1: offset - peak, v2: offset + peak, delay: 0, period };
	if (wave === 'triangle') return { ...swing, rise: period / 2, fall: period / 2, width: 0 };
	if (wave === 'ramp') return { ...swing, rise: period - edge, fall: edge, width: 0 };
	const high = period * duty;
	const side = Math.min(edge, high / 10, (period - high) / 10);
	return { ...swing, delay: settings.delay, rise: side, fall: side, width: high - side };
}
