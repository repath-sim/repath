/**
 * Thin wrapper over the WebAssembly engine.
 *
 * Waveforms come back as `Float64Array` views rather than JSON: a 20 000-point
 * run holds millions of numbers, and serializing those costs more than the
 * simulation that produced them.
 */

import type { BusLog, BusRequest } from './schematic/adapter';
import type { LoosePins } from './schematic/loose-pins';
import { later } from './i18n';
import init, {
	Simulation,
	lastFailure,
	runDcSweep as dcSweep,
	runFrequencySweep as sweep,
	runNoise as noise,
	version
} from './wasm/repath.js';
import type { LcdFrame } from './schematic/lcd';
import type { MatrixFrame } from './schematic/max7219';
import { tm1637Device } from './schematic/tm1637';
import { stepperDevice, type StepperFrame } from './schematic/stepper-motor';
import type { DhtFrame } from './schematic/dht22';
import type { DsFrame } from './schematic/ds18b20';
import type { OledFrame } from './schematic/oled';
import type { PixelFrame } from './schematic/ws2812';
import type { BuzzerState } from './schematic/buzzer';
import type { ServoFrame } from './schematic/servo';
import type { NoiseRun } from './noise';

/** The picture of an OLED that has not changed. */
const NO_PIXELS = new Uint8Array(0);

export type LogicState = 'low' | 'high' | 'unknown' | 'highz';

export interface DigitalTransition {
	time: number;
	state: LogicState;
}

/**
 * A span in which a net switched too fast for its trace to keep every edge.
 *
 * The engine folds edges closer together than the step ceiling can show into
 * one of these: where it began and ended, how many edges, how long high. The
 * transitions of the net say nothing about the span; the level it was left at
 * is recorded as a transition at `to`.
 */
export interface Burst {
	from: number;
	to: number;
	edges: number;
	high: number;
}

export interface RunStats {
	accepted_steps: number;
	rejected_steps: number;
	newton_iterations: number;
	digital_events: number;
	/** Steps and digital events added up in units of a step, which is what a frame is paced by. */
	work: number;
}

/** A part the engine destroyed partway through the run. */
export interface PartFailure {
	name: string;
	/** Simulated time it failed at. */
	time: number;
	/** Largest current it reached before then. */
	peak: number;
	rated: number;
}

interface RunMeta {
	unknown_names: string[];
	node_count: number;
	point_count: number;
	element_names: string[];
	net_names: string[];
	digital: DigitalTransition[][];
	bursts: Burst[][];
	failures: PartFailure[];
	stats: RunStats;
	stopped?: { time: number; solution: number[]; currents: number[]; digital: ({ net: number } & DigitalTransition)[] };
}

export interface TransientRun {
	time: Float64Array;
	/** Signal label (`v(n1)`, `i(R2)`) -> samples, aligned with `time`. */
	signals: Map<string, Float64Array>;
	/**
	 * The same samples indexed by unknown rather than by name.
	 *
	 * Columnar rather than a row per timepoint: the animation asks for one
	 * signal across time far more often than for every signal at one instant,
	 * and this way that is a single contiguous array.
	 */
	signalsByIndex: Float64Array[];
	unknownNames: string[];
	nodeCount: number;
	/** Instance names, indexing `currents`. */
	elementNames: string[];
	/** Current through each element across the run, one array per element. */
	currents: Float64Array[];
	netNames: string[];
	digital: DigitalTransition[][];
	/** Per net, the spans it switched through too fast for `digital` to record. */
	bursts: Burst[][];
	/**
	 * Parts destroyed during the run, soonest first.
	 *
	 * Not an error: the run continued with each one open, which is what the
	 * circuit does. The waveforms after a failure are the circuit without it.
	 */
	failures: PartFailure[];
	stats: RunStats;
	/**
	 * For a live run whose samples no longer reach back a window: the envelope of
	 * what was let go. Time and one array per unknown, as above; `from` is how
	 * far back it is sure to reach. For drawing only.
	 */
	older?: { time: Float64Array; signals: Float64Array[]; from: number };
	/** The same for the probed currents, by probe, on a time axis of its own. */
	olderCurrents?: { time: Float64Array; byKey: Map<string, Float64Array> };
	/** Wall-clock milliseconds spent inside the engine. */
	elapsedMs: number;
}

