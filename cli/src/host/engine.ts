/** The engine, loaded from the file beside the program. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { providePicoEngine } from '$lib/engine-pico';
import { initSync } from '$lib/wasm/repath.js';
import * as picoEngine from '$lib/wasm-pico/repath.js';

let loaded = false;

/**
 * Load the engine once. The app's own loader then finds it there and does nothing.
 * The one with the Raspberry Pi Pico is read when a circuit with one is run.
 *
 * `file` and `pico` are for running from source, where they are beside nothing.
 */
export function loadEngine(
	file = fileURLToPath(new URL('./repath_bg.wasm', import.meta.url)),
	pico = fileURLToPath(new URL('./repath_pico_bg.wasm', import.meta.url))
): void {
	if (loaded) return;
	initSync({ module: readFileSync(file) });
	providePicoEngine(() => {
		picoEngine.initSync({ module: readFileSync(pico) });
		return picoEngine;
	});
	loaded = true;
}
