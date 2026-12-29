/**
 * A burnt LED: the moment it goes, and the symbol it leaves on the drawing.
 *
 * What an LED does at far too much current: it gets brighter and its colour
 * shifts, there is a short flash, and then it is dark, with a wisp of smoke.
 * What is left is still an LED, with its body parted by the bolt that went
 * through it, its light cut short, and no colour.
 *
 * The symbol belongs to the drawing, as every symbol does. The live layer only
 * draws the moment, and hands over when it is done: both draw the same pieces,
 * so there is nothing to see at the handover.
 */

import type { Painter, Vec2 } from '$lib/canvas';
import { brightness, ledColour, LIGHT_FLOOR, type Burnout } from './led';
import { drawLight } from './light';
import type { Instance } from './model';
import { seeded } from './seeded';

// ---------------------------------------------------------------------------
// When
// ---------------------------------------------------------------------------

/** Seconds a run takes to cross its window at 1×, as `playbackRate` has it. */
const WINDOW_SECONDS = 4;
/** Seconds of watching a burn takes at 1×. */
const BURN_SECONDS = 0.9;
/** At other speeds it is quicker or slower with them, but never too short to see or long enough to wait for. */
const SHORTEST = 0.6;
const LONGEST = 1.2;

/** Up to here in a burn the LED is whole, and only its light changes. The flash is at the end of it. */
export const SURGE = 0.24;

/** How long a burn is watched for, in seconds, at `rate` simulated seconds a second. */
export function burnSeconds(rate: number, window: number): number {
	const pace = (rate * WINDOW_SECONDS) / window;
	return Math.min(Math.max(BURN_SECONDS * pace ** -0.2, SHORTEST), LONGEST);
}

/** How far through its burn an LED is, `since` simulated seconds after it failed, on a timeline at rest. */
export function burnAt(since: number, window: number): number {
	return since / Math.max((window / WINDOW_SECONDS) * BURN_SECONDS, 1e-15);
}

/** What the drawing has of a burnt LED: all of its symbol, or its leads while the live layer breaks the rest. */
export type Wreck = 'leads' | 'symbol';

export interface Burns {
	/** How far through its burn each failed LED is, by instance id: 1 and over is done. */
	progress: Map<string, number>;
	/** The LEDs the drawing no longer has whole. */
	wrecks: Map<string, Wreck>;
}

export function createBurns(): Burns {
	return { progress: new Map(), wrecks: new Map() };
}

/** The most seconds of watching a burn goes on by in one frame, so that a late frame does not skip the flash. */
const MAX_STEP = 0.1;

/** One frame of playback, as the burns follow it. */
export interface BurnStep {
	burnouts: ReadonlyMap<string, Burnout>;
	/** Where the playhead is, and where it was on the last frame: null on the first. */
	time: number;
	from: number | null;
	/** Whether the run carried it from there to here, and not a hand. */
	played: boolean;
	/** Seconds since the last frame, by the clock: a run too heavy for its speed goes slower than `rate`. */
	watched: number;
	window: number;
	rate: number;
	/** No light to show, or no motion wanted: the symbol at once. */
	quiet: boolean;
}

/**
 * Bring every burn to where the playhead is. True when the drawing has to be
 * painted again.
 *
 * Playing, a burn goes on by the time spent watching, so it can be seen at
 * every speed and in real time, where the failure itself is over in less than
 * a frame. Dragged, it is where the timeline has it, the same place each time.
 * Between the two it never runs against the hand: forward it only goes on, and
 * back it only goes back. Paused, it holds.
 */
export function followBurns(burns: Burns, step: BurnStep): boolean {
	const { progress, wrecks } = burns;
	const { time, from, window, rate } = step;
	let changed = false;
	for (const id of progress.keys()) if (!step.burnouts.has(id)) progress.delete(id);
	for (const [id, burn] of step.burnouts) {
		// A segment of a display and a fuse go their own way.
		if (burn.kind !== 'led' || burn.segment !== undefined) continue;
		const since = time - burn.time;
		if (since < 0) {
			progress.delete(id);
			continue;
		}
		const last = progress.get(id);
		if (step.played && from !== null) {
			// Of the frame it failed in, only what came after.
			const part = time > from ? Math.min(since / (time - from), 1) : 1;
			progress.set(id, (last ?? 0) + Math.min(step.watched * part, MAX_STEP) / burnSeconds(rate, window));
			continue;
		}
		if (time === from && last !== undefined) continue;
		const there = burnAt(since, window);
		if (last === undefined) progress.set(id, there);
		else progress.set(id, from !== null && time < from ? Math.min(last, there) : Math.max(last, there));
	}
	for (const id of wrecks.keys()) {
		if (progress.has(id)) continue;
		wrecks.delete(id);
		changed = true;
	}
	for (const [id, at] of progress) {
		const wreck = step.quiet || at >= 1 ? 'symbol' : at >= SURGE ? 'leads' : undefined;
		if (wrecks.get(id) === wreck) continue;
		if (wreck) wrecks.set(id, wreck);
		else wrecks.delete(id);
		changed = true;
	}
	return changed;
}

