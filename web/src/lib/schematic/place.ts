/**
 * A schematic laid out to be read, from a netlist alone.
 *
 * Each part is put where its wires are short, one after another, starting from
 * the one with the most to join. A signal goes left to right, a supply is named
 * above its pin and ground hangs below it. Signal nets are then drawn as wires
 * by the editor's own router; a net is joined by name only where no clean wire
 * reaches. An Arduino stands on the left as `arrangeSchematic` draws it, with
 * names on its headers. It is for the small circuits somebody describes in
 * words: one with legs closer than the grid, or with very many parts, is left
 * to the rows of `arrangeSchematic`.
 */

import { arrangeSchematic, generatedMismatch, GENERATED, type Arrangement } from '../breadboard/schematic';
import { dipOf } from '../breadboard/dip';
import { displayOf } from '../breadboard/displays';
import {
	chipOf,
	defaultParams,
	definitionFor,
	netNameOf,
	pinFacing,
	pinPosition,
	transformPoint,
	type Instance,
	type PinDef,
	type Point,
	type Rotation,
	type Schematic,
	type Wire
} from './model';
import { buildConnectivity, pinKey, tidiedWires, type Connectivity } from './nets';
import { labelScreenBox, partLabels } from './draw';
import { crossesBody, joinsSomething, routeWire } from './route';
import { instanceBounds } from './scene';

/** More than this is not read as one picture, and takes long to place. */
const MOST_PARTS = 80;
/** Past this only one order of placing is tried: each takes about as long again. */
const MOST_FOR_BOTH = 30;
const GRID = 10;
/** Clear space kept between what two parts draw. */
const GAP = 8;
/** From a pin to the ground symbol or the name that hangs on it. */
const STUB = 20;
/** Beside a part, for a name on one of its pins. */
const NAME_ROOM = 60;
/** The two-ended parts with a way they are expected to stand. */
const STOOD = ['resistor', 'capacitor', 'electrolytic', 'inductor', 'diode', 'led', 'bicolour'];

type Direction = 'up' | 'down' | 'left' | 'right';
const STEP: Readonly<Record<Direction, Point>> = { right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, down: { x: 0, y: 1 }, up: { x: 0, y: -1 } };
const ROTATION_OF: Readonly<Record<Direction, Rotation>> = { right: 0, down: 90, left: 180, up: 270 };

/** What a signal comes in by. */
const comesIn = (part: Instance) =>
	['toggle', 'clock', 'generator', 'pushbutton', 'switch', 'spdt'].includes(part.kind) || (part.kind === 'vsource' && part.params.waveform !== 'dc');

interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

const box = (a: Point, b: Point): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
const around = (boxes: readonly Box[]): Box =>
	box(
		{ x: Math.min(...boxes.map((b) => b.x)), y: Math.min(...boxes.map((b) => b.y)) },
		{ x: Math.max(...boxes.map((b) => b.x + b.w)), y: Math.max(...boxes.map((b) => b.y + b.h)) }
	);
const meet = (a: Box, b: Box, by = GAP) => a.x < b.x + b.w + by && b.x < a.x + a.w + by && a.y < b.y + b.h + by && b.y < a.y + a.h + by;
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** What a pin's net is drawn as. */
type Kind = 'ground' | 'supply' | 'signal' | 'open';

/** The way a placed part's pin points, out from the part. A chip's legs are at its sides, its corner ones too. */
function facing(part: Instance, pin: PinDef): Direction {
	const { box: outline } = definitionFor(part);
	const atSide = dipOf(part.kind) || (displayOf(part.kind) && (pin.x === outline.x || pin.x === outline.x + outline.w));
	const out = atSide ? { x: pin.x, y: 0 } : displayOf(part.kind) ? { x: 0, y: pin.y } : pinFacing(pin);
	const p = transformPoint(out.x, out.y, part.rotation, part.mirrored);
	if (Math.abs(p.x) >= Math.abs(p.y)) return p.x < 0 ? 'left' : 'right';
	return p.y < 0 ? 'up' : 'down';
}

type Turn = { rotation: Rotation; mirrored: boolean };

/** Whether two legs of a part are closer than the names on them are high. */
const closeLegged = (part: Instance) =>
	definitionFor(part).pins.some((a, i, pins) => pins.some((b, j) => i !== j && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 14));

/** The ways a part may be turned: two ends any way, a transistor and a chip either way round, the rest as they are. */
function turns(part: Instance): Turn[] {
	const pins = definitionFor(part).pins;
	const upright = (rotation: Rotation, mirrored = false) => ({ rotation, mirrored });
	// A source keeps its plus on top.
	if (['vsource', 'isource', 'battery', 'generator'].includes(part.kind)) return [upright(0)];
	if (pins.length === 2 && pins[0].x === -pins[1].x && pins[0].y === -pins[1].y) return [upright(0), upright(90), upright(180), upright(270)];
	if (['npn', 'pnp', 'darlington', 'darlingtonp', 'nmos', 'pmos'].includes(part.kind) || chipOf(part.kind)) return [upright(0), upright(0, true)];
	return [upright(0)];
}

