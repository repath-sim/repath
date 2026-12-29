/**
 * The engine with the Raspberry Pi Pico, which only a circuit with one fetches:
 * the Pico's family imports this, and so registers it.
 */

import { registerEngine, type Engine } from './engine';
import { fetchFirst } from './fetch-first';
import { later } from './i18n';

let pico: Engine | null = null;
let loading: Promise<void> | null = null;
let atHand: (() => Engine) | null = null;

declare const __PICO_ENGINE_FILES__: readonly string[] | undefined;

/** The script of the engine, asked for as other code that comes late is: see `fetch-first.ts`. */
const script = fetchFirst(
	() => (typeof __PICO_ENGINE_FILES__ === 'undefined' ? [] : __PICO_ENGINE_FILES__.map((file) => new URL(file, import.meta.url))),
	() => import('./wasm-pico/repath.js')
);

/** Whether a netlist has a part only this engine knows. */
export function needsPico(netlist: unknown): boolean {
	const devices = (netlist as { devices?: Array<{ type: string }> } | null | undefined)?.devices;
	return devices?.some((device) => device.type === 'pico') ?? false;
}

/** For a host that has this engine in a file beside it, and can load it on the spot. */
export function providePicoEngine(load: () => Engine): void {
	atHand = load;
}

const now = (): Engine | null => (pico ??= atHand?.() ?? null);

/** Fetch the engine. A failure is not cached, as with the other. */
export function loadPicoEngine(): Promise<void> {
	if (now()) return Promise.resolve();
	loading ??= script()
		.then(async (module) => {
			await module.default();
			pico = module;
		})
		.catch((cause) => {
			loading = null;
			throw cause;
		});
	return loading;
}

registerEngine({
	needed: needsPico,
	loaded: () => pico,
	now,
	load: loadPicoEngine,
	waiting: () => later('The engine for the Pico is not loaded yet. Run again.')
});
