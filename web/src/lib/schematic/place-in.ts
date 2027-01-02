/**
 * More parts in a drawing that stays as it is: each is put in free room by what
 * it is joined to and wired there, and nothing that is drawn already moves.
 *
 * Ground and supplies are symbols on the pin. Any other net is a wire, laid by
 * the editor's own router, or two names where no clean wire goes.
 */

import { partLabels, labelScreenBox } from './draw';
import {
	LABEL_TAG,
	chipOf,
	defaultParams,
	definitionFor,
	netNameOf,
	nextName,
	pinFacing,
	pinPosition,
	pointKey,
	transformPoint,
	type Instance,
	type PinDef,
	type Point,
	type Rotation,
	type Schematic,
	type Wire
} from './model';
import { buildConnectivity, pinKey, type Connectivity } from './nets';
import { crossesBody, joinsSomething, routeWire } from './route';
import { instanceBounds } from './scene';

const GRID = 10;
/** Between the places tried for a part. */
const PITCH = 20;
/** Clear space kept around a part that is put in. */
const GAP = 10;
/** How far from what it is joined to a part may be. */
const REACH = 240;
/** From a pin to the symbol or the name that hangs on it. */
const STUB = 20;
/** The places that are tried with their wires drawn. */
const TRIED = 8;

interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