export interface OperatingPointRun {
	names: string[];
	values: number[];
	nodeCount: number;
	iterations: number;
}

/** What a run calls of an engine: every engine answers to the same. */
export type Engine = Pick<typeof import('./wasm/repath.js'), 'Simulation' | 'lastFailure' | 'runDcSweep' | 'runFrequencySweep' | 'runNoise'>;

/**
 * An engine besides the standard one, for a netlist with what only it knows.
 * The part that needs it registers it (`engine-pico.ts`), so that no page
 * without one pays for it.
 */
export interface OtherEngine {
	needed(netlist: unknown): boolean;
	/** The engine, where it has been fetched. */
	loaded(): Engine | null;
	/** The same, for a host that can load it on the spot. */
	now(): Engine | null;
	load(): Promise<void>;
	/** What is said of a run that cannot wait for it. */
	waiting(): string;
}

let other: OtherEngine | null = null;

export function registerEngine(engine: OtherEngine): void {
	other = engine;
}

const STANDARD: Engine = { Simulation, lastFailure, runDcSweep: dcSweep, runFrequencySweep: sweep, runNoise: noise };

let booted: Promise<void> | null = null;

/** The engine a netlist runs on. */
function engineFor(netlist: unknown): Engine {
	if (!other?.needed(netlist)) return STANDARD;
	const engine = other.now();
	if (engine) return engine;
	// A run that starts without waiting cannot wait here either: fetch it for the next.
	void other.load().catch(() => {});
	throw new EngineError(other.waiting());
}

/**
 * Load the wasm module, and the other engine where the netlist needs it. Safe to
 * call repeatedly; the work happens once.
 *
 * A failure is not cached. Holding on to the rejected promise meant one bad
 * fetch — a flaky network, a proxy in the way — left the engine permanently
 * unavailable for the life of the page, with Run reporting the same error
 * forever and reloading the only way out.
 */
export function ensureEngine(netlist?: unknown): Promise<void> {
	booted ??= init().then(
		() => undefined,
		(cause) => {
			booted = null;
			throw cause;
		}
	);
	return other?.needed(netlist) ? Promise.all([booted, other.load()]).then(() => undefined) : booted;
}

export function engineVersion(): string {
	return version();
}

/**
 * Where in the circuit a solve failed, in the engine's names: nodes as the
 * netlist named them (`n3`), components as it named them (`D1`, `X1.Q2`,
 * `DS1:b`). Most to blame first.
 */
export interface SolveFailure {
	kind: 'singular' | 'no_convergence' | 'timestep' | 'non_finite' | 'other';
	/** Simulated time it failed at, where there is one. */
	time: number | null;
	nodes: string[];
	elements: string[];
}

/** Anything the engine rejects arrives here with its message intact. */
export class EngineError extends Error {
	/** Where the solve went wrong, when the failure was the solve's. */
	failure: SolveFailure | null = null;
}

/** @internal Exported for the tests; everything else goes through the calls below. */
export function toEngineError(cause: unknown): EngineError {
	if (cause instanceof EngineError) return cause;
	const message = cause instanceof Error ? cause.message : String(cause);
	const error = new EngineError(message);
	error.failure = readFailure(message);
	return error;
}

/**
 * What the engine kept about the error it raised last, if it was a solve's and
 * it is the error in hand.
 *
 * The engine hands a failure over once and says which message it went with.
 * Both matter: without them, an error that never reached the solver — a trap,
 * a copy out of memory, a call made with no live run — picked up whatever the
 * last failed solve had left and highlighted its parts on the drawing.
 */
function readFailure(message: string): SolveFailure | null {
	// Each engine keeps its own.
	const second = other?.loaded();
	for (const engine of second ? [STANDARD, second] : [STANDARD]) {
		try {
			const raw = engine.lastFailure();
			if (!raw) continue;
			const { message: raisedWith, ...failure } = JSON.parse(raw) as SolveFailure & { message?: string };
			if (raisedWith === message) return failure;
		} catch {
			continue;
		}
	}
	return null;
}

