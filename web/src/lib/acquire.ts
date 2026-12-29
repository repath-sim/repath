/**
 * The sweep: wall-clock time turned into simulated time, a frame at a time.
 *
 * This is the difference between a simulator and a player. Nothing here is ever
 * recomputed — each frame asks the engine for the next slice of the run and the
 * engine carries on from where it was, holding every capacitor's charge and
 * every flip-flop's state. So a switch thrown now is thrown now: the past is
 * already solved and cannot be revised by anything you do to the circuit, which
 * is exactly what a rewind-and-re-solve model could never promise.
 *
 * What the drawing shows is therefore always the newest instant, and there is
 * nothing to seek to. Stop, and the last thing acquired stays on the screen to
 * be measured.
 */

import type { BusLog, BusRequest } from './schematic/adapter';
import type { LoosePins } from './schematic/loose-pins';
import { Capture, DECODED_DEPTH } from './capture';
import {
	EngineError,
	I2C_DRAWN_STEP,
	LiveRun,
	type LogicState,
	type McuSnapshot,
	type McuState,
	type Retune,
	type SolveFailure
} from './engine';
import type { LcdFrame } from './schematic/lcd';
import type { MatrixFrame } from './schematic/max7219';
import type { StepperFrame } from './schematic/stepper-motor';
import type { DhtFrame } from './schematic/dht22';
import type { DsFrame } from './schematic/ds18b20';
import type { OledFrame } from './schematic/oled';
import type { PixelFrame } from './schematic/ws2812';
import type { BuzzerState } from './schematic/buzzer';
import type { ServoFrame } from './schematic/servo';

/** A stretch of a run, solved with one step ceiling. */
interface Slice {
	until: number;
	maxStep: number;
}

export interface AcquisitionHost {
	/** New samples have landed. */
	onChunk(): void;
	/**
	 * The run gave up. The message is the engine's own, and `failure` says
	 * where in the circuit, when the solve itself is what failed.
	 */
	onError(message: string, failure?: SolveFailure | null): void;
	/** Simulated seconds per second of wall clock. */
	rate(): number;
	/** The signals on the scope, by node or net name. None where there is no scope. */
	watched?(): readonly string[];
	/** The nets a protocol is being read from, by name: every edge of them is kept. */
	decoded?(): readonly string[];
	/** The nets a frequency counter reads, by name: every edge of them is recorded. */
	counted?(): readonly string[];
	/** Asked where a debugger has stopped the run: true to go on through it. */
	passes?(): boolean;
}

/**
 * What a debugger hears of the runs. It is only told: the run goes on being the
 * page's, and the page works with no debugger there. See lib/debugger.
 */
export interface DebugListener {
	/** A run has been set up and has not moved yet. */
	begin(run: Acquisition): void;
	/** The run is about to go on. True to have it stay: there is more to see where it is. */
	stays(): boolean;
	/** A stop of the engine's: true to go on through it, for one that is not to stay at. */
	passes(): boolean;
	/** The run has come to rest, at a stop of the debugger's or for any other reason. */
	rest(): void;
	end(): void;
	/** The line of a sketch the run is stopped at, or 0. */
	readonly line: number;
	/** How many times it has stopped a run. */
	readonly stops: number;
}

/**
 * Longest slice of wall clock a single frame may stand in for.
 *
 * A tab left in the background hands back one enormous delta on its first frame,
 * and honouring it would ask for a tenth of a second of simulation in one go —
 * a freeze, and of the least interesting kind, since nobody was watching.
 */
const MAX_FRAME = 0.05;

/**
 * Seconds of frames after a run starts, goes on, or comes back into view, whose
 * time over `MAX_FRAME` is not counted against its speed: the page is laying
 * itself out, which says nothing of how the run will go.
 */
const SETTLING = 0.5;

/** A frame this many seconds late was not slow: the machine slept, or the page was not drawn at all. */
const SUSPENDED = 2;

/**
 * Longest stretch of wall clock a run may be late by and still make up.
 *
 * What costs the engine most can come in bursts: a strip of LEDs is sent
 * hundreds of edges in a millisecond, then nothing for eighty. The frames with
 * the edges run out of their share, and the easy ones after them have time to
 * spare. A run that is slow all the time is past this at once, and stays slow
 * motion.
 */
const MOST_LATE = 0.1;

