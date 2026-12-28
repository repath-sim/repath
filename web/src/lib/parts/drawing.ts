import { BLOCK_PREFIX, SUBCIRCUIT_PREFIX } from '$lib/schematic/model';
import { blockPorts } from '$lib/schematic/blocks';
import { listed, t } from '$lib/i18n';
import type { App } from '$lib/state.svelte';
import { idealNote } from '$lib/breadboard/carriers';
import { onBoard } from '$lib/breadboard/edit';
import { BUILT_IN, partName, searchParts, type PartEntry } from './library';

/**
 * The parts this drawing brings with it: blocks boxed up from a piece of it,
 * and subcircuits pasted in as SPICE. Same shape as the built-in ones, so they
 * are searched and placed the same way.
 *
 * Inside a block, every block open around it and anything built from one are
 * kept out of reach: placed in there, a block would contain itself.
 */
export function drawingParts(app: App): PartEntry[] {
	const blocks = (app.schematic.blocks ?? [])
		.filter((block) => !app.wouldContainItself(block.id))
		.map(
			(block): PartEntry => ({
				kind: BLOCK_PREFIX + block.id,
				label: block.name,
				section: 'blocks',
				description: t('Block · {ports}', {
					ports: blockPorts(block)
						.map((port) => port.name)
						.join(' ')
				}),
				keywords: ['block']
			})
		);
	const imported = (app.schematic.subcircuits ?? []).map(
		(sub): PartEntry => ({
			kind: SUBCIRCUIT_PREFIX + sub.id,
			label: sub.name,
			section: 'imported',
			description: t('SPICE subcircuit · {ports}', { ports: sub.ports.join(' ') }),
			keywords: ['subckt', 'spice', 'imported']
		})
	);
	return [...blocks, ...imported];
}

/**
 * Every part that can be placed right now. On a breadboard that is only the
 * parts that have a shape to plug in, and the Uno, which sits beside it. A
 * block has none: it is a piece of a drawing.
 */
export function allParts(app: App): PartEntry[] {
	if (app.onBoard) return [...BUILT_IN, ...drawingParts(app)].filter((part) => onBoard(part.kind));
	return [...BUILT_IN, ...drawingParts(app)];
}

/** What a search puts behind the rest: on a breadboard, an ideal part behind the real ones that do the same. */
export const behindReal =
	(app: App) =>
	(part: PartEntry): boolean =>
		app.onBoard && idealNote(part.kind) !== null;

/** What a list of parts says of a search that found none: on a breadboard, the part it is that has no shape for one. */
export function noMatch(app: App, query: string): string {
	const text = query.trim();
	const beside = app.onBoard ? searchParts(BUILT_IN, text).filter((part) => !onBoard(part.kind)).slice(0, 3) : [];
	if (beside.length > 0) return t('Not on a breadboard: {parts}.', { parts: listed(beside.map(partName)) });
	return t('No match for “{query}”.', { query: text });
}

/**
 * Put a part in the hand, or put it back if it already is.
 *
 * Picking the part that is already armed is how people put it down, so it
 * toggles rather than re-arming.
 */
export function pickPart(app: App, kind: string, part?: string): void {
	app.tool = isArmed(app, kind, part) ? { mode: 'select' } : { mode: 'place', kind, part };
}

export const isArmed = (app: App, kind: string, part?: string): boolean =>
	app.tool.mode === 'place' && app.tool.kind === kind && app.tool.part === part;

/**
 * Take a block or an imported part out of the drawing, from the palette.
 * Returns what to tell the person, or null when it was refused — the editor's
 * notice says why.
 */
export function removeDrawingPart(app: App, part: PartEntry): string | null {
	const removed =
		part.section === 'blocks'
			? app.removeBlock(part.kind.slice(BLOCK_PREFIX.length))
			: part.section === 'imported'
				? app.removeSubcircuit(part.kind.slice(SUBCIRCUIT_PREFIX.length))
				: false;
	return removed ? t('Deleted {part}. Ctrl+Z to undo.', { part: part.label }) : null;
}
