/**
 * The flat board, which is not in the first download: it is fetched when a
 * board is opened, or before that once the page has nothing to do.
 */

import type { Component } from 'svelte';
import { DeferredView } from '$lib/deferred-view.svelte';

export type FlatBoardView = Component<Record<string, never>, { fitToContent(): void; viewCentre(): { x: number; y: number } | undefined }>;

/** The scripts and the styles that only the flat board needs, from where this one is: `vite.config.ts` writes them in the build. */
declare const __FLAT_BOARD_FILES__: readonly string[];

export class FlatBoard extends DeferredView<FlatBoardView> {}

export const flatBoard = new FlatBoard(
	() => (import.meta.env.PROD ? __FLAT_BOARD_FILES__.map((file) => new URL(file, import.meta.url)) : []),
	() => import('../components/Breadboard.svelte')
);