/**
 * Wall-clock milliseconds a frame may spend inside the engine.
 *
 * Half of a sixty-hertz frame, leaving the other half for drawing what came
 * out. The engine is handed a step budget sized to fit this from how fast its
 * steps have been going, and stops short of the frame's target when it runs
 * out — so a clock turned up to a hundred megahertz slows the sweep down rather
 * than freezing the page, which is what it did when a frame ran to its target
 * however long that took.
 */
const ENGINE_MS = 8;

/**
 * The share of a longer frame the engine may have, and the most that comes to.
 *
 * A page that draws thirty times a second has twice the simulated time to cover
 * in each frame: held to the eight milliseconds of a short one, the engine got a
 * quarter of the clock, and a circuit it could have kept up with ran at half
 * speed. A run that needs less than this still stops at the frame's target.
 */
const ENGINE_SHARE = 0.5;
const MOST_ENGINE_MS = 20;

/** Steps allowed before anything has been measured. */
const OPENING_BUDGET = 2_000;

/** The budget never goes below this: a frame that could not take a step would never learn its speed. */
const LEAST_BUDGET = 200;

/** Samples across one window: what the step ceiling is set from. */
const SAMPLES_PER_WINDOW = 200;

/**
 * Samples across the part of a frame's span that no screen will show.
 *
 * At real time on a narrow window, a frame carries more simulated time than the
 * window is wide: sixteen milliseconds of it at a five-millisecond window. Only
 * the last window's worth is ever drawn — the frames are snapshots, and the
 * stretch between them is never on screen. Solving that stretch at the
 * window's resolution was forty thousand steps a second for samples nobody
 * would see, and the sweep fell behind the clock the moment the scope was
 * zoomed in. Now the run is solved coarsely up to where the window opens and
 * finely across it. The coarse part is a ceiling, not a grid: the circuit's own
 * dynamics and every logic edge that reaches the analog side still cut the
 * steps as short as they need to be.
 */
const SAMPLES_BETWEEN_WINDOWS = 20;

export class Acquisition {
	readonly capture: Capture;
	private run: LiveRun;
	private frame: number | null = null;
	private lastWall = 0;
	/** What is left of `SETTLING`. */
	private settling = 0;
	/** A page hidden or shown: the frames stop or begin again. */
	private readonly shown = () => {
		this.settling = SETTLING;
	};
	/** The signals the engine was last told are being looked at. */
	private watching = '';
	/** The nets the engine was last told to keep every edge of. */
	private keptNets = '';
	/** Simulated seconds that frames before this one were asked for and had no time to solve. */
	private owed = 0;
	/** Simulated time this sweep stops at, for a single-shot capture. */
	private limit: number | null = null;
	/**
	 * Whether this was a single shot.
	 *
	 * Kept after the sweep ends rather than cleared with the limit: what it was is
	 * still the answer to "is this a finished window or a run somebody paused",
	 * and those are measured differently.
	 */
	single = false;
	/**
	 * How fast the run is really going against the wall clock, as a fraction of
	 * what was asked for. Below one, either the circuit cannot be solved this
	 * fast or the page cannot draw often enough (see `MAX_FRAME`), and saying so
	 * is better than pretending the timebase is being honoured.
	 */
	keeping = 1;

	/**
	 * Solver work per wall-clock millisecond, as recently measured, in steps —
	 * the engine counts a digital event as a fraction of one.
	 *
	 * What the next frame's budget is sized from. Eased like `keeping`, so one
	 * frame that happened to share the machine with something else does not
	 * halve the next.
	 */
	private stepsPerMs: number | null = null;
	private workSoFar = 0;
	/** The step ceiling across a window: what the screen resolves. */
	private fine: number;
	/**
	 * What was left of a frame when a debugger stopped the run in it, to be finished before
	 * anything else: the engine's results depend on where the slices end, and with these
	 * finished they are those of a run with no stop.
	 */
	private unfinished: Slice[] = [];
	/** Whether the sweep is at rest because a debugger stopped it. */
	halted = false;

