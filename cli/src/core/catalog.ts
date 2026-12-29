/**
 * The app's part catalog as data: what there is, and what one part takes.
 */

import { LIBRARIES } from '$lib/arduino/messages';
import { entryRefusal } from '$lib/entry';
import { searchParts, BUILT_IN } from '$lib/parts/library';
import '$lib/schematic/every-board';
import {
	chipOf,
	defaultParams,
	definitionFor,
	definitionOf,
	isAdvanced,
	isKnownKind,
	partChoice,
	presetOf,
	unitOf,
	validateParam,
	type ParamDef
} from '$lib/schematic/model';
import { formatWithUnit, parseQuantity, parseWritten, thousandOrOne } from '$lib/units';
import { choices, nearest, type Fault } from './faults';
import { sitting } from './holes';

export type Params = Record<string, number | string>;

/** Symbols of a drawing that are not parts of a circuit, and how to say what they say. */
const SYMBOLS: Readonly<Record<string, string>> = {
	ground: 'Ground is a net, not a part. Put pins on GND.',
	label: 'A label is not a part. Put pins on the same net name.',
	port: 'A port is not a part. It belongs to the inside of a block.',
	probe: 'A probe is not a part. List what to watch in probes.'
};

export const isSymbol = (kind: string): boolean => Object.hasOwn(SYMBOLS, kind);

const PARTS = BUILT_IN.filter((entry) => !isSymbol(entry.kind));

export interface PartSummary {
	type: string;
	name: string;
	description: string;
}

/** What a part found by its number is written as, over its type: `{"part":"BC547"}`. */
const written = (entry: (typeof PARTS)[number]): string => JSON.stringify({ [partChoice(entry.kind)!.key]: entry.part });

// In the description, not a field of its own: the tool list every agent pays for has no room for one.
const summary = (entry: (typeof PARTS)[number]): PartSummary => ({
	type: entry.kind,
	name: entry.label,
	description: entry.part ? `${entry.description}. Set params ${written(entry)}.` : entry.description
});

/** Part types that fit a query, best first, from `offset` on, and how many there are in all. */
export function searchTypes(query: string, limit: number, offset = 0): { parts: PartSummary[]; total: number; loose?: true } {
	const all = searchParts(PARTS, query);
	const found = all.length > 0 ? all : anyOf(query);
	return {
		parts: found.slice(offset, offset + limit).map(summary),
		total: found.length,
		...(all.length === 0 && found.length > 0 ? { loose: true as const } : {})
	};
}

/**
 * Whether a part has a word, and not only its letters inside another: a lone
 * word that is in "everything" or "ladder" says nothing. A word of one or two
 * letters, as "or", has to be the name.
 */
function says(entry: (typeof PARTS)[number], word: string): boolean {
	const texts = [entry.kind.replace(/^ic:/, ''), entry.label, ...(entry.keywords ?? []), entry.description].map((text) =>
		text.toLowerCase()
	);
	if (word.length < 3) return texts.slice(0, 2).includes(word);
	const start = new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
	return texts.some((text) => start.test(text));
}

/** What fits some of the words. A word that few parts have says more than one that many have. */
function anyOf(query: string) {
	const score = new Map<(typeof PARTS)[number], number>();
	for (const word of new Set(query.toLowerCase().split(/\s+/).filter(Boolean))) {
		const fits = searchParts(PARTS, word).filter((entry) => says(entry, word));
		for (const entry of fits) score.set(entry, (score.get(entry) ?? 0) + 1 / fits.length);
	}
	return [...score].sort((a, b) => b[1] - a[1]).map(([entry]) => entry);
}

