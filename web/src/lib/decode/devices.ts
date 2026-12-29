/**
 * What a logic analyzer reads off the one wire of a part: a 1-Wire bus with
 * DS18B20s, a DHT22 or DHT11, WS2812 pixels and a servo's pulses.
 *
 * Each decoder takes the edges one at a time and keeps what it is in the middle
 * of, so a run that comes in is read once. A time outside the part's data sheet
 * is an error that says what was measured: it is what one opens a decoder for.
 *
 * Only the panel, the reader and the command line import this: none of it is in
 * the first download.
 */

import type { LogicState } from '../engine';
import type { Frame, Row } from './decode';
import type { DecodeSettings, Protocol, Role } from './settings';

export type DeviceProtocol = Extract<Protocol, 'onewire' | 'dht' | 'ws2812' | 'servo'>;

export const DEVICES: Record<DeviceProtocol, { role: Role; row: Row['name'] }> = {
	onewire: { role: 'dq', row: '1-Wire' },
	dht: { role: 'data', row: 'DHT' },
	ws2812: { role: 'din', row: 'WS2812' },
	servo: { role: 'sig', row: 'Servo' }
};

export const isDevice = (protocol: Protocol): protocol is DeviceProtocol => protocol in DEVICES;

/** What a frame of one of these is. */
export type Item =
	| { is: 'reset' }
	| { is: 'presence' }
	/** No presence after a reset, or no answer after a start. */
	| { is: 'absent' }
	| { is: 'command'; of: 'rom' | 'function'; code: number }
	/** A sensor's ROM code, as `28-000001234567`. */
	| { is: 'rom'; id: string }
	/** A byte of a scratchpad; `celsius` once both of the temperature's are in. */
	| { is: 'byte'; value: number; celsius?: number }
	/** The CRC or the checksum byte. */
	| { is: 'check'; value: number; ok: boolean; celsius?: number }
	| { is: 'status'; ready: boolean }
	| { is: 'power'; external: boolean }
	| { is: 'start' }
	| { is: 'answer' }
	| { is: 'humidity'; value: number; bytes: [number, number] }
	| { is: 'temperature'; value: number; bytes: [number, number] }
	| { is: 'latch' }
	| { is: 'pixel'; index: number; rgb: number }
	/** `angle` is null for a pulse the servo takes for no position. */
	| { is: 'pulse'; us: number; angle: number | null };

/** What was out of time. */
export type Timed =
	| 'reset'
	| 'resetHigh'
	| 'presenceDelay'
	| 'presence'
	| 'slot'
	| 'low'
	| 'start'
	| 'release'
	| 'answerLow'
	| 'answerHigh'
	| 'bitLow'
	| 'high'
	| 'gap'
	| 'pulse'
	| 'pulseGap';

export interface Measured {
	of: Timed;
	/** In seconds. */
	s: number;
	/** The windows the data sheet allows, in seconds. */
	need: ReadonlyArray<readonly [number, number]>;
}

type Window = readonly [number, number];
const atLeast = (min: number): Window => [min, Infinity];

/**
 * A limit is met within 1 %: the 480 µs a sketch asks `delayMicroseconds` for
 * is 479.25 µs on a 16 MHz AVR, and parts take it.
 */
const SLACK = 0.01;

function judge(of: Timed, s: number, ...need: Window[]): Measured | undefined {
	const ok = need.some(([min, max]) => s >= min * (1 - SLACK) - 1e-9 && s <= max * (1 + SLACK) + 1e-9);
	return ok ? undefined : { of, s, need };
}

const us = 1e-6;
const ms = 1e-3;

function frame(from: number, to: number, item: Item, fault?: Measured, error?: Frame['error']): Frame {
	return {
		from,
		to,
		kind: 'device',
		item,
		...(fault ? { error: 'timing' as const, measured: fault } : error ? { error } : {})
	};
}

/** What a part's line does when nobody drives it: a pull-up holds a bus, and nothing holds the others. */
const FLOATS: Record<DeviceProtocol, 0 | 1> = { onewire: 1, dht: 1, ws2812: 0, servo: 0 };

export abstract class Decoder {
	/** The level of the line; null until it is known. */
	private level: 0 | 1 | null = null;

	constructor(private readonly floats: 0 | 1) {}

