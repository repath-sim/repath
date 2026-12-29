/** One result of a circuit, read from a run of its netlist: what a worst case is searched on. */

import { sumTerms, type Term } from './current';
import { runFrequencySweep, runInSlices, runNoise, type AcTap } from './engine';
import { cornersOf, measure } from './measure';
import { withoutInitialConditions } from './schematic/netlist';
import type { Instance } from './schematic/model';

export const RESULTS = {
	transient: ['average', 'peak_to_peak', 'max', 'min', 'rms', 'frequency'],
	frequency: ['upper_cutoff', 'lower_cutoff', 'gain'],
	noise: ['noise']
} as const;

export type ResultKind = (typeof RESULTS)[keyof typeof RESULTS][number];

/** A signal to read: the net of a voltage, or the terms of a current under its probe's key. */
export interface Signal {
	key: string;
	analog?: string;
	terms?: readonly Term[];
}

export interface Setting {
	kind: ResultKind;
	signal: Signal;
	/** The frequency of a gain. */
	at: number;
	/** Of a run in time. */
	stop: number;
	step: number;
	/** The band of a sweep in frequency or of noise. */
	band: [number, number];
	input?: string;
	taps: readonly AcTap[];
}

/** The step ceiling of a run in time: fine enough for its fastest source. */
export function stepFor(parts: readonly Instance[], stop: number): number {
	const periods = parts
		.filter((part) => (part.kind === 'vsource' || part.kind === 'isource') && part.params.waveform !== 'dc')
		.map((part) => 1 / Number(part.params.frequency))
		.filter((period) => period > 0 && Number.isFinite(period));
	return Math.min(stop / 1000, ...periods.map((period) => period / 50));
}

const POINTS_PER_DECADE = 100;

/** The pieces of a series, end to end. */
function joined(pieces: readonly Float64Array[]): Float64Array {
	const out = new Float64Array(pieces.reduce((length, piece) => length + piece.length, 0));
	let at = 0;
	for (const piece of pieces) {
		out.set(piece, at);
		at += piece.length;
	}
	return out;
}

/**
 * The result in a run of `netlist`, or null where that run has no such figure.
 * A run in time that `halted` cuts short has none.
 */
export async function readResult(
	netlist: unknown,
	setting: Setting,
	halted: () => boolean = () => false
): Promise<number | null> {
	const { kind, signal, band } = setting;
	if (kind === 'noise') {
		const run = await runNoise(withoutInitialConditions(netlist), band[0], band[1], signal.analog!, setting.input);
		// The total is a power.
		return Math.sqrt(run.total);
	}
	if (kind === 'upper_cutoff' || kind === 'lower_cutoff' || kind === 'gain') {
		// A gain is read at its frequency alone, and not off a sweep of the band.
		const [start, stop] = kind === 'gain' ? [setting.at, setting.at * (1 + 1e-6)] : band;
		const run = await runFrequencySweep(withoutInitialConditions(netlist), start, stop, POINTS_PER_DECADE, setting.taps);
		const magnitude = signal.terms
			? run.currents.get(signal.key)?.magnitude
			: run.magnitude[run.unknownNames.indexOf(`v(${signal.analog})`)];
		if (!magnitude) return null;
		const db = magnitude.map((m) => 20 * Math.log10(Math.max(m, 1e-15)));
		if (kind === 'gain') return db[0];
		const { top, corners } = cornersOf(run.frequencies, db);
		const peak = run.frequencies[top];
		if (kind === 'upper_cutoff') return corners.find((f) => f > peak) ?? null;
		return corners.findLast((f) => f < peak) ?? null;
	}
	const times: Float64Array[] = [];
	const values: Float64Array[] = [];
	const ran = await runInSlices(
		netlist,
		setting.stop,
		setting.step,
		[],
		(chunk, run) => {
			const samples = signal.terms
				? sumTerms(signal.terms, run.elementNames, chunk.currents, chunk.time.length)
				: chunk.signalsByIndex[run.unknownNames.indexOf(`v(${signal.analog})`)];
			if (!samples) return;
			times.push(chunk.time);
			values.push(samples);
		},
		halted
	);
	const read = ran ? measure(joined(times), joined(values)) : null;
	if (!read) return null;
	const of = { average: read.mean, peak_to_peak: read.peakToPeak, max: read.max, min: read.min, rms: read.rms, frequency: read.frequency };
	return of[kind];
}
