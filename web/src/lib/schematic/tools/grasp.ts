/**
 * A hand on a module during a run: a key held, a stick pushed, a knob turned a
 * detent at a time, motion before a sensor.
 *
 * One gesture for all three canvases, which only say what control is under the
 * pointer and hand on where it goes on the screen, and for the inspector.
 */

import { app } from '../../state.svelte';
import { controlAt, ENCODER_KIND, JOYSTICK_KIND, KEYPAD_KIND, MOTION_KIND } from '../hands';
import { DIP_KIND, dipControlAt } from '../dip-switch';
import { IR_REMOTE_KIND } from '../infrared';
import type { Instance, Point } from '../model';

/** Screen pixels from a stick's middle to its end. */
const STICK_PIXELS = 45;
/** Screen pixels a detent. */
const DETENT_PIXELS = 12;
/** A press that moves less than this is a click. */
const STILL = 4;
/** Wheel notches come in bursts on a touchpad: this much of one is a detent. */
const NOTCH = 40;

export interface Grasp {
	/** The pointer has gone to here on the screen. */
	move(screen: Point): void;
	/** Let go. A click, where it never moved, is what a click does there. */
	drop(): void;
	/** Let go with nothing more done. */
	cancel(): void;
	cursor: string;
}

const unit = (value: number) => Math.round(Math.min(Math.max(value, 0), 1) * 1000) / 1000;

/** Take hold of a control, or null for one that is not there or a run that is not going. */
export function grasp(part: Instance, control: string | null, from: Point): Grasp | null {
	// A DIP switch is put over at the press, with a run going or not.
	if (control && part.kind === DIP_KIND) {
		app.flipPosition(part.id, control);
		return { move() {}, drop() {}, cancel() {}, cursor: 'pointer' };
	}
	if (!control || !app.operating) return null;
	const still = (at: Point) => Math.hypot(at.x - from.x, at.y - from.y) < STILL;
	/** A click on what is also dragged: pressed and let go at once, which the app makes long enough. */
	const tap = () => {
		app.pressButton(part.id, 'sw');
		app.releaseButton();
	};
	// A key is down for as long as it is held: a keypad's, or a remote's.
	if (part.kind === KEYPAD_KIND || part.kind === IR_REMOTE_KIND) {
		app.pressButton(part.id, control);
		return { move() {}, drop: () => app.releaseButton(), cancel: () => app.releaseButton(), cursor: 'pointer' };
	}
	if (part.kind === MOTION_KIND) {
		app.work(part.id, 'motion');
		return { move() {}, drop() {}, cancel() {}, cursor: 'pointer' };
	}
	if (part.kind === ENCODER_KIND) {
		let gone = 0;
		let moved = false;
		return {
			move(at) {
				if (!still(at)) moved = true;
				// Up or to the right is clockwise, as a knob is turned everywhere else.
				const now = Math.trunc((from.y - at.y + at.x - from.x) / DETENT_PIXELS);
				for (; gone < now; gone++) app.work(part.id, 'cw');
				for (; gone > now; gone--) app.work(part.id, 'ccw');
			},
			drop: () => !moved && tap(),
			cancel() {},
			cursor: 'grabbing'
		};
	}
	if (part.kind === JOYSTICK_KIND) {
		const rest = { x: Number(part.params.x ?? 0.5), y: Number(part.params.y ?? 0.5) };
		let first = true;
		const push = (to: Point) => {
			for (const key of ['x', 'y'] as const) if (app.turn(part.id, key, to[key], first) === null) first = false;
		};
		const back = () => {
			if (!first) push(rest);
		};
		let moved = false;
		return {
			move(at) {
				if (!moved && still(at)) return;
				moved = true;
				push({ x: unit(rest.x + (at.x - from.x) / (2 * STICK_PIXELS)), y: unit(rest.y + (at.y - from.y) / (2 * STICK_PIXELS)) });
			},
			drop() {
				if (moved) back();
				else tap();
			},
			cancel: back,
			cursor: 'grabbing'
		};
	}
	return null;
}

/** What a hand takes hold of at a point of the part's own symbol. */
export const controlUnder = (part: Instance, local: Point, reach = 0): string | null => (part.kind === DIP_KIND ? dipControlAt(part, local) : controlAt(part.kind, local, reach));
export const graspAt = (part: Instance, local: Point, screen: Point, reach = 0): Grasp | null => grasp(part, controlUnder(part, local, reach), screen);

let rolled = 0;
/** A wheel over a part: a notch is a detent of an encoder, away from the reader clockwise. Whether it was for it. */
export function rollOver(part: Instance | null | undefined, deltaY: number): boolean {
	if (part?.kind !== ENCODER_KIND || !app.operating) return false;
	if (Math.sign(deltaY) !== Math.sign(rolled)) rolled = 0;
	rolled += deltaY;
	for (; rolled <= -NOTCH; rolled += NOTCH) app.work(part.id, 'cw');
	for (; rolled >= NOTCH; rolled -= NOTCH) app.work(part.id, 'ccw');
	return true;
}
