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
import { app } from '../state.svelte';
import { FAMILIES, loadFamilies, missingFamilies } from './three/families';
import { probeNote, webglProbe, type Probe } from './probe';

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

	/** Ask for the chunk, once, and for the models of the parts that are on the board. If it does not come, the board is shown flat, and says so. */
	load(): void {
		if (this.view || this.loading) return;
		this.loading = true;
		Promise.all([import('../components/Breadboard3D.svelte'), loadFamilies(missingFamilies(app.schematic.instances))])
			.then(([module]) => {
				this.view = module.default as unknown as Board3DView;
				// The rest, for the parts put on later. One that does not come is asked for again when a part needs it.
				loadFamilies(FAMILIES).catch(() => {});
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
