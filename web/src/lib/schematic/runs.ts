/**
 * The paths the current dots travel: conductors in series, laid end to end.
 *
 * A wire segment, a second one round the corner and the resistor after them
 * carry one current, so their dots are one row. Spaced from each one's own end
 * instead, the row broke at every corner and pin: two dots touching on one side
 * and a hole on the other, which reads as the flow jumping.
 */

/** A current as a sum of the run's element currents, each times its sign. */
export type Terms = ReadonlyArray<readonly [element: number, sign: number]>;

/** One straight conductor. Its current is positive from `a` to `b`. */
export interface Leg {
	/** Stable for one drawing: `wireId#segment` or `i:<instance>`. */
	key: string;
	ax: number;
	ay: number;
	bx: number;
	by: number;
	/** The point at each end, one name for conductors that meet. */
	from: string;
	to: string;
	/** For a wire, the key its current is filed under in a frame. */
	wire: string | null;
	/** For a leg through a part, the elements its current adds up from. */
	terms: Terms | null;
}

/** A leg where it lies on its run. */
export interface Piece {
	leg: Leg;
	/** Where it starts and which way it goes, walking the run. */
	x: number;
	y: number;
	dx: number;
	dy: number;
	/** Distance along the run to its start. */
	at: number;
	length: number;
	/** The leg's own direction is against the run's. */
	flip: boolean;
}

export interface Run {
	/** The least leg key in it, whose direction the run takes. */
	key: string;
	pieces: Piece[];
	length: number;
	/** The run ends where it starts: a whole loop in series. */
	closed: boolean;
	/** The piece the run's current is read from. */
	source: number;
	/**
	 * Runs listed before this one that it meets, whose pattern it can continue,
	 * those it meets alone first: that is where a break in the row would show.
	 */
	follows: Follow[];
}

/**
 * How one run's row goes on from another's, where they meet: while the two
 * carry one current, `phase = sign * leader's phase + shift`.
 */
export interface Follow {
	key: string;
	/** Minus one where both runs start, or both end, at the meeting point. */
	sign: 1 | -1;
	shift: number;
}

/**
 * Join legs into runs.
 *
 * `joins` says whether the two legs that meet alone at a point carry one
 * current. A leg that can never carry any is not to be passed in: it would
 * make a junction of the place it branches from.
 */
export function buildRuns(legs: readonly Leg[], joins: (point: string, a: Leg, b: Leg) => boolean): Run[] {
	const at = new Map<string, number[]>();
	legs.forEach((leg, index) => {
		for (const point of [leg.from, leg.to]) {
			const list = at.get(point);
			if (list) list.push(index);
			else at.set(point, [index]);
		}
	});

	const linked = new Map<string, boolean>();
	/** The leg that goes on from `point`, arriving on `index`, or -1. */
	const next = (point: string, index: number): number => {
		const list = at.get(point)!;
		if (list.length !== 2) return -1;
		const other = list[0] === index ? list[1] : list[0];
		if (other === index) return -1;
		let yes = linked.get(point);
		if (yes === undefined) linked.set(point, (yes = joins(point, legs[list[0]], legs[list[1]])));
		return yes ? other : -1;
	};

	const order = legs
		.map((_, index) => index)
		.sort((a, b) => (legs[a].key < legs[b].key ? -1 : legs[a].key > legs[b].key ? 1 : 0));
	const done = new Set<number>();
	const runs: Run[] = [];
	for (const seed of order) {
		if (done.has(seed)) continue;
		// Back from the seed to where its run starts, or all the way round.
		let first = seed;
		let start = legs[seed].from;
		let closed = false;
		for (;;) {
			const before = next(start, first);
			if (before < 0) break;
			if (before === seed) {
				closed = true;
				first = seed;
				start = legs[seed].from;
				break;
			}
			first = before;
			start = legs[first].from === start ? legs[first].to : legs[first].from;
		}

		const pieces: Piece[] = [];
		let length = 0;
		let index = first;
		let point = start;
		while (index >= 0 && !done.has(index)) {
			done.add(index);
			const leg = legs[index];
			const flip = leg.from !== point;
			const x = flip ? leg.bx : leg.ax;
			const y = flip ? leg.by : leg.ay;
			const toX = flip ? leg.ax : leg.bx;
			const toY = flip ? leg.ay : leg.by;
			const long = Math.hypot(toX - x, toY - y);
			const dx = long > 0 ? (toX - x) / long : 0;
			const dy = long > 0 ? (toY - y) / long : 0;
			pieces.push({ leg, x, y, dx, dy, at: length, length: long, flip });
			length += long;
			point = flip ? leg.from : leg.to;
			index = next(point, index);
		}

		// Back at the point it left, by way of a junction: the same loop to look
		// at, whatever else is tied to that point.
		closed ||= point === start;
		// The run goes the way its seed does.
		const own = pieces.findIndex((piece) => piece.leg === legs[seed]);
		if (pieces[own].flip) reverse(pieces, length);
		// A part knows its current exactly; a wire has it from the net's sum.
		const part = pieces.findIndex((piece) => piece.leg.terms !== null);
		runs.push({
			key: legs[seed].key,
			pieces,
			length,
			closed,
			source: part >= 0 ? part : 0,
			follows: []
		});
	}
	meet(runs);
	return runs;
}

