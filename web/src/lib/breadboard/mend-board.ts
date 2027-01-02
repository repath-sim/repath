/**
 * A breadboard after parts were added, taken away or joined another way on the
 * schematic: what is still right stays in its holes. A part that is gone goes
 * with the jumpers that were for it alone, a jumper that joins what is now
 * apart is pulled, and only what is new is placed and wired.
 */

import { definitionFor, type Instance, type Point, type Schematic } from '../schematic/model';
import { pinKey } from '../schematic/nets';
import { stripOf } from './board';
import { footprintFor } from './footprints';
import { holeKey, type Breadboard, type Jumper, type LegEnd } from './lower';
import { drain, layOut, type Unplaced } from './place';
import { placeOf } from './room';

/** What a board has to be: its parts, and the net of each of their pins by `pinKey`. */
export interface Wanted {
	instances: readonly Instance[];
	nets: ReadonlyMap<string, string>;
	/** The net of 0 V. */
	ground: string;
	supplies: readonly string[];
}

/** How many parts are moved to another strip, one after another, to free a hole for what is new. */
const MOST_MOVED = 4;

/** Every conductor a hole can be in: a strip or a rail, or a socket by itself. */
function nodesOf(breadboard: Breadboard): (end: LegEnd) => string | null {
	const boards = new Set(breadboard.boards.map((board) => board.id));
	return (end) => (!('on' in end) ? null : boards.has(end.on) ? `${end.on}/${stripOf(end.hole)}` : holeKey(end.on, end.hole));
}

const isRail = (node: string) => / [+-]$/.test(node);

/** The jumpers without those that lead from one of these strips to nothing. Rails keep theirs: they are fed for what may come. */
function pruned(jumpers: readonly Jumper[], from: Iterable<string>, used: ReadonlySet<string>, nodeOf: (end: LegEnd) => string | null): Jumper[] {
	let kept = [...jumpers];
	const queue = [...from];
	for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
		if (used.has(node) || isRail(node)) continue;
		const ends = kept.filter((jumper) => nodeOf(jumper.from) === node || nodeOf(jumper.to) === node);
		if (ends.length !== 1) continue;
		kept = kept.filter((jumper) => jumper !== ends[0]);
		for (const end of [ends[0].from, ends[0].to]) {
			const other = nodeOf(end);
			if (other !== null && other !== node) queue.push(other);
		}
	}
	return kept;
}

/** Give every place that is joined to one with a net the net that most of its joints lead to, from the surest on. */
export function spreadNets(label: Map<string, string>, joints: ReadonlyArray<readonly [string | null, string | null]>): void {
	for (;;) {
		const votes = new Map<string, Map<string, number>>();
		for (const [a, b] of joints) {
			for (const [node, other] of [[a, b], [b, a]]) {
				const net = other === null ? undefined : label.get(other);
				if (node === null || net === undefined || label.has(node)) continue;
				if (!votes.has(node)) votes.set(node, new Map());
				votes.get(node)!.set(net, (votes.get(node)!.get(net) ?? 0) + 1);
			}
		}
		let best: { node: string; net: string; count: number } | undefined;
		for (const [node, by] of votes) for (const [net, count] of by) if (!best || count > best.count) best = { node, net, count };
		if (!best) return;
		label.set(best.node, best.net);
	}
}

/**
 * `breadboard` made into the board of `wanted`, or null when there is no room
 * or no hole left for what is new. `before` is the parts it has now; `taken`,
 * the holes that probes are in.
 */
