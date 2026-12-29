/** Runs in time: levels, averages, frequencies, what lit, what was printed, what burned out. */

import type { AnalogWave, LogicWave, Stretch, Waves } from '$lib/waves';
import { I2C_DRAWN_STEP, LiveRun, type Burst, type DigitalTransition, type LogicState, type PartFailure } from '$lib/engine';
import { measure, measureBurst, measureLogic, valueAt } from '$lib/measure';
import {
	dialled,
	dialSince,
	METER_ELEMENTS,
	readingText,
	readMeter,
	readSupply,
	supplyText,
	type Dialled,
	type MeterSpec,
	type SupplySpec
} from '$lib/meter';
import { beyondSupplies, signalNodes } from '$lib/schematic/beyond';
import type { Readout, Tally } from '$lib/schematic/readout';
import { MASTER_KINDS, transferLine } from '$lib/schematic/adapter';
import { mcuFacts, unsimulatedMessage } from '$lib/schematic/chips-mcu';
import { partOf } from '$lib/schematic/culprits';
import { chipOf, type Instance } from '$lib/schematic/model';
import { serialPortName } from '$lib/schematic/serial';
import { STEPPER_KIND, STEPPER_STARTS_AT, STEPPER_TURNS_AT } from '$lib/schematic/stepper-motor';
import { appendSerial } from '$lib/serial-log';
import { formatWithUnit } from '$lib/units';
import { planActions, type Turn } from './actions';
import { decodedNets, heardPins, planDecoding, readBuses, type DecodedReport } from './decoding';
import { hearing, type Circuit } from './circuit';
import { choices, Refusal, type Fault } from './faults';
import { held, mustFit, type Held } from './limits';
import { quantity, readWanted, SIGNAL_LIMIT, type Asked } from './question';
import { failed, mustCompile, readSignals, round, ZERO, type Signal } from './signals';

/** Points kept of a run, which with sixteen signals is what fits in memory with room to spare. */
const POINT_LIMIT = 2e6;
/** Solver steps between two looks at the clock: some milliseconds of work. */
const SLICE = 2000;

export interface Reading {
	unit: 'V' | 'A' | 'logic';
	min?: number;
	max?: number;
	average?: number;
	rms?: number;
	peak_to_peak?: number;
	frequency_hz?: number;
	/** Fraction of a cycle spent high. */
	duty?: number;
	rise_time_s?: number;
	overshoot?: number;
	/** The level at the end, for a logic signal. */
	final?: LogicState;
	at?: Array<{ time_s: number; value: number | LogicState }>;
}

export interface LedReading {
	max_a: number;
	average_a: number;
	on_fraction: number;
	frequency_hz?: number;
}

export interface ChipReport {
	/** What it printed, the end of it if that was long. */
	serial?: string;
	/** The same of its other serial ports, by what a sketch calls them. */
	other_serial?: Record<string, string>;
	/** What all of them sent. */
	serial_bytes?: number;
	/** What it used that is not simulated, or that did not answer. */
	notices?: string[];
	/** Why its processor stopped. */
	stopped?: { reason: string; time_s: number };
}

export interface TransientAnswer {
	analysis: 'transient';
	/** Seconds simulated. */
	simulated_s: number;
	/** Set when the run was stopped before its end: how far it was meant to go, and why it stopped. */
	partial?: { wanted_s: number; reason: string };
	measured_from_s: number;
	signals: Record<string, Reading>;
	/** What each multimeter, frequency counter and wattmeter shows at the end. */
	meters?: Record<string, string>;
	/** What each bench supply reads at the end, a channel at a time. */
	supplies?: Record<string, string>;
	leds?: Record<string, LedReading>;
	burned_out?: Array<{ part: string; time_s: number; peak_a: number; rated_a: number }>;
	/** Stepper motors that missed steps: the rate of the first one missed, and what they follow. */
	missed_steps?: Array<{ part: string; steps_per_s: number; starts_at: number; turns_at: number }>;
	/** Analog switches given a signal beyond their supplies, which the real part would clamp. */
	beyond_supplies?: Array<{ part: string; pin: string; volts: number }>;
	/** What each program had to say, for those that said something. */
	chips?: Record<string, ChipReport>;
	/** What each I²C or SPI master of the circuit sent and got back, a line a transfer. */
	transfers?: Record<string, string[]>;
	/** What was asked to be read off the buses. */
	decoded?: DecodedReport[];
}

