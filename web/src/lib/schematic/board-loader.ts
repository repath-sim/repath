/**
 * The chips, the boards and the code of the parts that are not in every page:
 * loaded for the circuit that has one.
 *
 * The editor and the command line have them all from the start, by way of
 * `every-board.ts`; this is for an embed, which has no parts to offer.
 */

import { CHIP_PREFIX, isKnownKind, registerChip } from './model';

const BOARDS = {
	ArduinoNano: async () => (await import('./board-nano')).ARDUINO_NANO,
	ArduinoMega: async () => (await import('./board-mega')).ARDUINO_MEGA,
	RaspberryPiPico: async () => (await import('./pico-chip')).RASPBERRY_PI_PICO
};

/** The module each kind's own code is in: see `part-code.ts`. */
export const CODE: Readonly<Record<string, () => Promise<unknown>>> = {
	ds18b20: () => import('./families/sensors'),
	[`${CHIP_PREFIX}RaspberryPiPico`]: () => import('./families/pico'),
	relaymodule: () => import('./families/kit'),
	i2c_master: () => import('./families/adapters'),
	spi_master: () => import('./families/adapters'),
	counter: () => import('./families/analyzers'),
	wattmeter: () => import('./families/analyzers')
};

/** Load the code of parts that a drawing has and the page does not, yet. */
export const loadParts = (kinds: readonly string[]): Promise<unknown> => Promise.all(kinds.map((kind) => CODE[kind]()));

/** Load what a circuit's text names, before it is read. */
export async function loadBoards(circuit: string): Promise<void> {
	const named = (kind: string) => circuit.includes(`"${kind}"`);
	// The table is one download for all its chips, and any of them says it is in.
	if (circuit.includes(`"${CHIP_PREFIX}`) && !isKnownKind(`${CHIP_PREFIX}NE555`)) {
		for (const chip of (await import('./chips')).CHIPS) registerChip(chip);
	}
	for (const [id, load] of Object.entries(BOARDS)) {
		const kind = CHIP_PREFIX + id;
		if (named(kind) && !isKnownKind(kind)) registerChip(await load());
	}
	await Promise.all(Object.entries(CODE).filter(([kind]) => named(kind)).map(([, load]) => load()));
}
