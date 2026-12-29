/**
 * The frequency counter's and the wattmeter's own code: see `../part-code.ts`.
 *
 * The counter's figures are those of the GW Instek GFC-8010H (User Manual,
 * specifications): 1 MΩ with 35 pF, AC coupled, 15 mV RMS to trigger, eight
 * digits, gates of 0.1, 1 and 10 s. The wattmeter's are those of the Yokogawa
 * WT310E (WT300E series data sheet): 2 MΩ with 13 pF across the voltage input,
 * 500 mΩ in the current input's ranges to 200 mA and 6 mΩ + 10 mΩ in those to
 * 20 A, five digits, a 250 ms update and whole cycles of the voltage, or of the
 * current, to average over.
 */

import '$lib/breadboard/shapes/instruments';
import type { Painter } from '$lib/canvas';
import type { Chunk, LogicState } from '$lib/engine';
import { later, tr } from '$lib/i18n';
import type { ShownReadout } from '$lib/meter';
import { formatWithUnit } from '$lib/units';
import { COUNTER_KIND, COUNTER_SCREEN, WATTMETER_KIND, WATTMETER_SCREEN, COUNTER_LEGS, WATTMETER_LEGS } from '../instruments';
import { logicFamily } from '../logic';
import type { Instance } from '../model';
import type { Netlisting } from '../netlist';
import { pinKey } from '../nets';
import { registerNetlist, registerScreen } from '../part-code';
import type { RunNames, Tally } from '../readout';
import { type Rect } from '$lib/canvas';
import { type Shape, type SymbolGeometry, path, rectShape, registerSymbol } from '../symbols';
import { analog, registerPart } from '../model';

const COUNTER_OHMS = 1e6;
const COUNTER_FARADS = 35e-12;
/** The capacitor that couples the input: 1.6 Hz at the low end with 1 MΩ. */
const COUPLING_FARADS = 100e-9;
/** The peak of a sine of 15 mV RMS, above the mean and below it. */
const TRIGGER = 0.015 * Math.SQRT2;

const WATT_VOLTS_OHMS = 2e6;
const WATT_VOLTS_FARADS = 13e-12;
const WATT_SHUNT = { '200mA': 0.5, '20A': 0.016 } as const;
/** How much of a run one reading is of. */
const UPDATE = 0.25;

const PREFIXES: Readonly<Record<number, string>> = { [-12]: 'p', [-9]: 'n', [-6]: 'µ', [-3]: 'm', 0: '', 3: 'k', 6: 'M', 9: 'G' };

/** A value to so many digits, with the prefix its size asks for. */
function figure(value: number, digits: number, unit: string): [string, string] {
	// Rounded first: 99.999999 to six digits is 100.000, not 100.0000.
	const rounded = Number(value.toPrecision(digits));
	if (rounded === 0) return ['0', unit];
	const place = Math.floor(Math.log10(Math.abs(rounded)));
	const power = Math.min(Math.max(Math.floor(place / 3) * 3, -12), 9);
	const text = (rounded / 10 ** power).toFixed(Math.min(Math.max(digits - 1 - (place - power), 0), 20));
	return [text.replace('-', '−'), PREFIXES[power] + unit];
}

const BLANK = '– – – –';

// -- the frequency counter ----------------------------------------------------

const GATES = ['0.1', '1', '10'] as const;
/** The digits each gate gives: one more for ten times as long. */
const DIGITS = { '0.1': 6, '1': 7, '10': 8 } as const;
const gateOf = (params: Instance['params']) => GATES.find((gate) => gate === String(params.gate)) ?? '1';

/** A stretch of the run whose rising edges are counted together, and how many are kept: the longest gate. */
const BUCKET = 1e-3;
const BUCKETS = 10_240;

class Edges implements Tally {
	private readonly which = new Float64Array(BUCKETS).fill(-1);
	private readonly count = new Float64Array(BUCKETS);
	private readonly first = new Float64Array(BUCKETS);
	private readonly last = new Float64Array(BUCKETS);
	private level: LogicState = 'unknown';

	constructor(private readonly net: number) {}

	add(piece: Chunk): void {
		for (const { time, state } of piece.digital[this.net] ?? []) {
			if (state === 'high' && this.level === 'low') this.rise(time);
			if (state === 'high' || state === 'low') this.level = state;
		}
	}

