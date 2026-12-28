/**
 * Several parts and jumpers of a board handled as one: what goes together,
 * what a box encloses, and where the whole group can go next.
 *
 * A group is held by the points of its holes, not their names, so it can be
 * put down on other boards, or in another document.
 */

import type { Rect } from '../canvas/geometry';
import { later } from '../i18n';
import type { Instance, Point, Rotation, Schematic } from '../schematic/model';
import { COLUMNS, PITCH, holeAtOffset, parseHole, stripOf } from './board';
import { clash, covers, bodyOn, type Body } from './bodies';
import { footprintFor } from './footprints';
import { holeKey, type Breadboard, type Jumper, type JumperColour, type LegEnd, type Placement } from './lower';
import { bodiesOn, placeOf } from './room';
import { endPoint, holeAt, type Table } from './table';

/**
 * One end of a group. In a board's hole it is where that hole was, with the
 * strip it was in, so the move can keep together what was together. In the
 * air it is only a point. In a socket it stays where it is.
 */
export type Held =
	| { at: Point; strip: string; rail: '+' | '-' | null }
	| { at: Point }
	| { socket: { on: string; hole: string } };

export interface Group {
	parts: Array<{ part: string; rotation: Rotation; legs: Record<string, Held> }>;
	jumpers: Array<{ id: string; colour: JumperColour; from: Held; to: Held; bends?: Point[] }>;
}

export interface Laid {
	placements: Placement[];
	jumpers: Jumper[];
}

/** A step over the lattice, in whole pitches. */
export interface Shift {
	col: number;
	row: number;
}

const stripId = (on: string, hole: string): string => `${on}:${stripOf(hole)}`;

function hold(table: Table, breadboard: Breadboard, end: LegEnd): Held | null {
	if (!('on' in end)) return { at: { x: end.x, y: end.y } };
	const at = endPoint(table, end);
	if (!breadboard.boards.some((board) => board.id === end.on)) return { socket: { on: end.on, hole: end.hole } };
	const place = parseHole(end.hole);
	return at && place ? { at, strip: stripId(end.on, end.hole), rail: place.kind === 'rail' ? place.sign : null } : null;
}

/**
 * The jumpers that go with these parts: those picked, and those with both ends
 * in a terminal strip or a socket that one of the parts is in.
 */
export function carriedJumpers(breadboard: Breadboard, parts: ReadonlySet<string>, picked: ReadonlySet<string>): Jumper[] {
	const strips = new Set<string>();
	for (const placement of breadboard.placements) {
		if (!parts.has(placement.part)) continue;
		for (const end of Object.values(placement.legs)) {
			// A rail is the whole board's, not the part's.
			if ('on' in end && parseHole(end.hole)?.kind === 'terminal') strips.add(stripId(end.on, end.hole));
		}
	}
	const held = (end: LegEnd) => 'on' in end && (parts.has(end.on) || strips.has(stripId(end.on, end.hole)));
	return breadboard.jumpers.filter((jumper) => picked.has(jumper.id) || (held(jumper.from) && held(jumper.to)));
}

const probeIds = (schematic: Schematic) => new Set(schematic.instances.filter((i) => i.kind === 'probe').map((i) => i.id));

/** Where an end is, for a probe and a leg to be at one place: a hole, or a point in the air. */
const whereIs = (end: LegEnd): string => ('on' in end ? holeKey(end.on, end.hole) : `${end.x},${end.y}`);

/**
 * The probes clipped onto legs that `moved` takes elsewhere, each as it goes
 * with its leg: into the same hole, or into the air and back. A probe that
 * `moved` puts somewhere else itself goes there instead.
 */