/**
 * The coarsest step at which drawing an I²C bus on its wires is worth it: a
 * window of 10 ms on the scope. A longer one cannot tell its bits apart, and an
 * edge costs a solve and a sample: an OLED's redraws slowed a run to a crawl and
 * filled the memory with a few milliseconds of them.
 */
export const I2C_DRAWN_STEP = 50e-6;

export async function runTransient(
	netlist: unknown,
	stop: number,
	maxStep: number,
	watched: string[] = []
): Promise<TransientRun> {
	await ensureEngine(netlist);

	let simulation: Simulation;
	try {
		simulation = new (engineFor(netlist).Simulation)(JSON.stringify(netlist));
	} catch (cause) {
		throw toEngineError(cause);
	}

	try {
		if (watched.length) simulation.watch(watched);
		const started = performance.now();
		const meta = JSON.parse(simulation.runTransient(stop, maxStep)) as RunMeta;
		const elapsedMs = performance.now() - started;

		const time = simulation.time();
		const signals = new Map<string, Float64Array>();
		const signalsByIndex = meta.unknown_names.map((name, index) => {
			const samples = simulation.signal(index);
			signals.set(name, samples);
			return samples;
		});
		const currents = meta.element_names.map((_, index) => simulation.current(index));

		return {
			time,
			signals,
			signalsByIndex,
			unknownNames: meta.unknown_names,
			nodeCount: meta.node_count,
			elementNames: meta.element_names,
			currents,
			netNames: meta.net_names,
			digital: meta.digital,
			bursts: meta.bursts ?? meta.digital.map(() => []),
			failures: meta.failures ?? [],
			stats: meta.stats,
			elapsedMs
		};
	} catch (cause) {
		throw toEngineError(cause);
	} finally {
		simulation.free();
	}
}

/** Solver steps between two looks at the clock: some milliseconds of work. */
const SLICE = 2000;
/** Longest, in milliseconds, that the page waits for a turn while a run goes. */
const TURN = 50;

/**
 * A turn of the event loop for the page's input and painting. Not a timer: a
 * browser holds a chain of those 4 ms each, which a long sweep would feel.
 */
const turn = () =>
	new Promise<void>((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			resolve();
		};
		port2.postMessage(null);
	});

/**
 * A run to `stop` a piece at a time. Each piece goes to `take` and is then let
 * go, so only what the caller keeps stays: all of a long run of every signal
 * does not fit in memory. False when `halted` ended it early.
 */
export async function runInSlices(
	netlist: unknown,
	stop: number,
	maxStep: number,
	watched: readonly string[],
	take: (chunk: Chunk, run: LiveRun) => void,
	halted: () => boolean
): Promise<boolean> {
	await ensureEngine(netlist);
	const run = new LiveRun(netlist, maxStep);
	try {
		if (watched.length) run.watch(watched);
		run.setFrameBudget(SLICE);
		take(run.first, run);
		let painted = performance.now();
		const end = stop * (1 - 1e-12);
		while (run.time < end) {
			const was = run.time;
			take(run.advance(stop), run);
			if (run.time === was) throw new EngineError(later('The solver stopped making progress.'));
			if (performance.now() - painted > TURN) {
				await turn();
				if (halted()) return false;
				painted = performance.now();
			}
		}
		return true;
	} finally {
		run.free();
	}
}

/** A byte a microcontroller sent, timed when its stop bit ended. */
export interface SerialByte {
	time: number;
	byte: number;
	/** Which USART of a chip with several, by its number; left out for the first. */
	port?: number;
}

/**
 * A part of the chip the program used that is not simulated, and when it
 * first did: an id of the engine's, such as `i2c` or `comparator`.
 */
export interface McuNotice {
	peripheral: string;
	time: number;
}