// ---------------------------------------------------------------------------
// The symbol
// ---------------------------------------------------------------------------

/** The bolt that goes through an LED, from one edge of its triangle to the other, across the way the current went. */
const BOLT: readonly Vec2[] = [
	{ x: 0.4, y: -4.28 },
	{ x: -3.4, y: 0.4 },
	{ x: 1.2, y: 0.9 },
	{ x: -3, y: 6.19 }
];
/** The triangle in two along it: on the anode's side and on the cathode's. */
const EDGE = BOLT.map(({ x, y }) => `${x} ${y}`).join(' L');
const ANODE = `M-8 -9 L${EDGE} L-8 9 Z`;
const CATHODE = `M${EDGE} L8 0 Z`;
/** How far each half has moved from where it was. Together, a gap that is still open at the smallest zoom. */
const APART = 3;
/** The arrows that say an LED gives light, by where each leaves the body, and how long its shaft is: whole, and cut short. */
const RAYS: readonly Vec2[] = [
	{ x: -6, y: -12 },
	{ x: 5, y: -12 }
];
const RAY = 7;
const STUB = 3.5;

let halves: { anode: Path2D; cathode: Path2D } | null = null;

/** The leads of a burnt LED, up to where its halves are. In the part's own frame. */
function drawLeads(painter: Painter, color: string): void {
	painter.line({ x: -30, y: 0 }, { x: -8 - APART, y: 0 }, { color, width: 1.5 });
	painter.line({ x: 8 + APART, y: 0 }, { x: 30, y: 0 }, { color, width: 1.5 });
}

/** The rest of it: `open` from 0, together, to 1, and `ray` the length its arrows still have. In the part's own frame. */
function drawHalves(painter: Painter, color: string, open: number, ray: number, alpha = 1): void {
	halves ??= { anode: new Path2D(ANODE), cathode: new Path2D(CATHODE) };
	const { anode, cathode } = halves;
	const by = APART * open;
	const stroke = { color, width: 1.5, alpha };
	painter.transformed({ x: -by, y: 0 }, 0, () => painter.fillPath(anode, { color, alpha }));
	painter.transformed({ x: by, y: 0 }, 0, () => painter.fillPath(cathode, { color, alpha }));
	painter.line({ x: 8 + by, y: -9 }, { x: 8 + by, y: 9 }, stroke);
	if (open < 1) {
		painter.line({ x: -8 - APART, y: 0 }, { x: -8 - by, y: 0 }, stroke);
		painter.line({ x: 8 + by, y: 0 }, { x: 8 + APART, y: 0 }, stroke);
	}
	for (const { x, y } of RAYS) painter.line({ x, y }, { x: x + ray, y: y - ray }, stroke);
}

/** The same bolt across a round lens, from its middle, for the views that show an LED as the thing it is. */
export function boltAcross(radius: number): Vec2[] {
	const [from, to] = [BOLT[0].y, BOLT[BOLT.length - 1].y];
	const scale = (1.8 * radius) / (to - from);
	return BOLT.map(({ x, y }) => ({ x: (x + 1.1) * scale, y: (y - (from + to) / 2) * scale }));
}

/** What the drawing has of a burnt LED, in the part's own frame. */
export function drawWreck(painter: Painter, color: string, wreck: Wreck): void {
	drawLeads(painter, color);
	if (wreck === 'symbol') drawHalves(painter, color, 1, STUB);
}

// ---------------------------------------------------------------------------
// The moment
// ---------------------------------------------------------------------------

type Rgb = readonly [number, number, number];

/** What an LED's colour goes to as it overheats, and the flash it ends in. */
const HOT: Rgb = [255, 196, 84];
const FLASH: Rgb = [255, 244, 226];
/** The body as it cools, from the flash down. */
const EMBERS: readonly Rgb[] = [[96, 44, 42], [186, 58, 40], [255, 138, 52], FLASH];
const SMOKE: Rgb = [168, 176, 192];

