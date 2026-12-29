// What a watch or a breakpoint's condition says, as C would read it: names of
// variables, registers and pins, numbers, and the operators on them.

import { later } from '../i18n';

/** A number an expression works out. `float` for one that C would not divide as whole numbers. */
export interface Num {
	n: number;
	float: boolean;
}

export type Expression =
	| { kind: 'number'; value: Num }
	| { kind: 'name'; name: string }
	| { kind: 'member'; of: Expression; name: string }
	| { kind: 'index'; of: Expression; at: Expression }
	| { kind: 'unary'; op: '-' | '!' | '~'; of: Expression }
	| { kind: 'binary'; op: Operator; left: Expression; right: Expression };

/** The names an expression goes by, members apart. */
export function namesIn(e: Expression, found = new Set<string>()): Set<string> {
	if (e.kind === 'name') found.add(e.name);
	else if (e.kind === 'member' || e.kind === 'unary') namesIn(e.of, found);
	else if (e.kind === 'index') namesIn(e.at, namesIn(e.of, found));
	else if (e.kind === 'binary') namesIn(e.right, namesIn(e.left, found));
	return found;
}

/** By how tightly each binds, loosest first: C's order. */
const LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '<=', '>', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']] as const;
type Operator = (typeof LEVELS)[number][number];

/** Why an expression cannot be read or worked out. */
export class ExpressionError extends Error {
	constructor(readonly said: string) {
		super('expression');
	}
}

const fail = (said: string): never => {
	throw new ExpressionError(said);
};

