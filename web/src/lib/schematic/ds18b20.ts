/**
 * The DS18B20 digital thermometer: three legs, and a 1-Wire bus on the middle one.
 *
 * The engine (`ds18b20` in repath-core) answers bit by bit. The temperature is
 * set by hand, and reaches the engine as the level of a source, so moving it
 * does not start the run again.
 *
 * Figures from the maker's datasheet (Dallas Semiconductor, 050400).
 */

export const DS18B20_KIND = 'ds18b20';

/** The engine's device for sensor `name`, beside its supply current under the name itself. */
export const dsDevice = (name: string) => `${name}:sensor`;
export const dsPart = (device: string) => device.replace(/:sensor$/, '');

/** The supply it works from, in volts, and what it draws at rest, in amps. */
export const DS_SUPPLY = { least: 3, most: 5.5 };
export const DS_STANDBY = 750e-9;
/** How far under the least the engine still takes, as a 3 V supply sags a little. */
export const DS_SUPPLY_SLACK = 0.1;
/** What it takes for a high and a low on DQ, in volts: not shares of its supply. */
export const DS_HIGH = 2.2;
export const DS_LOW = 0.8;
/** The pull-up the datasheet puts on the bus. */
export const DS_PULL_UP = 4700;

export const DS_COLDEST = -55;
export const DS_HOTTEST = 125;
/** Volts on the engine's node for each degree. */
export const DS_VOLTS_PER_DEGREE = 0.01;

/** From the left, seen from the flat side. */
export const DS_LEGS = ['GND', 'DQ', 'VDD'] as const;

/**
 * The 48 bits that are its own on the bus: the hex digits it was given, or else
 * some made of the part's id, so that no two on a drawing have the same.
 */
export function dsSerial(id: string, given: unknown): number {
	const digits = String(given ?? '').replace(/[^0-9a-f]/gi, '').slice(-12);
	if (digits) return parseInt(digits, 16);
	let hash = 0x811c9dc5;
	for (const char of id) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
	return hash;
}

/** The eight bytes a search finds, in the order a sketch has them: the family, the serial number and the CRC. */
export function dsAddress(serial: number): string {
	const bytes = [0x28, ...Array.from({ length: 6 }, (_, i) => Math.floor(serial / 2 ** (8 * i)) % 256)];
	let crc = 0;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >> 1) ^ 0x8c : crc >> 1;
	}
	return [...bytes, crc].map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

/** The sensor at one instant, as the engine's `ds18b20State` gives it. */
export interface DsFrame {
	/** The instant any of it last changed, in simulated seconds. */
	time: number;
	version: number;
	/** Whether the supply is one it works from, and whether that is DQ. */
	powered: boolean;
	parasite: boolean;
	/** What a sketch reads from it, in °C: 85 before a measurement. */
	temperature: number;
	bits: number;
	measuring: boolean;
	/** Times it said it was there, measurements, and those lost for want of a supply on DQ. */
	resets: number;
	measured: number;
	starved: number;
}

/** How many changes of one sensor a run keeps, oldest dropped first. */
export const DS_HISTORY = 4000;
