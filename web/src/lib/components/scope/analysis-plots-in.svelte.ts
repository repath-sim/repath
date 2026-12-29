/**
 * The frequency, noise and DC sweep plots and the spectrum, which are not in
 * the first download: a circuit opens on its traces in time.
 */

import { DeferredView } from '$lib/deferred-view.svelte';

/** The scripts and the styles that only these plots need, from where this one is: `vite.config.ts` writes them in the build. */
declare const __PLOT_FILES__: readonly string[];

export const analysisPlots = new DeferredView<(typeof import('./analysis-plots'))['default']>(
	() => (import.meta.env.PROD ? __PLOT_FILES__.map((file) => new URL(file, import.meta.url)) : []),
	() => import('./analysis-plots')
);
