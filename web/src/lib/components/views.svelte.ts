/**
 * The smaller parts of the panels and of the scope, none of them in the first
 * download. Each is fetched as plain files before it is imported, so that one
 * which did not come can be asked for again: see `fetch-first.ts`.
 */

import { DeferredView } from '$lib/deferred-view.svelte';
import { fetchFirst } from '$lib/fetch-first';

/** The scripts and the styles each needs, from where this module is: `vite.config.ts` writes them in the build. */
declare const __PATTERN_PANEL_FILES__: readonly string[];
declare const __TRACER_PANEL_FILES__: readonly string[];
declare const __SERIAL_PLOT_FILES__: readonly string[];
declare const __MCU_LISTING_FILES__: readonly string[];
declare const __MCU_DEBUG_FILES__: readonly string[];
declare const __XY_PLOT_FILES__: readonly string[];
declare const __DECODER_PANEL_FILES__: readonly string[];
declare const __MATH_PANEL_FILES__: readonly string[];
declare const __CURSOR_PANEL_FILES__: readonly string[];
declare const __RUN_SETUP_FILES__: readonly string[];
declare const __SHOW_PANEL_FILES__: readonly string[];
declare const __SETTINGS_FILES__: readonly string[];
declare const __WORST_CASE_FILES__: readonly string[];

const beside = (files: readonly string[]) => files.map((file) => new URL(file, import.meta.url));

export const patternPanel = new DeferredView<typeof import('./inspector/PatternPanel.svelte').default>(
	() => (import.meta.env.PROD ? beside(__PATTERN_PANEL_FILES__) : []),
	() => import('./inspector/PatternPanel.svelte')
);
export const tracerPanel = new DeferredView<typeof import('./inspector/TracerPanel.svelte').default>(
	() => (import.meta.env.PROD ? beside(__TRACER_PANEL_FILES__) : []),
	() => import('./inspector/TracerPanel.svelte')
);
export const serialPlot = new DeferredView<typeof import('./inspector/SerialPlot.svelte').default>(
	() => (import.meta.env.PROD ? beside(__SERIAL_PLOT_FILES__) : []),
	() => import('./inspector/SerialPlot.svelte')
);
export const xyPlot = new DeferredView<typeof import('./scope/XyPlot.svelte').default>(
	() => (import.meta.env.PROD ? beside(__XY_PLOT_FILES__) : []),
	() => import('./scope/XyPlot.svelte')
);
export const decoderPanel = new DeferredView<typeof import('./scope/DecoderPanel.svelte').default>(
	() => (import.meta.env.PROD ? beside(__DECODER_PANEL_FILES__) : []),
	() => import('./scope/DecoderPanel.svelte')
);
export const mathPanel = new DeferredView<typeof import('./scope/MathPanel.svelte').default>(
	() => (import.meta.env.PROD ? beside(__MATH_PANEL_FILES__) : []),
	() => import('./scope/MathPanel.svelte')
);
export const cursorPanel = new DeferredView<typeof import('./scope/CursorPanel.svelte').default>(
	() => (import.meta.env.PROD ? beside(__CURSOR_PANEL_FILES__) : []),
	() => import('./scope/CursorPanel.svelte')
);

export const runSetup = new DeferredView<typeof import('./RunSetup.svelte').default>(
	() => (import.meta.env.PROD ? beside(__RUN_SETUP_FILES__) : []),
	() => import('./RunSetup.svelte')
);
export const showPanel = new DeferredView<typeof import('./ShowPanel.svelte').default>(
	() => (import.meta.env.PROD ? beside(__SHOW_PANEL_FILES__) : []),
	() => import('./ShowPanel.svelte')
);
export const settings = new DeferredView<typeof import('./Settings.svelte').default>(
	() => (import.meta.env.PROD ? beside(__SETTINGS_FILES__) : []),
	() => import('./Settings.svelte')
);
export const worstCase = new DeferredView<typeof import('./WorstCase.svelte').default>(
	() => (import.meta.env.PROD ? beside(__WORST_CASE_FILES__) : []),
	() => import('./WorstCase.svelte')
);

/** The disassembly and the debugger are opened by a button, which asks again when pressed again. */
export const mcuListing = fetchFirst(
	() => (import.meta.env.PROD ? beside(__MCU_LISTING_FILES__) : []),
	() => import('./inspector/McuListing.svelte')
);
export const mcuDebug = fetchFirst(
	() => (import.meta.env.PROD ? beside(__MCU_DEBUG_FILES__) : []),
	() => import('./inspector/McuDebug.svelte')
);