	private read(state: LogicState): 0 | 1 | null {
		return state === 'low' ? 0 : state === 'high' ? 1 : state === 'unknown' ? null : this.floats;
	}

	/** The level before the first of the edges to come. */
	opening(state: LogicState): void {
		this.level ??= this.read(state);
	}

	/** Take in the edges, and add to `out` what they finish. */
	feed(events: ReadonlyArray<{ time: number; state: LogicState }>, out: Frame[]): void {
		for (const { time, state } of events) {
			const next = this.read(state);
			if (next === null || next === this.level) continue;
			if (this.level !== null) this.edge(time, next, out);
			this.level = next;
		}
	}

	protected abstract edge(time: number, level: 0 | 1, out: Frame[]): void;

	/** What can be told of what is under way, the line being known up to `to`; none of it is taken as done. */
	open(to: number): Frame[] {
		return this.level === null ? [] : this.pending(to, this.level);
	}

	protected pending(_to: number, _level: 0 | 1): Frame[] {
		return [];
	}
}

/**
 * When a line that is low from the first went low: at the start of the run, or
 * at a time nobody has, for a line joined in mid-run. No low is measured then
 * until one is seen to begin.
 */
const startOf = (lost: boolean) => (lost ? NaN : 0);

// ---- 1-Wire ---------------------------------------------------------------

/** The DS18B20 data sheet's AC characteristics; a low past `RESET` is taken for a reset. */
const RESET = 300 * us;
const RESET_LOW = atLeast(480 * us);
const RESET_HIGH = atLeast(480 * us);
const PRESENCE_DELAY: Window = [15 * us, 60 * us];
const PRESENCE_LOW: Window = [60 * us, 240 * us];
/** A slot of 60 µs or more, and 1 µs of recovery. */
const SLOT = atLeast(61 * us);
const ONE_LOW: Window = [1 * us, 15 * us];
const ZERO_LOW: Window = [60 * us, 120 * us];
/** The sensor's bit is good for 15 µs from the start of the slot. */
const READ_AT = 15 * us;

export const ROM_COMMANDS: Record<number, string> = {
	0x33: 'Read ROM',
	0x55: 'Match ROM',
	0xcc: 'Skip ROM',
	0xf0: 'Search ROM',
	0xec: 'Alarm Search',
	0xa5: 'Resume',
	0x3c: 'Overdrive Skip ROM',
	0x69: 'Overdrive Match ROM'
};

export const FUNCTIONS: Record<number, string> = {
	0x44: 'Convert T',
	0x4e: 'Write Scratchpad',
	0xbe: 'Read Scratchpad',
	0x48: 'Copy Scratchpad',
	0xb8: 'Recall E²',
	0xb4: 'Read Power Supply'
};

/** Dallas's CRC-8: x⁸ + x⁵ + x⁴ + 1, lowest bit first. */
export function crc8(bytes: readonly number[]): number {
	let crc = 0;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >> 1) ^ 0x8c : crc >> 1;
	}
	return crc;
}

const hex2 = (value: number) => value.toString(16).toUpperCase().padStart(2, '0');

/** The temperature in the first two bytes of a scratchpad, at the resolution its fifth byte sets. */
function celsius(data: readonly number[]): number {
	const bits = data.length > 4 ? 9 + ((data[4] >> 5) & 3) : 12;
	const raw = ((data[1] << 8) | data[0]) << 16 >> 16;
	return (raw & ~((1 << (12 - bits)) - 1)) / 16;
}

type Phase = 'idle' | 'presence' | 'rom' | 'code' | 'search' | 'function' | 'read' | 'write' | 'status' | 'power' | 'raw';

class OneWire extends Decoder {
	private phase: Phase = 'idle';
	private fell: number;
	private released = 0;
	/** When the slot before began; NaN for the first after a reset. */
	private slotAt = NaN;
	private bits = 0;
	private value = 0;
	private began = 0;
	private ended = 0;
	private fault: Measured | undefined;
	/** The bytes of a ROM code or of a scratchpad. */
	private data: number[] = [];
	private codeFrom = 0;
	/** Of a search: which of a bit's three slots comes, and the bit read in the first. */
	private step = 0;
	private first = 0;
	/** Of a status: when the sensor was first asked, and when last. */
	private busy: [number, number] | null = null;

