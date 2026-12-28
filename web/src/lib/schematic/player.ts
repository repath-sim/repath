/**
 * What the current dots carry from one frame to the next, for a drawing whose
 * run is playing: the schematic, and the schematic of a board.
 *
 * Both draw with the same layer and both took their own account of where the
 * last frame left off, and the two had come to differ: the board's kept a
 * button's current on screen after the button was let go.
 */

import type { TransientRun } from '$lib/engine';
import { createAnimationState, forget, type AnimationState } from './animate';
import { followBurns } from './burnout';
import { isClosedAt, isHighAt } from './contacts';
import { rescale, sampleFlow, sampleIndexAt, type FlowContext, type FlowFrame } from './flow';
import type { HandState } from './hands';
import type { Burnout } from './led';
import { CONTACTS, type Instance } from './model';

/** The most seconds of watching one frame may carry the dots, however far playback got. */
const MAX_WALL = 0.1;
/** How fast the reference current follows a change of it, in seconds. */
const SCALE_EASE = 0.3;

/** Where playback is, as a frame finds it. */
export interface Instant {
	time: number;
	/** The width of the screen, in simulated seconds. */
	window: number;
	/** Simulated seconds per second of watching. */
	rate: number;
	/** The speed setting, or 1 for real time. */
	speed: number;
	/** What every operable part is doing, as one comparable value. */
	operated: string;
	/** Whether the run is going on. */
	playing: boolean;
	/** The clock on the wall, in seconds. */
	clock: number;
	/** The parts that failed in the run, by id. */
	burnouts: ReadonlyMap<string, Burnout>;
	/** Whether a burnt LED is just burnt: no light is shown, or no motion wanted. */
	quiet: boolean;
}

export interface Step {
	flow: FlowFrame;
	index: number;
	/** Seconds of watching to advance by, negative for a rewind, and the speed setting. */
	wall: number;
	multiple: number;
	/** An LED burnt, or is whole again: the drawing itself has changed. */
	burnt: boolean;
}

/**
 * What every operable part was doing at an instant.
 *
 * Switches and logic toggles both, because both of them change the circuit:
 * only the first one breaks a path, but flipping an input rewrites every level
 * downstream of it, and the readings are just as wrong about the result.
 *
 * The electrical truth, not the drawn one: `isClosedAt` includes the bounce
 * that `isActuatedAt` deliberately leaves out, and the bounce is exactly when
 * this matters.
 */
export function operatedAt(
	instances: readonly Instance[],
	time: number,
	operationsOf: (id: string) => readonly number[],
	hands: ReadonlyMap<string, HandState> = new Map()
): string {
	const parts = [...hands].map(([id, { down }]) => `${id}:${[...down].join('')}`);
	for (const instance of instances) {
		if (CONTACTS.has(instance.kind)) {
			parts.push(`${instance.id}:${isClosedAt(instance, time, operationsOf(instance.id)) ? 1 : 0}`);
		} else if (instance.kind === 'toggle') {
			parts.push(`${instance.id}:${isHighAt(instance, time, operationsOf(instance.id)) ? 1 : 0}`);
		}
	}
	return parts.join(',');
}

export interface FlowPlayer {
	readonly animation: AnimationState;
	/** The frame loop starts again: nothing has moved since it last ran. */
	restart(): void;
	/** Nothing is live: nothing of the last run is remembered. True when a burnt LED was, and is whole again. */
	rest(): boolean;
	frame(context: FlowContext, run: TransientRun, now: Instant): Step;
}

export function createFlowPlayer(): FlowPlayer {
	const animation = createAnimationState();
	let last: number | null = null;
	let clock: number | null = null;
	let operated: string | null = null;
	/** The newest sample there was on the last frame. */
	let reached = Infinity;

	return {
		animation,
		restart() {
			last = null;
			clock = null;
		},
		rest() {
			operated = null;
			forget(animation);
			animation.scale = undefined;
			const { progress, wrecks } = animation.burns;
			const mended = wrecks.size > 0;
			progress.clear();
			wrecks.clear();
			return mended;
		},
		frame(context, run, now) {
			const index = sampleIndexAt(run.time, now.time);
			// Two ways for a reading to be about a circuit that is not the one on
			// screen. Something operable moving is one: past that instant it is not
			// the same circuit any more. The playhead jumping backwards is the other
			// — Run restarting a sweep from zero, or the timeline dragged — and a
			// reading belongs to the instant it was taken at, so it does not travel
			// with the playhead.
			const jumped = last === null || now.time < last;
			const changed = jumped || (operated !== null && now.operated !== operated);
			operated = now.operated;
			// Where the last frame left off, so this one can be told what went past
			// in between rather than what happens to be true at its end — except
			// across a change, where the mean would belong to neither of the two
			// circuits it spans.
			const since = changed || last === null ? index : sampleIndexAt(run.time, last);
			// Scaled to what is on screen, not to the whole of memory: the window
			// is what somebody is looking at, and a spike that scrolled off it an
			// hour ago should not still be deciding how fast the dots move.
			rescale(context, run, sampleIndexAt(run.time, now.time - now.window), index);
			const flow = sampleFlow(context, run, index, since);
			// The readings carry a fall time so that a burst too short to see is
			// still visible, and coasting that across a change drew milliamps
			// through a contact the engine had at five picoamps. Dropped before the
			// dots are advanced, so the frame reads the circuit that exists now.
			if (changed) forget(animation);

			// The rate already has the speed setting in it, so this is time spent
			// watching. Held to a tenth of a second: a drag, or a change to or
			// from real time, can cross seconds of it in one frame.
			const moved = last === null ? 0 : now.time - last;
			const wall = Math.max(-MAX_WALL, Math.min(MAX_WALL, moved / Math.max(now.rate, 1e-9)));

			// A run that began within this frame has come from its start, not from
			// wherever the last one was left.
			const began = now.playing && jumped && now.time <= MAX_WALL * now.rate;
			const from = began ? 0 : last;
			const burnt = followBurns(animation.burns, {
				...now,
				from,
				// On the newest sample, only new ones carry the playhead forward, and
				// it waits there for them. From anywhere else it was put there, or is
				// catching up with the run.
				played: began || (from !== null && from >= reached && (now.time > from || (now.playing && now.time === from))),
				watched: clock === null ? now.time / Math.max(now.rate, 1e-9) : now.clock - clock
			});
			clock = now.clock;
			reached = run.time[run.time.length - 1] ?? 0;
			last = now.time;

			// The reference is what the parts carry over the window, and it moves as
			// the window does. Taken at once, a burst coming onto the screen changed
			// the pace of every row between one frame and the next.
			const held = animation.scale;
			const eased = 1 - Math.exp(-Math.abs(wall) / SCALE_EASE);
			animation.scale =
				held === undefined ? context.currentScale : held * Math.pow(context.currentScale / held, eased);

			return { flow, index, wall, multiple: now.speed, burnt };
		}
	};
}