/** What is printed beside a part, where the drawing puts it. */
const print = (part: Instance): Box[] => partLabels(part).map((label) => labelScreenBox(label, (p) => p, 1));

/** A part's body, without the reach of its legs. */
function drawn(part: Instance): Box {
	const { body, box: whole } = definitionFor(part);
	const { x, y, w, h } = body ?? whole;
	const a = transformPoint(x, y, part.rotation, part.mirrored);
	const b = transformPoint(x + w, y + h, part.rotation, part.mirrored);
	return box({ x: part.x + a.x, y: part.y + a.y }, { x: part.x + b.x, y: part.y + b.y });
}

/** Whether a run of wire, which is level or upright, goes through the inside of a box. */
const through = (a: Point, b: Point, { x, y, w, h }: Box) =>
	Math.max(a.x, b.x) > x + 1 && Math.min(a.x, b.x) < x + w - 1 && Math.max(a.y, b.y) > y + 1 && Math.min(a.y, b.y) < y + h - 1;

/** The most readable of the ways tried, or null where this is not the layout for the circuit. */
export function placeSchematic(
	schematic: Schematic,
	connectivity: Connectivity,
	arrangement: Pick<Arrangement, 'names' | 'supplies'> = {}
): Schematic | null {
	const parts = schematic.instances.filter((part) => !isBoard(part));
	const pinsOf = (part: Instance) => definitionFor(part).pins;
	if (parts.length === 0 || parts.length > MOST_PARTS) return null;
	// A module's legs have their own way of being labelled.
	const crowded = parts.some(
		(part) => part.kind === 'probe' || pinsOf(part).some((a) => pinsOf(part).some((b) => a !== b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 10))
	);
	if (crowded) return null;

	// Two orders of placing: by what each part is joined to, and along the way of the signal.
	const orders = parts.length > MOST_FOR_BOTH ? [false] : [false, true];
	const ways = (upright: boolean, tried = orders) =>
		tried.flatMap((bySignal) => {
			const { drawing, askew } = lay(schematic, connectivity, arrangement, bySignal, upright);
			// A drawing that does not say the netlist is not shown.
			if (generatedMismatch(schematic, drawing, connectivity) !== null) return [];
			return [{ drawing, askew, bySignal, score: untidiness(drawing) }];
		});
	const [plain] = ways(false).sort((a, b) => a.score - b.score);
	if (!plain) return null;
	// Then with the parts asked to stand as a textbook has them, which is taken only where nothing is the worse for it.
	const was = measures(plain.drawing);
	let best = plain;
	for (const way of plain.askew > 0 ? ways(true, [plain.bySignal]) : []) {
		if (way.askew > best.askew || (way.askew === best.askew && (best === plain || way.score >= best.score))) continue;
		const is = measures(way.drawing);
		// Wire may be a little longer: standing a part up often takes a bend.
		const worse = (Object.keys(was) as Array<keyof typeof was>).some((key) => is[key] > (key === 'length' ? 1.25 * was[key] + 60 : was[key]));
		if (!worse) best = way;
	}
	return best.drawing;
}

/** What a reader counts against a drawing, each the less the better. */
function measures({ instances, wires }: Schematic) {
	const runs = wires.flatMap((w) => w.points.slice(1).map((to, i) => [w.points[i], to] as const));
	const area = around([...instances.map((i) => instanceBounds(i)), ...runs.map(([a, b]) => box(a, b))]);
	const tags = instances.filter((i) => i.kind === 'label').map((i) => instanceBounds(i));
	const parts = instances.filter((i) => i.kind !== 'label');
	const texts = parts.filter((i) => i.kind !== 'ground').flatMap(print);
	const bodies = parts.map(drawn);
	const solid = [...bodies, ...texts];
	const times = <T>(list: readonly T[], test: (item: T) => boolean) => list.filter(test).length;
	const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
	return {
		labels: tags.length,
		crossings: sum(runs.map(([a, b], i) => times(runs.slice(i + 1), ([c, d]) => cross(a, b, c, d)))),
		hidden:
			sum(runs.map(([a, b]) => times(solid, (there) => through(a, b, there)) + times(tags, (tag) => through(a, b, tag)))) +
			sum(tags.map((tag, i) => times(solid, (there) => meet(tag, there, 0)) + times(tags.slice(i + 1), (other) => meet(tag, other, -1)))),
		length: sum(runs.map(([a, b]) => distance(a, b))),
		// How much it has to shrink to fit the page. One that fits at full size reads as well as any smaller one.
		shrunk: Math.max((area.w + 100) / 700, (area.h + 100) / 420, 1)
	};
}

const isBoard = (part: Instance) => chipOf(part.kind)?.board !== undefined;

