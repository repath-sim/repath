/**
 * The live layer: voltage as colour, current as motion.
 *
 * # Colour
 *
 * Voltage is a diverging quantity — it has a meaningful zero and a sign — so it
 * gets a diverging scale: two hues with a neutral grey midpoint, never a rainbow
 * and never a hue at the middle. Zero volts is drawn in the ordinary wire grey,
 * so a node at ground potential simply looks like a wire, and colour appears
 * only where there is something to say.
 *
 * The poles were checked for contrast and colour-vision separation against this
 * canvas surface rather than picked by eye: ΔE 22 under protanopia, 32 under
 * tritanopia, 32 with normal vision, all above 3:1 against the background.
 *
 * Colour is never the only channel — the same values are on the scope traces and
 * in the hover readout, and current direction is carried by motion.
 *
 * # Motion
 *
 * Each run of conductors in series carries a phase that advances in real time
 * with its current, and dots are drawn at a fixed spacing along it. So the dots
 * move the way the charge does: faster where the current is larger, and
 * backwards when it reverses. Speed is normalised against what the parts of the
 * circuit carry, so a circuit switching microamps animates as legibly as one
 * switching amps, and it is bounded: a row of like dots that moves half a
 * spacing between two frames has no direction, and one that moves more seems to
 * run backwards.
 */

import type { Painter } from '$lib/canvas';
import { createBurns, type Burns } from './burnout';
import type { FlowFrame } from './flow';
import { dotRow, pieceDots, type Piece, type Run } from './runs';

/** Diverging poles and the neutral midpoint, validated against `--canvas-bg`. */
export const VOLTAGE_SCALE = {
	negative: '#4d9bff',
	neutral: '#8b96aa',
	positive: '#ff6f61'
} as const;

const CHANNELS = {
	negative: [0x4d, 0x9b, 0xff],
	neutral: [0x8b, 0x96, 0xaa],
	positive: [0xff, 0x6f, 0x61]
} as const;

/**
 * Colour for a voltage, given the range observed across the whole run.
 *
 * Each arm is scaled independently so a supply that swings 0–5 V uses the full
 * warm arm rather than a fifth of it, while zero stays put at the neutral point.
 */
