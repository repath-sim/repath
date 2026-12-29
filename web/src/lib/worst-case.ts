/**
 * The worst cases of a circuit over the tolerances of its parts: how low and
 * how high a result can go, with which parts at which values.
 *
 * Every figure comes from a run of the whole circuit. Each part is first moved
 * on its own across its tolerance, which says which way it pushes the result
 * and how far, and whether it goes one way at all. The corner that follows
 * from that is then run, and every part is moved once more from there, because
 * the way a part pushes can depend on the others.
 */

import type { TolerancedPart } from './schematic/netlist';

/** What moves as one: a part, or the parts of a matched set. */
export type Knob = TolerancedPart[];

export function knobsOf(parts: readonly TolerancedPart[]): Knob[] {
	const knobs = new Map<string, Knob>();
	for (const part of parts) {
		const key = part.set ?? part.name;
		const knob = knobs.get(key);
		if (knob) knob.push(part);
		else knobs.set(key, [part]);
	}
	return [...knobs.values()];
}

/** The value of a part at `t` of its tolerance, -1 to 1. */
export const valueAtTolerance = (part: TolerancedPart, t: number): number => part.value * (1 + (part.percent / 100) * t);

/** The netlist with the parts of each knob at `at[k]` of their tolerance. */
export function spreadNetlist(netlist: unknown, knobs: readonly Knob[], at: readonly number[]): unknown {
	const factors = new Map<string, [string, number]>();
	knobs.forEach((knob, k) => {
		for (const part of knob) factors.set(part.name, [part.quantity, valueAtTolerance(part, at[k]) / part.value]);
	});
	const typed = netlist as { components: Array<Record<string, unknown>> };
	const components = typed.components.map((component) => {
		const name = String(component.name);
		// A potentiometer is two resistors, the second under its name with `:b`.
		const found = factors.get(name) ?? factors.get(name.replace(/:b$/, ''));
		if (!found) return component;
		const [quantity, factor] = found;
		return { ...component, [quantity]: Number(component[quantity]) * factor };
	});
	return { ...typed, components };
}

/** Which of the values of a run a result takes lowest, and which highest. */
export interface Target {
	low: number;
	high: number;
}

/** What one run gave, or null where it has no such figure. */
export type Values = ReadonlyArray<number | null>;

export interface Extreme {
	value: number;
	/** Where each knob was, -1 to 1 of its tolerance. */
	at: number[];
}

export interface Effect {
	/** From the lowest of its tolerance to the highest, the others at nominal. */
	change: number;
	/** Its part of all the changes, 0 to 1. */
	share: number;
	/** The result does not go one way with it, so an end of its tolerance may not be its worst. */
	turns: boolean;
	/** Which of its ends is worst depends on the other parts. */
	depends: boolean;
}

export interface Range {
	/** At nominal values: the figure taken lowest, then the one taken highest. */
	nominal: [number, number];
	min: Extreme;
	max: Extreme;
	effects: Effect[];
	/** A run on the way gave no figure here, and the worst case may be that one. */
	missing: boolean;
}

export interface Search {
	/** One for each target; null where the nominal run has no figure, or the search was stopped. */
	ranges: Array<Range | null>;
	runs: number;
	/** Runs that gave no figure. The worst case may be among them. */
	failed: number;
	/** What the first run that threw said. */
	reason: string;
	stopped: boolean;
}

const SAMPLES = [-1, -0.5, 0, 0.5, 1];
const GOLDEN = (Math.sqrt(5) - 1) / 2;

class Stopped extends Error {}

