/**
 * What the instrument remembers.
 *
 * A run that never ends cannot be kept in full, and a scope does not pretend to:
 * it has a memory depth, the newest samples push the oldest out, and what is
 * gone is gone. That is the whole model here.
 *
 * The buffers are linear rather than circular, and twice as long as the depth
 * they promise. Appending writes at the end; when the far end is reached the
 * newest half is copied to the front and the rest is dropped. That costs one
 * copy every `depth` samples — and buys the thing a ring cannot give: every
 * channel is a contiguous run of memory, so a plot or a measurement can be
 * handed a plain `Float64Array` view with no copy and no wraparound to think
 * about.
 */

import type { Tally } from './schematic/readout';
import { sumTerms, type Term } from './current';
import type { Burst, Chunk, DigitalTransition, LogicState, PartFailure, TransientRun } from './engine';
import { MeterHistory, type MeterSpec, type SupplySpec } from './meter';
import type { Heat } from './power';

/**
 * Samples kept per channel.
 *
 * A screen is about a thousand pixels wide and the engine is asked for a couple
 * of hundred points per window, so this is on the order of a hundred windows of
 * history — enough that stopping and looking back over what just happened is
 * useful, and small enough that a dozen channels of it are a few megabytes.
 */
export const DEPTH = 20_000;

/**
 * Transitions kept per net beyond the sample memory.
 *
 * The memory is a fixed number of samples, and a busy circuit spends them in
 * milliseconds; a slow net — the top of a ripple counter — may not change once
 * in that time, and its frequency was unmeasurable for as long as the fast nets
 * were busy. Its edges are a few dozen objects, so the last of them are kept
 * however old they are.
 */
export const EDGE_HISTORY = 256;

/**
 * Most transitions kept per net for drawing.
 *
 * The samples of a slow sweep reach back hundreds of screens, and a net
 * toggling a thousand times a screen — anything faster is folded into a burst
 * by the engine — would keep a million edges in that span: more memory than
 * the rest of the run put together, for a stretch of lane nobody scrolls back
 * to. Three screens of the densest lane the trace resolves is plenty.
 */
export const EDGE_DEPTH = 5_000;

/**
 * The same for a net a protocol is read from, whose edges stay after the samples
 * have gone: a transfer can be longer than the window, as an OLED's redraw of
 * 25 ms in one is, and without its start nothing of it can be read.
 */
export const DECODED_DEPTH = 60_000;

/** The states of an edge set aside, by the number it comes with. */
const ASIDE_STATES: readonly LogicState[] = ['low', 'high', 'unknown', 'highz'];

/** Buckets of the envelope across one window: more than a screen has pixel columns. */
export const ENVELOPE_BUCKETS = 2_000;

/** Most points the envelope keeps, all signals together. A large circuit gets coarser buckets. */
const ENVELOPE_POINTS = 1_000_000;

/** One signal's history. */
class Channel {
	private data: Float64Array;
	length = 0;

	constructor(private readonly depth: number) {
		this.data = new Float64Array(depth * 2);
	}

	append(values: Float64Array): void {
		if (values.length === 0) return;
		// A single chunk longer than the whole memory: keep its tail and nothing
		// else, which is what the memory would have ended up holding anyway.
		if (values.length >= this.depth) {
			this.data.set(values.subarray(values.length - this.depth));
			this.length = this.depth;
			return;
		}
		if (this.length + values.length > this.data.length) this.compact();
		this.data.set(values, this.length);
		this.length += values.length;
	}

	/** Take the newest sample back. */
	drop(): void {
		this.length = Math.max(0, this.length - 1);
	}

	/** Slide the newest `depth` samples to the front and forget the rest. */
	private compact(): void {
		const keep = Math.min(this.length, this.depth);
		this.data.copyWithin(0, this.length - keep, this.length);
		this.length = keep;
	}

	get view(): Float64Array {
		return this.data.subarray(0, this.length);
	}
}

/** A probed current: the probe's key and the element currents that make it up. */
export interface Tap {
	key: string;
	terms: readonly Term[];
}

/**
 * What is left of samples the memory has let go: the lowest and the highest of
 * every signal, bucket by bucket across one window.
 *
 * A screen shows no more of a long window than that, so a pulse narrower than a
 * bucket still stands at its full height. It is a picture and not a record:
 * nothing is measured on it.
 *
 * Each bucket is two points on a time axis the signals share, its first instant
 * and its last, with each signal's two extremes in the order they came.
 */
