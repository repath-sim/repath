/** Reading a bus off a run: which nets its lines are on, and what was on them. */

import { decode, type Lines } from '$lib/decode/decode';
import { DEFAULT_DECODE, ROLES, type DecodeSettings, type Protocol, type Role } from '$lib/decode/settings';
import { suggestDevices } from '$lib/decode/devices-suggest';
import { suggest, wiredFirst } from '$lib/decode/suggest';
import { transcript } from '$lib/decode/transcript';
import type { DigitalTransition } from '$lib/engine';
import { levelSignal } from '$lib/schematic/netlist';
import { pinKey } from '$lib/schematic/nets';
import { netCalled, type Circuit } from './circuit';
import { choices, type Fault } from './faults';

/** The transfers an answer has room for. */
const TRANSFERS = 100;

export interface DecodedReport {
	protocol: Protocol;
	/** The pin or net each line was read from. */
	lines: Partial<Record<Role, string>>;
	baud?: number;
	errors: number;
	/** A line of text for each transfer, the first hundred. */
	transfers: Array<{ time_s: number; text: string }>;
	/** How many there were, where not all are here. */
	of?: number;
}

export interface Planned {
	settings: DecodeSettings;
	lines: Partial<Record<Role, { name: string; net: string }>>;
}

/** What else a bus can be told, and what it may be told to. */
const FORMAT: Record<string, readonly string[] | RegExp> = {
	mode: ['0', '1', '2', '3'],
	order: ['msb', 'lsb'],
	baud: /^[1-9]\d{1,6}$/,
	bits: ['5', '6', '7', '8', '9'],
	parity: ['none', 'even', 'odd'],
	stop: ['1', '2'],
	sensor: ['dht22', 'dht11']
};
/** The lines each protocol cannot be read without, and how they are asked for. */
const NEEDS: Record<Protocol, [(lines: Planned['lines']) => unknown, string]> = {
	i2c: [(l) => l.sda && l.scl, 'sda and scl'],
	spi: [(l) => l.sck && (l.mosi || l.miso), 'sck, and mosi or miso'],
	uart: [(l) => l.tx || l.rx, 'tx or rx'],
	onewire: [(l) => l.dq, 'dq'],
	dht: [(l) => l.data, 'data'],
	ws2812: [(l) => l.din, 'din'],
	servo: [(l) => l.sig, 'sig']
};
const PROTOCOLS = Object.keys(ROLES) as Protocol[];

/** `spi sck=U1.D13 mode=3` taken apart; what is wrong with it goes to `faults`. */
function parse(entry: string, at: string, faults: Fault[]) {
	const [first = '', ...words] = entry.trim().split(/\s+/);
	const protocol = PROTOCOLS.find((p) => p === first.toLowerCase());
	const lines: Partial<Record<Role, string>> = {};
	const format: Partial<Record<keyof typeof FORMAT, string>> = {};
	const wrong = (message: string, valid: readonly string[]) => {
		faults.push({ code: 'invalid_field', at, message, valid: [...valid] });
	};
	if (!protocol) {
		wrong(`It has to begin with a protocol, not “${first}”.`, PROTOCOLS);
		return null;
	}
	const roles = ROLES[protocol] as readonly string[];
	for (const word of words) {
		const [key, value = ''] = word.split(/=(.*)/);
		if (roles.includes(key) && value) lines[key as Role] = value;
		else if (key in FORMAT) {
			const rule = FORMAT[key];
			if (rule instanceof RegExp ? rule.test(value) : rule.includes(value)) format[key] = value;
			else wrong(`${key} cannot be “${value}”.`, rule instanceof RegExp ? ['9600', '115200'] : rule);
		} else wrong(`“${word}” says nothing of ${first}.`, [...roles, ...Object.keys(FORMAT)].map((k) => `${k}=`));
	}
	return { protocol, lines, format };
}

