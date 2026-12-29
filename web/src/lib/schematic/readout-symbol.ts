/**
 * The symbol of an instrument that is a case with its glass over a row of
 * terminals, for the families that have one.
 */

import type { Rect } from '$lib/canvas';
import { type Shape, type SymbolGeometry, path, rectShape } from './symbols';

/** A case with its glass, over a row of terminals named. */
export function readoutSymbol(screen: Rect, legs: readonly string[], names: readonly string[], top: number): SymbolGeometry {
	const jack = -top - 16;
	const x = (i: number) => (i - (legs.length - 1) / 2) * (legs.length > 2 ? 20 : 40);
	return {
		shapes: [
			rectShape({ x: -40, y: top + 2, w: 80, h: -2 * top - 12 }),
			rectShape(screen),
			...legs.flatMap((_, i): Shape[] => [{ kind: 'circle', cx: x(i), cy: jack, r: 3.5 }, path(`M${x(i)} ${jack + 3.5} V${-top}`)])
		],
		labels: names.map((text, i) => ({ x: x(i), y: jack - 11, text, size: 6.5, anchor: 'middle' as const, fine: true }))
	};
}