export function carriedProbes(schematic: Schematic, breadboard: Breadboard, moved: readonly Placement[]): Placement[] {
	const probes = probeIds(schematic);
	const to = new Map<string, LegEnd>();
	const taken = new Set<string>();
	for (const next of moved) {
		const now = breadboard.placements.find((placement) => placement.part === next.part);
		for (const [leg, end] of Object.entries(now?.legs ?? {})) {
			const after = next.legs[leg];
			if (!after || whereIs(after) === whereIs(end)) continue;
			if (probes.has(next.part)) taken.add(next.part);
			else to.set(whereIs(end), after);
		}
	}
	if (to.size === 0) return [];
	return breadboard.placements.flatMap((placement) => {
		if (!probes.has(placement.part) || taken.has(placement.part)) return [];
		const legs = Object.entries(placement.legs).map(([leg, end]) => {
			const after = to.get(whereIs(end));
			return { leg, after, end: after ? { ...after } : end };
		});
		return legs.some(({ after }) => after) ? [{ ...placement, legs: Object.fromEntries(legs.map(({ leg, end }) => [leg, end])) }] : [];
	});
}

/** The hole where a probe that goes along would find one that stays; null with none. */
export function probeInTheWay(
	schematic: Schematic,
	breadboard: Breadboard,
	moved: readonly Placement[],
	carried: readonly Placement[]
): { on: string; hole: string } | null {
	const probes = probeIds(schematic);
	// A probe that goes along may be among the moved too, unmoved by itself: it is where its leg takes it.
	const along = new Set(carried.map((placement) => placement.part));
	const gone = new Set([...moved, ...carried].map((placement) => placement.part));
	const staying = new Set(
		[...breadboard.placements.filter((p) => !gone.has(p.part)), ...moved.filter((p) => !along.has(p.part))]
			.filter((p) => probes.has(p.part))
			.flatMap((p) => Object.values(p.legs))
			.flatMap((end) => ('on' in end ? [holeKey(end.on, end.hole)] : []))
	);
	for (const end of carried.flatMap((placement) => Object.values(placement.legs))) {
		if ('on' in end && staying.has(holeKey(end.on, end.hole))) return end;
	}
	return null;
}

/** The group of these parts and jumpers, as it lies now. A part with nothing placed is not in it. */
export function holdGroup(table: Table, breadboard: Breadboard, parts: ReadonlySet<string>, jumpers: readonly Jumper[]): Group {
	const ends = (legs: Record<string, LegEnd>) =>
		Object.fromEntries(
			Object.entries(legs).flatMap(([leg, end]) => {
				const held = hold(table, breadboard, end);
				return held ? [[leg, held] as const] : [];
			})
		);
	return {
		parts: breadboard.placements
			.filter((placement) => parts.has(placement.part))
			.map((placement) => ({ part: placement.part, rotation: placement.rotation, legs: ends(placement.legs) })),
		jumpers: jumpers.flatMap((jumper) => {
			const from = hold(table, breadboard, jumper.from);
			const to = hold(table, breadboard, jumper.to);
			if (!from || !to) return [];
			const bends = jumper.bends?.map((point) => ({ ...point }));
			return [{ id: jumper.id, colour: jumper.colour, from, to, ...(bends ? { bends } : {}) }];
		})
	};
}

/** Every end of a group that can move, in order. */
const movable = (group: Group): Array<{ at: Point }> =>
	[...group.parts.flatMap((part) => Object.values(part.legs)), ...group.jumpers.flatMap((j) => [j.from, j.to])].filter(
		(end): end is Extract<Held, { at: Point }> => 'at' in end
	);

export const groupPoints = (group: Group): Point[] => movable(group).map((end) => end.at);

/** The board hole under a point, the board drawn last asked first. */
function boardHole(breadboard: Breadboard, point: Point): { on: string; hole: string } | null {
	for (let i = breadboard.boards.length - 1; i >= 0; i--) {
		const board = breadboard.boards[i];
		const hole = holeAtOffset({ x: point.x - board.x, y: point.y - board.y });
		if (hole) return { on: board.id, hole };
	}
	return null;
}

const offset = (point: Point, by: Shift): Point => ({ x: point.x + by.col * PITCH, y: point.y + by.row * PITCH });

