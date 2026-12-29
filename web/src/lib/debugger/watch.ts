// What the names in a watch or a condition stand for on a stopped chip: the
// variables of the frame, the globals, the registers and their bits, and the
// board's pins. And what of it a run can be stopped on.

import { later } from '../i18n';
import { evaluate, type Expression, ExpressionError, type Num, parse, type Scope } from './expression';
import type { Model } from './chips';
import { pinsOf, registersOf } from './registers';
import type { Variable } from './values';

export interface Names {
	model: Model;
	/** The chip's data space. */
	data: ArrayLike<number>;
	/** The locals of the frame looked at, none while there is no frame. */
	locals: Variable[];
	globals: Variable[];
}

/** One byte of the data space a run can stop on, and the bits of it that count. */
export interface Watched {
	address: number;
	mask: number;
}

/** A variable of the sketch, or a number from somewhere else and where it is read. */
type Thing = { variable: Variable } | { number: number; at?: Watched[]; hex?: boolean };

const fail = (said: string): never => {
	throw new ExpressionError(said);
};

function scope({ model, data, locals, globals }: Names): Scope<Thing> {
	const whole = (n: number): Num => ({ n, float: false });
	return {
		name(name) {
			const variable = locals.find((v) => v.name === name) ?? globals.find((v) => v.name === name);
			if (variable) return { variable };
			const all = registersOf(model);
			const register = all.find((r) => r.name === name);
			if (register) {
				const bytes = register.wide ? [register.address, register.address + 1] : [register.address];
				const number = bytes.reduceRight((value, address) => value * 256 + data[address], 0);
				return { number, at: bytes.map((address) => ({ address, mask: 0xff })), hex: true };
			}
			const pin = pinsOf(model).find((p) => p.name === name);
			if (pin) return { number: (data[pin.address] >> pin.bit) & 1, at: [{ address: pin.address, mask: 1 << pin.bit }] };
			// `PB5` and its like, which avr-libc numbers as well.
			const bit = /^P[A-L]([0-7])$/.exec(name);
			if (bit) return { number: Number(bit[1]) };
			for (const { bits } of all) {
				const at = bits.indexOf(name);
				if (at >= 0) return { number: 7 - at };
			}
			return fail(later('No variable, register or pin is named “{name}”.', { name }));
		},
		member: (of, name) => {
			const part = 'variable' in of ? of.variable.parts.find((p) => p.name === name) : undefined;
			return part ? { variable: { ...part } } : fail(later('There is no member “{name}”.', { name }));
		},
		index(of, at) {
			if ('variable' in of) {
				const { chars, parts, address } = of.variable;
				if (chars && at >= 0 && at < chars.length) {
					const byte = { name: '', type: 'char', state: 'value', text: String((chars[at] << 24) >> 24), parts: [] } as const;
					const place = { address: address === undefined ? undefined : address + at, size: 1, fixed: of.variable.fixed };
					return { variable: { ...byte, parts: [], number: (chars[at] << 24) >> 24, signed: true, ...place } };
				}
				const part = parts.find((p) => p.name === `[${at}]`);
				if (part) return { variable: part };
			}
			return fail(later('There is no element {index}.', { index: at }));
		},
		number(of) {
			if (!('variable' in of)) return whole(of.number);
			const { name, state, number, float } = of.variable;
			if (state !== 'value') return fail(later('“{name}” has no value here.', { name }));
			return number === undefined ? fail(later('“{name}” is not a number.', { name })) : { n: number, float: float ?? false };
		}
	};
}

/** Whether an expression names one thing, and is not worked out from others. */
const isThing = (e: Expression): boolean => e.kind === 'name' || e.kind === 'member' || e.kind === 'index';

const thingOf = (e: Expression, names: Scope<Thing>): Thing => {
	if (e.kind === 'name') return names.name(e.name);
	if (e.kind === 'member') return names.member(thingOf(e.of, names), e.name);
	if (e.kind === 'index') return names.index(thingOf(e.of, names), Math.trunc(evaluate(e.at, names).n));
	return fail(later('Only a variable has parts.'));
};

const shown = ({ n, float }: Num) => (float ? String(Number(n.toPrecision(7))) : String(n));

