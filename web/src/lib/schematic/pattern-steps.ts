/**
 * The steps of a pattern generator's pattern, as text: apart from
 * `families/patterns.ts` so that its panel can read them.
 */

import { PATTERN_LEGS } from './instruments';

/** The lines that carry the data, bit 0 first. */
export const DATA_LEGS = PATTERN_LEGS.slice(0, 8);

/** The most steps a pattern holds: a longer one would not fit in a share link. */
export const MOST_STEPS = 1024;

export interface Steps {
	/** A byte for each step, bit 0 for D0. */
	steps: number[];
	/** The first word that is no byte, where the pattern stops, or null. */
	bad: string | null;
	/** More was written than is played. */
	over: boolean;
}

/** Bytes written in hex, apart by spaces or commas. */
export function parseSteps(text: string): Steps {
	const steps: number[] = [];
	for (const word of text.split(/[\s,;]+/)) {
		if (word === '') continue;
		if (!/^[0-9a-f]{1,2}$/i.test(word)) return { steps, bad: word, over: false };
		if (steps.length === MOST_STEPS) return { steps, bad: null, over: true };
		steps.push(parseInt(word, 16));
	}
	return { steps, bad: null, over: false };
}

export const formatSteps = (steps: readonly number[]): string => steps.map((step) => step.toString(16).padStart(2, '0').toUpperCase()).join(' ');