/** Asked between slices of a run: why it should stop, or null to go on. */
export type Stop = () => string | null;

/** Given the samples and edges of a run, and the stretch that was measured: what a CSV or a VCD file is written from. */
export type Keep = (waves: Waves, stretch: Stretch) => void;

/** Run the circuit in time. The engine has to be loaded. */
export function simulateTransient(circuit: Circuit, asked: Asked, shouldStop: Stop = () => null, keep?: Keep): Held<TransientAnswer> {
	mustCompile(circuit);
	const faults: Fault[] = [];
	const stop = quantity(asked, 'stop', 's', faults) ?? circuit.opened.stopTime;
	const from = quantity(asked, 'from', 's', faults) ?? 0;
	const set = quantity(asked, 'max_step', 's', faults);
	// An I²C bus is on its wires only where the step can show it.
	const i2c = (asked.decode ?? []).some((bus) => /^\s*i2c\b/i.test(bus));
	const step = set ?? (i2c ? Math.min(stepFor(circuit, stop), I2C_DRAWN_STEP) : stepFor(circuit, stop));
	if (i2c && set !== undefined && set > I2C_DRAWN_STEP) {
		faults.push({ code: 'out_of_range', at: 'max_step', message: `To decode I²C it has to be ${formatWithUnit(I2C_DRAWN_STEP, 's')} or less.` });
	}
	if (!(stop > 0)) faults.push({ code: 'out_of_range', at: 'stop', message: 'It has to be above zero.' });
	else if (!(from >= 0 && from < stop)) {
		faults.push({ code: 'out_of_range', at: 'from', message: `It has to be from 0 to before the end, ${formatWithUnit(stop, 's')}.` });
	}
	if (!(step > 0)) faults.push({ code: 'out_of_range', at: 'max_step', message: 'It has to be above zero.' });
	const wanted = readWanted(circuit, asked, 'transient', { unit: 's', ends: [0, stop] }, faults);
	const leds = circuit.parts.filter((part) => part.kind === 'led').slice(0, SIGNAL_LIMIT);
	wanted.limits.forEach(({ measure: of, signal }, i) => {
		if (of !== 'on_fraction' || leds.some((led) => led.name === signal)) return;
		const names = leds.map((led) => led.name);
		faults.push({ code: 'unknown_part', at: `limits.${i}.signal`, message: `There is no LED ${signal}.`, ...choices(signal, names) });
	});
	const turns: Turn[] = [{ at: 0, meters: circuit.compiled.meters, supplies: circuit.compiled.supplies }];
	const works = planActions(circuit, asked.actions ?? [], stop, faults, turns);
	const buses = planDecoding(circuit, asked.decode ?? [], faults);
	if (faults.length > 0) throw new Refusal(faults);
	const signals = readSignals(circuit, wanted.signals);
	mustFit(wanted.limits, signals);

	let run: LiveRun;
	try {
		const heard = heardPins(circuit, buses);
		const again = heard.size > 0 ? hearing(circuit, heard).netlist! : null;
		const netlist = again === null ? circuit.compiled.netlist : (circuit.adjust?.(again) ?? again);
		run = new LiveRun(netlist, step);
	} catch (cause) {
		return failed(circuit, cause);
	}
	try {
		run.setFrameBudget(SLICE);
		// An I²C bus is drawn on its wires only when one of them is measured, and
		// the step is fine enough to show it.
		if (step <= I2C_DRAWN_STEP) {
			run.watch([
				...signals.flatMap((s) =>
					s.kind === 'logic' ? [s.net] : s.kind === 'current' ? [] : [s.plus, s.minus].filter((n) => n !== null)
				),
				...decodedNets(buses)
			]);
		}
		const { readouts } = circuit.compiled;
		// A file takes every edge of the lines in it, where an answer can do with bands.
		const filed = keep ? signals.flatMap((s) => (s.kind === 'logic' ? [s.net] : [])) : [];
		run.keepEdges([...decodedNets(buses), ...filed, ...readouts.flatMap((readout) => readout.nets)]);
		if (!works.every((work) => work(run))) throw new Error('The engine refused an action.');
		const { meters, supplies } = circuit.compiled;
		const { connectivity, names } = circuit.compiled;
		const trace = new Trace(run, signals, leds, decodedNets(buses), meters, supplies, signalNodes(connectivity, names), readouts);
		const reason = follow(circuit, run, trace, stop, shouldStop);
		const reached = Math.min(run.time, stop);
		const start = from < reached ? from : 0;
		keep?.(trace.waves(signals, buses.flatMap(({ lines }) => Object.values(lines))), { from: start, to: reached });
		const window = trace.window(start, reached, wanted.at);
		const readings = Object.fromEntries(signals.map((signal) => [signal.text, window.read(signal)]));
		const lit = Object.fromEntries(leds.flatMap((led) => (window.led(led.name) ? [[led.name, window.led(led.name)!]] : [])));
		const chips = chipReports(circuit, run);
		const beyond = beyondSupplies(connectivity, names, (node) => trace.samples(node));
		const missed = circuit.parts.flatMap(({ name, kind }) => {
			const rate = kind === STEPPER_KIND ? run.stepperState(name)?.fast : null;
			return rate ? [{ part: name, steps_per_s: round(rate), starts_at: STEPPER_STARTS_AT, turns_at: STEPPER_TURNS_AT }] : [];
		});
		const transfers = Object.fromEntries(
			circuit.parts.flatMap(({ name, kind }) => {
				const done = MASTER_KINDS.has(kind) ? run.transfers(name, 0)?.transfers : undefined;
				return done ? [[name, done.map((one) => `${round(one.time)} s  ${transferLine(one)}${one.waited ? `  (waited for ${one.waited} to start)` : ''}`)]] : [];
			})
		);
		return held<TransientAnswer>({
			analysis: 'transient',
			simulated_s: round(reached),
			...(reason ? { partial: { wanted_s: stop, reason } } : {}),
			measured_from_s: start,
			signals: readings,
			// A counter and a wattmeter are meters to who asks.
			...(meters.length + readouts.length > 0 ? { meters: { ...trace.meters(turns, reached), ...trace.readouts(reached) } } : {}),
			...(supplies.length > 0 ? { supplies: trace.supplies(turns, reached) } : {}),
			...(leds.length > 0 ? { leds: lit } : {}),
			...(trace.failures.length > 0
				? {
						burned_out: trace.failures.map((failure) => ({
							part: partOf(failure.name, circuit.opened.schematic.instances)?.name ?? failure.name,
							time_s: round(failure.time),
							peak_a: round(failure.peak),
							rated_a: failure.rated
						}))
					}
				: {}),
			...(missed.length > 0 ? { missed_steps: missed } : {}),
			...(beyond.length > 0
				? { beyond_supplies: beyond.map(({ name, pin, volts }) => ({ part: name, pin, volts: round(volts) })) }
				: {}),
			...(Object.keys(chips).length > 0 ? { chips } : {}),
			...(Object.keys(transfers).length > 0 ? { transfers } : {}),
			...(buses.length > 0 ? { decoded: readBuses(buses, (net) => trace.edges(net), reached) } : {})
		}, wanted.limits);
	} finally {
		run.free();
	}
}

