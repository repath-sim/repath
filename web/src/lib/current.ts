/**
 * Current probes: which of the engine's figures add up to the current into a
 * lead, and which leads a wire carries the current of.
 *
 * One convention everywhere: positive is into the named pin.
 */

import { later } from './i18n';
import { flowOf, namedApart } from './schematic/flow';
import {
	chipOf,
	definitionFor,
	isGroundName,
	netNameOf,
	pinPosition,
	pointKey,
	wireSegments
} from './schematic/model';
import type { Instance, Point, Schematic } from './schematic/model';
import { CURRENT_PROBE, liesWithin, pinKey, pinLabel, probePin, type Connectivity } from './schematic/nets';
import type { CompileResult } from './schematic/netlist';

/** One pin of one part, by the part's id. */
export interface Lead {
	instance: string;
	pin: string;
}

/**
 * The handle of a probe on the current into some leads: one for a lead, more
 * for a wire that carries what several of them take.
 */
export function currentHandle(leads: readonly Lead[]): string {
	return CURRENT_PROBE + leads.map((lead) => probePin(lead.instance, lead.pin)).join('|');
}

/** The leads a handle names, or null where it is not a current probe's. */
export function leadsOf(handle: string): Lead[] | null {
	if (!handle.startsWith(CURRENT_PROBE)) return null;
	const leads: Lead[] = [];
	for (const part of handle.slice(CURRENT_PROBE.length).split('|')) {
		const match = /^pin:([^:]*):(.+)$/.exec(part);
		if (!match) return null;
		leads.push({ instance: match[1], pin: match[2] });
	}
	return leads.length > 0 ? leads : null;
}

/** `I(R1.a)`, and `I(R1.a +2)` where there are too many leads to name. */
export function currentLabel(leads: readonly Lead[], instances: readonly Instance[]): string {
	const names = leads.flatMap((lead) => {
		const instance = instances.find((i) => i.id === lead.instance);
		return instance ? [pinLabel(instance.name, lead.pin)] : [];
	});
	return names.length > 2 ? `I(${names[0]} +${names.length - 1})` : `I(${names.join(', ')})`;
}

/** One of the engine's element currents, and the way it counts towards a lead's. */
export interface Term {
	element: string;
	factor: number;
}

export type Compiled = Pick<CompileResult, 'netlist' | 'portFlow' | 'connectivity' | 'names'>;

/** Parts that only name or mark a point. */
const MARKS = new Set(['ground', 'label', 'probe', 'port', 'text', 'junction']);

const builtNames = new WeakMap<object, Set<string>>();
function built(netlist: unknown): Set<string> {
	if (!netlist || typeof netlist !== 'object') return new Set();
	let names = builtNames.get(netlist);
	if (!names) {
		const components = (netlist as { components?: Array<{ name: string }> }).components ?? [];
		builtNames.set(netlist, (names = new Set(components.map((c) => c.name))));
	}
	return names;
}

/**
 * The element currents that add up to what flows into a pin, or null where the
 * engine has no figure for it: a logic net, which has levels and no current, or
 * a part that was not built. An input that draws nothing has no terms.
 */
export function leadTerms(instance: Instance, pin: string, compiled: Compiled): Term[] | null {
	if (MARKS.has(instance.kind)) return null;
	const net = compiled.connectivity.netOfPin.get(pinKey(instance.id, pin));
	if (net === undefined || !compiled.names.get(net)?.analog) return null;
	// The same two sources the current drawn on the wires is taken from.
	const terms: Term[] = (compiled.portFlow.get(instance.id) ?? [])
		.filter((entry) => entry.port === pin)
		.map(({ element, sign }) => ({ element, factor: -sign }));
	const flow = flowOf(instance.kind, instance.params);
	if (flow && (namedApart(flow) || built(compiled.netlist).has(instance.name))) {
		for (const [name, sign, series] of flow) {
			if (name === pin) terms.push({ element: `${instance.name}${series ?? ''}`, factor: -sign });
		}
	}
	if (terms.length > 0) return terms;
	const def = definitionFor(instance).pins.find((p) => p.name === pin);
	return def?.domain === 'digital' && def.direction === 'in' ? [] : null;
}

/** The pins of a part whose current can be plotted. */
export function probedPins(instance: Instance, compiled: Compiled): string[] {
	return definitionFor(instance)
		.pins.map((p) => p.name)
		.filter((pin) => (leadTerms(instance, pin, compiled)?.length ?? 0) > 0);
}

/** A probed lead as it is marked on a drawing. */
export interface CurrentMark extends Lead {
	colour: string;
}

