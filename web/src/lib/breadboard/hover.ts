/**
 * The breadboard's one tool while it is read-only: hovering a hole lights the
 * whole net it is on, and says what the hole is. During a run, a press on a
 * push button holds it down until the pointer is let go.
 *
 * Kept apart from the component, and from the app, so it can be driven with
 * synthetic pointers as the schematic's tools are.
 */

import type { Tool } from '../canvas/tool';
import type { Point, Schematic } from '../schematic/model';
import { stripOf } from './board';
import { idealNote, isCarried } from './carriers';
import { legLabel, socketPrint } from './footprints';
import type { Breadboard } from './lower';
import { hoverAt, type Table } from './table';

/** What the pointer is over: a hole, by holder and name, its net, and where on screen. */
export interface Hovered {
	on: string;
	hole: string;
	net: number | null;
	screen: Point;
}

/**
 * What a hole is called beside the pointer: a socket by its part, a hole by
 * its strip, and the leg in it where a part has more than two, which are not
 * told apart by looking: `c12 · 12 a-e · U1 1 (IN)`. One on a carrier is said
 * to be ideal, for nothing else on it says where its supply comes from.
 */
export function holeTitle(schematic: Schematic, breadboard: Breadboard, { on, hole }: { on: string; hole: string }): string {
	const holder = schematic.instances.find((i) => i.id === on);
	if (holder) return `${holder.name} ${socketPrint(holder, hole)}`;
	const strip = stripOf(hole);
	const title = strip ? `${hole} · ${strip}` : hole;
	for (const { part, legs } of breadboard.placements) {
		const leg = Object.keys(legs).find((name) => {
			const end = legs[name];
			return 'on' in end && end.on === on && end.hole === hole;
		});
		if (leg === undefined) continue;
		const instance = schematic.instances.find((i) => i.id === part);
		if (!instance || (Object.keys(legs).length <= 2 && !isCarried(instance.kind))) return title;
		const ideal = idealNote(instance.kind);
		return `${title} · ${instance.name} ${legLabel(instance, leg)}${ideal ? ` · ${ideal}` : ''}`;
	}
	return title;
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