	constructor(lost: boolean) {
		super(FLOATS.onewire);
		this.fell = startOf(lost);
	}

	protected edge(time: number, level: 0 | 1, out: Frame[]): void {
		if (level === 0) {
			this.fell = time;
			return;
		}
		const low = time - this.fell;
		if (low >= RESET) {
			out.push(...this.cut(), frame(this.fell, time, { is: 'reset' }, judge('reset', low, RESET_LOW)));
			this.phase = 'presence';
			this.released = time;
			this.slotAt = NaN;
			this.bits = 0;
			this.data = [];
			this.busy = null;
			this.fault = undefined;
		} else if (this.phase === 'presence') {
			this.phase = 'rom';
			const delay = this.fell - this.released;
			if (delay < RESET) {
				const fault = judge('presenceDelay', delay, PRESENCE_DELAY) ?? judge('presence', low, PRESENCE_LOW);
				out.push(frame(this.fell, time, { is: 'presence' }, fault));
			} else {
				out.push(this.absent());
				this.slot(this.fell, time, low, out);
			}
		} else if (this.phase !== 'idle') {
			this.slot(this.fell, time, low, out);
		}
	}

	private absent(): Frame {
		return frame(this.released, this.released + RESET, { is: 'absent' }, undefined, 'silent');
	}

	/** What a reset breaks off: a ROM code or a byte half read, or a status never seen done. */
	private cut(): Frame[] {
		const byte = this.bits > 0;
		// A ROM code, sent or searched for, is cut as a whole.
		const code =
			(this.phase === 'code' && this.data.length > 0) || (this.phase === 'search' && (byte || this.data.length > 0 || this.step > 0));
		if (code || byte) return [{ from: code ? this.codeFrom : this.began, to: this.ended, kind: 'partial', error: 'partial' }];
		if (this.phase === 'status' && this.busy) return [frame(this.busy[0], this.busy[1], { is: 'status', ready: false })];
		return [];
	}

	protected override pending(to: number, level: 0 | 1): Frame[] {
		if (this.phase === 'presence') return level === 1 && to - this.released > RESET ? [this.absent()] : [];
		if (this.phase === 'status' && this.busy) return [frame(this.busy[0], this.busy[1], { is: 'status', ready: false })];
		return [];
	}

	private slot(from: number, to: number, low: number, out: Frame[]): void {
		if (this.phase === 'status' || this.phase === 'power') {
			const fault = this.timing(from, low, false);
			const one = low < READ_AT;
			if (this.phase === 'power') {
				out.push(frame(from, to, { is: 'power', external: one }, fault));
				this.phase = 'raw';
				return;
			}
			this.busy ??= [from, to];
			this.busy[1] = to;
			if (one) {
				out.push(frame(this.busy[0], to, { is: 'status', ready: true }, fault));
				this.busy = null;
				this.phase = 'idle';
			}
			return;
		}
		const reading = this.phase === 'read' || (this.phase === 'code' && this.step === 1) || (this.phase === 'search' && this.step < 2);
		this.fault ??= this.timing(from, low, !reading);
		const bit = reading || low < 30 * us ? Number(low < READ_AT) : 0;
		this.ended = to;
		if (this.phase === 'search') {
			this.search(bit, from, to, out);
			return;
		}
		if (this.bits === 0) {
			this.began = from;
			this.value = 0;
		}
		this.value |= bit << this.bits;
		if (++this.bits < 8) return;
		this.bits = 0;
		const fault = this.fault;
		this.fault = undefined;
		this.byte(this.value, to, fault, out);
	}

	/** What a slot has wrong with its times. `written` is one whose low is the host's alone. */
	private timing(from: number, low: number, written: boolean): Measured | undefined {
		const spacing = Number.isNaN(this.slotAt)
			? judge('resetHigh', from - this.released, RESET_HIGH)
			: judge('slot', from - this.slotAt, SLOT);
		this.slotAt = from;
		return spacing ?? (written ? judge('low', low, ONE_LOW, ZERO_LOW) : judge('low', low, [ONE_LOW[0], ZERO_LOW[1]]));
	}