	private rise(time: number): void {
		const k = Math.floor(time / BUCKET);
		const slot = k % BUCKETS;
		if (this.which[slot] !== k) {
			this.which[slot] = k;
			this.count[slot] = 0;
			this.first[slot] = time;
		}
		this.count[slot]++;
		this.last[slot] = time;
	}

	/** The rising edges of the `gate` seconds up to `now`: how many, the first and the last. */
	during(gate: number, now: number): { count: number; first: number; last: number } {
		let count = 0;
		let first = Infinity;
		let last = -Infinity;
		for (let k = Math.max(Math.ceil((now - gate) / BUCKET), 0); k <= Math.floor(now / BUCKET); k++) {
			const slot = k % BUCKETS;
			if (this.which[slot] !== k || this.last[slot] > now) continue;
			count += this.count[slot];
			first = Math.min(first, this.first[slot]);
			last = Math.max(last, this.last[slot]);
		}
		return { count, first, last };
	}
}

/**
 * A reciprocal counter: whole periods, from the first rising edge of the gate
 * to the last, however many there were. A gate that has gone by with fewer
 * than two reads 0.
 */
function counted(tally: Edges, params: Instance['params'], now: number): ShownReadout | null {
	const gate = gateOf(params);
	const period = params.function === 'period';
	const { count, first, last } = tally.during(Number(gate), now);
	const unit = period ? 's' : 'Hz';
	let [text, scaled] = [BLANK, unit];
	if (count >= 2) {
		const each = (last - first) / (count - 1);
		[text, scaled] = figure(period ? each : 1 / each, DIGITS[gate], unit);
	} else if (now >= Number(gate)) text = '0';
	return { mode: 'readout', text: `${text} ${scaled}`, rows: [[period ? 'PERIOD' : 'FREQ', text, scaled]] };
}

function counter(part: Netlisting): void {
	const { instance, name, family, components, bridges, readouts, analogOf } = part;
	const input = analogOf(instance, 'in');
	const ground = analogOf(instance, 'gnd');
	const inside = `fc_${instance.id}`;
	const net = `cnt_${instance.id}`;
	// Not on a node a logic output drives: 35 pF on its few tens of ohms is a
	// couple of nanoseconds, which shows nowhere and has the engine follow every
	// edge, several times slower.
	const leg = part.connectivity.netOfPin.get(pinKey(instance.id, 'in'));
	if (leg === undefined || !part.connectivity.nets[leg].hasDigitalOutput) {
		components.push({ type: 'capacitor', name: `${name}:cin`, a: input, b: ground, capacitance: COUNTER_FARADS });
	}
	components.push(
		{ type: 'capacitor', name: `${name}:ac`, a: input, b: inside, capacitance: COUPLING_FARADS },
		{ type: 'resistor', name, a: inside, b: ground, resistance: COUNTER_OHMS }
	);
	// The comparator reads against the circuit's 0 V, and the input against its GND.
	let node = inside;
	if (ground !== 'gnd') {
		node = `${inside}_gnd`;
		components.push({ type: 'vcvs', name: `${name}:across`, plus: node, minus: 'gnd', control_plus: inside, control_minus: ground, gain: 1 });
	}
	const thresholds = { ...logicFamily(family), v_ih: TRIGGER, v_il: -TRIGGER };
	bridges.push({ direction: 'to_digital', name: `${name}:in`, node, net, delay: 0, family: thresholds });
	const params = instance.params;
	readouts.push({
		id: instance.id,
		name,
		nets: [net],
		start: (run: RunNames) => new Edges(run.netNames.indexOf(net)),
		show: (tally, now) => counted(tally as Edges, params, now),
		notes: [
			later('On IN and GND. AC coupled, 1 MΩ and 35 pF. Triggers on 15 mV RMS.'),
			later('Counts whole periods in the last gate time. A longer gate gives more digits.')
		]
	});
}

// -- the wattmeter -------------------------------------------------------------

/** How far apart the sums are kept, and how many of them: at least four updates. */
const STRIDE = UPDATE / 1000;
const KEPT = 4096;
/** A kept row: its time, the integrals of v, i, v², i² and v·i up to it, and what it stands on. */
const ROW = 7;
const PLAIN = 0;

/**
 * The integrals from the start of a step of `h` to `a` into it, added to `sum`,
 * by the trapezium rule: over whole cycles of a sine it is all but exact, where
 * the area under the straight lines between its samples falls short of it.
 */
