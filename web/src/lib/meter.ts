/**
 * What the multimeter and the bench supply show, from the samples of a run. No
 * state of its own but the beeper's, so the page and the command line read the
 * same figures.
 */

import type { Traced } from './tracer';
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

/** A bench supply of a compiled circuit, and where each channel is read. */
export interface SupplySpec {
	id: string;
	name: string;
	channels: ReadonlyArray<{
		/** Its element in the engine, which reports its current. */
		element: string;
		plus: string;
		minus: string;
		voltage: number;
		limit: number;
		on: boolean;
	}>;
}

export interface SupplyChannelReading {
	volts: number;
	amps: number;
	/** Constant voltage, constant current, or the output off. */
	state: 'CV' | 'CC' | 'OFF';
}

export interface SupplyReading {
	mode: 'supply';
	channels: readonly SupplyChannelReading[];
}

/** What a frequency counter or a wattmeter shows: see `schematic/readout.ts`. */
export interface ShownReadout {
	mode: 'readout';
	/** All of it in a line. */
	text: string;
	rows: ReadonlyArray<readonly [label: string, value: string, unit: string]>;
}

/** What a curve tracer last drew: see `tracer.ts`. */
export interface ShownCurves {
	mode: 'curves';
	/** Another number for each trace. */
	stamp: number;
	traced: Traced;
	/** What it was traced of: the netlist, and the tracer's own settings. */
	of: { netlist: unknown; settings: string };
}

export type InstrumentReading = MeterReading | SupplyReading | ShownReadout | ShownCurves;

/** A supply's figures as it shows them: 10 mV and 1 mA, the readback of a DP832. */
export function supplyText({ volts, amps }: { volts: number; amps: number }): { volts: string; amps: string } {
	const shown = (value: number, decimals: number) => {
		const text = Math.abs(value).toFixed(decimals);
		return value < 0 && Number(text) !== 0 ? `−${text}` : text;
	};
	return { volts: shown(volts, 2), amps: shown(amps, 3) };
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
	// The sample that closes the step `to` is in.
	let last = time.length - 1;
	while (last > 0 && time[last - 1] >= to) last--;
	const weight = (t: number) => 1 - Math.cos((2 * Math.PI * (t - from)) / (to - from));
	let area = 0;
	let squares = 0;
	let span = 0;
	for (let i = last; i > 0 && time[i] > from; i--) {
		const t0 = Math.max(time[i - 1], from);
		const t1 = Math.min(time[i], to);
		const dt = t1 - t0;
		if (dt <= 0) continue;
		let a = value(i - 1);
		let b = value(i);
		const slope = (b - a) / (time[i] - time[i - 1]);
		if (t1 < time[i]) b -= slope * (time[i] - t1);
		if (t0 > time[i - 1]) a += slope * (t0 - time[i - 1]);
		// Simpson's rule, for the weight times a straight line and its square.
		const m = (a + b) / 2;
		const w0 = weight(t0);
		const wm = 4 * weight(t0 + dt / 2);
		const w1 = weight(t1);
		area += (dt / 6) * (w0 * a + wm * m + w1 * b);
		squares += (dt / 6) * (w0 * a * a + wm * m * m + w1 * b * b);
		span += (dt / 6) * (w0 + wm + w1);
	}
	if (!(span > 0)) {
		let at = last >= 0 ? value(last) : 0;
		if (last > 0 && time[last] > to) at += ((value(last - 1) - at) * (time[last] - to)) / (time[last] - time[last - 1]);
		return { mean: at, square: at * at };
	}
	return { mean: area / span, square: squares / span };
}

/** What a meter measures of a run. */
type Quantity = 'volts' | 'input' | 'shunt';
const QUANTITIES: readonly Quantity[] = ['volts', 'input', 'shunt'];

/** The width of one stretch of a meter's history, two hundred to a window, and how many are kept: a second. */
const STRETCH = METER_WINDOW / 200;
const STRETCHES = 2048;

