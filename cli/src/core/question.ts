/**
 * What can be asked of a run: which analysis, what to read, what is worked
 * while it goes, and what the readings are held to.
 *
 * The schema is the one statement of its shape, for the MCP tool and for the
 * command line. What is about one analysis alone is read where that one is.
 */

import { z } from 'zod';
import { formatWithUnit } from '$lib/units';
import { ActionShape, ACTION_LIMIT } from './actions';
import { readQuantity } from './catalog';
import { partAlone, type Circuit } from './circuit';
import type { Fault } from './faults';
import { ANALYSES, Value, type Analysis } from './language';
import { LimitShape, readLimit, type Limit } from './limits';

export const SIGNAL_LIMIT = 16;
export const TIMES_LIMIT = 50;

/** The fields of a question. What takes one adds its own beside them. */
export const QuestionShape = {
	analysis: z.enum(ANALYSES).optional().describe("The file's own unless said"),
	signals: z
		.array(z.string().max(200))
		.min(1)
		.max(SIGNAL_LIMIT)
		.optional()
		.describe('V(net), V(R1.a), V(a,b) for a difference, I(R1.b) into a pin, I(R1) into the first, so below 0 in a source that gives. The probes or named nets unless said'),
	at: z
		.array(Value)
		.max(TIMES_LIMIT)
		.optional()
		.describe('Read every signal at these times, frequencies or source values. Example: ["1 ms", "2 ms"]'),
	stop: Value.optional().describe('How long to simulate. Example: "10 ms". The file\'s own unless said'),
	from: Value.optional().describe('Measure from this time on, past the settling'),
	max_step: Value.optional().describe('Longest time step. For a detail that is missed'),
	actions: z
		.array(ActionShape)
		.max(ACTION_LIMIT)
		.optional()
		.describe('Buttons, switches and knobs worked during a transient run. The file does not change'),
	decode: z
		.array(z.string().max(300))
		.max(4)
		.optional()
		.describe(
			'Buses to decode: "i2c", "spi", "uart", or with lines and format: "spi sck=U1.D13 mosi=U1.D11 mode=0"'
		),
	ac_start: Value.optional().describe('Example: "10 Hz"'),
	ac_stop: Value.optional().describe('Example: "1 MHz"'),
	noise_input: z.string().max(100).optional(),
	dc_source: z.string().max(100).optional().describe('Source to sweep, if there is more than one'),
	dc_start: Value.optional().describe('First value of it. Example: "0 V"'),
	dc_stop: Value.optional().describe('Last value of it'),
	dc_step: Value.optional(),
	limits: z.array(LimitShape).max(SIGNAL_LIMIT).optional().describe('What to hold signals to; the answer says which passed'),
	worst_case: z.boolean().optional().describe('Hold limits at the worst of part tolerances; min, max optional')
};

export const QuestionSchema = z.strictObject(QuestionShape);
export type Asked = z.infer<typeof QuestionSchema>;

/** The one analysis a field is for, where it is for one. */
const ONLY = {
	stop: 'transient',
	from: 'transient',
	max_step: 'transient',
	actions: 'transient',
	decode: 'transient',
	ac_start: 'ac',
	ac_stop: 'ac',
	noise_input: 'noise',
	dc_source: 'dc',
	dc_start: 'dc',
	dc_stop: 'dc',
	dc_step: 'dc'
} as const satisfies Partial<Record<keyof Asked, Analysis>>;

/** A noise analysis covers the band a sweep in frequency does. */
const ALSO: Partial<Record<keyof Asked, Analysis>> = { ac_start: 'noise', ac_stop: 'noise' };

/** One quantity of a question in its base unit, or undefined when it was left out or is wrong. */
export function quantity(
	asked: Asked,
	field: Exclude<keyof typeof ONLY, 'actions' | 'decode' | 'dc_source' | 'noise_input'>,
	unit: string,
	faults: Fault[]
): number | undefined {
	const given = asked[field];
	return given === undefined ? undefined : (readQuantity(given, unit, field, faults) ?? undefined);
}

/** What every analysis is asked alike. */
export interface Wanted {
	/** What to read, and where in the question it was asked. Nothing means the circuit's own. */
	signals: ReadonlyMap<string, string>;
	/** Where along the axis to read every signal. */
	at: number[];
	limits: Limit[];
}

/** What a run goes along: seconds, hertz, or the volts or amperes of a source. */
export interface Axis {
	unit: 's' | 'Hz' | 'V' | 'A';
	/** Its two ends, in either order. */
	ends: readonly [number, number];
}

export function readWanted(circuit: Circuit, asked: Asked, analysis: Analysis, axis: Axis, faults: Fault[]): Wanted {
	for (const [field, only] of Object.entries(ONLY)) {
		// Asked of another analysis, it would be dropped without a word.
		const also = ALSO[field as keyof Asked];
		if (asked[field as keyof Asked] === undefined || only === analysis || also === analysis) continue;
		faults.push({
			code: 'not_for_analysis',
			at: field,
			message: `${field} is for ${also ? `${only} and ${also}` : only}, and this is ${analysis}. Set analysis, or leave ${field} out.`
		});
	}
	const [low, high] = [Math.min(...axis.ends), Math.max(...axis.ends)];
	const place = (value: string | number, at: string): number | undefined => {
		const read = readQuantity(value, axis.unit, at, faults);
		if (read === null) return undefined;
		if (read >= low && read <= high) return read;
		const range = [low, high].map((end) => formatWithUnit(end, axis.unit)).join(' to ');
		faults.push({ code: 'out_of_range', at, message: `The run is from ${range}.` });
		return undefined;
	};
	const at = (asked.at ?? []).flatMap((value, i) => place(value, `at.${i}`) ?? []);
	const limits = (asked.limits ?? []).flatMap((limit, i) => {
		// Before its min and max, which would be read in the wrong unit.
		const bare = limit.measure === 'on_fraction' ? null : partAlone(circuit, limit.signal, `limits.${i}.signal`);
		if (bare) {
			faults.push(bare);
			return [];
		}
		const here = limit.at === undefined ? undefined : place(limit.at, `limits.${i}.at`);
		return readLimit(limit, here, analysis, `limits.${i}`, faults, asked.worst_case) ?? [];
	});
	if (asked.worst_case && !asked.limits?.length) {
		faults.push({ code: 'missing_field', at: 'limits', message: 'worst_case finds the range of each limit. Say which readings: a signal and a measure.' });
	}
	// A limit is on a signal like any other, so that one is read as well.
	const signals = new Map<string, string>();
	(asked.signals ?? []).forEach((text, i) => signals.set(text, `signals.${i}`));
	(asked.limits ?? []).forEach(({ signal, measure }, i) => {
		if (measure !== 'on_fraction' && !signals.has(signal)) signals.set(signal, `limits.${i}.signal`);
	});
	const everywhere = [...new Set([...at, ...limits.flatMap((limit) => limit.at ?? [])])];
	if (everywhere.length > TIMES_LIMIT) {
		faults.push({ code: 'too_many', at: 'at', message: `At most ${TIMES_LIMIT} places to read at, those of the limits included.` });
	}
	return { signals, at: everywhere, limits };
}
