/**
 * The signals of a run as a file: CSV for a spreadsheet, or VCD (IEEE 1364,
 * clause 18) for GTKWave and sigrok.
 *
 * Fetched when an export is asked for.
 */

import type { Burst, DigitalTransition, LogicState } from './engine';

export interface AnalogWave {
	name: string;
	/** `V`, `A`, or what a math channel makes of them. */
	unit: string;
	/** A value for each instant of the record's `time`. */
	values: ArrayLike<number>;
	unseen?: Unseen;
}

/**
 * Stretches of an I²C line that were not drawn: the instant each began, then
 * the one it ended, rising. The record shows the line idle there, and it was
 * not, so nothing is known of it.
 */
export type Unseen = ArrayLike<number>;

function unseenAt(unseen: Unseen | undefined, t: number): boolean {
	if (!unseen) return false;
	const k = after(unseen.length / 2, (i) => unseen[2 * i], t) - 1;
	return k >= 0 && t < unseen[2 * k + 1];
}

/** The stretches of any of them, for what is worked out of several signals. */
export function either(spans: ReadonlyArray<Unseen | undefined>): Unseen | undefined {
	const pairs: Array<[number, number]> = [];
	for (const span of spans) for (let k = 0; span && k < span.length; k += 2) pairs.push([span[k], span[k + 1]]);
	if (pairs.length === 0) return undefined;
	// One after the other with none over the next, as `unseenAt` reads them.
	pairs.sort((a, b) => a[0] - b[0]);
	const merged = [...pairs[0]];
	for (const [from, to] of pairs) {
		if (from > merged[merged.length - 1]) merged.push(from, to);
		else if (to > merged[merged.length - 1]) merged[merged.length - 1] = to;
	}
	return merged;
}

/** Whether any of the file's lines was not drawn somewhere in the stretch. */
export function hasUnseen(waves: Waves, asked: Stretch): boolean {
	const { from, to } = keptStretch(waves, asked);
	return [...waves.analog, ...waves.logic].some(({ unseen }) => {
		for (let k = 0; unseen && k < unseen.length; k += 2) if (unseen[k] < to && unseen[k + 1] > from) return true;
		return false;
	});
}

export interface LogicWave {
	name: string;
	events: readonly DigitalTransition[];
	/** Where it switched too fast for its edges to be kept: unknown. */
	bursts: readonly Burst[];
	/** The level before the first event. */
	opening: LogicState;
	/** Before this instant nothing is known of it. */
	since: number;
	unseen?: Unseen;
}

export interface Waves {
	/** The instants of the analog samples, rising. */
	time: ArrayLike<number>;
	analog: readonly AnalogWave[];
	logic: readonly LogicWave[];
}

/** A stretch of the run; `from` may be before anything that was kept. */
export interface Stretch {
	from: number;
	to: number;
}

const SIGNS: Record<LogicState, string> = { low: '0', high: '1', highz: 'z', unknown: 'x' };

/** The stretch there is anything of: what was asked for, cut to what was kept. */
export function keptStretch({ time, logic }: Waves, { from, to }: Stretch): Stretch {
	let first = time.length > 0 ? time[0] : Infinity;
	for (const { events } of logic) if (events.length > 0) first = Math.min(first, events[0].time);
	const start = Math.max(from, Number.isFinite(first) ? first : 0);
	return { from: start, to: Math.max(to, start) };
}