/** One meter's history: for each stretch, the time it has, and the integral of each quantity and of its square. */
class Stretches {
	readonly which = new Float64Array(STRETCHES).fill(-1);
	readonly time = new Float64Array(STRETCHES);
	readonly sum = QUANTITIES.map(() => new Float64Array(STRETCHES));
	readonly square = QUANTITIES.map(() => new Float64Array(STRETCHES));
	/** The least the `input` quantity was: the most current a supply gave. */
	readonly least = new Float64Array(STRETCHES);
	/** The values at the sample before, where the next step starts. */
	readonly last = [0, 0, 0];

	add(from: number, to: number, values: readonly number[]): void {
		const step = to - from;
		const end = Math.floor(to / STRETCH);
		for (let k = Math.max(Math.floor(from / STRETCH), end - STRETCHES + 1); k <= end; k++) {
			const t0 = Math.max(from, k * STRETCH);
			const t1 = Math.min(to, (k + 1) * STRETCH);
			if (t1 <= t0) continue;
			const slot = k % STRETCHES;
			if (this.which[slot] !== k) {
				this.which[slot] = k;
				this.time[slot] = 0;
				for (const series of [...this.sum, ...this.square]) series[slot] = 0;
				this.least[slot] = Infinity;
			}
			this.least[slot] = Math.min(this.least[slot], this.last[1], values[1]);
			this.time[slot] += t1 - t0;
			for (let q = 0; q < QUANTITIES.length; q++) {
				const slope = (values[q] - this.last[q]) / step;
				const a = this.last[q] + slope * (t0 - from);
				const b = this.last[q] + slope * (t1 - from);
				this.sum[q][slot] += ((t1 - t0) * (a + b)) / 2;
				this.square[q][slot] += ((t1 - t0) * (a * a + a * b + b * b)) / 3;
			}
		}
	}

	/** The least `input` was in the stretches from `from` to `to`. */
	lowest(from: number, to: number): number {
		let least = Infinity;
		for (let k = Math.floor(from / STRETCH); k * STRETCH < to; k++) {
			const slot = k % STRETCHES;
			if (this.which[slot] === k) least = Math.min(least, this.least[slot]);
		}
		return least;
	}

	/** As `moments`, with the weight of each stretch taken at its middle. */
	moments(quantity: Quantity, from: number, to: number): { mean: number; square: number } {
		const q = QUANTITIES.indexOf(quantity);
		let area = 0;
		let squares = 0;
		let span = 0;
		for (let k = Math.floor(from / STRETCH); k * STRETCH < to; k++) {
			const slot = k % STRETCHES;
			if (this.which[slot] !== k) continue;
			const t0 = Math.max(from, k * STRETCH);
			const t1 = Math.min(to, (k + 1) * STRETCH);
			const share = Math.min((t1 - t0) / this.time[slot], 1);
			const weight = share * (1 - Math.cos((2 * Math.PI * ((t0 + t1) / 2 - from)) / (to - from)));
			area += weight * this.sum[q][slot];
			squares += weight * this.square[q][slot];
			span += weight * this.time[slot];
		}
		return span > 0 ? { mean: area / span, square: squares / span } : { mean: 0, square: 0 };
	}
}

/**
 * The meters' own record of a run, taken as it arrives. The samples a scope
 * keeps are a fixed number, which a fast signal uses up in milliseconds: less
 * than a meter averages over.
 */
export class MeterHistory {
	private readonly meters = new Map<string, Stretches>();
	private readonly taps: Array<[Stretches, v: number, com: number, input: number, shunt: number]>;
	private first: number | null = null;
	private now = 0;