/** The nets of each bus asked for. What cannot be read goes to `faults`. */
export function planDecoding(circuit: Circuit, asked: readonly string[], faults: Fault[]): Planned[] {
	const { compiled, nets, opened } = circuit;
	const { instances } = opened.schematic;
	const suggestions = [...suggest(instances, compiled.connectivity), ...suggestDevices(instances, compiled.connectivity)].sort(wiredFirst);
	const digital = (net: number | undefined) => (net === undefined ? undefined : levelSignal(compiled.names.get(net)));
	/** `pin:<instance>:<leg>` as `U1.D13` and the net's signal. */
	const fromHandle = (handle: string) => {
		const key = handle.slice(4);
		const instance = opened.schematic.instances.find((i) => key === pinKey(i.id, key.slice(i.id.length + 1)));
		const net = digital(compiled.connectivity.netOfPin.get(key));
		return instance && net ? { name: `${instance.name}.${key.slice(instance.id.length + 1)}`, net } : undefined;
	};

	return asked.flatMap((entry, n): Planned[] => {
		const at = `decode.${n}`;
		const given = parse(entry, at, faults);
		if (!given) return [];
		const { protocol, format } = given;
		const roles = ROLES[protocol] as readonly Role[];
		const lines: Planned['lines'] = {};
		const named = roles.filter((role) => given.lines[role] !== undefined);
		const found = suggestions.find((s) => s.protocol === protocol);
		for (const role of named) {
			const text = given.lines[role]!;
			const net = digital(netCalled(nets, text)?.indices[0]);
			if (net) lines[role] = { name: text, net };
			else {
				const pins = nets.flatMap((found) => (digital(found.indices[0]) ? (found.named ? [found.name] : found.pins) : []));
				faults.push({ code: 'unknown_signal', at: `${at}.${role}`, message: `There is no logic signal ${text}.`, ...choices(text, pins) });
			}
		}
		if (named.length === 0) {
			for (const role of roles) {
				const line = found?.lines[role] ? fromHandle(found.lines[role]) : undefined;
				if (line) lines[role] = line;
			}
		}
		const [enough, needs] = NEEDS[protocol];
		if (!enough(lines)) {
			faults.push({ code: 'cannot_run', at, message: `No pins of the circuit make this bus. Name its lines: ${needs}.` });
			return [];
		}
		const { mode, order, baud, bits, parity, stop, sensor } = format;
		const settings: DecodeSettings = {
			...DEFAULT_DECODE,
			protocol,
			// Which DHT the circuit has, where it was not said.
			...found?.settings,
			...(sensor ? { sensor: sensor as DecodeSettings['sensor'] } : {}),
			...(mode ? { mode: Number(mode) as DecodeSettings['mode'] } : {}),
			...(order ? { order: order as DecodeSettings['order'] } : {}),
			...(baud ? { baud: Number(baud) } : {}),
			...(bits ? { bits: Number(bits) } : {}),
			...(parity ? { parity: parity as DecodeSettings['parity'] } : {}),
			...(stop ? { stop: Number(stop) as DecodeSettings['stop'] } : {})
		};
		return [{ settings, lines }];
	});
}

/** The pins of the serial lines asked for: a TX with no wire has to be driven to be read. */
export function heardPins({ compiled }: Circuit, plan: readonly Planned[]): Set<string> {
	const serial = new Set(plan.flatMap(({ settings, lines }) => (settings.protocol === 'uart' ? Object.values(lines) : [])).map((l) => l.net));
	return new Set(
		compiled.connectivity.nets
			.filter((_, net) => serial.has(levelSignal(compiled.names.get(net)) ?? ''))
			.flatMap((net) => net.pins.map(({ instance, pin }) => pinKey(instance.id, pin.name)))
	);
}

/** The nets every edge of which a run has to keep. */
export const decodedNets = (plan: readonly Planned[]): string[] => [
	...new Set(plan.flatMap(({ lines }) => Object.values(lines).map((line) => line.net)))
];

export function readBuses(
	plan: readonly Planned[],
	edges: (net: string) => readonly DigitalTransition[],
	until: number
): DecodedReport[] {
	return plan.map(({ settings, lines }) => {
		const read: Lines = {};
		const names: DecodedReport['lines'] = {};
		for (const [role, line] of Object.entries(lines) as Array<[Role, { name: string; net: string }]>) {
			read[role] = { events: edges(line.net), opening: 'unknown' };
			names[role] = line.name;
		}
		const decoded = decode(settings, read, { from: 0, to: until })!;
		const all = transcript(decoded);
		return {
			protocol: settings.protocol!,
			lines: names,
			...(decoded.baud ? { baud: decoded.baud } : {}),
			errors: decoded.errors,
			transfers: all.slice(0, TRANSFERS).map(({ time_s, text }) => ({ time_s: Number(time_s.toPrecision(9)), text })),
			...(all.length > TRANSFERS ? { of: all.length } : {})
		};
	});
}
