/** Noise analysis: each signal's noise over a band, and which parts make it. */

import { runNoise } from '$lib/engine';
import { valueAt } from '$lib/measure';
import { noiseInputs, noiseShares, noiseSource, type NoiseKind, type NoiseRun } from '$lib/noise';
import { withoutInitialConditions } from '$lib/schematic/netlist';
import type { Circuit } from './circuit';
import { readBand } from './band';
import { choices, refuse, Refusal, type Fault } from './faults';
import { held, type Held } from './limits';
import { readWanted, type Asked } from './question';
import { failed, LOGIC_UNREAD, mustCompile, readSignals, round } from './signals';

/** Parts listed for each signal, the largest first. */
const PARTS = 8;

export interface NoiseReading {
	unit: 'V';
	/** Volts rms of noise at the signal over the band. */
	rms: number;
	/** The same referred to the input source, in its own unit. */
	input_rms?: number;
	/** Shares of the noise power at the signal. */
	parts: Array<{ part: string; kind: NoiseKind; share: number }>;
	at?: Array<{ frequency_hz: number; density: number; input_density?: number }>;
}

export interface NoiseAnswer {
	analysis: 'noise';
	from_hz: number;
	to_hz: number;
	/** The source the noise is referred to, and what it is in. */
	input?: string;
	input_unit?: 'V' | 'A';
	signals: Record<string, NoiseReading>;
	/** Set when some logic has no resting state: what that leaves out. */
	unread?: string;
}

/** Work out the noise of a circuit over a band. */
export async function simulateNoise(circuit: Circuit, asked: Asked): Promise<Held<NoiseAnswer>> {
	mustCompile(circuit);
	const faults: Fault[] = [];
	const [start, stop] = readBand(circuit, asked, faults);
	const wanted = readWanted(circuit, asked, 'noise', { unit: 'Hz', ends: [start, stop] }, faults);
	const sources = noiseInputs(circuit.opened.schematic, circuit.compiled.netlist);
	const names = sources.map((source) => source.name);
	if (asked.noise_input !== undefined && !names.includes(asked.noise_input)) {
		faults.push({
			code: 'unknown_part',
			at: 'noise_input',
			message: `There is no source ${asked.noise_input}.`,
			...choices(asked.noise_input, names)
		});
	}
	if (faults.length > 0) throw new Refusal(faults);
	const input = noiseSource(circuit.opened.schematic, sources, asked.noise_input ?? circuit.settings.noiseInput);
	const signals = readSignals(circuit, wanted.signals);

	const netlist = withoutInitialConditions(circuit.compiled.netlist);
	const readings: Record<string, NoiseReading> = {};
	let unread = false;
	for (const signal of signals) {
		if (signal.kind !== 'voltage') {
			return refuse({
				code: 'unknown_signal',
				at: wanted.signals.get(signal.text) ?? 'signals',
				message: `A noise analysis reads voltages, not ${signal.text}.`
			});
		}
		const run = await runNoise(netlist, start, stop, signal.plus, input?.name, undefined, signal.minus ?? undefined).catch(
			(cause) => failed(circuit, cause)
		);
		unread ||= run.logicUnread;
		readings[signal.text] = read(run, wanted.at);
	}
	return held<NoiseAnswer>(
		{
			analysis: 'noise',
			from_hz: start,
			to_hz: stop,
			...(input ? { input: input.name, input_unit: input.unit } : {}),
			signals: readings,
			...(unread ? { unread: LOGIC_UNREAD } : {})
		},
		wanted.limits
	);
}

function read(run: NoiseRun, at: number[]): NoiseReading {
	const logs = run.frequencies.map((f) => Math.log10(f));
	const density = run.output.map(Math.sqrt);
	const referred = run.input.map(Math.sqrt);
	const value = (series: Float64Array, hz: number) => round(valueAt(logs, series, Math.log10(hz)));
	return {
		unit: 'V',
		rms: round(Math.sqrt(run.total)),
		...(run.inputTotal !== null ? { input_rms: round(Math.sqrt(run.inputTotal)) } : {}),
		parts: noiseShares(run)
			.slice(0, PARTS)
			.map(({ part, kind, share }) => ({ part, kind, share: round(share) })),
		...(at.length > 0
			? {
					at: at.map((hz) => {
						const input = referred.length > 0 ? value(referred, hz) : undefined;
						return {
							frequency_hz: hz,
							density: value(density, hz),
							...(input !== undefined && Number.isFinite(input) ? { input_density: input } : {})
						};
					})
				}
			: {})
	};
}
