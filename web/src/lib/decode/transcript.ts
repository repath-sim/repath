/**
 * A decoded bus as lines of text, a transfer to a line: what the command line
 * and an agent read in place of the boxes.
 */

import type { Decoded, Frame, Row } from './decode';
import { allowed, byte, colour, degrees, deviceList, measured } from './devices-text';
import { hex } from './text';
import { formatWithUnit } from '../units';

export interface Line {
	time_s: number;
	text: string;
}

const FAULT: Record<NonNullable<Frame['error']>, string> = {
	nack: 'no ACK',
	framing: 'framing error',
	parity: 'parity error',
	partial: 'incomplete byte',
	timing: 'out of time',
	crc: 'CRC wrong',
	checksum: 'checksum wrong',
	silent: 'no answer'
};

/** The most bytes on a line: a longer transfer goes on to the next. */
const WIDE = 16;

function i2c({ frames }: Row): Line[] {
	const out: Line[] = [];
	let line: { time_s: number; head: string; bytes: string[] } | null = null;
	const flush = (end = '') => {
		if (line) out.push({ time_s: line.time_s, text: [line.head, line.bytes.join(' '), end].filter(Boolean).join(' ') });
		line = null;
	};
	for (const frame of frames) {
		if (frame.kind === 'start' || frame.kind === 'restart') {
			flush();
			line = { time_s: frame.from, head: frame.kind === 'start' ? 'S' : 'Sr', bytes: [] };
		} else if (frame.kind === 'stop') flush('P');
		else if (line) {
			if (frame.kind === 'address') {
				line.head += ` ${frame.read ? 'R' : 'W'} ${hex(frame.value!)}${frame.ack ? '' : ' NACK'}:`;
			} else if (frame.kind === 'data') {
				if (line.bytes.length === WIDE) {
					const head: string = line.head;
					flush('...');
					line = { time_s: frame.from, head: head.startsWith('...') ? head : `... ${head}`, bytes: [] };
				}
				line.bytes.push(`${byte(frame.value!)}${frame.ack ? '' : ' NACK'}`);
			} else line.bytes.push(`(${FAULT[frame.error!]})`);
		}
	}
	flush();
	return out;
}

/** Bytes this much further apart than one is long are two transfers. */
const APART = 4;

function spi({ frames }: Row): Line[] {
	const out: Line[] = [];
	let group: Frame[] = [];
	const flush = () => {
		if (group.length === 0) return;
		const column = (name: string, pick: (f: Frame) => number | undefined) =>
			group.some((f) => pick(f) !== undefined) ? `${name} ${group.map((f) => byte(pick(f) ?? 0)).join(' ')}` : '';
		out.push({
			time_s: group[0].from,
			text: [column('MOSI', (f) => f.value), column('MISO', (f) => f.miso)].filter(Boolean).join(' | ')
		});
		group = [];
	};
	for (const frame of frames) {
		const last = group[group.length - 1];
		if (last && (group.length === WIDE || frame.from - last.to > APART * (last.to - last.from))) flush();
		if (frame.kind === 'word') group.push(frame);
		else {
			flush();
			out.push({ time_s: frame.from, text: FAULT[frame.error!] });
		}
	}
	flush();
	return out;
}

/** A serial line as what it said, ended at each new line. */
function uart({ name, frames }: Row): Line[] {
	const out: Line[] = [];
	let text = '';
	let began = 0;
	let faults: string[] = [];
	const flush = () => {
		if (text === '' && faults.length === 0) return;
		out.push({ time_s: began, text: [`${name} ${JSON.stringify(text)}`, ...faults].join(', ') });
		text = '';
		faults = [];
	};
	for (const frame of frames) {
		// Marks of the plot's reader, which joins a run; a whole run has none.
		if (frame.kind === 'unread' || frame.kind === 'unsure') continue;
		if (text === '' && faults.length === 0) began = frame.from;
		if (frame.error) faults.push(`${FAULT[frame.error]} at ${hex(frame.value ?? 0)}`);
		else text += String.fromCharCode(frame.value!);
		if (frame.value === 10 || text.length === 80) flush();
	}
	flush();
	return out;
}

/** What was out of time, and what the data sheet allows; nothing where the frame has no such fault. */
const late = ({ measured: fault }: Frame) => (fault ? ` (${measured(fault)}, permitted ${allowed(fault)})` : '');