/** What a microcontroller in a live run has to report. */
export interface McuState {
	serial: SerialByte[];
	/**
	 * How many bytes it has sent in all: the `from` to ask with next. More
	 * than `from` plus `serial.length` only when the engine had already let
	 * go of the oldest of them.
	 */
	sent: number;
	/** Every notice so far, not only the new ones: there are at most a handful. */
	notices: McuNotice[];
	/** Why its CPU stopped, and when: an instruction it does not know. */
	fault: { message: string; time: number } | null;
	/** The baud rate each of its serial receivers is set to, by port, or null for one that is off. */
	listening: Array<number | null>;
}

/**
 * A new value for one engine element, in the engine's own shape: the change
 * that can be made under a running circuit without it becoming another one.
 */
export type Retune =
	| { resistance: number }
	| { capacitance: number }
	| { inductance: number }
	| { current: number }
	| { waveform: unknown }
	| { generator: unknown }
	| { bench_supply: { voltage: number; limit: number; on: boolean } };

/** One piece of a live run: the timepoints solved since the last call. */
export interface Chunk {
	time: Float64Array;
	/** Samples per unknown, aligned with `time`. */
	signalsByIndex: Float64Array[];
	/** Samples per element, aligned with `time`. */
	currents: Float64Array[];
	/** Transitions that happened during this piece, per digital net. */
	digital: DigitalTransition[][];
	/** Spans of this piece in which a net switched too fast to record, per net. */
	bursts: Burst[][];
	failures: PartFailure[];
	/** The run's totals so far, not this piece's share: the engine counts from the start. */
	stats: RunStats;
	/** Wall-clock milliseconds the engine spent solving this piece. */
	elapsedMs?: number;
	/** The circuit where a debugger stopped it, if that is what ended this piece. */
	stopped?: RunMeta['stopped'];
}

/** A microcontroller's registers and memory at the instant the run stands at. */
export interface McuSnapshot {
	time: number;
	/** Word address of the instruction it runs next. */
	pc: number;
	sp: number;
	sreg: number;
	/** The data space: r0 to r31, the I/O registers, RAM. */
	data: number[];
	/** Whether it is this chip that a debugger stopped. */
	stopped: boolean;
	/** The word address of the instruction that changed a watched value, when that is why. */
	changed_by: number | null;
}

/**
 * A simulation that is still going.
 *
 * The engine keeps the circuit and the solver state; this side keeps nothing but
 * the handle. Every call to `advance` carries the run further and hands back only
 * what happened on the way — nothing is ever recomputed, which is what makes an
 * operation performed halfway through stay done.
 */
export class LiveRun {
	private simulation: Simulation;
	readonly unknownNames: string[];
	readonly elementNames: string[];
	readonly netNames: string[];
	readonly nodeCount: number;
	/** The first chunk: the single timepoint at t = 0. */
	readonly first: Chunk;
	private freed = false;

	constructor(netlist: unknown, maxStep: number) {
		try {
			this.simulation = new (engineFor(netlist).Simulation)(JSON.stringify(netlist));
		} catch (cause) {
			throw toEngineError(cause);
		}
		try {
			const meta = JSON.parse(this.simulation.beginLive(maxStep)) as RunMeta;
			this.unknownNames = meta.unknown_names;
			this.elementNames = meta.element_names;
			this.netNames = meta.net_names;
			this.nodeCount = meta.node_count;
			this.first = this.collect(meta);
		} catch (cause) {
			this.simulation.free();
			this.freed = true;
			throw toEngineError(cause);
		}
	}

	/** Simulated seconds reached so far. */
	get time(): number {
		return this.freed ? 0 : this.simulation.liveTime();
	}

	/** Carry the run to `until`, in seconds from its start. */
	advance(until: number): Chunk {
		if (this.freed) throw new EngineError('the run has been closed');
		try {
			const started = performance.now();
			const meta = JSON.parse(this.simulation.advance(until)) as RunMeta;
			const chunk = this.collect(meta);
			chunk.elapsedMs = performance.now() - started;
			return chunk;
		} catch (cause) {
			throw toEngineError(cause);
		}
	}

	/**
	 * Give a source a new waveform from here on — somebody's hand on a switch.
	 *
	 * The waveform is written in the netlist's own shape, so a contact can hand
	 * over its whole bounce train anchored at the instant it was thrown.
	 */
	setWaveform(name: string, waveform: unknown): boolean {
		if (this.freed) return false;
		return this.simulation.setSourceWaveform(name, JSON.stringify(waveform));
	}