	constructor(
		netlist: unknown,
		maxStep: number,
		private readonly host: AcquisitionHost
	) {
		this.fine = maxStep;
		this.run = new LiveRun(netlist, maxStep);
		this.capture = new Capture(
			this.run.unknownNames,
			this.run.elementNames,
			this.run.netNames,
			this.run.nodeCount
		);
		this.capture.window = maxStep * SAMPLES_PER_WINDOW;
		this.capture.add(this.run.first);
		this.run.setTraceStep(maxStep);
		// So that a decoder opened later can read what the lanes only show as bands.
		this.run.setEdgesAside(DECODED_DEPTH);
		this.follow();
	}

	/** When a transfer on a net was not drawn: see `LiveRun.unseen`. */
	unseen(name: string): Float64Array {
		return this.run.unseen(name);
	}

	/** What the engine folded of a net and set aside. */
	aside(name: string): Float64Array {
		return this.run.readAside(name);
	}

	/**
	 * Tell the engine what the scope looks at, if that changed: a probe goes in
	 * mid-run, and a decoder is opened on a run that has stopped.
	 */
	follow(): void {
		const decoded = this.host.decoded?.() ?? [];
		// Every edge of what a counter reads is asked for too; the scope keeps none of it.
		const edges = [...decoded, ...(this.host.counted?.() ?? [])];
		if (edges.join() !== this.keptNets) {
			this.keptNets = edges.join();
			this.run.keepEdges(edges);
			this.capture.keep(decoded);
			// A line read from now on gets back what was folded before.
			for (const name of decoded) this.capture.unfold(this.run.netNames.indexOf(name), this.aside(name));
		}
		// Within rounding of the step: a window of 10 ms is one.
		const signals = this.fine <= I2C_DRAWN_STEP * 1.001 ? [...(this.host.watched?.() ?? []), ...decoded] : [];
		const key = signals.join();
		if (key === this.watching) return;
		// An I²C bus is drawn from here on, and its lines jump to where the chip has them.
		const before = new Set(this.watching.split(','));
		this.capture.drawing(signals.filter((signal) => !before.has(signal)), this.run.time);
		this.watching = key;
		this.run.watch(signals);
	}

	/** Simulated seconds reached. */
	get time(): number {
		return this.run.time;
	}

	/** Whether the sweep is going. */
	get sweeping(): boolean {
		return this.frame !== null;
	}

	start(): void {
		if (this.frame !== null) return;
		// Going on from a debugger's stop, a single shot is still one.
		if (this.limit === null) this.single = false;
		this.halted = false;
		this.lastWall = performance.now();
		this.owed = 0;
		this.settling = SETTLING;
		globalThis.document?.addEventListener('visibilitychange', this.shown);
		this.frame = requestAnimationFrame(this.step);
	}

	/** Sweep once, for `span` simulated seconds, and stop there. */
	startSingle(span: number): void {
		const limit = this.run.time + Math.max(span, 0);
		this.start();
		this.limit = limit;
		this.single = true;
	}

	stop(): void {
		if (this.frame !== null) cancelAnimationFrame(this.frame);
		this.frame = null;
		this.limit = null;
		globalThis.document?.removeEventListener('visibilitychange', this.shown);
	}

	close(): void {
		this.stop();
		this.run.free();
	}

	/** Throw a switch: its actuator gets a new waveform from this instant on. */
	setWaveform(source: string, waveform: unknown): boolean {
		return this.run.setWaveform(source, waveform);
	}

	/** Move a logic source now. */
	setLogic(name: string, state: LogicState): boolean {
		return this.run.setLogic(name, state, this.run.time);
	}

	/** Give an element a new value now: at the instant the run has reached. */
	retune(name: string, change: Retune): boolean {
		return this.run.retune(name, change, this.run.time);
	}

	/** Type bytes into a serial monitor now. */
	sendSerial(converter: string, bytes: Uint8Array, baud: number): boolean {
		return this.run.sendSerial(converter, bytes, baud, this.run.time);
	}

	/** Have a bus adapter do a transfer now. */
	sendBus(name: string, request: BusRequest): boolean {
		return this.run.sendBus(name, request, this.run.time);
	}

	/** A bus adapter's transfers, if they have changed since the log `seen`. */
	transfers(name: string, seen: number): BusLog | null {
		return this.run.transfers(name, seen);
	}

	/** What a microcontroller has sent from its `from`-th byte on, and whether it stopped. */
	mcuState(name: string, from: number): McuState | null {
		return this.run.mcuState(name, from);
	}

	/** The pins nothing in a microcontroller holds, taking the reads of them. */
	loosePins(name: string): LoosePins | null {
		return this.run.loosePins(name);
	}