/** A part's frames, a line from each frame that `starts` one to the next. */
function device({ frames }: Row, wire: string, starts: (frame: Frame) => boolean): Line[] {
	const out: Line[] = [];
	let line: { time_s: number; words: string[] } | null = null;
	/** Of a scratchpad: said once, at its end, whether all of it was read or only two bytes. */
	let temperature: number | undefined;
	const flush = () => {
		if (line) out.push({ time_s: line.time_s, text: [...line.words, ...(temperature === undefined ? [] : [degrees(temperature)])].join(', ') });
		line = null;
		temperature = undefined;
	};
	/** Bytes run on with a space, as a dump does; anything else is a part of its own. */
	let dump = false;
	for (const frame of frames) {
		if (starts(frame)) flush();
		line ??= { time_s: frame.from, words: [] };
		const { item } = frame;
		if (!item) {
			line.words.push(FAULT[frame.error!]);
			dump = false;
		} else if (item.is === 'byte' || (item.is === 'check' && wire === 'onewire')) {
			const text = [byte(item.value), item.is === 'check' ? (item.ok ? 'CRC OK' : 'CRC wrong') : ''].filter(Boolean).join(' ');
			if (dump) line.words[line.words.length - 1] += ` ${text}`;
			else line.words.push(`data ${text}`);
			dump = true;
			temperature = item.celsius ?? temperature;
			line.words[line.words.length - 1] += late(frame);
		} else {
			dump = false;
			let text = deviceList(item, wire).trim().replace(/\s+/g, ' ');
			if (item.is === 'rom') text += frame.error === 'crc' ? ' CRC wrong' : ' CRC OK';
			if (item.is === 'start') text += ` ${formatWithUnit(frame.to - frame.from, 's', 3)}`;
			line.words.push(text + late(frame));
		}
	}
	flush();
	return out;
}

/** A frame of pixels to a line, sixteen colours at most on each. */
function pixels({ frames }: Row): Line[] {
	const out: Line[] = [];
	let line: { time_s: number; first: number; colours: string[] } | null = null;
	const flush = (end = '') => {
		if (line) {
			const { time_s, first, colours } = line;
			const which = colours.length > 1 ? `pixels ${first}–${first + colours.length - 1}` : `pixel ${first}`;
			out.push({ time_s, text: [`${which}: ${colours.join(' ')}`, end].filter(Boolean).join(', ') });
		} else if (end) out.push({ time_s: 0, text: end });
		line = null;
	};
	for (const frame of frames) {
		if (frame.item?.is === 'latch') flush('reset');
		else if (frame.item?.is === 'pixel') {
			if (line?.colours.length === WIDE) flush();
			line ??= { time_s: frame.from, first: frame.item.index, colours: [] };
			line.colours.push(colour(frame.item.rgb) + late(frame));
		} else flush(FAULT[frame.error!]);
	}
	flush();
	return out;
}

/** Pulses alike, one after another, are one line. */
function servo({ frames }: Row): Line[] {
	const out: Line[] = [];
	let same: Frame[] = [];
	const us = (frame: Frame) => (frame.item?.is === 'pulse' ? frame.item.us : 0);
	const flush = () => {
		if (same.length === 0) return;
		const [first] = same;
		const every = same.length > 1 ? (same.at(-1)!.from - first.from) / (same.length - 1) : 0;
		const words = [
			`pulse ${deviceList(first.item!, 'servo').trim().replace(/\s+/g, ' ')}${late(first)}`,
			...(every ? [`${same.length} times, every ${formatWithUnit(every, 's', 3)}`] : [])
		];
		out.push({ time_s: first.from, text: words.join(', ') });
		same = [];
	};
	for (const frame of frames) {
		if (same.length > 0 && (Math.abs(us(frame) - us(same[0])) >= 1 || frame.measured?.of !== same[0].measured?.of)) flush();
		same.push(frame);
	}
	flush();
	return out;
}

/** Every transfer of every line, in time order. */
export function transcript({ rows }: Decoded): Line[] {
	const by: Record<Row['name'], (row: Row) => Line[]> = {
		'I²C': i2c,
		SPI: spi,
		TX: uart,
		RX: uart,
		'1-Wire': (row) => device(row, 'onewire', (frame) => frame.item?.is === 'reset'),
		DHT: (row) => device(row, 'dht', (frame) => frame.item?.is === 'start'),
		WS2812: pixels,
		Servo: servo
	};
	return rows.flatMap((row) => by[row.name](row)).sort((a, b) => a.time_s - b.time_s);
}
