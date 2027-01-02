/**
 * What ties a schematic and a breadboard that are two drawings of one circuit.
 *
 * A part that is the same on both has one id and is not listed. What is listed
 * is each part of the board that stands for something else on the schematic.
 */

import type { Schematic } from '../schematic/model';
import type { Breadboard } from './lower';

/**
 * By the id of a part of the board, what it stands for on the schematic: the
 * parts by id, one inside a block by its path (`b1/r1`).
 *
 * - a chip: the gate in each of its units, `#1` after the second unit of one gate, null for a spare unit;
 * - a battery: the supply symbols, or `*` for one that only feeds the chips and switches;
 * - a bench supply: the same, `@1` after those on its second channel;
 * - a probe that names a net: the label that does;
 * - a probe or a label of the schematic that the board does not show, which is not on it: none.
 */
export type Twins = Readonly<Record<string, ReadonlyArray<string | null>>>;

/** The drawing that is not in view, beside the one that is. */
export interface OtherDrawing {
	schematic: Schematic;
	/** Present when it is the breadboard. */
	breadboard?: Breadboard;
	twins: Twins;
	/** The logic family the two were last the same in, when it is not the circuit's. */
	logic?: string;
	/** It is as repath made it from the one in view: nobody has touched it. */
	made?: boolean;
}

/** What a source stands for that the schematic does not have: what its gates and toggles run from. */
export const CHIPS_OWN = '*';

/** One reference of `Twins`, taken apart: the path, and what comes after it. */
export function readTwin(ref: string): { path: string; at: number } {
	const cut = ref.search(/[#@]\d+$/);
	return cut < 0 ? { path: ref, at: 0 } : { path: ref.slice(0, cut), at: Number(ref.slice(cut + 1)) };
}

/** Twins whose parts have been given other ids. */
export function rekeyTwins(twins: Twins, remap: ReadonlyMap<string, string>): Twins {
	const own = (ref: string) => {
		const [first, rest] = [ref.match(/^[^/#@]*/)![0], ref.replace(/^[^/#@]*/, '')];
		return (remap.get(first) ?? first) + rest;
	};
	return Object.fromEntries(
		Object.entries(twins).map(([id, refs]) => [remap.get(id) ?? id, refs.map((ref) => (ref === null ? null : own(ref)))])
	);
}
