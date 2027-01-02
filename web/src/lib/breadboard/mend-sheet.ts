/**
 * A schematic after parts were added, taken away or joined another way on the
 * breadboard: what is still right stays where it was drawn. A part that is gone
 * goes with the wires that were for it alone, a wire that joins what is now
 * apart is taken out, and only what is new is put in and wired.
 *
 * A gate, a switch or a supply symbol says less than the part that stands for
 * it on the board. Where the board has that part joined in a way the symbol
 * cannot say, as a chip with no supply, the part itself takes its place.
 */

import {
	chipOf,
	defaultParams,
	definitionFor,
	isGroundName,
	netNameOf,
	nextName,
	pinPosition,
	pointKey,
	type Instance,
	type Point,
	type Schematic,
	type Wire
} from '../schematic/model';
import { buildConnectivity, liesWithin, pinKey, probePin, tidiedWires, type Connectivity } from '../schematic/nets';
import { SUPPLY_KIND } from '../schematic/instruments';
import { placeIn } from '../schematic/place-in';
import { ZERO, gateIn, type Flat, type Translation } from './from-schematic';
import { spreadNets } from './mend-board';
import { CHIPS_OWN, readTwin, type Twins } from './twins';

/** The name here for the board's 0 V. */
const GROUND = 'ground';

/** The board as it is: its parts, what is joined on it, and what each part stood for. */
export interface Built {
	parts: ReadonlyMap<string, Instance>;
	found: Connectivity;
	twins: Twins;
}

/** A piece of wire from one pin, end or joint to the next. */
interface Run {
	wire: Wire;
	points: Point[];
	a: string;
	b: string;
}

const keyOf = (p: Point) => pointKey(p.x, p.y);

/** The net of 0 V on the board. With no source there it is where most of what the schematic has on ground is. */
function groundOf(expected: readonly Instance[], named: ReadonlyMap<string, string>, parts: ReadonlyMap<string, Instance>, found: Connectivity): number | undefined {
	const zero = found.nets.findIndex((net) => net.isGround);
	if (zero >= 0) return zero;
	const votes = new Map<number, number>();
	for (const part of expected) {
		if (parts.get(part.id)?.kind !== part.kind) continue;
		for (const { name } of definitionFor(part).pins) {
			const net = named.get(pinKey(part.id, name)) === ZERO ? found.netOfPin.get(pinKey(part.id, name)) : undefined;
			if (net !== undefined) votes.set(net, (votes.get(net) ?? 0) + 1);
		}
	}
	return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The wires cut at every pin and every joint: where one is cut, the pieces beside it can stay. */
function runsOf({ instances, wires }: Schematic): Run[] {
	const stops = new Set(instances.flatMap((part) => definitionFor(part).pins.map((pin) => keyOf(pinPosition(part, pin)))));
	const places = new Map<string, Point>();
	const meets = new Map<string, number>();
	for (const part of instances) for (const pin of definitionFor(part).pins) places.set(keyOf(pinPosition(part, pin)), pinPosition(part, pin));
	for (const { points } of wires) {
		for (const [i, p] of points.entries()) {
			places.set(keyOf(p), p);
			meets.set(keyOf(p), (meets.get(keyOf(p)) ?? 0) + (i === 0 || i === points.length - 1 ? 1 : 2));
		}
	}
	// Every wire as straight pieces between the places that are on it.
	const straight = wires.map(({ points }) =>
		points.slice(1).flatMap((b, i) => {
			const a = points[i];
			const on = [...places.values()].filter((p) => liesWithin(p.x, p.y, a, b)).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y));
			for (const p of on) meets.set(keyOf(p), (meets.get(keyOf(p)) ?? 0) + 2);
			return [a, ...on, b].slice(1).map((to, n) => [[a, ...on, b][n], to] as const);
		})
	);
	const joint = (key: string) => stops.has(key) || meets.get(key) !== 2;
	return wires.flatMap((wire, w) => {
		const runs: Run[] = [];
		let points: Point[] = [];
		for (const [n, [a, b]] of straight[w].entries()) {
			if (points.length === 0) points = [a];
			points.push(b);
			if (!joint(keyOf(b)) && n < straight[w].length - 1) continue;
			runs.push({ wire, points, a: keyOf(points[0]), b: keyOf(b) });
			points = [];
		}
		return runs;
	});
}

