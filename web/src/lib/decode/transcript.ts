/**
 * A decoded bus as lines of text, a transfer to a line: what the command line
 * and an agent read in place of the boxes.
 */

import type { Decoded, Frame, Row } from './decode';
import { hex } from './text';

export interface Line {
	time_s: number;
	text: string;
}

const FAULT: Record<NonNullable<Frame['error']>, string> = {
	nack: 'no ACK',
	framing: 'framing error',
	parity: 'parity error',
	partial: 'incomplete byte'
};

/** The most bytes on a line: a longer transfer goes on to the next. */
const WIDE = 16;

const byte = (value: number) => value.toString(16).toUpperCase().padStart(2, '0');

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

/** Every transfer of every line, in time order. */
export function transcript({ rows }: Decoded): Line[] {
	const by = { 'I²C': i2c, SPI: spi, TX: uart, RX: uart };
	return rows.flatMap((row) => by[row.name](row)).sort((a, b) => a.time_s - b.time_s);
}
