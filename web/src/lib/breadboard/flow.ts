/**
 * Current on a board: the dots along its jumpers and legs, by the rules of the
 * dots on a drawing's wires.
 *
 * A jumper carries what the pins beyond it take, so it has a current where one
 * side of it has a figure for every pin and no other way round to the rest. A
 * strip shows none. Legs show it where they can be seen: the leads of a part
 * that bends to fit, and a battery's.
 */

import { leadTerms, type Compiled } from '../current';
import { definitionFor, type Instance, type Point, type Schematic } from '../schematic/model';
import { dotLook, DOT_SPACING, isFlowing, type AnimationState } from '../schematic/animate';
import type { FlowFrame } from '../schematic/flow';
import { buildRuns, dotRow, pieceDots, type Leg, type Run, type Terms } from '../schematic/runs';
import { jumperPath, type Body } from './edit';
import { bodyOn, edges, type Body as PartOutlines } from './bodies';
import { stripOf } from './board';
import { partBody } from './draw';
import { footprintFor } from './footprints';
import type { Breadboard, LegEnd } from './lower';
import { batterySnaps, endPoint, type Table } from './table';

/** Where a leg of a run lies on the conductor it is a stretch of: what the 3D view draws along its own wire. */
export interface Stretch {
	/** A jumper's id, or a part's. */
	id: string;
	/** For a part's lead, the hole it goes into; the conductor runs from there. */
	hole: Point | null;
	/** How far along the conductor the leg starts, and how long the conductor is. */
	from: number;
	total: number;
}

export interface BoardPaths {
	runs: Run[];
	stretches: Map<string, Stretch>;
	/** Whether a place on a jumper is under a part. */
	covered(x: number, y: number): boolean;
}

/** The dots of a run of a board at one frame. */
export interface BoardCurrent {
	paths: BoardPaths;
	animation: AnimationState;
	frame: FlowFrame;
	scale: number;
}

interface Edge {
	/** The strip or pin at each end; positive current goes from `a` to `b`. */
	a: string;
	b: string;
}

const pinNode = (part: string, pin: string) => `pin:${part}:${pin}`;

/** A lead shorter than this has no room for a dot: the part stands over its holes. */
const SHORTEST = 4;