/**
 * Where an end goes. A rail has no hole over every column, so an end that was
 * in one takes the hole beside it when it would miss.
 */
function landed(breadboard: Breadboard, held: Held, by: Shift): { end: LegEnd; hole: boolean } {
	if ('socket' in held) return { end: { ...held.socket }, hole: false };
	const point = offset(held.at, by);
	let found = boardHole(breadboard, point);
	if (!found && 'rail' in held && held.rail !== null) {
		for (const step of [1, -1]) {
			const beside = boardHole(breadboard, offset(point, { col: step, row: 0 }));
			if (beside && parseHole(beside.hole)?.kind === 'rail') {
				found = beside;
				break;
			}
		}
	}
	return found ? { end: found, hole: true } : { end: point, hole: false };
}

/**
 * A group moved by whole pitches: each end in the hole it is then over, or in
 * the air. `table` also lets an end go into a socket it is dropped on.
 */
export function laidAt(breadboard: Breadboard, group: Group, by: Shift, table?: Table): Laid {
	const place = (held: Held): LegEnd => {
		const to = landed(breadboard, held, by);
		if (to.hole || 'socket' in held || !table) return to.end;
		return holeAt(table, breadboard, offset(held.at, by)) ?? to.end;
	};
	const shift = (point: Point) => offset(point, by);
	return {
		placements: group.parts.map((part) => ({
			part: part.part,
			rotation: part.rotation,
			legs: Object.fromEntries(Object.entries(part.legs).map(([leg, held]) => [leg, place(held)]))
		})),
		jumpers: group.jumpers.map((jumper) => ({
			id: jumper.id,
			colour: jumper.colour,
			from: place(jumper.from),
			to: place(jumper.to),
			// Corners go along only with both ends: one that stays keeps them where they are.
			...(jumper.bends
				? { bends: 'socket' in jumper.from || 'socket' in jumper.to ? jumper.bends.map((p) => ({ ...p })) : jumper.bends.map(shift) }
				: {})
		}))
	};
}

/** What a board has in the way of anything put on it. */
export interface Room {
	/** Holes and sockets with something in them, by `holeKey`. */
	used: Set<string>;
	/** Terminal strips with something in them. */
	strips: Set<string>;
	bodies: Array<{ part: Instance; body: Body }>;
	/** Where the holes in use are. */
	points: Point[];
	/** Holes with a probe on them, which only another probe finds taken. */
	probes: Set<string>;
}

/** The room on a board that does not have the group on it. */
export function roomOn(schematic: Schematic, others: Breadboard): Room {
	const used = new Set<string>();
	const strips = new Set<string>();
	const points: Point[] = [];
	const ids = new Set(schematic.instances.filter((i) => i.kind === 'probe').map((i) => i.id));
	const probes = new Set(
		others.placements
			.filter((p) => ids.has(p.part))
			.flatMap((p) => Object.values(p.legs))
			.flatMap((end) => ('on' in end ? [holeKey(end.on, end.hole)] : []))
	);
	const plugged = others.placements.filter((p) => !ids.has(p.part));
	for (const end of [...plugged.flatMap((p) => Object.values(p.legs)), ...others.jumpers.flatMap((j) => [j.from, j.to])]) {
		if (!('on' in end)) continue;
		used.add(holeKey(end.on, end.hole));
		if (parseHole(end.hole)?.kind === 'terminal') strips.add(stripId(end.on, end.hole));
		const at = placeOf(others, end);
		if (at) points.push(at);
	}
	return { used, strips, points, probes, bodies: bodiesOn(schematic, others) };
}

/** Why a group cannot go somewhere: the hole or the part in the way. */
export type Blocked =
	| { reason: 'used' | 'under' | 'joined' | 'probed'; hole: string }
	| { reason: 'hit'; part: Instance; other: Instance }
	| { reason: 'covers'; part: Instance; hole: string }
	| { reason: 'short' }
	| { reason: 'off' };