/** The step ceiling: fine enough to follow the fastest source, and a thousandth of the run. */
function stepFor(circuit: Circuit, stop: number): number {
	const periods = circuit.parts
		.filter((part) => part.kind === 'generator' || ((part.kind === 'vsource' || part.kind === 'isource') && part.params.waveform !== 'dc'))
		.map((part) => 1 / Number(part.params.frequency))
		.filter((period) => period > 0 && Number.isFinite(period));
	return Math.min(stop / 1000, ...periods.map((period) => period / 50));
}

/** Carry the run to its end, or as far as it gets: then why it stopped there. */
function follow(circuit: Circuit, run: LiveRun, trace: Trace, stop: number, shouldStop: Stop): string | null {
	const end = stop * (1 - 1e-12);
	while (run.time < end) {
		const was = run.time;
		try {
			trace.take(run.advance(stop));
		} catch (cause) {
			failed(circuit, cause);
		}
		if (run.time >= end) break;
		if (run.time === was) return 'The solver stopped making progress.';
		// Asked after a slice and not before: an answer about no time at all is no answer.
		const reason = shouldStop() ?? (trace.length >= POINT_LIMIT ? `It reached ${POINT_LIMIT} points.` : null);
		if (reason) return reason;
	}
	return null;
}

/** What is kept of a run. Only what was asked for: a long one has far more. */
class Trace {
	readonly failures: PartFailure[] = [];
	private readonly time: number[] = [];
	private readonly tallies: ReadonlyArray<readonly [Readout, Tally]>;
	private readonly nodes = new Map<number, number[]>();
	private readonly currents = new Map<number, number[]>();
	private readonly nets = new Map<number, { list: DigitalTransition[]; bursts: Burst[] }>();