export function boardPaths(
	table: Table,
	schematic: Schematic,
	breadboard: Breadboard,
	compiled: Compiled,
	elementNames: readonly string[]
): BoardPaths {
	const elements = new Map(elementNames.map((name, index) => [name, index] as const));
	const instances = new Map(schematic.instances.filter((i) => i.kind !== 'probe').map((i) => [i.id, i] as const));
	const boards = new Set(breadboard.boards.map((board) => board.id));
	/** A hole is its strip; a socket is its holder's pin. */
	const nodeOf = (end: LegEnd): string | null => {
		if (!('on' in end)) return null;
		return boards.has(end.on) ? `${end.on}:${stripOf(end.hole)}` : pinNode(end.on, end.hole);
	};

	const edges: Edge[] = [];
	const next = new Map<string, Array<{ to: string; edge: Edge }>>();
	const link = (a: string, b: string): Edge => {
		const edge = { a, b };
		edges.push(edge);
		for (const [from, to] of [[a, b], [b, a]]) {
			const list = next.get(from);
			if (list) list.push({ to, edge });
			else next.set(from, [{ to, edge }]);
		}
		return edge;
	};

	const jumpers = breadboard.jumpers.flatMap((jumper) => {
		const [a, b] = [nodeOf(jumper.from), nodeOf(jumper.to)];
		const path = jumperPath(table, jumper);
		return a && b && path ? [{ id: jumper.id, edge: link(a, b), path }] : [];
	});

	const leads: Array<{ part: Instance; leg: string; edge: Edge; hole: Point; to: Point }> = [];
	for (const placement of breadboard.placements) {
		const part = instances.get(placement.part);
		const footprint = part && footprintFor(part);
		if (!part || !footprint) continue;
		const battery = part.kind === 'battery' ? table.batteries.get(part.id) : undefined;
		const at = footprint.legs.map((leg) => {
			const end = placement.legs[leg.name];
			return end ? endPoint(table, end) : null;
		});
		// The body itself, not the reach of a press on it, which takes in the legs.
		const body = footprint.shape.kind === 'flexible' && at.every((p) => p !== null) ? bodyOn(part, at as Point[]) : null;
		footprint.legs.forEach((leg, i) => {
			const end = placement.legs[leg.name];
			const node = end && nodeOf(end);
			// A leg that only holds a board up is joined to nothing.
			if (!node || !leg.pin) return;
			const edge = link(node, pinNode(part.id, leg.pin));
			const hole = at[i];
			if (!hole) return;
			if (battery) {
				const snaps = batterySnaps(battery);
				leads.push({ part, leg: leg.name, edge, hole, to: leg.name === 'minus' ? snaps.minus : snaps.plus });
				return;
			}
			const other = footprint.shape.kind === 'flexible' ? at[1 - i] : null;
			if (other) leads.push({ part, leg: leg.name, edge, hole, to: reach(hole, other, body) });
		});
	}

	/** What each pin takes of each element, or null where the run has no figure for it. */
	const takes = new Map<string, Array<[number, number]> | null>();
	const taken = (node: string): Array<[number, number]> | null => {
		if (!node.startsWith('pin:')) return [];
		let found = takes.get(node);
		if (found === undefined) {
			const [, id, ...rest] = node.split(':');
			const instance = instances.get(id);
			const pin = rest.join(':');
			const terms = instance && definitionFor(instance).pins.some((p) => p.name === pin) ? leadTerms(instance, pin, compiled) : null;
			found = terms?.every((t) => elements.has(t.element)) ? terms.map((t) => [elements.get(t.element)!, t.factor]) : null;
			takes.set(node, found);
		}
		return found;
	};

	/** What the pins on one side of an edge take, or null where one has no figure or the side reaches round. */
	const beyond = (edge: Edge, start: string, other: string): Map<number, number> | null => {
		const seen = new Set([start]);
		const queue = [start];
		const sum = new Map<number, number>();
		let known = true;
		for (let i = 0; i < queue.length; i++) {
			const terms = taken(queue[i]);
			if (!terms) known = false;
			else for (const [element, factor] of terms) sum.set(element, (sum.get(element) ?? 0) + factor);
			for (const { to, edge: by } of next.get(queue[i]) ?? []) {
				if (by === edge || seen.has(to)) continue;
				if (to === other) return null;
				seen.add(to);
				queue.push(to);
			}
		}
		return known ? sum : null;
	};

	/** The current of an edge, from `a` to `b`; null where there is no figure or it is nothing. */
	const carried = (edge: Edge): Terms | null => {
		if (edge.a === edge.b) return null;
		const far = beyond(edge, edge.b, edge.a);
		const near = far ? null : beyond(edge, edge.a, edge.b);
		const sum = far ?? near;
		if (!sum) return null;
		const terms = [...sum].filter(([, factor]) => factor !== 0).map(([element, factor]) => [element, far ? factor : -factor] as const);
		return terms.length > 0 ? terms : null;
	};

	const legs: Leg[] = [];
	const stretches = new Map<string, Stretch>();
	const add = (key: string, a: Point, b: Point, from: string, to: string, terms: Terms) =>
		legs.push({ key, ax: a.x, ay: a.y, bx: b.x, by: b.y, from, to, wire: null, terms });

	for (const { id, edge, path } of jumpers) {
		const terms = carried(edge);
		if (!terms) continue;
		const lengths = path.slice(1).map((point, i) => Math.hypot(point.x - path[i].x, point.y - path[i].y));
		const total = lengths.reduce((sum, length) => sum + length, 0);
		let along = 0;
		lengths.forEach((length, i) => {
			const key = `j:${id}#${i}`;
			add(key, path[i], path[i + 1], i === 0 ? edge.a : `${id}@${i}`, i === lengths.length - 1 ? edge.b : `${id}@${i + 1}`, terms);
			stretches.set(key, { id, hole: null, from: along, total });
			along += length;
		});
	}
	for (const { part, leg, edge, hole, to } of leads) {
		const total = Math.hypot(to.x - hole.x, to.y - hole.y);
		const terms = total >= SHORTEST ? carried(edge) : null;
		if (!terms) continue;
		const key = `i:${part.id}:${leg}`;
		// Both leads end at the part, so that one current through it is one row.
		add(key, hole, to, edge.a, `c:${part.id}`, terms);
		stretches.set(key, { id: part.id, hole, from: 0, total });
	}

	// One row goes on through a place only where all that arrives leaves by one
	// way: a strip with two things in it, a bend, or a part with two pins.
	const runs = buildRuns(legs, (point) => {
		if (point.startsWith('c:')) return definitionFor(instances.get(point.slice(2))!).pins.length === 2;
		return (next.get(point)?.length ?? 2) === 2;
	});

	const bodies: Body[] = breadboard.placements.flatMap((placement) => {
		const part = instances.get(placement.part);
		const body = part && partBody(table, placement, part);
		return body ? [body] : [];
	});
	const covered = (x: number, y: number) =>
		bodies.some(({ bounds, hit }) => x >= bounds.x && x <= bounds.x + bounds.w && y >= bounds.y && y <= bounds.y + bounds.h && hit({ x, y }, 0));

	return { runs, stretches, covered };
}

