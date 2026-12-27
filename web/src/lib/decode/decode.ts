/**
 * What a logic analyzer reads off the lines of a bus: I²C, SPI and UART.
 *
 * Only transitions go in, the same the scope draws its lanes from, so what is
 * decoded is what is on the wires. Nothing here asks the devices what they said.
 */

import type { DigitalTransition, LogicState } from '../engine';
import { firstAfter } from '../transitions';
import type { DecodeSettings, Role } from './settings';

export interface Line {
	events: readonly DigitalTransition[];
	/** The level before the first of the events. */
	opening: LogicState;
}

export type Lines = Partial<Record<Role, Line>>;

export type FrameError = 'nack' | 'framing' | 'parity' | 'partial';

export interface Frame {
	from: number;
	to: number;
	/** `restart` is a repeated start; `partial` a word the bus gave up on. */
	kind: 'start' | 'restart' | 'stop' | 'address' | 'data' | 'word' | 'break' | 'partial';
	/** The address, the byte or the character; of SPI, what was on MOSI. */
	value?: number;
	/** Of SPI, what was on MISO. */
	miso?: number;
	/** Of I²C: whether the address asks to read, and whether a byte was acknowledged. */
	read?: boolean;
	ack?: boolean;
	error?: FrameError;
}

export interface Row {
	/** The bus, or of a UART the line: what the lane is called. */
	name: 'I²C' | 'SPI' | 'RX' | 'TX';
	/** In time order, none over another. */
	frames: Frame[];
}

export interface Decoded {
	rows: Row[];
	errors: number;
	/** Of a UART, the baud rate used: the one set, or the one found. */
	baud?: number;
}

/** A line that floats is high: what a bus has pull-ups for. Unknown is no level at all. */
const level = (state: LogicState): 0 | 1 | null => (state === 'low' ? 0 : state === 'unknown' ? null : 1);

/** Every instant at which any of the lines changed, with their levels before and after it. */
function* instants(lines: ReadonlyArray<Line | undefined>) {
	const at = lines.map(() => 0);
	const now = lines.map((line) => (line ? level(line.opening) : null));
	for (;;) {
		let time = Infinity;
		lines.forEach((line, k) => {
			const next = line?.events[at[k]];
			if (next && next.time < time) time = next.time;
		});
		if (time === Infinity) return;
		const before = now.slice();
		lines.forEach((line, k) => {
			while (line && at[k] < line.events.length && line.events[at[k]].time === time) {
				now[k] = level(line.events[at[k]++].state);
			}
		});
		yield { time, before, after: now };
	}
}

/**
 * Where a decoder may go on from as more of a run comes in: the last instant it
 * had no word half read, how many frames it had then, and what it knew.
 */
export interface Mark {
	at: number;
	count: number;
	/** Of I²C: inside a transfer, what it is for, and when SCL last rose. */
	open: boolean;
	first: boolean;
	read: boolean;
	rose: number;
}

export const noMark = (at = -Infinity): Mark => ({ at, count: 0, open: false, first: false, read: false, rose: 0 });

/**
 * Each decoder appends to `frames` what the lines say. Given a `mark`, the
 * lines are the ones after it, `frames` those it counted, and it is moved on.
 */
export function decodeI2c(scl: Line, sda: Line, frames: Frame[] = [], mark = noMark()): Frame[] {
	let open = mark.open;
	/** The next byte is an address. */
	let first = mark.first;
	let read = mark.read;
	let bits = 0;
	let word = 0;
	let ack = false;
	let began = 0;
	let rose = mark.rose;
	const keep = (at: number) => {
		if (bits === 0) Object.assign(mark, { at, count: frames.length, open, first, read, rose });
	};
	let previous = mark.at;
	for (const { time, before, after } of instants([scl, sda])) {
		if (previous > mark.at) keep(previous);
		previous = time;
		const [clock, data] = after;
		if (before[0] === 1 && clock === 1 && before[1] !== data && before[1] !== null && data !== null) {
			// SDA moves while SCL is high: the start or the end of a transfer. The one
			// bit its clock pulse looked like is none; more than that is a byte cut short.
			if (open && bits > 1) frames.push({ from: began, to: rose, kind: 'partial', error: 'partial' });
			if (data === 0) {
				frames.push({ from: time, to: time, kind: open ? 'restart' : 'start' });
				open = true;
				first = true;
			} else if (open) {
				frames.push({ from: rose, to: time, kind: 'stop' });
				open = false;
			}
			bits = 0;
			continue;
		}
		if (!open) continue;
		if (before[0] === 0 && clock === 1) {
			rose = time;
			if (bits === 0) {
				began = time;
				word = 0;
			}
			if (bits < 8) word = (word << 1) | (data ?? 1);
			else ack = data === 0;
			bits++;
		} else if (before[0] === 1 && clock === 0) {
			const last = frames[frames.length - 1];
			if (bits === 0 && last && (last.kind === 'start' || last.kind === 'restart')) last.to = time;
			if (bits !== 9) continue;
			if (first) read = (word & 1) === 1;
			// The one that reads ends a read by not acknowledging: that is no fault.
			const fault = !ack && (first || !read);
			frames.push({
				from: began,
				to: time,
				kind: first ? 'address' : 'data',
				value: first ? word >> 1 : word,
				read,
				ack,
				...(fault ? { error: 'nack' as const } : {})
			});
			first = false;
			bits = 0;
		}
	}
	if (previous > mark.at) keep(previous);
	return frames;
}

