/**
 * A saved trace, as a scope's REF key keeps it: what was on the screen, drawn
 * behind what comes after, from the same left edge.
 *
 * It is a copy, so the run can go on, start again or let its memory go. It
 * lasts as long as the page does.
 */
import { visibleRange } from './plot';

export interface ReferenceTrace {
	key: string;
	label: string;
	unit: string;
	colour: string;
	/** Seconds from the left edge of the screen it was saved from. */
	time: Float64Array;
	samples: Float64Array;
}

/** As many points as a wide screen can show apart, a low and a high to a column. */
const COLUMNS = 2000;

/**
 * The stretch from `from` to `to` of one signal, thinned to the lowest and
 * highest sample of each column so that no spike is lost.
 */
export function screenOf(
	time: Float64Array,
	samples: Float64Array,
	from: number,
	to: number
): { time: Float64Array; samples: Float64Array } {
	const { start, end } = visibleRange(time, from, to);
	const count = end - start;
	if (count <= 2 * COLUMNS) {
		return {
			time: Float64Array.from(time.subarray(start, end), (t) => t - from),
			samples: samples.slice(start, end)
		};
	}
	const times: number[] = [];
	const values: number[] = [];
	for (let column = 0; column < COLUMNS; column++) {
		const first = start + Math.floor((column * count) / COLUMNS);
		const next = start + Math.floor(((column + 1) * count) / COLUMNS);
		let low = first;
		let high = first;
		for (let i = first + 1; i < next; i++) {
			if (samples[i] < samples[low]) low = i;
			if (samples[i] > samples[high]) high = i;
		}
		for (const i of low < high ? [low, high] : [high, low]) {
			if (times.length && times[times.length - 1] === time[i] - from) continue;
			times.push(time[i] - from);
			values.push(samples[i]);
		}
	}
	return { time: Float64Array.from(times), samples: Float64Array.from(values) };
}