	/** A microcontroller's registers and memory right now. */
	mcuSnapshot(name: string): McuSnapshot | null {
		return this.run.mcuSnapshot(name);
	}

	mcuEeprom(name: string): Uint8Array | null {
		return this.run.mcuEeprom(name);
	}

	/** Stop the sweep before each of these instructions of a microcontroller. */
	setBreakpoints(name: string, words: Uint32Array): void {
		this.run.setBreakpoints(name, words);
	}

	/** Stop the sweep at a breakpoint only where its check holds; see `LiveRun.setChecks`. */
	setChecks(name: string, checks: Float64Array): void {
		this.run.setChecks(name, checks);
	}

	/** Stop the sweep after a microcontroller changes one of these; see `LiveRun.setWatches`. */
	setWatches(name: string, watches: Uint32Array): void {
		this.run.setWatches(name, watches);
	}

	/** Stop the sweep once, at one of `targets`; see `LiveRun.setStep`. */
	setStep(name: string, targets: Uint32Array | null, interrupts = false): void {
		this.run.setStep(name, targets, interrupts);
	}

	/** What an I2C LCD module shows right now. */
	lcdState(name: string): LcdFrame | null {
		return this.run.lcdState(name);
	}

	/** What a MAX7219 matrix lights right now. */
	stepperState(name: string): StepperFrame | null {
		return this.run.stepperState(name);
	}

	tm1637State(name: string): MatrixFrame | null {
		return this.run.tm1637State(name);
	}

	max7219State(name: string): MatrixFrame | null {
		return this.run.max7219State(name);
	}

	/** What an OLED shows right now, without the picture where it is the one `shown`. */
	oledState(device: string, shown?: string): OledFrame | null {
		return this.run.oledState(device, shown);
	}

	/** What a DHT22 has done so far, by the name of its engine device. */
	dht22State(device: string): DhtFrame | null {
		return this.run.dht22State(device);
	}

	/** What a DS18B20 has done so far, by the name of its engine device. */
	ds18b20State(device: string): DsFrame | null {
		return this.run.ds18b20State(device);
	}

	/** What addressable LEDs show right now, by the name of their engine device. */
	ws2812State(device: string): PixelFrame | null {
		return this.run.ws2812State(device);
	}

	/** What a buzzer has played since its `from`-th tone. */
	buzzerState(name: string, from: number): BuzzerState | null {
		return this.run.buzzerState(name, from);
	}

	/** Where a servo's horn is right now, by the name of its engine device. */
	servoState(device: string): ServoFrame | null {
		return this.run.servoState(device);
	}

	/**
	 * Follow a change of timebase: the run's step ceiling tracks the screen.
	 *
	 * Set when the run began from the width of the screen, and a screen zoomed
	 * in ten times while the run is going would otherwise be twenty samples
	 * wide. Nothing already solved changes; what comes next is solved finer.
	 */
	setMaxStep(step: number): void {
		this.fine = step;
		this.capture.window = step * SAMPLES_PER_WINDOW;
		this.run.setMaxStep(step);
		this.run.setTraceStep(step);
	}

	/** Carry the run to `until`, or to where a debugger stops it on the way. */
	private advance({ until, maxStep }: Slice) {
		this.run.setMaxStep(maxStep);
		const chunk = this.run.advance(until);
		this.capture.add(chunk);
		if (chunk.stopped && !this.host.passes?.()) {
			this.halted = true;
			// The limit stays, for the sweep to end at once it goes on.
			if (this.frame !== null) cancelAnimationFrame(this.frame);
			this.frame = null;
		}
		return chunk;
	}