/** A pause in the clock of so many of its periods starts a new byte, where no CS says so. */
const PAUSE = 2.5;

export function decodeSpi(
	lines: { sck: Line; mosi?: Line; miso?: Line; cs?: Line },
	{ mode, order }: Pick<DecodeSettings, 'mode' | 'order'>,
	frames: Frame[] = [],
	mark = noMark()
): Frame[] {
	// CPOL and CPHA alike sample on the rising edge: modes 0 and 3.
	const onRise = mode === 0 || mode === 3;
	/** The bits of the byte so far: when each was taken, and what the data lines had. */
	let taken: Array<[time: number, mosi: number, miso: number]> = [];
	const gap = (k: number) => taken[k][0] - taken[k - 1][0];
	const half = () => (taken.length > 1 ? gap(taken.length - 1) / 2 : 0);
	const partial = (to: number) => frames.push({ from: taken[0][0] - half(), to, kind: 'partial', error: 'partial' });
	const cut = (to: number) => {
		if (taken.length > 0) partial(to);
		taken = [];
	};
	const word = (line: 1 | 2) =>
		taken.reduce((value, bits, k) => (order === 'msb' ? (value << 1) | bits[line] : value | (bits[line] << k)), 0);

	let previous = mark.at;
	const keep = () => {
		if (taken.length === 0 && previous > mark.at) Object.assign(mark, { at: previous, count: frames.length });
	};
	for (const { time, before, after } of instants([lines.sck, lines.mosi, lines.miso, lines.cs])) {
		keep();
		previous = time;
		if (lines.cs && before[3] !== after[3]) {
			if (after[3] === 1) cut(time);
			else taken = [];
		}
		if (before[0] === null || after[0] === null || before[0] === after[0]) continue;
		if ((after[0] === 1) !== onRise) continue;
		if (lines.cs && after[3] !== 0) continue;
		if (!lines.cs && taken.length > 1) {
			const since = time - taken[taken.length - 1][0];
			// What is kept may begin in the middle of a byte, and a pause then ends
			// what was never a whole one: the first such is no fault.
			if (since > PAUSE * gap(taken.length - 1)) {
				if (frames.length > 0) cut(taken[taken.length - 1][0] + half());
				taken = [];
			} else if (taken.length === 2 && gap(1) > PAUSE * since) {
				// The first of the two was the last of what came before the pause.
				taken.shift();
			}
		}
		// The data is what it was as the edge came.
		taken.push([time, before[1] ?? 1, before[2] ?? 1]);
		if (taken.length < 8) continue;
		frames.push({
			from: taken[0][0] - half(),
			to: time + half(),
			kind: 'word',
			...(lines.mosi ? { value: word(1) } : {}),
			...(lines.miso ? { miso: word(2) } : {})
		});
		taken = [];
	}
	keep();
	return frames;
}

export const BAUD_RATES = [
	300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 38400, 57600, 115200, 230400, 250000, 500000, 1000000, 2000000
];

/**
 * The baud rate of these lines: the shortest a level lasted is one bit. Taken as
 * a standard rate where it is within 4 % of one: an Uno's 115200 is 2 % fast.
 */
export function detectBaud(lines: ReadonlyArray<Line | undefined>): number | null {
	return baudOf(Math.min(...lines.map((line) => (line ? shortestLevel(line.events) : Infinity))));
}