class Envelope {
	private readonly time: Channel;
	private readonly signals: Channel[];
	private readonly buckets: number;
	/** The bucket still open: where it began and ended, and each signal's extremes. */
	private from = 0;
	private to = 0;
	private samples = 0;
	private readonly low: Float64Array;
	private readonly high: Float64Array;
	private readonly lowAt: Float64Array;
	private readonly highAt: Float64Array;

	constructor(signals: number) {
		this.buckets = Math.max(
			100,
			Math.min(ENVELOPE_BUCKETS, Math.floor(ENVELOPE_POINTS / (2 * Math.max(signals, 1))))
		);
		this.time = new Channel(this.buckets * 2);
		this.signals = Array.from({ length: signals }, () => new Channel(this.buckets * 2));
		this.low = new Float64Array(signals);
		this.high = new Float64Array(signals);
		this.lowAt = new Float64Array(signals);
		this.highAt = new Float64Array(signals);
	}

	add(time: Float64Array, values: readonly Float64Array[], window: number): void {
		const width = window / this.buckets;
		let start = 0;
		while (start < time.length) {
			if (this.samples > 0 && time[start] - this.from >= width) this.close();
			if (this.samples === 0) {
				this.from = time[start];
				this.low.fill(Infinity);
				this.high.fill(-Infinity);
			}
			let end = start + 1;
			while (end < time.length && time[end] - this.from < width) end++;
			for (let i = 0; i < this.signals.length; i++) {
				const series = values[i];
				if (!series) continue;
				for (let k = start; k < end; k++) {
					const v = series[k];
					if (v < this.low[i]) {
						this.low[i] = v;
						this.lowAt[i] = time[k];
					}
					if (v > this.high[i]) {
						this.high[i] = v;
						this.highAt[i] = time[k];
					}
				}
			}
			this.to = time[end - 1];
			this.samples += end - start;
			start = end;
		}
	}

	private close(): void {
		const single = this.samples === 1;
		this.time.append(single ? Float64Array.of(this.from) : Float64Array.of(this.from, this.to));
		for (let i = 0; i < this.signals.length; i++) {
			const rising = this.lowAt[i] <= this.highAt[i];
			const first = rising ? this.low[i] : this.high[i];
			const second = rising ? this.high[i] : this.low[i];
			this.signals[i].append(single ? Float64Array.of(first) : Float64Array.of(first, second));
		}
		this.samples = 0;
	}

	/** The oldest instant it is sure to still cover once the next points are in. */
	get earliest(): number | undefined {
		const time = this.time.view;
		return time[Math.max(0, time.length - this.buckets * 2)];
	}

	get view(): { time: Float64Array; signals: Float64Array[] } {
		return { time: this.time.view, signals: this.signals.map((c) => c.view) };
	}
}

/**
 * The acquisition: every channel, plus what the digital side did.
 *
 * Shaped so that `run()` hands back exactly what a completed run used to look
 * like. Everything downstream — the flow planner, the scope, the readings on the
 * drawing — asks the same questions of it as before, and does not need to know
 * whether the samples arrived all at once or are still arriving.
 */
export class Capture {
	private readonly times = new Channel(DEPTH);
	private readonly signals: Channel[];
	private readonly currentChannels: Channel[];
	/** Per net, the transitions still inside the memory. */
	readonly digital: DigitalTransition[][];
	/**
	 * Per net, the spans it switched through too fast to record, still inside
	 * the memory. The engine hands a long one over in pieces, one per frame;
	 * they are joined here, so a span reads as what it is: one stretch of the
	 * net being busy.
	 */
	readonly bursts: Burst[][];
	readonly failures: PartFailure[] = [];
	/** What the engine has been through over the whole sweep, as it last reported. */
	private stats = {
		accepted_steps: 0,
		rejected_steps: 0,
		newton_iterations: 0,
		digital_events: 0,
		work: 0
	};
	/** The nets whose edges a protocol is read from. */
	private kept = new Set<number>();
	/** Per net, when it was last started to be looked at. */
	private readonly looked: number[] = [];
	/** Level each net was at when the memory begins, for a trace with no edge in it. */
	private readonly opening: LogicState[];
	/** Per net, the last `EDGE_HISTORY` transitions, whether or not the memory still covers them. */
	private readonly history: DigitalTransition[][];
	/** Level each net was at before the oldest transition in `history`. */
	private readonly beforeHistory: LogicState[];
	private cached: TransientRun | null = null;
	/** Further back than the samples: what a window longer than the memory shows. */
	private readonly envelope: Envelope;
	/** What the multimeters and supplies read of the run, kept for longer than a fast signal's samples; null with none. */
	meterHistory: MeterHistory | null = null;
	/** The window the screen shows, in seconds: what the envelope is to reach across. Zero for no envelope. */
	window = 0;
	/** The same for the sums of currents that are probed, or null with none. */
	private tapped: { id: string; taps: readonly Tap[]; envelope: Envelope } | null = null;
	/** Per net, the instant its transitions are complete from: older ones have been let go. */
	private readonly complete: number[];
	/** The nets whose newest transition belongs to `hold`, or null with nothing held. */
	private held: number[] | null = null;
	/**
	 * Wall-clock time spent solving, over every piece added. The footer read a
	 * hard-coded 0 ms for every live run before this was kept.
	 */
	private elapsedMs = 0;

