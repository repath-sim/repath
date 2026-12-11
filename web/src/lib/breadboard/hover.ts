/**
 * The breadboard's one tool while it is read-only: hovering a hole lights the
 * whole net it is on, and says what the hole is. During a run, a press on a
 * push button holds it down until the pointer is let go.
 *
 * Kept apart from the component, and from the app, so it can be driven with
 * synthetic pointers as the schematic's tools are.
 */

import type { Tool } from '../canvas/tool';
import type { Point } from '../schematic/model';
import type { Breadboard } from './lower';
import { hoverAt, type Table } from './table';

/** What the pointer is over: a hole, by holder and name, its net, and where on screen. */
export interface Hovered {
	on: string;
	hole: string;
	net: number | null;
	screen: Point;
}

export interface HoverSource {
	/** The board as it is now; null with none. */
	board(): { table: Table; breadboard: Breadboard; holeNet: ReadonlyMap<string, number> } | null;
	/** Called when what is under the pointer changes, and with null when it leaves. */
	hover(hovered: Hovered | null): void;
	/** A press at a point: a push button there is held. */
	press?(point: Point): void;
	/** The press is over. */
	release?(): void;
}

export function createHoverTool(source: HoverSource): Tool {
	let last: string | null = null;
	const set = (hovered: Hovered | null) => {
		const key = hovered && `${hovered.on}:${hovered.hole}`;
		// Every move, so the readout follows the pointer; the net only changes on a new hole.
		if (key !== last || hovered) source.hover(hovered);
		last = key;
	};
	return {
		name: 'hover',
		cursor: 'default',
		pointerMove(pointer, ctx) {
			const board = source.board();
			const found = board && hoverAt(board.table, board.breadboard, board.holeNet, pointer.world);
			set(found ? { ...found, screen: pointer.screen } : null);
			ctx.setCursor(found ? 'crosshair' : 'default');
		},
		pointerDown(pointer) {
			// The primary button or a finger; a right-click is not a press.
			if (pointer.button === 0) source.press?.(pointer.world);
		},
		pointerUp() {
			source.release?.();
		},
		cancel() {
			source.release?.();
		},
		pointerLeave() {
			set(null);
		},
		deactivate() {
			set(null);
		}
	};
}