/** The shortest a level of these lasted: not counting what is too short to be a bit. */
export function shortestLevel(events: readonly DigitalTransition[]): number {
	let shortest = Infinity;
	for (let k = 1; k < events.length; k++) {
		const gap = events[k].time - events[k - 1].time;
		if (gap > 2e-7 && gap < shortest) shortest = gap;
	}
	return shortest;
}

export function baudOf(shortest: number): number | null {
	if (shortest === Infinity) return null;
	const rate = 1 / shortest;
	const near = BAUD_RATES.reduce((best, r) => (Math.abs(r - rate) < Math.abs(best - rate) ? r : best));
	return Math.abs(near - rate) / near < 0.04 ? near : Math.round(rate);
}

export function decodeUart(
	line: Line,
	{ bits, parity, stop }: Pick<DecodeSettings, 'bits' | 'parity' | 'stop'>,
	baud: number,
	/** How far the lines are known, and where what is kept of them begins. */
	span: { from: number; to: number },
	frames: Frame[] = [],
	mark = noMark()
): Frame[] {
	const keep = (at: number) => Object.assign(mark, { at, count: frames.length });
	const bit = 1 / baud;
	const { events, opening } = line;
	const at = (time: number) => {
		const k = firstAfter(events, time);
		return level(k === 0 ? opening : events[k - 1].state);
	};
	const checked = parity === 'none' ? 0 : 1;
	const length = 1 + bits + checked + stop;
	let k = 0;
	while (k < events.length) {
		const start = events[k].time;
		const was = level(k === 0 ? opening : events[k - 1].state);
		// A start bit: the line falls from idle, and is still low half a bit later.
		if (level(events[k].state) !== 0 || was !== 1 || at(start + bit / 2) !== 0) {
			// One whose half bit is still to come may yet be a start.
			if (start + bit / 2 <= span.to) keep(start);
			k++;
			continue;
		}
		const sample = (n: number) => at(start + (n + 0.5) * bit) ?? 1;
		const stops = start + (1 + bits + checked + 0.5) * bit;
		if (stops > span.to) break;
		let value = 0;
		let ones = 0;
		for (let n = 0; n < bits; n++) {
			const read = sample(1 + n);
			value |= read << n;
			ones += read;
		}
		const parityBit = checked ? sample(1 + bits) : 0;
		const framing = at(stops) === 0;
		const wrong = checked === 1 && (ones + parityBit) % 2 !== (parity === 'even' ? 0 : 1);
		const frame: Frame = {
			from: start,
			to: start + length * bit,
			kind: framing && value === 0 && parityBit === 0 ? 'break' : 'word',
			value,
			...(framing ? { error: 'framing' as const } : wrong ? { error: 'parity' as const } : {})
		};
		// What the memory begins in the middle of reads as a fault and is none.
		if (!(framing && frames.length === 0 && start - span.from < length * bit)) frames.push(frame);
		keep(stops);
		k = firstAfter(events, stops);
	}
	return frames;
}

/** Decode the lines as the settings say. Null where a line the protocol needs is not there. */
export function decode(settings: DecodeSettings, lines: Lines, span: { from: number; to: number }): Decoded | null {
	const done = (rows: Row[], baud?: number): Decoded => ({
		rows,
		errors: rows.reduce((sum, row) => sum + row.frames.filter((f) => f.error).length, 0),
		...(baud ? { baud } : {})
	});
	if (settings.protocol === 'i2c') {
		const { scl, sda } = lines;
		return scl && sda ? done([{ name: 'I²C', frames: decodeI2c(scl, sda) }]) : null;
	}
	if (settings.protocol === 'spi') {
		const { sck, mosi, miso, cs } = lines;
		if (!sck || (!mosi && !miso)) return null;
		return done([{ name: 'SPI', frames: decodeSpi({ sck, mosi, miso, cs }, settings) }]);
	}
	if (settings.protocol === 'uart') {
		const { tx, rx } = lines;
		if (!tx && !rx) return null;
		const baud = settings.baud || detectBaud([tx, rx]) || 9600;
		const rows: Row[] = [];
		if (tx) rows.push({ name: 'TX', frames: decodeUart(tx, settings, baud, span) });
		if (rx) rows.push({ name: 'RX', frames: decodeUart(rx, settings, baud, span) });
		return done(rows, baud);
	}
	return null;
}