export const currentMarks = (probes: ReadonlyArray<{ leads: readonly Lead[]; colour: string }>): CurrentMark[] =>
	probes.flatMap(({ leads, colour }) => leads.map((lead) => ({ ...lead, colour })));

/** The terms of every lead of a probe together, or null where one has no figure. */
export function probeTerms(leads: readonly Lead[], schematic: Schematic, compiled: Compiled): Term[] | null {
	const terms: Term[] = [];
	for (const lead of leads) {
		const instance = schematic.instances.find((i) => i.id === lead.instance);
		const found = instance && leadTerms(instance, lead.pin, compiled);
		if (!found) return null;
		terms.push(...found);
	}
	return terms;
}

/** The sum of the terms, sample by sample. */
export function sumTerms(
	terms: readonly Term[],
	elementNames: readonly string[],
	currents: readonly ArrayLike<number>[],
	length: number
): Float64Array {
	const out = new Float64Array(length);
	for (const { element, factor } of terms) {
		const series = currents[elementNames.indexOf(element)];
		if (!series) continue;
		for (let i = 0; i < length; i++) out[i] += factor * (series[i] ?? 0);
	}
	return out;
}

/** Parts that are a source: named last where either end of a wire would say the same. */
const SOURCES = new Set(['supply', 'vsource', 'isource', 'battery', 'generator', 'psu']);

/** A conductor between two points: a stretch of wire, a jumper, a strip, a leg. */
interface Edge {
	a: string;
	b: string;
	/** The wire or jumper it is, by id. */
	of?: string;
}

/** A jumper, as the pair of points it ties once its board is lowered. */
export interface Tied {
	id?: string;
	a: Point;
	b: Point;
}

/** Said of a wire in a loop, or with a way round it through ground or a name. */
export const NOT_DEFINED = later('The current in this wire is not defined: there is a second path around it.');
export const NO_FIGURE = later('There is no current figure for this wire.');

/**
 * What can be probed on a wire or a jumper: for each stretch of it, the leads
 * on the one side that reaches the rest of the circuit only through it, so that
 * what flows through it is what flows into them.
 *
 * A side with a ground, a name or a supply on it has another way out, and is
 * not used. A stretch with such a side at both ends, or in a loop, carries a
 * current no figure gives.
 */
