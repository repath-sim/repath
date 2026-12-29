/** A part's frames in words: what a box says, what the list says, and what was out of time. */

import { t } from '../i18n';
import { formatWithUnit } from '../units';
import { FUNCTIONS, ROM_COMMANDS, type Item, type Measured, type Timed } from './devices';

export const byte = (value: number) => value.toString(16).toUpperCase().padStart(2, '0');
export const colour = (rgb: number) => `#${rgb.toString(16).toUpperCase().padStart(6, '0')}`;
export const degrees = (value: number) => `${Number(value.toFixed(4))} °C`;

export const commandName = (item: Extract<Item, { is: 'command' }>) =>
	(item.of === 'rom' ? ROM_COMMANDS : FUNCTIONS)[item.code] ?? `0x${byte(item.code)}`;

const time = (s: number) => formatWithUnit(s, 's', 3);

/** `≥ 480 µs`, `15 µs–60 µs`: what the data sheet allows. */
export const allowed = ({ need }: Measured) =>
	need
		.map(([min, max]) => (max === Infinity ? `≥ ${time(min)}` : min === 0 ? `≤ ${time(max)}` : `${time(min)}–${time(max)}`))
		.join(' / ');

/** What was measured. */
export function measured({ of, s }: Measured): string {
	const names: Record<Timed, () => string> = {
		reset: () => t('Reset low'),
		resetHigh: () => t('Reset high'),
		presenceDelay: () => t('Presence delay'),
		presence: () => t('Presence low'),
		slot: () => t('Slot'),
		low: () => t('Slot low'),
		start: () => t('Start low'),
		release: () => t('Release'),
		answerLow: () => t('Answer low'),
		answerHigh: () => t('Answer high'),
		bitLow: () => t('Bit low'),
		high: () => t('Bit high'),
		gap: () => t('Gap'),
		pulse: () => t('Pulse'),
		pulseGap: () => t('Low before pulse')
	};
	return `${names[of]()} ${time(s)}`;
}

/** What a box says, from the fullest to the barest. */
export function deviceBox(item: Item, fault: string): string[] {
	switch (item.is) {
		case 'reset':
		case 'latch':
			return ['RESET', 'R'].map((text) => `${text}${fault}`);
		case 'presence':
			return ['PRESENCE', 'P'].map((text) => `${text}${fault}`);
		case 'absent':
			return [t('no answer'), '?'];
		case 'command':
			return [`${commandName(item)} 0x${byte(item.code)}${fault}`, `${commandName(item)}${fault}`, `${byte(item.code)}${fault}`];
		case 'rom':
			return [`ROM ${item.id}${fault}`, `${item.id}${fault}`, `ROM${fault}`];
		case 'byte':
			return [...(item.celsius === undefined ? [] : [`0x${byte(item.value)} ${degrees(item.celsius)}${fault}`]), `0x${byte(item.value)}${fault}`, `${byte(item.value)}${fault}`];
		case 'check':
			return [`0x${byte(item.value)} ${item.ok ? 'OK' : '✗'}`, item.ok ? 'OK' : '✗'];
		case 'status':
			return [item.ready ? t('Ready') : t('Busy')];
		case 'power':
			return [item.external ? t('External power') : t('Parasite power')];
		case 'start':
			return ['START', 'S'].map((text) => `${text}${fault}`);
		case 'answer':
			return ['ACK', 'A'].map((text) => `${text}${fault}`);
		case 'humidity':
			return [`${item.value.toFixed(1)} %RH${fault}`, `${item.value.toFixed(0)}%${fault}`];
		case 'temperature':
			return [`${item.value.toFixed(1)} °C${fault}`, `${item.value.toFixed(0)}°${fault}`];
		case 'pixel':
			return [`${item.index} ${colour(item.rgb)}${fault}`, `${colour(item.rgb)}${fault}`, `${item.index}${fault}`];
		case 'pulse':
			return item.angle === null
				? [`${item.us.toFixed(0)} µs${fault}`, '!']
				: [`${item.us.toFixed(0)} µs ${item.angle.toFixed(0)}°`, `${item.angle.toFixed(0)}°`];
	}
}

/** What the list says of a part's frame, faults aside. `wire` is the protocol it is of. */
export function deviceList(item: Item, wire: string): string {
	switch (item.is) {
		case 'reset':
		case 'latch':
			return t('Reset pulse');
		case 'presence':
			return t('Presence');
		case 'absent':
			return wire === 'dht' ? t('no answer') : t('no presence');
		case 'command':
			return `${commandName(item)} 0x${byte(item.code)}`;
		case 'rom':
			return `ROM ${item.id}`;
		case 'byte':
			return `  0x${byte(item.value)}${item.celsius === undefined ? '' : `  ${degrees(item.celsius)}`}`;
		case 'check': {
			const word =
				wire === 'dht' ? (item.ok ? t('checksum OK') : t('checksum wrong')) : item.ok ? t('CRC OK') : t('CRC wrong');
			return `  0x${byte(item.value)}  ${word}${item.celsius === undefined ? '' : `  ${degrees(item.celsius)}`}`;
		}
		case 'status':
			return item.ready ? t('Ready') : t('Busy');
		case 'power':
			return item.external ? t('External power') : t('Parasite power');
		case 'start':
			return t('Start');
		case 'answer':
			return t('Answer');
		case 'humidity':
			return `${t('Humidity')} ${item.value.toFixed(1)} %RH`;
		case 'temperature':
			return `${t('Temperature')} ${item.value.toFixed(1)} °C`;
		case 'pixel':
			return `${String(item.index).padStart(2)}  ${colour(item.rgb)}`;
		case 'pulse':
			return item.angle === null ? `${item.us.toFixed(0)} µs  ${t('not a position')}` : `${item.us.toFixed(0)} µs  ${item.angle.toFixed(1)}°`;
	}
}
