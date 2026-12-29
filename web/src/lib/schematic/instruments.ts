/**
 * The instruments that are parts of a circuit: a handheld multimeter, a bench
 * signal generator, a bench power supply, a frequency counter, a wattmeter, a pattern generator
 * and a curve tracer (the counter and the wattmeter read in `families/analyzers.ts`). A voltmeter loads what it
 * measures, a generator has an output resistance and a supply a current limit,
 * so all are in the netlist like anything else.
 *
 * The meter's figures are those of the Fluke 175 (Users Manual, "Electrical
 * Specifications") and the supply's those of the Rigol DP832 (DP800 series
 * data sheet, channels 1 and 2). What each shows is worked out in `meter.ts`.
 */

import type { Rect } from '$lib/canvas';

export const METER_KIND = 'multimeter';
export const GENERATOR_KIND = 'generator';
export const SUPPLY_KIND = 'psu';
export const COUNTER_KIND = 'counter';
export const WATTMETER_KIND = 'wattmeter';
/** The digital pattern generator: eight lines and their clock, stepping through bytes set on it. */
export const PATTERN_KIND = 'pattern';
/** Its pins: the data, bit 0 first, the clock it gives, the trigger it takes and its ground lead. */
export const PATTERN_LEGS = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'CLK', 'TRG', 'GND'] as const;
export const PATTERN_SCREEN: Rect = { x: -42, y: -64, w: 64, h: 56 };
/** The curve tracer: three leads, and the family of curves of what is on them. */
export const TRACER_KIND = 'tracer';
export const TRACER_LEGS = ['C', 'B', 'E'] as const;
export const TRACER_SCREEN: Rect = { x: -34, y: -42, w: 68, h: 52 };
/** The most it sweeps the collector to, steps the base by and draws at once: see `tracer.ts`. */
export const TRACER_VOLTS = 12;
export const TRACER_BASE_AMPS = 1.5e-3;
export const TRACER_CURVES = 8;
/** The leads of the instruments that drive a circuit that are its 0 V where nothing else is, the first first. */
export const REFERENCE_LEADS = [
	[GENERATOR_KIND, 'GND'],
	[PATTERN_KIND, 'GND'],
	[TRACER_KIND, 'E']
] as const;

export const INSTRUMENT_KINDS: ReadonlySet<string> = new Set([METER_KIND, GENERATOR_KIND, SUPPLY_KIND, COUNTER_KIND, WATTMETER_KIND, PATTERN_KIND, TRACER_KIND]);

/** The three jacks, left to right. */
export const METER_LEGS = ['A', 'COM', 'V'] as const;
export const GENERATOR_LEGS = ['OUT', 'GND'] as const;

/** The terminals of each channel of a supply, the positive one first. */
export const SUPPLY_LEGS = [
	['plus', 'minus'],
	['plus2', 'minus2']
] as const;
/** The most a channel gives: 30 V and 3 A. */
export const SUPPLY_VOLTS = 30;
export const SUPPLY_AMPS = 3;

/** The knobs and the output key of one channel. */
export interface SupplySettings {
	voltage: number;
	/** The current limit, in amperes. */
	limit: number;
	on: boolean;
}

export const supplyChannels = (params: Record<string, unknown>): 1 | 2 => (String(params.channels) === '2' ? 2 : 1);

export function supplySettings(params: Record<string, unknown>): SupplySettings[] {
	const within = (value: unknown, fallback: number, most: number) =>
		Number.isFinite(Number(value ?? fallback)) ? Math.min(Math.max(Number(value ?? fallback), 0), most) : fallback;
	return ['', '2'].slice(0, supplyChannels(params)).map((n) => ({
		voltage: within(params[`voltage${n}`], 5, SUPPLY_VOLTS),
		limit: within(params[`current${n}`], 1, SUPPLY_AMPS),
		on: params[`output${n}`] !== 'off'
	}));
}

/**
 * The glass of each, in its symbol's own frame. Everything that shows a screen
 * takes it from here: the drawing, the module beside a breadboard (scaled by
 * its `face`) and the painter of the reading.
 */
export const METER_SCREEN: Rect = { x: -32, y: -50, w: 64, h: 36 };
export const GENERATOR_SCREEN: Rect = { x: -34, y: -17.5, w: 60, h: 35 };
/** Wide and low, for a channel to be beside the other as its posts are. */
export const SUPPLY_SCREEN: Rect = { x: -36, y: -20, w: 72, h: 24 };

export const COUNTER_SCREEN: Rect = { x: -36, y: -28, w: 72, h: 28 };
export const WATTMETER_SCREEN: Rect = { x: -36, y: -44, w: 72, h: 44 };
export const COUNTER_LEGS = ['in', 'gnd'] as const;
export const WATTMETER_LEGS = ['v_plus', 'v_minus', 'a_plus', 'a_minus'] as const;

/** The colours of a pair of binding posts. */
export const POST_INK = { plus: '#c8281e', minus: '#15171b' };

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
