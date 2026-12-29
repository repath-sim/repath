/**
 * An instrument whose reading is worked out by its own code, loaded with it:
 * the frequency counter and the wattmeter (`families/analyzers.ts`). The
 * compiler lists one for each such part, and whoever follows a run gives it
 * every piece of that run.
 */

import type { Chunk } from '$lib/engine';
import type { ShownReadout } from '$lib/meter';

export interface RunNames {
	unknownNames: readonly string[];
	elementNames: readonly string[];
	netNames: readonly string[];
}

/** What one such instrument has gathered of a run. */
export interface Tally {
	add(piece: Chunk): void;
}

export interface Readout {
	id: string;
	name: string;
	/** The digital nets whose every edge it counts. */
	nets: string[];
	start(run: RunNames): Tally;
	/** What it shows at `now`, or null before there is anything to show. */
	show(tally: Tally, now: number): ShownReadout | null;
	/** What its panel says of it, as `later` makes a message. */
	notes: string[];
}