	/**
	 * Give an element a new value from `at` onwards — somebody's hand on a knob.
	 *
	 * The engine ends a step exactly on `at` and changes the value there, so a
	 * run handed the same retunes lands on the same instants. False when there is
	 * no such element or the change does not fit it.
	 */
	retune(name: string, change: Retune, at: number): boolean {
		if (this.freed) return false;
		try {
			return this.simulation.retune(name, JSON.stringify(change), at);
		} catch (cause) {
			throw toEngineError(cause);
		}
	}

	/** Move a logic source to a level, from `at` onwards. */
	setLogic(name: string, state: LogicState, at: number): boolean {
		if (this.freed) return false;
		return this.simulation.setLogic(name, state, at);
	}

	/**
	 * What a microcontroller has sent and whether its CPU has stopped, or null
	 * when there is none by that name. Bytes come from the `from`-th on, so a
	 * caller polling every frame is handed only the new ones.
	 */
	mcuState(name: string, from: number): McuState | null {
		if (this.freed) return null;
		const state = JSON.parse(this.simulation.mcuState(name, from)) as {
			serial: SerialByte[];
			sent?: number;
			notices: McuNotice[];
			fault: string | null;
			fault_time: number | null;
			listening: Array<number | null>;
		} | null;
		if (!state) return null;
		return {
			serial: state.serial,
			sent: state.sent ?? from + state.serial.length,
			notices: state.notices,
			fault:
				state.fault === null ? null : { message: state.fault, time: state.fault_time ?? 0 },
			listening: state.listening
		};
	}

	/**
	 * Which of a microcontroller's pins only its circuit holds, and which of
	 * those the program has read since last asked; null when there is no AVR by
	 * that name.
	 */
	loosePins(name: string): LoosePins | null {
		if (this.freed) return null;
		return JSON.parse(this.simulation.takeLoosePins(name)) as LoosePins | null;
	}

	/**
	 * Type bytes into a serial monitor: the USB-serial converter by that name
	 * sends them as UART frames at `baud`, from `at` on. False when there is no
	 * such converter.
	 */
	sendSerial(name: string, bytes: Uint8Array, baud: number, at: number): boolean {
		if (this.freed) return false;
		return this.simulation.sendSerial(name, bytes, Math.max(1, Math.round(baud)), at);
	}

	/** Have a bus adapter do a transfer. False when there is no such adapter. */
	sendBus(name: string, { address, write, read, clock, mode }: BusRequest, at: number): boolean {
		if (this.freed) return false;
		return this.simulation.sendBus(name, address, Uint8Array.from(write), read, clock, mode, at);
	}

	/** A bus adapter's transfers, or null with none newer than the log `seen`. */
	transfers(name: string, seen: number): BusLog | null {
		if (this.freed) return null;
		const json = this.simulation.transfers(name, seen);
		return json ? (JSON.parse(json) as BusLog) : null;
	}

	/**
	 * What a buzzer has been driven at: the tones finished from the `from`-th
	 * of the run on, how many there have been, and the one still going. Null
	 * when there is no buzzer by that name.
	 */
	buzzerState(name: string, from: number): BuzzerState | null {
		if (this.freed) return null;
		return JSON.parse(this.simulation.buzzerState(name, from)) as BuzzerState | null;
	}

	/**
	 * What an I2C LCD module shows, or null when there is none by that name.
	 * One on no bus never changes, and is reported as of the start of the run.
	 */
	lcdState(name: string): LcdFrame | null {
		if (this.freed) return null;
		const state = JSON.parse(this.simulation.lcdState(name)) as {
			time: number | null;
			version: number;
			backlight: boolean;
			cells: number[][];
			cursor: number | null;
			blink: number | null;
			overdriven: boolean;
			blink_interval: number;
		} | null;
		if (!state) return null;
		return {
			time: state.time ?? 0,
			version: state.version,
			backlight: state.backlight,
			cells: state.cells,
			cursor: state.cursor,
			blink: state.blink,
			overdriven: state.overdriven,
			blinkInterval: state.blink_interval
		};
	}

