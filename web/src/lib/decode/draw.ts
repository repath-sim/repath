/** The decoded frames as labelled boxes, in a lane of the scope. */

import { boxText } from './text';
import type { Frame } from './decode';
import type { Protocol } from './settings';

export interface BoxLane {
	ctx: CanvasRenderingContext2D;
	frames: readonly Frame[];
	protocol: Protocol;
	top: number;
	height: number;
	/** The times at the two edges of the plot, and where a time falls between them. */
	from: number;
	to: number;
	toX: (t: number) => number;
	selected: Frame | null;
	colour: (token: string) => string;
}

/** A box narrower than this, in pixels, has no room to be one: it joins its neighbours. */
const NARROW = 9;
/** A fault is at least this wide, however short the frame was: it is what one looks for. */
const FAULT = 3;

/** The first of the frames that ends after `time`. */
function firstEnding(frames: readonly Frame[], time: number): number {
	let lo = 0;
	let hi = frames.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (frames[mid].to < time) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

export function drawBoxes({ ctx, frames, protocol, top, height, from, to, toX, selected, colour }: BoxLane): void {
	const y = top + 1;
	const h = height - 2;
	const faults: Array<[number, number]> = [];
	// The stretch of narrow boxes being gathered.
	let run: [number, number] | null = null;
	const flush = () => {
		if (!run) return;
		ctx.fillStyle = colour('--accent');
		ctx.globalAlpha = 0.35;
		ctx.fillRect(run[0], y, Math.max(run[1] - run[0], 1), h);
		ctx.globalAlpha = 1;
		run = null;
	};

	ctx.save();
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.lineWidth = 1;
	for (let k = firstEnding(frames, from); k < frames.length && frames[k].from <= to; k++) {
		const frame = frames[k];
		const left = toX(frame.from);
		const width = toX(frame.to) - left;
		if (frame.error) faults.push([left, Math.max(width, FAULT)]);
		if (width < NARROW) {
			if (run && left - run[1] < NARROW) run[1] = left + width;
			else {
				flush();
				run = [left, left + width];
			}
			continue;
		}
		flush();
		const ink = colour(frame.error ? '--danger' : '--accent');
		ctx.fillStyle = ink;
		ctx.globalAlpha = frame.error ? 0.28 : 0.14;
		ctx.fillRect(left + 0.5, y, width - 1, h);
		ctx.globalAlpha = 1;
		ctx.strokeStyle = ink;
		ctx.strokeRect(left + 0.5, y + 0.5, width - 1, h - 1);
		// Written in the part of the box that can be seen.
		const seen = Math.max(left, toX(from));
		const end = Math.min(left + width, toX(to));
		const text = boxText(frame, protocol).find((option) => ctx.measureText(option).width <= end - seen - 4);
		if (text) {
			ctx.fillStyle = colour('--text');
			ctx.fillText(text, (seen + end) / 2, top + height / 2);
		}
	}
	flush();
	ctx.fillStyle = colour('--danger');
	for (const [left, width] of faults) if (width < NARROW) ctx.fillRect(left, y, width, h);
	if (selected && selected.to >= from && selected.from <= to) {
		const left = toX(selected.from);
		ctx.strokeStyle = colour('--text');
		ctx.lineWidth = 2;
		ctx.strokeRect(left - 1, top, Math.max(toX(selected.to) - left, FAULT) + 2, height);
	}
	ctx.restore();
}
