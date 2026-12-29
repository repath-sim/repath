/**
 * Running a circuit and answering questions about the run. Never the samples
 * themselves, which are the wrong thing to read.
 */

import { simulateAc, type AcAnswer } from './ac';
import type { Circuit } from './circuit';
import { formatWithUnit } from '$lib/units';
import { readQuantity, writeQuantity } from './catalog';
import { simulateDc, type DcAnswer } from './dc';
import { analysisOf, type Analysis } from './language';
import type { Held } from './limits';
import { simulateNoise, type NoiseAnswer } from './noise';
import type { Asked } from './question';
import { simulateTransient, type Keep, type Stop, type TransientAnswer } from './transient';
import { simulateWorstCase } from './worst';

export type Answer = (Held<TransientAnswer> | Held<AcAnswer> | Held<NoiseAnswer> | Held<DcAnswer>) & {
	/** Set when the run asked for is not the one the file runs, which is what a share link opens. */
	note?: string;
};

/** Run a circuit the way it was asked to be, or the way its file says. The engine has to be loaded. */
export async function simulate(circuit: Circuit, asked: Asked, shouldStop?: Stop, keep?: Keep): Promise<Answer> {
	const answer = await (asked.worst_case
		? simulateWorstCase(circuit, asked, simulateOnce, shouldStop)
		: simulateOnce(circuit, asked, shouldStop, keep));
	const note = notKept(circuit, asked);
	return note ? { ...answer, note } : answer;
}

/** The run a file holds, in words. */
export function runsAs({ opened, settings }: Circuit): string {
	const hertz = `from ${formatWithUnit(settings.acStart, 'Hz')} to ${formatWithUnit(settings.acStop, 'Hz')}`;
	switch (analysisOf(settings.analysis)) {
		case 'ac':
			return `an ac sweep ${hertz}`;
		case 'noise':
			return `a noise analysis ${hertz}`;
		case 'dc': {
			const unit = opened.schematic.instances.find((part) => part.name === settings.dcSource)?.kind === 'isource' ? 'A' : 'V';
			const of = settings.dcSource ? ` of ${settings.dcSource}` : '';
			return `a dc sweep${of} from ${formatWithUnit(settings.dcStart, unit)} to ${formatWithUnit(settings.dcStop, unit)}`;
		}
		case 'transient':
			return `a transient run of ${formatWithUnit(opened.stopTime, 's')}`;
	}
}

/** The fields of a question that are part of the run a file holds, by analysis. */
const OF_THE_RUN = {
	transient: ['stop'],
	ac: ['ac_start', 'ac_stop'],
	noise: ['ac_start', 'ac_stop'],
	dc: ['dc_source', 'dc_start', 'dc_stop', 'dc_step']
} as const satisfies Record<Analysis, ReadonlyArray<keyof Asked>>;

/** What to say when the run that was asked for is not the file's, with the change that would keep it. */
function notKept(circuit: Circuit, asked: Asked): string | null {
	const { opened, settings } = circuit;
	const own = analysisOf(settings.analysis);
	const analysis = asked.analysis ?? own;
	const held: Record<string, number | string | undefined> = {
		stop: opened.stopTime,
		ac_start: settings.acStart,
		ac_stop: settings.acStop,
		dc_source: settings.dcSource,
		dc_start: settings.dcStart,
		dc_stop: settings.dcStop,
		dc_step: settings.dcStep
	};
	const unit: Record<string, string> = { stop: 's', ac_start: 'Hz', ac_stop: 'Hz' };
	const given = OF_THE_RUN[analysis].filter((field) => asked[field] !== undefined);
	const differs = given.some((field) => {
		const value = asked[field]!;
		if (field === 'dc_source') return value !== held[field];
		// The run has been made, so the values are good ones.
		const read = readQuantity(value, unit[field] ?? '', field, []) ?? readQuantity(value, 'V', field, []) ?? readQuantity(value, 'A', field, []);
		return read !== held[field];
	});
	if (analysis === own && !differs) return null;
	const run = {
		analysis,
		...Object.fromEntries(given.map((field) => [field, typeof asked[field] === 'number' && unit[field] ? writeQuantity(asked[field] as number, unit[field]) : asked[field]]))
	};
	const keep = asked.actions?.length ? 'A link keeps no actions. To keep the rest of this run' : 'To keep this one';
	return `The file holds ${runsAs(circuit)}, and a share link opens that, not this run. ${keep}, call edit_circuit with "changes": ${JSON.stringify({ run })}.`;
}

async function simulateOnce(circuit: Circuit, asked: Asked, shouldStop?: Stop, keep?: Keep): Promise<Answer> {
	switch (asked.analysis ?? analysisOf(circuit.settings.analysis)) {
		case 'ac':
			return simulateAc(circuit, asked);
		case 'noise':
			return simulateNoise(circuit, asked);
		case 'dc':
			return simulateDc(circuit, asked);
		case 'transient':
			return simulateTransient(circuit, asked, shouldStop, keep);
	}
}