	private step = (now: number) => {
		const elapsed = (now - this.lastWall) / 1000;
		const wall = Math.min(elapsed, MAX_FRAME);
		this.lastWall = now;
		if (elapsed > SUSPENDED) this.settling = SETTLING;
		// What the speed is measured against: all of a slow frame's time, though
		// the run is asked for no more than `wall` of it.
		const counted = this.settling > 0 ? wall : Math.max(elapsed, wall);
		this.settling -= wall;

		this.follow();
		const asked = wall * this.host.rate();
		// No more of it than is a tenth of a second at the speed the run has now.
		const target = this.run.time + asked + Math.min(this.owed, MOST_LATE * this.host.rate());
		const until = this.limit === null ? target : Math.min(target, this.limit);

		const from = this.run.time;
		// Where this frame ends: for one a debugger stopped, where it would have.
		const end = this.unfinished.at(-1)?.until ?? until;
		const engineMs = Math.min(Math.max(ENGINE_MS, wall * 1000 * ENGINE_SHARE), MOST_ENGINE_MS);
		const budget =
			this.stepsPerMs === null ? OPENING_BUDGET : Math.max(LEAST_BUDGET, this.stepsPerMs * engineMs);
		this.run.setFrameBudget(budget);
		const began = performance.now();
		try {
			// Coarsely up to where the window that will be drawn opens, if the
			// frame carries more than a window; then finely across it.
			const window = this.fine * SAMPLES_PER_WINDOW;
			const opens = until - window;
			let work = this.workSoFar;
			const resumed = this.unfinished.length > 0;
			const slices = resumed ? this.unfinished : [{ until, maxStep: this.fine }];
			if (!resumed && opens > from + this.fine) {
				slices.unshift({ until: opens, maxStep: Math.max(this.fine, (opens - from) / SAMPLES_BETWEEN_WINDOWS) });
			}
			// Whether a debugger's stop has been gone through: the slice it was in is then to be finished.
			let passed = false;
			while (slices.length) {
				const slice = slices[0];
				// A stop at the very end of one still has its last instant to finish.
				const chunk = resumed || passed || slice.until > this.run.time ? this.advance(slice) : null;
				if (chunk) work = chunk.stats.work;
				if (chunk?.stopped && !this.halted) {
					passed = true;
					// Over and over, for as long as the frame has: the rest is for the next.
					if (performance.now() - began < engineMs) continue;
					break;
				}
				// To the end, for one that was stopped: the solver leaves off within its smallest step of it.
				const short = resumed || passed ? Math.min(this.fine, 1e-12 + 1e-14 * slice.until) : this.fine;
				if (this.halted || this.run.time < slice.until - short) break;
				slices.shift();
				// What is left of the frame's share, for the next of them.
				const remaining = budget - (work - this.workSoFar);
				if (remaining < LEAST_BUDGET) break;
				this.run.setFrameBudget(remaining);
			}
			this.run.setMaxStep(this.fine);
			// One that ran out of its share is planned again, from the time it is then.
			this.unfinished = resumed || passed || this.halted ? slices : [];
			// Work is counted from the start of the run; the frame's share is the
			// difference. Timed around the whole call, since the samples coming back
			// across the boundary are part of what the frame paid for.
			const steps = work - this.workSoFar;
			this.workSoFar = work;
			const spent = performance.now() - began;
			if (steps > 0 && spent > 0.5) {
				const measured = steps / spent;
				this.stepsPerMs =
					this.stepsPerMs === null ? measured : this.stepsPerMs * 0.7 + measured * 0.3;
			}
		} catch (cause) {
			this.stop();
			this.host.onError(
				cause instanceof EngineError || cause instanceof Error ? cause.message : String(cause),
				cause instanceof EngineError ? cause.failure : null
			);
			return;
		}
		// How much of the time that went by got simulated. Less than all of it
		// reads as slow motion, which is what it is, whatever the reason.
		const advanced = this.run.time - from;
		if (asked > 0) {
			const most = MOST_LATE * this.host.rate();
			this.owed = Math.min(Math.max(end - this.run.time, 0), most);
			// Late by less than can be made up is not slow. Eased, because a single
			// slow frame is not a verdict on the run.
			const kept = this.owed < most ? wall / counted : Math.min(advanced / (counted * this.host.rate()), 1);
			this.keeping = this.keeping * 0.8 + kept * 0.2;
		}

		// What the host does with the samples — reading a display's state, a
		// buzzer's tones, the overlay — can throw as well, and outside the guard
		// above it took the frame down before the next one was asked for: the run
		// stayed "running", and nothing moved or said why.
		try {
			this.host.onChunk();
		} catch (cause) {
			this.stop();
			this.host.onError(cause instanceof Error ? cause.message : String(cause), null);
			return;
		}

		if (!this.halted && this.limit !== null && this.run.time >= this.limit - 1e-15) {
			this.stop();
			this.host.onChunk();
			return;
		}
		if (this.frame !== null) this.frame = requestAnimationFrame(this.step);
	};
}
