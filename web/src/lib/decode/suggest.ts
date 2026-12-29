/**
 * Which buses a circuit has, told from what its pins are: what a beginner can
 * decode with one click.
 */

import { mcuBlock, mcuLeg } from '../schematic/chip-kinds';
import { mcuFacts, mcuModel, mcuPin } from '../schematic/chips-mcu';
import { chipOf, type Instance } from '../schematic/model';
import { pinKey, probePin, type Connectivity } from '../schematic/nets';
import { I2C_MASTER_KIND, SPI_MASTER_KIND } from '../schematic/adapter';
import { MATRIX_KIND } from '../schematic/max7219';
import type { DecodeSettings, Protocol, Role } from './settings';

export interface Suggestion {
	protocol: Protocol;
	lines: Partial<Record<Role, string>>;
	/** The pins, as they are printed: `SDA A4, SCL A5`, after the chip's name where there are several. */
	pins: string;
	/** Whether anything is wired to them. */
	wired: boolean;
	/** What else taking it sets. */
	settings?: Partial<DecodeSettings>;
}

/** SPI's SCK, MOSI and MISO, by port. */
const SPI: Record<string, { sck: string; mosi: string; miso: string }> = {
	atmega328p: { sck: 'PB5', mosi: 'PB3', miso: 'PB4' },
	atmega2560: { sck: 'PB1', mosi: 'PB2', miso: 'PB3' },
	// The USI in three-wire mode: DO is data out and DI data in.
	attiny85: { sck: 'PB2', mosi: 'PB1', miso: 'PB0' }
};

interface Found {
	role: Role;
	name: string;
	net: number;
	wired: boolean;
}

export function suggest(instances: readonly Instance[], connectivity: Connectivity): Suggestion[] {
	const out: Suggestion[] = [];
	const seen = new Set<string>();
	// Two boards print the same pins: which one is then part of the name.
	const chips = instances.filter((instance) => {
		const chip = chipOf(instance.kind);
		return chip && mcuBlock(chip);
	}).length;

	const find = (instance: Instance, leg: string | undefined, role: Role, name: string): Found | null => {
		if (leg === undefined) return null;
		const net = connectivity.netOfPin.get(pinKey(instance.id, leg));
		if (net === undefined || connectivity.nets[net].isGround) return null;
		// Wired to something else, or to another of the board's own pins: an Uno's
		// SDA header is A4 inside, which is no wire.
		const wired = connectivity.nets[net].pins.some((ref) => ref.instance.id !== instance.id);
		return { role, name, net, wired };
	};
	const add = (protocol: Protocol, found: Array<Found | null>, instance: Instance, legs: Array<string | undefined>, board = '') => {
		const lines: Suggestion['lines'] = {};
		const names: string[] = [];
		found.forEach((line, k) => {
			if (!line) return;
			lines[line.role] = probePin(instance.id, legs[k]!);
			names.push(`${line.role.toUpperCase()} ${line.name}`);
		});
		const key = `${protocol}:${found.slice(0, 2).map((line) => line?.net ?? '').join()}`;
		if (names.length === 0 || seen.has(key)) return;
		seen.add(key);
		out.push({ protocol, lines, pins: `${board}${names.join(', ')}`, wired: found.some((line) => line?.wired) });
	};

	for (const instance of instances) {
		const chip = chipOf(instance.kind);
		const block = chip && mcuBlock(chip);
		if (chip && block) {
			const facts = mcuFacts(chip);
			const board = chips > 1 ? `${instance.name} ` : '';
			const spi = SPI[mcuModel(chip)];
			const leg = (port: string) => mcuLeg(chip, block, port);
			const line = (port: string, role: Role) => find(instance, leg(port), role, mcuPin(chip, port));
			const wiredOnly = (port: string, role: Role) => {
				const found = line(port, role);
				return found?.wired ? found : null;
			};

			const i2c = [line(facts.sda, 'sda'), line(facts.scl, 'scl')];
			if (i2c.every((l) => l?.wired)) add('i2c', i2c, instance, [leg(facts.sda), leg(facts.scl)], board);

			if (spi) {
				const bus = [line(spi.sck, 'sck'), line(spi.mosi, 'mosi'), wiredOnly(spi.miso, 'miso'), facts.ss ? wiredOnly(facts.ss, 'cs') : null];
				// A clock and data out: one of them wired is a LED on pin 13.
				if (bus[0]?.wired && bus[1]?.wired) {
					add('spi', bus, instance, [leg(spi.sck), leg(spi.mosi), leg(spi.miso), facts.ss ? leg(facts.ss) : undefined], board);
				}
			}

			const port = facts.serial[0];
			// TX always: a sketch prints to it with nothing wired there.
			if (port) add('uart', [line(port.tx, 'tx'), wiredOnly(port.rx, 'rx')], instance, [leg(port.tx), leg(port.rx)], board);
		} else if (instance.kind === MATRIX_KIND) {
			// A module's own names: a sketch may clock it from any pins at all.
			const bus = [
				find(instance, 'CLK', 'sck', `${instance.name}.CLK`),
				find(instance, 'DIN', 'mosi', `${instance.name}.DIN`),
				find(instance, 'CS', 'cs', `${instance.name}.CS`)
			];
			if (bus[0]?.wired && bus[1]?.wired) add('spi', bus, instance, ['CLK', 'DIN', 'CS']);
		} else if (instance.kind === I2C_MASTER_KIND) {
			const own = (leg: string, role: Role) => find(instance, leg, role, `${instance.name}.${leg}`);
			const bus = [own('SDA', 'sda'), own('SCL', 'scl')];
			if (bus.every((line) => line?.wired)) add('i2c', bus, instance, ['SDA', 'SCL']);
		} else if (instance.kind === SPI_MASTER_KIND) {
			const own = (leg: string, role: Role) => find(instance, leg, role, `${instance.name}.${leg}`);
			const bus = [own('SCK', 'sck'), own('MOSI', 'mosi'), own('MISO', 'miso'), own('CS', 'cs')];
			if (bus[0]?.wired && bus[1]?.wired) add('spi', bus, instance, ['SCK', 'MOSI', 'MISO', 'CS']);
		}
	}

	// What is wired first, and of those the buses that are wired to be one.
	return out.sort(wiredFirst);
}

const ORDER: Protocol[] = ['i2c', 'spi', 'uart', 'onewire', 'dht', 'ws2812', 'servo'];

export const wiredFirst = (a: Suggestion, b: Suggestion) =>
	Number(b.wired) - Number(a.wired) || ORDER.indexOf(a.protocol) - ORDER.indexOf(b.protocol);