export function voltageColour(volts: number, range: { lo: number; hi: number }): string {
	const span = volts >= 0 ? Math.max(range.hi, 1e-12) : Math.max(-range.lo, 1e-12);
	// Square root keeps small differences visible; a linear ramp leaves most of a
	// rail-to-rail circuit sitting near the midpoint.
	const t = Math.min(Math.sqrt(Math.abs(volts) / span), 1);
	const pole = volts >= 0 ? CHANNELS.positive : CHANNELS.negative;

	const mix = (i: number) => Math.round(CHANNELS.neutral[i] + (pole[i] - CHANNELS.neutral[i]) * t);
	return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

/** Spacing between current dots, in schematic units. */
export const DOT_SPACING = 22;
/** What a run's phase is kept within: a view that shows every second or fourth dot needs as many spacings. */
export const PHASE_SPAN = 4 * DOT_SPACING;
/** How far a dot travels per second at the reference current. */
const REFERENCE_SPEED = 90;
/** Up to this many units a second, speed is in proportion to current. */
const KNEE_SPEED = 150;
/** And it never reaches this: under a third of a spacing a frame at 60 frames a second. */
const TOP_SPEED = 360;
/** Nor does one frame, however late, move a row further than this. */
const MAX_STEP = DOT_SPACING / 3;
/** How far apart two currents may be and still be drawn as one. */
const ONE_CURRENT = 0.05;
/** The most a row gains or loses on its own speed to line up with the one it goes on from. */
const CATCH_UP = 0.15;
/** Below this fraction of the reference, nothing is drawn: it reads as noise. */
const MOTION_FLOOR = 0.002;

/**
 * And below this current, nothing is drawn whatever the reference is.
 *
 * The fraction above is the right rule for a working circuit and the wrong one
 * for a circuit that is switched off, because there the largest current in the
 * run *is* the leakage — through the open contact, and through the picoamp of
 * gmin the solver hangs on every node — so normalising to it drew that leakage
 * as a full, brisk flow. An open switch animated exactly like a closed one.
 *
 * A nanoamp: three orders of magnitude above that gmin, and far below anything
 * anybody watches move. A circuit whose signal really is a few picoamps is not
 * one being read off dots on a wire, and it still has the scope.
 */
export const CURRENT_FLOOR = 1e-9;

/**
 * How long a burst goes on being drawn after it has passed, in seconds.
 *
 * A switching circuit conducts in bursts far shorter than a frame — a CMOS gate
 * charges in twenty nanoseconds and then does nothing for fifty microseconds —
 * and a wire drawn only on the frames that catch one blinks rather than flows.
 * This is the fall time of a needle: it says "something goes past here" for a
 * moment after it did, which is what an instrument does and what makes a pulse
 * train legible at all.
 */
const LEVEL_FALL = 0.4;

/**
 * Over how long a burst's travel is handed out, in seconds.
 *
 * The charge that crosses a gate arrives inside a single frame. Moving the dots
 * by the whole of it at once is a jump — the eye reads it as a glitch, not as a
 * flow — so it is paid out over about a sixth of a second instead. Every unit of
 * travel is still charge that went past; only its timing inside that window is
 * smoothed, which is unavoidable when the event itself is a thousand times
 * shorter than a frame.
 */
const SPREAD = 0.16;

/**
 * The most travel a run can be owed.
 *
 * A bucket with no ceiling turned one bad frame into a permanent one: a
 * reference current that briefly landed on leakage put a billion spacings into
 * it, and the wire spent the rest of the run paying that off.
 */
const MAX_OWED = 6 * DOT_SPACING;

/** How long a row that has stopped takes to fade out, in seconds. */
const FADE = 0.25;

/**
 * Units a second for a current that would ask for `wanted`.
 *
 * Its own up to the knee, then bending towards the top without reaching it, so
 * that more current is always drawn faster and no current is drawn so fast that
 * the eye loses which way it goes.
 */
export function dotSpeed(wanted: number): number {
	const size = Math.abs(wanted);
	if (size <= KNEE_SPEED) return wanted;
	const room = TOP_SPEED - KNEE_SPEED;
	return Math.sign(wanted) * (KNEE_SPEED + room * (1 - Math.exp(-(size - KNEE_SPEED) / room)));
}

export interface AnimationState {
	/** Accumulated travel per run, in schematic units, within one spacing. */
	phase: Map<string, number>;
	/**
	 * Travel owed but not yet paid out.
	 *
	 * A burst's whole charge arrives in one frame, and moving the dots by all of
	 * it at once is a teleport rather than a motion. It is paid out over the
	 * following frames instead — every unit of travel still corresponds to charge
	 * that really went past, only its timing inside a fraction of a second is
	 * smoothed, which is unavoidable when a twenty nanosecond event has to be
	 * shown in a sixteen millisecond frame.
	 */
	pending: Map<string, number>;
	/** Decaying envelope of a run's magnitude, for how strongly to draw it. */
	level: Map<string, number>;
	/** How visible a run's dots are: 1 while they move, and then fading. */
	glow: Map<string, number>;
	/** The same envelope per part, by instance id, for the figure printed beside it. */
	reading: Map<string, number>;
	/** The reference current in effect, eased from frame to frame. */
	scale?: number;
	/** Where each burnt LED is in its burn. */
	burns: Burns;
}

export function createAnimationState(): AnimationState {
	return {
		phase: new Map(),
		pending: new Map(),
		level: new Map(),
		glow: new Map(),
		reading: new Map(),
		burns: createBurns()
	};
}

/**
 * Drop what is being remembered about magnitudes, keeping where the dots are.
 *
 * For when the circuit itself changes under the animation — a contact opening is
 * the case that matters. The envelope exists to hold a reading up across frames
 * where a burst happens to fall between samples, and holding it across a switch
 * instead drew a branch that had just been disconnected as though it were still
 * carrying what it carried a moment ago. The phases stay: dots are positions,
 * and jumping them would be a glitch on a wire whose current never changed.
 */
export function forget(state: AnimationState): void {
	state.level.clear();
	state.pending.clear();
	state.glow.clear();
	state.reading.clear();
}

/** The envelope of a magnitude: up at once, and down over `LEVEL_FALL`. */
function hold(into: Map<string, number>, key: string, current: number, fade: number): number {
	const level = Math.max(Math.abs(current), (into.get(key) ?? 0) * fade);
	into.set(key, level);
	return level;
}

/** Carry the figures printed beside parts forward by `dt` seconds. */
export function holdReadings(state: AnimationState, currents: ReadonlyMap<string, number>, dt: number): void {
	const fade = Math.exp(-Math.abs(dt) / LEVEL_FALL);
	for (const [id, current] of currents) hold(state.reading, id, current, fade);
}

/**
 * Advance every run by one frame.
 *
 * `wall` is how many seconds of watching playback moved, not simulated time: the
 * dots are a readout of the present instant, and should crawl or race according
 * to the current at that instant rather than to how fast the circuit is. It is
 * negative when the timeline is dragged back. `multiple` is the speed setting.
 */
export function advance(
	state: AnimationState,
	frame: FlowFrame,
	scale: number,
	wall: number,
	multiple = 1,
	/** The runs the frame's currents are for, where their rows are to line up. */
	runs: readonly Run[] = []
): void {
	const time = Math.abs(wall);
	if (time === 0) return;
	const fade = Math.exp(-(time * multiple) / LEVEL_FALL);
	const drain = 1 - Math.exp(-time / SPREAD);
	const follows = new Map(runs.map((run) => [run.key, run.follows]));
	/** How far each row has moved this frame; leaders come before their followers. */
	const moved = new Map<string, number>();

	for (const [key, current] of frame.runCurrent) {
		// The envelope first: it decays whether or not anything is flowing, and it
		// is what the drawing asks about.
		const level = hold(state.level, key, current, fade);

		// The same rule the drawing uses, so a dot never advances on a run that is
		// not being painted — otherwise a switch closed after a long open stretch
		// would show its dots already halfway along.
		if (!isFlowing(level, scale)) {
			state.pending.delete(key);
			state.glow.delete(key);
			continue;
		}

		const flowing = isFlowing(current, scale);
		const more = (current / scale) * REFERENCE_SPEED * multiple * wall;
		let owed = state.pending.get(key) ?? 0;
		// What was owed the old way is not owed once the current has turned: paid
		// out, it ran the dots against the current they stand for.
		if (flowing && more * owed < 0) owed = 0;
		owed = Math.max(-MAX_OWED, Math.min(MAX_OWED, owed + more));
		// Paid out over a fraction of a second rather than all at once. A steady
		// current fills and drains this at the same rate and comes out unchanged
		// apart from a tenth of a second of lag; a burst comes out as a glide.
		let paid = owed * drain;
		// Crumbs left in the bucket would keep a wire that has stopped carrying
		// anything twitching forever.
		if (Math.abs(owed - paid) < 0.005) paid = owed;
		state.pending.set(key, owed - paid);
		let move = Math.max(-MAX_STEP, Math.min(MAX_STEP, dotSpeed(paid / time) * time));

		// Two runs that carry one current across a junction, or through a part
		// that takes a little of it, are one row to look at: the later one moves
		// with the earlier, and closes what gap there is a little at a time.
		const own = follows.get(key);
		const lead = flowing
			? own?.find(({ key: other, sign }) => {
					const theirs = sign * (frame.runCurrent.get(other) ?? 0);
					return (
						moved.has(other) &&
						Math.abs(current - theirs) <= ONE_CURRENT * Math.max(Math.abs(current), Math.abs(theirs))
					);
				})
			: undefined;
		let at = state.phase.get(key) ?? own?.[0]?.shift ?? 0;
		if (lead) {
			move = lead.sign * moved.get(lead.key)!;
			const target = lead.sign * (state.phase.get(lead.key) ?? 0) + lead.shift;
			const gap = ((((target - at - move) % DOT_SPACING) + DOT_SPACING * 1.5) % DOT_SPACING) - DOT_SPACING / 2;
			const room = CATCH_UP * Math.abs(move);
			// From nothing there is nothing to glide from.
			if (!state.phase.has(key)) at = target - move;
			else move = Math.max(-MAX_STEP, Math.min(MAX_STEP, move + Math.max(-room, Math.min(room, gap))));
			state.pending.set(key, lead.sign * (state.pending.get(lead.key) ?? 0));
		}
		moved.set(key, move);

		// Wrap rather than grow without bound: after a few minutes of playback the
		// accumulated value would start losing precision where it matters.
		state.phase.set(key, (at + move) % PHASE_SPAN);

		// A row standing still with nothing flowing says current where there is
		// none, so it goes, softly enough that bursts do not make it blink.
		const lit = flowing || Math.abs(move) > 0.05;
		state.glow.set(key, lit ? 1 : Math.max(0, (state.glow.get(key) ?? 0) - time / FADE));
	}
}

/** Whether a current is worth animating at all. */
export function isFlowing(current: number, scale: number): boolean {
	return Math.abs(current) >= CURRENT_FLOOR && Math.abs(current / scale) >= MOTION_FLOOR;
}

/** The colour of the dots. */
export const CURRENT_DOT = '#ffe9a8';

/**
 * Draw the moving dots of one run, on the pieces of it that `shows` keeps.
 *
 * `level` is the envelope rather than the instant's current: what decides how a
 * run is drawn is whether charge has gone past it recently, not whether it
 * happens to be going past in the frame being drawn. `glow` is how much of that
 * is left to see.
 */
export function drawRun(
	painter: Painter,
	run: Run,
	level: number,
	glow: number,
	scale: number,
	phase: number,
	colour: string,
	shows: (piece: Piece) => boolean
): void {
	const look = dotLook(level, glow, scale);
	if (!look) return;
	const style = { color: colour, alpha: look.alpha };
	const row = dotRow(run, phase, DOT_SPACING);
	for (const piece of run.pieces) {
		if (shows(piece)) pieceDots(run, piece, row, (x, y) => painter.dot({ x, y }, look.radius, style));
	}
}

/** How the dots of a run are drawn, or null where it has none. */
export function dotLook(level: number, glow: number, scale: number): { radius: number; alpha: number; strength: number } | null {
	if (glow <= 0 || !isFlowing(level, scale)) return null;
	// Bigger dots for bigger currents, but only mildly: the position and speed
	// carry the quantity, the size is just emphasis.
	const strength = Math.min(Math.abs(level / scale), 1);
	return { radius: 2 + strength * 1.6, alpha: (0.55 + strength * 0.45) * Math.min(glow, 1), strength };
}