	constructor(
		private readonly run: LiveRun,
		signals: readonly Signal[],
		leds: readonly Instance[],
		decoded: readonly string[],
		meters: readonly MeterSpec[],
		supplies: readonly SupplySpec[],
		others: readonly string[],
		readouts: readonly Readout[] = []
	) {
		this.tallies = readouts.map((readout) => [readout, readout.start(run)]);
		for (const node of others) this.nodes.set(this.node(node), []);
		for (const net of decoded) this.nets.set(this.net(net), { list: [], bursts: [] });
		for (const led of leds) this.currents.set(this.element(led.name), []);
		for (const meter of meters) {
			for (const node of [meter.v, meter.com]) if (node !== ZERO) this.nodes.set(this.node(node), []);
			for (const element of [METER_ELEMENTS.input, METER_ELEMENTS.shunt]) this.currents.set(this.element(element(meter.name)), []);
		}
		for (const { element, plus, minus } of supplies.flatMap((supply) => supply.channels)) {
			for (const node of [plus, minus]) if (node !== ZERO) this.nodes.set(this.node(node), []);
			this.currents.set(this.element(element), []);
		}
		for (const signal of signals) {
			if (signal.kind === 'current') for (const { element } of signal.terms) this.currents.set(this.element(element), []);
			else if (signal.kind === 'logic') this.nets.set(this.net(signal.net), { list: [], bursts: [] });
			else for (const node of [signal.plus, signal.minus]) if (node !== null && node !== ZERO) this.nodes.set(this.node(node), []);
		}
		this.take(run.first);
	}

	get length(): number {
		return this.time.length;
	}

	/** What is kept of a node's voltage, by the node's name. */
	samples(node: string): readonly number[] | undefined {
		return this.nodes.get(this.node(node));
	}

	/** Every change of a net that is kept, by its name. */
	edges(net: string): readonly DigitalTransition[] {
		return this.nets.get(this.net(net))?.list ?? [];
	}

	take(chunk: LiveRun['first']): void {
		for (const t of chunk.time) this.time.push(t);
		for (const [i, kept] of this.nodes) for (const v of chunk.signalsByIndex[i] ?? []) kept.push(v);
		for (const [i, kept] of this.currents) for (const v of chunk.currents[i] ?? []) kept.push(v);
		for (const [i, kept] of this.nets) {
			// One at a time: a chunk can hold more edges than one call takes.
			for (const edge of chunk.digital[i] ?? []) kept.list.push(edge);
			kept.bursts.push(...(chunk.bursts[i] ?? []));
		}
		this.failures.push(...chunk.failures);
		for (const [, tally] of this.tallies) tally.add(chunk);
	}

	/** The dials up to `now`, what is set then, and the run as the instruments read it. */
	private instruments(turns: readonly Turn[], now: number) {
		const done = turns.filter((turn) => turn.at <= now);
		const dials = done.reduce<readonly Dialled[]>((history, turn) => dialled(history, turn.at, [...turn.meters, ...turn.supplies]), []);
		const samples = (kept: Map<number, number[]>, names: readonly string[]) =>
			new Map([...kept].map(([i, values]) => [names[i], Float64Array.from(values)] as const));
		const currents = samples(this.currents, this.run.elementNames);
		const read = {
			time: Float64Array.from(this.time),
			signals: samples(this.nodes, this.run.unknownNames),
			elementNames: [...currents.keys()],
			currents: [...currents.values()]
		};
		return { dials, set: done.at(-1)!, read };
	}

	/** What each supply reads at `now`, as its screen would. */
	supplies(turns: readonly Turn[], now: number): Record<string, string> {
		const { dials, set, read } = this.instruments(turns, now);
		return Object.fromEntries(
			set.supplies.flatMap((supply) => {
				const reading = readSupply(supply, read, dialSince(dials, supply, now)!, now);
				if (!reading) return [];
				const channels = reading.channels.map((channel, i) => {
					const { volts, amps } = supplyText(channel);
					return `${reading.channels.length > 1 ? `CH${i + 1} ` : ''}${volts} V ${amps} A ${channel.state}`;
				});
				return [[supply.name, channels.join(', ')]];
			})
		);
	}