	constructor(
		specs: readonly MeterSpec[],
		unknownNames: readonly string[],
		elementNames: readonly string[],
		supplies: readonly SupplySpec[] = []
	) {
		const tap = (name: string, v: string, com: string, input: string, shunt: string): (typeof this.taps)[number] => {
			const stretches = new Stretches();
			this.meters.set(name, stretches);
			return [
				stretches,
				unknownNames.indexOf(`v(${v})`),
				unknownNames.indexOf(`v(${com})`),
				elementNames.indexOf(input),
				elementNames.indexOf(shunt)
			];
		};
		this.taps = [
			...specs.map((meter) => tap(meter.name, meter.v, meter.com, METER_ELEMENTS.input(meter.name), METER_ELEMENTS.shunt(meter.name))),
			// A channel has one current, taken as the input.
			...supplies.flatMap(({ channels }) => channels.map((c) => tap(c.element, c.plus, c.minus, c.element, '')))
		];
	}

	add(time: Float64Array, signals: readonly Float64Array[], currents: readonly Float64Array[]): void {
		const values = [0, 0, 0];
		for (let i = 0; i < time.length; i++) {
			for (const [stretches, v, com, input, shunt] of this.taps) {
				values[0] = (signals[v]?.[i] ?? 0) - (signals[com]?.[i] ?? 0);
				values[1] = currents[input]?.[i] ?? 0;
				values[2] = currents[shunt]?.[i] ?? 0;
				if (this.first !== null && time[i] > this.now) stretches.add(this.now, time[i], values);
				for (let q = 0; q < values.length; q++) stretches.last[q] = values[q];
			}
			this.first ??= time[i];
			this.now = time[i];
		}
	}

	/** The history of a meter, if it reaches back to `from`. */
	of(name: string, from: number): Stretches | undefined {
		const kept = this.now - (STRETCHES - 1) * STRETCH;
		return this.first !== null && from >= Math.max(this.first, kept) ? this.meters.get(name) : undefined;
	}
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
	before?: MeterReading | null,
	history?: MeterHistory | null
): MeterReading | null {
	// At the instant of a turn of the knob, nothing is solved with it there yet.
	if (run.time.length === 0 || (since > 0 && now <= since)) return null;
	const from = now - meterWindow(since, now);
	// The samples are exact, and are what is read while they reach across the window.
	// A stretch that holds the turn of the dial holds both circuits.
	const whole = since === 0 || from - since >= STRETCH;
	const older = run.time[0] > from && whole ? history?.of(meter.name, from) : undefined;
	const average = (quantity: Quantity, sample: (index: number) => number) =>
		older ? older.moments(quantity, from, now) : moments(run.time, sample, from, now);
	const zero = new Float64Array(0);
	// The reference has no signal of its own: it is 0 V.
	const node = (name: string) => run.signals.get(`v(${name})`) ?? zero;
	const element = (name: string) => run.currents[run.elementNames.indexOf(name)] ?? zero;
	const { mode, jack } = meter;

	let value: number;
	if (mode === 'vdc' || mode === 'vac' || mode === 'ohm' || mode === 'cont') {
		const v = node(meter.v);
		const com = node(meter.com);
		const volts = average('volts', (i) => (v[i] ?? 0) - (com[i] ?? 0));
		if (mode === 'vdc') value = volts.mean;
		else if (mode === 'vac') value = Math.sqrt(Math.max(volts.square - volts.mean ** 2, 0));
		else {
			// The source's current leaves by the V jack, against the input's direction.
			const input = element(METER_ELEMENTS.input(meter.name));
			const out = -average('input', (i) => input[i] ?? 0).mean;
			value = out > 1e-12 ? volts.mean / out : Infinity;
		}
	} else {
		const shunt = element(METER_ELEMENTS.shunt(meter.name));
		const amps = average('shunt', (i) => shunt[i] ?? 0);
		value = mode === 'adc' ? amps.mean : Math.sqrt(Math.max(amps.square - amps.mean ** 2, 0));
	}

	const shown = onRange(value, mode, jack);
	const beep = mode === 'cont' && value >= 0 && (value < BEEP_ON || (Boolean(before?.beep) && value <= BEEP_OFF));
	return { ...shown, beep, mode };
}