/** Two bends from one point to another, going round by either side of them. */
function detours(a: Point, b: Point): Point[][] {
	const by = (low: number, high: number) => [(low + high) / 2, low - 2 * GRID, high + 2 * GRID, low - 4 * GRID, high + 4 * GRID].map((v) => Math.round(v / GRID) * GRID);
	const bend = (points: Point[]) => points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
	return [
		...by(Math.min(a.x, b.x), Math.max(a.x, b.x)).map((x) => bend([a, { x, y: a.y }, { x, y: b.y }, b])),
		...by(Math.min(a.y, b.y), Math.max(a.y, b.y)).map((y) => bend([a, { x: a.x, y }, { x: b.x, y }, b]))
	];
}

/** What makes a drawing hard to read, as one number: less is better. */
function untidiness({ instances, wires }: Schematic): number {
	const runs = wires.flatMap((w) => w.points.slice(1).map((to, i) => [w.points[i], to] as const));
	const area = around([...instances.map((i) => instanceBounds(i)), ...runs.map(([a, b]) => box(a, b))]);
	const texts = instances.filter((i) => i.kind !== 'label' && i.kind !== 'ground').flatMap(print);
	let total = 0;
	for (const [i, [a, b]] of runs.entries()) {
		total += 0.3 * distance(a, b);
		total += 150 * texts.filter((text) => through(a, b, text)).length;
		for (const [c, d] of runs.slice(i + 1)) if (cross(a, b, c, d)) total += 120;
	}
	const tags = instances.filter((i) => i.kind === 'label').map((i) => instanceBounds(i));
	const under = [...instances.filter((i) => i.kind !== 'label').map(drawn), ...texts];
	total += 60 * tags.length + 150 * tags.filter((tag) => under.some((b) => meet(tag, b, 0))).length;
	// The page is about 700 by 420: what has to shrink to fit it loses its names.
	const spread = Math.max((area.w + 100) / 700, (area.h + 100) / 420);
	return total + 600 * spread + (spread > 1.6 ? 1500 : 0);
}

/** Whether a point is on a run of wire. */
const onRun = (p: Point, a: Point, b: Point) =>
	p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);

/** Whether a level run and an upright one go through each other. */
function cross(a: Point, b: Point, c: Point, d: Point): boolean {
	const through = (p: Point, q: Point, r: Point, t: Point) =>
		p.y === q.y && r.x === t.x && r.x > Math.min(p.x, q.x) && r.x < Math.max(p.x, q.x) && p.y > Math.min(r.y, t.y) && p.y < Math.max(r.y, t.y);
	return through(a, b, c, d) || through(c, d, a, b);
}