	constructor(
		readonly unknownNames: string[],
		readonly elementNames: string[],
		readonly netNames: string[],
		readonly nodeCount: number
	) {
		this.signals = unknownNames.map(() => new Channel(DEPTH));
		this.currentChannels = elementNames.map(() => new Channel(DEPTH));
		this.digital = netNames.map(() => []);
		this.bursts = netNames.map(() => []);
		this.opening = netNames.map(() => 'unknown');
		this.history = netNames.map(() => []);
		this.beforeHistory = netNames.map(() => 'unknown');
		this.envelope = new Envelope(unknownNames.length);
		this.complete = netNames.map(() => -Infinity);
	}

	/** The newest sample of one unknown, `v(n1)`, or 0 where there is none, as ground has none. */
	latest(unknown: string): number {
		return this.signals[this.unknownNames.indexOf(unknown)]?.view.at(-1) ?? 0;
	}

	/** The newest current through one element, or 0 where there is none by that name. */
	latestCurrent(element: string): number {
		return this.currentChannels[this.elementNames.indexOf(element)]?.view.at(-1) ?? 0;
	}

	/** Simulated time of the newest sample. */
	get now(): number {
		const time = this.times.view;
		return time.length ? time[time.length - 1] : 0;
	}

	/** Simulated time of the oldest sample still remembered. */
	get earliest(): number {
		const time = this.times.view;
		return time.length ? time[0] : 0;
	}

	get length(): number {
		return this.times.length;
	}

	/** What the resistors take, or null with none to watch. */
	heat: Heat | null = null;
	/** The counters and wattmeters that are given every piece of the run. */
	tallies: ReadonlyMap<string, Tally> = new Map();

	/** Keep a history for these meters and supplies from the next samples on. */
	average(meters: readonly MeterSpec[], supplies: readonly SupplySpec[] = []): void {
		this.meterHistory =
			meters.length + supplies.length > 0 ? new MeterHistory(meters, this.unknownNames, this.elementNames, supplies) : null;
	}

	add(chunk: Chunk): void {
		this.release();
		this.meterHistory?.add(chunk.time, chunk.signalsByIndex, chunk.currents);
		this.heat?.add(chunk.time, chunk.currents);
		for (const tally of this.tallies.values()) tally.add(chunk);
		if (this.window > 0) this.envelope.add(chunk.time, chunk.signalsByIndex, this.window);
		if (this.window > 0 && this.tapped) {
			const sums = this.sums(this.tapped.taps, chunk.currents, chunk.time.length);
			this.tapped.envelope.add(chunk.time, sums, this.window);
		}
		this.times.append(chunk.time);
		for (let i = 0; i < this.signals.length; i++) {
			this.signals[i].append(chunk.signalsByIndex[i] ?? new Float64Array(0));
		}
		for (let i = 0; i < this.currentChannels.length; i++) {
			this.currentChannels[i].append(chunk.currents[i] ?? new Float64Array(0));
		}
		for (let net = 0; net < this.digital.length; net++) {
			for (const piece of chunk.bursts[net] ?? []) {
				const spans = this.bursts[net];
				const last = spans[spans.length - 1];
				if (last && piece.from <= last.to) {
					last.to = piece.to;
					last.edges += piece.edges;
					last.high += piece.high;
				} else {
					spans.push({ ...piece });
				}
			}
			const events = chunk.digital[net];
			if (!events || !events.length) continue;
			const kept = this.digital[net];
			// Not spread into one call: a frame can hold more edges than a call takes.
			for (const event of events) kept.push(event);
			const depth = this.kept.has(net) ? DECODED_DEPTH : EDGE_DEPTH;
			if (kept.length > depth) {
				const drop = kept.length - depth;
				this.opening[net] = kept[drop - 1].state;
				this.complete[net] = kept[drop - 1].time;
				kept.splice(0, drop);
			}
			const history = this.history[net];
			for (const event of events) history.push(event);
			if (history.length > EDGE_HISTORY) {
				const drop = history.length - EDGE_HISTORY;
				this.beforeHistory[net] = history[drop - 1].state;
				history.splice(0, drop);
			}
		}
		this.failures.push(...chunk.failures);
		// Totals, not increments: adding them up counted every step once per
		// chunk that came after it, and the footer said a hundred thousand steps
		// for a run of four hundred.
		this.stats = { ...chunk.stats };
		this.elapsedMs += chunk.elapsedMs ?? 0;
		// The lanes reach as far back as the traces do.
		this.forget(Math.min(this.earliest, this.envelope.earliest ?? Infinity));
		this.cached = null;
		if (chunk.stopped) this.hold(chunk.stopped);
	}

