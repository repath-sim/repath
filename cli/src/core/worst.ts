/** Limits held at the worst the tolerances of the parts allow, not at nominal values alone. */

import { tolerancedParts } from '$lib/schematic/netlist';
import { knobsOf, searchWorstCase, spreadNetlist, valueAtTolerance, type Range, type Values } from '$lib/worst-case';
import { hearing, type Circuit } from './circuit';
import { Refusal } from './faults';
import { excess, valuesOf, type Limit, type Verdict, type WorstCase } from './limits';
import { readWanted, type Asked } from './question';
import { round } from './signals';
import type { Answer } from './simulate';
import type { Stop } from './transient';

type Run = (circuit: Circuit, asked: Asked, shouldStop?: Stop) => Promise<Answer>;

export async function simulateWorstCase(circuit: Circuit, asked: Asked, run: Run, shouldStop: Stop = () => null): Promise<Answer> {
	// From the marked values, whatever sample the file is set to.
	const settings = { ...circuit.settings, sample: 0 };
	// In the document too: an action compiles the circuit again from it.
	const document = { ...circuit.document, settings: { ...circuit.document.settings, sample: 0 } };
	const marked: Circuit = { ...circuit, document, settings, compiled: hearing({ ...circuit, settings }, new Set()) };
	const answer = await run(marked, asked, shouldStop);
	const limits = answer.limits;
	if (!limits) return answer;

	const parts = tolerancedParts(marked.opened.schematic);
	const knobs = knobsOf(parts);
	// The same limits, read the same way, to name what each result is about.
	// Their places were held to the axis already.
	const unit = answer.analysis === 'transient' ? 's' : answer.analysis === 'dc' ? (answer.input_unit as 'V' | 'A') : 'Hz';
	const held = readWanted(marked, asked, answer.analysis, { unit, ends: [-Infinity, Infinity] }, []).limits;
	const ranged = held.flatMap((limit, i) => (limit.is === undefined ? [{ limit, i }] : []));
	// Of several corners, the one the nominal run was judged by, followed from run to run.
	const near = ranged.map(({ i }) => Number(limits.results[i].value));
	const valuesIn = (found: Answer): Values =>
		ranged.flatMap(({ limit }, n) => bothEnds(limit, found, near[n]));

	const search = await searchWorstCase(
		knobs.length,
		ranged.map((_, n) => ({ low: 2 * n, high: 2 * n + 1 })),
		async (at) => {
			const netlist = (from: unknown) => spreadNetlist(from, knobs, at);
			const moved: Circuit = { ...marked, adjust: netlist, compiled: { ...marked.compiled, netlist: netlist(marked.compiled.netlist) } };
			try {
				const found = await run(moved, asked, shouldStop);
				return 'partial' in found && found.partial ? null : valuesIn(found);
			} catch (cause) {
				if (cause instanceof Refusal) return null;
				throw cause;
			}
		},
		() => shouldStop() !== null
	);

	const results: Verdict[] = limits.results.map((verdict) => ({ ...verdict }));
	ranged.forEach(({ limit, i }, n) => {
		const range = search.ranges[n];
		const verdict = results[i];
		if (!range) {
			if (!verdict.passed) return;
			verdict.passed = false;
			verdict.reason = search.stopped ? 'The time ran out before the worst case. Allow more with timeout_s.' : 'It was not measured.';
			return;
		}
		const worst = written(range);
		verdict.worst_case = worst;
		if (excess(limit, worst.min) > 0 || excess(limit, worst.max) > 0) verdict.passed = false;
		if (range.missing) {
			verdict.passed = false;
			verdict.reason = 'Some values within tolerance give no figure, or did not run to the end.';
		}
	});

	function written(range: Range): WorstCase {
		return {
			min: round(range.min.value),
			max: round(range.max.value),
			parts: knobs
				.flatMap((knob, k) =>
					knob.map((part) => ({
						part: part.name,
						share: Math.round(range.effects[k].share * 1000) / 1000,
						at_min: round(valueAtTolerance(part, range.min.at[k])),
						at_max: round(valueAtTolerance(part, range.max.at[k])),
						...(part.set ? { set: Number(part.set.split(/[ .]/).at(-1)) } : {}),
						...(range.effects[k].turns || range.effects[k].depends ? { not_one_way: true as const } : {})
					}))
				)
				.sort((a, b) => b.share - a.share)
		};
	}

	return { ...answer, limits: { passed: limits.passed && results.every(({ passed }) => passed), results } };
}

/** What a limit takes lowest and highest: the same figure, or for a level all through a run, its two ends. */
function bothEnds(limit: Limit, answer: Answer, near: number): Values {
	const found = valuesOf(limit, answer);
	if (typeof found === 'string') return [null, null];
	const numbers = found.map(Number);
	if (limit.measure === 'corner_hz') {
		const distance = (f: number) => Math.abs(Math.log(f / near));
		const closest = numbers.reduce((best, f) => (distance(f) < distance(best) ? f : best));
		return [closest, closest];
	}
	return [numbers[0], numbers.at(-1)!];
}