/** What the supply shows at `now`, or null before there is a sample. */
export function readSupply(
	supply: SupplySpec,
	run: Samples,
	since: number,
	now: number,
	history?: MeterHistory | null
): SupplyReading | null {
	if (run.time.length === 0 || (since > 0 && now <= since)) return null;
	const from = now - meterWindow(since, now);
	const whole = since === 0 || from - since >= STRETCH;
	const zero = new Float64Array(0);
	const node = (name: string) => run.signals.get(`v(${name})`) ?? zero;
	const channels = supply.channels.map((channel): SupplyChannelReading => {
		if (!channel.on) return { volts: 0, amps: 0, state: 'OFF' };
		const older = run.time[0] > from && whole ? history?.of(channel.element, from) : undefined;
		const plus = node(channel.plus);
		const minus = node(channel.minus);
		// The element's current runs into its + terminal: what it gives is the other way.
		const current = run.currents[run.elementNames.indexOf(channel.element)] ?? zero;
		const volts = older
			? older.moments('volts', from, now)
			: moments(run.time, (i) => (plus[i] ?? 0) - (minus[i] ?? 0), from, now);
		const amps = older ? older.moments('input', from, now) : moments(run.time, (i) => current[i] ?? 0, from, now);
		// The light is on if the limit held at any time of the window, however short.
		let least = older ? older.lowest(from, now) : (current[run.time.length - 1] ?? 0);
		if (!older) {
			for (let i = run.time.length - 1; i >= 0 && run.time[i] >= from; i--) {
				if (run.time[i] <= now) least = Math.min(least, current[i] ?? 0);
			}
		}
		const limited = -least > 1e-9 && -least >= channel.limit * (1 - 1e-6) - 1e-9;
		return { volts: volts.mean, amps: -amps.mean, state: limited ? 'CC' : 'CV' };
	});
	return { mode: 'supply', channels };
}

/**
 * What an instrument's dials put in the circuit: of a meter, the ohms source,
 * 10 MΩ or neither on V, and a shunt on A; of a supply, its knobs and keys.
 */
const meterCircuit = (spec: MeterSpec | SupplySpec) => {
	if ('channels' in spec) return spec.channels.map((c) => `${c.voltage} ${c.limit} ${c.on}`).join();
	const { mode, jack } = spec;
	return `${mode === 'ohm' || mode === 'cont' ? 'Ω' : mode === 'vdc' || mode === 'vac' ? 'V' : 'A'} ${jack}`;
};

/** What the dials put in the circuit of a run, and from when. */
export interface Dialled {
	at: number;
	circuits: ReadonlyMap<string, string>;
}

/** `history` with what the dials of `meters` put in the circuit from `at` on. */
export function dialled(history: readonly Dialled[], at: number, meters: ReadonlyArray<MeterSpec | SupplySpec>): readonly Dialled[] {
	const circuits = new Map(meters.map((meter) => [meter.name, meterCircuit(meter)]));
	const same = (other?: Dialled) => other !== undefined && meters.every((m) => other.circuits.get(m.name) === circuits.get(m.name));
	if (same(history.at(-1))) return history;
	// Turned twice at one instant, the dial was never in between.
	const kept = history.filter((entry) => entry.at < at);
	return same(kept.at(-1)) ? kept : [...kept, { at, circuits }];
}

/**
 * Since when the circuit at `at` has been what the meter's dial makes it now,
 * or null where it was another: those samples are no reading of this function.
 */
export function dialSince(history: readonly Dialled[], meter: MeterSpec | SupplySpec, at: number): number | null {
	let since = 0;
	let circuit: string | undefined;
	for (const entry of history) {
		if (entry.at > at) break;
		const next = entry.circuits.get(meter.name);
		if (next === circuit) continue;
		if (circuit !== undefined) since = entry.at;
		circuit = next;
	}
	return circuit === undefined || circuit === meterCircuit(meter) ? since : null;
}

/** A reading in one line, as a report or a label says it. */
export function readingText(mode: MeterMode, reading: MeterReading): string {
	const kind = mode === 'vdc' || mode === 'adc' ? ' DC' : mode === 'vac' || mode === 'aac' ? ' AC' : '';
	return `${reading.text} ${reading.unit}${kind}`;
}