/** What a watch shows: the variable it names, or the number it comes to. */
export function look(text: string, names: Names): Variable {
	const expression = parse(text);
	const known = scope(names);
	if (isThing(expression)) {
		const thing = thingOf(expression, known);
		if ('variable' in thing) return { ...thing.variable, name: text };
		const hex = thing.hex ? `0x${thing.number.toString(16).toUpperCase().padStart((thing.at?.length ?? 1) * 2, '0')} (${thing.number})` : String(thing.number);
		return { name: text, type: '', state: 'value', text: hex, parts: [], number: thing.number };
	}
	const value = evaluate(expression, known);
	return { name: text, type: '', state: 'value', text: shown(value), parts: [], number: value.n };
}

/** Whether a condition is true. Throws when it cannot be worked out. */
export const holds = (text: string, names: Names): boolean => evaluate(parse(text), scope(names)).n !== 0;

/** In the order of the engine's `Compare`. */
const COMPARISONS = ['==', '!=', '<', '<=', '>', '>='];

/** Whether what an expression names is at one place all through the run: no index is worked out. */
const staysPut = (e: Expression): boolean =>
	e.kind === 'name' || (e.kind === 'member' && staysPut(e.of)) || (e.kind === 'index' && e.at.kind === 'number' && staysPut(e.of));

/** One side of a comparison as the engine takes it: a kind and two numbers. */
function operand(e: Expression, known: Scope<Thing>, model: Model): number[] | null {
	if (e.kind === 'number') return [0, e.value.n, 0];
	if (e.kind === 'unary' && e.op === '-' && e.of.kind === 'number') return [0, -e.of.value.n, 0];
	if (!staysPut(e)) return null;
	const thing = thingOf(e, known);
	if ('variable' in thing) {
		const { state, number, float, signed, fixed, address, size } = thing.variable;
		if (state !== 'value' || number === undefined || !fixed || address === undefined || !size || size > 4) return null;
		return [float ? 3 : signed ? 2 : 1, address, size];
	}
	// The number of a bit, by its name.
	if (!thing.at) return [0, thing.number, 0];
	const [{ address, mask }, ...more] = thing.at;
	if (more.length || !registersOf(model).some((r) => r.address === address && /^(PIN|DDR|PORT)[A-L]$/.test(r.name))) return null;
	return mask === 0xff ? [1, address, 1] : [4, address, Math.log2(mask)];
}

/**
 * A condition the engine can look at itself, as the numbers it takes: a comparison,
 * or one thing that is to be true or false, of numbers, pins, port registers and
 * variables that stay where they are. Null for any other.
 */
export function simple(text: string, names: Names): number[] | null {
	const e = parse(text);
	const known = scope(names);
	let sides: [Expression, Expression];
	let compare = COMPARISONS.indexOf('!=');
	const zero: Expression = { kind: 'number', value: { n: 0, float: false } };
	if (e.kind === 'binary' && COMPARISONS.includes(e.op)) {
		sides = [e.left, e.right];
		compare = COMPARISONS.indexOf(e.op);
	} else if (e.kind === 'unary' && e.op === '!') {
		sides = [e.of, zero];
		compare = COMPARISONS.indexOf('==');
	} else sides = [e, zero];
	const [left, right] = sides.map((side) => operand(side, known, names.model));
	return left && right ? [compare, ...left, ...right] : null;
}

/** The bytes to stop on for a watch. Throws for what the run cannot stop on. */
export function target(text: string, names: Names): Watched[] {
	const never = () => fail(later('The run can stop only on a global variable, a pin or a port register.'));
	const expression = parse(text);
	if (!isThing(expression) || (expression.kind === 'index' && expression.at.kind !== 'number')) return never();
	const thing = thingOf(expression, scope({ ...names, locals: [] }));
	if ('variable' in thing) {
		const { address, size } = thing.variable;
		if (address === undefined || !size) return never();
		return Array.from({ length: size }, (_, k) => ({ address: address + k, mask: 0xff }));
	}
	const ports = registersOf(names.model).filter((r) => /^(PIN|DDR|PORT)[A-L]$/.test(r.name));
	return thing.at?.every((w) => ports.some((r) => r.address === w.address)) ? thing.at : never();
}