	/**
	 * Show the circuit where a debugger stopped it. That instant is inside a step the
	 * engine has still to finish, and no sample of the run: the next piece takes it
	 * back, and leaves what a run with no stop in it would have.
	 */
	private hold(stopped: NonNullable<Chunk['stopped']>): void {
		// Not solved there: what is shown is the last sample there is, at its own time.
		if (stopped.solution.length < this.signals.length) return;
		this.times.append(Float64Array.of(stopped.time));
		this.signals.forEach((signal, k) => signal.append(Float64Array.of(stopped.solution[k] ?? 0)));
		this.currentChannels.forEach((current, k) => current.append(Float64Array.of(stopped.currents[k] ?? 0)));
		this.held = stopped.digital.map(({ net, time, state }) => {
			this.digital[net].push({ time, state });
			this.history[net].push({ time, state });
			return net;
		});
	}

	private release(): void {
		if (!this.held) return;
		for (const channel of [this.times, ...this.signals, ...this.currentChannels]) channel.drop();
		for (const net of this.held) {
			this.digital[net].pop();
			this.history[net].pop();
		}
		this.held = null;
	}

	/**
	 * Drop digital transitions that have fallen out of memory.
	 *
	 * The last one before the window survives, moved into `opening`: it is what
	 * says what the net has been sitting at all along. Dropping it outright would
	 * leave a net that has not changed in a while with no level at all.
	 */
	private forget(from: number): void {
		for (let net = 0; net < this.digital.length; net++) {
			const events = this.digital[net];
			let drop = 0;
			if (this.kept.has(net)) continue;
			while (drop < events.length && events[drop].time < from) drop++;
			if (drop === 0) continue;
			this.opening[net] = events[drop - 1].state;
			this.complete[net] = events[drop - 1].time;
			events.splice(0, drop);
		}
		for (const [net, spans] of this.bursts.entries()) {
			if (this.kept.has(net)) continue;
			let drop = 0;
			while (drop < spans.length && spans[drop].to < from) drop++;
			if (drop > 0) spans.splice(0, drop);
		}
	}

	/** Keep more of these nets' edges, by name, and of no others. */
	keep(names: readonly string[]): void {
		this.kept = new Set(names.map((name) => this.netNames.indexOf(name)));
	}

	/** Put back the edges the engine folded and set aside: what was one band is a line that can be read. */
	unfold(net: number, aside: Float64Array): void {
		const made = this.unfolded(net, aside);
		if (!made) return;
		// In place: the run that was handed out holds these arrays.
		this.digital[net].length = 0;
		for (const event of made.events) this.digital[net].push(event);
		this.bursts[net].length = 0;
		for (const span of made.bursts) this.bursts[net].push(span);
		this.cached = null;
	}

