/**
 * Where the parts of a circuit go on an empty board, and the jumpers that join
 * them: a layout a person would make.
 *
 * It knows nothing of kinds of part, only what `footprintFor` says of a shape
 * and `holderShape` of one that lies beside the board, so a new footprint is
 * laid out like any other.
 *
 * Power goes on the rails along the bottom (and on the top ones once something
 * up there asks), every other net in column strips. Parts are put in one after
 * another, along the signal from left to right, each in the place that costs
 * least: a leg in a strip its net already has costs nothing, a jumper costs by
 * its length, and a body or a wire in the way of another costs most. Jumpers
 * are laid as soon as a leg lands in a new strip, so no later part is ever
 * left without a hole to reach it by. All of it is a function of the drawing:
 * the same circuit gives the same board.
 *
 * A circuit that does not fit on one board goes on to the next, clipped under
 * it, up to `MAX_BOARDS`; each board's rails are jumpered to the one before.
 */

import type { Vec2 } from '../canvas/geometry';
import { chipOf, definitionFor, type Instance, type Point, type Rotation, type Schematic } from '../schematic/model';
import { COLUMNS, HOLES, PITCH, holeOffset, parseHole, stripOf, type Board } from './board';
import { bodyOn, clash, covers, edges, type Body } from './bodies';
import { addAt } from './clip';
import { DISPLAY_KINDS } from './displays';
import { turnStep } from './edit';
import { footprintFor, type Footprint } from './footprints';
import { holeKey, referenceSources, type Breadboard, type Jumper, type JumperColour, type LegEnd, type Placement } from './lower';
import { holderShape, lookOf, moduleOf } from './modules';
import { BOARD_BODY, endPoint, layTable } from './table';

export interface PlaceInput {
	/** The drawing the board is of: the instances only, the parts and no symbols. */
	schematic: Schematic;
	/** The net a pin is on, by any name that is the same for one net. */
	netOf: (part: Instance, pin: string) => string;
	/** The net of 0 V, if the circuit has one. */
	ground: string | null;
	/** The nets that are a supply, the one to put on the red rail first. */
	supplies: readonly string[];
	/** Of a board's pins that are one copper, the ones the drawing had wired, to take a socket of. */
	wired: (part: Instance, pin: string) => boolean;
	newId: () => string;
	onto?: Occupied;
}

/**
 * A board with parts on it already: they stay where they are, with their
 * jumpers, and only the others are placed, among them. What is joined on it
 * must be right as far as it goes; a net that is in pieces is joined.
 */
export interface Occupied {
	breadboard: Breadboard;
	/** Holes to leave free though no part is in them, as a probe's, by `holeKey`. */
	taken: ReadonlySet<string>;
	/** Where the legs of a part that is placed again were: it stays as near as it can. */
	were: ReadonlyMap<string, readonly Point[]>;
}

export interface Layout {
	boards: Board[];
	placements: Placement[];
	jumpers: Jumper[];
}

/** How many parts found no room, and the nets on a board already that have no hole left. */
export interface Unplaced {
	unplaced: number;
	full?: string[];
}

/** How many boards a circuit may take. */
export const MAX_BOARDS = 4;

interface Spot {
	/** The board's number and the hole's name. */
	key: string;
	name: string;
	board: number;
	col: number;
	/** Pitches down the table, and down its own board. */
	y: number;
	row: number;
	/** The board's number and the strip. */
	strip: string;
	rail: boolean;
}

/** From the top of one board to the top of the next, clipped under it, in pitches. */
const STEP = BOARD_BODY.h / PITCH;

/** A terminal strip is `12 a-e`, a rail `top +`. */
const isRailStrip = (strip: string) => /[+-]$/.test(strip);

/** The holes of a number of boards. */
interface Lattice {
	spots: readonly Spot[];
	byKey: ReadonlyMap<string, Spot>;
	strips: ReadonlyMap<string, readonly Spot[]>;
	at: (col: number, y: number) => Spot | undefined;
	/** The last line of holes. */
	depth: number;
}

function latticeOf(boards: number): Lattice {
	const spots: Spot[] = [];
	for (let board = 0; board < boards; board++) {
		for (const name of HOLES) {
			const { x, y } = holeOffset(name)!;
			const strip = stripOf(name)!;
			const row = y / PITCH;
			spots.push({
				key: `${board}:${name}`,
				name,
				board,
				col: x / PITCH + 1,
				y: row + board * STEP,
				row,
				strip: `${board}/${strip}`,
				rail: isRailStrip(strip)
			});
		}
	}
	const depth = (boards - 1) * STEP + 17;
	const grid: Array<Spot | undefined> = [];
	const strips = new Map<string, Spot[]>();
	for (const spot of spots) {
		grid[spot.col * (depth + 1) + spot.y] = spot;
		if (!strips.has(spot.strip)) strips.set(spot.strip, []);
		strips.get(spot.strip)!.push(spot);
	}
	return {
		spots,
		byKey: new Map(spots.map((spot) => [spot.key, spot])),
		strips,
		at: (col, y) => (col >= 1 && col <= COLUMNS && y >= 0 && y <= depth ? grid[col * (depth + 1) + y] : undefined),
		depth
	};
}

const point = (spot: Spot): Point => ({ x: (spot.col - 1) * PITCH, y: spot.y * PITCH });
/** The half of its board a terminal hole is in: the top one is above the channel. */
const isTop = (spot: Spot) => spot.row < 8.5;

/** The first column a part is put at: the ones before are where power comes in. */
const FIRST_COLUMN = 5;

/**
 * The first one past a battery, which lies along the left end of the board and
 * stands in front of what is behind it there, seen from where one sits.
 */
const PAST_BATTERY = 22;

/** Which row a leg is best in, by how far down the board it is: near the supply rails, then the middle. */
const ROW_COST: Readonly<Record<number, number>> = { 12: 0, 13: 0.2, 11: 0.4, 10: 2.5, 14: 2.5, 4: 3, 5: 3, 6: 3.5, 7: 4.5, 3: 4 };

/** The span a part is bent to when it has its choice, in pitches. */
const usualSpan = (minSpan: number, maxSpan: number) => Math.min(maxSpan, Math.max(minSpan, maxSpan >= 10 ? 4 : 2));

const SIGNAL_COLOURS: readonly JumperColour[] = ['yellow', 'green', 'blue', 'orange', 'white'];

/** Legs of one part that are one copper inside it. */
interface Group {
	net: string;
	/** Indices into the footprint's legs. */
	legs: number[];
}

interface Plugged {
	part: Instance;
	footprint: Footprint;
	groups: Group[];
	/** The group of each leg. */
	groupOf: Group[];
	order: number;
}

/** A pin of something beside the board that a jumper has to reach. */
interface Socket {
	holder: Instance;
	/** The pins of one copper it may be, the drawn one first. */
	pins: string[];
	net: string;
}

interface Wire {
	path: Point[];
	box: Box;
}

/** What is joined on a board that has parts on it. */
interface Standing {
	/** The strips of each net, in the pieces that are one conductor each. */
	pieces: Map<string, string[][]>;
	/** Strips with a jumper in them and no part. */
	idle: string[];
	/** The sockets that are still to be wired. */
	open: Socket[];
	/** Jumpers from socket to socket that make way for another end. */
	undone: Set<Jumper>;
}

/** The first of the pins that are one copper with this one. */
const copperOf = (part: Instance, pin: string) => chipOf(part.kind)?.joined?.find((list) => list.includes(pin))?.[0] ?? pin;

interface State {
	lattice: Lattice;
	/** Holes with a leg or a jumper end in them. */
	used: Set<string>;
	/** Holes under a body. */
	blocked: Set<string>;
	stripNet: Map<string, string>;
	/** The strips of each net that are one conductor already. */
	linked: Map<string, string[]>;
	/** `handled` where a hand or an eye has to reach the part, so that nothing should lie over it. */
	bodies: Array<{ body: Body; box: Box; handled: boolean }>;
	/** The two ends of each part on wires of its own. */
	leads: Array<[Point, Point]>;
	/** Where every leg is. */
	legs: Point[];
	wires: Wire[];
	/** The last column anything is in, board by board. */
	frontier: number[];
	/** Parts of each net not yet placed. */
	remaining: Map<string, number>;
	/** How much has been looked at: a wire or a body for each jumper tried and each place tried. */
	work: number;
}