function integrate(sum: Float64Array, v0: number, v1: number, i0: number, i1: number, h: number, a: number): void {
	const v = v0 + ((v1 - v0) * a) / h;
	const i = i0 + ((i1 - i0) * a) / h;
	sum[0] += (a * (v0 + v)) / 2;
	sum[1] += (a * (i0 + i)) / 2;
	sum[2] += (a * (v0 * v0 + v * v)) / 2;
	sum[3] += (a * (i0 * i0 + i * i)) / 2;
	sum[4] += (a * (v0 * i0 + v * i)) / 2;
}

/** Where a signal goes up through the middle of the swing it had in the update before. */
class Rises {
	private level = 0;
	private band = 1e-6;
	private armed = false;
	private low = Infinity;
	private high = -Infinity;
	private until = UPDATE;
	/** The row at the latest way up through the level, kept until the signal is clearly above it. */
	private readonly candidate = new Float64Array(ROW);
	private waiting = false;

	/** The row of a rise that the step from `was` to `is` confirms, or null. */
	step(was: number, is: number, time: number, h: number, at: (a: number, row: Float64Array) => void): Float64Array | null {
		if (time >= this.until) {
			const span = this.high - this.low;
			const swings = span > 1e-9 * Math.max(Math.abs(this.high), Math.abs(this.low), 1);
			this.level = swings ? (this.high + this.low) / 2 : 0;
			this.band = swings ? span / 20 : Infinity;
			this.low = Infinity;
			this.high = -Infinity;
			this.until = (Math.floor(time / UPDATE) + 1) * UPDATE;
		}
		this.low = Math.min(this.low, is);
		this.high = Math.max(this.high, is);
		if (was < this.level - this.band) this.armed = true;
		if (this.armed && was < this.level && is >= this.level) {
			at((h * (this.level - was)) / (is - was), this.candidate);
			this.waiting = true;
		}
		if (!this.waiting || is <= this.level + this.band) return null;
		this.armed = false;
		this.waiting = false;
		return this.candidate;
	}
}

class Powers implements Tally {
	private readonly rows = new Float64Array(KEPT * ROW);
	private written = 0;
	private readonly sum = new Float64Array(5);
	private time = Number.NaN;
	private v = 0;
	private i = 0;
	private first = 0;
	private readonly kept = [-Infinity, -Infinity, -Infinity];
	private readonly syncs = [new Rises(), new Rises()];

	constructor(
		private readonly plus: number,
		private readonly minus: number,
		private readonly current: number
	) {}

	private keep(row: ArrayLike<number>, stands: number): void {
		// One of each sort in a stride is enough, and a fast signal is not to push the older ones out.
		if (row[0] - this.kept[stands] < STRIDE) return;
		this.kept[stands] = row[0];
		const at = (this.written++ % KEPT) * ROW;
		this.rows.set(row, at);
		this.rows[at + 6] = stands;
	}

	add(piece: Chunk): void {
		const high = piece.signalsByIndex[this.plus];
		const low = piece.signalsByIndex[this.minus];
		const current = piece.currents[this.current];
		const row = new Float64Array(ROW);
		for (let n = 0; n < piece.time.length; n++) {
			const time = piece.time[n];
			const v = (high?.[n] ?? 0) - (low?.[n] ?? 0);
			const i = current?.[n] ?? 0;
			const h = time - this.time;
			if (h > 0) {
				const [was, had, from] = [this.v, this.i, this.time];
				const at = (a: number, into: Float64Array) => {
					const sum = into.subarray(1, 6);
					sum.set(this.sum);
					integrate(sum, was, v, had, i, h, a);
					into[0] = from + a;
				};
				for (const [s, [before, after]] of [[was, v], [had, i]].entries()) {
					const rise = this.syncs[s].step(before, after, time, h, at);
					if (rise) this.keep(rise, s + 1);
				}
				integrate(this.sum, was, v, had, i, h, h);
			} else if (Number.isNaN(this.time)) this.first = time;
			this.time = time;
			this.v = v;
			this.i = i;
			row[0] = time;
			row.set(this.sum, 1);
			this.keep(row, PLAIN);
		}
	}