	private search(bit: number, from: number, to: number, out: Frame[]): void {
		if (this.data.length === 0 && this.bits === 0 && this.step === 0) this.codeFrom = from;
		if (this.step === 0) this.first = bit;
		else if (this.step === 1 && this.first === 1 && bit === 1) {
			// Both a 1: no sensor took part.
			out.push(frame(this.codeFrom, to, { is: 'absent' }, undefined, 'silent'));
			this.phase = 'idle';
		} else if (this.step === 2) {
			if (this.bits === 0) this.value = 0;
			this.value |= bit << this.bits;
			if (++this.bits === 8) {
				this.bits = 0;
				this.data.push(this.value);
				if (this.data.length === 8) {
					out.push(this.rom(to));
					this.phase = 'idle';
				}
			}
		}
		this.step = (this.step + 1) % 3;
	}

	private rom(to: number): Frame {
		const [family, ...rest] = this.data;
		const id = `${hex2(family)}-${rest.slice(0, 6).reverse().map(hex2).join('')}`;
		const good = crc8(this.data.slice(0, 7)) === this.data[7];
		const fault = this.fault;
		this.fault = undefined;
		this.data = [];
		return frame(this.codeFrom, to, { is: 'rom', id }, fault, good ? undefined : 'crc');
	}

	private byte(value: number, to: number, fault: Measured | undefined, out: Frame[]): void {
		const from = this.began;
		switch (this.phase) {
			case 'rom': {
				out.push(frame(from, to, { is: 'command', of: 'rom', code: value }, fault));
				this.step = value === 0x33 ? 1 : 0;
				this.data = [];
				if (value === 0x33 || value === 0x55 || value === 0x69) this.phase = 'code';
				else if (value === 0xcc || value === 0x3c || value === 0xa5) this.phase = 'function';
				else if (value === 0xf0 || value === 0xec) this.phase = 'search';
				else this.phase = 'raw';
				break;
			}
			case 'code': {
				if (this.data.length === 0) this.codeFrom = from;
				this.fault ??= fault;
				this.data.push(value);
				if (this.data.length === 8) {
					out.push(this.rom(to));
					this.phase = 'function';
				}
				break;
			}
			case 'function': {
				out.push(frame(from, to, { is: 'command', of: 'function', code: value }, fault));
				this.data = [];
				this.phase =
					value === 0xbe ? 'read'
					: value === 0x4e ? 'write'
					: value === 0x44 || value === 0x48 || value === 0xb8 ? 'status'
					: value === 0xb4 ? 'power'
					: 'raw';
				break;
			}
			case 'read': {
				this.data.push(value);
				const n = this.data.length;
				if (n === 9) {
					const ok = crc8(this.data.slice(0, 8)) === value;
					const item: Item = { is: 'check', value, ok, celsius: celsius(this.data) };
					out.push(frame(from, to, item, fault, ok ? undefined : 'crc'));
					this.phase = 'raw';
				} else {
					out.push(frame(from, to, { is: 'byte', value, ...(n === 2 ? { celsius: celsius(this.data) } : {}) }, fault));
				}
				break;
			}
			default: {
				out.push(frame(from, to, { is: 'byte', value }, fault));
				if (this.phase === 'write' && this.data.push(value) === 3) this.phase = 'raw';
			}
		}
	}
}

// ---- DHT22 and DHT11 -------------------------------------------------------

/** Aosong's AM2302 manual V1.1 and DHT11 manual V1.3: the start, and the sensor's answer and bits. */
const DHT = {
	dht22: {
		start: [0.8 * ms, 20 * ms],
		release: [20 * us, 200 * us],
		answerLow: [75 * us, 85 * us],
		answerHigh: [75 * us, 85 * us],
		bitLow: [48 * us, 55 * us],
		zero: [22 * us, 30 * us],
		one: [68 * us, 75 * us]
	},
	dht11: {
		start: [18 * ms, 30 * ms],
		release: [10 * us, 20 * us],
		answerLow: [81 * us, 85 * us],
		answerHigh: [85 * us, 88 * us],
		bitLow: [52 * us, 56 * us],
		zero: [23 * us, 27 * us],
		one: [68 * us, 74 * us]
	}
} as const satisfies Record<string, Record<string, Window>>;

/** A low this long is a host asking: no bit of the sensor's is near it. */
const START = 500 * us;
/** With no edge for this long after a start, or between bits, there is no answer. */
const SILENT = 300 * us;
/** A high past this is a 1. */
const ONE = 48 * us;

