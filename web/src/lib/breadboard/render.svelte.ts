/**
 * Whether the board is drawn in 3D, and the 3D view itself, which is not in
 * the first download: it and three.js come in a chunk of their own, asked
 * for only when a board is to be shown in 3D.
 *
 * This is the only place that chunk is named. A check on the build fails if
 * anything reachable from the entry without a dynamic import holds three.js.
 */

import { later } from '../i18n';
import type { Component } from 'svelte';
import { fetchFirst } from '../fetch-first';
import { whenIdle } from '../when-idle';
import { app } from '../state.svelte';
import { FAMILIES, loadFamilies, missingFamilies } from './three/families';
import { probeNote, webglProbe, type Probe } from './probe';

/** The scripts and the styles that only the 3D view needs, from where this one is: `vite.config.ts` writes them in the build. */
declare const __BOARD_3D_FILES__: readonly string[];

/** What the 3D view takes, and what it gives the page. */
export type Board3DView = Component<
	{ onLost: () => void },
	{ fitToContent(): void; viewCentre(): { x: number; y: number } | undefined; preset(preset: 'top' | 'angle' | 'low' | 'fit'): void }
>;

/** What is said at the foot of the board when it goes back to flat. */
export const FELL_BACK = later('3D did not load. Showing the flat board.');

/**
 * Whether a board is to be shown in 3D now: there is one, it is the view
 * shown, 3D is chosen, and this browser can. The browser is asked last, and
 * only then: a schematic costs no probe.
 */
export function wants3d(
	state: { onBoard: boolean; boardView: 'board' | 'schematic'; boardRender: '3d' | 'flat' },
	probe: () => Probe
): boolean {
	return state.onBoard && state.boardView === 'board' && state.boardRender === '3d' && probe() !== 'none';
}

const fetchView = fetchFirst(
	() => (import.meta.env.PROD ? __BOARD_3D_FILES__.map((file) => new URL(file, import.meta.url)) : []),
	() => import('../components/Breadboard3D.svelte')
);

class Board3D {
	/** The view, once its chunk has arrived. */
	view = $state.raw<Board3DView | null>(null);
	private loading = false;

	/** What this browser can draw with. Asked once, and only when a board is on screen. */
	get probe(): Probe {
		return webglProbe();
	}

	/** Why 3D is not offered, or what to know before choosing it. */
	get note(): string | null {
		return probeNote(this.probe);
	}

	/**
	 * For who chose 3D before: fetch it once the page is idle, so that a board
	 * opens without waiting for it. Not on a connection that asks to save data.
	 * Gives what cancels it.
	 */
	prepare(): () => void {
		if (app.boardRender !== '3d') return () => {};
		return whenIdle(() => {
			if (this.probe === 'none') return;
			Promise.all([fetchView('low'), loadFamilies(FAMILIES, 'low')]).catch(() => {});
		});
	}

	/** Ask for the chunk, once, and for the models of the parts that are on the board. If it does not come, the board is shown flat, and says so; choosing 3D asks again. */
	load(): void {
		if (this.view || this.loading) return;
		this.loading = true;
		Promise.all([fetchView(), loadFamilies(missingFamilies(app.schematic.instances))])
			.then(([module]) => {
				this.view = module.default as unknown as Board3DView;
				// The rest, for the parts put on later. One that does not come is asked for again when a part needs it.
				loadFamilies(FAMILIES, 'low').catch(() => {});
			})
			.catch(() => this.fallBack())
			.finally(() => (this.loading = false));
	}

	/** Go back to the flat board for this session, and say why at its foot. */
	fallBack(): void {
		app.setBoardRender('flat', false);
		app.sayOnBoard(FELL_BACK, true);
	}
}

export const board3d = new Board3D();