/** The wires that these runs are left of: one that lost nothing is the same wire. */
function wiresOf(all: readonly Run[], kept: ReadonlySet<Run>, newId: () => string): Wire[] {
	const wires: Wire[] = [];
	for (const wire of new Set(all.map((run) => run.wire))) {
		const runs = all.filter((run) => run.wire === wire);
		if (runs.every((run) => kept.has(run))) {
			wires.push(wire);
			continue;
		}
		let used = false;
		let points: Point[] = [];
		for (const run of [...runs, null]) {
			if (run && kept.has(run)) {
				points = points.length > 0 ? [...points, ...run.points.slice(1)] : [...run.points];
				continue;
			}
			if (points.length > 1) {
				wires.push({ id: used ? newId() : wire.id, points });
				used = true;
			}
			points = [];
		}
	}
	return wires;
}

/**
 * `sheet` made to say what the board does, and what stands for what from then
 * on, or null where that cannot be done. `flat` and `translation` are of the
 * sheet as it was.
 */
export function mendSheet(
	sheet: Schematic,
	{ parts, found, twins: before }: Built,
	flat: Flat,
	{ instances: expected, nets: named, pins, absorbed }: Translation,
	newId: () => string
): { schematic: Schematic; twins: Twins } | null {
	const twins: Record<string, Array<string | null>> = Object.fromEntries(Object.entries(before).map(([id, refs]) => [id, [...refs]]));
	const was = new Map(expected.map((part) => [part.id, part]));
	const ground = groundOf(expected, named, parts, found);
	const netName = (index: number | undefined) => (index === undefined ? undefined : index === ground ? GROUND : `net${index}`);
	const onBoard = (id: string, pin: string) => netName(found.netOfPin.get(pinKey(id, pin)));
	const refsOf = (id: string) => (twins[id] ?? [id]).filter((ref) => ref !== null);

	const flatPin = (part: Instance, pin: string) => flat.handle(probePin(part.id, pin))!.slice('pin:'.length);
	const stays = (part: Instance) => parts.get(part.id)?.kind === part.kind;
	const isSource = ({ kind }: Instance) => kind === 'battery' || kind === SUPPLY_KIND || Boolean(chipOf(kind)?.power);
	/** Where the board has a net of the schematic: where its source is, or else most of its pins. */
	const levels = new Map<string, string | undefined>([[ZERO, GROUND]]);
	const heldAt = (name: string): string | undefined => {
		if (levels.has(name)) return levels.get(name);
		const votes = new Map<string, number>();
		for (const part of expected.filter(stays)) {
			for (const pin of definitionFor(part).pins) {
				const at = named.get(pinKey(part.id, pin.name)) === name ? onBoard(part.id, pin.name) : undefined;
				if (at !== undefined) votes.set(at, (votes.get(at) ?? 0) + (isSource(part) ? 1000 : 1));
			}
		}
		const [best] = [...votes].sort((a, b) => b[1] - a[1]);
		levels.set(name, best?.[0]);
		return best?.[0];
	};

	// ---- what goes, what comes, and what is drawn as the part it is on the board
	const gone = expected.filter((part) => !stays(part));
	const added = new Map([...parts.values()].filter((part) => !was.has(part.id) || was.get(part.id)!.kind !== part.kind).map((part) => [part.id, part]));
	const removed = new Set<string>();
	/** Where the symbols were that a part takes the place of. */
	const near = new Map<string, Point>();
	const drop = (id: string): void => {
		for (const ref of refsOf(id)) if (readTwin(ref).path !== CHIPS_OWN) removed.add(readTwin(ref).path);
		delete twins[id];
	};
	for (const { id } of gone) drop(id);

	/** Whether something on the board still holds what the schematic has as a supply. */
	const fed = (name: string) => expected.some((part) => stays(part) && isSource(part) && definitionFor(part).pins.some((pin) => named.get(pinKey(part.id, pin.name)) === name));
	// A supply symbol that was a pin of a board which is gone is a supply no more.
	for (const part of sheet.instances) {
		const name = part.kind === 'supply' ? absorbed.get(flatPin(part, 'v')) : undefined;
		if (name !== undefined && name !== ZERO && !fed(name)) removed.add(part.id);
	}

	const said = new Set([...pins.values()].map(({ part, pin }) => pinKey(part, pin)));
	const own = expected.find((part) => before[part.id]?.some((ref) => ref !== null && readTwin(ref).path === CHIPS_OWN));
	/** The pins of a part that the schematic says nothing of, and that are not where it takes them to be. */
	const astray = (part: Instance) =>
		definitionFor(part).pins.flatMap(({ name }) => {
			const key = pinKey(part.id, name);
			const net = named.get(key);
			if (net === undefined || said.has(key)) return [];
			const at = found.netOfPin.get(key);
			if (at === undefined) return [name];
			if (net.startsWith('open ')) return found.nets[at].pins.filter(({ instance }) => instance.kind !== 'probe').length > 1 ? [name] : [];
			if (netName(at) !== heldAt(net)) return [name];
			// Between the units that one gate is made of there is nothing to draw a wire from.
			return net.startsWith('inside') && found.nets[at].pins.some(({ instance, pin }) => instance.kind !== 'probe' && named.get(pinKey(instance.id, pin.name)) !== net) ? [name] : [];
		});
	/** The pins of a part that the schematic does not show. */
	const implied = (part: Instance) => definitionFor(part).pins.flatMap(({ name }) => (named.has(pinKey(part.id, name)) && !said.has(pinKey(part.id, name)) ? [name] : []));
	let replaced = 0;
	const itself = (part: Instance) => {
		if (stays(part) && part.kind !== 'battery') replaced += refsOf(part.id).length;
		const [first] = refsOf(part.id).map((ref) => sheet.instances.find((i) => i.id === readTwin(ref).path)).filter((i) => i !== undefined);
		if (first) near.set(part.id, { x: first.x, y: first.y });
		drop(part.id);
		added.set(part.id, parts.get(part.id)!);
	};
	/** The gates that a chip's spare units are used as now. */
	const gates: Array<{ gate: Instance; chip: string; unit: number; legs: Map<string, string> }> = [];
	if (own && stays(own) && astray(own).length > 0) itself(own);
	// A new board gives its own 5 V to every symbol of that: a battery of as much is drawn as the battery.
	const rails = [...added.values()].flatMap((part) => Object.values(chipOf(part.kind)?.power?.rails ?? {}));
	for (const part of expected.filter(stays)) if (part.kind === 'battery' && !added.has(part.id) && rails.includes(Number(part.params.voltage)) && astray(part).length === 0 && implied(part).length > 0) itself(part);
	for (const part of expected.filter(stays)) {
		if (added.has(part.id) || part === own) continue;
		const wrong = new Set(astray(part));
		// What ran from a source that is gone, or is drawn as itself, has to say what it runs from.
		const runs = implied(part).map((name) => named.get(pinKey(part.id, name))!).filter((net) => net !== ZERO && !/^(open |inside)/.test(net));
		if ((chipOf(part.kind) || part.kind === 'spdt') && runs.some((net) => !fed(net) || (own && added.has(own.id)))) {
			itself(part);
			continue;
		}
		if (wrong.size === 0) continue;
		const fresh: typeof gates = [];
		for (const [unit, ref] of (twins[part.id] ?? []).entries()) {
			const is = ref === null && chipOf(part.kind) ? gateIn(part.kind, unit) : null;
			if (!is || ![...is.legs.values()].some((leg) => wrong.has(leg))) continue;
			for (const leg of is.legs.values()) wrong.delete(leg);
			const params = defaultParams(is.kind);
			if (is.inputs) params.inputs = is.inputs;
			const gate: Instance = { id: newId(), kind: is.kind, name: '', x: 0, y: 0, rotation: 0, params };
			fresh.push({ gate, chip: part.id, unit, legs: is.legs });
		}
		if (wrong.size > 0) itself(part);
		else gates.push(...fresh);
	}
	// A battery that was there for gates that are drawn as their chips now is a part like them.
	if (own && stays(own) && !added.has(own.id) && !expected.some((part) => (chipOf(part.kind) || part.kind === 'spdt') && stays(part) && !added.has(part.id) && implied(part).length > 0)) itself(own);
	// A part inside a block is in every copy of it.
	if ([...removed].some((path) => path.includes('/'))) return null;

	// ---- the net each pin that is drawn has to be on
	const supplyNets = new Map<string, string>();
	const templates = new Map<string, Instance>();
	const boxNets = new Map<string, string | undefined>();
	for (const part of sheet.instances) {
		if (part.kind === 'supply' && !removed.has(part.id)) {
			const key = flatPin(part, 'v');
			const to = pins.get(key);
			const net = Number(part.params.voltage ?? 5) === 0 ? GROUND : to ? onBoard(to.part, to.pin) : heldAt(absorbed.get(key) ?? '');
			if (net === undefined) continue;
			supplyNets.set(netNameOf(part)!, net);
			if (net !== GROUND && !templates.has(net)) templates.set(net, part);
		}
	}
	// A box has the nets of the pins inside that its own are joined to.
	for (const [key, to] of pins) {
		const cut = key.indexOf(':');
		const path = flat.paths.get(key.slice(0, cut)) ?? '';
		if (!path.includes('/')) continue;
		const inside = `${path.slice(0, path.indexOf('/'))} ${flat.connectivity.netOfPin.get(key)}`;
		const net = onBoard(to.part, to.pin);
		if (boxNets.has(inside) && boxNets.get(inside) !== net) return null;
		boxNets.set(inside, net);
	}
	const legs = new Map(gates.map(({ gate, chip, legs }) => [gate.id, { chip, legs }]));
	const lifted = new Set<string>();
	const netOf = (part: Instance, pin: string): string | undefined => {
		if (part.kind === 'ground') return GROUND;
		if (part.kind === 'supply') return supplyNets.get(netNameOf(part)!);
		if (part.kind === 'label') return isGroundName(netNameOf(part) ?? '') ? GROUND : undefined;
		if (part.kind === 'probe') return undefined;
		const gate = legs.get(part.id);
		if (gate) return onBoard(gate.chip, gate.legs.get(pin)!);
		if (added.has(part.id)) return onBoard(part.id, pin);
		const key = flatPin(part, pin);
		const to = pins.get(key);
		return to ? onBoard(to.part, to.pin) : boxNets.get(`${part.id} ${flat.connectivity.netOfPin.get(key)}`);
	};

	// The chips' own supply is not drawn until a part is on it: then it is a supply symbol.
	const isSymbol = ({ kind }: Instance) => kind === 'ground' || kind === 'supply' || kind === 'label' || kind === 'probe';
	const drawn = [...sheet.instances.filter((part) => !removed.has(part.id) && !isSymbol(part)), ...added.values(), ...gates.map(({ gate }) => gate)];
	// With this much of it drawn another way, it is another drawing.
	if (replaced > 3 && 2 * replaced >= drawn.length) return null;
	const feed = own && stays(own) && !added.has(own.id) ? onBoard(own.id, 'plus') : undefined;
	const shows = feed !== undefined && !templates.has(feed) && drawn.some((part) => definitionFor(part).pins.some((pin) => netOf(part, pin.name) === feed));
	if (shows) templates.set(feed, { id: '', kind: 'supply', name: '', x: 0, y: 0, rotation: 0, params: { ...defaultParams('supply'), voltage: Number(own!.params.voltage) } });
	if (shows) supplyNets.set(netNameOf(templates.get(feed)!)!, feed);

	// ---- what is taken out
	let instances = sheet.instances.filter((part) => !removed.has(part.id));
	const touched = new Set(sheet.instances.filter((part) => removed.has(part.id)).flatMap((part) => definitionFor(part).pins.map((pin) => keyOf(pinPosition(part, pin)))));
	const at = () => {
		const spots = new Map<string, Array<{ part: Instance; net: string | undefined }>>();
		for (const part of instances) {
			for (const pin of definitionFor(part).pins) {
				const key = keyOf(pinPosition(part, pin));
				spots.set(key, [...(spots.get(key) ?? []), { part, net: netOf(part, pin.name) }]);
			}
		}
		return spots;
	};
	const takeOut = (part: Instance) => {
		for (const pin of definitionFor(part).pins) touched.add(keyOf(pinPosition(part, pin)));
		instances = instances.filter((i) => i !== part);
	};
	/** Whether a symbol is all that is left of a supply on the drawing: then it is the supply. */
	const isLast = (part: Instance) => part.kind === 'supply' && !instances.some((i) => i !== part && i.kind === 'supply' && netNameOf(i) === netNameOf(part));
	// Two pins on one point that are apart now: the symbol goes, or the smaller part moves off.
	for (const spots of at().values()) {
		const nets = new Set(spots.flatMap(({ net }) => net ?? []));
		if (nets.size < 2) continue;
		const real = spots.filter(({ part, net }) => net !== undefined && !isSymbol(part)).sort((a, b) => definitionFor(b.part).pins.length - definitionFor(a.part).pins.length);
		const keep = real[0]?.net ?? [...nets][0];
		for (const { part, net } of spots) {
			if (net === undefined || net === keep || !instances.includes(part)) continue;
			const moves = !isSymbol(part) || isLast(part);
			takeOut(part);
			if (!moves) continue;
			near.set(part.id, { x: part.x, y: part.y });
			lifted.add(part.id);
		}
	}
	const again = sheet.instances.filter((part) => lifted.has(part.id));

	const runs = runsOf(sheet);
	const spots = at();
	const label = new Map<string, string>();
	for (const [key, here] of spots) for (const { net } of here) if (net !== undefined) label.set(key, net);
	spreadNets(label, runs.map(({ a, b }) => [a, b] as const));
	const kept = new Set(runs);
	for (const run of runs) {
		const [a, b] = [label.get(run.a), label.get(run.b)];
		if (a === undefined || b === undefined || a === b) continue;
		kept.delete(run);
		touched.add(run.a).add(run.b);
	}
	// A wire that leads to nothing now, and the symbol it was for.
	const tagged = new Set(Object.values(before).flatMap((refs) => (refs.length === 1 && refs[0] ? [refs[0]] : [])));
	const orphans = new Set<Instance>();
	const queue = [...touched];
	for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
		const here = (spots.get(key) ?? []).map(({ part }) => part);
		if (here.some((part) => !isSymbol(part))) continue;
		const ends = [...kept].filter((run) => run.a === key || run.b === key);
		if (ends.length === 0) for (const part of here) if (part.kind !== 'probe') orphans.add(part);
		if (ends.length !== 1 || here.some((part) => part.kind !== 'probe')) continue;
		kept.delete(ends[0]);
		queue.push(ends[0].a === key ? ends[0].b : ends[0].a);
	}
	// A label that a tag on the board stands for stays, and so does the last symbol of a supply.
	for (const part of orphans) {
		if (!isLast(part) && !(part.kind === 'label' && tagged.has(part.id))) instances = instances.filter((i) => i !== part);
	}
	// One name on two nets joins them: it stays on the one where most of it is.
	const byName = new Map<string, Array<{ part: Instance; net: string }>>();
	for (const part of instances) {
		const name = part.kind === 'label' ? netNameOf(part) : null;
		const net = name === null ? undefined : label.get(keyOf(pinPosition(part, definitionFor(part).pins[0])));
		if (name !== null && !isGroundName(name) && net !== undefined) byName.set(name, [...(byName.get(name) ?? []), { part, net }]);
	}
	for (const [name, list] of byName) {
		const count = (net: string) => list.filter((one) => one.net === net).length + list.filter((one) => one.net === net && tagged.has(one.part.id)).length;
		const keeps = supplyNets.get(name) ?? [...new Set(list.map(({ net }) => net))].sort((a, b) => count(b) - count(a))[0];
		for (const { part, net } of list) if (net !== keeps) instances = instances.filter((i) => i !== part);
	}

	// ---- what is put in
	const names = [...instances];
	const coming = [...again, ...gates.map(({ gate }) => gate), ...added.values()].map((part) => {
		const made: Instance = { ...part, name: part.name || nextName(names, part.kind), ...(lifted.has(part.id) ? {} : { rotation: 0 as const }) };
		names.push(made);
		return made;
	});
	for (const { gate, chip, unit } of gates) twins[chip][unit] = gate.id;
	const drawing = placeIn({ ...sheet, instances, wires: wiresOf(runs, kept, newId) }, coming, near, { netOf, ground: GROUND, supplies: templates, newId });
	if (!drawing) return null;

	const there = new Set(drawing.instances.map((i) => i.id));
	if (shows) twins[own!.id] = drawing.instances.filter((i) => i.kind === 'supply' && i.id !== '' && supplyNets.get(netNameOf(i)!) === feed).map((i) => i.id);
	// A name made here only draws what the board has joined: it is no tag there.
	for (const part of drawing.instances) if (part.kind === 'label' && !sheet.instances.some((i) => i.id === part.id)) twins[part.id] = [];
	const groups = sheet.groups?.map((group) => ({ ...group, members: group.members.filter((id) => there.has(id)) })).filter((group) => group.members.length > 0);
	return { schematic: { ...drawing, wires: tidiedWires(drawing, newId), ...(groups ? { groups } : {}) }, twins };
}

/** Whether the board has joined what the schematic has, and nothing else. */
export function joinedAlike(found: Connectivity, { nets }: Pick<Translation, 'nets'>): boolean {
	const there = new Map<string, number>();
	const here = new Map<number, string>();
	for (const [key, name] of nets) {
		const net = found.netOfPin.get(key);
		if (net === undefined || (there.get(name) ?? net) !== net || (here.get(net) ?? name) !== name) return false;
		there.set(name, net);
		here.set(net, name);
	}
	return true;
}
