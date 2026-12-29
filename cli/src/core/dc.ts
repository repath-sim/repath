/** DC sweeps: one source walked through a range, and where every signal settles at each value of it. */

import { sumTerms } from '$lib/current';
import { dcSweepValues, sweepSources, sweptRail, type SweepSource } from '$lib/dc-sweep';
import { runDcSweep } from '$lib/engine';
import { valueAt } from '$lib/measure';
import { TRACER_KIND } from '$lib/schematic/instruments';
import type { Instance } from '$lib/schematic/model';
import { withoutInitialConditions } from '$lib/schematic/netlist';
import { traceCurves, tracerSettings } from '$lib/tracer';
import type { Circuit } from './circuit';
import { choices, refuse, Refusal, type Fault } from './faults';
import { held, mustFit, type Held } from './limits';
import { quantity, readWanted, type Asked } from './question';
import { failed, mustCompile, readSignals, round, ZERO } from './signals';

/** Steps of a sweep when nobody says: a curve read to half a percent of its width. */
const STEPS = 200;

export interface DcReading {
	unit: 'V' | 'A';
	min: number;
	max: number;
	/** Where it changes fastest, and by how much for each volt or ampere of the source. */
	steepest?: { input: number; slope: number };
	at?: Array<{ input: number; value: number }>;
}

export interface DcAnswer {
	analysis: 'dc';
	dc_source: string;
	/** What the source is in, and so what every `input` is. */
	input_unit: 'V' | 'A';
	from: number;
	to: number;
	signals: Record<string, DcReading>;
	/** A curve tracer's family: the current into C at six voltages from C to E, for each step of B. */
	curves?: Array<{ step: number; unit: 'A' | 'V'; at: Array<{ v: number; i: number }> }>;
	hfe?: number;
	/** The current into C and the voltage from C to E that hFE was read at. */
	hfe_at?: { v: number; i: number };
}

/** Walk a source of the circuit through a range. */
export async function simulateDc(circuit: Circuit, asked: Asked): Promise<Held<DcAnswer>> {
	mustCompile(circuit);
	const { settings } = circuit;
	const tracer = tracerOf(circuit, asked.dc_source);
	if (tracer) return traced(circuit, asked, tracer);
	const source = sourceOf(circuit, asked.dc_source);
	const faults: Fault[] = [];
	const start = quantity(asked, 'dc_start', source.unit, faults) ?? settings.dcStart;
	const stop = quantity(asked, 'dc_stop', source.unit, faults) ?? settings.dcStop;
	// The file's own step goes with its own range.
	const ranged = asked.dc_start !== undefined || asked.dc_stop !== undefined;
	const step = quantity(asked, 'dc_step', source.unit, faults) ?? (ranged ? (stop - start) / STEPS : settings.dcStep);
	const plan = dcSweepValues(start, stop, step);
	if ('error' in plan) faults.push({ code: 'out_of_range', at: 'dc_step', message: plan.error });
	const wanted = readWanted(circuit, asked, 'dc', { unit: source.unit, ends: [start, stop] }, faults);
	if (faults.length > 0 || 'error' in plan) throw new Refusal(faults);
	const signals = readSignals(circuit, wanted.signals);
	const logic = signals.find((signal) => signal.kind === 'logic');
	if (logic) {
		refuse({
			code: 'unknown_signal',
			at: wanted.signals.get(logic.text) ?? 'signals',
			message: `A dc sweep reads voltages and currents, and ${logic.text} is a logic level.`
		});
	}

	mustFit(wanted.limits, signals);

	// A charge a part starts with belongs to a run in time, as in the app.
	const netlist = withoutInitialConditions(circuit.compiled.netlist);
	const run = await runDcSweep(netlist, source.name, plan.values).catch((cause) => failed(circuit, cause));
	// Upwards, whichever way it was walked: a reading between two points looks for its place in order.
	const along = (samples: Float64Array) => (stop < start ? samples.slice().reverse() : samples);
	const inputs = along(run.values);
	const node = (name: string) =>
		name === ZERO ? new Float64Array(inputs.length) : along(run.signals[run.unknownNames.indexOf(`v(${name})`)]);

	const readings: Record<string, DcReading> = {};
	for (const signal of signals) {
		if (signal.kind === 'logic') continue;
		const minus = signal.kind === 'voltage' && signal.minus !== null ? node(signal.minus) : null;
		const plus =
			signal.kind === 'current'
				? along(sumTerms(signal.terms, run.elementNames, run.currents, inputs.length))
				: node(signal.plus);
		const samples = minus ? plus.map((v, i) => v - minus[i]) : plus;
		const steepest = steepestOf(inputs, samples);
		readings[signal.text] = {
			unit: signal.kind === 'current' ? 'A' : 'V',
			min: round(samples.reduce((a, b) => Math.min(a, b))),
			max: round(samples.reduce((a, b) => Math.max(a, b))),
			...(steepest ? { steepest } : {}),
			...(wanted.at.length > 0 ? { at: wanted.at.map((input) => ({ input, value: round(valueAt(inputs, samples, input)) })) } : {})
		};
	}
	return held<DcAnswer>(
		{ analysis: 'dc', dc_source: source.name, input_unit: source.unit, from: start, to: stop, signals: readings },
		wanted.limits
	);
}

