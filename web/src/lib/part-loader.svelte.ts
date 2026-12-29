/**
 * The parts that are only listed in the first load, and the code of the ones
 * that bring their own, fetched for a drawing or a hand that wants them: see
 * `schematic/board-loader.ts`. What was compiled without them reads
 * `partsLoaded`, so it is compiled again once they are in; what draws the list
 * reads `partsIn`.
 */

import { CODE, loadParts, whenPartsCome } from './schematic/board-loader';

let arrived = $state.raw(0);
let shown = $state.raw(0);

whenPartsCome(() => shown++);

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

export const partsIn = (): number => shown;

/** Every family, for later: a part is then there at once, and without a network. One that fails is asked for when picked. */
export const fetchEveryPart = (): Promise<void> => loadParts(Object.keys(CODE), 'low');