export interface Rules {
	/** Every end must be in a board's hole, or in a socket. */
	onHoles?: boolean;
	/** No terminal strip may have anything in it already, so nothing is joined to what is there. */
	apart?: boolean;
}

/** Why `laid`, the group moved, cannot be among what `room` is of; null when it can. */
export function blocked(
	room: Room,
	parts: ReadonlyMap<string, Instance>,
	breadboard: Breadboard,
	group: Group,
	laid: Laid,
	rules: Rules = {}
): Blocked | null {
	const taken = new Set<string>();
	const probed = new Set<string>();
	// Where the group's own legs and jumpers will be, for a probe clipped onto one.
	const plugs = new Set(
		[
			...group.parts.flatMap((part, index) => (parts.get(part.part)?.kind === 'probe' ? [] : Object.values(laid.placements[index].legs))),
			...laid.jumpers.flatMap((jumper) => [jumper.from, jumper.to])
		].flatMap((end) => ('on' in end ? [holeKey(end.on, end.hole)] : []))
	);
	// The strip each old strip has become: two that were apart stay apart, and one stays one.
	const became = new Map<string, string>();
	const from = new Map<string, string>();
	const check = (held: Held, end: LegEnd, probe = false): Blocked | null => {
		if ('socket' in held) {
			// Staying in its socket, but a copy of a probe still finds the first one on it.
			if (!probe || !('on' in end)) return null;
			const socket = holeKey(end.on, end.hole);
			if (probed.has(socket) || room.probes.has(socket)) return { reason: 'used', hole: end.hole };
			probed.add(socket);
			return null;
		}
		if (!('on' in end)) return rules.onHoles && 'strip' in held ? { reason: 'off' } : null;
		const key = holeKey(end.on, end.hole);
		const holes = probe ? probed : taken;
		if (holes.has(key) || (probe ? room.probes : room.used).has(key)) return { reason: 'used', hole: end.hole };
		holes.add(key);
		const place = parseHole(end.hole);
		// A socket, which a move may drop an end into.
		if (!place) return null;
		// A copy takes power from a rail of the same sign, or from no rail at all.
		if (rules.onHoles && 'rail' in held && held.rail !== (place.kind === 'rail' ? place.sign : null)) return { reason: 'short' };
		const strip = stripId(end.on, end.hole);
		if (rules.apart && !probe && place.kind === 'terminal' && room.strips.has(strip)) return { reason: 'joined', hole: end.hole };
		if ('strip' in held) {
			if ((became.get(held.strip) ?? strip) !== strip || (from.get(strip) ?? held.strip) !== held.strip) {
				return { reason: 'short' };
			}
			became.set(held.strip, strip);
			from.set(strip, held.strip);
		}
		const at = placeOf(breadboard, end);
		// A probe goes under a part only to what is in the hole already.
		const under = at && !(probe && (room.used.has(key) || plugs.has(key))) && room.bodies.find(({ body }) => covers(body, at));
		return under ? { reason: 'under', hole: end.hole } : null;
	};

	for (const [index, part] of group.parts.entries()) {
		for (const [leg, held] of Object.entries(part.legs)) {
			const refused = check(held, laid.placements[index].legs[leg], parts.get(part.part)?.kind === 'probe');
			if (refused) return refused;
		}
	}
	for (const [index, jumper] of group.jumpers.entries()) {
		const refused = check(jumper.from, laid.jumpers[index].from) ?? check(jumper.to, laid.jumpers[index].to);
		if (refused) return refused;
	}
	for (const placement of laid.placements) {
		const part = parts.get(placement.part);
		const legs = part && footprintFor(part)?.legs.map((leg) => {
			const end = placement.legs[leg.name];
			return end ? placeOf(breadboard, end) : null;
		});
		const body = part && legs?.every((leg) => leg !== null) ? bodyOn(part, legs as Point[]) : null;
		if (!part || !body) continue;
		for (const at of room.points) {
			if (covers(body, at)) return { reason: 'covers', part, hole: boardHole(breadboard, at)?.hole ?? '' };
		}
		const hit = room.bodies.find((other) => clash(body, other.body));
		if (hit) return { reason: 'hit', part, other: hit.part };
	}
	return null;
}