const SIDES: readonly Point[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
const TURNS: readonly Rotation[] = [0, 90, 180, 270];
const SYMBOLS: ReadonlySet<string> = new Set(['ground', 'supply', 'label', 'probe']);

const boxOf = (a: Point, b: Point): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
const meet = (a: Box, b: Box, by = 0) => a.x < b.x + b.w + by && b.x < a.x + a.w + by && a.y < b.y + b.h + by && b.y < a.y + a.h + by;
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const length = (path: readonly Point[]) => path.slice(1).reduce((sum, p, i) => sum + distance(path[i], p), 0);
const runsOf = (wires: readonly Wire[]) => wires.flatMap((w) => w.points.slice(1).map((to, i) => [w.points[i], to] as const));
const print = (part: Instance): Box[] => partLabels(part).map((label) => labelScreenBox(label, (p) => p, 1));

/** Which way a placed part's pin points, away from it. */
function facing(part: Instance, pin: PinDef): Point {
	const out = pinFacing(pin);
	const p = transformPoint(out.x, out.y, part.rotation, part.mirrored);
	return Math.abs(p.x) >= Math.abs(p.y) ? { x: Math.sign(p.x), y: 0 } : { x: 0, y: Math.sign(p.y) };
}

/** What the drawing has to say. */
export interface Meaning {
	/** The net of a part's pin, or undefined for one that is not to be looked at. */
	netOf: (part: Instance, pin: string) => string | undefined;
	/** The net of 0 V. */
	ground: string;
	/** The supply symbol that stands for a net. */
	supplies: ReadonlyMap<string, Instance>;
	newId: () => string;
}

/** The drawing with these parts put in and every net in one piece, or null where that cannot be done. `near` is where a part was. */
export function placeIn(drawing: Schematic, parts: readonly Instance[], near: ReadonlyMap<string, Point>, { netOf, ground, supplies, newId }: Meaning): Schematic | null {
	let { instances, wires } = drawing;
	/** What is joined, asked for again only once something was drawn. */
	let found: Connectivity | null = null;
	const connectivity = () => (found ??= buildConnectivity({ ...drawing, instances, wires }));
	const draw = (more: { instances?: Instance[]; wires?: Wire[] }) => {
		instances = [...instances, ...(more.instances ?? [])];
		wires = [...wires, ...(more.wires ?? [])];
		found = null;
	};
	const pinsOf = (part: Instance) => definitionFor(part).pins.map((pin) => ({ part, pin, at: pinPosition(part, pin), net: netOf(part, pin.name) }));
	type Spot = ReturnType<typeof pinsOf>[number];

	/** Whether every net drawn is one net of the circuit. */
	const sound = (): boolean =>
		connectivity().nets.every((net) => new Set(net.pins.flatMap(({ instance, pin }) => netOf(instance, pin.name) ?? [])).size < 2);

	/** The pieces a net is drawn in. */
	const piecesOf = (net: string): Array<{ index: number; pins: Spot[] }> => {
		const pieces = new Map<number, Spot[]>();
		for (const spot of instances.flatMap(pinsOf)) {
			if (spot.net !== net) continue;
			const index = connectivity().netOfPin.get(pinKey(spot.part.id, spot.pin.name));
			if (index !== undefined) pieces.set(index, [...(pieces.get(index) ?? []), spot]);
		}
		return [...pieces].map(([index, pins]) => ({ index, pins })).sort((a, b) => b.pins.length - a.pins.length);
	};
	/** Whether a piece of a supply's net is on the supply: by its symbol, or at the pin of a board that gives it. */
	const fed = (pins: readonly Spot[]) => pins.some(({ part, pin }) => part.kind === 'supply' || chipOf(part.kind)?.power?.rails[pin.name] !== undefined);
	const wiresOn = (index: number) => wires.filter((w) => connectivity().netOfPoint.get(pointKey(w.points[0].x, w.points[0].y)) === index);
	/** Where a wire can come to a piece: its pins, and along its wires. */
	const outlets = ({ index, pins }: { index: number; pins: readonly Spot[] }): Point[] => [
		...pins.filter(({ part }) => !SYMBOLS.has(part.kind)).map(({ at }) => at),
		...wiresOn(index).flatMap((w) => [
			...w.points,
			...runsOf([w]).flatMap(([a, b]) => {
				const steps = a.x === b.x || a.y === b.y ? Math.floor(distance(a, b) / PITCH) : 0;
				return Array.from({ length: Math.max(0, steps - 1) }, (_, k) => ({ x: a.x + Math.sign(b.x - a.x) * (k + 1) * PITCH, y: a.y + Math.sign(b.y - a.y) * (k + 1) * PITCH }));
			})
		])
	];

	const crossings = (path: readonly Point[], own: ReadonlySet<string>) => {
		const others = runsOf(wires.filter((w) => !own.has(w.id)));
		const inside = (v: number, a: number, b: number) => v > Math.min(a, b) && v < Math.max(a, b);
		return path.slice(1).reduce(
			(sum, b, i) => sum + others.filter(([c, d]) => (path[i].y === b.y && c.x === d.x ? inside(c.x, path[i].x, b.x) && inside(b.y, c.y, d.y) : path[i].x === b.x && c.y === d.y && inside(c.y, path[i].y, b.y) && inside(b.x, c.x, d.x))).length,
			0
		);
	};
	let texts: { of: Instance[]; boxes: Box[] } | null = null;
	/** How many of the names and values that are drawn a wire would go over. */
	const overText = (path: readonly Point[]) => {
		if (texts?.of !== instances) texts = { of: instances, boxes: instances.flatMap(print) };
		return texts.boxes.filter((text) => path.slice(1).some((p, i) => meet(text, boxOf(path[i], p), 1))).length;
	};
	/** What a wire costs the eye: its way, its bends, and what it goes over. */
	const costOf = (path: readonly Point[], own: ReadonlySet<string>) => length(path) + 15 * (path.length - 2) + 60 * crossings(path, own) + 90 * overText(path);
	/** A wire from a pin to a piece of its net, if a clean one goes. */
	const wireTo = (from: Point, piece: { index: number; pins: readonly Spot[] }): { wire: Wire; cost: number } | null => {
		const own = new Set(wiresOn(piece.index).map((w) => w.id));
		const options = { grid: GRID, ignoreWires: own };
		const ends = outlets(piece).sort((a, b) => distance(a, from) - distance(b, from)).slice(0, 5);
		let best: { wire: Wire; cost: number } | null = null;
		for (const to of ends) {
			if (best && distance(from, to) >= best.cost) break;
			const path = routeWire({ ...drawing, instances, wires }, from, to, options);
			const clean =
				path.length > 1 &&
				length(path) <= 1.6 * distance(from, to) + 120 &&
				crossings(path, own) <= 2 &&
				!crossesBody({ ...drawing, instances, wires }, path, options) &&
				!joinsSomething({ ...drawing, instances, wires }, path, options);
			if (!clean) continue;
			const cost = costOf(path, own);
			if (!best || cost < best.cost) best = { wire: { id: newId(), points: path }, cost };
		}
		return best;
	};

	/** How much a symbol there would lie over, and its lead. */
	const hides = (symbol: Instance, lead: readonly Point[]): number => {
		const area = instanceBounds(symbol);
		const own = new Set(lead.map((p) => pointKey(p.x, p.y)));
		const touches = (b: Box) => meet(area, b) || lead.slice(1).some((p, i) => meet(boxOf(lead[i], p), b, -1));
		const over = instances.flatMap((i) => [instanceBounds(i), ...print(i)]).filter((b) => touches(b));
		const runs = runsOf(wires).filter(([a, b]) => meet(area, boxOf(a, b), 1) && !own.has(pointKey(a.x, a.y)) && !own.has(pointKey(b.x, b.y)));
		return over.length + runs.length;
	};
	/** A symbol on a pin: on a short lead out of it where there is room, or else any other way round. */
	const hang = (spot: Spot, make: () => Instance, upright: boolean): boolean => {
		const out = facing(spot.part, spot.pin);
		const ways: Array<{ symbol: Instance; lead: Point[]; cost: number }> = [];
		const sides = [out, ...SIDES.filter((s) => s.x !== out.x || s.y !== out.y)];
		for (const [n, side] of sides.entries()) {
			if (side.x === -out.x && side.y === -out.y) continue;
			for (const reach of [STUB, 2 * STUB, 3 * STUB, 0]) {
				const symbol = make();
				const [pin] = definitionFor(symbol).pins;
				const end = { x: spot.at.x + side.x * reach, y: spot.at.y + side.y * reach };
				// An upright symbol hangs from a lead that turns its way.
				const last = upright && side.y === 0 && reach > 0 ? { x: end.x, y: end.y - Math.sign(pin.y) * GRID } : end;
				if (!upright) symbol.rotation = TURNS[SIDES.findIndex((s) => s.x === side.x && s.y === side.y)];
				const turned = transformPoint(pin.x, pin.y, symbol.rotation);
				[symbol.x, symbol.y] = [last.x - turned.x, last.y - turned.y];
				const lead = [spot.at, end, last].filter((p, i, all) => i === 0 || p.x !== all[i - 1].x || p.y !== all[i - 1].y);
				const against = upright && side.y !== 0 && Math.sign(pin.y) === side.y ? 3 : 0;
				const cost = 10 * hides(symbol, lead) + n + against + reach / STUB / 2 + (reach === 0 ? 4 : 0);
				ways.push({ symbol, lead, cost });
			}
		}
		// The one that hides least of those that join nothing else.
		for (const { symbol, lead } of ways.sort((a, b) => a.cost - b.cost)) {
			const before = { instances, wires };
			draw({ instances: [symbol], wires: lead.length > 1 ? [{ id: newId(), points: lead }] : [] });
			if (sound()) return true;
			({ instances, wires } = before);
			found = null;
		}
		return false;
	};
	const symbolOf = (like: Instance) => (): Instance => ({ ...like, id: newId(), name: nextName(instances, like.kind), rotation: 0 });
	const groundSymbol = (): Instance => ({ id: newId(), kind: 'ground', name: nextName(instances, 'ground'), x: 0, y: 0, rotation: 0, params: defaultParams('ground') });
	const labelled = (name: string) => (): Instance => ({
		id: newId(),
		kind: 'label',
		name: nextName(instances, 'label'),
		x: 0,
		y: 0,
		rotation: 0,
		params: { ...defaultParams('label'), net: name }
	});
	/** The name a piece has on the drawing, if any. */
	const nameOn = (index: number) => connectivity().nets[index].pins.map(({ instance }) => netNameOf(instance)).find((name) => name !== null) ?? null;
	const freshName = () => {
		const taken = new Set(instances.map(netNameOf));
		for (let n = 1; ; n++) if (!taken.has(`N${n}`)) return `N${n}`;
	};

	/** Join a pin to the rest of its net, or say that it cannot be. */
	const join = (spot: Spot): boolean => {
		const { net, at } = spot;
		if (net === undefined) return true;
		const own = connectivity().netOfPin.get(pinKey(spot.part.id, spot.pin.name));
		const pieces = piecesOf(net);
		if (net === ground) return connectivity().nets[own!].isGround || hang(spot, groundSymbol, true);
		const supply = supplies.get(net);
		if (supply) return pieces.some((piece) => piece.index === own && fed(piece.pins)) || hang(spot, symbolOf(supply), true);
		const rest = pieces.filter((piece) => piece.index !== own);
		if (rest.length === 0) return true;
		const before = { instances, wires };
		for (const piece of rest) {
			const made = wireTo(at, piece);
			if (!made) continue;
			draw({ wires: [made.wire] });
			if (sound()) return true;
			({ instances, wires } = before);
			found = null;
		}
		// No wire goes: a name at both ends.
		const name = nameOn(rest[0].index) ?? nameOn(own!) ?? freshName();
		if (name.length > LABEL_TAG.chars) return false;
		for (const index of [rest[0].index, own!]) {
			if (nameOn(index) === name) continue;
			const pins = index === own ? [spot] : rest[0].pins.filter(({ part }) => !SYMBOLS.has(part.kind));
			if (pins.length === 0 || !pins.some((pin) => hang(pin, labelled(name), false))) {
				({ instances, wires } = before);
				found = null;
				return false;
			}
		}
		return true;
	};

	/** The ways a part may be turned. */
	const turnsOf = (part: Instance): Array<Pick<Instance, 'rotation' | 'mirrored'>> => {
		const { pins } = definitionFor(part);
		if (pins.length === 2 && pins[0].x === -pins[1].x && pins[0].y === -pins[1].y) return TURNS.map((rotation) => ({ rotation }));
		return chipOf(part.kind)?.board ? [{ rotation: 0 }] : [{ rotation: 0 }, { rotation: 0, mirrored: true }];
	};

	/** Put a part in, by what it is joined to, and wire it. */
	const put = (part: Instance): boolean => {
		const pins = definitionFor(part).pins;
		const ends = new Map<string, Point[]>();
		for (const { name } of pins) {
			const net = netOf(part, name);
			if (net === undefined || net === ground || supplies.has(net) || ends.has(net)) continue;
			ends.set(net, piecesOf(net).flatMap(outlets));
		}
		const solid = instances.flatMap((i) => [instanceBounds(i), ...print(i)]);
		const runs = runsOf(wires);
		const all = [...ends.values()].flat();
		const was = near.get(part.id);
		const edges = [...solid, ...runs.map(([a, b]) => boxOf(a, b))];
		const [left, top] = [Math.min(0, ...edges.map((b) => b.x)), Math.min(0, ...edges.map((b) => b.y))];
		const [right, bottom] = [Math.max(0, ...edges.map((b) => b.x + b.w)), Math.max(0, ...edges.map((b) => b.y + b.h))];
		const size = instanceBounds({ ...part, x: 0, y: 0 });
		const room = REACH + Math.max(size.w, size.h) / 2;
		const around = was ? [was] : all;
		// Nothing to be near: under the drawing, from its left.
		const area =
			around.length > 0
				? { x: Math.min(...around.map((p) => p.x)) - room, y: Math.min(...around.map((p) => p.y)) - room, r: Math.max(...around.map((p) => p.x)) + room, b: Math.max(...around.map((p) => p.y)) + room }
				: { x: left, y: bottom + 2 * PITCH, r: right + size.w, b: bottom + size.h + 6 * PITCH };
		const snap = (v: number) => Math.round(v / PITCH) * PITCH;
		const rough = (at: Instance): number | null => {
			const bounds = instanceBounds(at);
			if (solid.some((b) => meet(bounds, b, GAP))) return null;
			if (runs.some(([a, b]) => meet(bounds, boxOf(a, b), GAP))) return null;
			let cost = 40 * print(at).filter((text) => solid.some((b) => meet(text, b)) || runs.some(([a, b]) => meet(text, boxOf(a, b)))).length;
			// Past the edges of the drawing it is all shown smaller.
			cost += 0.3 * (Math.max(0, left - bounds.x) + Math.max(0, top - bounds.y) + Math.max(0, bounds.x + bounds.w - right) + Math.max(0, bounds.y + bounds.h - bottom));
			if (was) cost += distance(at, was);
			for (const { pin, at: from, net } of pinsOf(at)) {
				if (net === undefined) continue;
				const out = facing(at, pin);
				if (net === ground || supplies.has(net)) {
					cost += out.y === (net === ground ? 1 : -1) ? 0 : out.y === 0 ? 12 : 40;
					const symbol = { x: from.x - 14 + 40 * out.x * Math.abs(out.x), y: from.y - 14 + 30 * out.y, w: 28, h: 28 };
					if (solid.some((b) => meet(symbol, b)) || runs.some(([a, b]) => meet(symbol, boxOf(a, b)))) cost += 80;
					continue;
				}
				let nearest = Infinity;
				for (const to of ends.get(net) ?? []) {
					const [dx, dy] = [to.x - from.x, to.y - from.y];
					const away = Math.abs(dx) + Math.abs(dy);
					// Straight out of the pin is best, a bend costs a little, and back past the part more.
					const way = away + (dx !== 0 && dy !== 0 ? 15 : 0) + (out.x * dx + out.y * dy <= 0 ? 50 : 0) + (away < PITCH ? 60 : 0);
					if (way < nearest) nearest = way;
				}
				if (nearest < Infinity) cost += nearest;
			}
			return cost;
		};
		let tries: Array<{ at: Instance; cost: number }> = [];
		const steps = was ? [part] : turnsOf(part);
		for (const turn of steps) {
			for (let x = snap(area.x); x <= area.r; x += PITCH) {
				for (let y = snap(area.y); y <= area.b; y += PITCH) {
					const at: Instance = { ...part, x, y, rotation: turn.rotation };
					if (turn.mirrored) at.mirrored = true;
					else delete at.mirrored;
					const cost = rough(at);
					if (cost !== null) tries.push({ at, cost });
				}
			}
		}
		tries = tries.sort((a, b) => a.cost - b.cost).slice(0, TRIED);
		// On the lattice of what it is beside, for a wire with no step in it.
		tries.push(
			...tries.slice(0, 3).flatMap(({ at }) =>
				[[-GRID, 0], [GRID, 0], [0, -GRID], [0, GRID], [-GRID, -GRID], [GRID, GRID], [-GRID, GRID], [GRID, -GRID]].flatMap(([dx, dy]) => {
					const moved = { ...at, x: at.x + dx, y: at.y + dy };
					const cost = rough(moved);
					return cost === null ? [] : [{ at: moved, cost }];
				})
			)
		);
		tries.sort((a, b) => a.cost - b.cost);
		const before = { instances, wires };
		const beforeFound = connectivity();
		let best: { instances: Instance[]; wires: Wire[]; cost: number } | null = null;
		for (const { at } of tries.slice(0, pins.length > 4 ? 2 : TRIED)) {
			draw({ instances: [at] });
			if (sound() && pinsOf(at).every((spot) => join(spot))) {
				const [more, drawn] = [instances.slice(before.instances.length), wires.slice(before.wires.length)];
				const names = more.filter((i) => i.kind === 'label').length;
				const own = new Set(wires.slice(before.wires.length).map((w) => w.id));
				const cost = drawn.reduce((sum, w) => sum + costOf(w.points, own), 0) + 200 * names + (was ? distance(at, was) : 0);
				if (!best || cost < best.cost) best = { instances, wires, cost };
			}
			({ instances, wires } = before);
			found = beforeFound;
		}
		if (!best) return false;
		({ instances, wires } = best);
		found = null;
		return true;
	};

	// Those joined to what is drawn first, so that the next has them to be near.
	const left = [...parts];
	while (left.length > 0) {
		const nets = new Set(instances.flatMap(pinsOf).flatMap(({ net }) => (net === undefined || net === ground || supplies.has(net) ? [] : [net])));
		const joints = (part: Instance) => definitionFor(part).pins.filter(({ name }) => nets.has(netOf(part, name) ?? '')).length;
		const next = left.reduce((most, part) => (joints(part) > joints(most) ? part : most));
		left.splice(left.indexOf(next), 1);
		if (!put(next)) return null;
	}
	// What was cut in two and has to be one again, and what was never joined.
	const nets = new Set(instances.flatMap(pinsOf).flatMap(({ net }) => net ?? []));
	for (const net of nets) {
		const marked = net === ground || supplies.has(net);
		const held = ({ index, pins }: ReturnType<typeof piecesOf>[number]) => (net === ground ? connectivity().nets[index].isGround : fed(pins));
		for (;;) {
			const pieces = piecesOf(net);
			// Every symbol of ground or of a supply is the one net, wherever it is.
			const apart = marked ? pieces.filter((piece) => !held(piece)) : pieces;
			if (apart.length === 0 || (!marked && pieces.length < 2)) break;
			// The smaller piece goes to the larger, from the pin that is nearest to it. One of ground or of a supply gets its symbol.
			const from = apart.at(-1)!;
			const rest = pieces.find((piece) => piece !== from);
			const places = rest ? outlets(rest) : [];
			const away = (spot: Spot) => Math.min(Infinity, ...places.map((p) => distance(p, spot.at)));
			const parts = from.pins.filter(({ part }) => !SYMBOLS.has(part.kind));
			const [spot] = (parts.length > 0 ? parts : from.pins).sort((a, b) => away(a) - away(b));
			const open = () => piecesOf(net).filter((piece) => !held(piece)).length;
			const before = open();
			if (!join(spot) || (piecesOf(net).length >= pieces.length && open() >= before)) return null;
		}
	}
	return { ...drawing, instances, wires };
}