interface Box {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

function boxAround(points: readonly Point[]): Box {
	const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
	for (const { x, y } of points) {
		if (x < box.left) box.left = x;
		if (x > box.right) box.right = x;
		if (y < box.top) box.top = y;
		if (y > box.bottom) box.bottom = y;
	}
	return box;
}

const boxOf = (body: Body): Box => boxAround(body.outlines.flat());

const apart = (a: Box, b: Box) => a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top;

/** The holes under a body. */
function under(lattice: Lattice, body: Body, box: Box): Spot[] {
	const found: Spot[] = [];
	for (let col = Math.max(1, Math.floor(box.left / PITCH)); col <= Math.min(COLUMNS, Math.ceil(box.right / PITCH) + 1); col++) {
		for (let y = Math.max(0, Math.floor(box.top / PITCH)); y <= Math.min(lattice.depth, Math.ceil(box.bottom / PITCH)); y++) {
			const spot = lattice.at(col, y);
			if (spot && covers(body, point(spot))) found.push(spot);
		}
	}
	return found;
}

/** The edges of each outline, worked out once: every way a jumper may go is held against every body. */
const edged = new WeakMap<readonly Vec2[], ReturnType<typeof edges>>();
function edgesOf(outline: readonly Vec2[]): ReturnType<typeof edges> {
	let found = edged.get(outline);
	if (!found) edged.set(outline, (found = edges(outline)));
	return found;
}

/** Whether a segment goes over a convex outline, by more than a graze. */
function segmentOver(a: Point, b: Point, outline: readonly Vec2[], margin: number): boolean {
	let from = 0;
	let to = 1;
	for (const edge of edgesOf(outline)) {
		const start = edge.at - (a.x * edge.x + a.y * edge.y) - margin;
		const along = (b.x - a.x) * edge.x + (b.y - a.y) * edge.y;
		if (Math.abs(along) < 1e-9) {
			if (start < 0) return false;
			continue;
		}
		const t = start / along;
		if (along > 0) to = Math.min(to, t);
		else from = Math.max(from, t);
		if (from >= to) return false;
	}
	return to - from > 1e-6;
}

function pathOver(path: readonly Point[], body: Body, margin = 2): boolean {
	for (let i = 1; i < path.length; i++) {
		if (body.outlines.some((outline) => segmentOver(path[i - 1], path[i], outline, margin))) return true;
	}
	return false;
}

/** Whether two segments cross or lie along each other: 1 for a crossing, 4 for an overlap. */
function meeting(a: Point, b: Point, c: Point, d: Point): number {
	const turn = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
	const [s, t, u, v] = [turn(a, b, c), turn(a, b, d), turn(c, d, a), turn(c, d, b)];
	if (s * t < 0 && u * v < 0) return 1;
	if (Math.abs(s) > 1e-6 || Math.abs(t) > 1e-6) return 0;
	// In one line: how much of it they share.
	const axis = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'x' : 'y';
	const shared = Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) - Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]));
	return shared > PITCH / 2 ? 4 : 0;
}

/** Whether a point is on a segment, its ends left out. */
function within(p: Point, [a, b]: readonly [Point, Point]): boolean {
	if (Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) > 1e-6) return false;
	return (p.x - a.x) * (p.x - b.x) + (p.y - a.y) * (p.y - b.y) < -1e-6;
}

function pathMeetings(path: readonly Point[], wires: readonly Wire[]): number {
	const box = boxAround(path);
	let count = 0;
	for (const wire of wires) {
		if (apart(box, wire.box)) continue;
		for (let i = 1; i < path.length; i++) {
			for (let j = 1; j < wire.path.length; j++) count += meeting(path[i - 1], path[i], wire.path[j - 1], wire.path[j]);
		}
	}
	return count;
}

const lengthOf = (path: readonly Point[]) =>
	path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - path[i].x, p.y - path[i].y), 0) / PITCH;

/** The parts that are operated, read or pointed at: a wire over one is in the way of a finger, of the eye or of the light. */
const HANDLED: ReadonlySet<string> = new Set(['switch', 'tilt', 'spdt', 'toggle', 'pushbutton', 'potentiometer', 'varcap', 'led', 'bicolour', 'rgbled', 'lamp', 'ldr', 'thermistor', 'photodiode', 'phototransistor', 'irreceiver', ...DISPLAY_KINDS]);

/** What going over a body costs a jumper, and over a handled one. */
const OVER = 60;
const OVER_HANDLED = 240;
/** A jumper or a lead over or under a body, or two bodies that touch. */
const OVER_BODY = 40;
/** What trying a jumper takes, and what trying a place takes. */
const JUMPER_WORK = 4;
const PLACE_WORK = 6;
/**
 * How much work may go into the places past the first few: a share of what the usual ones have taken, and some for a
 * small board. It is counted and not timed, so that a drawing makes the same board on any computer.
 */
export const FARTHER_SHARE = 0.2;
export const FARTHER_FREE = 100_000;
/** And passing closer to a handled one than this, which no jumper has to. */
const CLOSE = PITCH * 0.9;
const NEAR_HANDLED = 40;

/** A layout on one board that ends this many columns short is spread over more of them. */
const SPARE = 12;
/** The room a spread layout asks between two bodies side by side. */
const SPACE = 3 * PITCH;

/** What a jumper along this path costs: its length, and what it goes over. From `limit` on it is added up no further, as no more can bring it down. */
function wireCost(state: State, path: readonly Point[], limit = Infinity): number {
	let cost = 6 + lengthOf(path);
	// A slanted run reads worse than a straight one, the more so the more it goes both ways.
	for (let i = 1; i < path.length; i++) {
		const [dx, dy] = [Math.abs(path[i].x - path[i - 1].x), Math.abs(path[i].y - path[i - 1].y)];
		if (dx > 0 && dy > 0) cost += 3 + Math.min(dx, dy) / PITCH;
	}
	if (cost >= limit) return cost;
	const around = boxAround(path);
	const near = { left: around.left - CLOSE, right: around.right + CLOSE, top: around.top - CLOSE, bottom: around.bottom + CLOSE };
	for (const { body, box, handled } of state.bodies) {
		if (apart(handled ? near : around, box)) continue;
		if (pathOver(path, body)) cost += handled ? OVER_HANDLED : OVER;
		// An arch leans into the view of what it passes close by.
		else if (handled && pathOver(path, body, -CLOSE)) cost += NEAR_HANDLED;
		if (cost >= limit) return cost;
	}
	cost += 2 * pathMeetings(path, state.wires);
	return cost;
}

/** The lines a jumper's corners may run along, to go round what is in the way. */
const LANES = [2, 3, 8.5, 14, 15];

/** The best way from one hole to another: straight, round a corner, or round by a line. One that costs `limit` or more is not wanted, and its cost may be short. */
function route(state: State, a: Point, b: Point, limit = Infinity): { bends: Point[]; cost: number } {
	state.work += JUMPER_WORK * (1 + state.bodies.length + state.wires.length);
	// Under 60 the straight one is taken as it is, so up to there its cost has to be right.
	const straight = { bends: [] as Point[], cost: wireCost(state, [a, b], Math.max(limit, 60)) };
	const slanted = a.x !== b.x && a.y !== b.y && lengthOf([a, b]) > 3;
	if (straight.cost < 60 && !slanted) return straight;
	let best = straight;
	const boards = new Set([a, b].map((p) => Math.floor(p.y / (STEP * PITCH))));
	const ways = [...boards]
		.flatMap((board) => LANES.map((line) => (line + board * STEP) * PITCH))
		.map((y) => [
			{ x: a.x, y },
			{ x: b.x, y }
		]);
	if (slanted) ways.push([{ x: a.x, y: b.y }], [{ x: b.x, y: a.y }]);
	// Round the end of a part that is in the way, as across a chip: better than over it.
	const around = boxAround([a, b]);
	for (const { body, box } of state.bodies) {
		if (apart(around, box) || !pathOver([a, b], body)) continue;
		for (const x of [Math.floor((box.left - 4) / PITCH) * PITCH, Math.ceil((box.right + 4) / PITCH) * PITCH]) {
			ways.push([
				{ x, y: a.y },
				{ x, y: b.y }
			]);
		}
	}
	for (const bends of ways) {
		// What a way costs for its length alone, before what it goes over.
		if (6 + lengthOf([a, ...bends, b]) + 2 * bends.length >= Math.min(best.cost, limit)) continue;
		const cost = wireCost(state, [a, ...bends, b], Math.min(best.cost, limit) - 2 * bends.length) + 2 * bends.length;
		if (cost < best.cost) best = { bends, cost };
	}
	return best;
}

const freeIn = (state: State, strip: string, taken: ReadonlySet<string>, hidden: ReadonlySet<string>): Spot[] =>
	state.lattice.strips.get(strip)!.filter((s) => !state.used.has(s.key) && !state.blocked.has(s.key) && !taken.has(s.key) && !hidden.has(s.key));

/** Free rail holes near a column, the nearest first. */
function railNear(state: State, strip: string, col: number, taken: ReadonlySet<string>, count: number): Spot[] {
	return freeIn(state, strip, taken, new Set())
		.sort((a, b) => Math.abs(a.col - col) - Math.abs(b.col - col) || a.col - b.col)
		.slice(0, count);
}

interface Link {
	from: Spot;
	to: Spot;
	bends: Point[];
	cost: number;
}

/** The best jumper from one of these holes to one of a net's strips. */
function bestLink(state: State, from: readonly Spot[], to: readonly string[], taken: ReadonlySet<string>): Link | null {
	const targets = to.map((strip) => (isRailStrip(strip) ? null : freeIn(state, strip, taken, new Set())));
	const pairs: Array<{ a: Spot; b: Spot; length: number }> = [];
	for (const a of from) {
		to.forEach((strip, i) => {
			for (const b of targets[i] ?? railNear(state, strip, a.col, taken, 3)) pairs.push({ a, b, length: Math.hypot(a.col - b.col, a.y - b.y) });
		});
	}
	// The shortest first: once one is longer than the best costs, so are the rest.
	pairs.sort((one, other) => one.length - other.length);
	let best: Link | null = null;
	for (const { a, b, length } of pairs) {
		if (best && length + 6 >= best.cost) break;
		const { bends, cost } = route(state, point(a), point(b), best?.cost);
		if (!best || cost < best.cost) best = { from: a, to: b, bends, cost };
	}
	return best;
}

