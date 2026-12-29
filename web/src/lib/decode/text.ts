/** A frame in words: what a box says, at the width it has, and what the list says. */

import { t } from '../i18n';
import { formatWithUnit } from '../units';
import type { Frame } from './decode';
import { deviceBox, deviceList, measured } from './devices-text';
import type { Protocol } from './settings';

export const hex = (value: number) => `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;
const bare = (value: number) => value.toString(16).toUpperCase().padStart(2, '0');
/** A character that can be printed, in quotes. */
const letter = (value: number) => (value >= 32 && value < 127 ? `'${String.fromCharCode(value)}'` : '');

/** What a box says, from the fullest to the barest: the first that fits is written in it. */
export function boxText(frame: Frame, protocol: Protocol): string[] {
	const fault = frame.error ? ' !' : '';
	switch (frame.kind) {
		case 'device':
			return deviceBox(frame.item!, fault);
		case 'start':
			return ['START', 'S'];
		case 'restart':
			return ['RESTART', 'Sr'];
		case 'stop':
			return ['STOP', 'P'];
		case 'partial':
			return ['?', '!'];
		case 'unread':
			return [t('not read'), '…'];
		case 'unsure':
			return ['?'];
		case 'break':
			return ['BREAK', '!'];
		case 'address': {
			const way = frame.read ? 'R' : 'W';
			const ack = frame.ack ? 'ACK' : 'NACK';
			return [`${way} ${hex(frame.value!)} ${ack}`, `${way} ${bare(frame.value!)}${fault}`, `${bare(frame.value!)}${fault}`, ...(fault ? ['!'] : [])];
		}
		case 'data': {
			const ack = frame.ack ? 'ACK' : 'NACK';
			return [`${hex(frame.value!)} ${ack}`, `${bare(frame.value!)}${fault}`, ...(fault ? ['!'] : [])];
		}
		case 'word': {
			if (protocol === 'uart') {
				const value = frame.value!;
				return [`${hex(value)} ${letter(value)}${fault}`.trim(), `${letter(value).slice(1, -1) || bare(value)}${fault}`, ...(fault ? ['!'] : [])];
			}
			const both = [frame.value, frame.miso].filter((v) => v !== undefined);
			return [both.map(hex).join(' / '), both.map(bare).join('/'), bare(both[0]!)];
		}
	}
}

/** What the list says of a frame. Null for the marks of a transfer, which it does not list. */
export function listText(frame: Frame, protocol: Protocol): string | null {
	const fault =
		frame.error === 'nack'
			? t('no ACK')
			: frame.error === 'framing'
				? t('framing error')
				: frame.error === 'parity'
					? t('parity error')
					: frame.error === 'partial'
						? t('incomplete byte')
						: '';
	const ack = frame.error ? fault : frame.ack ? 'ACK' : 'NACK';
	switch (frame.kind) {
		// A fault of a part's frame: what was measured; its CRC or its silence says itself.
		case 'device': {
			const item = frame.item!;
			if (!frame.measured) return deviceList(item, protocol);
			// A mark with no value of its own gives its place to what was measured, which names it.
			const mark = item.is === 'start' || item.is === 'answer' || item.is === 'reset' || item.is === 'presence';
			return mark ? measured(frame.measured) : `${deviceList(item, protocol)}  ${measured(frame.measured)}`;
		}
		case 'start':
		case 'restart':
		case 'stop':
			return null;
		case 'partial':
			return fault;
		case 'unread':
			return t('not read');
		case 'unsure':
			return t('may be out of step');
		case 'break':
			return `BREAK, ${fault}`;
		case 'address':
			return `${frame.read ? t('Read') : t('Write')} ${hex(frame.value!)}, ${ack}`;
		case 'data':
			return `  ${hex(frame.value!)}, ${ack}`;
		case 'word': {
			if (protocol === 'uart') return [hex(frame.value!), letter(frame.value!), fault].filter(Boolean).join(' ');
			const parts = [];
			if (frame.value !== undefined) parts.push(`MOSI ${hex(frame.value)}`);
			if (frame.miso !== undefined) parts.push(`MISO ${hex(frame.miso)}`);
			return parts.join('  ');
		}
	}
}

/**
 * The least time between two frames of one line, for `timeLabel` to write as many
 * digits as tell them apart: a byte of SPI takes a microsecond of a run of seconds.
 */
export function listStep(rows: ReadonlyArray<{ row: string; frame: Frame }>): number {
	const last = new Map<string, number>();
	let step = Infinity;
	for (const { row, frame } of rows) {
		const gap = frame.from - (last.get(row) ?? -Infinity);
		if (gap > 0 && gap < step) step = gap;
		last.set(row, frame.from);
	}
	return step;
}

const UNITS: Record<string, number> = { s: 1, ms: 1e-3, µs: 1e-6, ns: 1e-9 };

/**
 * The times down a list, in one unit and to one number of places, so that they
 * line up: as many places as tell apart two frames of a line.
 */
export function listTimes(rows: ReadonlyArray<{ row: string; frame: Frame }>): string[] {
	const latest = Math.max(0, ...rows.map(({ frame }) => frame.from));
	const unit = formatWithUnit(latest, 's', 3).split(' ')[1];
	const scale = UNITS[unit] ?? 1;
	const step = listStep(rows);
	const places = Number.isFinite(step) ? Math.min(Math.max(Math.ceil(-Math.log10(step / scale)), 0), 9) : 3;
	const numbers = rows.map(({ frame }) => (frame.from / scale).toFixed(places));
	const width = Math.max(0, ...numbers.map((n) => n.length));
	return numbers.map((n) => `${n.padStart(width)} ${unit}`);
}