	/**
	 * The integrals over the update that ends at `now`, and its length: whole
	 * cycles of the voltage where it has them, else of the current, else all of it.
	 * Early in a run it is the second half of it, clear of the start.
	 */
	over(now: number): { time: number; sum: number[] } | null {
		const from = Math.max(now - UPDATE, now / 2, this.first);
		const span = now - from;
		if (!(span > 0)) return null;
		const rows = this.rows;
		const ends: Array<[number, number] | null> = [null, null, null];
		for (let n = Math.max(this.written - KEPT, 0); n < this.written; n++) {
			const at = (n % KEPT) * ROW;
			if (rows[at] < from || rows[at] > now) continue;
			const stands = rows[at + 6];
			const found = ends[stands];
			if (!found) ends[stands] = [at, at];
			else {
				if (rows[at] < rows[found[0]]) found[0] = at;
				if (rows[at] > rows[found[1]]) found[1] = at;
			}
		}
		const whole = [ends[1], ends[2]].find((e) => e && rows[e[1]] - rows[e[0]] >= span / 3) ?? ends[PLAIN];
		if (!whole) return null;
		const [a, b] = whole;
		const time = rows[b] - rows[a];
		return time > 0 ? { time, sum: [1, 2, 3, 4, 5].map((q) => rows[b + q] - rows[a + q]) } : null;
	}
}

/** True RMS of each, their mean product, and what follows from the three. */
function powered(tally: Powers, now: number): ShownReadout | null {
	const read = tally.over(now);
	if (!read) return null;
	const { time, sum } = read;
	// Under the last digit of the lowest range, it is nothing.
	const least = (value: number, floor: number) => (value < floor ? 0 : value);
	const volts = least(Math.sqrt(Math.max(sum[2] / time, 0)), 1e-4);
	const amps = least(Math.sqrt(Math.max(sum[3] / time, 0)), 1e-7);
	const apparent = volts * amps;
	const watts = apparent > 0 ? sum[4] / time : 0;
	const reactive = Math.sqrt(Math.max(apparent ** 2 - watts ** 2, 0));
	const factor = apparent > 0 ? Math.max(Math.min(watts / apparent, 1), -1).toFixed(4).replace('-', '−') : BLANK;
	const row = (label: string, value: number, unit: string): [string, string, string] => [label, ...figure(value, 5, unit)];
	const rows: Array<[string, string, string]> = [
		row('P', watts, 'W'),
		row('U', volts, 'V'),
		row('I', amps, 'A'),
		['PF', factor, ''],
		row('S', apparent, 'VA'),
		row('Q', reactive, 'var')
	];
	const [p, u, i] = rows.map(([, value, unit]) => `${value} ${unit}`);
	return { mode: 'readout', text: `${p}, ${u}, ${i}, PF ${factor}`, rows };
}

function wattmeter(part: Netlisting): void {
	const { instance, name, components, readouts, analogOf } = part;
	const plus = analogOf(instance, 'v_plus');
	const minus = analogOf(instance, 'v_minus');
	const shunt = WATT_SHUNT[instance.params.input === '200mA' ? '200mA' : '20A'];
	components.push(
		{ type: 'resistor', name: `${name}:volts`, a: plus, b: minus, resistance: WATT_VOLTS_OHMS },
		{ type: 'capacitor', name: `${name}:cv`, a: plus, b: minus, capacitance: WATT_VOLTS_FARADS },
		{ type: 'resistor', name, a: analogOf(instance, 'a_plus'), b: analogOf(instance, 'a_minus'), resistance: shunt }
	);
	readouts.push({
		id: instance.id,
		name,
		nets: [],
		// The reference has no signal of its own: it is 0 V, as one that is not found is.
		start: (run: RunNames) =>
			new Powers(run.unknownNames.indexOf(`v(${plus})`), run.unknownNames.indexOf(`v(${minus})`), run.elementNames.indexOf(name)),
		show: (tally, now) => powered(tally as Powers, now),
		notes: [
			later('V across the load, A in series with it, from A+ to A−.'),
			later('V puts 2 MΩ across the circuit. A adds {ohms}.', { ohms: formatWithUnit(shunt, 'Ω') }),
			later('True RMS over whole cycles of the last 250 ms.')
		]
	});
}

// -- the glass -------------------------------------------------------------------

const MONO = 'ui-monospace, Consolas, monospace';
const GLASS = '#08140f';
const GREEN = '#63e6a5';
const line = { size: 6, color: GREEN, family: MONO, weight: '600', align: 'left' as const };

