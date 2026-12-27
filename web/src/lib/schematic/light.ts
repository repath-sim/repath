/** The light of an LED, drawn the same wherever there is one: on a symbol, a board and a breadboard. */

import type { Painter, Vec2 } from '$lib/canvas';

/**
 * An LED's light at `at`, `lit` from `brightness`: three passes, all added
 * rather than painted over each other. A wide halo for the spill, a tight one
 * for the part of it that is genuinely bright, and a hot core so the LED reads
 * as the source of the light rather than as something sitting in a pool of
 * it. One pass alone cannot do both ends — wide enough to spill is too faint
 * to look lit at full current. `reach` is the halo at no light and what full
 * light adds to it; `core` the same for the dot, in screen pixels. `strength`
 * is under 1 for a light that is going out.
 */
export function drawLight(
	painter: Painter,
	at: Vec2,
	rgb: readonly [number, number, number],
	lit: number,
	reach: readonly [number, number] = [14, 34],
	core: readonly [number, number] = [2.2, 4],
	strength = 1
): void {
	const halo = reach[0] + reach[1] * lit;
	painter.glow(at, halo, rgb, strength * Math.min(0.2 + lit * 0.5, 0.9));
	painter.glow(at, halo * 0.45, rgb, strength * Math.min(0.25 + lit * 0.55, 1));
	painter.dot(at, core[0] + core[1] * Math.min(lit, 1), {
		color: whiteHot(rgb, Math.max(lit - 0.75, 0) * 0.5),
		alpha: strength * Math.min(0.55 + lit * 0.5, 1)
	});
}

/**
 * Pull a colour toward white.
 *
 * Real light sources desaturate at their centre once they are bright enough to
 * saturate whatever is looking at them, and that is the cue the eye reads as
 * "very bright" — a pure hue can only get so convincing before it just looks
 * like a bigger patch of the same colour.
 */
export function whiteHot(rgb: readonly [number, number, number], amount: number): string {
	const t = Math.min(Math.max(amount, 0), 1);
	const mix = (c: number) => Math.round(c + (255 - c) * t);
	return `rgb(${mix(rgb[0])}, ${mix(rgb[1])}, ${mix(rgb[2])})`;
}
