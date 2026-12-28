/**
 * The scope's cursors: two instants and two levels, dragged over the screen.
 *
 * Each is kept as a place on the screen, from 0 at the left or the top to 1,
 * and read off the scales as they are then, which is what a bench scope's
 * cursors do when its knobs are turned.
 */
import type { Rect } from './plot-layout';

export interface Cursors {
	/** Across the screen. */
	t: [number, number];
	/** Down the screen. */
	y: [number, number];
	/** Which trace the two levels are read on. */
	source: number;
}

export const newCursors = (): Cursors => ({ t: [1 / 3, 2 / 3], y: [1 / 3, 2 / 3], source: 0 });

export interface CursorHandle {
	axis: 't' | 'y';
	index: 0 | 1;
}

/** The cursor line nearest a point, if one is within `reach` pixels of it. */
export function cursorNear(
	cursors: Cursors,
	plot: Rect,
	x: number,
	y: number,
	reach: number,
	/** There are no levels to take where there are no analog traces. */
	levels: boolean
): CursorHandle | null {
	let best: CursorHandle | null = null;
	let distance = reach;
	for (const index of [0, 1] as const) {
		const across = Math.abs(x - (plot.x + cursors.t[index] * plot.w));
		if (across <= distance) [best, distance] = [{ axis: 't', index }, across];
		if (!levels) continue;
		const down = Math.abs(y - (plot.y + cursors.y[index] * plot.h));
		if (down <= distance) [best, distance] = [{ axis: 'y', index }, down];
	}
	return best;
}

/** Where a trace is drawn, as the scope maps a value to a pixel. */
export interface Band {
	top: number;
	h: number;
	span: { lo: number; hi: number };
	centre: number;
	gain: number;
	/** In divisions, five to the band. */
	offset: number;
}

export function pixelOf(band: Band, value: number): number {
	const scaled = band.centre + (value - band.centre) * band.gain;
	const y = band.top + band.h - ((scaled - band.span.lo) / (band.span.hi - band.span.lo)) * band.h;
	return y - band.offset * (band.h / 5);
}

/** The value a pixel stands for: `pixelOf` the other way round. */
export function valueOfPixel(band: Band, y: number): number {
	const up = (band.top + band.h - y - band.offset * (band.h / 5)) / band.h;
	const scaled = band.span.lo + up * (band.span.hi - band.span.lo);
	return band.centre + (scaled - band.centre) / band.gain;
}

/** A signal at an instant, on the straight line between the samples either side; null outside them. */
export function sampleAt(time: Float64Array, samples: Float64Array, at: number): number | null {
	if (time.length === 0 || at < time[0] || at > time[time.length - 1]) return null;
	let lo = 0;
	let hi = time.length - 1;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (time[mid] < at) lo = mid + 1;
		else hi = mid;
	}
	if (lo === 0 || time[lo] === at) return samples[lo];
	const share = (at - time[lo - 1]) / (time[lo] - time[lo - 1]);
	return samples[lo - 1] + share * (samples[lo] - samples[lo - 1]);
}

/** The box a cursor's name is written in. */
export type Tag = Rect & { name: string };

const TAG_GAP = 3;

/**
 * The boxes of the four names, inside the plot and apart: `t` at its foot, `y`
 * at its left, clear of each other and of what is written there, `taken`.
 */
export function cursorTags(cursors: Cursors, plot: Rect, tag: { w: number; h: number }, levels: boolean, taken: Rect[] = []): Tag[] {
	const tags: Tag[] = [];
	const right = plot.x + plot.w;
	const foot = plot.y + plot.h - tag.h - TAG_GAP;
	const xs = cursors.t.map((place) => plot.x + place * plot.w);
	const near = Math.abs(xs[0] - xs[1]) < tag.w + 2 * TAG_GAP;
	const first = xs[0] <= xs[1] ? 0 : 1;
	xs.forEach((x, i) => {
		// After its line, but before it where the other line, or the edge, is there.
		const before = (near && i === first) || x + TAG_GAP + tag.w > right;
		let at = before ? x - TAG_GAP - tag.w : x + TAG_GAP;
		if (at < plot.x) at = x + TAG_GAP;
		const other = tags[0];
		const under = other && at < other.x + other.w && other.x < at + tag.w;
		tags.push({ name: `t${i + 1}`, x: at, y: under ? foot - tag.h - TAG_GAP : foot, ...tag });
	});
	if (!levels) return tags;
	const ys = cursors.y.map((place) => plot.y + place * plot.h);
	const close = Math.abs(ys[0] - ys[1]) < 2 * TAG_GAP + tag.h;
	const upper = ys[0] <= ys[1] ? 0 : 1;
	ys.forEach((y, i) => {
		// Over its line, but under it where the other line, or the top, is there.
		const under = (close && i !== upper) || y - TAG_GAP - tag.h < plot.y;
		let top = under ? y + TAG_GAP : y - TAG_GAP - tag.h;
		if (top + tag.h > plot.y + plot.h) top = y - TAG_GAP - tag.h;
		let x = plot.x + TAG_GAP;
		// Along its line past whatever is there.
		const hit = () => [...tags, ...taken].find((o) => x < o.x + o.w + 1 && o.x < x + tag.w + 1 && top < o.y + o.h + 1 && o.y < top + tag.h + 1);
		for (let o = hit(); o; o = hit()) x = o.x + o.w + TAG_GAP;
		tags.push({ name: `y${i + 1}`, x, y: top, ...tag });
	});
	return tags;
}