/** The index of the first of `count` times that is after `t`. */
function after(count: number, at: (index: number) => number, t: number): number {
	let low = 0;
	let high = count;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (at(middle) <= t) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** A net's level at `t`. */
function levelOf({ events, bursts, opening, since, unseen }: LogicWave, t: number): LogicState {
	if (t < since || unseenAt(unseen, t)) return 'unknown';
	const burst = bursts[after(bursts.length, (i) => bursts[i].from, t) - 1];
	if (burst && t < burst.to) return 'unknown';
	const edge = events[after(events.length, (i) => events[i].time, t) - 1];
	return edge ? edge.state : opening;
}

/** The instants inside the stretch at which a net may change, its start left out. */
function changesOf({ events, bursts, since, unseen }: LogicWave, { from, to }: Stretch): number[] {
	const times: number[] = [];
	const add = (t: number) => {
		if (t > from && t <= to) times.push(t);
	};
	add(since);
	for (let i = after(events.length, (k) => events[k].time, from); i < events.length && events[i].time <= to; i++) add(events[i].time);
	for (const burst of bursts) {
		add(burst.from);
		add(burst.to);
	}
	for (let k = 0; unseen && k < unseen.length; k++) add(unseen[k]);
	return times;
}

const number = (value: number, digits: number): string => (Number.isFinite(value) ? String(Number(value.toPrecision(digits))) : '');

/** A cell that no spreadsheet takes for a formula, quoted where it has to be. */
export function cell(text: string): string {
	const safe = /^[=+\-@\t\r]/.test(text) ? ` ${text}` : text;
	return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * A row for each instant there is a sample or an edge. A voltage or a current
 * at an edge that is between two samples is on the line between them, as the
 * scope draws it. A logic level is 0, 1, x for unknown or z for open; where an
 * I²C line was not drawn it is x, and its voltage is left empty.
 */
export function csvText(waves: Waves, asked: Stretch): string {
	const { time, analog, logic } = waves;
	const stretch = keptStretch(waves, asked);
	const { from, to } = stretch;
	const instants = new Set<number>();
	const count = time.length;
	if (analog.length > 0) {
		for (let i = after(count, (k) => time[k], from) - 1; i < count && (i < 0 || time[i] <= to); i++) {
			if (i >= 0 && time[i] >= from) instants.add(time[i]);
		}
	}
	if (logic.length > 0) {
		instants.add(from);
		instants.add(to);
		for (const wave of logic) for (const t of changesOf(wave, stretch)) instants.add(t);
	}
	const rows = [['time (s)', ...analog.map((w) => `${w.name} (${w.unit})`), ...logic.map((w) => `${w.name} (logic)`)].map(cell).join(',')];
	for (const t of [...instants].sort((a, b) => a - b)) {
		const next = after(count, (k) => time[k], t);
		const row = [number(t, 12)];
		for (const { values, unseen } of analog) {
			const before = next - 1;
			let value = Number.NaN;
			if (unseenAt(unseen, t)) value = Number.NaN;
			else if (before >= 0 && time[before] === t) value = values[before];
			else if (before >= 0 && next < count) value = values[before] + ((values[next] - values[before]) * (t - time[before])) / (time[next] - time[before]);
			row.push(number(value, 7));
		}
		for (const wave of logic) row.push(SIGNS[levelOf(wave, t)]);
		rows.push(row.join(','));
	}
	return `${rows.join('\r\n')}\r\n`;
}

/** Hand a file to the browser to save. A CSV says it is UTF-8, which Excel does not take for granted. */
export function saveWaves(name: string, text: string): void {
	const csv = name.endsWith('.csv');
	const blob = new Blob([csv ? `\uFEFF${text}` : text], { type: csv ? 'text/csv' : 'application/octet-stream' });
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	// After the click has been dispatched: Safari saves nothing otherwise.
	setTimeout(() => URL.revokeObjectURL(url), 0);
}

const TIMESCALES = ['1 ns', '10 ns', '100 ns', '1 us', '10 us', '100 us', '1 ms'];

/**
 * The coarsest unit with ten steps in the shortest time between two edges of a
 * line, and a million in the whole stretch. A reader that makes samples of the
 * file, as sigrok does, makes one for every unit: the solver's own steps, which
 * can be nanoseconds, do not set it.
 */
function timescaleOf({ logic }: Waves, stretch: Stretch): number {
	let finest = (stretch.to - stretch.from) / 1e6;
	for (const wave of logic) {
		const times = changesOf(wave, stretch).sort((a, b) => a - b);
		for (let i = 1; i < times.length; i++) if (times[i] > times[i - 1]) finest = Math.min(finest, (times[i] - times[i - 1]) / 10);
	}
	if (!(finest > 0)) return 3;
	return Math.min(Math.max(Math.floor(Math.log10(finest) + 1e-9) + 9, 0), TIMESCALES.length - 1);
}

/** The short name a signal goes by in the file, of printable characters. */
function codeOf(index: number): string {
	let code = '';
	do {
		code += String.fromCharCode(33 + (index % 94));
		index = Math.floor(index / 94) - 1;
	} while (index >= 0);
	return code;
}

/** A name a reader takes: one word, with no character it reads as something else. */
const reference = (name: string): string =>
	name
		.normalize('NFD')
		.replace(/\p{Mn}/gu, '')
		.replace(/\s*·\s*/g, '_')
		.replaceAll('−', '-')
		.replaceAll('×', 'x')
		.replaceAll('µ', 'u')
		.replaceAll('Ω', 'ohm')
		.replace(/\s+/g, '_')
		.replace(/^\$/, '_') || '_';

export function vcdText(waves: Waves, asked: Stretch): string {
	const { time, analog, logic } = waves;
	const stretch = keptStretch(waves, asked);
	const { from, to } = stretch;
	const scale = timescaleOf(waves, stretch);
	const tick = (t: number) => Math.round(t * 10 ** (9 - scale));

	// A voltage and the logic of the same net have the same name on the scope.
	const taken = new Set<string>();
	const unique = (name: string, more: string): string => {
		let made = reference(name);
		if (taken.has(made)) made = `${made}_${more}`;
		for (let n = 2; taken.has(made); n++) made = `${reference(name)}_${more}${n}`;
		taken.add(made);
		return made;
	};
	const lines = ['$version repath $end', `$timescale ${TIMESCALES[scale]} $end`, '$scope module repath $end'];
	logic.forEach((wave, i) => lines.push(`$var wire 1 ${codeOf(i)} ${unique(wave.name, 'logic')} $end`));
	analog.forEach((wave, i) => lines.push(`$var real 64 ${codeOf(logic.length + i)} ${unique(wave.name, wave.unit)} $end`));
	lines.push('$upscope $end', '$enddefinitions $end');

	/** The changes at each tick: the last one of a signal in it stands. */
	const changes = new Map<number, Map<number, string>>();
	const last: string[] = [];
	const change = (at: number, signal: number, text: string) => {
		let there = changes.get(at);
		if (!there) changes.set(at, (there = new Map()));
		there.set(signal, text);
	};
	logic.forEach((wave, i) => {
		for (const t of [from, ...changesOf(wave, stretch).sort((a, b) => a - b)]) change(tick(t), i, `${SIGNS[levelOf(wave, t)]}${codeOf(i)}`);
	});
	analog.forEach(({ values }, i) => {
		const signal = logic.length + i;
		for (let k = after(time.length, (n) => time[n], from) - 1; k < time.length; k++) {
			if (k < 0 || time[k] < from || !Number.isFinite(values[k])) continue;
			if (time[k] > to) break;
			change(tick(time[k]), signal, `r${number(values[k], 7)} ${codeOf(signal)}`);
		}
	});

	const ticks = [...changes.keys()].sort((a, b) => a - b);
	for (const at of ticks) {
		const said: string[] = [];
		for (const [signal, text] of changes.get(at)!) {
			if (last[signal] === text) continue;
			last[signal] = text;
			said.push(text);
		}
		if (said.length > 0) lines.push(`#${at}`, ...said);
	}
	// The end, so that a viewer shows the last level as long as it lasted.
	const end = tick(to);
	if (ticks.length > 0 && !lines.includes(`#${end}`)) lines.push(`#${end}`);
	return `${lines.join('\n')}\n`;
}