/** How many ways to put a part are looked at between two chances to give the placing up. */
const WAYS_A_STEP = 512;

/** The boards, the parts in them and the jumpers, or how many parts found no room. */
/**
 * How far a placing has got: the parts placed, of how many, in one count over
 * every pass it takes, which never goes back. It is yielded often enough, inside
 * a part too, for a caller to keep a page alive and give the placing up.
 */
export interface Placing {
	done: number;
	total: number;
	/** What it has looked at in the usual places and past them, in the pass it is on. */
	usual: number;
	farther: number;
}

/** A placing's progress in one pass over the parts. */
interface PassProgress extends Placing {
	/** The parts have gone too far along for a pass that leaves room between them to follow. */
	full: boolean;
}

/** Run a task that yields between its steps to its end, at once. */
export function drain<T>(task: Generator<unknown, T>): T {
	let next = task.next();
	while (!next.done) next = task.next();
	return next.value;
}

/** Place the parts and lay the jumpers, yielding as it goes. */
export function* layOut(input: PlaceInput): Generator<Placing, Layout | Unplaced> {
	if (input.onto) {
		const among: Layout | Unplaced = yield* layOnto(input, FIRST_COLUMN);
		return 'unplaced' in among && !among.full ? yield* layOnto(input, 1) : among;
	}
	const battery = input.schematic.instances.some((part) => part.kind === 'battery');
	let passed = 0;
	let shown = 0;
	/** The passes share the one count: nobody waiting has a use for their number. */
	function* counted(pass: Generator<PassProgress, Layout | Unplaced>): Generator<Placing, Layout | Unplaced> {
		const index = passed++;
		for (let next = pass.next(); ; next = pass.next()) {
			if (next.done) return next.value;
			const { done, total, usual, farther, full } = next.value;
			// A battery's circuit is as a rule gone over twice, and any other while it may yet be spread out.
			const passes = Math.max(index + 1, battery || !full ? 2 : 1);
			shown = Math.max(shown, Math.floor((index * total + done) / passes));
			yield { done: shown, total, usual, farther };
		}
	}
	// Past the battery first; a circuit that needs those columns, or another board for them, takes them.
	let best: Layout | Unplaced = yield* counted(layOnto(input, battery ? PAST_BATTERY : FIRST_COLUMN));
	if (battery && ('unplaced' in best || best.boards.length > 1)) {
		const again: Layout | Unplaced = yield* counted(layOnto(input, FIRST_COLUMN));
		if (!('unplaced' in again) && ('unplaced' in best || again.boards.length < best.boards.length)) best = again;
		else if ('unplaced' in again && 'unplaced' in best && again.unplaced < best.unplaced) best = again;
	}
	// A circuit that leaves columns free on its one board is placed again with room between its parts.
	if (!('unplaced' in best) && best.boards.length === 1 && lastColumn(best) <= COLUMNS - SPARE) {
		const spread: Layout | Unplaced = yield* counted(layOnto(input, battery ? PAST_BATTERY : FIRST_COLUMN, true));
		if (!('unplaced' in spread) && spread.boards.length === 1) best = spread;
	}
	return best;
}

/** The furthest column with a leg in it. */
function lastColumn({ placements }: Layout): number {
	const columns = placements.flatMap((p) => Object.values(p.legs)).map((end) => ('on' in end ? parseHole(end.hole) : null));
	return Math.max(0, ...columns.map((place) => (place?.kind === 'terminal' ? place.column : 0)));
}

/**
 * One pass over the parts, with every board there may be; those nothing came
 * to are left off. `loose` keeps parts further from one another.
 */
