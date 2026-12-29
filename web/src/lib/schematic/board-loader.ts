/**
 * The chips, the boards and the parts that are only listed in the first load:
 * fetched for the circuit that has one, for a hand that picks one, and, in the
 * editor, once the page is idle. The editor has the boards from the start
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

declare const __SENSOR_FILES__: readonly string[] | undefined;
declare const __KIT_FILES__: readonly string[] | undefined;
declare const __BREAKOUT_FILES__: readonly string[] | undefined;
declare const __ADAPTER_FILES__: readonly string[] | undefined;
declare const __ANALYZER_FILES__: readonly string[] | undefined;
declare const __BENCH_FILES__: readonly string[] | undefined;
declare const __CLOCK_FILES__: readonly string[] | undefined;
declare const __PATTERN_FILES__: readonly string[] | undefined;
declare const __TRACER_FILES__: readonly string[] | undefined;
declare const __PICO_FILES__: readonly string[] | undefined;

/** A family of parts, which is one download: see `families/`. */
const family = <T>(files: () => readonly string[], load: () => Promise<T>) =>
	fetchFirst(() => files().map((file) => new URL(file, import.meta.url)), load);

const sensors = family(() => (typeof __SENSOR_FILES__ === 'undefined' ? [] : __SENSOR_FILES__), () => import('./families/sensors'));
const kit = family(() => (typeof __KIT_FILES__ === 'undefined' ? [] : __KIT_FILES__), () => import('./families/kit'));
const breakouts = family(() => (typeof __BREAKOUT_FILES__ === 'undefined' ? [] : __BREAKOUT_FILES__), () => import('./families/breakouts'));
const adapters = family(() => (typeof __ADAPTER_FILES__ === 'undefined' ? [] : __ADAPTER_FILES__), () => import('./families/adapters'));
const analyzers = family(() => (typeof __ANALYZER_FILES__ === 'undefined' ? [] : __ANALYZER_FILES__), () => import('./families/analyzers'));
const bench = family(() => (typeof __BENCH_FILES__ === 'undefined' ? [] : __BENCH_FILES__), () => import('./families/bench'));
const clocks = family(() => (typeof __CLOCK_FILES__ === 'undefined' ? [] : __CLOCK_FILES__), () => import('./families/clocks'));
const patterns = family(() => (typeof __PATTERN_FILES__ === 'undefined' ? [] : __PATTERN_FILES__), () => import('./families/patterns'));
const tracers = family(() => (typeof __TRACER_FILES__ === 'undefined' ? [] : __TRACER_FILES__), () => import('./families/tracer'));
/** The Raspberry Pi Pico: its legs, its drawing and its netlist. */
const pico = family(() => (typeof __PICO_FILES__ === 'undefined' ? [] : __PICO_FILES__), () => import('./families/pico'));

const BOARDS = {
	ArduinoNano: async () => (await import('./board-nano')).ARDUINO_NANO,
	ArduinoMega: async () => (await import('./board-mega')).ARDUINO_MEGA
};

/** The family each listed part is in: see `part-code.ts`. */
export const CODE: Readonly<Record<string, (priority?: RequestPriority) => Promise<unknown>>> = {
	ds18b20: sensors,
	gassensor: sensors,
	watersensor: sensors,
	touchsensor: sensors,
	soilsensor: sensors,
	rainsensor: sensors,
	flamesensor: sensors,
	soundsensor: sensors,
	hallsensor: sensors,
	reedsensor: sensors,
	linesensor: sensors,
	obstaclesensor: sensors,
	vibrationsensor: sensors,
	relaymodule: kit,
	ledmatrix: kit,
	temperature: kit,
	keypad: kit,
	joystick: kit,
	encoder: kit,
	motion: kit,
	servo: kit,
	servo360: kit,
	l298n: kit,
	mb102: kit,
	motor: kit,
	tm1637: kit,
	stepper: kit,
	irreceiver: kit,
	irremote: kit,
	ssd1306: breakouts,
	ws2812: breakouts,
	dht22: breakouts,
	ultrasonic: breakouts,
	lcd1602: breakouts,
	lcd2004: breakouts,
	lcd1602_parallel: breakouts,
	lcd2004_parallel: breakouts,
	max7219: breakouts,
	ds1307: clocks,
	ds3231: clocks,
	i2c_master: adapters,
	spi_master: adapters,
	counter: analyzers,
	wattmeter: analyzers,
	multimeter: bench,
	generator: bench,
	psu: bench,
	pattern: patterns,
	tracer: tracers,
	[`${CHIP_PREFIX}RaspberryPiPico`]: pico
};

let told = (): void => {};

/** Called each time parts have come, for what drew them as not in yet. */
export function whenPartsCome(listener: () => void): void {
	told = listener;
}

/** Load the parts that are wanted and the page does not have yet. */
export async function loadParts(kinds: readonly string[], priority?: RequestPriority): Promise<void> {
	if (kinds.length === 0) return;
	await Promise.all(kinds.map((kind) => CODE[kind](priority)));
	told();
}

/** The table of chips, which is one download for all of them. */
export async function loadChips(priority?: RequestPriority): Promise<void> {
	// Any of them says it is in.
	if (isKnownKind(`${CHIP_PREFIX}NE555`)) return;
	for (const chip of (await chipTable(priority)).CHIPS) registerChip(chip);
}

/**
 * The table and every family, before an `import()` of what imports
 * `every-board.ts`: a family that one asks for and does not get is spoiled
 * until a reload, and these can be asked for again.
 */
export async function loadEverything(priority?: RequestPriority): Promise<void> {
	await Promise.all([loadChips(priority), loadParts(Object.keys(CODE), priority)]);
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
	// A value and not a key: the document has a `temperature` of its own.
	const named = (kind: string) => new RegExp(`"${kind}"(?!\\s*:)`).test(circuit);
	if (circuit.includes(`"${CHIP_PREFIX}`)) await loadChips();
	for (const [id, load] of Object.entries(BOARDS)) {
		const kind = CHIP_PREFIX + id;
		if (named(kind) && !isKnownKind(kind)) registerChip(await load());
	}
	await loadParts(Object.keys(CODE).filter(named));
}
