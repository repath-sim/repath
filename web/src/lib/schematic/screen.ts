/**
 * What a part's screen shows: a flip moves the screen with the part, but never
 * mirrors what is on it.
 */

import type { Painter, Rect } from '$lib/canvas';
import { transformPoint, type Instance } from './model';

/**
 * Run `draw`, in the symbol's own coordinates, where the screen at `area` of a
 * placed part is, turned by `angle` degrees about its middle.
 */
export function onScreen(painter: Painter, instance: Instance, area: Rect, angle: number, draw: () => void): void {
	const x = area.x + area.w / 2;
	const y = area.y + area.h / 2;
	const at = transformPoint(x, y, instance.rotation, instance.mirrored === true);
	painter.transformed({ x: instance.x + at.x, y: instance.y + at.y }, angle, () => painter.transformed({ x: -x, y: -y }, 0, draw));
}
