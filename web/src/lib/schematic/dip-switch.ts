/**
 * A DIP switch: four or eight switches in one package, position `n` between legs
 * `An` and `Bn`, which are across the package from each other.
 *
 * Which are closed to start with is a text of their numbers, so one field
 * holds them all. A hand moves one at a time during a run: see `hands.ts`.
 *
 * Figures: APEM DS series, at most 100 mΩ closed and at least 100 MΩ open.
 */

import type { Vec2 } from '$lib/canvas';
import type { Instance } from './model';

export const DIP_KIND = 'dipswitch';
export const DIP_ON = 0.1;
export const DIP_OFF = 100e6;
export const DIP_MOST = 8;

export const dipCount = ({ params }: Pick<Instance, 'params'>): number => (params.positions === '4' ? 4 : DIP_MOST);
export const dipKeys = (count = DIP_MOST): string[] => Array.from({ length: count }, (_, i) => String(i + 1));

/** The positions that are closed to start with: every digit of the field that is one of the switch's. */
export const dipRest = (instance: Pick<Instance, 'params'>): ReadonlySet<string> => new Set(dipKeys(dipCount(instance)).filter((key) => String(instance.params.on ?? '').includes(key)));

/** The field with one position put over. */
export const dipFlipped = (instance: Pick<Instance, 'params'>, key: string): string => {
	const on = dipRest(instance);
	return dipKeys(dipCount(instance))
		.filter((k) => on.has(k) !== (k === key))
		.join(' ');
};

// ---- its symbol ------------------------------------------------------------

/** From one position to the next, and from the middle to a pin. */
export const DIP_PITCH = 20;
export const DIP_REACH = 30;
/** The slot a position's knob slides in, and the knob: right when closed. */
export const DIP_SLOT = { w: 20, h: 10 };
export const DIP_KNOB = 10;

export const dipRow = (index: number, count: number): number => (index - (count - 1) / 2) * DIP_PITCH;
export const dipKnob = (index: number, count: number, closed: boolean) => ({ x: closed ? DIP_SLOT.w / 2 - DIP_KNOB : -DIP_SLOT.w / 2, y: dipRow(index, count) - DIP_SLOT.h / 2, w: DIP_KNOB, h: DIP_SLOT.h });

/** The position a point of the symbol is on, or null. */
export function dipControlAt(instance: Pick<Instance, 'params'>, p: Vec2): string | null {
	const count = dipCount(instance);
	if (Math.abs(p.x) > DIP_SLOT.w / 2 + 4) return null;
	const at = dipKeys(count).findIndex((_, i) => Math.abs(p.y - dipRow(i, count)) <= DIP_PITCH / 2);
	return at < 0 ? null : String(at + 1);
}