function* layOnto(input: PlaceInput, start: number, loose = false): Generator<PassProgress, Layout | Unplaced> {
	const { schematic, netOf, ground, supplies, onto } = input;
	const there = onto?.breadboard.boards ?? [];
	const count = onto ? Math.max(there.length, Math.min(MAX_BOARDS, there.length + 1)) : MAX_BOARDS;
	const main = supplies[0] ?? null;
	const lattice = latticeOf(count);
	const boards: Board[] = Array.from(
		{ length: count },
		(_, i) => there[i] ?? { id: input.newId(), ...(onto ? addAt(there, 'below') : { x: 0, y: i * STEP * PITCH }), size: '830', rails: 'continuous' }
	);
	/** How far each board is from where it would be in one column of them, which is how they are looked at here. */
	const shifts = boards.map(({ x, y }, i) => ({ x, y: y - i * STEP * PITCH }));
	/** On a board that is there already, the net of each rail that has one. */
	const railNets = new Map<string, string>();
	/** The bottom rail of a net and the top one, on one of the boards. */
	const railsOf = (net: string, board: number): string[] => {
		if (onto) return [...railNets].flatMap(([strip, on]) => (on === net && strip.startsWith(`${board}/`) ? [strip] : []));
		return net === ground ? [`${board}/bottom -`, `${board}/top -`] : net === main ? [`${board}/bottom +`, `${board}/top +`] : [];
	};
	const isRail = (net: string) => (onto ? [...railNets.values()].includes(net) : net === ground || net === main);

	const colours = new Map<string, JumperColour>();
	const colourOf = (net: string): JumperColour => {
		if (colours.has(net)) return colours.get(net)!;
		if (net === ground) return 'black';
		if (supplies.includes(net)) return 'red';
		colours.set(net, SIGNAL_COLOURS[colours.size % SIGNAL_COLOURS.length]);
		return colours.get(net)!;
	};

	// What is plugged in, and what lies beside with sockets.
	const plugged: Plugged[] = [];
	const sockets: Socket[] = [];
	schematic.instances.forEach((part, order) => {
		const copper = (pin: string) => copperOf(part, pin);
		const footprint = footprintFor(part);
		if (footprint) {
			const groups: Group[] = [];
			const byCopper = new Map<string, Group>();
			const groupOf = footprint.legs.map((leg, i) => {
				// A leg on no net keeps its strip to itself: no pin, or one not connected inside, as a chip's NC.
				const net = leg.pin ? netOf(part, leg.pin) : undefined;
				const key = net === undefined ? `leg ${leg.name}` : copper(leg.pin);
				let group = byCopper.get(key);
				if (!group) {
					group = { net: net ?? `${part.id} ${leg.name}`, legs: [] };
					byCopper.set(key, group);
					groups.push(group);
				}
				group.legs.push(i);
				return group;
			});
			plugged.push({ part, footprint, groups, groupOf, order });
		} else if (holderShape(lookOf(part))) {
			const byCopper = new Map<string, string[]>();
			for (const { name } of definitionFor(part).pins) {
				const key = copper(name);
				if (!byCopper.has(key)) byCopper.set(key, []);
				byCopper.get(key)!.push(name);
			}
			for (const [copperName, pins] of byCopper) {
				const rank = (pin: string) => Number(input.wired(part, pin)) * 2 + Number(pin === '5V' || pin === 'GND' || pin === copperName);
				pins.sort((a, b) => rank(b) - rank(a));
				sockets.push({ holder: part, pins, net: netOf(part, pins[0]) });
			}
		}
	});

	// How many places each net is in: one that is in one only needs no wire.
	const places = new Map<string, number>();
	const sighted = (net: string) => places.set(net, (places.get(net) ?? 0) + 1);
	for (const { groups } of plugged) groups.forEach((g) => sighted(g.net));
	sockets.forEach((s) => sighted(s.net));
	const stays = new Set(onto?.breadboard.placements.map((p) => p.part));
	const coming = plugged.filter((p) => !stays.has(p.part.id));
	const standing = onto && survey(onto);
	const wanted = standing?.open ?? sockets.filter((s) => places.get(s.net)! > 1);
	/**
	 * Whether 0 V is on one part alone, which holds it itself, as a board on USB
	 * does: a jumper from it to an empty rail would be a loose end.
	 */
	const ownZero =
		ground !== null &&
		places.get(ground) === 1 &&
		plugged.some(({ part }) => definitionFor(part).pins.some((pin) => pin.reference && netOf(part, pin.name) === ground));
	const socketsOn = new Map<string, number>();
	for (const s of wanted) socketsOn.set(s.net, (socketsOn.get(s.net) ?? 0) + 1);

	/** The work of the first few places of each part, and of those past them. */
	let usual = 0;
	let farther = 0;
	const mayLookFarther = () => farther < FARTHER_FREE + FARTHER_SHARE * usual;
	const state: State = {
		lattice,
		used: new Set(),
		blocked: new Set(),
		stripNet: new Map(),
		linked: new Map(),
		bodies: [],
		leads: [],
		legs: [],
		wires: [],
		frontier: boards.map(() => start - 1),
		remaining: new Map(),
		work: 0
	};
	for (const { groups } of coming) {
		for (const g of groups) state.remaining.set(g.net, (state.remaining.get(g.net) ?? 0) + 1);
	}
	// The rails are strips of their nets from the start.
	for (const net of onto ? [] : [ground, main]) {
		if (net === null) continue;
		const rails = boards.map((_, board) => railsOf(net, board)[0]!);
		state.linked.set(net, rails);
		for (const rail of rails) state.stripNet.set(rail, net);
	}

	const placements: Placement[] = [];
	const jumpers: Jumper[] = [];
	const addJumper = (net: string, from: LegEnd, to: LegEnd, path: Point[]) => {
		const [a, b] = [from, to].map((end) => ('on' in end ? boards.findIndex((board) => board.id === end.on) : -1));
		const [by, other] = [shifts[Math.max(a, 0)], shifts[Math.max(b, 0)]];
		// Between two boards that do not lie as they are looked at here, a corner would be anywhere.
		const bends = by.x === other.x && by.y === other.y ? path.slice(1, -1).map((p) => ({ x: p.x + by.x, y: p.y + by.y })) : [];
		jumpers.push({ id: input.newId(), from, to, colour: colourOf(net), ...(bends.length > 0 ? { bends } : {}) });
		state.wires.push({ path, box: boxAround(path) });
		if (a >= 0) state.used.add(`${a}:${(from as { hole: string }).hole}`);
		if (b >= 0) state.used.add(`${b}:${(to as { hole: string }).hole}`);
	};
	const hole = (spot: Spot): LegEnd => ({ on: boards[spot.board].id, hole: spot.name });
	const lay = (net: string, link: Link) => addJumper(net, hole(link.from), hole(link.to), [point(link.from), ...link.bends, point(link.to)]);

	/** The jumpers that only carry a rail's net to another rail, and the hole at each end. */
	const railFeeds: Array<{ jumper: Jumper; from: Spot; to: Spot }> = [];
	/** The best jumper between two rails, from the left end, where no part is. */
	const feed = (net: string, from: string, to: string): boolean => {
		let best: Link | null = null;
		for (const a of railNear(state, from, 1, new Set(), 8)) {
			for (const b of railNear(state, to, a.col, new Set(), 2)) {
				const { bends, cost } = route(state, point(a), point(b));
				if (!best || cost < best.cost) best = { from: a, to: b, bends, cost };
			}
		}
		if (!best) return false;
		lay(net, best);
		railFeeds.push({ jumper: jumpers[jumpers.length - 1], from: best.from, to: best.to });
		return true;
	};
	/**
	 * Without the feeds that carry nothing: those with a rail at either end that
	 * has nothing else in it, as the bottom one when all that needs the net is
	 * wired to the top. One dropped can leave another so.
	 */
	const used = (): Jumper[] => {
		if (onto) return [...onto.breadboard.jumpers.filter((jumper) => !standing!.undone.has(jumper)), ...jumpers];
		let kept = jumpers;
		const lonely = (jumper: Jumper, { board, strip }: Pick<Spot, 'board' | 'strip'>) => {
			const on = boards[board].id;
			const there = (end: LegEnd) => 'on' in end && end.on === on && `${board}/${stripOf(end.hole)}` === strip;
			return !placements.some((part) => Object.values(part.legs).some(there)) && !kept.some((other) => other !== jumper && (there(other.from) || there(other.to)));
		};
		for (let before = -1; before !== kept.length; ) {
			before = kept.length;
			for (const { jumper, from, to } of railFeeds) {
				if (kept.includes(jumper) && (lonely(jumper, from) || lonely(jumper, to))) kept = kept.filter((other) => other !== jumper);
			}
		}
		if (!ownZero) return kept;
		const inZero = (end: LegEnd) => {
			const board = 'on' in end ? boards.findIndex((b) => b.id === end.on) : -1;
			const strip = `${board}/${'on' in end ? stripOf(end.hole) : ''}`;
			const rails: string[] = board >= 0 ? railsOf(ground!, board) : [];
			return rails.includes(strip) ? { board, strip } : null;
		};
		return kept.filter((jumper) => ![jumper.from, jumper.to].some((end) => {
			const rail = inZero(end);
			return rail && lonely(jumper, rail);
		}));
	};
	/** Feed a board's top rail from its bottom one. */
	const bridge = (net: string, board: number): boolean => {
		const [low, high] = railsOf(net, board) as [string, string];
		if (state.linked.get(net)!.includes(high)) return true;
		if (!feed(net, low, high)) return false;
		state.linked.get(net)!.push(high);
		state.stripNet.set(high, net);
		return true;
	};
	// The order along the signal: how far each net is from where it starts.
	const layer = new Map<string, number>();
	{
		let front = [...(main !== null ? [main] : []), ...supplies.slice(1), ...wanted.map((s) => s.net)].filter((n) => n !== ground);
		if (front.length === 0 && plugged.length > 0) front = [plugged[0].groups[0].net];
		front.forEach((n) => layer.set(n, 0));
		for (let depth = 1; front.length > 0; depth++) {
			const next: string[] = [];
			for (const { groups } of plugged) {
				if (!groups.some((g) => front.includes(g.net))) continue;
				for (const g of groups) {
					if (g.net === ground || layer.has(g.net)) continue;
					layer.set(g.net, depth);
					next.push(g.net);
				}
			}
			front = next;
		}
	}

	// ---- the order parts go in -------------------------------------------
	const signal = (net: string) => net !== ground && !supplies.includes(net);
	const atHand = (a: Plugged, b: Plugged) => a.part.x - b.part.x || a.part.y - b.part.y || a.order - b.order;
	/** A battery on the rails, whose leads take no column: in first. */
	const feeds = (p: Plugged) => p.part.kind === 'battery' && p.groups.every((g) => isRail(g.net));
	const isLong = (p: Plugged) => p.footprint.shape.kind === 'rigid' && Boolean(p.footprint.shape.long);
	const queue: Plugged[] = [];
	{
		const rest = new Set([...coming].sort(atHand));
		const take = (p: Plugged) => {
			rest.delete(p);
			queue.push(p);
		};
		// A battery whose minus is 0 V goes in first: it is the one the reference is taken from.
		[...rest]
			.filter((p) => p.part.kind === 'battery')
			.sort((a, b) => Number(b.groups[b.groups.length - 1].net === ground) - Number(a.groups[a.groups.length - 1].net === ground) || atHand(a, b))
			.filter(feeds)
			.forEach(take);
		[...rest].filter(isLong).forEach(take);
		const socketNets = new Set(wanted.map((s) => s.net).filter(signal));
		while (rest.size > 0) {
			// The next along the signal from the last one in, else from any before it.
			let next: Plugged | undefined;
			for (let i = queue.length - 1; i >= 0 && !next; i--) {
				const nets = queue[i].groups.map((g) => g.net).filter(signal);
				next = [...rest].find((p) => p.groups.some((g) => nets.includes(g.net)));
			}
			const fed = (p: Plugged) => p.groups.some((g) => socketNets.has(g.net) || (g.net !== ground && supplies.includes(g.net)));
			take(next ?? [...rest].find(fed) ?? rest.values().next().value!);
		}
	}

	// ---- where each goes --------------------------------------------------
	const table = layTable(schematic, { boards: onto ? there : boards, placements: [], jumpers: [] });
	const stuck = standing && settle(onto, standing);
	if (stuck) return { unplaced: coming.length, full: [stuck] };
	const moduleNets = new Set(wanted.filter((s) => moduleOf(lookOf(s.holder))).map((s) => s.net));

	let placing = 0;
	const progress = (): PassProgress => ({
		done: placing,
		total: queue.length,
		usual,
		farther,
		full: state.frontier.some((col, board) => col > (board === 0 ? COLUMNS - SPARE : start - 1))
	});
	for (const [i, item] of queue.entries()) {
		placing = i;
		yield progress();
		const full = onto ? item.groups.flatMap(({ net }) => (isFull(net) ? [net] : [])) : [];
		if (full.length > 0) return { unplaced: queue.length - i, full };
		const put = (yield* bestPlace(item, false)) ?? (yield* bestPlace(item, true));
		if (!put) return { unplaced: queue.length - i };
		commit(item, put);
	}

	interface Choice {
		spots: Spot[];
		rotation: Rotation;
		cost: number;
	}

	/** Every way the part could sit with its legs from the first column to `last`, by board. */
	function* ways(item: Plugged, last: (board: number) => number): Generator<{ spots: Spot[]; rotation: Rotation }> {
		const { shape } = item.footprint;
		const first = item.part.kind === 'battery' ? 1 : start;
		if (shape.kind === 'rigid') {
			for (const rotation of shape.long ? ([0, 180] as const) : ([0, 180, 90, 270] as const)) {
				const steps = shape.at.map((step) => turnStep(step, rotation));
				const left = Math.min(...steps.map((s) => s.col));
				const right = Math.max(...steps.map((s) => s.col));
				for (let col = first - left; col <= COLUMNS - right; col++) {
					for (let y = 0; y <= lattice.depth; y++) {
						const spots = steps.map((s) => lattice.at(col + s.col, y + s.row));
						if (!spots.every((s): s is Spot => s !== undefined && !s.rail && s.board === spots[0]!.board)) continue;
						if (col + left <= last(spots[0].board)) yield { spots, rotation };
					}
				}
			}
			return;
		}
		const { minSpan, maxSpan } = shape;
		const battery = item.part.kind === 'battery';
		const reach = Math.ceil(Math.min(maxSpan, battery ? 8 : maxSpan));
		const holds = (spot: Spot, leg: number) => !spot.rail || (railsOf(item.groupOf[leg].net, spot.board) as string[]).includes(spot.strip);
		for (const a of lattice.spots) {
			if (a.col < first || a.col > last(a.board) || !holds(a, 0)) continue;
			for (const b of others(a, reach, battery)) {
				if (b.col < first || !holds(b, 1)) continue;
				const length = Math.hypot(a.col - b.col, a.y - b.y);
				if (length >= minSpan - 1e-9 && length <= maxSpan + 1e-9) yield { spots: [a, b], rotation: 0 };
			}
		}
	}

	/** Where the second leg of a part that bends may go: along the row, into a rail, or across the channel. */
	function* others(a: Spot, reach: number, battery: boolean): Generator<Spot> {
		const base = a.board * STEP;
		const rails = [0, 1, 16, 17].map((row) => base + row);
		if (a.rail) {
			for (let col = a.col - 1; col <= a.col + 1; col++) {
				for (let y = base + 3; y <= base + 14; y++) {
					const b = lattice.at(col, y);
					if (b) yield b;
				}
			}
			// A battery's two leads may both go into the rails.
			for (let col = a.col - reach; battery && col <= a.col + reach; col++) {
				for (const y of rails) {
					const b = lattice.at(col, y);
					if (b && b !== a) yield b;
				}
			}
			return;
		}
		for (let col = a.col - reach; col <= a.col + reach; col++) {
			const b = col === a.col ? undefined : lattice.at(col, a.y);
			if (b) yield b;
		}
		for (let y = base + 3; y <= base + 14; y++) {
			const b = lattice.at(a.col, y);
			if (b && isTop(a) !== isTop(b)) yield b;
		}
		for (let col = a.col - 1; col <= a.col + 1; col++) {
			for (const y of rails) {
				const b = lattice.at(col, y);
				if (b) yield b;
			}
		}
	}

	/** Why not, cheaply: whether the legs may be in these holes at all. */
	function allowed(item: Plugged, spots: readonly Spot[]): boolean {
		const { shape } = item.footprint;
		for (let i = 0; i < spots.length; i++) {
			const spot = spots[i];
			const { net } = item.groupOf[i];
			if (state.used.has(spot.key) || state.blocked.has(spot.key)) return false;
			if (spot.rail) {
				if (!(railsOf(net, spot.board) as string[]).includes(spot.strip)) return false;
				// A top rail takes a leg once it is fed.
				if (!state.linked.get(net)!.includes(spot.strip)) return false;
				continue;
			}
			const owner = state.stripNet.get(spot.strip);
			if (owner !== undefined && owner !== net) return false;
			for (let j = 0; j < i; j++) {
				if (spots[j].strip === spot.strip) return false;
				// Legs in two rows are on two sides of the channel, as a chip's are.
				if (shape.kind === 'rigid' && shape.at[i].row !== shape.at[j].row && isTop(spot) === isTop(spots[j])) return false;
			}
		}
		return true;
	}

	/** What a way costs before its body and its wires are looked at. */
	function roughCost(item: Plugged, spots: readonly Spot[], rotation: Rotation): number {
		const { shape } = item.footprint;
		const columns = spots.map((s) => s.col);
		const left = Math.min(...columns);
		const right = Math.max(...columns);
		const { board } = spots[0];
		// The first board is filled before the next.
		// A battery's leads go into the rails at the left end, by it; into strips, where the parts start.
		const battery = item.part.kind === 'battery';
		const past = battery ? 0 : Math.max(0, right - state.frontier[board]);
		const column = battery && !spots.every((s) => s.rail) ? Math.abs(left - start) : left;
		let cost = (loose ? 1 : 3) * past + 0.3 * column + 150 * board;
		for (let i = 0; i < spots.length; i++) cost += (ROW_COST[spots[i].row] ?? 1) / spots.length;
		for (const group of item.groups) {
			const at = group.legs.map((i) => spots[i]);
			const linked = state.linked.get(group.net) ?? [];
			if (at.some((s) => s.rail || linked.includes(s.strip))) continue;
			if (linked.length === 0) {
				// A strip to start a net in costs a column; near a module, the top half is nearer.
				cost += 1 + (moduleNets.has(group.net) && !isTop(at[0]) ? 2 : 0);
				continue;
			}
			let near = Infinity;
			for (const strip of linked) {
				for (const s of at) {
					const t = lattice.strips.get(strip)![isRailStrip(strip) ? 0 : 2];
					if (t.rail) near = Math.min(near, Math.abs(s.y - t.y));
					else near = Math.min(near, Math.abs(s.col - t.col) + (isTop(s) === isTop(t) ? 0 : 3) + 8 * Math.abs(s.board - t.board));
				}
			}
			cost += 8 + near * 1.2;
		}
		if (shape.kind === 'flexible') {
			const [a, b] = spots;
			const span = Math.hypot(a.col - b.col, a.y - b.y);
			const standing = a.rail !== b.rail;
			if (!standing) cost += 1.5 * Math.abs(span - usualSpan(shape.minSpan, shape.maxSpan));
			else cost += 0.5 * Math.abs(span - 4);
			if (!a.rail && !b.rail && a.y !== b.y) cost += 6;
			// The signal goes to the right.
			const [la, lb] = item.groupOf.map((g) => layer.get(g.net) ?? Infinity);
			if (signal(item.groupOf[0].net) && signal(item.groupOf[1].net) && la !== lb && la < lb !== a.col < b.col) cost += 5;
			// A supply comes in from the left, and ground is left to the right.
			const [pa, pb] = item.groupOf.map((g) => (g.net === ground ? 1 : supplies.includes(g.net) ? -1 : 0));
			if (!standing && pa !== pb && (pa < pb) !== a.col < b.col) cost += 4;
		} else if (rotation !== 0) {
			cost += rotation === 180 ? 1 : 2;
		}
		if (isLongPart(item)) {
			// Room for jumpers on both sides, more of it below, by the rails.
			const low = Math.max(...spots.map((s) => s.row));
			if (low > 11) cost += 3 * (low - 11);
			if (low < 11) cost += 6 * (11 - low);
		}
		return cost;
	}

	/** How far a part that is placed again is from where it was, leg by leg. */
	function strayed(item: Plugged, spots: readonly Spot[]): number {
		const were = onto?.were.get(item.part.id);
		if (!were) return 0;
		const away = (spot: Spot, was: Point) => Math.hypot(point(spot).x + shifts[spot.board].x - was.x, point(spot).y + shifts[spot.board].y - was.y) / PITCH;
		return spots.reduce((sum, spot, i) => sum + Math.min(30, away(spot, were[i] ?? were[0])), 0);
	}

	function isLongPart(item: Plugged): boolean {
		return item.footprint.shape.kind === 'rigid' && Boolean(item.footprint.shape.long);
	}

	/**
	 * The legs of one net in the order they can be wired, each by a jumper from
	 * a hole of its strip to a hole the net has already; or null when one is
	 * left with no hole. The order of the legs, where that does: else the ones
	 * with the most holes first, as each then leaves more for the next.
	 * `open` is what is left once all are wired.
	 */
	function joinOrder(net: string, groups: readonly Group[], spots: readonly Spot[], free: (strip: string) => number): { groups: readonly Group[]; open: number } | null {
		const linked = state.linked.get(net) ?? [];
		const strips = (group: Group) => group.legs.map((i) => spots[i]).filter((s) => !s.rail);
		const room = (group: Group) => strips(group).reduce((sum, s) => sum + free(s.strip), 0);
		const inOrder = (order: readonly Group[]) => {
			let open = linked.reduce((sum, strip) => sum + free(strip), 0);
			let started = linked.length > 0;
			for (const group of order) {
				const at = group.legs.map((i) => spots[i]);
				// On a rail or a strip of the net already: no jumper.
				if (at.some((s) => s.rail || linked.includes(s.strip))) continue;
				const holes = room(group);
				if (!started) {
					started = true;
					open += holes;
					continue;
				}
				// A rail always has a hole; a strip of the net may have none left.
				if (holes < 1 || (!isRail(net) && open < 1)) return null;
				open += holes - 2;
			}
			return { groups: order, open };
		};
		return inOrder(groups) ?? inOrder([...groups].sort((a, b) => room(b) - room(a)));
	}

	/** The whole cost of a way, or null when it cannot be: its body in another's place, or a net left with no hole. */
	function fullCost(item: Plugged, spots: readonly Spot[], rough: number): number | null {
		state.work += PLACE_WORK * (1 + state.bodies.length + state.wires.length);
		const body = bodyOn(item.part, spots.map(point));
		const legs = new Set(spots.map((s) => s.key));
		const hidden = new Set<string>();
		let cost = rough;
		if (body) {
			const box = boxOf(body);
			for (const spot of under(lattice, body, box)) {
				if (state.used.has(spot.key) || legs.has(spot.key)) {
					// A part may stand over its own legs, as a disc capacitor does.
					if (!legs.has(spot.key)) return null;
					continue;
				}
				hidden.add(spot.key);
			}
			for (const other of state.bodies) {
				const gap = Math.max(other.box.left - box.right, box.left - other.box.right);
				const level = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
				if (gap < (loose ? SPACE : PITCH) && level > -PITCH / 2) {
					if (gap < PITCH) {
						if (clash(body, other.body)) return null;
						// Legs give a little, but there is mostly room not to need it.
						if (clash(body, other.body, 0)) cost += OVER_BODY;
						cost += gap < PITCH / 2 ? 10 : 4;
					}
					// Each column short of the room asked for costs more than one column further along.
					if (loose) cost += (3 * (SPACE - Math.max(0, gap))) / PITCH;
				}
			}
			for (const lead of state.leads) if (pathOver(lead, body)) cost += OVER_BODY;
			const handled = HANDLED.has(item.part.kind);
			for (const wire of state.wires) {
				if (pathOver(wire.path, body)) cost += handled ? OVER_HANDLED - 2 * OVER : OVER_BODY;
				else if (handled && pathOver(wire.path, body, -CLOSE)) cost += NEAR_HANDLED;
			}
		}
		// No leg in the middle of another part's lead, nor another's in the middle of its own: two in a row would overlap.
		const { shape } = item.footprint;
		if (state.leads.some((lead) => spots.some((spot) => within(point(spot), lead)))) return null;
		if (shape.kind === 'flexible' && item.part.kind !== 'battery') {
			const leads: [Point, Point] = [point(spots[0]), point(spots[1])];
			if (state.legs.some((leg) => within(leg, leads))) return null;
			for (const key of state.used) if (within(point(lattice.byKey.get(key)!), leads)) cost += 40;
			for (const other of state.bodies) if (pathOver(leads, other.body)) cost += other.handled ? OVER_HANDLED - 2 * OVER : OVER_BODY;
			cost += 2 * pathMeetings(leads, state.wires);
		}
		// Every net must keep a hole to be reached by.
		const added = new Map<string, Set<string>>();
		for (let i = 0; i < spots.length; i++) {
			if (spots[i].rail) continue;
			const { net } = item.groupOf[i];
			if (!added.has(net)) added.set(net, new Set());
			added.get(net)!.add(spots[i].strip);
		}
		const taken = new Set(legs);
		const touched = new Set([...added.keys(), ...[...hidden].map((key) => state.stripNet.get(lattice.byKey.get(key)!.strip))]);
		const free = (strip: string) => freeIn(state, strip, taken, hidden).length;
		for (const net of touched) {
			if (net === undefined) continue;
			const groups = item.groups.filter((g) => g.net === net);
			const joined = joinOrder(net, groups, spots, free);
			if (!joined) return null;
			const pending = (socketsOn.get(net) ?? 0) + ((state.remaining.get(net) ?? 0) > groups.length ? 1 : 0);
			if (!isRail(net) && joined.open < pending) return null;
		}
		return cost;
	}

	function* bestPlace(item: Plugged, anywhere: boolean): Generator<PassProgress, Choice | null> {
		// A board nothing is on yet is looked at once those before it have no room near what they hold.
		const used = state.frontier.reduce((highest, col, board) => (col >= start ? board : highest), Math.max(0, there.length - 1));
		const last = (board: number) =>
			board > used + (anywhere ? 1 : 0) ? 0 : anywhere ? COLUMNS : Math.min(COLUMNS, state.frontier[board] + 9);
		// The cheapest by the legs alone, then each of those looked at in full: the first few,
		// and the rest only while the best of them has something over something else.
		const FIRST = 40;
		const KEEP = 400;
		let kept: Choice[] = [];
		let worst = Infinity;
		const trim = () => {
			kept.sort((a, b) => a.cost - b.cost);
			kept = kept.slice(0, KEEP);
			if (kept.length === KEEP) worst = kept[KEEP - 1].cost;
		};
		let looked = 0;
		for (const way of ways(item, last)) {
			if (++looked % WAYS_A_STEP === 0) yield progress();
			if (!allowed(item, way.spots)) continue;
			const cost = roughCost(item, way.spots, way.rotation) + strayed(item, way.spots);
			if (cost >= worst) continue;
			kept.push({ ...way, cost });
			if (kept.length >= 4 * KEEP) trim();
		}
		trim();
		let best: Choice | null = null;
		let crowded = false;
		for (const [i, choice] of kept.entries()) {
			// What is still to add only raises the cost.
			if (best && (choice.cost >= best.cost || (i >= FIRST && !(crowded && mayLookFarther())))) break;
			yield progress();
			const before = state.work;
			const cost = fullCost(item, choice.spots, choice.cost);
			// Past the first few, only a place clear of the rest is worth trying its jumpers, which is most of the work.
			const worthIt: boolean = cost !== null && !(best && (cost >= best.cost || (i >= FIRST && cost - choice.cost >= OVER_BODY)));
			const total: number = cost !== null && worthIt ? cost + wiresFor(item, choice.spots) : Infinity;
			if (i < FIRST) usual += state.work - before;
			else farther += state.work - before;
			if (cost === null || !worthIt || (best && total >= best.cost)) continue;
			best = { ...choice, cost: total };
			crowded = cost - choice.cost >= OVER_BODY;
		}
		// All of the cheapest were refused for room: the rest may still fit.
		return best ?? (anywhere ? yield* firstThatFits(item) : null);
	}

	function* firstThatFits(item: Plugged): Generator<PassProgress, Choice | null> {
		let looked = 0;
		for (const way of ways(item, () => COLUMNS)) {
			if (++looked % WAYS_A_STEP === 0) yield progress();
			if (allowed(item, way.spots) && fullCost(item, way.spots, 0) !== null) return { ...way, cost: 0 };
		}
		return null;
	}

	/** What the jumpers a way needs would cost: how much worse than a short one each is. */
	function wiresFor(item: Plugged, spots: readonly Spot[]): number {
		let extra = 0;
		const taken = new Set(spots.map((s) => s.key));
		for (const group of item.groups) {
			const at = group.legs.map((i) => spots[i]);
			const linked = state.linked.get(group.net) ?? [];
			if (linked.length === 0 || at.some((s) => s.rail || linked.includes(s.strip))) continue;
			const from = at.flatMap((s) => freeIn(state, s.strip, taken, new Set()));
			const link = bestLink(state, from, reachable(group.net, at), taken);
			// The rough cost has charged a jumper already: this adds what is wrong with its way.
			extra += link ? Math.max(0, link.cost - 6 - lengthOf([point(link.from), point(link.to)])) + 0.2 * link.cost : 200;
		}
		return extra;
	}

	/** The strips of a net a group may be wired to: of its rails, the one of its own board and half. */
	function reachable(net: string, at: readonly Spot[]): string[] {
		const linked = state.linked.get(net) ?? [];
		if (onto || !isRail(net)) return linked;
		const [low, high] = railsOf(net, at[0].board) as [string, string];
		const rail = at.every(isTop) && linked.includes(high) ? high : low;
		return [rail, ...linked.filter((strip) => !isRailStrip(strip))];
	}

	function commit(item: Plugged, { spots, rotation }: Choice): void {
		const body = bodyOn(item.part, spots.map(point));
		for (const spot of spots) state.used.add(spot.key);
		if (body) {
			const box = boxOf(body);
			state.bodies.push({ body, box, handled: HANDLED.has(item.part.kind) });
			for (const spot of under(lattice, body, box)) if (!state.used.has(spot.key)) state.blocked.add(spot.key);
		}
		if (item.footprint.shape.kind === 'flexible' && item.part.kind !== 'battery') state.leads.push([point(spots[0]), point(spots[1])]);
		state.legs.push(...spots.map(point));
		placements.push({
			part: item.part.id,
			legs: Object.fromEntries(item.footprint.legs.map((leg, i) => [leg.name, hole(spots[i])])),
			rotation
		});
		const { board } = spots[0];
		if (item.part.kind !== 'battery') state.frontier[board] = Math.max(state.frontier[board], ...spots.map((s) => s.col));
		for (let i = 0; i < spots.length; i++) if (!spots[i].rail) state.stripNet.set(spots[i].strip, item.groupOf[i].net);
		const free = (strip: string) => freeIn(state, strip, new Set(), new Set()).length;
		// Worked out before any of them is laid; each net keeps its turns among the others.
		const turns = new Map(
			[...new Set(item.groups.map((g) => g.net))].map((net) => {
				const groups = item.groups.filter((g) => g.net === net);
				return [net, [...(joinOrder(net, groups, spots, free)?.groups ?? groups)]];
			})
		);
		for (const { net: turn } of item.groups) {
			const group = turns.get(turn)!.shift()!;
			const { net } = group;
			state.remaining.set(net, state.remaining.get(net)! - 1);
			const at = group.legs.map((i) => spots[i]);
			const strips = [...new Set(at.map((s) => s.strip))];
			const linked = state.linked.get(net) ?? [];
			// In a strip that is joined already, or in the net's first: no wire.
			if (linked.length === 0 || at.some((s) => linked.includes(s.strip))) {
				state.linked.set(net, [...new Set([...linked, ...strips])]);
				continue;
			}
			if (!onto && isRail(net) && at.every(isTop)) bridge(net, at[0].board);
			const link = bestLink(state, at.flatMap((s) => freeIn(state, s.strip, new Set(), new Set())), reachable(net, at), new Set());
			// `fullCost` kept a hole at both ends.
			if (link) lay(net, link);
			state.linked.set(net, [...new Set([...linked, ...strips])]);
		}
	}

	// ---- jumpers to the sockets beside the board --------------------------
	if (!wireSockets()) return { unplaced: 1 };
	// The first battery placed gives a board its 0 V, or the first source with no battery: one whose minus is on it, if any.
	const givers = new Set(referenceSources(schematic.instances).map((part) => part.id));
	const onGround = new Set(
		plugged.filter((p) => givers.has(p.part.id) && p.groupOf[p.footprint.legs.findIndex((leg) => leg.pin === 'minus')].net === ground).map((p) => p.part.id)
	);
	const first = (list: Placement[]) => list.sort((a, b) => Number(onGround.has(b.part)) - Number(onGround.has(a.part)));

	// Every board's rails are one board's, joined one to the next: as far as the last board anything is on.
	const ends = [...placements.flatMap((p) => Object.values(p.legs)), ...jumpers.flatMap((j) => [j.from, j.to])];
	const last = Math.max(0, ...ends.map((end) => ('on' in end ? boards.findIndex((b) => b.id === end.on) : -1)));
	if (onto) return { boards: boards.slice(0, Math.max(there.length, last + 1)), placements: first([...onto.breadboard.placements, ...placements]), jumpers: used() };
	// Before the feeds within a board, so that one kept for a rail nothing uses keeps none of these.
	const inner = railFeeds.splice(0);
	for (const net of [ground, main]) {
		if (net === null) continue;
		for (let board = 1; board <= last; board++) feed(net, railsOf(net, board - 1)[0]!, railsOf(net, board)[0]!);
	}
	railFeeds.push(...inner);
	return { boards: boards.slice(0, last + 1), placements: first(placements), jumpers: used() };

	/** What a place on the board is one conductor with by itself: its strip, or the pins of a part beside it that are one copper. */
	function nodeOf(end: LegEnd): string | null {
		if (!('on' in end)) return null;
		const board = there.findIndex((b) => b.id === end.on);
		if (board >= 0) return `${board}/${stripOf(end.hole)}`;
		const holder = schematic.instances.find((i) => i.id === end.on);
		return holder ? `${end.on}:${copperOf(holder, end.hole)}` : null;
	}

	/** What is joined on a board that is there already: the strips of each net, piece by piece, and the sockets still to be wired. */
	function survey({ breadboard }: Occupied): Standing {
		const parent = new Map<string, string>();
		const root = (node: string): string => {
			while (parent.get(node) !== node) node = parent.get(node)!;
			return node;
		};
		const add = (node: string) => parent.has(node) || parent.set(node, node);
		const join = (a: string, b: string) => {
			[a, b].forEach(add);
			parent.set(root(a), root(b));
		};
		const nets = new Map<string, string>();
		for (const { part, footprint, groupOf } of plugged) {
			const legs = breadboard.placements.find((p) => p.part === part.id)?.legs;
			const first = new Map<Group, string>();
			for (const [i, leg] of footprint.legs.entries()) {
				const node = legs?.[leg.name] && nodeOf(legs[leg.name]);
				if (!node) continue;
				join(node, first.get(groupOf[i]) ?? node);
				first.set(groupOf[i], node);
				nets.set(node, groupOf[i].net);
			}
		}
		const socketAt = new Map<string, Socket>();
		for (const socket of sockets) {
			const node = `${socket.holder.id}:${copperOf(socket.holder, socket.pins[0])}`;
			add(node);
			socketAt.set(node, socket);
			nets.set(node, socket.net);
		}
		const busy = new Set<string>();
		const ends = [...breadboard.placements.flatMap((p) => Object.values(p.legs)), ...breadboard.jumpers.flatMap((j) => [j.from, j.to])];
		for (const end of ends) if ('on' in end) busy.add(holeKey(end.on, end.hole));
		for (const { from, to } of breadboard.jumpers) {
			const [a, b] = [nodeOf(from), nodeOf(to)];
			if (a && b) join(a, b);
			else if (a ?? b) add((a ?? b)!);
		}
		const pieces = new Map<string, string[]>();
		for (const node of parent.keys()) pieces.set(root(node), [...(pieces.get(root(node)) ?? []), node]);

		const found: Standing = { pieces: new Map(), idle: [], open: [], undone: new Set() };
		for (const nodes of pieces.values()) {
			const net = nodes.map((node) => nets.get(node)).find((name) => name !== undefined);
			const strips = nodes.filter((node) => !socketAt.has(node));
			if (net === undefined) {
				found.idle.push(...strips);
				continue;
			}
			if (strips.length > 0) {
				found.pieces.set(net, [...(found.pieces.get(net) ?? []), strips]);
				continue;
			}
			// Sockets alone: with nothing else on the net, or joined to each other only.
			const own = nodes.map((node) => socketAt.get(node)!);
			if (own.length === places.get(net)) continue;
			const free = (socket: Socket) => ({ ...socket, pins: socket.pins.filter((pin) => !busy.has(holeKey(socket.holder.id, pin))) });
			const spare = own.map(free).find(({ pins }) => pins.length > 0);
			if (spare) {
				found.open.push(spare);
				continue;
			}
			// Each has one hole and it is taken: what joined them makes way for a strip to meet in.
			for (const jumper of breadboard.jumpers) if (nodes.includes(nodeOf(jumper.from)!)) found.undone.add(jumper);
			found.open.push(...own);
		}
		return found;
	}

	/** Whether a net that is on the board has no hole left to join it by. */
	function isFull(net: string): boolean {
		const linked = state.linked.get(net) ?? [];
		return linked.length > 0 && linked.every((strip) => freeIn(state, strip, new Set(), new Set()).length === 0);
	}

	/** Put what is on the board already into the state, and join what is in pieces. The net of a piece that has no hole left for that, or null. */
	function settle({ breadboard, taken }: Occupied, { pieces, idle, undone }: Standing): string | null {
		const spotOf = (end: LegEnd) => ('on' in end ? lattice.byKey.get(`${there.findIndex((b) => b.id === end.on)}:${end.hole}`) : undefined);
		const at = (end: LegEnd): Point | null => {
			const spot = spotOf(end);
			const beside = spot ? null : endPoint(table, end);
			return spot ? point(spot) : beside && { x: beside.x - shifts[0].x, y: beside.y - shifts[0].y };
		};
		for (const strip of idle) state.stripNet.set(strip, `strip ${strip}`);
		for (const [net, list] of pieces) {
			for (const strip of list.flat()) {
				state.stripNet.set(strip, net);
				if (isRailStrip(strip)) railNets.set(strip, net);
			}
			list.sort((a, b) => b.length - a.length);
			state.linked.set(net, list[0]);
		}
		for (const key of taken) {
			const cut = key.indexOf(':');
			const spot = spotOf({ on: key.slice(0, cut), hole: key.slice(cut + 1) });
			if (spot) state.used.add(spot.key);
		}
		const bodies: Array<{ item: Plugged; body: Body }> = [];
		for (const item of plugged) {
			const placement = breadboard.placements.find((p) => p.part === item.part.id);
			if (!placement) continue;
			const ends = item.footprint.legs.map((leg) => placement.legs[leg.name]);
			const spots = ends.flatMap((end) => spotOf(end) ?? []);
			for (const spot of spots) state.used.add(spot.key);
			const points = ends.map(at);
			if (!points.every((p): p is Point => p !== null)) continue;
			state.legs.push(...points);
			const body = bodyOn(item.part, points);
			if (body) bodies.push({ item, body });
			if (item.part.kind === 'battery') continue;
			if (item.footprint.shape.kind === 'flexible') state.leads.push([points[0], points[1]]);
			for (const { board, col } of spots) state.frontier[board] = Math.max(state.frontier[board], col);
		}
		for (const jumper of breadboard.jumpers) {
			if (undone.has(jumper)) continue;
			const [from, to] = [at(jumper.from), at(jumper.to)];
			for (const end of [jumper.from, jumper.to]) {
				const spot = spotOf(end);
				if (!spot) continue;
				state.used.add(spot.key);
				const net = state.stripNet.get(spot.strip);
				if (net !== undefined && !colours.has(net)) colours.set(net, jumper.colour);
			}
			if (!from || !to) continue;
			const board = 'on' in jumper.from ? there.findIndex((b) => b.id === (jumper.from as { on: string }).on) : -1;
			const by = shifts[Math.max(board, 0)];
			const path = [from, ...(jumper.bends ?? []).map((p) => ({ x: p.x - by.x, y: p.y - by.y })), to];
			state.wires.push({ path, box: boxAround(path) });
		}
		for (const { item, body } of bodies) {
			const box = boxOf(body);
			state.bodies.push({ body, box, handled: HANDLED.has(item.part.kind) });
			for (const spot of under(lattice, body, box)) if (!state.used.has(spot.key)) state.blocked.add(spot.key);
		}
		for (const [net, list] of pieces) {
			for (const strips of list.slice(1)) {
				const link = bestLink(state, strips.flatMap((strip) => freeIn(state, strip, new Set(), new Set())), state.linked.get(net)!, new Set());
				if (!link) return net;
				lay(net, link);
				state.linked.set(net, [...state.linked.get(net)!, ...strips]);
			}
		}
		return null;
	}

	function wireSockets(): boolean {
		const at = (socket: Socket, pin: string): Point => {
			const { x, y } = endPoint(table, { on: socket.holder.id, hole: pin })!;
			return { x: x - shifts[0].x, y: y - shifts[0].y };
		};
		/** Which way out of its part a socket is, towards the board. */
		const side = (socket: Socket, pin: string): 'above' | 'top' | 'bottom' | 'right' => {
			const shape = holderShape(lookOf(socket.holder))!;
			if (moduleOf(lookOf(socket.holder))) return 'above';
			const centre = table.holders.get(socket.holder.id)!;
			const p = at(socket, pin);
			const offset = { x: p.x + shifts[0].x - centre.x, y: p.y + shifts[0].y - centre.y };
			const top = offset.y - shape.body.y;
			const bottom = shape.body.y + shape.body.h - offset.y;
			const right = shape.body.x + shape.body.w - offset.x;
			return right < Math.min(top, bottom) ? 'right' : top < bottom ? 'top' : 'bottom';
		};
		/** Where a jumper from a column of a module's pins goes down: outside the module, past those of the pins under it. */
		const outside = (socket: Socket, pin: string): number | null => {
			const module = moduleOf(lookOf(socket.holder));
			if (module?.faces !== 'x') return null;
			const { x, y } = module.pins[pin];
			const under = Object.values(module.pins).filter((other) => other.x === x && other.y > y).length;
			return at(socket, pin).x + Math.sign(x) * (1.25 + under) * PITCH;
		};
		const direct: Array<[Socket, Socket]> = [];
		const toHole: Socket[] = [];
		for (const net of new Set(wanted.map((s) => s.net))) {
			const all = wanted.filter((s) => s.net === net);
			if (onto ? state.linked.has(net) : isRail(net) || plugged.some((p) => p.groups.some((g) => g.net === net))) toHole.push(...all);
			// Two sockets and nothing else: one jumper between them.
			else if (all.length === 2) direct.push([all[0], all[1]]);
			else {
				if (!hub(net, all.length)) return false;
				toHole.push(...all);
			}
		}

		interface Run {
			socket: Socket;
			pin: string;
			from: Point;
			side: ReturnType<typeof side>;
			to: Spot;
		}
		const runs: Run[] = [];
		const taken = new Set<string>();
		// The sockets furthest along first: their wires go in the inner lanes.
		for (const socket of [...toHole].sort((a, b) => at(b, b.pins[0]).x - at(a, a.pins[0]).x)) {
			const { net } = socket;
			let best: (Run & { cost: number }) | null = null;
			for (const pin of socket.pins) {
				const from = at(socket, pin);
				const way = side(socket, pin);
				// The sockets are beside the first board, so it is its rails they go to.
				if (!onto && isRail(net) && way === 'above' && !bridge(net, 0)) return false;
				const linked = state.linked.get(net)!;
				const strips = !onto && isRail(net) ? [railsOf(net, 0)[way === 'above' ? 1 : 0]!] : linked;
				for (const strip of strips) {
					if (!linked.includes(strip)) continue;
					const near = Math.max(1, Math.min(COLUMNS, Math.round(from.x / PITCH) + 1));
					const spots = isRailStrip(strip) ? railNear(state, strip, near, taken, 12) : freeIn(state, strip, taken, new Set());
					for (const to of spots) {
						const path = socketPath(from, way, point(to), 0, outside(socket, pin));
						const cost = wireCost(state, path) + 4 * socket.pins.indexOf(pin);
						if (!best || cost < best.cost) best = { socket, pin, from, side: way, to, cost };
					}
				}
			}
			if (!best) return false;
			taken.add(best.to.key);
			runs.push(best);
		}

		// Lanes: of those on one side, the leftmost socket goes furthest out, so that they nest.
		const lanes = new Map<string, number>();
		// Between the modules and the board there is room for a few only, so there one lane is for all that are not over each other.
		const along: Array<Array<readonly [number, number]>> = [];
		const freeLane = (a: number, b: number): number => {
			const [left, right] = [Math.min(a, b) - PITCH / 2, Math.max(a, b) + PITCH / 2];
			const free = along.findIndex((spans) => spans.every(([from, to]) => right <= from || left >= to));
			const lane = free < 0 ? along.length : free;
			(along[lane] ??= []).push([left, right]);
			return lane;
		};
		for (const run of [...runs].sort((a, b) => b.from.x - a.from.x)) {
			const out = outside(run.socket, run.pin);
			const straight = out === null && Math.abs(run.from.x - point(run.to).x) < PITCH;
			/** Among jumpers that are there already, the lane where the fewest are in the way. */
			const clear = () => {
				const costs = Array.from({ length: 6 }, (_, n) => wireCost(state, socketPath(run.from, run.side, point(run.to), n, out)));
				return costs.indexOf(Math.min(...costs));
			};
			const lane = onto ? clear() : run.side !== 'above' ? (lanes.get(run.side) ?? 0) : straight ? 0 : freeLane(out ?? run.from.x, point(run.to).x);
			lanes.set(run.side, Math.max(lanes.get(run.side) ?? 0, lane + 1));
			const path = socketPath(run.from, run.side, point(run.to), lane, out);
			addJumper(run.socket.net, { on: run.socket.holder.id, hole: run.pin }, hole(run.to), path);
		}
		for (const [a, b] of direct) {
			const [from, to] = [at(a, a.pins[0]), at(b, b.pins[0])];
			const lane = lanes.get('between') ?? 0;
			lanes.set('between', lane + 1);
			const high = BOARD_BODY.y - (0.5 + lane) * PITCH;
			const way = side(a, a.pins[0]) === 'above' ? [b, a] : [a, b];
			const path =
				side(way[0], way[0].pins[0]) === 'top' && side(way[1], way[1].pins[0]) === 'above'
					? [at(way[0], way[0].pins[0]), { x: at(way[0], way[0].pins[0]).x, y: high }, { x: at(way[1], way[1].pins[0]).x, y: high }, at(way[1], way[1].pins[0])]
					: [from, to];
			const [start, end] = path.length > 2 ? way : [a, b];
			addJumper(a.net, { on: start.holder.id, hole: start.pins[0] }, { on: end.holder.id, hole: end.pins[0] }, path);
		}
		return true;
	}

	/** Strips for a net that is in sockets only, to meet in: one for five of them, else several joined in a row. */
	function hub(net: string, sockets: number): boolean {
		// Each strip past the first costs a hole at both ends of the jumper to it.
		const needed = sockets <= 5 ? 1 : Math.ceil((sockets - 2) / 3);
		const strips: string[] = [];
		for (let board = 0; board < count; board++) {
			for (let col = Math.max(start, state.frontier[board] + 2); col <= COLUMNS; col++) {
				const strip = `${board}/${col} a-e`;
				if (state.stripNet.has(strip) || freeIn(state, strip, new Set(), new Set()).length < Math.min(5, sockets)) continue;
				state.stripNet.set(strip, net);
				if (strips.length > 0) {
					const link = bestLink(state, freeIn(state, strips.at(-1)!, new Set(), new Set()), [strip], new Set());
					if (!link) return false;
					lay(net, link);
				}
				strips.push(strip);
				state.frontier[board] = col;
				if (strips.length === needed) {
					state.linked.set(net, strips);
					return true;
				}
			}
		}
		return false;
	}

	/** How a jumper goes from a socket to a hole without running over the sockets beside it. */
	function socketPath(from: Point, way: 'above' | 'top' | 'bottom' | 'right', to: Point, lane: number, outside: number | null): Point[] {
		if (way === 'right') return [from, to];
		if (way === 'above') {
			const y = BOARD_BODY.y - (0.5 + lane) * PITCH;
			if (outside !== null) return [from, { x: outside, y: from.y }, { x: outside, y }, { x: to.x, y }, to];
			return Math.abs(from.x - to.x) < PITCH ? [from, to] : [from, { x: from.x, y }, { x: to.x, y }, to];
		}
		const y =
			way === 'top'
				? Math.min(BOARD_BODY.y, from.y) - (1.5 + lane) * PITCH
				: Math.max(BOARD_BODY.y + BOARD_BODY.h, from.y) + (0.5 + lane) * PITCH;
		return [from, { x: from.x, y }, { x: to.x, y }, to];
	}
}
