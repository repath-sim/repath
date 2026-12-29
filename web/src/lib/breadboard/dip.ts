/**
 * The package a chip of the catalog comes in: a dual in-line one, with as many
 * legs as its pinout has names and its rows as far apart as it says.
 *
 * The bodies are the makers' package drawings, the middle of what they allow:
 * TI's P and N for the narrow ones, Atmel's 28P3 for the ATmega328P, and the
 * 0.6 in packages of the memories. The optocouplers' are Diodes' DIP-4
 * (diodes.com/assets/Package-Files/DIP-4.pdf) and the 4N35's
 * (vishay.com/docs/81181/4n35.pdf, page 6).
 */

import { chipOf } from '../schematic/model';
import { displayOf } from './displays';

/** Two rows of legs under a body: a chip, or a display. */
export interface Package {
	/** Each leg from pin 1, and the catalog pin it is. */
	legs: ReadonlyArray<{ name: string; pin: string }>;
	/** Between its two rows, in pitches: 3 or 6. */
	rows: 3 | 6;
	/** Its plastic, in millimetres: along its rows and across them. */
	length: number;
	width: number;
}

export interface Dip extends Package {
	/** Its name for each leg, from pin 1. */
	layout: readonly string[];
	/** Whether its end by pin 1 has a notch. One of four legs has only the dot. */
	notch: boolean;
}

/** How long the plastic is for so many legs, and how wide where that is not the usual for its rows. */
const NARROW: Readonly<Record<number, readonly [length: number, width?: number]>> = {
	4: [4.6, 6.5],
	6: [7.12, 6.5],
	8: [9.6],
	14: [19.3],
	16: [19.3],
	18: [22.5],
	20: [25.4],
	24: [31.6],
	28: [34.7, 7.3]
};
const WIDE: Readonly<Record<number, readonly [length: number, width?: number]>> = {
	24: [32],
	28: [37],
	40: [52.3]
};

/** The package of a chip, or null for a part that is not one, or is a board. */
export function dipOf(kind: string): Dip | null {
	const chip = chipOf(kind);
	if (!chip || chip.board) return null;
	const { layout, wide } = chip;
	const [length, width = wide ? 13.7 : 6.35] = (wide ? WIDE : NARROW)[layout.length] ?? [(layout.length / 2) * 2.54];
	return { layout, legs: layout.map((name) => ({ name, pin: name })), rows: wide ? 6 : 3, length, width, notch: layout.length > 4 };
}

/** The package of a chip or a display, or null for a part that has not two rows of legs. */
export const packageOf = (kind: string): Package | null => displayOf(kind) ?? dipOf(kind);
