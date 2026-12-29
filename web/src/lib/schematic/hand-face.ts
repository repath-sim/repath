/**
 * What moves on a module that a hand works, in its symbol's frame: a key held,
 * a stick pushed, a knob turned, motion seen. Both the schematic and the flat
 * board paint it, from the same instant of the run.
 */

import { IR_REMOTE_KIND, remote } from './infrared';
import type { Painter } from '$lib/canvas';
import {
	ENCODER_DETENTS,
	ENCODER_KIND,
	JOYSTICK_KIND,
	KEY_SIDE,
	KEYPAD_KIND,
	keyMiddle,
	MOTION_KIND,
	MOTION_LENS,
	STICK,
	stickAt,
	TURN_KNOB,
	type HandState
} from './hands';
import { DIP_KIND, dipCount, dipKeys, dipKnob } from './dip-switch';
import type { Instance } from './model';

export interface HandView {
	/** What each module worked by hand shows, by id. */
	hands?: ReadonlyMap<string, HandState>;
	ink: string;
	/** What a hand is on is painted in. */
	touch: string;
	/** How many times larger than its symbol it is drawn: its lines are not. */
	times?: number;
}

/** Motion seen: this far out from the lens, and so much of a turn each. */
export const MOTION_WAVES = [38, 44] as const;
export const MOTION_SWEEP = Math.PI / 3;

export function drawHandFace(painter: Painter, view: HandView, instance: Instance): void {
	const state = view.hands?.get(instance.id);
	const { ink, touch, times = 1 } = view;
	const line = (color: string, width: number) => ({ color, width: width / times });
	const down = (key: string) => state?.down.has(key) ?? false;
	painter.placed(instance, () => {
		if (instance.kind === DIP_KIND) {
			const count = dipCount(instance);
			for (const [i, key] of dipKeys(count).entries()) painter.rect(dipKnob(i, count, down(key)), down(key) ? { color: touch } : undefined, line(down(key) ? touch : ink, 1.5));
		} else if (instance.kind === KEYPAD_KIND) {
			for (const key of state?.down ?? []) {
				const { x, y } = keyMiddle(key);
				painter.rect({ x: x - KEY_SIDE / 2, y: y - KEY_SIDE / 2, w: KEY_SIDE, h: KEY_SIDE }, { color: touch, alpha: 0.5 }, line(touch, 2));
			}
		} else if (instance.kind === IR_REMOTE_KIND) {
			// On a board the keys are at their size, and `times` is given.
			const radius = view.times === undefined ? remote.ring : remote.keyRadius;
			for (const [i, [key]] of remote.keys.entries()) if (down(key)) painter.circle(remote.keyAt(i), radius, { color: touch, alpha: 0.5 }, line(touch, 2));
		} else if (instance.kind === JOYSTICK_KIND) {
			const at = stickAt(instance);
			painter.circle(at, STICK.cap, down('sw') ? { color: touch, alpha: 0.5 } : undefined, line(ink, 1.5));
			painter.circle(at, STICK.cap - 6, undefined, line(ink, 1));
		} else if (instance.kind === ENCODER_KIND) {
			const angle = ((state?.detent ?? 0) * 2 * Math.PI) / ENCODER_DETENTS;
			const on = (r: number) => ({ x: TURN_KNOB.x + r * Math.sin(angle), y: TURN_KNOB.y - r * Math.cos(angle) });
			painter.circle(TURN_KNOB, TURN_KNOB.r, down('sw') ? { color: touch, alpha: 0.5 } : undefined, line(ink, 1.5));
			painter.line(on(TURN_KNOB.r * 0.45), on(TURN_KNOB.r * 0.9), line(ink, 2.5));
		} else if (instance.kind === MOTION_KIND && down('motion')) {
			const waves = new Path2D();
			for (const radius of MOTION_WAVES) {
				for (const side of [0, Math.PI]) {
					const from = side - MOTION_SWEEP / 2;
					waves.moveTo(MOTION_LENS.x + radius * Math.cos(from), MOTION_LENS.y + radius * Math.sin(from));
					waves.arc(MOTION_LENS.x, MOTION_LENS.y, radius, from, side + MOTION_SWEEP / 2);
				}
			}
			painter.strokePath(waves, { ...line(touch, 2.5), cap: 'round' });
		}
	});
}
