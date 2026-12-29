/**
 * What each resistor takes, against what it is rated for.
 *
 * A rating is a matter of heat, so what counts is the power averaged over the
 * time a part takes to warm: a pulse much shorter than that is averaged away.
 * A run is short beside a resistor's real time constant, so the average is over
 * what has run, and over the last `WARMING` of it once it is longer than that.
 */

import { leadTerms, type Compiled } from './current';
import { moments } from './meter';
import { unfoldBlocks } from './schematic/blocks';
import { definitionFor, RESISTOR_RATING, type Instance, type Schematic } from './schematic/model';
import { pinKey } from './schematic/nets';

/** Seconds. Shorter than a real quarter watt takes, so that a run can show it. */
export const WARMING = 1;

export interface Rated {
	name: string;
	ohms: number;
	/** Watts. */
	rating: number;
}

/** The resistors of a run: those drawn, those inside blocks too, at the value the netlist has them. */
export function ratedParts(sheet: Schematic, netlist: unknown): Rated[] {
	const components = (netlist as { components?: Array<{ type: string; name: string; resistance?: number }> } | null)?.components ?? [];
	const ohms = new Map(components.flatMap((c) => (c.type === 'resistor' ? [[c.name, c.resistance ?? 0] as const] : [])));
	return unfoldBlocks(sheet).schematic.instances.flatMap((instance) => {
		const value = instance.kind === 'resistor' ? ohms.get(instance.name) : undefined;
		return value === undefined ? [] : [{ name: instance.name, ohms: value, rating: Number(instance.params.rating ?? RESISTOR_RATING) }];
	});
}

/** Parts that turn power into heat, light or motion, or give it. One that only stores it averages to nothing. */
const POWERED = new Set([
	'resistor', 'potentiometer', 'thermistor', 'ldr', 'lamp', 'motor', 'relay', 'diode', 'led', 'npn', 'pnp', 'darlington', 'darlingtonp',
	'nmos', 'pmos', 'regulator', 'vsource', 'isource', 'battery'
]);

interface Samples {
	time: ArrayLike<number>;
	signals: ReadonlyMap<string, ArrayLike<number>>;
	elementNames: readonly string[];
	currents: readonly ArrayLike<number>[];
}

/**
 * The average power into a part from `from` to `to`, by the voltage on each
 * of its pins and the current into it. Null for a part with no such figure.
 */
export function powerInto(
	instance: Instance,
	compiled: Compiled,
	run: Samples,
	from: number,
	to: number
): number | null {
	if (!POWERED.has(instance.kind)) return null;
	const pins = definitionFor(instance).pins.flatMap((pin) => {
		const net = compiled.connectivity.netOfPin.get(pinKey(instance.id, pin.name));
		const name = net === undefined ? undefined : compiled.names.get(net)?.analog;
		if (name === undefined) return [];
		const terms = leadTerms(instance, pin.name, compiled)?.map(({ element, factor }) => ({
			series: run.currents[run.elementNames.indexOf(element)],
			factor
		}));
		return [{ volts: run.signals.get(name), terms }];
	});
	// One pin with no figure of its own takes what the others leave; two cannot be told apart.
	const unread = pins.filter((pin) => !pin.terms?.length);
	if (pins.length < 2 || unread.length > 1 || run.time.length === 0) return null;
	const power = (i: number) => {
		let total = 0;
		let left = 0;
		for (const { volts, terms } of pins) {
			if (!terms?.length) continue;
			const current = terms.reduce((sum, { series, factor }) => sum + factor * (series?.[i] ?? 0), 0);
			left -= current;
			total += current * (volts?.[i] ?? 0);
		}
		return total + left * (unread[0]?.volts?.[i] ?? 0);
	};
	return moments(run.time, power, from, to).mean;
}

/** A resistor whose average is over its rating. */
export interface Overload {
	name: string;
	power: number;
	rating: number;
}

export class Heat {
	private since: number | null = null;
	private last = 0;
	/** Per resistor: its joules while the run is young, then its average in watts. */
	private readonly energy: Float64Array;
	private readonly level: Float64Array;
	private readonly before: Float64Array;
	private readonly at: number[];
	private readonly horizon: number;

	/** `window` is the time the screen shows: a run younger than that is averaged over the whole of it. */
	constructor(
		private readonly parts: readonly Rated[],
		elementNames: readonly string[],
		private readonly window: number
	) {
		const count = parts.length;
		this.energy = new Float64Array(count);
		this.level = new Float64Array(count);
		this.before = new Float64Array(count);
		this.at = parts.map((part) => elementNames.indexOf(part.name));
		this.horizon = Math.max(WARMING, window);
	}

	/** The next samples of the run, in order: each element's current at each instant. */
	add(time: ArrayLike<number>, currents: readonly ArrayLike<number>[]): void {
		for (let i = 0; i < time.length; i++) {
			const t = time[i];
			const first = this.since === null;
			this.since ??= t;
			const step = first ? 0 : t - this.last;
			const age = t - this.since;
			this.last = t;
			for (let k = 0; k < this.parts.length; k++) {
				const current = currents[this.at[k]]?.[i] ?? 0;
				const power = current * current * this.parts[k].ohms;
				const mean = (power + this.before[k]) / 2;
				this.before[k] = power;
				if (step <= 0) continue;
				if (age <= this.horizon) {
					this.energy[k] += mean * step;
					this.level[k] = this.energy[k] / Math.max(age, this.window);
				} else this.level[k] += (mean - this.level[k]) * -Math.expm1(-step / this.horizon);
			}
		}
	}

	/** The average of a resistor by name, in watts, or null where it is not one of them. */
	of(name: string): number | null {
		const k = this.parts.findIndex((part) => part.name === name);
		return k < 0 ? null : this.level[k];
	}

	over(): Overload[] {
		return this.parts.flatMap((part, k) =>
			// A part at its rating, to the last digit, has not passed it.
			this.level[k] > part.rating * 1.001 ? [{ name: part.name, power: this.level[k], rating: part.rating }] : []
		);
	}
}
