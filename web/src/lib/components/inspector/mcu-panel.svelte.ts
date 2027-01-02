/**
 * The panel of a microcontroller, which is not in the first download: its
 * program, its sketch and its serial monitor are for one that is selected.
 */

import type { Component } from 'svelte';
import { DeferredView } from '$lib/deferred-view.svelte';
import type { Instance } from '$lib/schematic/model';

/** The scripts and the styles that only this panel needs, from where this one is: `vite.config.ts` writes them in the build. */
declare const __MCU_PANEL_FILES__: readonly string[];

export const mcuPanel = new DeferredView<Component<{ instance: Instance; only?: 'code' | 'serial' }>>(
	() => (import.meta.env.PROD ? __MCU_PANEL_FILES__.map((file) => new URL(file, import.meta.url)) : []),
	() => import('./McuPanel.svelte')
);
