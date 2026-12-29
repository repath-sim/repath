/**
 * What a noise analysis is asked and what it answers, apart from the engine
 * that works it out.
 */
import { sweepSources, type SweepSource } from './dc-sweep';
import { unfoldBlocks } from './schematic/blocks';
import { drivesSweep, GENERATOR_KIND } from './schematic/instruments';
import type { Schematic } from './schematic/model';

export type NoiseKind = 'thermal' | 'shot' | 'flicker' | 'voltage' | 'current';

/** One element's noise of one kind over the band, in V² at the output. */
export interface NoiseContribution {
	element: string;
	kind: NoiseKind;
	power: number;
}

export interface NoiseRun {
	/** Finer than the sweep asked for around a peak. */
	frequencies: Float64Array;
	/** V²/Hz at the output. */
	output: Float64Array;
	/** V²/Hz or A²/Hz at the input; empty without one, infinite where nothing gets through. */
	input: Float64Array;
	/** V² over the band. */
	total: number;
	/** V² or A² over the band, referred to the input. */
	inputTotal: number | null;
	/** Largest first; they add up to `total`. */
	contributions: NoiseContribution[];
	/** As a frequency run's. */
	logicUnread: boolean;
}

/** What noise can be referred back to: what a DC sweep turns, and a signal generator. */
export function noiseInputs(schematic: Schematic, netlist: unknown): SweepSource[] {
	const generators = unfoldBlocks(schematic).schematic.instances.filter((i) => i.kind === GENERATOR_KIND);
	return [...sweepSources(schematic, netlist), ...generators.map((i): SweepSource => ({ name: i.name, unit: 'V' }))];
}

/**
 * The source noise is referred back to: the one asked for while it is there,
 * or else the one that drives a frequency sweep, or else one that carries a
 * signal, and only then a supply.
 */
export function noiseSource(schematic: Schematic, sources: SweepSource[], wanted: string): SweepSource | null {
	const { instances } = unfoldBlocks(schematic).schematic;
	const rank = (source: SweepSource): number => {
		if (source.name === wanted) return 0;
		const part = instances.find((i) => i.name === source.name);
		if (part && drivesSweep(part)) return 1;
		if (part && (part.kind === 'vsource' || part.kind === 'isource')) {
			return String(part.params.waveform ?? 'dc') === 'dc' ? 3 : 2;
		}
		return 4;
	};
	return [...sources].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** A part's noise of one kind, as a share of the total. */
export interface NoiseShare {
	part: string;
	kind: NoiseKind;
	share: number;
}

/**
 * The contributions by the part on the drawing: the elements a part is built
 * of, named `U1:amp` and the like, count as the part.
 */
export function noiseShares(run: Pick<NoiseRun, 'contributions' | 'total'>): NoiseShare[] {
	const shares = new Map<string, NoiseShare>();
	for (const { element, kind, power } of run.contributions) {
		const part = element.split(/[:#]/)[0];
		const key = `${part} ${kind}`;
		const found = shares.get(key) ?? { part, kind, share: 0 };
		found.share += run.total > 0 ? power / run.total : 0;
		shares.set(key, found);
	}
	return [...shares.values()].sort((a, b) => b.share - a.share);
}

/** The nets a noise analysis measures: every one with a voltage on the scope, once. */
export function noiseNets(probes: readonly { analog?: string }[]): string[] {
	return [...new Set(probes.map((p) => p.analog).filter((n): n is string => !!n && n !== 'gnd'))];
}
