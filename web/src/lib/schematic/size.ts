/**
 * How much there is to a circuit once its blocks are unfolded, asked before
 * any of it is unfolded.
 *
 * A block can hold ten of another, which holds ten of another: six levels of
 * that are a link of four hundred characters and a million parts. The limit on
 * what a link unpacks to does not see it, because the text stays short. So the
 * parts are counted from the definitions, each one once however many times it
 * is placed, and a circuit past the limit is refused at the door.
 */

import { t } from '../i18n';
import { BLOCK_PREFIX } from './model';

/**
 * The most parts and wire corners a circuit that arrives may come to. Far past
 * anything a person draws, and what is under it opens in a few seconds.
 */
export const SIZE_LIMIT = 20_000;

/** One sheet, by what counts towards its size: the kind of each part, and the corners of its wires. */
export interface Sheet {
	kinds: readonly string[];
	corners: number;
}

/** A block's definition, by its id and what is drawn in it. */
export interface SizedBlock {
	id: string;
	sheet: Sheet;
}

/**
 * Everything the engine and the editor would be handed: the drawing with every
 * block unfolded, and each definition once, placed or not.
 */
export function unfoldedSize(drawing: Sheet, blocks: readonly SizedBlock[]): number {
	const sheets = new Map<string, Sheet>();
	// The first of two with one id is the one that is placed: see `blockOf`.
	for (const { id, sheet } of blocks) if (!sheets.has(id)) sheets.set(id, sheet);

	const known = new Map<string, number>();
	const sizeOf = (sheet: Sheet): number =>
		sheet.kinds.reduce((sum, kind) => sum + 1 + insideOf(kind), sheet.corners);
	const insideOf = (kind: string): number => {
		if (!kind.startsWith(BLOCK_PREFIX)) return 0;
		const id = kind.slice(BLOCK_PREFIX.length);
		const counted = known.get(id);
		if (counted !== undefined) return counted;
		const sheet = sheets.get(id);
		if (!sheet) return 0;
		// Met again on its own way down, it is inside itself. That is refused by
		// its own name elsewhere; here it only must not go round for ever.
		known.set(id, 0);
		const size = sizeOf(sheet);
		known.set(id, size);
		return size;
	};

	const defined = blocks.reduce((sum, { sheet }) => sum + 1 + sheet.kinds.length + sheet.corners, 0);
	// Too much before anything is unfolded: no need to go down into it.
	return defined > SIZE_LIMIT ? defined : defined + sizeOf(drawing);
}

/** Throws, with the reason, for a circuit that would come to more than can be opened. */
export function mustFit(drawing: Sheet, blocks: readonly SizedBlock[]): void {
	if (unfoldedSize(drawing, blocks) <= SIZE_LIMIT) return;
	throw new Error(
		t('The circuit has too many parts once its blocks are opened up. The limit is {limit}. Nothing was opened.', {
			limit: SIZE_LIMIT.toLocaleString('en')
		})
	);
}

const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const field = (value: unknown, key: string): unknown =>
	typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

/** A sheet as a document has it, before anything in it has been checked. */
function sheetOf(raw: unknown): Sheet {
	return {
		kinds: list(field(raw, 'instances')).map((part) => String(field(part, 'kind'))),
		// A wire was its two ends once, with no list of points: it still opens as two.
		corners: list(field(raw, 'wires')).reduce<number>((sum, wire) => sum + Math.max(list(field(wire, 'points')).length, 2), 0)
	};
}

/** `mustFit` for the drawing of a document that has only been parsed. */
export function documentMustFit(schematic: unknown): void {
	mustFit(
		sheetOf(schematic),
		list(field(schematic, 'blocks')).map((block) => ({ id: String(field(block, 'id')), sheet: sheetOf(block) }))
	);
}
