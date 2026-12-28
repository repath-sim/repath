/** A truth table: each combination of the inputs, run until it is at rest, and what the outputs read then. */

import { z } from 'zod';
import { logicFamily } from '$lib/schematic/logic';
import { OPERABLE } from '$lib/schematic/model';
import { readQuantity } from './catalog';
import type { Circuit } from './circuit';
import { choices, Refusal, type Fault } from './faults';
import { Value } from './language';
import type { Asked } from './question';
import { readSignals } from './signals';
import type { Answer } from './simulate';

const INPUT_LIMIT = 6;
const OUTPUT_LIMIT = 8;
const SETTLE = '10 ms';
/** The current an LED is seen at. */
const LIT = 5e-4;

export const TableShape = {
	inputs: z
		.array(z.string().max(100))
		.min(1)
		.max(INPUT_LIMIT)
		.describe('Toggles, switches or buttons, most significant first'),
	outputs: z
		.array(z.string().max(200))
		.min(1)
		.max(OUTPUT_LIMIT)
		.describe('Signals as in simulate, or an LED, 1 when lit'),
	settle: Value.optional().describe(`Time to come to rest, ${SETTLE} unless said`)
};

export interface Table {
	inputs: string[];
	outputs: string[];
	settle?: string | number;
}

/** What a part is told to be, for 0 and for 1. */
const WORDS = {
	toggle: ['low', 'high'],
	switch: ['open', 'closed'],
	spdt: ['open', 'closed'],
	pushbutton: ['released', 'pressed']
} as const;

const bitsOf = (row: number, inputs: number): number[] => Array.from({ length: inputs }, (_, i) => (row >> (inputs - 1 - i)) & 1);

const signalOf = (circuit: Circuit, output: string): string =>
	circuit.parts.some((part) => part.name === output && part.kind === 'led') ? `I(${output})` : output;

/** The questions that make the table, one for each row. Refused before anything runs. */
export function planTable(circuit: Circuit, { inputs, outputs, settle = SETTLE }: Table): Asked[] {
	const faults: Fault[] = [];
	const operable = circuit.parts.filter((part) => OPERABLE.has(part.kind)).map((part) => part.name);
	const kinds = inputs.map((name, i) => {
		const part = circuit.parts.find((other) => other.name === name);
		if (part && OPERABLE.has(part.kind)) return part.kind as keyof typeof WORDS;
		const message = `${name} is not a toggle, a switch or a push-button of this circuit.`;
		faults.push({ code: part ? 'not_operable' : 'unknown_part', at: `inputs.${i}`, message, ...choices(name, operable) });
		return undefined;
	});
	const stop = readQuantity(settle, 's', 'settle', faults);
	if (stop !== null && !(stop > 0)) faults.push({ code: 'out_of_range', at: 'settle', message: 'It has to be above zero.' });
	if (faults.length > 0) throw new Refusal(faults);
	const signals = outputs.map((output) => signalOf(circuit, output));
	// Here, so that a wrong one is named where it was asked, and once.
	readSignals(circuit, new Map(signals.map((text, i) => [text, `outputs.${i}`])));
	return Array.from({ length: 2 ** inputs.length }, (_, row) => ({
		analysis: 'transient' as const,
		stop: stop!,
		signals,
		at: [stop!],
		actions: bitsOf(row, inputs.length).map((bit, i) => ({ at: 0, part: inputs[i], to: WORDS[kinds[i]!][bit] }))
	}));
}

/** The table, from the answers to those questions: 0 and 1 by the thresholds of the logic family. */
export function readTable(circuit: Circuit, { inputs, outputs }: Table, answers: readonly Answer[]) {
	const { v_il, v_ih } = logicFamily(circuit.settings.logicFamily);
	const rows = answers.map((answer, row) => {
		const read = outputs.map((output): number | string => {
			const signal = signalOf(circuit, output);
			const reading = answer.signals[signal];
			const value = (reading.at?.[0] as { value: number | string } | undefined)?.value ?? 'unknown';
			if (typeof value === 'string') return value === 'high' ? 1 : value === 'low' ? 0 : value;
			// A current that was asked for as one is left as it is.
			if (reading.unit === 'A') return signal === output ? value : value > LIT ? 1 : 0;
			return value >= v_ih ? 1 : value <= v_il ? 0 : value;
		});
		return [...bitsOf(row, inputs.length), ...read];
	});
	return { columns: [...inputs, ...outputs], rows };
}