	/** What the TM1637 display `name` lights, with its time as `max7219State` gives it. */
	tm1637State(name: string): MatrixFrame | null {
		if (this.freed) return null;
		const state = JSON.parse(this.simulation.tm1637State(tm1637Device(name))) as MatrixFrame | null;
		return state && { time: state.time, version: state.version, lit: state.lit, duty: state.duty };
	}

	/** Where the shaft of the stepper motor `name` is: `lit` holds its half steps. */
	stepperState(name: string): StepperFrame | null {
		if (this.freed) return null;
		const state = JSON.parse(this.simulation.stepperState(stepperDevice(name))) as { time: number; version: number; steps: number; fast: number | null } | null;
		return state && { time: state.time, version: state.version, lit: [state.steps], duty: 1, fast: state.fast };
	}

	/**
	 * What a MAX7219 matrix lights, or null when there is none by that name.
	 * Its time is when the program last changed its registers.
	 */
	max7219State(name: string): MatrixFrame | null {
		if (this.freed) return null;
		const state = JSON.parse(this.simulation.max7219State(name)) as {
			time: number;
			version: number;
			lit: number[];
			duty: number;
		} | null;
		if (!state) return null;
		return { time: state.time, version: state.version, lit: state.lit, duty: state.duty };
	}

	/**
	 * What an OLED shows, by its engine device, or null when there is none. The
	 * picture is a kilobyte, so it is asked for only when it is not the one
	 * `shown` already.
	 */
	oledState(device: string, shown?: string): OledFrame | null {
		if (this.freed) return null;
		const state = JSON.parse(this.simulation.oledState(device)) as Omit<OledFrame, 'pixels'> | null;
		return state && { ...state, pixels: state.look === shown ? NO_PIXELS : this.simulation.oledPixels(device) };
	}

	/** What a DHT22 has done, by its engine device, or null when there is none. */
	dht22State(device: string): DhtFrame | null {
		return this.freed ? null : (JSON.parse(this.simulation.dht22State(device)) as DhtFrame | null);
	}

	/** What a DS18B20 has done, by its engine device, or null when there is none. */
	ds18b20State(device: string): DsFrame | null {
		return this.freed ? null : (JSON.parse(this.simulation.ds18b20State(device)) as DsFrame | null);
	}

	/** What a part of addressable LEDs shows, by its engine device, or null when there is none. */
	ws2812State(device: string): PixelFrame | null {
		return this.freed ? null : (JSON.parse(this.simulation.ws2812State(device)) as PixelFrame | null);
	}

	/**
	 * Where a servo's horn is, as of the instant the digital side has reached,
	 * or null when there is no servo device by that name.
	 */
	servoState(device: string): ServoFrame | null {
		if (this.freed) return null;
		return JSON.parse(this.simulation.servoState(device)) as ServoFrame | null;
	}

	/** Stop the run before each of these instructions of a chip, by word address. */
	setBreakpoints(name: string, words: Uint32Array): void {
		if (!this.freed) this.simulation.setBreakpoints(name, words);
	}

	/**
	 * Have a chip stop at a breakpoint only where a comparison holds: eight numbers to
	 * each, the word address and what `simple` in the debugger's watches makes.
	 */
	setChecks(name: string, checks: Float64Array): void {
		if (!this.freed) this.simulation.setChecks(name, checks);
	}

	/** Stop the run after a chip changes one of these: a data address and a mask, in pairs. */
	setWatches(name: string, watches: Uint32Array): void {
		if (!this.freed) this.simulation.setWatches(name, watches);
	}

	mcuEeprom(name: string): Uint8Array | null {
		return this.freed ? null : (this.simulation.mcuEeprom(name) ?? null);
	}

	/**
	 * Stop the run once, at the first of `targets` a chip gets to: word addresses, each
	 * followed by the lowest stack pointer to stop there with. Null gives the step up.
	 */
	setStep(name: string, targets: Uint32Array | null, interrupts = false): void {
		if (this.freed) return;
		if (targets) this.simulation.setStep(name, targets, interrupts);
		else this.simulation.clearStep(name);
	}