/** The type meant by `text`: as listed, without the `ic:`, or in another case. */
export function resolveType(text: string, at: string, faults: Fault[]): string | null {
	const folded = text.trim().toLowerCase();
	if (isSymbol(folded)) {
		faults.push({ code: 'not_a_part', at, message: SYMBOLS[folded] });
		return null;
	}
	const exact = PARTS.find(
		({ kind }) => kind.toLowerCase() === folded || kind.toLowerCase() === `ic:${folded}`
	);
	if (exact) return exact.kind;
	// A block or an imported part of the circuit at hand.
	if (isKnownKind(text) && !BUILT_IN.some((entry) => entry.kind === text)) return text;

	const hits = searchParts(PARTS, text);
	// A part's number is not a type: say which type it is, and how to make it that part.
	const numbered = hits.find((entry) => entry.part && [entry.label, ...(entry.aliases ?? [])].some((name) => name.toLowerCase() === folded));
	if (numbered) {
		faults.push({
			code: 'unknown_type',
			at,
			message: `There is no part type ${quoted(text)}. Use type ${numbered.kind} with params ${written(numbered)}.`,
			did_you_mean: numbered.kind
		});
		return null;
	}
	const similar = [...new Set(hits.map((entry) => entry.kind))].slice(0, 5);
	// What the words find says more than how they are spelt: a transistor is not a resistor.
	const near =
		similar.length === 1
			? similar[0]
			: (nearest(text, similar.length > 0 ? similar : PARTS.map((entry) => entry.kind)) ??
				(similar[0]?.toLowerCase().includes(folded) ? similar[0] : undefined));
	faults.push({
		code: 'unknown_type',
		at,
		message: `There is no part type ${quoted(text)}.`,
		...(similar.length > 0 ? { valid: similar } : {}),
		...(near ? { did_you_mean: near } : {})
	});
	return null;
}

export const quoted = (text: string) => `“${text.length > 60 ? `${text.slice(0, 60)}…` : text}”`;

/** The parameters of a type somebody can set by hand. */
export const settable = (kind: string): ParamDef[] => definitionOf(kind).params.filter((param) => !param.hidden);

/** What a type's parameters are until they are set, given the choices already made. */
export function startingParams(kind: string, given: Params = {}): Params {
	const params = defaultParams(kind);
	return { ...params, ...presetOf(kind, { ...params, ...given }) };
}

/** One value as it was written, as the document holds it, or null with the fault noted. */
export function readParam(
	kind: string,
	key: string,
	value: number | string,
	at: string,
	faults: Fault[]
): number | string | null {
	const param = settable(kind).find((p) => p.key === key);
	if (!param) {
		const hidden = definitionOf(kind).params.some((p) => p.key === key);
		faults.push(
			hidden
				? { code: 'unknown_param', at, message: `${key} cannot be set here.` }
				: {
						code: 'unknown_param',
						at,
						message: `${kind} has no parameter ${quoted(key)}.`,
						...choices(key, settable(kind).map((p) => p.key))
					}
		);
		return null;
	}
	if (param.choices) {
		const allowed = param.choices.map((c) => c.value);
		const chosen = allowed.find((choice) => choice.toLowerCase() === String(value).toLowerCase());
		if (chosen !== undefined) return chosen;
		faults.push({
			code: 'invalid_value',
			at,
			message: `${quoted(String(value))} is not a ${key}.`,
			...choices(String(value), allowed)
		});
		return null;
	}
	if (typeof param.default === 'string') return String(value);

	const unit = unitOf(kind, param);
	const read = typeof value === 'number' ? value : readNumber(value, param.max === 1 ? SHARE : unit);
	if (read === null) {
		faults.push({
			code: 'invalid_value',
			at,
			message: thousandOrOne(String(value))
				? `${key}: ${whichOne(String(value))}`
				: `${entryRefusal(String(value), unit)} Example: ${quoted(writeParam(kind, param, param.default).toString())}.`
		});
		return null;
	}
	const refused = validateParam(param, read);
	if (refused) {
		faults.push({ code: 'out_of_range', at, message: refused });
		return null;
	}
	return read;
}

export const whichOne = (text: string) => `${quoted(text)} can be a thousand or one. Write 1000 for a thousand, or 1.000 for one.`;

/** The unit of a part of one, such as a duty or the position of a potentiometer. */
export const SHARE = 'of 1';

function readNumber(text: string, unit: string): number | null {
	if (unit === SHARE) {
		// As often said in percent.
		const percent = readNumber(text, '%');
		return percent !== null && text.includes('%') ? percent / 100 : percent;
	}
	return parseWritten(text, unit);
}