class Dht extends Decoder {
	private phase: 'idle' | 'release' | 'answer' | 'bits' = 'idle';
	private fell: number;
	private rose = 0;
	private released = 0;
	private answered = 0;
	private bits = 0;
	private bytes: number[] = [];
	private value = 0;
	/** When the pair of bytes under way began. */
	private began = 0;
	private fault: Measured | undefined;

	constructor(private readonly sensor: 'dht22' | 'dht11', lost: boolean) {
		super(FLOATS.dht);
		this.fell = startOf(lost);
	}

	private absent(): Frame {
		return frame(this.released, this.released + SILENT, { is: 'absent' }, undefined, 'silent');
	}

	private cut(): Frame[] {
		if (this.phase === 'release') return [this.absent()];
		if (this.phase !== 'bits') return [];
		return [{ from: this.began, to: this.rose, kind: 'partial', error: 'partial' }];
	}

	protected edge(time: number, level: 0 | 1, out: Frame[]): void {
		const limits = DHT[this.sensor];
		if (level === 1) {
			const low = time - this.fell;
			this.rose = time;
			if (low >= START) {
				out.push(...this.cut(), frame(this.fell, time, { is: 'start' }, judge('start', low, limits.start)));
				this.phase = 'release';
				this.released = time;
				this.fault = undefined;
			} else if (this.phase === 'answer') {
				this.fault ??= judge('answerLow', low, limits.answerLow);
			} else if (this.phase === 'bits') {
				this.fault ??= judge('bitLow', low, limits.bitLow);
			}
			return;
		}
		const high = time - this.rose;
		this.fell = time;
		if (this.phase === 'release') {
			if (time - this.released > SILENT) {
				out.push(this.absent());
				this.phase = 'idle';
				return;
			}
			this.fault = judge('release', time - this.released, limits.release);
			this.phase = 'answer';
			this.answered = time;
		} else if (this.phase === 'answer') {
			this.fault ??= judge('answerHigh', high, limits.answerHigh);
			out.push(frame(this.answered, time, { is: 'answer' }, this.fault));
			this.fault = undefined;
			this.phase = 'bits';
			this.bits = 0;
			this.bytes = [];
			this.began = time;
		} else if (this.phase === 'bits') {
			this.fault ??= judge('high', high, limits.zero, limits.one);
			this.value = (this.value << 1) | Number(high > ONE);
			if (++this.bits % 8 !== 0) return;
			this.bytes.push(this.value & 0xff);
			this.value = 0;
			if (this.bytes.length === 2 || this.bytes.length === 4) this.reading(time, out);
			else if (this.bytes.length === 5) {
				const [a, b, c, d, sum] = this.bytes;
				const ok = ((a + b + c + d) & 0xff) === sum;
				out.push(frame(this.began, time, { is: 'check', value: sum, ok }, this.fault, ok ? undefined : 'checksum'));
				this.fault = undefined;
				this.phase = 'idle';
			}
		}
	}

	/** The humidity or the temperature, as the two bytes just read say. */
	private reading(to: number, out: Frame[]): void {
		const [first, second] = this.bytes.slice(-2);
		const humidity = this.bytes.length === 2;
		let value: number;
		if (this.sensor === 'dht22') {
			value = (((humidity ? first : first & 0x7f) << 8) | second) / 10;
			if (!humidity && first & 0x80) value = -value;
		} else {
			value = first + (humidity ? second : second & 0x7f) / 10;
			if (!humidity && second & 0x80) value = -value;
		}
		const item: Item = { is: humidity ? 'humidity' : 'temperature', value, bytes: [first, second] };
		out.push(frame(this.began, to, item, this.fault));
		this.fault = undefined;
		this.began = to;
	}

	protected override pending(to: number, level: 0 | 1): Frame[] {
		if (level !== 1 || to - this.rose <= SILENT) return [];
		return this.cut();
	}
}

// ---- WS2812 ----------------------------------------------------------------

/** Worldsemi's WS2812B-V5 data sheet: the high of a 0 and of a 1, and the low that latches. */
const T0H: Window = [220e-9, 380e-9];
const T1H: Window = [580e-9, 1e-6];
const LATCH = 280 * us;
/** A WS2812 before the V5 latches at this: a gap this long that is no reset is a fault. */
const OLD_LATCH = 50 * us;
const DECISION = 480e-9;

