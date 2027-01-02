/**
 * The scope's math channels: the sum, difference or product of two traces, as a
 * bench scope's MATH key makes them.
 *
 * A math channel is worked out from the samples of its two sources, which share
 * one time axis, so it is a trace like any other: it can be measured, triggered
 * on and taken to the spectrum.
 */

import { mapProbePins } from './schematic/nets';

export type MathOp = 'add' | 'sub' | 'mul';

export const MATH_OPS: readonly MathOp[] = ['add', 'sub', 'mul'];

export const MATH_SIGNS: Readonly<Record<MathOp, string>> = { add: '+', sub: '−', mul: '×' };

/** More than a bench scope has, and as many as are still told apart on one screen. */
export const MATH_LIMIT = 4;

export interface MathChannel {
	/** The probe keys of the two sources. */
	a: string;
	op: MathOp;
	b: string;
}

export const mathKey = (channel: MathChannel): string =>
	`math:${channel.op}:${channel.a}\n${channel.b}`;

/**
 * The unit of the result, or null when the two cannot be combined: volts are
 * not added to amperes. Volts times amperes is power.
 */
export function mathUnit(a: string, op: MathOp, b: string): string | null {
	if (op !== 'mul') return a === b ? a : null;
	if (a === b) return `${a}²`;
	return (a === 'V' && b === 'A') || (a === 'A' && b === 'V') ? 'W' : null;
}

export function combine(a: Float64Array, op: MathOp, b: Float64Array): Float64Array {
	const length = Math.min(a.length, b.length);
	const out = new Float64Array(length);
	// One loop for each, so that the operation is not asked about at every sample.
	if (op === 'add') for (let i = 0; i < length; i++) out[i] = a[i] + b[i];
	else if (op === 'sub') for (let i = 0; i < length; i++) out[i] = a[i] - b[i];
	else for (let i = 0; i < length; i++) out[i] = a[i] * b[i];
	return out;
}

/** The channels a file or a link holds: only those that make sense, none twice. */
export function readMath(raw: unknown): MathChannel[] {
	if (!Array.isArray(raw)) return [];
	const out: MathChannel[] = [];
	for (const item of raw) {
		if (out.length === MATH_LIMIT) break;
		const { a, op, b } = (item ?? {}) as Record<string, unknown>;
		if (typeof a !== 'string' || typeof b !== 'string' || !MATH_OPS.includes(op as MathOp)) continue;
		const channel = { a, op: op as MathOp, b };
		if (!out.some((other) => mathKey(other) === mathKey(channel))) out.push(channel);
	}
	return out;
}

/**
 * A scope's key with each trace it names changed: a probe's, or a math channel's,
 * which holds those of its two sources. Null where one of them is gone.
 */
export function mapKey(key: string, change: (handle: string) => string | null): string | null {
	if (!key.startsWith('math:')) return change(key);
	const [head, b] = key.split('\n');
	const op = head.slice('math:'.length, head.indexOf(':', 'math:'.length)) as MathOp;
	const [first, second] = [mapKey(head.slice(`math:${op}:`.length), change), mapKey(b, change)];
	return first === null || second === null ? null : mathKey({ a: first, op, b: second });
}

/**
 * Point the math channels and the XY display at instances that have been given
 * other names, as `remapProbes` does the probes. `change` gives back the handle
 * of a pin it cannot follow as it is.
 */
export function remapScope<S extends { math?: MathChannel[]; xy?: XyPair }>(
	settings: S,
	change: (instanceId: string, pinName: string) => string
): S {
	// Read first: what a file holds is anyone's.
	const [math, xy] = [readMath(settings.math), readXy(settings.xy)];
	const to = (key: string) => mapKey(key, (handle) => mapProbePins(handle, change))!;
	return {
		...settings,
		...(math.length > 0 ? { math: math.map(({ a, op, b }) => ({ a: to(a), op, b: to(b) })) } : {}),
		...(xy ? { xy: { x: to(xy.x), y: to(xy.y) } } : {})
	};
}

/** The two traces the XY display plots against each other. */
export interface XyPair {
	x: string;
	y: string;
}

export function readXy(raw: unknown): XyPair | null {
	const { x, y } = (raw ?? {}) as Record<string, unknown>;
	return typeof x === 'string' && typeof y === 'string' ? { x, y } : null;
}