const TOKEN = /\s*(?:(0[xX][0-9a-fA-F]+|0[bB][01]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[uUlLfF]*|'(\\?.)'|([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)|(\|\||&&|==|!=|<=|>=|<<|>>|->|[-+*/%<>&|^!~()[\].]))/y;
const ESCAPED: Record<string, number> = { '\\n': 10, '\\t': 9, '\\r': 13, '\\0': 0, '\\\\': 92, "\\'": 39 };
const CONSTANTS: Record<string, number> = { true: 1, false: 0, HIGH: 1, LOW: 0, nullptr: 0 };

type Token = { number: Num } | { name: string } | { op: string };

function tokens(text: string): Token[] {
	const found: Token[] = [];
	const end = text.trimEnd().length;
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < end) {
		const at = TOKEN.lastIndex;
		const match = TOKEN.exec(text);
		if (!match) return fail(later('“{text}” cannot be read.', { text: text.slice(at).trim() }));
		const [, number, char, name, op] = match;
		if (number !== undefined) {
			const float = !/^0[xXbB]/.test(number) && /[.eE]/.test(number);
			found.push({ number: { n: Number(number), float } });
		} else if (char !== undefined) {
			found.push({ number: { n: ESCAPED[char] ?? char.charCodeAt(char.length - 1), float: false } });
		} else if (name !== undefined) found.push({ name });
		else found.push({ op: op! });
	}
	return found;
}

/** Reads an expression, or throws an `ExpressionError` that says why it cannot. */
export function parse(text: string): Expression {
	const list = tokens(text);
	let at = 0;
	const next = () => {
		const token = list[at];
		return token && 'op' in token ? token.op : null;
	};
	const take = (op: string) => {
		if (next() !== op) return false;
		at++;
		return true;
	};
	const expect = (op: string) => take(op) || fail(later('“{text}” is missing.', { text: op }));

	/** `1 << PB0` is by the bit's number, as avr-libc has it, though a pin of an ATtiny85 goes by that name. */
	const bitNumber = (e: Expression): Expression =>
		e.kind === 'name' && /^P[A-L][0-7]$/.test(e.name) ? { kind: 'number', value: { n: Number(e.name[2]), float: false } } : e;
	function binary(level: number): Expression {
		if (level === LEVELS.length) return unary();
		let left = binary(level + 1);
		for (;;) {
			const op = (LEVELS[level] as readonly string[]).find((o) => o === next()) as Operator | undefined;
			if (!op) return left;
			at++;
			const right = binary(level + 1);
			left = { kind: 'binary', op, left, right: op === '<<' ? bitNumber(right) : right };
		}
	}
	function unary(): Expression {
		for (const op of ['-', '!', '~'] as const) if (take(op)) return { kind: 'unary', op, of: unary() };
		if (take('+')) return unary();
		return postfix(primary());
	}
	function primary(): Expression {
		if (take('(')) {
			const inside = binary(0);
			expect(')');
			return inside;
		}
		const token = list[at++];
		if (token && 'number' in token) return { kind: 'number', value: token.number };
		if (token && 'name' in token) {
			const constant = Object.hasOwn(CONSTANTS, token.name) ? CONSTANTS[token.name] : undefined;
			return constant === undefined ? { kind: 'name', name: token.name } : { kind: 'number', value: { n: constant, float: false } };
		}
		return fail(later('A value is missing.'));
	}
	function postfix(of: Expression): Expression {
		if (take('.') || take('->')) {
			const token = list[at++];
			if (!token || !('name' in token)) return fail(later('A value is missing.'));
			return postfix({ kind: 'member', of, name: token.name });
		}
		if (take('[')) {
			const index = binary(0);
			expect(']');
			return postfix({ kind: 'index', of, at: index });
		}
		return of;
	}

	const whole = binary(0);
	if (at < list.length) return fail(later('“{text}” cannot be read.', { text: text.trim() }));
	return whole;
}

/** What the names in an expression stand for: a number, or a thing with parts. */
export interface Scope<T> {
	name(name: string): T;
	member(of: T, name: string): T;
	index(of: T, at: number): T;
	/** The thing as a number, or the throw of why it has none. */
	number(of: T): Num;
}

const whole = (n: number) => BigInt(Math.trunc(n));

/** Works out an expression with the values its names have. */
export function evaluate<T>(expression: Expression, scope: Scope<T>): Num {
	const thing = (e: Expression): T => {
		if (e.kind === 'name') return scope.name(e.name);
		if (e.kind === 'member') return scope.member(thing(e.of), e.name);
		if (e.kind === 'index') return scope.index(thing(e.of), Math.trunc(value(e.at).n));
		return fail(later('Only a variable has parts.'));
	};
	const bit = (on: boolean): Num => ({ n: on ? 1 : 0, float: false });
	const value = (e: Expression): Num => {
		if (e.kind === 'number') return e.value;
		if (e.kind === 'unary') {
			const of = value(e.of);
			if (e.op === '!') return bit(!of.n);
			if (e.op === '-') return { n: -of.n, float: of.float };
			return { n: Number(~integer(of)), float: false };
		}
		if (e.kind !== 'binary') return scope.number(thing(e));
		if (e.op === '&&') return bit(Boolean(value(e.left).n && value(e.right).n));
		if (e.op === '||') return bit(Boolean(value(e.left).n || value(e.right).n));
		const [a, b] = [value(e.left), value(e.right)];
		const float = a.float || b.float;
		const num = (n: number): Num => ({ n, float });
		const bits = (of: (x: bigint, y: bigint) => bigint): Num => ({ n: Number(of(integer(a), integer(b))), float: false });
		switch (e.op) {
			case '+':
				return num(a.n + b.n);
			case '-':
				return num(a.n - b.n);
			case '*':
				return num(a.n * b.n);
			case '/':
				if (!float && b.n === 0) return fail(later('Division by zero.'));
				return num(float ? a.n / b.n : Math.trunc(a.n / b.n));
			case '%':
				if (integer(b) === 0n) return fail(later('Division by zero.'));
				return bits((x, y) => x % y);
			case '<<':
				return bits((x, y) => x << (y & 63n));
			case '>>':
				return bits((x, y) => x >> (y & 63n));
			case '&':
				return bits((x, y) => x & y);
			case '|':
				return bits((x, y) => x | y);
			case '^':
				return bits((x, y) => x ^ y);
			case '==':
				return bit(a.n === b.n);
			case '!=':
				return bit(a.n !== b.n);
			case '<':
				return bit(a.n < b.n);
			case '<=':
				return bit(a.n <= b.n);
			case '>':
				return bit(a.n > b.n);
			default:
				return bit(a.n >= b.n);
		}
	};
	const integer = (of: Num): bigint => (of.float ? fail(later('Bit operators take whole numbers.')) : whole(of.n));
	return value(expression);
}
