/**
 * The chips, the boards and the code of the parts that are not in every page:
 * loaded for the circuit that has one, and the chips also for a hand that picks
 * one. The editor has the boards and most of the parts' code from the start
 * (`editor-parts.ts`), the command line everything (`every-board.ts`).
 */

import { fetchFirst } from '../fetch-first';
import { CHIP_PREFIX, isKnownKind, registerChip } from './model';

/** The scripts that only the chips' table needs, written by `vite.config.ts`. Other builds, as the command line's, have none. */
declare const __CHIP_FILES__: readonly string[] | undefined;

const chipTable = fetchFirst(
	() => (typeof __CHIP_FILES__ === 'undefined' ? [] : __CHIP_FILES__.map((file) => new URL(file, import.meta.url))),
	() => import('./chips')
);

declare const __BREAKOUT_FILES__: readonly string[] | undefined;

const breakouts = fetchFirst(
	() => (typeof __BREAKOUT_FILES__ === 'undefined' ? [] : __BREAKOUT_FILES__.map((file) => new URL(file, import.meta.url))),
	() => import('./families/breakouts')
);

declare const __PICO_FILES__: readonly string[] | undefined;

/** The Raspberry Pi Pico: its legs, its drawing and its netlist, listed only until wanted. */
const picoPart = fetchFirst(
	() => (typeof __PICO_FILES__ === 'undefined' ? [] : __PICO_FILES__.map((file) => new URL(file, import.meta.url))),
	() => import('./families/pico')
);

const BOARDS = {
	ArduinoNano: async () => (await import('./board-nano')).ARDUINO_NANO,
	ArduinoMega: async () => (await import('./board-mega')).ARDUINO_MEGA
};

/** The module each kind's own code is in: see `part-code.ts`. */
export const CODE: Readonly<Record<string, (priority?: RequestPriority) => Promise<unknown>>> = {
	ds18b20: () => import('./families/sensors'),
	gassensor: () => import('./families/sensors'),
	watersensor: () => import('./families/sensors'),
	touchsensor: () => import('./families/sensors'),
	soilsensor: () => import('./families/sensors'),
	rainsensor: () => import('./families/sensors'),
	flamesensor: () => import('./families/sensors'),
	soundsensor: () => import('./families/sensors'),
	hallsensor: () => import('./families/sensors'),
	reedsensor: () => import('./families/sensors'),
	linesensor: () => import('./families/sensors'),
	obstaclesensor: () => import('./families/sensors'),
	vibrationsensor: () => import('./families/sensors'),
	ssd1306: breakouts,
	ws2812: breakouts,
	dht22: breakouts,
	ultrasonic: breakouts,
	[`${CHIP_PREFIX}RaspberryPiPico`]: picoPart,
	relaymodule: () => import('./families/kit'),
	ledmatrix: () => import('./families/kit'),
	i2c_master: () => import('./families/adapters'),
	spi_master: () => import('./families/adapters'),
	counter: () => import('./families/analyzers'),
	wattmeter: () => import('./families/analyzers')
};

/** Load the code of parts that a drawing has and the page does not, yet. */
export const loadParts = (kinds: readonly string[], priority?: RequestPriority): Promise<unknown> => Promise.all(kinds.map((kind) => CODE[kind](priority)));

/** The table of chips, which is one download for all of them. */
export async function loadChips(priority?: RequestPriority): Promise<void> {
	// Any of them says it is in.
	if (isKnownKind(`${CHIP_PREFIX}NE555`)) return;
	for (const chip of (await chipTable(priority)).CHIPS) registerChip(chip);
}

/** The code a circuit needs did not come: the circuit is as good as it was, and can be asked for again. */
export class PartsNotLoaded extends Error {}

/** Load what a circuit's text names, before it is read. */
export async function loadBoards(circuit: string): Promise<void> {
	await loadNamed(circuit).catch((cause) => {
		throw new PartsNotLoaded(cause instanceof Error ? cause.message : String(cause));
	});
}

async function loadNamed(circuit: string): Promise<void> {
	const named = (kind: string) => circuit.includes(`"${kind}"`);
	if (circuit.includes(`"${CHIP_PREFIX}`)) await loadChips();
	for (const [id, load] of Object.entries(BOARDS)) {
		const kind = CHIP_PREFIX + id;
		if (named(kind) && !isKnownKind(kind)) registerChip(await load());
	}
	await Promise.all(Object.entries(CODE).filter(([kind]) => named(kind)).map(([, load]) => load()));
}
