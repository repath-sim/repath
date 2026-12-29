/**
 * The scope as an embed gets it: fetched when there is something to plot, which
 * most embeds never have. The app has it in its first download.
 */

import { DeferredView } from '$lib/deferred-view.svelte';

/** The scripts and the styles it needs that the embed does not have, from where this module is: `vite.config.ts` writes them in the build. */
declare const __SCOPE_FILES__: readonly string[];

export const embedScope = new DeferredView<typeof import('./Scope.svelte').default>(
	() => (import.meta.env.PROD ? __SCOPE_FILES__.map((file) => new URL(file, import.meta.url)) : []),
	() => import('./Scope.svelte')
);
