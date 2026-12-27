/** The stretch of a live run a bus can be read from. */

import type { Capture } from '$lib/capture';
import type { TransientRun } from '$lib/engine';
import { firstAfter, levelAt } from '$lib/transitions';
import type { Lines } from './decode';
import type { Role } from './settings';

/**
 * The edges of a bus's lines from where every one of them has all of its own.
 * An older edge that was let go, or one too fast to keep, would be read as
 * bytes that were never sent. `from` is 0 where the whole run is there.
 */
export function completeLines(
	run: Pick<TransientRun, 'time' | 'digital' | 'bursts'>,
	capture: Pick<Capture, 'completeSince' | 'drawnSince' | 'openingState'> | null,
	nets: ReadonlyArray<{ role: Role; net: number }>,
	/** The lines are on the wires only while they are looked at, as I²C's are. */
	drawn = false,
	/** Where reading has got to: what is up to here is not asked for again. */
	after = 0
): { lines: Lines; from: number; to: number } {
	const from = Math.max(
		0,
		...nets.map(({ net }) =>
			Math.max(
				capture?.completeSince(net) ?? 0,
				run.bursts?.[net]?.at(-1)?.to ?? 0,
				drawn ? (capture?.drawnSince(net) ?? 0) : 0
			)
		)
	);
	const start = Math.max(from, after);
	const lines: Lines = {};
	for (const { role, net } of nets) {
		let events = run.digital[net];
		let opening = capture?.openingState(net) ?? 'unknown';
		if (start > 0) {
			opening = levelAt(events, start, opening);
			events = events.slice(firstAfter(events, start));
		}
		lines[role] = { events, opening };
	}
	return { lines, from, to: run.time[run.time.length - 1] };
}
