/** The keys that work on what is selected on a board, the same for the flat board and the 3D one. */

import type { Point } from '../schematic/model';
import type { App } from '../state.svelte';

/** How many holes an arrow moves with Shift. */
const LEAP = 5;

const ARROWS: Readonly<Record<string, { col: number; row: number }>> = {
	ArrowLeft: { col: -1, row: 0 },
	ArrowRight: { col: 1, row: 0 },
	ArrowUp: { col: 0, row: -1 },
	ArrowDown: { col: 0, row: 1 }
};

/** Whether the page has text selected, which is what Ctrl+C would then be for. */
function textSelected(): boolean {
	const selection = window.getSelection?.();
	return !!selection && !selection.isCollapsed && selection.toString().length > 0;
}

/**
 * Do what a key means for the selection, and say whether it meant anything.
 * `at` is where the pointer is on the table, for a paste.
 */
export function boardKey(app: App, event: KeyboardEvent, at: Point | undefined): boolean {
	const done = () => {
		event.preventDefault();
		return true;
	};
	if (event.ctrlKey || event.metaKey) {
		switch (event.key.toLowerCase()) {
			case 'c':
				return !textSelected() && app.copySelection() && done();
			case 'x':
				if (textSelected()) return false;
				app.cutSelection();
				return done();
			case 'v':
				app.paste(at);
				return done();
			case 'd':
				app.duplicateSelection();
				return done();
			case 'g':
				if (event.shiftKey) app.ungroupSelection();
				else app.groupSelection();
				return done();
			case 'a':
				app.selectAll();
				return done();
		}
		return false;
	}
	const by = ARROWS[event.key];
	if (!by || event.altKey || app.selection.length === 0) return false;
	const holes = event.shiftKey ? LEAP : 1;
	const refused = app.moveOnBoard({ col: by.col * holes, row: by.row * holes });
	if (refused) app.sayOnBoard(refused);
	return done();
}