/** Where a lead from a hole towards the other goes into the part's body. */
function reach(from: Point, to: Point, body: PartOutlines | null): Point {
	const STEPS = 40;
	const under = (at: Point) => body?.outlines.some((outline) => edges(outline).every((edge) => edge.at - (at.x * edge.x + at.y * edge.y) >= 0));
	for (let i = 0; i < STEPS; i++) {
		const at = { x: from.x + ((to.x - from.x) * i) / STEPS, y: from.y + ((to.y - from.y) * i) / STEPS };
		if (under(at)) return at;
	}
	return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

/** How a run's dots are drawn at this frame; null where it shows none. */
function lookOfRun({ animation, frame, scale }: BoardCurrent, run: Run): ReturnType<typeof dotLook> {
	// Until the envelope exists, the instant's own current stands in.
	const held = animation.level.get(run.key);
	return dotLook(held ?? Math.abs(frame.runCurrent.get(run.key) ?? 0), held === undefined ? 1 : (animation.glow.get(run.key) ?? 0), scale);
}

const phaseOf = ({ animation }: BoardCurrent, run: Run): number => animation.phase.get(run.key) ?? run.follows[0]?.shift ?? 0;

/** Every dot of a board's current at this frame, with the leg it is on. */
export function currentDots(current: BoardCurrent, each: (x: number, y: number, radius: number, alpha: number, leg: Leg) => void): void {
	const { paths } = current;
	for (const run of paths.runs) {
		const look = lookOfRun(current, run);
		if (!look) continue;
		const row = dotRow(run, phaseOf(current, run), DOT_SPACING);
		for (const piece of run.pieces) {
			const lead = piece.leg.key.startsWith('i:');
			pieceDots(run, piece, row, (x, y) => {
				if (lead || !paths.covered(x, y)) each(x, y, look.radius, look.alpha, piece.leg);
			});
		}
	}
}

/** How much of a run's level its current is at before it is plain which way it goes. */
const PLAIN = 0.25;
/** The travel owed to a row, in table units, that says the same of one between two bursts. */
const OWED = 0.5;

/**
 * Which way along a run its current goes at this frame, 1 or -1: less than a
 * whole one as it turns, so that what points along it does not jump. Between
 * two bursts nothing flows, and it is the way the dots still glide.
 */
function headingOf({ animation, frame, scale }: BoardCurrent, run: Run): number {
	const now = frame.runCurrent.get(run.key) ?? 0;
	const share = isFlowing(now, scale) ? now / (PLAIN * (animation.level.get(run.key) ?? Math.abs(now))) : (animation.pending.get(run.key) ?? 0) / OWED;
	return Math.min(Math.max(share, -1), 1);
}

/** How a leg's dots are to be drawn at a frame. */
export interface LegCurrent {
	/** A place `u` along the leg's conductor is at `start + way * u` along its run, where the dots are at `phase` and every spacing from it. */
	start: number;
	way: 1 | -1;
	phase: number;
	/** How strong its current is, and how much there is to see of a row that has stopped: 0 to 1. */
	strength: number;
	shown: number;
	/** Which way along the conductor the current goes, 1 or -1, or between as it turns. */
	heading: number;
}

/** Each leg with current at this frame, for a view that spaces and draws its own dots. */
export function currentLegs(current: BoardCurrent, each: (leg: Leg, how: LegCurrent) => void): void {
	for (const run of current.paths.runs) {
		const look = lookOfRun(current, run);
		if (!look) continue;
		const phase = phaseOf(current, run);
		const heading = headingOf(current, run);
		const shown = Math.min(current.animation.glow.get(run.key) ?? 1, 1);
		for (const { leg, at, length, dx, dy } of run.pieces) {
			const way = dx * (leg.bx - leg.ax) + dy * (leg.by - leg.ay) < 0 ? -1 : 1;
			const from = current.paths.stretches.get(leg.key)!.from;
			each(leg, { start: (way > 0 ? at : at + length) - way * from, way, phase, strength: look.strength, shown, heading: way * heading });
		}
	}
}