/** Units an engineering prefix goes in front of. */
const PREFIXED = new Set(['Ω', 'F', 'H', 'V', 'A', 'Hz', 's', 'W']);

/** A value as a person would write it, when that says exactly the same; else the number. */
export function writeParam(kind: string, param: ParamDef, value: number | string): number | string {
	const unit = unitOf(kind, param);
	if (typeof value !== 'number' || !PREFIXED.has(unit)) return value;
	return writeQuantity(value, unit);
}

export function writeQuantity(value: number, unit: string): number | string {
	const text = formatWithUnit(value, unit, 9);
	return parseQuantity(text, unit) === value ? text : value;
}

/** A quantity as somebody wrote it, in `unit`. A bare number is in it already. */
export function readQuantity(value: number | string, unit: string, at: string, faults: Fault[]): number | null {
	const read = typeof value === 'number' ? value : readNumber(value, unit);
	if (read !== null && Number.isFinite(read)) return read;
	const text = String(value);
	faults.push({ code: 'invalid_value', at, message: thousandOrOne(text) ? whichOne(text) : entryRefusal(text, unit === SHARE ? '' : unit) });
	return null;
}

export interface PinDetail {
	name: string;
	signal: 'analog' | 'logic in' | 'logic out' | 'logic in/out';
	/** Pins that are the same conductor inside the part. */
	same_as?: string[];
	/** 0 V already, with nothing connected. */
	ground?: true;
}

export interface ParamDetail {
	name: string;
	label: string;
	unit?: string;
	default: number | string;
	choices?: string[];
	min?: number;
	max?: number;
	/** It only matters with another parameter at one of these values. */
	only_when?: string;
	description?: string;
	/** Rarely worth changing. */
	advanced?: true;
}

export interface PartDetail extends PartSummary {
	/** What names of this part begin with, by custom. */
	name_prefix: string;
	pins: PinDetail[];
	params: ParamDetail[];
	/** What the model leaves out. */
	/** How it goes on a breadboard, in words. */
	breadboard: string;
	/** What a sketch can include, for a part that takes one. */
	sketch_libraries?: string[];
	caveat?: string;
}

const takesSketch = (kind: string): boolean => definitionOf(kind).params.some(({ key }) => key === 'sketch');

/** Everything needed to use one type of part. `kind` comes from `resolveType`. */
export function describeType(kind: string): PartDetail {
	const def = definitionFor({ id: '', kind, name: '', x: 0, y: 0, rotation: 0, params: startingParams(kind) });
	const entry = PARTS.find((part) => part.kind === kind);
	const joined = chipOf(kind)?.joined ?? [];
	return {
		type: kind,
		name: def.label,
		description: entry?.description ?? '',
		name_prefix: def.prefix,
		pins: def.pins.map((pin) => {
			const same = joined.find((list) => list.includes(pin.name))?.filter((name) => name !== pin.name);
			return {
				name: pin.name,
				signal:
					pin.domain === 'analog'
						? 'analog'
						: pin.direction === 'inout'
							? 'logic in/out'
							: pin.direction === 'in'
								? 'logic in'
								: 'logic out',
				...(same ? { same_as: same } : {}),
				...(pin.reference ? { ground: true as const } : {})
			};
		}),
		params: settable(kind).map((param) => ({
			name: param.key,
			label: param.label,
			...(unitOf(kind, param) ? { unit: unitOf(kind, param) } : {}),
			default: writeParam(kind, param, param.default),
			...(param.choices ? { choices: param.choices.map((c) => c.value) } : {}),
			...(param.min !== undefined ? { min: param.min } : {}),
			...(param.max !== undefined ? { max: param.max } : {}),
			...(param.visibleWhen
				? { only_when: `${param.visibleWhen.key} is ${param.visibleWhen.values.join(' or ')}` }
				: {}),
			...(param.description ? { description: param.description } : {}),
			...(isAdvanced(param) ? { advanced: true as const } : {})
		})),
		breadboard: sitting(kind),
		// Here and not in the tool list, which would grow with every library.
		...(takesSketch(kind) ? { sketch_libraries: LIBRARIES } : {}),
		...(entry?.caveat ? { caveat: entry.caveat } : {})
	};
}
