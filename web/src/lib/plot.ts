/**
 * The arithmetic of drawing a trace, apart from the canvas it is drawn on.
 *
 * The scope holds tens of thousands of samples per signal and repaints many
 * times a second, so what it draws has to be only what can be seen, reduced to
 * what a pixel can show. Kept here, as plain functions, so that reduction can
 * be checked against the samples it stands for — a trace that quietly dropped
 * a spike would be a scope lying about the one thing it is for.
 */

import type { Burst, DigitalTransition, LogicState } from './engine';
import { firstAfter } from './transitions';
import { formatWithUnit } from './units';

/** First index whose time is at or after `at`, or `time.length` if none is. */
function lowerBound(time: ArrayLike<number>, at: number): number {
	let lo = 0;
	let hi = time.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (time[mid] < at) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

/** First index whose time is after `at`, or `time.length` if none is. */
function upperBound(time: ArrayLike<number>, at: number): number {
	let lo = 0;
	let hi = time.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (time[mid] <= at) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

/**
 * The samples a window of time needs, as `[start, end)`.
 *
 * One sample either side of the window as well, so the line runs out to the
 * frame's edge rather than stopping at the last sample inside it.
 */
export function visibleRange(
	time: ArrayLike<number>,
	from: number,
	to: number
): { start: number; end: number } {
	const start = Math.max(0, lowerBound(time, from) - 1);
	const end = Math.min(time.length, upperBound(time, to) + 1);
	return { start, end: Math.max(start, end) };
}

/**
 * A trace reduced to what its pixels can show.
 *
 * Every pixel column keeps its first and last sample, so the line joins its
 * neighbours where it did, and its lowest and highest, in the order they came,
 * so a spike one sample wide is still drawn at its full height. That is four
 * points a column at most, whatever the memory holds; a column with four
 * samples or fewer is passed through untouched, which is why a zoomed-in trace
 * looks exactly as it did before any of this.
 *
 * Returned as `[x0, v0, x1, v1, …]`: the position in pixels and the value
 * still in the signal's own units, for the caller to scale.
 */
export function decimate(
	time: ArrayLike<number>,
	values: ArrayLike<number>,
	start: number,
	end: number,
	toX: (t: number) => number
): number[] {
	const out: number[] = [];
	let i = start;
	while (i < end) {
		const x0 = toX(time[i]);
		const column = Math.floor(x0);
		let j = i + 1;
		while (j < end && Math.floor(toX(time[j])) === column) j++;
		if (j - i <= 4) {
			for (let k = i; k < j; k++) out.push(toX(time[k]), values[k]);
		} else {
			let min = i;
			let max = i;
			for (let k = i + 1; k < j; k++) {
				if (values[k] < values[min]) min = k;
				if (values[k] > values[max]) max = k;
			}
			const last = j - 1;
			const inside = min < max ? [min, max] : [max, min];
			for (const k of [i, ...inside, last]) {
				// Three or two points when the extremes are the ends themselves.
				const x = toX(time[k]);
				const n = out.length;
				if (n >= 2 && out[n - 2] === x && out[n - 1] === values[k]) continue;
				out.push(x, values[k]);
			}
		}
		i = j;
	}
	return out;
}

/** Edges closer together than this, in pixels, cannot be told apart. */
const CLOSE = 2;
/** So many close edges in a row are drawn as a band; fewer, as the pulse they are. */
const RUN = 4;

export interface LaneShape {
	/** Stretches of the line, each a list of corners: where on the screen, and the level there. */
	lines: Array<Array<[x: number, state: LogicState]>>;
	/** Where the net switched faster than the screen can show, from one place to another. */
	bands: Array<[from: number, to: number]>;
}

/**
 * A logic lane between two times, as what is to be drawn of it.
 *
 * Where the edges are further apart than a pixel can tell, it is a line from
 * level to level. Where they are not, or where the engine kept a burst instead
 * of the edges, it is a band and nothing else: a line through there joins
 * whichever samples fell there, and reads as a slow signal that does not exist.
 *
 * The cost goes with the pixels, not with the edges: a crowded stretch is
 * crossed by bisection.
 */
export function laneShape(
	events: readonly DigitalTransition[],
	bursts: readonly Burst[],
	from: number,
	to: number,
	toX: (t: number) => number,
	opening: LogicState = 'unknown'
): LaneShape {
	if (!(to > from)) return { lines: [], bands: [] };
	const scale = (toX(to) - toX(from)) / (to - from);
	const close = CLOSE / scale;
	const levelAfter = (index: number) => (index === 0 ? opening : events[index - 1].state);

	// The stretches to be drawn as bands: the engine's bursts and the crowds of edges, in order.
	const spans: Array<[number, number]> = [];
	for (const burst of bursts) {
		if (burst.to > from && burst.from < to) spans.push([burst.from, burst.to]);
	}
	for (let i = firstAfter(events, from); i < events.length && events[i].time <= to; ) {
		let last = i;
		let count = 1;
		while (last + 1 < events.length && events[last + 1].time <= to && events[last + 1].time - events[last].time < close) {
			// The last edge within reach of this one: all between are within reach of each other.
			const next = Math.max(last + 1, firstAfter(events, Math.min(events[last].time + close, to)) - 1);
			count += next - last;
			last = next;
		}
		if (count >= RUN) spans.push([events[i].time, events[last].time]);
		i = last + 1;
	}
	spans.sort((a, b) => a[0] - b[0]);

	const shape: LaneShape = { lines: [], bands: [] };
	const merged: Array<[number, number]> = [];
	for (const [start, end] of spans) {
		const before = merged[merged.length - 1];
		if (before && start <= before[1] + close) before[1] = Math.max(before[1], end);
		else merged.push([start, end]);
	}

	// The line, between the bands: from where the window or a band ends to where the next band or the window does.
	let at = from;
	for (const [start, end] of [...merged, [to, to]]) {
		const stop = Math.min(start, to);
		if (stop > at) {
			let index = firstAfter(events, at);
			const line: LaneShape['lines'][number] = [[toX(at), levelAfter(index)]];
			for (; index < events.length && events[index].time <= stop; index++) {
				const x = toX(events[index].time);
				line.push([x, levelAfter(index)], [x, events[index].state]);
			}
			line.push([toX(stop), line[line.length - 1][1]]);
			shape.lines.push(line);
		}
		if (start < to && end > start) {
			const left = toX(Math.max(start, from));
			shape.bands.push([left, Math.max(toX(Math.min(end, to)), left + 1)]);
		}
		at = Math.max(at, end);
	}
	return shape;
}

/** Lowest and highest value in `[start, end)`. A NaN compares false either way, so it is passed over. */
export function extent(
	values: ArrayLike<number> | undefined,
	start: number,
	end: number,
	into: { lo: number; hi: number } = { lo: Infinity, hi: -Infinity }
): { lo: number; hi: number } {
	if (!values) return into;
	// Kept in locals: writing to the object at each new extreme made this loop, over a
	// screen of samples, one of the larger costs of a frame.
	let { lo, hi } = into;
	const last = Math.min(end, values.length);
	for (let i = start; i < last; i++) {
		const v = values[i];
		if (v < lo) lo = v;
		if (v > hi) hi = v;
	}
	into.lo = lo;
	into.hi = hi;
	return into;
}

/**
 * Where the gridlines go: every multiple of `step` from `lo` to `hi`.
 *
 * Each one computed as a multiple rather than by adding the step again and
 * again, which drifts: the zero line came out as `-0.0555fV`. And anything
 * that close to zero is zero.
 */
export function ticks(lo: number, hi: number, step: number, slack = 0): number[] {
	if (!(step > 0) || !Number.isFinite(lo) || !Number.isFinite(hi)) return [];
	const out: number[] = [];
	// A line sitting exactly on an end is kept, whatever the division rounds to.
	const first = Math.ceil(lo / step - 1e-9);
	const last = hi + slack + step * 1e-9;
	for (let k = first; k * step <= last && out.length < 1000; k++) {
		const v = k * step;
		out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
	}
	return out;
}

/**
 * Where the names along an axis go: each centred on its place, the last pushed
 * in from `edge` so that it is whole, and null where the one after has the room.
 */
export function axisNames(names: ReadonlyArray<{ x: number; width: number }>, edge: number): Array<number | null> {
	let free = Infinity;
	const places = names.map((): number | null => null);
	for (let i = names.length - 1; i >= 0; i--) {
		const half = names[i].width / 2;
		const at = Math.min(names[i].x, edge - half - 1);
		if (at + half > free) continue;
		places[i] = at;
		free = at - half - 4;
	}
	return places;
}

/**
 * A time on the axis, with as many figures as its neighbours need to differ.
 *
 * Three significant figures are plenty at the start of a run and useless one
 * second into it: a fifty-microsecond window there labelled every gridline
 * "1s". The figures needed are however many decades lie between the time and
 * the spacing of the grid.
 */
export function timeLabel(t: number, step: number): string {
	if (t === 0 || !(step > 0)) return formatWithUnit(t, 's', 3);
	const decades = Math.floor(Math.log10(Math.abs(t))) - Math.floor(Math.log10(step));
	const digits = Math.min(Math.max(3, decades + 1), 15);
	return formatWithUnit(t, 's', digits);
}

/**
 * Where a logic lane is drawn from, in a window that starts at `from`. A lane
 * starts where the traces do (`first`), except one whose edges are kept further
 * back, for a bus to be read from: that one is drawn as far as they are whole
 * (`since`), so that a byte picked from a while ago still has its lines.
 */
export function laneStart(first: number, from: number, since: number, kept: boolean): number {
	return Math.max(kept ? Math.max(from, 0) : first, since);
}

/**
 * How far one wheel event turns the timebase, or null for one that should not.
 *
 * A mouse wheel sends a notch at a time and a trackpad sends dozens of small
 * deltas for one gesture; a fixed step per event made a trackpad swipe race
 * the timebase to a nanosecond. So the factor follows the size of the delta —
 * a notch, about a hundred pixels, is the 1.25 it always was. A sideways
 * scroll is not a zoom, and neither is Shift-scroll, which browsers turn
 * sideways.
 */
export function wheelFactor(event: {
	deltaX: number;
	deltaY: number;
	deltaMode: number;
}): number | null {
	if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return null;
	// Lines and pages in pixels, near enough: what browsers take them to be.
	const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
	const factor = Math.exp((event.deltaY * unit * Math.log(1.25)) / 100);
	return Math.min(Math.max(factor, 0.5), 2);
}
