/**
 * The examples, fetched after the page: their circuits, programs and sketches
 * are a part of it that grows with every part added.
 *
 * The page asks once it has started, so they are there without a network
 * afterwards; the palettes ask again when they open, in case that failed.
 */

import { loadEverything } from './schematic/board-loader';

type Examples = typeof import('./examples');

let loaded = $state.raw<Examples | null>(null);
let loading: Promise<void> | null = null;

export function loadExamples(): Promise<void> {
	// The examples import every chip and part, so those are asked for first.
	loading ??= loadEverything().then(() => import('./examples')).then(
		(module) => {
			loaded = module;
		},
		() => {
			loading = null;
		}
	);
	return loading;
}

/** Null until they are in; read where it redraws, and it does when they are. */
export const examples = (): Examples | null => loaded;
