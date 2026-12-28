/**
 * The figure of the XY display: the scale of its axes, and the line through its
 * samples as what the screen can show of it.
 */
import type { Rect } from './plot-layout';

export interface Range {
	lo: number;
	hi: number;
}

/** Of one unit, but one of them so much the smaller that at one scale it would fill less than this of its side. */
const LEAST_FILL = 0.2;

/**
 * The ends of both axes. Two traces of one unit get one scale, as many units to
 * a pixel across as up, so that a circle is round; but not where that would
 * leave one of them a line, as the input of an amplifier beside its output.
 */
export function xyRanges(x: Range, y: Range, oneUnit: boolean, plot: Pick<Rect, 'w' | 'h'>): { x: Range; y: Range; square: boolean } {
	const across = (x.hi - x.lo) / plot.w;
	const up = (y.hi - y.lo) / plot.h;
	const scale = Math.max(across, up);
	if (!oneUnit || !(Math.min(across, up) >= LEAST_FILL * scale)) return { x, y, square: false };
	const about = ({ lo, hi }: Range, side: number): Range => {
		const middle = (lo + hi) / 2;
		return { lo: middle - (scale * side) / 2, hi: middle + (scale * side) / 2 };
	};
	return { x: about(x, plot.w), y: about(y, plot.h), square: true };
}

/** Points nearer than this to the last one kept, in pixels, add nothing to the line. */
const NEAR = 0.4;

export interface Figure {
	/** `x0, y0, x1, y1, …` in pixels, of which the first `count` numbers are the line. */
	points: Float32Array;
	count: number;
	/** How long the line is, in pixels. */
	length: number;
}

/**
 * The line through the samples `[start, end)`, on the screen. A sample that is
 * not a number is passed over. `into` is used again when it is large enough: a
 * run draws this some thirty times a second.
 */
export function xyFigure(
	xs: ArrayLike<number>,
	ys: ArrayLike<number>,
	start: number,
	end: number,
	ranges: { x: Range; y: Range },
	plot: Rect,
	into?: Float32Array
): Figure {
	const most = 2 * Math.max(end - start, 0);
	const points = into && into.length >= most ? into : new Float32Array(most);
	const perX = plot.w / (ranges.x.hi - ranges.x.lo);
	const perY = plot.h / (ranges.y.hi - ranges.y.lo);
	const left = plot.x - ranges.x.lo * perX;
	const base = plot.y + plot.h + ranges.y.lo * perY;
	let count = 0;
	let length = 0;
	let px = NaN;
	let py = NaN;
	for (let i = start; i < end; i++) {
		const x = left + xs[i] * perX;
		const y = base - ys[i] * perY;
		const dx = x - px;
		const dy = y - py;
		const far = dx * dx + dy * dy;
		// The last one is kept, for the line to end where the beam is.
		if (far < NEAR * NEAR && i < end - 1) continue;
		if (!Number.isFinite(x + y)) continue;
		if (count > 0) length += Math.sqrt(far);
		points[count++] = px = x;
		points[count++] = py = y;
	}
	return { points, count, length };
}

/** How much of the plot a line this long covers before its passes run together. */
const CROWDED = 0.25;

/**
 * Whether a figure is dense: then each part of it is drawn faint, and where the
 * beam goes often is brighter, as on a tube.
 */
export const isDense = (length: number, plot: Pick<Rect, 'w' | 'h'>): boolean => length * 1.5 > CROWDED * plot.w * plot.h;