	mcuSnapshot(name: string): McuSnapshot | null {
		if (this.freed) return null;
		return JSON.parse(this.simulation.mcuSnapshot(name)) as McuSnapshot | null;
	}

	/**
	 * Most solver steps one `advance` may take before handing back what it has.
	 *
	 * Past it the run stops short of `until`, and `time` says where. The pacing
	 * of a live run against the wall clock lives on this one number.
	 */
	setFrameBudget(steps: number): void {
		if (this.freed) return;
		this.simulation.setFrameBudget(Math.max(1, Math.round(steps)));
	}

	/**
	 * Say which signals are being looked at, by node or net name, from here on.
	 * An I²C bus is drawn on its wires only when it is among them.
	 */
	watch(signals: readonly string[]): void {
		if (this.freed) return;
		this.simulation.watch([...signals]);
	}

	/**
	 * Record the digital traces as finely as a step of `step` seconds resolves
	 * from here on, whatever ceiling each stretch is solved with.
	 */
	setTraceStep(step: number): void {
		if (this.freed || !(step > 0)) return;
		this.simulation.setLiveTraceStep(step);
	}

	/**
	 * Record every edge of these nets from here on, and of no others: what a
	 * protocol is read from.
	 */
	keepEdges(signals: readonly string[]): void {
		if (this.freed) return;
		this.simulation.keepEdges([...signals]);
	}

	/** Set aside, of each net, the newest `depth` edges folded into bursts from here on. */
	setEdgesAside(depth: number): void {
		if (this.freed) return;
		this.simulation.setEdgesAside(depth);
	}

	/** The stretches of I²C transfers not drawn on a net: each its start, then its end. */
	unseen(signal: string): Float64Array {
		return this.freed ? new Float64Array(0) : this.simulation.unseen(signal);
	}

	/** A net's edges set aside: each its time, then its state as a number. They stay set aside. */
	readAside(signal: string): Float64Array {
		return this.freed ? new Float64Array(0) : this.simulation.readAside(signal);
	}

	/** Change the step ceiling from here on: the resolution of what comes next. */
	setMaxStep(step: number): void {
		if (this.freed || !(step > 0)) return;
		this.simulation.setLiveMaxStep(step);
	}

	free(): void {
		if (this.freed) return;
		this.simulation.free();
		this.freed = true;
	}

	private collect(meta: RunMeta): Chunk {
		return {
			time: this.simulation.time(),
			signalsByIndex: this.unknownNames.map((_, index) => this.simulation.signal(index)),
			currents: this.elementNames.map((_, index) => this.simulation.current(index)),
			digital: meta.digital,
			bursts: meta.bursts ?? meta.digital.map(() => []),
			failures: meta.failures ?? [],
			stats: meta.stats,
			stopped: meta.stopped
		};
	}
}

export interface FrequencyRun {
	frequencies: Float64Array;
	unknownNames: string[];
	nodeCount: number;
	/** Linear magnitude per unknown, indexed by frequency. */
	magnitude: Float64Array[];
	/** Phase in degrees per unknown, already unwrapped. */
	phase: Float64Array[];
	/** The probed currents that were asked for and could be read, by probe. */
	currents: Map<string, { magnitude: Float64Array; phase: Float64Array }>;
	/** Some logic has no resting state, and its inputs were not read. */
	logicUnread: boolean;
	elapsedMs: number;
}

/** A current to read in a sweep: what flows into these elements at this node. */
export interface AcTap {
	key: string;
	elements: string[];
	node: string;
}

