/** Sweeps in frequency: the gain and phase of each signal, its peak and its corners. */

import { acTap } from '$lib/current';
import { readBand } from './band';
import { runFrequencySweep, type FrequencyRun } from '$lib/engine';
import { cornersOf, valueAt } from '$lib/measure';
import { unfoldBlocks } from '$lib/schematic/blocks';
import { drivesSweep } from '$lib/schematic/instruments';
import { withoutInitialConditions } from '$lib/schematic/netlist';
import type { Circuit } from './circuit';
import { refuse, Refusal, type Fault } from './faults';
import { held, type Held } from './limits';
import { readWanted, type Asked } from './question';
import { LOGIC_UNREAD, failed, mustCompile, readSignals, round, type Signal } from './signals';

/** Points to a decade: enough for a corner to be read to a fraction of a percent. */
const PER_DECADE = 100;

export interface AcReading {
	/** Of a current, `gain_db` is re 1 A. */
	unit: 'V' | 'A';
	peak: { frequency_hz: number; gain_db: number };
	/** Where the gain is 3 dB below its peak. */
	corners_hz: number[];
	at?: Array<{ frequency_hz: number; gain_db: number; phase_deg: number }>;
}

export interface AcAnswer {
	analysis: 'ac';
	from_hz: number;
	to_hz: number;
	signals: Record<string, AcReading>;
	/** Set when some logic has no resting state: what that leaves out. */
	unread?: string;
}

/** Sweep the circuit in frequency. */
export async function simulateAc(circuit: Circuit, asked: Asked): Promise<Held<AcAnswer>> {
	mustCompile(circuit);
	const faults: Fault[] = [];
	const [start, stop] = readBand(circuit, asked, faults);
	const wanted = readWanted(circuit, asked, 'ac', { unit: 'Hz', ends: [start, stop] }, faults);
	const sources = circuit.parts.filter((part) => part.kind === 'vsource' || part.kind === 'isource');
	if (!unfoldBlocks(circuit.opened.schematic).schematic.instances.some(drivesSweep)) {
		faults.push({
			code: 'no_ac_source',
			message:
				sources.length > 0
					? `No source drives the sweep. Set the parameter ac of ${sources.map((part) => part.name).join(' or ')} to 1.`
					: 'No source drives the sweep. Add a vsource with the parameter ac at 1.'
		});
	}
	if (faults.length > 0) throw new Refusal(faults);
	const signals = readSignals(circuit, wanted.signals);
	const odd = signals.find((signal) => signal.kind === 'logic');
	if (odd) {
		refuse({ code: 'unknown_signal', at: wanted.signals.get(odd.text) ?? 'signals', message: `An ac sweep reads voltages and currents, not ${odd.text}.` });
	}
	const taps = signals.flatMap((signal) => {
		if (signal.kind !== 'current') return [];
		const tap = acTap(signal.leads, signal.terms, circuit.opened.schematic, circuit.compiled);
		if (tap) return [{ key: signal.text, ...tap }];
		return refuse({
			code: 'unknown_signal',
			at: wanted.signals.get(signal.text) ?? 'signals',
			message: `An ac sweep has no figure for ${signal.text}: the part has another pin on the same net.`
		});
	});

	// A charge a part starts with belongs to a run in time, as in the app.
	const netlist = withoutInitialConditions(circuit.compiled.netlist);
	const sweep = (from: number, to: number) =>
		runFrequencySweep(netlist, from, to, PER_DECADE, taps).catch((cause) => failed(circuit, cause));
	const run = await sweep(start, stop);
	const { frequencies } = run;
	// Read at its own frequency and not between points of the sweep, which
	// lose the top of a sharp resonance.
	const spots: FrequencyRun[] = [];
	for (const f of wanted.at) spots.push(await sweep(f, f * (1 + 1e-6)));
	const logs = frequencies.map((f) => Math.log10(f));
	const readings: Record<string, AcReading> = {};
	for (const signal of signals) {
		if (signal.kind === 'logic') continue;
		const read = phasorOf(run, signal);
		if (!read) {
			return refuse({ code: 'unknown_signal', at: wanted.signals.get(signal.text) ?? 'signals', message: `An ac sweep has no figure for ${signal.text}.` });
		}
		const { magnitude, phase } = read;
		const decibels = (m: number) => 20 * Math.log10(Math.max(m, 1e-15));
		const db = magnitude.map(decibels);
		const { top, corners } = cornersOf(frequencies, db);
		readings[signal.text] = {
			unit: signal.kind === 'current' ? 'A' : 'V',
			peak: { frequency_hz: round(frequencies[top]), gain_db: round(db[top]) },
			corners_hz: corners.slice(0, 10).map(round),
			...(wanted.at.length > 0
				? {
						at: wanted.at.map((f, i) => {
							const spot = phasorOf(spots[i], signal)!;
							// The turns it has made by there are the sweep's to say.
							const turns = Math.round((valueAt(logs, phase, Math.log10(f)) - spot.phase[0]) / 360);
							return { frequency_hz: f, gain_db: round(decibels(spot.magnitude[0])), phase_deg: round(spot.phase[0] + 360 * turns) };
						})
					}
				: {})
		};
	}
	const unread = run.logicUnread ? { unread: LOGIC_UNREAD } : {};
	return held<AcAnswer>({ analysis: 'ac', from_hz: start, to_hz: stop, signals: readings, ...unread }, wanted.limits);
}

interface Phasor {
	magnitude: Float64Array;
	phase: Float64Array;
}

/** A voltage or a current in a sweep, or null for a current it did not tap. */
function phasorOf(run: FrequencyRun, signal: Exclude<Signal, { kind: 'logic' }>): Phasor | null {
	if (signal.kind === 'current') return run.currents.get(signal.text) ?? null;
	const node = (name: string) => {
		const i = run.unknownNames.indexOf(`v(${name})`);
		const zero = new Float64Array(run.frequencies.length);
		return i < 0 ? { magnitude: zero, phase: zero } : { magnitude: run.magnitude[i], phase: run.phase[i] };
	};
	const plus = node(signal.plus);
	return signal.minus === null ? plus : difference(plus, node(signal.minus));
}

function difference(a: Phasor, b: Phasor): Phasor {
	const magnitude = new Float64Array(a.magnitude.length);
	const phase = new Float64Array(a.magnitude.length);
	const turn = Math.PI / 180;
	for (let i = 0; i < magnitude.length; i++) {
		const re = a.magnitude[i] * Math.cos(a.phase[i] * turn) - b.magnitude[i] * Math.cos(b.phase[i] * turn);
		const im = a.magnitude[i] * Math.sin(a.phase[i] * turn) - b.magnitude[i] * Math.sin(b.phase[i] * turn);
		magnitude[i] = Math.hypot(re, im);
		phase[i] = Math.atan2(im, re) / turn;
		// Continuous, as the engine's own is, or halfway between −179° and 179° reads 0°.
		if (i > 0) phase[i] -= 360 * Math.round((phase[i] - phase[i - 1]) / 360);
	}
	return { magnitude, phase };
}