	/**
	 * A net with those edges put back, the record left as it is: null where there
	 * is nothing to put back. `aside` is as the engine gives it.
	 */
	unfolded(net: number, aside: Float64Array): { events: DigitalTransition[]; bursts: Burst[] } | null {
		if (net < 0) return null;
		// Older than what the record has let go of, the edges between these are gone.
		let k = 0;
		while (k < aside.length && aside[k] <= this.completeSince(net)) k += 2;
		if (k === aside.length) return null;
		const start = aside[k];
		// What is told edge by edge from there on is no burst any more.
		const spans = this.bursts[net].filter((span) => span.from < start).map((span) => ({ ...span, to: Math.min(span.to, start) }));
		// Full, it has let edges go itself: nothing is read from before it.
		if (aside.length === 2 * DECODED_DEPTH && spans.at(-1)?.to !== start) spans.push({ from: start, to: start, edges: 0, high: 0 });

		const events: DigitalTransition[] = [];
		let state = this.opening[net];
		const add = (time: number, next: LogicState) => {
			// Where a burst ended, the record says the level the net was left at again.
			if (next !== state) events.push({ time, state: (state = next) });
		};
		for (const event of this.digital[net]) {
			for (; k < aside.length && aside[k] < event.time; k += 2) add(aside[k], ASIDE_STATES[aside[k + 1]]);
			// The record says that instant already.
			while (k < aside.length && aside[k] === event.time) k += 2;
			add(event.time, event.state);
		}
		for (; k < aside.length; k += 2) add(aside[k], ASIDE_STATES[aside[k + 1]]);
		return { events, bursts: spans };
	}

	/** Whether more of a net's edges are kept, reaching back past the samples. */
	keeps(net: number): boolean {
		return this.kept.has(net);
	}

	/** These nets, by name, are looked at from `time` on. */
	drawing(names: readonly string[], time: number): void {
		for (const name of names) this.looked[this.netNames.indexOf(name)] = time;
	}

	/**
	 * Since when a net has been looked at. A bus drawn only while it is jumps at
	 * that instant to its levels of the moment, which is no edge of its own.
	 */
	drawnSince(net: number): number {
		return this.looked[net] ?? 0;
	}

	/** The instant a net's kept transitions are complete from. */
	completeSince(net: number): number {
		return this.complete[net] ?? -Infinity;
	}

	/** The level a net sits at when the visible history opens. */
	openingState(net: number): LogicState {
		return this.opening[net] ?? 'unknown';
	}

	/**
	 * A net's recent edges, reaching further back than the samples do.
	 *
	 * For measuring: a period is two rising edges, and on a slow net those can
	 * be seconds apart while the memory holds milliseconds.
	 */
	edges(net: number): { events: readonly DigitalTransition[]; opening: LogicState } {
		return { events: this.history[net] ?? [], opening: this.beforeHistory[net] ?? 'unknown' };
	}

	/** The envelope, where it says anything the samples do not: once some have been let go. */
	private older(): TransientRun['older'] {
		const from = this.envelope.earliest;
		if (from === undefined || from >= this.earliest) return undefined;
		return { ...this.envelope.view, from };
	}

	private sums(taps: readonly Tap[], currents: readonly Float64Array[], length: number): Float64Array[] {
		return taps.map((tap) => sumTerms(tap.terms, this.elementNames, currents, length));
	}

	/**
	 * Keep an envelope of these sums of currents too. It starts from the samples
	 * still held: what was let go before was not being kept.
	 */
	tap(taps: readonly Tap[]): void {
		const id = JSON.stringify(taps);
		if (id === (this.tapped?.id ?? '[]')) return;
		this.tapped = null;
		this.cached = null;
		if (taps.length === 0) return;
		const envelope = new Envelope(taps.length);
		if (this.window > 0 && this.times.length > 0) {
			const held = this.currentChannels.map((c) => c.view);
			envelope.add(this.times.view, this.sums(taps, held, this.times.length), this.window);
		}
		this.tapped = { id, taps, envelope };
	}

	private olderCurrents(): TransientRun['olderCurrents'] {
		const from = this.tapped?.envelope.earliest;
		if (!this.tapped || from === undefined || from >= this.earliest) return undefined;
		const { time, signals } = this.tapped.envelope.view;
		return { time, byKey: new Map(this.tapped.taps.map((tap, k) => [tap.key, signals[k]])) };
	}

	/** Everything remembered, in the shape a finished run has. */
	run(): TransientRun {
		if (this.cached) return this.cached;
		const signalsByIndex = this.signals.map((c) => c.view);
		const signals = new Map<string, Float64Array>();
		this.unknownNames.forEach((name, index) => signals.set(name, signalsByIndex[index]));
		this.cached = {
			time: this.times.view,
			signals,
			signalsByIndex,
			unknownNames: this.unknownNames,
			nodeCount: this.nodeCount,
			elementNames: this.elementNames,
			currents: this.currentChannels.map((c) => c.view),
			netNames: this.netNames,
			digital: this.digital,
			bursts: this.bursts,
			failures: this.failures,
			stats: { ...this.stats },
			elapsedMs: this.elapsedMs,
			older: this.older(),
			olderCurrents: this.olderCurrents()
		};
		return this.cached;
	}
}
