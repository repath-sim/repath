/**
 * The curve tracer: the family of curves of what is on its leads, as DC sweeps
 * of the voltage it puts on C, one for each step of what it puts on B.
 *
 * Its range is a Peak Atlas DCA Pro's (DCA75 User Guide, Rev 1.2, April 2013,
 * "Curve Tracing"): 12 V and about 12 mA, through 700 Ω that limit the current.
 *
 * In a run it is three open leads. A trace is a circuit of its own: the same
 * netlist with the tracer's sources added.
 */

import { runDcSweep } from './engine';
import { later } from './i18n';
import { lone, withoutInitialConditions, type CompileResult } from './schematic/netlist';
import type { Instance } from './schematic/model';
import { pinKey } from './schematic/nets';
import { TRACER_BASE_AMPS, TRACER_CURVES, TRACER_VOLTS } from './schematic/instruments';

/** Between its voltage source and C. */
export const TRACER_OHMS = 700;
/** Points of each curve: a tenth of a volt apart over the whole range. */
export const TRACER_POINTS = 121;

export type TracedDevice = 'npn' | 'pnp' | 'nfet' | 'pfet' | 'diode';

export interface Curve {
	/** What B is at: a current into it in amperes, or a voltage from E in volts. Zero for a diode. */
	step: number;
	/** The voltage from C to E at each point. */
	v: number[];
	/** The current into C at each point. */
	i: number[];
}

export interface Family {
	device: TracedDevice;
	curves: Curve[];
	/** The current gain of a transistor, and where it was read: it moves with the collector current. */
	gain: { value: number; current: number; at: number } | null;
}

export type Traced = Family | { refused: string };

const within = (value: unknown, fallback: number, least: number, most: number): number => {
	const read = Number(value ?? fallback);
	return Number.isFinite(read) ? Math.min(Math.max(read, least), most) : fallback;
};

export function tracerSettings(params: Instance['params']) {
	const asked = String(params.device ?? 'npn');
	const device: TracedDevice = asked === 'pnp' || asked === 'nfet' || asked === 'pfet' || asked === 'diode' ? asked : 'npn';
	const current = device === 'npn' || device === 'pnp';
	/** A PNP and a P-channel part are swept the other way round. */
	const sign = device === 'pnp' || device === 'pfet' ? -1 : 1;
	const volts = within(params.volts, 10, 0.5, TRACER_VOLTS);
	const count = device === 'diode' ? 1 : Math.round(within(params.curves, 5, 1, TRACER_CURVES));
	const baseStep = within(params.base_step, 20e-6, 1e-7, TRACER_BASE_AMPS);
	const gateStart = within(params.gate_start, 2, -10, 10);
	const gateStep = within(params.gate_step, 0.5, 0.05, 5);
	// A base starts at one step: at none there is nothing to draw but a flat line.
	const steps = Array.from({ length: count }, (_, k) => sign * (device === 'diode' ? 0 : current ? (k + 1) * baseStep : gateStart + k * gateStep));
	return { device, sign, volts, steps, current };
}

/** Why there is nothing to trace, or null. */
function refusal(compiled: CompileResult, instance: Instance): string | null {
	const open = (pin: string) => lone(compiled.connectivity, instance, pin);
	if (open('C') || open('E')) return later('Connect C and E to the part.');
	if (tracerSettings(instance.params).device !== 'diode' && open('B')) return later('Connect B to the part.');
	return null;
}

/** Trace what `instance` has on its leads. */
export async function traceCurves(compiled: CompileResult, instance: Instance): Promise<Traced> {
	const refused = refusal(compiled, instance);
	if (refused !== null) return { refused };
	if (!compiled.netlist) return { refused: later('The circuit has errors.') };
	const { device, sign, volts, steps, current } = tracerSettings(instance.params);
	const node = (pin: string): string => {
		const net = compiled.connectivity.netOfPin.get(pinKey(instance.id, pin));
		return (net !== undefined && compiled.names.get(net)?.analog) || 'gnd';
	};
	const [c, b, e] = [node('C'), node('B'), node('E')];
	const sweep = `${instance.name}:v`;
	const fed = `${instance.name}:t`;
	const dc = (value: number) => ({ waveform: { type: 'dc', value }, ac_magnitude: 0, ac_phase: 0 });
	const netlist = withoutInitialConditions(compiled.netlist) as { components: unknown[] };
	const values = Array.from({ length: TRACER_POINTS }, (_, k) => (sign * volts * k) / (TRACER_POINTS - 1));

	const curves: Curve[] = [];
	for (const step of steps) {
		const added: unknown[] = [
			{ type: 'voltage_source', name: sweep, plus: fed, minus: e, ...dc(0) },
			{ type: 'resistor', name: `${instance.name}:r`, a: fed, b: c, resistance: TRACER_OHMS }
		];
		if (device !== 'diode') {
			added.push(
				current
					? // The engine's current runs through the source from `plus` to `minus`: this one feeds B.
						{ type: 'current_source', name: `${instance.name}:b`, plus: e, minus: b, ...dc(step) }
					: { type: 'voltage_source', name: `${instance.name}:b`, plus: b, minus: e, ...dc(step) }
			);
		}
		const run = await runDcSweep({ ...netlist, components: [...netlist.components, ...added] }, sweep, values);
		const volt = (name: string) => (name === 'gnd' ? null : run.signals[run.unknownNames.indexOf(`v(${name})`)]);
		const [high, low] = [volt(c), volt(e)];
		const v = values.map((_, k) => (high?.[k] ?? 0) - (low?.[k] ?? 0));
		// By the drop across the resistor, whose two ends are the source's figure and C.
		curves.push({ step, v, i: values.map((value, k) => (value - v[k]) / TRACER_OHMS) });
	}

	// From the smallest base current, whose curve the resistor bends least.
	const last = TRACER_POINTS - 1;
	const [first] = curves;
	const gain = current && Math.abs(first.v[last]) > 1 ? { value: first.i[last] / first.step, current: first.i[last], at: first.v[last] } : null;
	return { device, curves, gain };
}
