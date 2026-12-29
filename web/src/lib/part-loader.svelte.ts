/**
 * The code of the parts that bring their own, fetched for a drawing that has
 * one: see `schematic/board-loader.ts`. What was compiled without it reads
 * `partsLoaded`, so it is compiled again once it is in.
 */

import { loadParts } from './schematic/board-loader';

let arrived = $state.raw(0);

export async function fetchParts(kinds: readonly string[]): Promise<void> {
	if (kinds.length === 0) return;
	try {
		await loadParts(kinds);
	} catch {
		// Offline with the code not kept: the next compile asks again.
		return;
	}
	arrived++;
}

export const partsLoaded = (): number => arrived;