	/** What each counter and wattmeter shows at `now`. */
	readouts(now: number): Record<string, string> {
		return Object.fromEntries(
			this.tallies.flatMap(([readout, tally]) => {
				const shown = readout.show(tally, now);
				return shown ? [[readout.name, shown.text]] : [];
			})
		);
	}

	/** What each meter shows at `now`, as its screen would, its dial where the turns up to then left it. */
	meters(turns: readonly Turn[], now: number): Record<string, string> {
		const { dials, set, read } = this.instruments(turns, now);
		return Object.fromEntries(
			set.meters.flatMap((meter) => {
				const reading = readMeter(meter, read, dialSince(dials, meter, now)!, now);
				if (!reading) return [];
				const power = meter.powered && (meter.mode === 'ohm' || meter.mode === 'cont');
				return [[meter.name, readingText(meter.mode, reading) + (power ? ' (wrong: the circuit has power)' : '')]];
			})
		);
	}

	/** The signals asked for, and the lines of the buses read that are not among them. */
	waves(signals: readonly Signal[], lines: ReadonlyArray<{ name: string; net: string }>): Waves {
		const length = this.time.length;
		const node = (name: string): ArrayLike<number> => (name === ZERO ? new Float64Array(length) : (this.nodes.get(this.node(name)) ?? []));
		const analog: AnalogWave[] = [];
		const logic = new Map<string, LogicWave>();
		const line = (name: string, net: string) => {
			const kept = this.nets.get(this.net(net))!;
			if (!logic.has(net)) logic.set(net, { name, events: kept.list, bursts: kept.bursts, opening: 'unknown', since: -Infinity, unseen: this.run.unseen(net) });
		};
		for (const signal of signals) {
			if (signal.kind === 'logic') line(signal.text, signal.net);
			else if (signal.kind === 'current') {
				const values = new Float64Array(length);
				for (const { element, factor } of signal.terms) {
					(this.currents.get(this.element(element)) ?? []).forEach((v, i) => (values[i] += factor * v));
				}
				analog.push({ name: signal.text, unit: 'A', values });
			} else {
				const plus = node(signal.plus);
				const minus = signal.minus === null ? null : node(signal.minus);
				const unseen = this.run.unseen(signal.plus);
				analog.push({ name: signal.text, unit: 'V', values: minus ? Float64Array.from(plus, (v, i) => v - minus[i]) : plus, unseen });
			}
		}
		for (const { name, net } of lines) line(name, net);
		return { time: this.time, analog, logic: [...logic.values()] };
	}

	/** The part of the run to measure, and the instants to read. */
	window(from: number, to: number, at: readonly number[]) {
		const axis = Float64Array.from(this.time);
		const first = Math.max(axis.findIndex((t) => t >= from), 0);
		const window = axis.subarray(first);
		const asked = at.filter((t) => t <= to);
		const node = (name: string) =>
			name === ZERO ? new Float64Array(axis.length) : Float64Array.from(this.nodes.get(this.node(name)) ?? []);
		const current = (name: string) => Float64Array.from(this.currents.get(this.element(name)) ?? []);

		const analog = (samples: Float64Array, unit: 'V' | 'A'): Reading => {
			const m = measure(window, samples.subarray(first));
			// Rounding error about a steady level is not a waveform.
			const alive = m !== null && m.peakToPeak > 1e-9 && m.peakToPeak > 1e-4 * Math.max(Math.abs(m.min), Math.abs(m.max));
			return {
				unit,
				...(m
					? {
							min: round(m.min),
							max: round(m.max),
							average: round(m.mean),
							rms: round(m.rms),
							peak_to_peak: round(m.peakToPeak)
						}
					: {}),
				...(alive && m.frequency !== null ? { frequency_hz: round(m.frequency), duty: round(m.duty ?? 0) } : {}),
				...(alive && m.riseTime !== null && m.frequency === null ? { rise_time_s: round(m.riseTime) } : {}),
				// Past where a pulse came from, rather than where a step got to, it is a number about nothing.
				...(alive && m.overshoot && m.overshoot < MOST_OVERSHOOT ? { overshoot: round(m.overshoot) } : {}),
				...(asked.length > 0 ? { at: asked.map((t) => ({ time_s: t, value: round(valueAt(axis, samples, t)) })) } : {})
			};
		};
		return {
			read: (signal: Signal): Reading => {
				if (signal.kind === 'current') {
					const sum = new Float64Array(axis.length);
					for (const { element, factor } of signal.terms) current(element).forEach((v, i) => (sum[i] += factor * v));
					return analog(sum, 'A');
				}
				if (signal.kind === 'logic') return readLogic(this.nets.get(this.net(signal.net))!, from, to, asked);
				const plus = node(signal.plus);
				const minus = signal.minus === null ? null : node(signal.minus);
				return analog(minus ? plus.map((v, i) => v - minus[i]) : plus, 'V');
			},
			led: (name: string): LedReading | null => {
				const samples = current(name).subarray(first);
				const m = measure(window, samples);
				if (!m) return null;
				const on = measure(window, samples.map((amps) => (amps > LIT ? 1 : 0)))!;
				return {
					max_a: round(m.max),
					average_a: round(m.mean),
					on_fraction: round(on.mean),
					// Of the current itself: an edge can cross the level of light twice, and would count as a blink more.
					...(on.mean > 0 && on.mean < 1 && m.frequency !== null ? { frequency_hz: round(m.frequency) } : {})
				};
			}
		};
	}