export async function runFrequencySweep(
	netlist: unknown,
	startHz: number,
	stopHz: number,
	pointsPerDecade = 20,
	taps: readonly AcTap[] = []
): Promise<FrequencyRun> {
	await ensureEngine(netlist);

	let run;
	try {
		const started = performance.now();
		const asked = taps.length > 0 ? JSON.stringify(taps) : undefined;
		run = engineFor(netlist).runFrequencySweep(JSON.stringify(netlist), startHz, stopHz, pointsPerDecade, asked);
		const elapsedMs = performance.now() - started;

		const meta = JSON.parse(run.meta()) as {
			names: string[];
			node_count: number;
			point_count: number;
			logic_unread: boolean;
		};
		const currents: FrequencyRun['currents'] = new Map();
		taps.forEach((tap, i) => {
			const magnitude = run!.currentMagnitude(i);
			if (magnitude.length > 0) currents.set(tap.key, { magnitude, phase: run!.currentPhase(i) });
		});
		return {
			currents,
			frequencies: run.frequencies(),
			unknownNames: meta.names,
			nodeCount: meta.node_count,
			magnitude: meta.names.map((_, i) => run!.magnitude(i)),
			phase: meta.names.map((_, i) => run!.phase(i)),
			logicUnread: meta.logic_unread,
			elapsedMs
		};
	} catch (cause) {
		throw toEngineError(cause);
	} finally {
		run?.free();
	}
}

/** The noise at the net `output` over a band, referred back to the source `input` too. */
export async function runNoise(
	netlist: unknown,
	startHz: number,
	stopHz: number,
	output: string,
	input?: string,
	pointsPerDecade = 20,
	/** Measured against this node rather than ground. */
	outputMinus?: string
): Promise<NoiseRun> {
	await ensureEngine(netlist);

	let run;
	try {
		const json = JSON.stringify(netlist);
		run = engineFor(netlist).runNoise(json, startHz, stopHz, pointsPerDecade, output, outputMinus, input);
		const meta = JSON.parse(run.meta()) as {
			total: number;
			input_total: number | null;
			contributions: NoiseRun['contributions'];
			logic_unread: boolean;
		};
		return {
			frequencies: run.frequencies(),
			output: run.output(),
			input: run.input(),
			total: meta.total,
			inputTotal: meta.input_total,
			contributions: meta.contributions,
			logicUnread: meta.logic_unread
		};
	} catch (cause) {
		throw toEngineError(cause);
	} finally {
		run?.free();
	}
}

export interface DcSweepRun {
	/** The source that was swept, by its name in the netlist. */
	source: string;
	/** What the source was set to at each point, in volts or amperes. */
	values: Float64Array;
	unknownNames: string[];
	elementNames: string[];
	nodeCount: number;
	/** Each unknown across the sweep, in the order of `unknownNames`. */
	signals: Float64Array[];
	/** Each element's current across the sweep, in the order of `elementNames`. */
	currents: Float64Array[];
	elapsedMs: number;
}

/** Solve the operating point at each of `values` of the source called `source`. */
export async function runDcSweep(
	netlist: unknown,
	source: string,
	values: ArrayLike<number>
): Promise<DcSweepRun> {
	await ensureEngine(netlist);

	let run;
	try {
		const started = performance.now();
		run = engineFor(netlist).runDcSweep(JSON.stringify(netlist), source, Float64Array.from(values));
		const elapsedMs = performance.now() - started;

		const meta = JSON.parse(run.meta()) as {
			source: string;
			unknown_names: string[];
			element_names: string[];
			node_count: number;
			point_count: number;
		};
		return {
			source: meta.source,
			values: run.values(),
			unknownNames: meta.unknown_names,
			elementNames: meta.element_names,
			nodeCount: meta.node_count,
			signals: meta.unknown_names.map((_, i) => run!.signal(i)),
			currents: meta.element_names.map((_, i) => run!.current(i)),
			elapsedMs
		};
	} catch (cause) {
		throw toEngineError(cause);
	} finally {
		run?.free();
	}
}

export async function runOperatingPoint(netlist: unknown): Promise<OperatingPointRun> {
	await ensureEngine(netlist);

	let simulation: Simulation;
	try {
		simulation = new (engineFor(netlist).Simulation)(JSON.stringify(netlist));
	} catch (cause) {
		throw toEngineError(cause);
	}

	try {
		const parsed = JSON.parse(simulation.operatingPoint()) as {
			names: string[];
			values: number[];
			node_count: number;
			iterations: number;
		};
		return {
			names: parsed.names,
			values: parsed.values,
			nodeCount: parsed.node_count,
			iterations: parsed.iterations
		};
	} catch (cause) {
		throw toEngineError(cause);
	} finally {
		simulation.free();
	}
}
