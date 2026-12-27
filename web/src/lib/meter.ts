/**
 * What the multimeter shows, from the samples of a run. No state of its own
 * but the beeper's, so the page and the command line read the same figure.
 */

import { BEEP_OFF, BEEP_ON, type MeterJack, type MeterMode } from './schematic/instruments';

/**
 * A meter of a compiled circuit: its function and where to read it. `v`, `com`
 * and `a` are the node names of its jacks.
 */
export interface MeterSpec {
	id: string;
	name: string;
	mode: MeterMode;
	jack: MeterJack;
	v: string;
	com: string;
	a: string;
	/** Some source can drive current through its V and COM jacks: ohms reads wrong. */
	powered: boolean;
}

export const METER_ELEMENTS = {
	/** The input across V and COM: 10 MΩ, or the ohms source's resistance. */
	input: (name: string) => `${name}:v`,
	/** The shunt across A and COM. */
	shunt: (name: string) => `${name}:a`,
	/** The node between the input resistance and the ohms source. */
	emf: (name: string) => `${name}__emf`
};

/** The time a reading averages over: five cycles of 50 Hz, six of 60 Hz. */
export const METER_WINDOW = 0.1;
/** Readings a second, as the Fluke 175's display. */
export const METER_RATE = 4;

export interface MeterReading {
	/** The digits, or `OL`. */
	text: string;
	unit: string;
	/** In volts, amperes or ohms; infinite when over range. */
	value: number;
	beep: boolean;
	/** The function it was read on: a reading of another is not shown. */
	mode: MeterMode;
}

interface Samples {
	time: Float64Array;
	signals: ReadonlyMap<string, Float64Array>;
	elementNames: readonly string[];
	currents: readonly Float64Array[];
}

/**
 * The time to average over, for a reading at `now` of a run that began, or had
 * the meter's knob turned, at `since`: the last `METER_WINDOW`, and until
 * twice that much has passed the later half, to leave the start-up out.
 */
export function meterWindow(since: number, now: number): number {
	return Math.min(METER_WINDOW, Math.max(now - since, 0) / 2);
}

/**
 * The mean and the mean square of a signal from `from` to `to`, taken as
 * straight between samples. With no time between them, the sample at `to`.
 *
 * The ends of the window count for less than its middle, on a raised cosine: a
 * window seldom holds a whole number of cycles, and early in a run it holds
 * few, where an even weighting would read the part cycle as level. Over whole
 * cycles, two or more, the figures are the same as with an even one.
 */
export function moments(
	time: ArrayLike<number>,
	value: (index: number) => number,
	from: number,
	to: number
): { mean: number; square: number } {
	let last = time.length - 1;
	while (last > 0 && time[last] > to) last--;
	const weight = (t: number) => 1 - Math.cos((2 * Math.PI * (t - from)) / (to - from));
	let area = 0;
	let squares = 0;
	let span = 0;
	for (let i = last; i > 0 && time[i] > from; i--) {
		const t0 = Math.max(time[i - 1], from);
		const dt = time[i] - t0;
		if (dt <= 0) continue;
		const b = value(i);
		let a = value(i - 1);
		if (t0 > time[i - 1]) a += ((b - a) * (t0 - time[i - 1])) / (time[i] - time[i - 1]);
		// Simpson's rule, for the weight times a straight line and its square.
		const m = (a + b) / 2;
		const w0 = weight(t0);
		const wm = 4 * weight(t0 + dt / 2);
		const w1 = weight(time[i]);
		area += (dt / 6) * (w0 * a + wm * m + w1 * b);
		squares += (dt / 6) * (w0 * a * a + wm * m * m + w1 * b * b);
		span += (dt / 6) * (w0 + wm + w1);
	}
	if (!(span > 0)) {
		const at = last >= 0 ? value(last) : 0;
		return { mean: at, square: at * at };
	}
	return { mean: area / span, square: squares / span };
}

/** A range: its full scale in the unit shown, one of that unit, and the decimals of its last count. */
type Range = [full: number, unit: string, scale: number, decimals: number];