/** The boards' extent, over their holes. */
function holesExtent(breadboard: Breadboard): Rect | null {
	let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const board of breadboard.boards) {
		// A rail is at most ten pitches over the first line of holes, and as far under the last.
		left = Math.min(left, board.x);
		right = Math.max(right, board.x + (COLUMNS - 1) * PITCH);
		top = Math.min(top, board.y - 10 * PITCH);
		bottom = Math.max(bottom, board.y + 30 * PITCH);
	}
	return Number.isFinite(left) ? { x: left, y: top, w: right - left, h: bottom - top } : null;
}

/**
 * The free place nearest to `target`, a step from where the group was held:
 * every end in a hole, nothing in the way, and nothing joined to what is
 * there. Null with no such place on these boards.
 */
export function freePlace(
	room: Room,
	parts: ReadonlyMap<string, Instance>,
	breadboard: Breadboard,
	group: Group,
	target: Shift
): { by: Shift; laid: Laid } | null {
	const extent = holesExtent(breadboard);
	const ends = movable(group);
	if (!extent) return null;
	// A group from another document may not be on this lattice: its first end says by how much.
	const origin = breadboard.boards[0];
	const first = ends[0]?.at ?? origin;
	const phase = (value: number) => value - Math.round(value / PITCH) * PITCH;
	const dx = phase(origin.x - first.x);
	const dy = phase(origin.y - first.y);
	const onLattice = dx === 0 && dy === 0 ? group : slid(group, dx, dy);

	const points = movable(onLattice).map((end) => end.at);
	const least = (of: number[]) => (of.length > 0 ? Math.min(...of) : 0);
	const most = (of: number[]) => (of.length > 0 ? Math.max(...of) : 0);
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	const cols = [Math.floor((extent.x - least(xs)) / PITCH), Math.ceil((extent.x + extent.w - most(xs)) / PITCH)];
	const rows = [Math.floor((extent.y - least(ys)) / PITCH), Math.ceil((extent.y + extent.h - most(ys)) / PITCH)];
	const steps: Shift[] = [];
	for (let col = cols[0]; col <= cols[1]; col++) for (let row = rows[0]; row <= rows[1]; row++) steps.push({ col, row });
	const far = (s: Shift) => (s.col - target.col) ** 2 + (s.row - target.row) ** 2;
	// Of places as near as each other: to the right, then below.
	steps.sort((a, b) => far(a) - far(b) || b.col - a.col || b.row - a.row);
	for (const by of steps) {
		const laid = laidAt(breadboard, onLattice, by);
		if (!blocked(room, parts, breadboard, onLattice, laid, { onHoles: true, apart: group.parts.length > 0 })) return { by, laid };
	}
	return null;
}

/** A group's points moved by a distance: the same group, held elsewhere. */
function slid(group: Group, dx: number, dy: number): Group {
	const point = (p: Point) => ({ x: p.x + dx, y: p.y + dy });
	const held = (end: Held): Held => ('at' in end ? { ...end, at: point(end.at) } : end);
	return {
		parts: group.parts.map((part) => ({
			...part,
			legs: Object.fromEntries(Object.entries(part.legs).map(([leg, end]) => [leg, held(end)]))
		})),
		jumpers: group.jumpers.map((jumper) => ({
			...jumper,
			from: held(jumper.from),
			to: held(jumper.to),
			...(jumper.bends ? { bends: jumper.bends.map(point) } : {})
		}))
	};
}