registerScreen(COUNTER_KIND, (painter: Painter, instance: Instance, reading: ShownReadout | null) => {
	const { x, y, w, h } = COUNTER_SCREEN;
	painter.rect(COUNTER_SCREEN, { color: GLASS });
	const period = instance.params.function === 'period';
	const [, value, unit] = reading?.rows[0] ?? ['', BLANK, period ? 's' : 'Hz'];
	painter.print(`${tr(period ? 'Period' : 'Frequency')} · ${gateOf(instance.params)} s`, { x: x + 3, y: y + 7 }, { ...line, size: 5 }, w - 6);
	painter.print(value, { x: x + w - 14, y: y + h - 6 }, { ...line, size: 11, align: 'right' }, w - 18);
	painter.print(unit, { x: x + w - 2, y: y + h - 6 }, { ...line, size: 5, align: 'right' });
});

registerScreen(WATTMETER_KIND, (painter: Painter, _: Instance, reading: ShownReadout | null) => {
	const { x, y, w } = WATTMETER_SCREEN;
	painter.rect(WATTMETER_SCREEN, { color: GLASS });
	const units = ['W', 'V', 'A', ''];
	for (const [n, label] of ['P', 'U', 'I', 'PF'].entries()) {
		const [, value, unit] = reading?.rows[n] ?? [label, BLANK, units[n]];
		const at = y + 10 + n * 10;
		painter.print(label, { x: x + 3, y: at }, line);
		painter.print(value, { x: x + w - 16, y: at }, { ...line, size: 8, align: 'right' }, w - 28);
		painter.print(unit, { x: x + w - 3, y: at }, { ...line, size: 5, align: 'right' });
	}
});

registerNetlist(COUNTER_KIND, counter);
registerNetlist(WATTMETER_KIND, wattmeter);

/** A counter or a wattmeter: a case with its glass, over a row of terminals named. */
function readoutSymbol(screen: Rect, legs: readonly string[], names: readonly string[], top: number): SymbolGeometry {
	const jack = -top - 16;
	const x = (i: number) => (i - (legs.length - 1) / 2) * (legs.length > 2 ? 20 : 40);
	return {
		shapes: [
			rectShape({ x: -40, y: top + 2, w: 80, h: -2 * top - 12 }),
			rectShape(screen),
			...legs.flatMap((_, i): Shape[] => [{ kind: 'circle', cx: x(i), cy: jack, r: 3.5 }, path(`M${x(i)} ${jack + 3.5} V${-top}`)])
		],
		labels: names.map((text, i) => ({ x: x(i), y: jack - 11, text, size: 6.5, anchor: 'middle' as const, fine: true }))
	};
}

registerPart({
	kind: COUNTER_KIND,
	box: { x: -40, y: -40, w: 80, h: 80 },
	pins: COUNTER_LEGS.map((leg, i) => analog(leg, i === 0 ? -20 : 20, 40)),
	params: [
		{
			key: 'function',
			label: 'Function',
			unit: '',
			default: 'frequency',
			choices: [
				{ value: 'frequency', label: 'Frequency' },
				{ value: 'period', label: 'Period' }
			]
		},
		{
			key: 'gate',
			label: 'Gate time',
			unit: '',
			default: '1',
			choices: [
				{ value: '0.1', label: '0.1 s' },
				{ value: '1', label: '1 s' },
				{ value: '10', label: '10 s' }
			]
		}
	]
});

registerPart({
	kind: WATTMETER_KIND,
	box: { x: -40, y: -50, w: 80, h: 100 },
	pins: WATTMETER_LEGS.map((leg, i) => analog(leg, (i - 1.5) * 20, 50)),
	params: [
		{
			key: 'input',
			label: 'Current input',
			unit: '',
			default: '20A',
			choices: [
				{ value: '20A', label: 'Up to 20 A' },
				{ value: '200mA', label: 'Up to 200 mA' }
			]
		}
	]
});

registerSymbol(COUNTER_KIND, () => readoutSymbol(COUNTER_SCREEN, COUNTER_LEGS, ['IN', 'GND'], -40));
registerSymbol(WATTMETER_KIND, () => readoutSymbol(WATTMETER_SCREEN, WATTMETER_LEGS, ['V+', 'V−', 'A+', 'A−'], -50));
