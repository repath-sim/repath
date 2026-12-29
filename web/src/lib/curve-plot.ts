/**
 * Where a curve tracer's curves fall on a plot, for its glass and its panel.
 */

import type { Rect } from './canvas';
import type { Family } from './tracer';

export interface CurvePlot {
	/** Each curve's points across `rect`, sizes from its lower left corner: a PNP's are drawn as an NPN's. */
	lines: Array<Array<{ x: number; y: number }>>;
	/** The ends of the axes, signed as the part has them. */
	volts: number;
	amps: number;
}

export function curvePlot({ curves }: Family, rect: Rect): CurvePlot {
	const furthest = (all: number[]) => all.reduce((most, value) => (Math.abs(value) > Math.abs(most) ? value : most), 0);
	const volts = furthest(curves.flatMap((curve) => curve.v));
	const amps = furthest(curves.flatMap((curve) => curve.i));
	const across = (value: number, end: number) => (end === 0 ? 0 : Math.max(value / end, 0));
	const lines = curves.map((curve) =>
		curve.v.map((v, k) => ({ x: rect.x + rect.w * across(v, volts), y: rect.y + rect.h * (1 - across(curve.i[k], amps)) }))
	);
	return { lines, volts, amps };
}

/** A character's width and a line's height in the panel's 9 px monospace. */
const CHAR = 5.4;
const LINE = 9;

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Each curve's label, at the end of its curve. One that would print over
 * another, or over what is `taken`, is left out: the last curve, the largest
 * step, is placed first.
 */
export function curveLabels(lines: CurvePlot['lines'], texts: readonly string[], taken: readonly Rect[] = []): Array<{ text: string; x: number; y: number }> {
	const boxes = [...taken];
	const out: Array<{ text: string; x: number; y: number }> = [];
	for (let n = lines.length - 1; n >= 0; n--) {
		const end = lines[n].at(-1);
		if (!end) continue;
		const label = { text: texts[n], x: end.x + 4, y: end.y + 3 };
		const box = textBox(label.text, label.x, label.y);
		if (boxes.some((other) => overlap(box, other))) continue;
		boxes.push(box);
		out.push(label);
	}
	return out;
}

/** What a text takes, from the start of its baseline. */
export const textBox = (text: string, x: number, y: number): Rect => ({ x, y: y - LINE + 2, w: text.length * CHAR, h: LINE });