/** Where a box encloses: the parts with every leg in it, and the jumpers with both ends. */
export function enclosedBy(table: Table, breadboard: Breadboard, box: Rect): string[] {
	const inside = (end: LegEnd) => {
		const at = endPoint(table, end);
		return at !== null && at.x >= box.x && at.x <= box.x + box.w && at.y >= box.y && at.y <= box.y + box.h;
	};
	return [
		...breadboard.placements
			.filter((placement) => Object.values(placement.legs).length > 0 && Object.values(placement.legs).every(inside))
			.map((placement) => placement.part),
		...breadboard.jumpers.filter((jumper) => inside(jumper.from) && inside(jumper.to)).map((jumper) => jumper.id)
	];
}

export interface Move {
	/** The placements and jumpers as they would be, by the same ids. */
	laid: Laid;
	/** The probes that go along with their legs, as they would be. */
	probes: Placement[];
	/** Why they cannot go there, or null when they can. */
	refused: Blocked | null;
}

/**
 * The selected parts and jumpers moved by whole pitches, among the rest of the
 * board. A move may plug into strips that have something in them, as moving
 * one part may. Null with nothing selected that lies on the board.
 */
export function moveOf(table: Table, schematic: Schematic, breadboard: Breadboard, selection: ReadonlySet<string>, by: Shift): Move | null {
	const carried = carriedJumpers(breadboard, selection, selection);
	const group = holdGroup(table, breadboard, selection, carried);
	if (group.parts.length === 0 && group.jumpers.length === 0) return null;
	const laid = laidAt(breadboard, group, by, table);
	const parts = new Set(group.parts.map((part) => part.part));
	const jumpers = new Set(group.jumpers.map((jumper) => jumper.id));
	const probes = carriedProbes(schematic, breadboard, laid.placements);
	// What goes along is not in the way where it was.
	const gone = new Set([...parts, ...probes.map((placement) => placement.part)]);
	const others = {
		...breadboard,
		placements: breadboard.placements.filter((placement) => !gone.has(placement.part)),
		jumpers: breadboard.jumpers.filter((jumper) => !jumpers.has(jumper.id))
	};
	const inAir = group.jumpers.some(
		(jumper, i) => ('strip' in jumper.from && !('on' in laid.jumpers[i].from)) || ('strip' in jumper.to && !('on' in laid.jumpers[i].to))
	);
	const instances = new Map(schematic.instances.map((instance) => [instance.id, instance] as const));
	let refused = inAir ? { reason: 'off' as const } : blocked(roomOn(schematic, others), instances, breadboard, group, laid);
	const probed = probeInTheWay(schematic, breadboard, laid.placements, probes);
	if (!refused && probed) refused = { reason: 'probed', hole: probed.hole };
	return { laid, probes, refused };
}

/** A refusal as the board says it. */
export function blockedText(why: Blocked): string {
	switch (why.reason) {
		case 'used':
			return later('{hole} is in use.', { hole: why.hole });
		case 'probed':
			return later('{hole} already has a probe.', { hole: why.hole });
		case 'under':
			return later('{hole} is under a part.', { hole: why.hole });
		case 'joined':
			return later('{hole} is in a strip that is in use.', { hole: why.hole });
		case 'hit':
			return later('{part} would hit {other}.', { part: why.part.name, other: why.other.name });
		case 'covers':
			return later('{part} would be over {hole}, which is in use.', { part: why.part.name, hole: why.hole });
		case 'short':
			return later('Two legs would join in one strip.');
		case 'off':
			return later('A jumper ends in a hole.');
	}
}

/** What is wholly on one board: parts with no leg elsewhere, and jumpers with both ends on it. */
export function onBoardOf(breadboard: Breadboard, id: string): string[] {
	const on = (end: LegEnd) => 'on' in end && end.on === id;
	return [
		...breadboard.placements
			.filter((placement) => Object.values(placement.legs).some(on) && Object.values(placement.legs).every(on))
			.map((placement) => placement.part),
		...breadboard.jumpers.filter((jumper) => on(jumper.from) && on(jumper.to)).map((jumper) => jumper.id)
	];
}
