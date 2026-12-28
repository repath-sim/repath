/** The stretch of a live run a bus can be read from. */

import type { Capture } from '$lib/capture';
import type { TransientRun } from '$lib/engine';
import { firstAfter, levelAt } from '$lib/transitions';
import type { Lines } from './decode';
import type { Role } from './settings';

/**
 * Lines that begin to be drawn in the middle of a run jump to their levels of the
 * moment. A driven line jumps at that instant, and one read back off the wire a
 * moment after: read as an edge, it was a start in the middle of a transfer, and
 * every byte after it was nonsense. It takes a nanosecond, and 40 with a
 * nanofarad on the line, which is past what an I²C bus may have; this long, in
 * seconds, is after it and before anything a bus does.
 */
const SETTLE = 100e-9;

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
	const joined = (since: number) => (since > 0 ? since + SETTLE : 0);
	const from = Math.max(
		0,
		...nets.map(({ net }) =>
			Math.max(
				capture?.completeSince(net) ?? 0,
				run.bursts?.[net]?.at(-1)?.to ?? 0,
				drawn ? joined(capture?.drawnSince(net) ?? 0) : 0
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