export function mendBoard(
	before: Schematic,
	breadboard: Breadboard,
	{ instances, nets, ground, supplies }: Wanted,
	taken: ReadonlySet<string>,
	newId: () => string
): Breadboard | null {
	if (breadboard.boards.length === 0) return null;
	const nodeOf = nodesOf(breadboard);
	const parts = new Map(instances.map((part) => [part.id, part]));
	const was = new Map(before.instances.map((part) => [part.id, part]));
	const sameLegs = (a: Instance, b: Instance) =>
		a.kind === b.kind && JSON.stringify([footprintFor(a)?.shape, footprintFor(a)?.legs]) === JSON.stringify([footprintFor(b)?.shape, footprintFor(b)?.legs]);

	const touched = new Set<string>();
	const were = new Map<string, Point[]>();
	const lift = (id: string) => {
		const placement = breadboard.placements.find((p) => p.part === id)!;
		for (const end of Object.values(placement.legs)) {
			const node = nodeOf(end);
			if (node !== null) touched.add(node);
		}
		were.set(id, Object.values(placement.legs).flatMap((end) => placeOf(breadboard, end) ?? []));
	};

	let placements = breadboard.placements.filter(({ part }) => {
		const now = parts.get(part);
		const stays = now !== undefined && was.has(part) && sameLegs(was.get(part)!, now);
		if (!stays) lift(part);
		return stays;
	});

	/** The nets in each strip, by the legs in it. */
	const legsIn = (placements: Breadboard['placements']) => {
		const found = new Map<string, Array<{ part: Instance; net: string }>>();
		for (const { part: id, legs } of placements) {
			const part = parts.get(id)!;
			for (const leg of footprintFor(part)?.legs ?? []) {
				const node = legs[leg.name] && nodeOf(legs[leg.name]);
				const net = leg.pin ? nets.get(pinKey(id, leg.pin)) : `${id} ${leg.name}`;
				if (node && net !== undefined) found.set(node, [...(found.get(node) ?? []), { part, net }]);
			}
		}
		return found;
	};
	// Two legs in one strip that are apart now: one has to come out, of the part that is easier to move.
	for (const legs of legsIn(placements).values()) {
		const weight = new Map<string, number>();
		for (const { part, net } of legs) weight.set(net, (weight.get(net) ?? 0) + (footprintFor(part)!.shape.kind === 'rigid' ? 10 : 1));
		if (weight.size < 2) continue;
		const stays = [...weight].sort((a, b) => b[1] - a[1])[0][0];
		for (const { part, net } of legs) {
			if (net === stays || were.has(part.id)) continue;
			lift(part.id);
			placements = placements.filter((p) => p.part !== part.id);
		}
	}

	for (let moved = 0; ; moved++) {
		const made = laid(placements);
		if (!('unplaced' in made)) return { ...breadboard, ...made };
		// A strip with no hole left: one of its parts goes to another strip, and a jumper takes its hole.
		const full = made.full ?? [];
		const legs = [...legsIn(placements).values()].flat();
		const easy = (part: Instance) => definitionFor(part).pins.length + (footprintFor(part)!.shape.kind === 'rigid' ? 10 : 0);
		const [out] = legs.filter(({ net }) => full.includes(net)).map(({ part }) => part).sort((one, other) => easy(one) - easy(other));
		if (!out || moved === MOST_MOVED) return null;
		lift(out.id);
		placements = placements.filter((p) => p.part !== out.id);
	}

	/** The board with these parts where they are, and the rest placed among them. */
	function laid(staying: Breadboard['placements']): Breadboard | Unplaced {
		// What each conductor is now: by what is in it, and one with jumpers alone by where most of them lead.
		const held = legsIn(staying);
		const label = new Map<string, string>();
		for (const [node, [{ net }]] of held) label.set(node, net);
		let jumpers = breadboard.jumpers.filter((jumper) => {
			const gone = [jumper.from, jumper.to].some((end) => {
				if (!('on' in end) || breadboard.boards.some((board) => board.id === end.on)) return false;
				const net = parts.has(end.on) ? nets.get(pinKey(end.on, end.hole)) : undefined;
				if (net !== undefined) label.set(nodeOf(end)!, net);
				return net === undefined;
			});
			if (gone) for (const end of [jumper.from, jumper.to]) if (nodeOf(end)) touched.add(nodeOf(end)!);
			return !gone;
		});
		const ends = jumpers.map((jumper) => [nodeOf(jumper.from), nodeOf(jumper.to)] as const);
		spreadNets(label, ends);
		jumpers = jumpers.filter((jumper, i) => {
			const [a, b] = ends[i];
			const apart = a !== null && b !== null && label.has(a) && label.has(b) && label.get(a) !== label.get(b);
			if (apart) for (const node of [a, b]) touched.add(node);
			return !apart;
		});
		const sockets = [...label.keys()].filter((node) => !node.includes('/'));
		// Those of a part that is placed again wait for it: it may come back to the same strip.
		const waiting = new Set(breadboard.placements.filter((p) => were.has(p.part) && parts.has(p.part)).flatMap((p) => Object.values(p.legs).flatMap((end) => nodeOf(end) ?? [])));
		jumpers = pruned(jumpers, [...touched].filter((node) => !waiting.has(node)), new Set([...held.keys(), ...sockets, ...waiting]), nodeOf);

		const layout = drain(
			layOut({
				schematic: { ...before, instances: [...instances], wires: [], groups: [] },
				netOf: (part, pin) => nets.get(pinKey(part.id, pin))!,
				ground: [...nets.values()].includes(ground) ? ground : null,
				supplies,
				wired: () => false,
				newId,
				onto: { breadboard: { ...breadboard, placements: staying, jumpers }, taken, were }
			})
		);
		if ('unplaced' in layout) return layout;
		return { ...layout, jumpers: pruned(layout.jumpers, waiting, new Set([...legsIn(layout.placements).keys(), ...sockets]), nodeOf) };
	}
}