function lay(
	schematic: Schematic,
	connectivity: Connectivity,
	{ names: given = new Map(), supplies: feeding = new Set() }: Pick<Arrangement, 'names' | 'supplies'>,
	bySignal: boolean,
	upright: boolean
): { drawing: Schematic; askew: number } {
	const parts = schematic.instances.filter((part) => !isBoard(part));
	const pinsOf = (part: Instance) => definitionFor(part).pins;
	const netOf = (part: Instance, pin: PinDef) => connectivity.netOfPin.get(pinKey(part.id, pin.name)) ?? -1;
	const holds = (part: Instance) => part.kind === 'battery' || part.kind === 'supply' || feeding.has(part.id);
	const supplies = new Set(
		parts.filter(holds).flatMap((part) => {
			const pin = pinsOf(part).find((p) => p.name === 'plus' || part.kind === 'supply');
			return pin && !connectivity.nets[netOf(part, pin)]?.isGround ? [netOf(part, pin)] : [];
		})
	);

	// The boards, on the left, as the rows draw them; and the names they gave the nets on their headers.
	const boards = schematic.instances.filter(isBoard);
	const column = boards.length > 0 ? arrangeSchematic(schematic, connectivity, { names: given, supplies: feeding, boardsOnly: true }) : null;
	const headers = new Map<number, string>();
	if (column) {
		const drawn = buildConnectivity(column);
		for (const board of boards) {
			const rails = chipOf(board.kind)!.power?.rails ?? {};
			const same = chipOf(board.kind)!.joined ?? [];
			for (const pin of pinsOf(board)) {
				const net = netOf(board, pin);
				if (net < 0 || connectivity.nets[net].isGround) continue;
				if (Object.hasOwn(rails, same.find((list) => list.includes(pin.name))?.[0] ?? pin.name)) supplies.add(net);
				const there = drawn.netOfPin.get(pinKey(board.id, pin.name));
				const tag = column.instances.find((i) => i.kind === 'label' && drawn.netOfPin.get(pinKey(i.id, 'p')) === there);
				if (tag) headers.set(net, netNameOf(tag)!);
			}
		}
	}
	const kindOf = (net: number): Kind => {
		if (net < 0) return 'open';
		if (connectivity.nets[net].isGround) return 'ground';
		if (supplies.has(net)) return 'supply';
		return connectivity.nets[net].pins.length > 1 || given.has(net) ? 'signal' : 'open';
	};

	// Names, for the nets that are said rather than drawn: the given ones, and no new one like another.
	const names = new Map([...given, ...headers]);
	const taken = new Set([...parts.map(netNameOf), ...names.values()]);
	/** Nets that wear their name wherever they are: somebody's, and those a header is on. */
	const named = new Set(names.keys());
	let made = 0;
	const nameOf = (net: number): string => {
		if (connectivity.nets[net].isGround) return 'GND';
		if (!names.has(net)) {
			const source = parts.find((part) => holds(part) && pinsOf(part).some((pin) => netOf(part, pin) === net));
			let name = source ? String(netNameOf(source) ?? `${source.name}+`) : `N${++made}`;
			while (!source && taken.has(name)) name = `N${++made}`;
			taken.add(name);
			names.set(net, name);
		}
		return names.get(net)!;
	};

	const spots = (part: Instance) => pinsOf(part).map((pin) => ({ part, pin, net: netOf(part, pin), at: pinPosition(part, pin), out: facing(part, pin) }));

	/** How far out a ground goes from a side pin before it drops: past the names on the pins under it. */
	const reach = (there: ReturnType<typeof spots>, from: Point, out: Direction) =>
		there.some((q) => q.out === out && q.at.y > from.y && q.at.y - from.y < 2 * STUB && kindOf(q.net) === 'supply') ? STUB + 50 : STUB;

	/** All that a part takes up where it is: itself, its print, and what will hang on its pins. */
	const takes = (part: Instance): Box[] => [
		instanceBounds(part),
		...print(part),
		...spots(part).flatMap(({ net, at, out }, _, there) => {
			const step = STEP[out];
			const kind = kindOf(net);
			if (kind === 'open') return [];
			if (kind === 'ground') {
				const x = out === 'down' || out === 'up' ? at.x : at.x + step.x * reach(there, at, out);
				return [box(at, { x, y: at.y }), { x: x - 11, y: at.y, w: 22, h: out === 'down' ? 20 : 30 }];
			}
			if (kind === 'supply') {
				if (out === 'left' || out === 'right') return [box({ x: at.x, y: at.y - 8 }, { x: at.x + step.x * 46, y: at.y + 8 })];
				return [{ x: at.x - 22, y: out === 'up' ? at.y - 36 : at.y, w: 44, h: 36 }];
			}
			return [box(at, { x: at.x + step.x * 10, y: at.y + step.y * 10 })];
		})
	];

	// How far each part is from where a signal comes in.
	const signalPins = (part: Instance) => spots(part).filter(({ net }) => kindOf(net) === 'signal');
	const on = new Map<number, Instance[]>();
	for (const part of parts) {
		for (const net of new Set(signalPins(part).map((spot) => spot.net))) {
			on.set(net, [...(on.get(net) ?? []), part]);
		}
	}
	const givers = parts.filter((part) => comesIn(part) && !feeding.has(part.id));
	const depth = new Map<Instance, number>(givers.map((part) => [part, 0]));
	for (const queue = [...givers]; queue.length > 0; ) {
		const part = queue.shift()!;
		for (const { net } of signalPins(part)) {
			for (const next of on.get(net) ?? []) {
				if (depth.has(next)) continue;
				depth.set(next, depth.get(part)! + 1);
				queue.push(next);
			}
		}
	}

	/** How far along the signal each net is: that of the first part on it that the signal reaches. */
	const reached = new Map([...on].map(([net, there]) => [net, Math.min(...there.map((part) => depth.get(part) ?? Infinity))]));
	/**
	 * How far a two-ended part is from how it reads, standing this way: upright from a
	 * rail or to ground, and lying along the signal otherwise, the further end on the right.
	 */
	const askewness = (mine: ReturnType<typeof spots>): number => {
		if (mine.length !== 2 || !STOOD.includes(mine[0].part.kind)) return 0;
		if (mine.every((spot) => kindOf(spot.net) === 'signal')) {
			const [a, b] = mine;
			const [near, far] = reached.get(a.net)! <= reached.get(b.net)! ? [a, b] : [b, a];
			return reached.get(near.net)! < reached.get(far.net)! && far.out !== 'right' ? 1 : 0;
		}
		return mine.filter(({ net, out }) => (kindOf(net) === 'ground' && out !== 'down') || (kindOf(net) === 'supply' && out !== 'up')).length;
	};

	const placed: Instance[] = [];
	const filled: Box[] = column ? column.instances.map((i) => instanceBounds(i)) : [];
	let bounds: Box | null = column ? around([...filled, ...column.wires.flatMap((w) => w.points.map((p) => box(p, p)))]) : null;
	/** Nothing goes left of the boards. */
	const margin = bounds ? (bounds as Box).x + (bounds as Box).w + GAP : -Infinity;
	/** The pins already placed, by net. */
	const partners = new Map<number, Array<ReturnType<typeof spots>[number]>>();

	const put = (part: Instance) => {
		const mine = takes(part);
		placed.push(part);
		filled.push(...mine);
		bounds = bounds ? around([bounds, ...mine]) : around(mine);
		for (const spot of spots(part)) partners.set(spot.net, [...(partners.get(spot.net) ?? []), spot]);
	};

	/** A part turned one way and standing at the origin: every place for it is this, moved. */
	const shape = (part: Instance, turn: Turn) => {
		const proto = { ...part, ...turn, x: 0, y: 0 };
		const mine = takes(proto);
		return { proto, boxes: mine, outer: around(mine), spots: spots(proto) };
	};

	const settle = (part: Instance) => {
		/** How badly it sits here: long wires, wires that leave backwards, a drawing that grows. */
		const cost = ({ spots: mine, outer }: ReturnType<typeof shape>, x: number, y: number): number => {
			let total = upright ? 150 * askewness(mine) : 0;
			for (const spot of mine) {
				const kind = kindOf(spot.net);
				if (kind === 'ground') total += spot.out === 'down' ? 0 : spot.out === 'up' ? 250 : 40;
				if (kind === 'supply') total += spot.out === 'up' ? 0 : spot.out === 'down' ? 250 : 30;
				if (kind !== 'signal') continue;
				let best = Infinity;
				for (const q of partners.get(spot.net) ?? []) {
					const dx = q.at.x - (spot.at.x + x);
					const dy = q.at.y - (spot.at.y + y);
					const apart = Math.abs(dx) + Math.abs(dy);
					let d = apart;
					// Out of a pin, and then to the other: a wire that must turn back on itself is long and ugly.
					if (STEP[spot.out].x * dx + STEP[spot.out].y * dy <= 0) d += 50;
					if (STEP[q.out].x * -dx + STEP[q.out].y * -dy <= 0) d += 50;
					if (dx !== 0 && dy !== 0) d += 20;
					// A part stood upright is not reached round its own far side: a wire over the top and down reads as a loop.
					if (upright && STOOD.includes(part.kind) && STEP[spot.out].y * dy < 0) d += 100;
					// Pins on top of one another draw no wire at all, and read as nothing.
					if (apart < 20) d += 80;
					best = Math.min(best, d);
				}
				if (best < Infinity) total += best;
			}
			if (bounds) {
				const width = Math.max(bounds.x + bounds.w, outer.x + x + outer.w) - Math.min(bounds.x, outer.x + x);
				const height = Math.max(bounds.y + bounds.h, outer.y + y + outer.h) - Math.min(bounds.y, outer.y + y);
				// Wider than high is how a screen is.
				total += 0.5 * (width - bounds.w) + 0.9 * (height - bounds.h);
			}
			return total;
		};

		let best: { part: Instance; score: number } | null = null;
		const consider = (turned: ReturnType<typeof shape>, x: number, y: number) => {
			const score = cost(turned, x, y);
			if (best && score >= best.score) return;
			const free = turned.boxes.every((a) => {
				const there = { x: a.x + x, y: a.y + y, w: a.w, h: a.h };
				return there.x >= margin && !filled.some((b) => meet(there, b));
			});
			if (free) best = { part: { ...turned.proto, x, y }, score };
		};
		const turned = turns(part).map((turn) => shape(part, turn));
		// What feeds the circuit is joined to it by name alone: it stands on the left, as a battery is drawn,
		// with room between for the names that will hang off the parts there.
		if (bounds && holds(part) && signalPins(part).length === 0) {
			const { x: left, y: top } = bounds as Box;
			for (const one of turned) {
				consider(one, Math.floor((left - NAME_ROOM - one.outer.x - one.outer.w) / 20) * 20, Math.ceil((top - one.outer.y) / 20) * 20);
			}
		}
		for (const one of turned) {
			const tried = new Set<string>();
			for (const spot of one.spots) {
				if (kindOf(spot.net) !== 'signal') continue;
				for (const q of (partners.get(spot.net) ?? []).slice(0, 4)) {
					for (let dx = -200; dx <= 200; dx += 20) {
						for (let dy = -160; dy <= 160; dy += 20) {
							const x = Math.round((q.at.x + dx - spot.at.x) / GRID) * GRID;
							const y = Math.round((q.at.y + dy - spot.at.y) / GRID) * GRID;
							if (!tried.has(`${x},${y}`)) consider(one, x, y);
							tried.add(`${x},${y}`);
						}
					}
				}
			}
		}
		// The first part has nothing to be near: only the way it stands is to be chosen.
		if (upright && !bounds) for (const one of turned) consider(one, 0, 0);
		if (!best && bounds) {
			// Joined to nothing that is there yet: beside the drawing, or below it.
			const { x: left, y: top, w, h } = bounds as Box;
			for (const one of turned) {
				for (let step = 0; step < 40; step++) {
					consider(one, Math.ceil((left - one.outer.x + step * 40) / 20) * 20, Math.ceil((top + h + 3 * GAP - one.outer.y) / 20) * 20);
					consider(one, Math.ceil((left + w + 3 * GAP - one.outer.x) / 20) * 20, Math.ceil((top - one.outer.y + step * 40) / 20) * 20);
				}
			}
		}
		const found = best as { part: Instance } | null;
		const below = bounds as Box | null;
		put(found ? found.part : { ...turned[0].proto, y: below ? Math.ceil((below.y + below.h + 100) / 20) * 20 : 0 });
	};

	// The one with most to join first, then whatever is joined to most of what is there.
	const waiting = [...parts];
	const joins = (part: Instance) => signalPins(part).filter(({ net }) => partners.has(net)).length;
	while (waiting.length > 0) {
		const ranked = waiting
			.map((part, i) => ({ part, i, joined: joins(part), pins: signalPins(part).length }))
			.sort((a, b) => {
				const after = (depth.get(a.part) ?? 99) - (depth.get(b.part) ?? 99);
				const linked = Number(b.joined > 0) - Number(a.joined > 0);
				return (bySignal ? after || linked : linked) || b.pins - a.pins || b.joined - a.joined || after || a.i - b.i;
			});
		const next = ranked[0].part;
		waiting.splice(waiting.indexOf(next), 1);
		settle(next);
	}

	// What the drawing adds.
	const instances: Instance[] = [...(column?.instances ?? []), ...placed];
	const wires: Wire[] = [...(column?.wires ?? [])];
	let serial = instances.length + wires.length;
	const used = new Set([...parts, ...instances].map((part) => part.name));
	const designator = (prefix: string) => {
		let n = 1;
		while (used.has(`${prefix}${n}`)) n++;
		used.add(`${prefix}${n}`);
		return `${prefix}${n}`;
	};
	const wire = (points: Point[]) => {
		const made: Wire = { id: `${GENERATED}wire-${++serial}`, points: points.map((p) => ({ x: p.x, y: p.y })) };
		wires.push(made);
		return made;
	};
	const label = (point: Point, direction: Direction, net: number): Instance => ({
		id: `${GENERATED}label-${++serial}`,
		kind: 'label',
		name: designator('NET'),
		x: point.x,
		y: point.y,
		rotation: ROTATION_OF[direction],
		params: { ...defaultParams('label'), net: nameOf(net) }
	});
	const ground = (x: number, y: number): Instance => ({
		id: `${GENERATED}ground-${++serial}`,
		kind: 'ground',
		name: designator('GND'),
		x,
		y,
		rotation: 0,
		params: defaultParams('ground')
	});

	/** What a name would be laid over there: parts, their print, other names and symbols, wires under it. */
	const solid = [...(column?.instances ?? []).map(drawn), ...placed.flatMap((part) => [drawn(part), ...print(part)])];
	const covered = (tag: Instance, own: ReadonlySet<string>) => {
		const area = instanceBounds(tag);
		const others = [...solid, ...instances.slice((column?.instances.length ?? 0) + placed.length).map((i) => instanceBounds(i))];
		// Its own wire may end at it, not run under it.
		const crossed = wires.filter((w) => w.points.slice(1).some((p, i) => meet(area, box(w.points[i], p), own.has(w.id) ? -2 : 0)));
		return crossed.length + others.filter((b) => meet(area, b, 0)).length;
	};
	/** The first of the names that hides nothing, or the one that hides least. */
	const leastHiding = (tries: Instance[], own: ReadonlySet<string>) => {
		let chosen = { tag: tries[0], hides: Infinity };
		for (const tag of tries) {
			const hides = covered(tag, own);
			if (hides < chosen.hides) chosen = { tag, hides };
			if (hides === 0) break;
		}
		return chosen.tag;
	};

	/** A name that hides nothing at the end of a stub from one of these points of its net, with the stub drawn. */
	const standOff = (from: Point[], net: number, own: ReadonlySet<string>): Instance | null => {
		const taken = placed.flatMap(spots);
		// Not past the edges of the drawing: the whole of it would be shown smaller for one name.
		const edges = around([...instances.map((i) => instanceBounds(i)), ...wires.flatMap((w) => w.points.map((p) => box(p, p)))]);
		const inside = (b: Box) => b.x >= edges.x && b.y >= edges.y && b.x + b.w <= edges.x + edges.w && b.y + b.h <= edges.y + edges.h;
		for (const reach of [2 * GRID, 3 * GRID]) {
			for (const at of from) {
				for (const side of ['up', 'down', 'right', 'left'] as const) {
					const end = { x: at.x + STEP[side].x * reach, y: at.y + STEP[side].y * reach };
					const stub = box(at, end);
					// To touch another net's wire or pin is to join it, and to run along its own is not to stand off.
					const clear =
						!wires.some((w) => w.points.slice(1).some((p, i) => meet(stub, box(w.points[i], p), own.has(w.id) ? -1 : 0.5))) &&
						!taken.some((spot) => spot.net !== net && meet(stub, box(spot.at, spot.at), 0.5)) &&
						!solid.some((there) => through(at, end, there)) &&
						!wires.some((w) => own.has(w.id) && w.points.slice(1).some((p, i) => onRun(end, w.points[i], p)));
					if (!clear) continue;
					const tag = label(end, side, net);
					if (!inside(instanceBounds(tag)) || covered(tag, new Set()) > 0) continue;
					wire([at, end]);
					return tag;
				}
			}
		}
		return null;
	};

	for (const part of placed) {
		const there = spots(part);
		// Ground pins one under another down a side of a chip share one symbol.
		const shared = new Set<PinDef>();
		for (const side of ['left', 'right'] as const) {
			const down = there.filter((spot) => spot.out === side).sort((a, b) => a.at.y - b.at.y);
			let run: typeof down = [];
			const close = () => {
				if (run.length > 1) {
					const x = run[0].at.x + STEP[side].x * STUB;
					const low = run[run.length - 1].at.y + 2 * GRID;
					run.forEach(({ at: from, pin }, i) => {
						wire([from, { x, y: from.y }, { x, y: i + 1 < run.length ? run[i + 1].at.y : low }]);
						shared.add(pin);
					});
					instances.push(ground(x, low));
				}
				run = [];
			};
			for (const spot of down) {
				if (kindOf(spot.net) !== 'ground') close();
				else {
					if (run.length > 0 && spot.at.y - run[run.length - 1].at.y > 2 * STUB) close();
					run.push(spot);
				}
			}
			close();
		}
		for (const { net, pin, at: from, out } of there) {
			const kind = kindOf(net);
			if (kind === 'supply') {
				// The way the pin points, unless that hides something and another does not.
				const tag = leastHiding([label(from, out, net), label(from, 'right', net), label(from, 'left', net)], new Set());
				// A pin in the middle of a top edge, under the part's own name: a step aside clears it.
				const aside =
					out === 'up' && covered(tag, new Set()) > 0
						? [-2, 2].map((by) => [from, { x: from.x, y: from.y - GRID }, { x: from.x + by * GRID, y: from.y - GRID }]).find((path) => covered(label(path[2], 'up', net), new Set()) === 0)
						: undefined;
				if (aside) wire(aside);
				instances.push(aside ? label(aside[2], 'up', net) : tag);
			} else if (kind === 'ground' && !shared.has(pin)) {
				const end = out === 'down' || out === 'up' ? from : { x: from.x + STEP[out].x * reach(there, from, out), y: from.y };
				const low = out === 'down' ? { x: end.x, y: end.y + GRID } : { x: end.x, y: end.y + 2 * GRID };
				if (out !== 'down') wire(out === 'up' ? [from, { x: from.x + 3 * GRID, y: from.y }, { x: from.x + 3 * GRID, y: low.y }] : [from, end, low]);
				instances.push(ground(out === 'up' ? from.x + 3 * GRID : low.x, low.y));
			}
		}
	}

	// Signal nets as wires, the short ones first.
	const nets = [...new Set(placed.flatMap((part) => signalPins(part).map((spot) => spot.net)))]
		.map((net) => ({ net, pins: placed.flatMap((part) => spots(part).filter((spot) => spot.net === net)) }))
		.map((net) => ({ ...net, size: around(net.pins.map((spot) => box(spot.at, spot.at))) }))
		.sort((a, b) => a.size.w + a.size.h - (b.size.w + b.size.h) || a.net - b.net);
	const crossings = (path: Point[], own: ReadonlySet<string>) => {
		let count = 0;
		for (let i = 1; i < path.length; i++) {
			const [a, b] = [path[i - 1], path[i]];
			for (const other of wires) {
				if (own.has(other.id)) continue;
				for (let j = 1; j < other.points.length; j++) {
					const [c, d] = [other.points[j - 1], other.points[j]];
					const flat = a.y === b.y && c.x === d.x && c.x > Math.min(a.x, b.x) && c.x < Math.max(a.x, b.x) && a.y > Math.min(c.y, d.y) && a.y < Math.max(c.y, d.y);
					const tall = a.x === b.x && c.y === d.y && a.x > Math.min(c.x, d.x) && a.x < Math.max(c.x, d.x) && c.y > Math.min(a.y, b.y) && c.y < Math.max(a.y, b.y);
					if (flat || tall) count++;
				}
			}
		}
		return count;
	};
	const length = (path: Point[]) => path.slice(1).reduce((sum, p, i) => sum + distance(path[i], p), 0);

	const words = [...[...(column?.instances ?? []), ...placed].flatMap(print), ...instances.filter((i) => i.kind === 'label').map((i) => instanceBounds(i))];
	/** The pieces each net is in once the wires are drawn: one, unless a wire would not go. */
	const pieces: Array<{ net: number; groups: Array<{ pins: typeof nets[number]['pins']; wires: Wire[] }> }> = [];
	for (const { net, pins } of nets) {
		// Names on legs as close as a display's would lie on one another: a longer way is better than one.
		const [longest, most] = pins.some((spot) => closeLegged(spot.part)) ? [4, 12] : [1.6, 2];
		const own = new Set<string>();
		/** Pairs no wire was found for. */
		const refused = new Set<string>();
		type Pair = { from: (typeof pins)[number]; to: (typeof pins)[number] };
		/** A wire for the pair, if one is clean enough: clear of what is printed, unless `over`. */
		const join = ({ from, to }: Pair, over: boolean): Wire | null => {
			const pair = `${over} ${pinKey(from.part.id, from.pin.name)} ${pinKey(to.part.id, to.pin.name)}`;
			if (refused.has(pair)) return null;
			refused.add(pair);
			const options = { grid: GRID, ignoreWires: own };
			const drawing = { instances, wires };
			const overPrint = (path: Point[]) => path.slice(1).some((p, i) => words.some((text) => through(path[i], p, text)));
			const clean = (path: Point[]) =>
				path.length > 1 &&
				length(path) <= longest * distance(from.at, to.at) + 120 &&
				crossings(path, own) <= most &&
				!crossesBody(drawing, path, options) &&
				!joinsSomething(drawing, path, options) &&
				(over || !overPrint(path));
			// The router takes the shortest way and knows nothing of print: where that will not do, the ways round.
			const found = routeWire(drawing, from.at, to.at, options);
			const path = clean(found) ? found : over ? undefined : detours(from.at, to.at).find(clean);
			return path ? wire(path) : null;
		};
		const groups: Array<{ pins: typeof pins; wires: Wire[] }> = [];
		const left = [...pins].sort((a, b) => a.at.x - b.at.x || a.at.y - b.at.y);
		while (left.length > 0) {
			const group = { pins: [left.shift()!], wires: [] as Wire[] };
			groups.push(group);
			const grow = () => {
				const pairs = group.pins.flatMap((from) => left.map((to) => ({ from, to }))).sort((a, b) => distance(a.from.at, a.to.at) - distance(b.from.at, b.to.at));
				// A wire over print reads better than two names that stand for it.
				for (const over of [false, true]) {
					for (const pair of pairs) {
						const made = join(pair, over);
						if (!made) continue;
						own.add(made.id);
						group.wires.push(made);
						group.pins.push(pair.to);
						left.splice(left.indexOf(pair.to), 1);
						return true;
					}
				}
				return false;
			};
			while (grow());
		}
		pieces.push({ net, groups });
	}

	for (const { net, groups } of pieces) {
		// A net drawn whole needs its name only where somebody gave it one, or a header is on it.
		if (groups.length === 1 && !named.has(net)) continue;
		for (const group of groups) {
			const own = new Set(group.wires.map((w) => w.id));
			const spotsByX = [...group.pins].sort((a, b) => b.at.x - a.at.x || a.at.y - b.at.y);
			// Along its wires too, standing off a level run and beside an upright one.
			const along = group.wires.flatMap((w) =>
				w.points.slice(1).flatMap((to, i) => {
					const from = w.points[i];
					const steps = Math.floor(distance(from, to) / GRID);
					const sides: Direction[] = from.y === to.y ? ['up', 'down'] : ['right', 'left'];
					return Array.from({ length: Math.max(0, steps - 1) }, (_, k) => ({
						x: from.x + Math.sign(to.x - from.x) * (k + 1) * GRID,
						y: from.y + Math.sign(to.y - from.y) * (k + 1) * GRID
					})).flatMap((point) => sides.map((side) => ({ point, side })));
				})
			);
			const tries: Instance[] = [
				...along.map(({ point, side }) => label(point, side, net)),
				...spotsByX.flatMap((spot) => (['right', 'up', 'down', 'left'] as const).map((side) => label(spot.at, side, net)))
			];
			// Room or not, it is named.
			const beside = leastHiding([...tries, label(spotsByX[0].at, spotsByX[0].out, net)], own);
			// Where the wire leaves no place for it, it is stood off the wire on a short one of its own.
			const off = covered(beside, own) > 0 ? standOff([...along.map(({ point }) => point), ...spotsByX.map((spot) => spot.at)], net, own) : null;
			instances.push(off ?? beside);
		}
	}

	const settled = { ...schematic, instances, wires, groups: [] };
	return {
		drawing: { ...settled, wires: tidiedWires(settled, () => `${GENERATED}wire-${++serial}`) },
		askew: placed.reduce((sum, part) => sum + askewness(spots(part)), 0)
	};
}