/** The curve tracer to trace: the one named, or the only one where there is no source to walk. */
function tracerOf({ opened: { schematic }, compiled }: Circuit, named: string | undefined): Instance | null {
	const tracers = schematic.instances.filter(({ kind }) => kind === TRACER_KIND);
	if (named !== undefined) return tracers.find(({ name }) => name === named) ?? null;
	return tracers.length === 1 && sweepSources(schematic, compiled.netlist).length === 0 ? tracers[0] : null;
}

async function traced(circuit: Circuit, asked: Asked, tracer: Instance): Promise<Held<DcAnswer>> {
	if (asked.limits?.length || asked.worst_case) refuse({ code: 'not_here', at: 'limits', message: 'A curve tracer takes no limits.' });
	const family = await traceCurves(circuit.compiled, tracer).catch((cause) => failed(circuit, cause));
	if ('refused' in family) return refuse({ code: 'not_connected', at: `parts.${tracer.name}`, message: family.refused });
	const unit = family.device === 'npn' || family.device === 'pnp' ? 'A' : 'V';
	const { v } = family.curves[0];
	const fifths = [0, 1, 2, 3, 4, 5].map((k) => (k * (v.length - 1)) / 5);
	return {
		analysis: 'dc',
		dc_source: tracer.name,
		input_unit: 'V',
		from: 0,
		to: tracerSettings(tracer.params).sign * tracerSettings(tracer.params).volts,
		signals: {},
		curves: family.curves.map((curve) => ({ step: round(curve.step), unit, at: fifths.map((k) => ({ v: round(curve.v[k]), i: round(curve.i[k]) })) })),
		...(family.gain ? { hfe: round(family.gain.value), hfe_at: { v: round(family.gain.at), i: round(family.gain.current) } } : {})
	};
}

/** The source to walk: the one named, the one the file sweeps, or the only one there is. */
function sourceOf({ opened: { schematic }, compiled, settings }: Circuit, named: string | undefined): SweepSource {
	const sources = sweepSources(schematic, compiled.netlist);
	const names = sources.map(({ name }) => name);
	if (sources.length === 0) {
		refuse({ code: 'no_source', message: 'There is no source to sweep. Add a vsource, an isource or a battery.' });
	}
	const wanted = named ?? (names.includes(settings.dcSource) || sources.length > 1 ? settings.dcSource : names[0]);
	if (wanted === '') refuse({ code: 'missing_field', at: 'dc_source', message: 'There is more than one source. Say which to sweep.', valid: names });
	// A supply drawn twice on one rail is one source, by the name of the first.
	const rail = sweptRail(schematic, sources, wanted);
	return (
		sources.find(({ name }) => name === rail) ??
		refuse({ code: 'unknown_part', at: 'dc_source', message: `${wanted} is not a source that can be swept.`, ...choices(wanted, names) })
	);
}

function steepestOf(inputs: Float64Array, samples: Float64Array): DcReading['steepest'] {
	let best = 0;
	let where = 0;
	for (let i = 1; i < inputs.length; i++) {
		const slope = (samples[i] - samples[i - 1]) / (inputs[i] - inputs[i - 1]);
		if (Math.abs(slope) <= Math.abs(best)) continue;
		best = slope;
		where = (inputs[i] + inputs[i - 1]) / 2;
	}
	return Math.abs(best) > 1e-12 ? { input: round(where), slope: round(best) } : undefined;
}