class Pixels extends Decoder {
	private rose = NaN;
	private fell: number;
	private bits = 0;
	private value = 0;
	private began = 0;
	private index = 0;
	private fault: Measured | undefined;

	/** `lost` is a line joined in mid-run: no pixel has a number until a reset. */
	constructor(private lost: boolean) {
		super(FLOATS.ws2812);
		this.fell = lost ? NaN : -Infinity;
	}

	private cut(to: number): Frame[] {
		return this.bits > 0 ? [{ from: this.began, to, kind: 'partial', error: 'partial' }] : [];
	}

	private sent(): boolean {
		return this.index > 0 || this.bits > 0;
	}

	protected edge(time: number, level: 0 | 1, out: Frame[]): void {
		if (level === 1) {
			const low = time - this.fell;
			this.rose = time;
			if (low >= LATCH) {
				if (this.sent() && !this.lost) out.push(...this.cut(this.fell), frame(this.fell, time, { is: 'latch' }));
				this.lost = false;
				this.bits = 0;
				this.index = 0;
				this.fault = undefined;
			} else if (low >= OLD_LATCH && this.sent()) {
				this.fault ??= { of: 'gap', s: low, need: [[0, OLD_LATCH], atLeast(LATCH)] };
			}
			return;
		}
		this.fell = time;
		if (Number.isNaN(this.rose)) return;
		const high = time - this.rose;
		if (this.lost) return;
		this.fault ??= judge('high', high, T0H, T1H);
		if (this.bits === 0) {
			this.began = this.rose;
			this.value = 0;
		}
		this.value = (this.value << 1) | Number(high > DECISION);
		if (++this.bits < 24) return;
		this.bits = 0;
		// Green, red, blue on the wire.
		const [g, r, b] = [this.value >> 16, (this.value >> 8) & 0xff, this.value & 0xff];
		out.push(frame(this.began, time, { is: 'pixel', index: this.index++, rgb: (r << 16) | (g << 8) | b }, this.fault));
		this.fault = undefined;
	}

	protected override pending(to: number, level: 0 | 1): Frame[] {
		if (level !== 0 || this.lost || !this.sent() || to - this.fell < LATCH) return [];
		return [...this.cut(this.fell), frame(this.fell, to, { is: 'latch' })];
	}
}

// ---- servo -------------------------------------------------------------------

/** As the engine's servo takes them: the Arduino Servo library's travel, and what is a position at all. */
const AT_0 = 544 * us;
const AT_180 = 2400 * us;
const PULSE: Window = [400 * us, 2600 * us];
const PULSE_GAP = atLeast(3 * ms);

class Servo extends Decoder {
	private rose = NaN;
	private fell = -Infinity;

	constructor() {
		super(FLOATS.servo);
	}

	protected edge(time: number, level: 0 | 1, out: Frame[]): void {
		if (level === 1) {
			this.rose = time;
			return;
		}
		const gap = this.rose - this.fell;
		this.fell = time;
		if (Number.isNaN(this.rose)) return;
		const width = time - this.rose;
		// Exact limits: the servo itself takes a pulse or it does not.
		const fault: Measured | undefined =
			width < PULSE[0] || width > PULSE[1] ? { of: 'pulse', s: width, need: [PULSE] }
			: gap < PULSE_GAP[0] ? { of: 'pulseGap', s: gap, need: [PULSE_GAP] }
			: undefined;
		const angle = fault ? null : Math.min(Math.max(((width - AT_0) / (AT_180 - AT_0)) * 180, 0), 180);
		out.push(frame(this.rose, time, { is: 'pulse', us: width / us, angle }, fault));
	}
}

/** A decoder of the protocol; `lost` where what is read begins in mid-run. */
export function decoderFor(protocol: DeviceProtocol, { sensor }: Pick<DecodeSettings, 'sensor'>, lost = false): Decoder {
	if (protocol === 'onewire') return new OneWire(lost);
	if (protocol === 'dht') return new Dht(sensor ?? 'dht22', lost);
	if (protocol === 'ws2812') return new Pixels(lost);
	return new Servo();
}