const clamp = (t: number) => Math.min(Math.max(t, 0), 1);
/** How far `at` is from `from` to `to`, 0 to 1. */
const phase = (at: number, from: number, to: number) => clamp((at - from) / (to - from));
const smooth = (t: number) => t * t * (3 - 2 * t);
const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** Out past the end by a tenth, and back to it. */
const spring = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** The colour of the body at `heat`, 1 at the flash and 0 when it gives off no light of its own. */
function emberAt(heat: number): Rgb {
	const step = Math.min(Math.floor(heat * 3), 2);
	return mix(EMBERS[step], EMBERS[step + 1], heat * 3 - step);
}
const css = (c: Rgb) => `rgb(${c.map(Math.round).join(', ')})`;

export interface BurnLook {
	progress: number;
	ink: string;
	/** The symbol is there already: the light goes out over it, and nothing moves. */
	still: boolean;
}

/** An LED on its way out, over a drawing that has what `followBurns` left it of the part. */
export function drawBurn(painter: Painter, instance: Instance, burn: Burnout, look: BurnLook): void {
	const { progress, ink } = look;
	const at = { x: instance.x, y: instance.y };
	const { rgb } = ledColour(burn.colour ?? instance.params.colour);
	// Where the run left it, so that the first frame goes on from the last.
	const lit = Math.max(brightness(burn.peak), LIGHT_FLOOR);

	if (look.still) {
		const left = 1 - phase(progress, 0, 0.4);
		if (left > 0) drawLight(painter, at, rgb, lit, undefined, undefined, left * left);
		return;
	}
	if (progress >= 1) return;

	// Slow to start and then all at once, as a junction runs away.
	const heat = phase(progress, 0, SURGE) ** 2;
	const gone = phase(progress, SURGE, SURGE + 0.12);
	const colour = mix(rgb, HOT, 0.8 * heat);

	if (progress >= SURGE) {
		const open = spring(phase(progress, SURGE, SURGE + 0.26));
		const ray = RAY + (STUB - RAY) * easeOut(phase(progress, SURGE, SURGE + 0.2));
		// It cools through orange and red until it is dark, and what is then left is the symbol.
		const ember = emberAt((1 - phase(progress, SURGE, 0.7)) ** 1.5);
		const cold = smooth(phase(progress, 0.5, 0.88));
		painter.placed(instance, () => {
			if (cold < 1) drawHalves(painter, css(ember), open, ray);
			if (cold > 0) drawHalves(painter, ink, open, ray, cold);
		});
	}

	if (gone < 1) drawLight(painter, at, colour, lit * (1 + 0.3 * heat), undefined, undefined, (1 - gone) ** 2);

	const flash = progress < SURGE ? heat ** 4 : (1 - phase(progress, SURGE, SURGE + 0.3)) ** 2.4;
	if (flash > 0.01) {
		painter.glow(at, 70 - 14 * flash, FLASH, 0.6 * flash);
		painter.glow(at, 18, FLASH, 0.8 * flash);
	}
	if (progress < SURGE) return;

	drawSparks(painter, at, phase(progress, SURGE, SURGE + 0.36), instance.id);
	drawSmoke(painter, at, phase(progress, SURGE + 0.1, 1), instance.id);
}

/** Sparks out of the break: a few, thrown out and falling, the same ones each time an LED goes. */
function drawSparks(painter: Painter, at: Vec2, t: number, seed: string): void {
	if (t >= 1) return;
	const random = seeded(seed);
	for (let i = 0; i < 6; i++) {
		// One to each sixth of the way round, so they never all go one way.
		const angle = ((i + 0.2 + 0.6 * random()) / 6) * Math.PI * 2;
		const reach = 24 + 18 * random();
		const where = (t: number) => ({
			x: at.x + Math.cos(angle) * reach * easeOut(t),
			y: at.y + Math.sin(angle) * reach * easeOut(t) + 14 * t * t
		});
		painter.line(where(Math.max(t - 0.1, 0)), where(t), {
			color: css(mix(FLASH, HOT, t)),
			width: 1.6,
			// Not seen against the flash, which they would only stain.
			alpha: Math.min(t / 0.15, 1) * (1 - t * t)
		});
	}
}

/** A wisp of smoke, straight up whichever way the part is turned. */
function drawSmoke(painter: Painter, at: Vec2, t: number, seed: string): void {
	if (t <= 0 || t >= 1) return;
	const lean = seeded(seed)() < 0.5 ? -1 : 1;
	for (let i = 0; i < 7; i++) {
		// Each puff leaves a little after the one above it.
		const own = (t - i * 0.075) / (1 - 6 * 0.075);
		if (own <= 0 || own >= 1) continue;
		const up = own ** 0.8;
		painter.haze(
			{ x: at.x + lean * Math.sin(up * 5) * (1 + 5 * up), y: at.y - 2 - 48 * up },
			5 + 10 * up,
			SMOKE,
			0.3 * Math.sin(Math.PI * own ** 0.55)
		);
	}
}