/** Say which earlier runs each one touches, and how their rows line up there. */
function meet(runs: Run[]): void {
	const ends = new Map<string, Array<{ run: number; end: boolean }>>();
	const note = (point: string, run: number, end: boolean) => {
		const list = ends.get(point);
		if (list) list.push({ run, end });
		else ends.set(point, [{ run, end }]);
	};
	runs.forEach((run, index) => {
		if (run.closed) return;
		const first = run.pieces[0];
		const last = run.pieces[run.pieces.length - 1];
		note(first.flip ? first.leg.to : first.leg.from, index, false);
		note(last.flip ? last.leg.from : last.leg.to, index, true);
	});
	const fewest = [...ends.values()].sort((a, b) => a.length - b.length);
	for (const list of fewest) {
		for (const own of list) {
			for (const other of list) {
				if (other.run >= own.run) continue;
				const leader = runs[other.run];
				const mine = runs[own.run];
				// Both distances are measured from the meeting point, on either side of it.
				const sign = own.end === other.end ? -1 : 1;
				const theirs = other.end ? leader.length : 0;
				const ours = own.end ? mine.length : 0;
				mine.follows.push({ key: leader.key, sign, shift: ours - sign * theirs });
			}
		}
	}
}

function reverse(pieces: Piece[], length: number): void {
	pieces.reverse();
	for (const piece of pieces) {
		piece.x += piece.dx * piece.length;
		piece.y += piece.dy * piece.length;
		piece.dx = -piece.dx;
		piece.dy = -piece.dy;
		piece.at = length - piece.at - piece.length;
		piece.flip = !piece.flip;
	}
}

/**
 * Where the dots are along a run: the distance to the first, and between them.
 *
 * A loop has no ends for the row to start and stop at, so its spacing is
 * stretched to go round a whole number of times. `phase` runs over one
 * `spacing` of travel, whatever the stretched one comes to.
 */
export function dotRow(run: Run, phase: number, spacing: number): { first: number; step: number } {
	const step = run.closed ? run.length / Math.max(1, Math.round(run.length / spacing)) : spacing;
	const turned = (((phase % spacing) + spacing) % spacing) / spacing;
	return { first: turned * step, step };
}

/** The dots of one piece of a run. */
export function pieceDots(
	run: Run,
	piece: Piece,
	row: { first: number; step: number },
	each: (x: number, y: number) => void
): void {
	// Half open, so that the dot on a corner is drawn once: by the piece that
	// starts there. The far end of an open run is nobody's start.
	const end = piece.at + piece.length;
	const last = !run.closed && end >= run.length - 1e-6;
	for (let k = Math.max(0, Math.ceil((piece.at - row.first - 1e-6) / row.step)); ; k++) {
		const s = row.first + k * row.step;
		if (last ? s > end + 1e-6 : s >= end - 1e-6) break;
		const along = s - piece.at;
		each(piece.x + piece.dx * along, piece.y + piece.dy * along);
	}
}