export async function searchWorstCase(
	knobs: number,
	targets: readonly Target[],
	run: (at: number[]) => Promise<Values | null>,
	stopped: () => boolean = () => false
): Promise<Search> {
	const done = new Map<string, Values | null>();
	let runs = 0;
	let failed = 0;
	let reason = '';
	const evaluate = async (at: number[]): Promise<Values | null> => {
		const key = at.join(' ');
		if (done.has(key)) return done.get(key)!;
		if (stopped()) throw new Stopped();
		let values: Values | null = null;
		try {
			values = await run(at);
		} catch (cause) {
			reason ||= cause instanceof Error ? cause.message : String(cause);
		}
		// One cut short by the stop is not one that gave nothing.
		if (!values && stopped()) throw new Stopped();
		runs++;
		if (!values || values.some((value) => value === null)) failed++;
		done.set(key, values);
		return values;
	};
	const zeros = () => new Array<number>(knobs).fill(0);
	const moved = (at: number[], k: number, t: number) => at.map((old, i) => (i === k ? t : old));

	const ranges: Search['ranges'] = targets.map(() => null);
	try {
		const nominal = await evaluate(zeros());
		// Each part on its own, across its tolerance. Every target reads these.
		const alone: Array<Array<Values | null>> = [];
		for (let k = 0; nominal && k < knobs; k++) {
			const at: Array<Values | null> = [];
			for (const t of SAMPLES) at.push(await evaluate(moved(zeros(), k, t)));
			alone.push(at);
		}
		for (let n = 0; nominal && n < targets.length; n++) {
			const { low, high } = targets[n];
			const floorLow = nominal[low];
			const floorHigh = nominal[high];
			if (floorLow === null || floorHigh === null) continue;

			const curves = alone.map((samples) =>
				[low, high].map((index) => samples.flatMap((values) => values?.[index] ?? []))
			);
			const spans = curves.map((pair) => pair.map((curve) => Math.max(...curve) - Math.min(...curve)));
			// Below this a change is rounding, or the solver's own noise.
			const floor = Math.max(
				2e-5 * Math.max(Math.abs(floorLow), Math.abs(floorHigh)),
				1e-4 * Math.max(0, ...spans.flat()),
				1e-15
			);
			const turns = curves.map((pair, k) =>
				pair.some((curve, side) => {
					let up = 0;
					let down = 0;
					for (let i = 1; i < curve.length; i++) {
						const step = curve[i] - curve[i - 1];
						if (step > 0) up += step;
						else down -= step;
					}
					return Math.min(up, down) > Math.max(floor, 0.02 * spans[k][side]);
				})
			);
			const depends = new Array<boolean>(knobs).fill(false);

			const extreme = async (index: number, sign: 1 | -1, side: 0 | 1): Promise<Extreme> => {
				const score = async (at: number[]) => {
					const value = (await evaluate(at))?.[index];
					return value === null || value === undefined ? -Infinity : sign * value;
				};
				// What a move has to gain to count.
				const worth = (k: number) => Math.max(floor, 1e-3 * spans[k][side]);
				// Where each part did most on its own, the ends ahead of equals.
				const first = zeros();
				let single = { at: zeros(), score: sign * nominal[index]! };
				for (let k = 0; k < knobs; k++) {
					let top = sign * nominal[index]!;
					for (const t of [-1, 1, -0.5, 0.5]) {
						const value = await score(moved(zeros(), k, t));
						if (value > top + (first[k] === 0 ? floor : 0)) {
							top = value;
							first[k] = t;
						}
					}
					// One that does nothing on its own may with another: the corner has it at an end.
					if (first[k] === 0 && spans[k][side] <= floor) first[k] = 1;
					if (top > single.score) single = { at: moved(zeros(), k, first[k]), score: top };
				}
				// Each part moved from a start, until none gains: the check of the corner.
				const climb = async (start: number[]) => {
					let at = [...start];
					let best = await score(at);
					for (let pass = 0; pass < 3; pass++) {
						let gained = false;
						for (let k = 0; k < knobs; k++) {
							const t = at[k];
							const tries = Math.abs(t) === 1 ? [-t, 0.98 * t] : [-1, 1, t - 0.25, t + 0.25];
							for (const next of tries) {
								if (Math.abs(next) > 1) continue;
								const value = await score(moved(at, k, next));
								if (value > best + worth(k)) {
									best = value;
									at = moved(at, k, next);
									gained = true;
								}
							}
						}
						if (!gained) break;
					}
					return { at, best };
				};
				let { at, best } = await climb(first);
				// Parts that together undo each other can leave the corner behind one of them alone.
				if (single.score > best) ({ at, best } = await climb(single.at));
				// A part that is best inside its tolerance: closed in on.
				for (let k = 0; k < knobs; k++) {
					// A part with next to no effect has no top to close in on.
					if (Math.abs(at[k]) === 1 || spans[k][side] <= 4 * floor) continue;
					let a = Math.max(-1, at[k] - 0.5);
					let b = Math.min(1, at[k] + 0.5);
					for (let i = 0; i < 8; i++) {
						const c = b - GOLDEN * (b - a);
						const d = a + GOLDEN * (b - a);
						const [left, right] = [await score(moved(at, k, c)), await score(moved(at, k, d))];
						if (left > right) b = d;
						else a = c;
						const value = Math.max(left, right);
						if (value > best) {
							best = value;
							at = moved(at, k, left > right ? c : d);
						}
					}
					if (Math.abs(at[k]) < 1) turns[k] = true;
				}
				// And back to nominal, any that make no difference where the others are.
				for (let k = 0; k < knobs; k++) {
					if (at[k] !== 0 && (await score(moved(at, k, 0))) >= best - floor) at = moved(at, k, 0);
				}
				for (let k = 0; k < knobs; k++) {
					if (first[k] !== 0 && at[k] === -first[k]) depends[k] = true;
				}
				return { value: sign * best, at };
			};

			const min = await extreme(low, -1, 0);
			const max = await extreme(high, 1, 1);
			const total = spans.reduce((sum, [a, b]) => sum + a + b, 0);
			const effects = curves.map((pair, k): Effect => {
				const change = pair.reduce((sum, curve) => sum + (curve.at(-1) ?? 0) - (curve[0] ?? 0), 0) / 2;
				const span = spans[k][0] + spans[k][1];
				return {
					change: Math.abs(change) > floor ? change : 0,
					share: span > 2 * floor ? span / total : 0,
					turns: turns[k],
					depends: depends[k]
				};
			});
			const missing = [...done.values()].some((values) => values?.[low] == null || values[high] == null);
			ranges[n] = { nominal: [floorLow, floorHigh], min, max, effects, missing };
		}
	} catch (cause) {
		if (!(cause instanceof Stopped)) throw cause;
		return { ranges, runs, failed, reason, stopped: true };
	}
	// One figure has no range: the lowest and the highest would be that one.
	if (runs - failed < 2) ranges.fill(null);
	return { ranges, runs, failed, reason, stopped: false };
}