	private node = (name: string) => this.run.unknownNames.indexOf(`v(${name})`);
	private element = (name: string) => this.run.elementNames.indexOf(name);
	private net = (name: string) => this.run.netNames.indexOf(name);
}

/** The most of what a program printed that is passed on: an agent reads all of it, and pays for it. */
const SERIAL_LIMIT = 1500;

function chipReports(circuit: Circuit, run: LiveRun): Record<string, ChipReport> {
	const reports: Record<string, ChipReport> = {};
	for (const { name, kind, params } of circuit.parts) {
		const state = 'firmware' in params ? run.mcuState(name, 0) : null;
		if (!state) continue;
		const { serial, sent, notices, fault } = state;
		const chip = chipOf(kind);
		const printed = mcuFacts(chip).serial.map((_, n) => appendSerial('', serial.filter(({ port = 0 }) => port === n).map(({ byte }) => byte)).slice(-SERIAL_LIMIT));
		const others = printed.flatMap((text, n) => (n > 0 && text ? [[serialPortName(n), text]] : []));
		const report: ChipReport = {
			...(printed[0] ? { serial: printed[0] } : {}),
			...(others.length > 0 ? { other_serial: Object.fromEntries(others) } : {}),
			...(sent > 0 ? { serial_bytes: sent } : {}),
			...(notices.length > 0 ? { notices: notices.map(({ peripheral }) => unsimulatedMessage(peripheral, chip)) } : {}),
			...(fault ? { stopped: { reason: fault.message, time_s: round(fault.time) } } : {})
		};
		if (Object.keys(report).length > 0) reports[name] = report;
	}
	return reports;
}

/** The largest overshoot that is still one, as a part of the step. */
const MOST_OVERSHOOT = 10;

/** The current an indicator LED can be seen at. */
const LIT = 5e-4;

function readLogic(
	{ list, bursts }: { list: DigitalTransition[]; bursts: Burst[] },
	from: number,
	to: number,
	asked: number[]
): Reading {
	const levelAt = (t: number): LogicState => {
		// The edges of a burst are counted, not kept.
		if (bursts.some((b) => t >= b.from && t < b.to)) return 'unknown';
		let level: LogicState = 'unknown';
		for (const event of list) {
			if (event.time > t) break;
			level = event.state;
		}
		return level;
	};
	const inside = list.filter((event) => event.time >= from);
	const burst = bursts.filter((b) => b.to > from).sort((a, b) => b.edges - a.edges)[0];
	const m = (burst && measureBurst(burst)) ?? measureLogic(inside, levelAt(from));
	return {
		unit: 'logic',
		...(m ? { frequency_hz: round(m.frequency), duty: round(m.duty) } : {}),
		final: levelAt(to),
		...(asked.length > 0 ? { at: asked.map((t) => ({ time_s: t, value: levelAt(t) })) } : {})
	};
}