const VOLTS: Range[] = [
	[600, 'mV', 1e-3, 1],
	[6, 'V', 1, 3],
	[60, 'V', 1, 2],
	[600, 'V', 1, 1],
	[1000, 'V', 1, 0]
];
const AMPS: Record<MeterJack, Range[]> = {
	'400mA': [
		[60, 'mA', 1e-3, 2],
		[400, 'mA', 1e-3, 1]
	],
	'10A': [
		[6, 'A', 1, 3],
		[10, 'A', 1, 2]
	]
};
const OHMS: Range[] = [
	[600, 'Ω', 1, 1],
	[6, 'kΩ', 1e3, 3],
	[60, 'kΩ', 1e3, 2],
	[600, 'kΩ', 1e3, 1],
	[6, 'MΩ', 1e6, 3],
	[50, 'MΩ', 1e6, 2]
];
const CONTINUITY: Range[] = [[600, 'Ω', 1, 0]];

function ranges(mode: MeterMode, jack: MeterJack): Range[] {
	if (mode === 'vdc' || mode === 'vac') return VOLTS;
	if (mode === 'adc' || mode === 'aac') return AMPS[jack];
	return mode === 'ohm' ? OHMS : CONTINUITY;
}

/** A value on the smallest range that holds it, 6000 counts at most, or `OL`. */
export function onRange(value: number, mode: MeterMode, jack: MeterJack): { text: string; unit: string; value: number } {
	const all = ranges(mode, jack);
	for (const [full, unit, scale, decimals] of all) {
		const shown = Math.abs(value / scale).toFixed(decimals);
		if (Number(shown) > full) continue;
		const sign = value < 0 && Number(shown) !== 0 ? '−' : '';
		return { text: sign + shown, unit, value };
	}
	const [, unit] = all[all.length - 1];
	return { text: value < 0 ? '−OL' : 'OL', unit, value: value < 0 ? -Infinity : Infinity };
}

/** What the meter shows at `now`, or null before there is a sample. */
export function readMeter(
	meter: MeterSpec,
	run: Samples,
	since: number,
	now: number,
	before?: MeterReading | null
): MeterReading | null {
	if (run.time.length === 0) return null;
	const from = now - meterWindow(since, now);
	const zero = new Float64Array(0);
	// The reference has no signal of its own: it is 0 V.
	const node = (name: string) => run.signals.get(`v(${name})`) ?? zero;
	const element = (name: string) => run.currents[run.elementNames.indexOf(name)] ?? zero;
	const { mode, jack } = meter;

	let value: number;
	if (mode === 'vdc' || mode === 'vac' || mode === 'ohm' || mode === 'cont') {
		const v = node(meter.v);
		const com = node(meter.com);
		const volts = moments(run.time, (i) => (v[i] ?? 0) - (com[i] ?? 0), from, now);
		if (mode === 'vdc') value = volts.mean;
		else if (mode === 'vac') value = Math.sqrt(Math.max(volts.square - volts.mean ** 2, 0));
		else {
			// The source's current leaves by the V jack, against the input's direction.
			const input = element(METER_ELEMENTS.input(meter.name));
			const out = -moments(run.time, (i) => input[i] ?? 0, from, now).mean;
			value = out > 1e-12 ? volts.mean / out : Infinity;
		}
	} else {
		const shunt = element(METER_ELEMENTS.shunt(meter.name));
		const amps = moments(run.time, (i) => shunt[i] ?? 0, from, now);
		value = mode === 'adc' ? amps.mean : Math.sqrt(Math.max(amps.square - amps.mean ** 2, 0));
	}

	const shown = onRange(value, mode, jack);
	const beep = mode === 'cont' && value >= 0 && (value < BEEP_ON || (Boolean(before?.beep) && value <= BEEP_OFF));
	return { ...shown, beep, mode };
}

/** A reading in one line, as a report or a label says it. */
export function readingText(mode: MeterMode, reading: MeterReading): string {
	const kind = mode === 'vdc' || mode === 'adc' ? ' DC' : mode === 'vac' || mode === 'aac' ? ' AC' : '';
	return `${reading.text} ${reading.unit}${kind}`;
}
