/**
 * What makes a breadboard of a drawing, which is not in the first download: it
 * is fetched once the page is idle, or when first wanted, so that one can be
 * made without a network.
 */

import { fetchFirst } from '../fetch-first';
import { loadEverything } from '../schematic/board-loader';
import { whenIdle } from '../when-idle';

/** The scripts that only the placing needs, from where this one is: `vite.config.ts` writes them in the build. */
declare const __PLACER_FILES__: readonly string[] | undefined;

const placer = fetchFirst(
	() => (typeof __PLACER_FILES__ === 'undefined' ? [] : __PLACER_FILES__.map((file) => new URL(file, import.meta.url))),
	() => import('./from-schematic')
);

/** The placing imports every chip and part, so those come first: see `loadEverything`. */
export async function loadPlacer(priority?: RequestPriority): Promise<typeof import('./from-schematic')> {
	await loadEverything(priority);
	return placer(priority);
}

export const preparePlacer = (): (() => void) => whenIdle(() => void loadPlacer('low').catch(() => {}));