export function wireLeads(
	schematic: Schematic,
	compiled: Compiled,
	id: string,
	ties: readonly Tied[] = []
): { options: Lead[][]; partial: boolean } | { reason: string } {
	const { connectivity } = compiled;
	const netAt = (p: Point) => connectivity.netOfPoint.get(pointKey(p.x, p.y));
	const wire = schematic.wires.find((w) => w.id === id);
	const tie = ties.find((t) => t.id === id);
	const net = wire ? netAt(wire.points[0]) : tie && netAt(tie.a);
	if (net === undefined || !compiled.names.get(net)?.analog) return { reason: NO_FIGURE };

	// Ground on another island of wire is the same node, so this one has a way out through it.
	const groundElsewhere = connectivity.nets.some((other) => other.index !== net && other.isGround);
	const ELSEWHERE = '*';
	const next = new Map<string, Array<{ to: string; edge: Edge | null }>>();
	const link = (a: string, b: string, edge: Edge | null = null) => {
		for (const [from, to] of [[a, b], [b, a]]) {
			const list = next.get(from);
			if (list) list.push({ to, edge });
			else next.set(from, [{ to, edge }]);
		}
	};

	// Where the parts' pins are, and what joins them besides the wires: names, ground and a chip's own copper.
	const pins = new Map<string, Lead[]>();
	const points = new Map<string, Point>();
	for (const instance of schematic.instances) {
		const joined = chipOf(instance.kind)?.joined ?? [];
		const at = new Map<string, string>();
		for (const pin of definitionFor(instance).pins) {
			const point = pinPosition(instance, pin);
			if (netAt(point) !== net) continue;
			const key = pointKey(point.x, point.y);
			at.set(pin.name, key);
			points.set(key, point);
			const list = pins.get(key) ?? [];
			list.push({ instance: instance.id, pin: pin.name });
			pins.set(key, list);
			const name = netNameOf(instance);
			if (instance.kind === 'port') link(key, ELSEWHERE);
			else if (instance.kind === 'ground' || pin.reference || (name !== null && isGroundName(name))) {
				link(key, groundElsewhere ? ELSEWHERE : '~gnd');
			} else if (name !== null) link(key, `~${name}`);
		}
		for (const [first, ...rest] of joined) {
			for (const other of rest) {
				const [a, b] = [at.get(first), at.get(other)];
				if (a !== undefined && b !== undefined) link(a, b);
			}
		}
	}
	const wires = schematic.wires.filter((w) => netAt(w.points[0]) === net);
	for (const w of wires) for (const p of w.points) points.set(pointKey(p.x, p.y), p);

	const edges: Edge[] = [];
	for (const w of wires) {
		for (const { a, b } of wireSegments(w)) {
			// Split where something lands on it: a junction changes what it carries.
			const inside = [...points.values()]
				.filter((p) => liesWithin(p.x, p.y, a, b))
				.sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y));
			const run = [a, ...inside, b];
			for (let i = 1; i < run.length; i++) {
				const [from, to] = [run[i - 1], run[i]].map((p) => pointKey(p.x, p.y));
				if (from !== to) edges.push({ a: from, b: to, of: w.id });
			}
		}
	}
	for (const t of ties) {
		if (netAt(t.a) !== net) continue;
		edges.push({ a: pointKey(t.a.x, t.a.y), b: pointKey(t.b.x, t.b.y), of: t.id });
	}

	for (const edge of edges) link(edge.a, edge.b, edge);
	const reach = (from: string, without: Edge) => {
		const seen = new Set([from]);
		const queue = [from];
		for (let k = 0; k < queue.length; k++) {
			for (const { to, edge } of next.get(queue[k]) ?? []) {
				if (edge === without || seen.has(to)) continue;
				seen.add(to);
				queue.push(to);
			}
		}
		return seen;
	};

	const byId = new Map(schematic.instances.map((i) => [i.id, i] as const));
	// A supply symbol on a rail another one feeds is a name, with no current of its own.
	const carries = (i: Instance) =>
		!MARKS.has(i.kind) && (i.kind !== 'supply' || built(compiled.netlist).has(i.name));
	const sources = (leads: readonly Lead[]) => leads.filter((l) => SOURCES.has(byId.get(l.instance)!.kind)).length;
	const options = new Map<string, Lead[]>();
	// Whether some stretch of it has no figure, and whether because of a loop.
	let partial = false;
	let looped = false;
	for (const edge of edges) {
		if (edge.of !== id) continue;
		const far = reach(edge.b, edge);
		if (far.has(edge.a)) {
			looped = partial = true;
			continue;
		}
		const sides: Lead[][] = [];
		for (const side of [far, reach(edge.a, edge)]) {
			if (side.has(ELSEWHERE)) continue;
			const leads = [...side].flatMap((key) => pins.get(key) ?? []).filter((l) => carries(byId.get(l.instance)!));
			const terms = leads.map((l) => leadTerms(byId.get(l.instance)!, l.pin, compiled));
			if (leads.length === 0 || terms.some((t) => t === null)) continue;
			// Inputs that draw nothing are left out of the name, unless that is all there is.
			const drawing = leads.filter((_, i) => terms[i]!.length > 0);
			sides.push(drawing.length > 0 ? drawing : leads);
		}
		sides.sort((a, b) => sources(a) - sources(b) || a.length - b.length);
		if (sides.length === 0) {
			partial = true;
			continue;
		}
		const order = schematic.instances.map((i) => i.id);
		const leads = [...sides[0]].sort((a, b) => order.indexOf(a.instance) - order.indexOf(b.instance));
		options.set(currentHandle(leads), leads);
	}
	if (options.size > 0) return { options: [...options.values()], partial };
	return { reason: looped ? NOT_DEFINED : NO_FIGURE };
}

/**
 * What the engine is asked to read in a frequency sweep for a probe: its
 * elements' current at its node. Null where that would not be the probe's own
 * current: a part with another pin on the same net that is not probed with it
 * reads both together.
 */
export function acTap(
	leads: readonly Lead[],
	terms: readonly Term[],
	schematic: Schematic,
	compiled: Compiled
): { elements: string[]; node: string } | null {
	const base = (element: string) => element.split(':')[0];
	const nets = leads.map((l) => compiled.connectivity.netOfPin.get(pinKey(l.instance, l.pin)));
	const node = nets[0] === undefined ? undefined : compiled.names.get(nets[0])?.analog;
	if (node === undefined || nets.some((net) => net !== nets[0])) return null;
	const elements = new Set(terms.map((t) => base(t.element)));
	for (const instance of schematic.instances) {
		if (!leads.some((l) => l.instance === instance.id)) continue;
		for (const pin of probedPins(instance, compiled)) {
			if (compiled.connectivity.netOfPin.get(pinKey(instance.id, pin)) !== nets[0]) continue;
			if (leads.some((l) => l.instance === instance.id && l.pin === pin)) continue;
			if (leadTerms(instance, pin, compiled)!.some((t) => elements.has(base(t.element)))) return null;
		}
	}
	return { elements: [...new Set(terms.map((t) => t.element))], node };
}
