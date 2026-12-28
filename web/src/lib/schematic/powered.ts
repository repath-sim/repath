/**
 * Whether a source can drive current through a meter's V and COM jacks, which
 * an ohms reading cannot bear. Asked of the drawing: a source counts when it
 * and the meter are on one loop, so a part with one leg lifted reads as a part
 * with no power, whatever else the board is doing.
 */

import { GENERATOR_KIND, METER_KIND, SUPPLY_KIND, SUPPLY_LEGS, generatorSettings, meterMode, supplySettings } from './instruments';
import { chipOf, definitionFor, type Instance, type Schematic } from './model';
import { pinKey, type Connectivity } from './nets';

interface Edge {
	a: number;
	b: number;
	source: boolean;
}

const GROUND = -1;

export function powered(schematic: Schematic, connectivity: Connectivity, meter: Instance): boolean {
	const node = (instance: Instance, pin: string): number | undefined => {
		const net = connectivity.netOfPin.get(pinKey(instance.id, pin));
		return net === undefined ? undefined : connectivity.nets[net].isGround ? GROUND : net;
	};

	const edges: Edge[] = [];
	const join = (a: number | undefined, b: number | undefined, source: boolean) => {
		if (a !== undefined && b !== undefined && a !== b) edges.push({ a, b, source });
	};

	for (const instance of schematic.instances) {
		const { kind, params } = instance;
		const pins = definitionFor(instance).pins;
		const at = (pin: string) => node(instance, pin);
		if (kind === METER_KIND) {
			const mode = meterMode(params.mode);
			if (instance !== meter) join(at('V'), at('COM'), mode === 'ohm' || mode === 'cont');
			join(at('A'), at('COM'), false);
			continue;
		}
		if (kind === 'supply') {
			join(at('v'), GROUND, Number(params.voltage) !== 0);
			continue;
		}
		if (kind === 'vsource' || kind === 'isource') {
			join(at('plus'), at('minus'), (params.waveform ?? 'dc') !== 'dc' || Number(params.value) !== 0);
			continue;
		}
		if (kind === SUPPLY_KIND) {
			supplySettings(params).forEach(({ voltage, limit, on }, i) => {
				const [plus, minus] = SUPPLY_LEGS[i];
				join(at(plus), at(minus), on && voltage !== 0 && limit !== 0);
			});
			continue;
		}
		if (kind === GENERATOR_KIND) {
			const { amplitude, offset } = generatorSettings(params);
			join(at('OUT'), at('GND'), amplitude !== 0 || offset !== 0);
			continue;
		}
		// A board on USB feeds its own pins, and a logic source drives its own.
		const chip = chipOf(kind);
		const feeds = Boolean(chip?.power?.rails) || (!chip && pins.some((p) => p.domain === 'digital' && p.direction === 'out'));
		if (feeds) for (const pin of pins) join(at(pin.name), GROUND, true);
		const source = kind === 'battery' || kind === 'cccs' || kind === 'ccvs';
		for (let i = 0; i < pins.length; i++) {
			for (let j = i + 1; j < pins.length; j++) join(at(pins[i].name), at(pins[j].name), source);
		}
	}

	const v = node(meter, 'V');
	const com = node(meter, 'COM');
	if (v === undefined || com === undefined || v === com) return false;
	return sharesLoop(edges, v, com);
}

/**
 * Whether a source edge lies in the same biconnected block as an edge from `a`
 * to `b`: that is, on one simple loop with it.
 */
function sharesLoop(edges: Edge[], a: number, b: number): boolean {
	const query = edges.length;
	const all = [...edges, { a, b, source: false }];
	const at = new Map<number, number[]>();
	all.forEach((edge, i) => {
		for (const end of [edge.a, edge.b]) {
			const list = at.get(end);
			if (list) list.push(i);
			else at.set(end, [i]);
		}
	});

	const found = new Map<number, number>();
	const open: number[] = [];
	let count = 0;
	let answer = false;
	const visit = (vertex: number, from: number): number => {
		const mine = ++count;
		found.set(vertex, mine);
		let low = mine;
		for (const i of at.get(vertex) ?? []) {
			if (i === from) continue;
			const next = all[i].a === vertex ? all[i].b : all[i].a;
			const seen = found.get(next);
			if (seen === undefined) {
				open.push(i);
				const below = visit(next, i);
				low = Math.min(low, below);
				// Nothing under `next` reaches above `vertex`: what was opened since is one block.
				if (below >= mine) {
					const block = open.splice(open.lastIndexOf(i));
					if (block.includes(query)) answer = block.some((edge) => all[edge].source);
				}
			} else if (seen < mine) {
				open.push(i);
				low = Math.min(low, seen);
			}
		}
		return low;
	};
	visit(a, -1);
	return answer;
}
