/**
 * Working out what to animate.
 *
 * A net has one voltage, so colouring wires by it is exact. Current is harder:
 * the engine knows the current through each *device*, but a wire is just a
 * connection, and a net with several branches does not assign a current to each
 * segment on its own.
 *
 * It does once you look at the topology. Cut any wire in a tree-shaped net and
 * the net falls into two halves; the current in that wire must be the total
 * injected by everything on one side. So: build a spanning tree of each net,
 * hang the device currents on it, and accumulate from the leaves inward. That is
 * exact for trees, which is what nets almost always are. Wires that close a loop
 * are genuinely ambiguous — ideal wires in parallel share current in no defined
 * ratio — and are left at zero rather than guessed at.
 *
 * The topology is fixed for a run, so all of that is planned once and each
 * animation frame only re-runs the accumulation.
 */

import type { TransientRun } from '$lib/engine';
import { levelAt } from '$lib/transitions';
import {
	chipOf,
	definitionFor,
	definitionOf,
	isGroundName,
	netNameOf,
	pointKey,
	rotatePoint,
	wireSegments,
	type Instance,
	type Point,
	type Schematic
} from './model';
import { DEFAULT_FAMILY, logicFamily, type LogicFamily } from './logic';
import { BARS, DIGITS, RGB_CHANNELS, RGB_KIND, rgbElement, SEGMENTS } from './led';
import { CURRENT_FLOOR } from './animate';
import { HAND_FLOW, WORKED_KINDS } from './hands';
import { RELAY_MODULE_KIND } from './relay-module';
import { COMPARATOR_SENSORS, comparatorFlow, comparatorSensor } from './comparator-sensors';
import { PAD_FLOWS, PAD_LIGHTS } from './pad-sensors';
import { LEDMATRIX_KIND, MATRIX_LEDS, matrixElement } from './led-matrix';
import { BRIDGE_DIODES } from './bridge';
import { MOTOR_KIND, isSpeed } from './motor';
import { LineIndex, type Connectivity } from './nets';
import type { NetNames } from './netlist';
import type { PortInjection } from '../spice';
import { instancePins } from './scene';
import { buildRuns, type Leg, type Run, type Terms } from './runs';

/**
 * Which pins carry a device's current, and in which direction.
 *
 * The engine reports current flowing *into* an element at its first terminal, so
 * that pin drains the net (−1) and the return pin feeds it (+1).
 *
 * A three-terminal device cannot be described that way, and pretending otherwise
 * is what made a CMOS inverter look broken: the supply poured milliamps into a
 * transistor whose channel was carrying nothing, because all of it was going
 * into the gate capacitance and the gate was not in this table. The engine now
 * reports each terminal separately, under `M1:g` and `M1:s`, and the third
 * column here names that series. The three add to zero, so the net adds up.
 */
const PIN_FLOW: Record<string, Array<[pin: string, sign: number, series?: string]>> = {
	...HAND_FLOW,
	resistor: [['a', -1], ['b', 1]],
	capacitor: [['a', -1], ['b', 1]],
	// The capacitor, and the two diodes that stand for its faults: backwards, and over its rating.
	electrolytic: [['plus', -1], ['minus', 1], ['minus', -1, ':reverse'], ['plus', 1, ':reverse'], ['plus', -1, ':surge'], ['minus', 1, ':surge']],
	bicolour: [['a', -1], ['b', 1]],
	// Each diode drains its anode and feeds its cathode.
	bridge: BRIDGE_DIODES.flatMap(([element, anode, cathode]): Array<[pin: string, sign: number, series?: string]> => [
		[anode, -1, `:${element}`],
		[cathode, 1, `:${element}`]
	]),
	inductor: [['a', -1], ['b', 1]],
	varcap: [['a', -1], ['b', 1]],
	ldr: [['a', -1], ['b', 1]],
	thermistor: [['a', -1], ['b', 1]],
	photodiode: [['anode', -1], ['cathode', 1]],
	// What light gives the base comes in at the collector too.
	phototransistor: [['collector', -1], ['emitter', -1, ':e'], ['collector', -1, ':light']],
	fuse: [['a', -1], ['b', 1]],
	// Each winding carries its own current: the primary under the plain name and
	// the secondary as `:s`, each into its dotted end and out of the other.
	transformer: [['p1', -1], ['p2', 1], ['s1', -1, ':s'], ['s2', 1, ':s']],
	// A closed switch is a 50 mΩ resistor and carries every amp the loop does.
	// Missing from this table it was invisible here, and the effect was not that
	// the switch drew no current — it was that the *wire feeding it* drew none,
	// because a net whose only part is unknown to the planner has nothing to
	// accumulate. Half a working circuit animated and the other half looked dead.
	switch: [['a', -1], ['b', 1]],
	tilt: [['a', -1], ['b', 1]],
	pushbutton: [['a', -1], ['b', 1]],
	// Two resistors meeting at the wiper, so the wiper is fed by one and drains
	// into the other: what leaves it along its own wire is the difference.
	potentiometer: [['a', -1], ['wiper', 1], ['wiper', -1, ':b'], ['b', 1, ':b']],
	// The motional arm and the holder side by side between the same two pins.
	crystal: [['a', -1], ['b', 1, ':c1'], ['a', -1, ':c0'], ['b', 1, ':c0']],
	lamp: [['a', -1], ['b', 1]],
	motor: [['plus', -1], ['minus', 1]],
	// Its load on the supply, a resistor from VCC to GND under its own name.
	servo: [['VCC', -1], ['GND', 1]],
	// What it draws for itself, and what its output gives, out of the supply.
	temperature: [
		['VCC', -1, ':rail'],
		['GND', 1, ':icc'],
		// And what a pull-up on its output sends in, which comes out at ground.
		['GND', -1, ':amp:vm'],
		['OUT', 1]
	],
	// Common to NO first, so a thrown changeover animates along the side it is on.
	spdt: [['com', -1], ['no', 1], ['com', -1, ':nc'], ['nc', 1, ':nc']],
	relay: [
		['a', -1],
		['b', 1, ':l'],
		['com', -1, ':no'],
		['no', 1, ':no'],
		['com', -1, ':nc'],
		['nc', 1, ':nc']
	],
	// The coil, its two LEDs and the flyback diode off VCC, and all of it back out at GND.
	[RELAY_MODULE_KIND]: [
		['VCC', -1],
		['VCC', -1, ':PWR'],
		['VCC', -1, ':IN'],
		['VCC', 1, ':flyback'],
		['GND', 1, ':PWR'],
		['GND', 1, ':q'],
		['GND', 1, ':be'],
		['IN', -1, ':signal'],
		['COM', -1, ':no'],
		['NO', 1, ':no'],
		['COM', -1, ':nc'],
		['NC', 1, ':nc']
	],
	...Object.fromEntries(Object.entries(COMPARATOR_SENSORS).map(([kind, sensor]) => [kind, comparatorFlow(sensor)])),
	...PAD_FLOWS,
	irreceiver: [
		['VCC', -1],
		['GND', 1],
		['VCC', -1, ':pull'],
		['OUT', 1, ':pull'],
		['OUT', -1, ':rx'],
		['GND', 1, ':rx']
	],
	// All it takes from VCC, then what each channel returns to GND and takes at its input.
	stepper: [
		['VCC', -1],
		...[1, 2, 3, 4].flatMap((n): Array<[pin: string, sign: number, series?: string]> => [
			['GND', 1, `:be${n}`],
			['GND', 1, `:mid${n}`],
			['GND', -1, `:qb${n}:e`],
			[`IN${n}`, -1, `:in${n}`]
		])
	],
	// The chip's own draw, and the board's two pull-ups.
	tm1637: [
		['VCC', -1],
		['GND', 1],
		['VCC', -1, ':clk'],
		['CLK', 1, ':clk'],
		['VCC', -1, ':dio'],
		['DIO', 1, ':dio']
	],
	// Each LED is a path of its own, from its column to its row.
	[LEDMATRIX_KIND]: MATRIX_LEDS.flatMap(({ key, row, column }) => [
		[column, -1, `:${key}`],
		[row, 1, `:${key}`]
	] as Array<[pin: string, sign: number, series?: string]>),
	battery: [['plus', -1], ['minus', 1]],
	bargraph: BARS.flatMap((bar, index) => {
		const element = index === 0 ? undefined : `:${bar}`;
		return [
			[`a${bar}`, -1, element],
			[`k${bar}`, 1, element]
		] as Array<[pin: string, sign: number, series?: string]>;
	}),
	vsource: [['plus', -1], ['minus', 1]],
	// The source and its 50 Ω are one path, so the source's current is it.
	generator: [['OUT', -1], ['GND', 1]],
	// Each channel is its own element and its own path.
	psu: [['plus', -1], ['minus', 1], ['plus2', -1, ':2'], ['minus2', 1, ':2']],
	// The shunt and the input each come back through COM.
	multimeter: [['A', -1, ':a'], ['COM', 1, ':a'], ['V', -1, ':v'], ['COM', 1, ':v']],
	// One pin, like an op-amp output: the return is the ground the symbol means
	// rather than a terminal on the drawing.
	supply: [['v', -1]],
	// The engine's plus is the drawing's minus (see the netlist): the source
	// takes current in at the pin its arrow points away from and delivers it at
	// the one it points at, which is our `plus`.
	isource: [['minus', -1], ['plus', 1]],
	// Built the same way round as the current source; the voltage one as the
	// voltage source is.
	cccs: [['minus', -1], ['plus', 1]],
	ccvs: [['plus', -1], ['minus', 1]],
	// The disc, as the engine has it: a resistor from + to −.
	buzzer: [['plus', -1], ['minus', 1]],
	diode: [['anode', -1], ['cathode', 1]],
	led: [['anode', -1], ['cathode', 1]],
	// Every terminal reported into the device, so every one of them drains its
	// net. Drain and source stay first, in that order: they are the path the
	// dots are drawn along inside the symbol.
	nmos: [['drain', -1], ['source', -1, ':s'], ['gate', -1, ':g']],
	pmos: [['drain', -1], ['source', -1, ':s'], ['gate', -1, ':g']],
	npn: [['collector', -1], ['emitter', -1, ':e'], ['base', -1, ':b']],
	pnp: [['collector', -1], ['emitter', -1, ':e'], ['base', -1, ':b']],
	// Its two transistors, the resistors and the diode, seen from the three legs. What the collector
	// takes in all is read by a source of 0 V under the plain name, and the way through it goes first.
	darlington: [
		['collector', -1],
		['emitter', -1, ':q2:e'],
		['base', -1, ':q1:b'],
		['base', -1, ':r1'],
		['emitter', 1, ':r2'],
		['emitter', -1, ':d']
	],
	darlingtonp: [
		['collector', -1],
		['emitter', -1, ':q2:e'],
		['base', -1, ':q1:b'],
		['base', -1, ':r1'],
		['emitter', 1, ':r2'],
		['emitter', 1, ':dp']
	],
	opamp: [['out', -1]],
	// The pass transistor's collector carries the input; the output is fed
	// through the sense resistor, less what the current limiter's emitter takes
	// back. The quiescent current is a source from the input to the third leg
	// (a 78xx, here) or from the third leg to the input (a 79xx, `flowOf`),
	// drawn out of one and into the other.
	regulator: [
		['in', -1],
		['out', 1, ':rs'],
		['out', -1, ':lim:e'],
		['in', -1, ':q'],
		['com', 1, ':q']
	],
	[RGB_KIND]: RGB_CHANNELS.flatMap(({ key }) => {
		const element = rgbElement('', key) || undefined;
		return [
			[key, -1, element],
			['common', 1, element]
		] as Array<[pin: string, sign: number, series?: string]>;
	}),
	// Eight diodes in one package: every segment drains its own net, and all eight
	// of them come back through the common pin, which is why it appears once per
	// segment rather than once.
	display7: SEGMENTS.flatMap((segment, index) => {
		const element = index === 0 ? undefined : `:${segment}`;
		return [
			[segment, -1, element],
			['common', 1, element]
		] as Array<[pin: string, sign: number, series?: string]>;
	}),
	// The same, four times over, each digit's LEDs returning through its own pin.
	display7x4: DIGITS.flatMap((digit, d) =>
		SEGMENTS.flatMap((segment, index) => {
			const element = d === 0 && index === 0 ? undefined : `:${digit}${segment}`;
			return [
				[segment, -1, element],
				[`d${digit}`, 1, element]
			] as Array<[pin: string, sign: number, series?: string]>;
		})
	)
};

type FlowEntry = [pin: string, sign: number, series?: string];

/**
 * The flow table for one part, with what its parameters change about it. A
 * common-anode display has every diode the other way round from the common-
 * cathode one the table describes, and a 79xx takes its quiescent current in
 * at the third leg and out at the input.
 */
export function flowOf(kind: string, params: Record<string, unknown> = {}): FlowEntry[] | undefined {
	const flow = PIN_FLOW[kind];
	if (!flow) return undefined;
	if ((kind === 'display7' || kind === 'display7x4' || kind === RGB_KIND) && params.polarity === 'anode') {
		return flow.map(([pin, sign, series]) => [pin, -sign, series]);
	}
	if (kind === 'regulator' && /^79/.test(String(params.part ?? '7805'))) {
		return flow.map(([pin, sign, series]) => [pin, series === ':q' ? -sign : sign, series]);
	}
	return flow;
}

/** Whether a part has no element under its own name, only the series of its terminals: a meter. */
export const namedApart = (flow: readonly FlowEntry[]): boolean => flow.every(([, , series]) => series !== undefined);

/**
 * The legs a part's dots run on, from pin to pin, or to null: the middle of
 * the symbol, for a part that branches inside. `take` is the pin whose current
 * the leg carries.
 */
type PartLeg = [from: string | null, to: string | null, take: string];

const PART_LEGS: Record<string, PartLeg[]> = {
	// In at one end and out at the other, less what the middle pin takes.
	potentiometer: [['a', null, 'a'], [null, 'b', 'b'], [null, 'wiper', 'wiper']],
	regulator: [['in', null, 'in'], [null, 'out', 'out'], [null, 'com', 'com']],
	// Either side of a changeover, whichever is made.
	spdt: [['com', 'no', 'no'], ['com', 'nc', 'nc']],
	relay: [['a', 'b', 'a'], ['com', 'no', 'no'], ['com', 'nc', 'nc']],
	transformer: [['p1', 'p2', 'p1'], ['s1', 's2', 's1']],
	generator: [['OUT', 'GND', 'OUT']],
	psu: [['plus', 'minus', 'plus'], ['plus2', 'minus2', 'plus2']],
	// In at A or at V, and back out at COM, meeting by the jacks.
	multimeter: [['A', null, 'A'], ['V', null, 'V'], [null, 'COM', 'COM']],
	bargraph: BARS.map((bar) => [`a${bar}`, `k${bar}`, `a${bar}`]),
	// Segments to a common pin, inside a box: a line through it would show one
	// segment's current as though it were the digit's.
	display7: [],
	display7x4: [],
	[LEDMATRIX_KIND]: [],
	// A board with more on it than a line from pin to pin would say.
	...Object.fromEntries(Object.keys({ ...COMPARATOR_SENSORS, ...PAD_FLOWS }).map((kind) => [kind, []])),
	[RGB_KIND]: [],
	...Object.fromEntries([...WORKED_KINDS].map((kind) => [kind, []]))
};

/**
 * Where a part branches, from its own origin, when that is not the middle: the
 * edge of a meter's case, clear of its glass and of the names of its jacks, which
 * stay upright when it is turned.
 */
const BRANCH: Partial<Record<string, { x: number; y: number }>> = { multimeter: { x: 0, y: 40 } };

/** The legs of one part: for two terminals, or a transistor's channel, the first two pins of its table. */
function partLegs(kind: string, flow: FlowEntry[]): PartLeg[] {
	const listed = PART_LEGS[kind];
	if (listed) return listed;
	if (flow.length < 2 || flow[0][0] === flow[1][0]) return [];
	return [[flow[0][0], flow[1][0], flow[0][0]]];
}

/** A motor's mechanics, filed with the currents: speeds and torques, not amps. */
const MECHANICAL = /:(speed|rotor|load|torque)$/;

/** Whether what a pin gives its net is the very series the leg through the part carries. */
function sameSeries(given: readonly Injection[], terms: Terms, sign: number): boolean {
	const left = new Map<number, number>();
	for (const injection of given) left.set(injection.element, (left.get(injection.element) ?? 0) + injection.sign);
	for (const [element, way] of terms) left.set(element, (left.get(element) ?? 0) - sign * way);
	return [...left.values()].every((way) => way === 0);
}

/** One leg of one wire, as the flow graph sees it. */
interface NetSegment {
	id: string;
	a: Point;
	b: Point;
}

interface Injection {
	/** Index into the run's element arrays. */
	element: number;
	sign: number;
	/** `<instance id>:<pin>` it comes through. */
	owner: string;
}

interface PlanStep {
	point: string;
	parent: string | null;
	/** Addresses one leg of one wire: `wireId#segmentIndex`. */
	segmentId: string | null;
	/** True when the segment runs parent -> point, so the sign has to flip. */
	reversed: boolean;
}

interface NetPlan {
	/** Leaves first, so a node's children are always summed before it. */
	steps: PlanStep[];
	injections: Map<string, Injection[]>;
}

export interface FlowContext {
	run: TransientRun;
	plans: NetPlan[];
	/** Net index -> index of its voltage in the solution, or -1 for ground. */
	netSignal: Map<number, number>;
	/**
	 * Net index -> which of the run's digital nets it is, for nets with no node.
	 *
	 * A purely digital net has no voltage in the solution at all — the engine
	 * works in states there and only puts a number on it where the two domains
	 * meet. Drawn from the analog side alone, half a logic circuit came out with
	 * no colour, no reading and no visible answer to a click: the part moved, the
	 * gate obeyed, and the wire between them looked exactly the same either way.
	 *
	 * So the level is turned into the volts the family would actually put on that
	 * wire, and from there it is a voltage like any other.
	 *
	 * Held as *where to look* rather than as the transitions themselves. A live
	 * run hands over a fresh list on every acquired chunk, and a context built
	 * once at the start kept the list it was handed then — which, at the start, is
	 * the seed at t = 0 and nothing else. The clock wire stayed at the level it
	 * began on and every driven net read as high-impedance for the whole run,
	 * while the scope beside it drew those very nets switching.
	 */
	netLogic: Map<number, number>;
	/** What a one and a zero are worth on this drawing, in volts. */
	logicLevels: { low: number; high: number };
	/** Net index -> its own, where the chip driving it has a family. */
	netLevels: Map<number, { low: number; high: number }>;
	/**
	 * `<instance id>:<segment>` -> element index, for the parts that are more than
	 * one device. A seven-segment digit is eight diodes and the drawing has to ask
	 * about each one separately: the whole point of the package is that some bars
	 * are lit and others are not.
	 */
	segmentElement: Map<string, number>;
	/** Instance id -> element index in the run. */
	instanceElement: Map<string, number>;
	/** Instance id -> the two pins its current flows between. */
	instanceFlow: Map<string, { from: string; to: string }>;
	/** The paths the dots travel. */
	runs: Run[];
	/**
	 * What the colour ramp is stretched over. Grows to fit what has been seen and
	 * never shrinks, so a wire does not change colour because something else left
	 * the screen.
	 */
	voltageRange: { lo: number; hi: number };
	/**
	 * The stretch of the run, in seconds, whose samples `voltageRange` has
	 * already taken in. The range only grows, so a sample looked at once has
	 * nothing more to say, and each frame reads only what is new: scanning the
	 * whole window again on every frame cost in proportion to how many samples
	 * it held, and a button pressed over and over packs it ten times denser.
	 */
	voltageSeen?: { from: number; to: number };
	/**
	 * Reference for scaling animation speed.
	 *
	 * Not the largest current — that is one number away from ruining the whole
	 * animation. A gate edge charging 25 pF draws milliamps for ten nanoseconds
	 * while the circuit around it carries microamps; scaled to the spike,
	 * everything else sits below the threshold at which a dot moves at all, and
	 * the drawing reports a circuit with no current in it. This is a high
	 * percentile over what is on screen instead: the spike is still the fastest
	 * thing drawn, and everything else is still visible.
	 */
	currentScale: number;
}

export interface FlowFrame {
	/** Net index -> volts. */
	netVoltage: Map<number, number>;
	/**
	 * Digital nets sitting at neither level at this instant.
	 *
	 * Unknown or high-impedance: nothing is driving them, or two things are
	 * driving them differently. There is no voltage to print, and the wire keeps
	 * its plain colour rather than being coloured by a number nobody decided —
	 * the same treatment a floating analog node gets, for the same reason.
	 */
	netUndriven: Set<number>;
	/** `wireId#segmentIndex` -> amps, positive along the segment's own direction. */
	wireCurrent: Map<string, number>;
	/** Instance id -> amps through its main conduction path. */
	instanceCurrent: Map<string, number>;
	/** `<instance id>:<segment>` -> amps, for the parts that are several devices. */
	segmentCurrent: Map<string, number>;
	/** Run key -> amps along the run. */
	runCurrent: Map<string, number>;
}

/**
 * Which reported currents arrive at one pin of a part.
 *
 * Usually one. A pin shared by several devices inside the part — a digit's
 * common, a wiper — gets one for each of them, and what leaves it along its
 * wire is their sum.
 */
export function pinFlows(
	kind: string,
	pin: string,
	params: Record<string, unknown> = {}
): Array<{ sign: number; series?: string }> {
	return (flowOf(kind, params) ?? [])
		.filter(([name]) => name === pin)
		.map(([, sign, series]) => ({ sign, series }));
}

/** Plan the accumulation for every net. Call once per run, not per frame. */
export function prepareFlow(
	schematic: Schematic,
	connectivity: Connectivity,
	names: ReadonlyMap<number, NetNames>,
	run: TransientRun,
	family: LogicFamily = logicFamily(DEFAULT_FAMILY),
	/**
	 * Per placed subcircuit, which reported series arrives at each of its
	 * terminals. Empty for a drawing with none, which is most of them.
	 */
	portFlow: ReadonlyMap<string, PortInjection[]> = new Map()
): FlowContext {
	const elementByName = new Map(run.elementNames.map((name, index) => [name, index] as const));

	const instanceElement = new Map<string, number>();
	const segmentElement = new Map<string, number>();
	const instanceFlow = new Map<string, { from: string; to: string }>();
	for (const instance of schematic.instances) {
		if (instance.kind === 'bargraph') {
			for (const [i, bar] of BARS.entries()) {
				const at = elementByName.get(i === 0 ? instance.name : `${instance.name}:${bar}`);
				if (at !== undefined) segmentElement.set(`${instance.id}:${bar}`, at);
			}
		}
		if (instance.kind === LEDMATRIX_KIND) {
			for (const { key } of MATRIX_LEDS) {
				const at = elementByName.get(matrixElement(instance.name, key));
				if (at !== undefined) segmentElement.set(`${instance.id}:${key}`, at);
			}
		}
		if (instance.kind === RGB_KIND) {
			for (const { key } of RGB_CHANNELS) {
				const at = elementByName.get(rgbElement(instance.name, key));
				if (at !== undefined) segmentElement.set(`${instance.id}:${key}`, at);
			}
		}
		if (instance.kind === 'display7x4') {
			for (const [d, digit] of DIGITS.entries()) {
				for (const [i, segment] of SEGMENTS.entries()) {
					const first = d === 0 && i === 0;
					const at = elementByName.get(first ? instance.name : `${instance.name}:${digit}${segment}`);
					if (at !== undefined) segmentElement.set(`${instance.id}:${digit}${segment}`, at);
				}
			}
		}
		if (instance.kind === 'display7') {
			// The first segment carries the plain instance name, the way a MOSFET's
			// drain does, so it is looked up under both.
			for (const [i, segment] of SEGMENTS.entries()) {
				const at = elementByName.get(i === 0 ? instance.name : `${instance.name}:${segment}`);
				if (at !== undefined) segmentElement.set(`${instance.id}:${segment}`, at);
			}
		}
		// The two LEDs of a relay module, named as they are printed, and of a sensor's board.
		const lights = instance.kind === RELAY_MODULE_KIND ? ['PWR', 'IN'] : comparatorSensor(instance.kind) ? ['PWR', 'DO'] : instance.kind === 'stepper' ? ['A', 'B', 'C', 'D'] : PAD_LIGHTS[instance.kind] ? [PAD_LIGHTS[instance.kind]] : [];
		if (lights.length) {
			for (const light of lights) {
				const at = elementByName.get(`${instance.name}:${light}`);
				if (at !== undefined) segmentElement.set(`${instance.id}:${light}`, at);
			}
		}
		// A motor's speed, as the current of the resistor that senses it.
		if (instance.kind === MOTOR_KIND) {
			const at = elementByName.get(`${instance.name}:speed`);
			if (at !== undefined) segmentElement.set(`${instance.id}:speed`, at);
		}
		// A board's LEDs are diodes named for what is printed beside them.
		for (const light of chipOf(instance.kind)?.board?.lights ?? []) {
			const at = elementByName.get(`${instance.name}:${light.name}`);
			if (at !== undefined) segmentElement.set(`${instance.id}:${light.name}`, at);
		}
		const index = elementByName.get(instance.name);
		if (index === undefined) continue;
		instanceElement.set(instance.id, index);
		const flow = flowOf(instance.kind, instance.params);
		// The first two are the conduction path — drain to source, collector to
		// emitter — whatever else the device reports.
		if (flow && flow.length >= 2) {
			instanceFlow.set(instance.id, { from: flow[0][0], to: flow[1][0] });
		}
	}

	// By name, once: looking each net up in the run's lists was a scan per net,
	// which is quadratic in the size of the circuit.
	const unknownIndex = new Map(run.unknownNames.map((name, index) => [name, index] as const));
	const netNameIndex = new Map(run.netNames.map((name, index) => [name, index] as const));
	const netSignal = new Map<number, number>();
	const netLogic = new Map<number, number>();
	for (const [netIndex, entry] of names) {
		if (entry.analog) {
			netSignal.set(
				netIndex,
				entry.analog === 'gnd' ? -1 : (unknownIndex.get(`v(${entry.analog})`) ?? -1)
			);
			// A bridged net has both, and the node is the better answer: it is what
			// the wire is really at, including a driver sagging under load.
			continue;
		}
		if (!entry.digital) continue;
		const index = netNameIndex.get(entry.digital);
		if (index !== undefined) netLogic.set(netIndex, index);
	}

	// Group wire segments and injections by net. A segment is cut where
	// something meets it part way along: a wire ending on it, or a pin it runs
	// through. Both connect there, and what they take leaves the segment there.
	const netOf = (at: Point) => connectivity.netOfPoint.get(pointKey(at.x, at.y));
	const contacts = new LineIndex([
		...schematic.wires.flatMap((wire) => wire.points),
		...schematic.instances.flatMap((instance) => instancePins(instance).map(({ at }) => at))
	]);
	const segmentsByNet = new Map<number, NetSegment[]>();
	for (const wire of schematic.wires) {
		for (const segment of wireSegments(wire)) {
			const net = netOf(segment.a);
			if (net === undefined) continue;
			const from = (p: Point) => Math.abs(p.x - segment.a.x) + Math.abs(p.y - segment.a.y);
			const cuts = contacts
				.inside(segment.a, segment.b)
				.filter((p) => netOf(p) === net)
				.sort((p, q) => from(p) - from(q))
				.filter((p, i, all) => i === 0 || from(p) > from(all[i - 1]));
			const points = [segment.a, ...cuts, segment.b];
			let list = segmentsByNet.get(net);
			if (!list) segmentsByNet.set(net, (list = []));
			for (let i = 0; i + 1 < points.length; i++) {
				const id = `${wire.id}#${segment.index}${i ? `/${i}` : ''}`;
				list.push({ id, a: points[i], b: points[i + 1] });
			}
		}
	}

	const injectionsByNet = new Map<number, Map<string, Injection[]>>();
	const reported = new Set<string>();
	const inject = (at: Point, element: number, sign: number, owner: string) => {
		const net = netOf(at);
		reported.add(owner);
		if (net === undefined) return;
		let perNet = injectionsByNet.get(net);
		if (!perNet) injectionsByNet.set(net, (perNet = new Map()));
		const key = pointKey(at.x, at.y);
		const list = perNet.get(key);
		const injection = { element, sign, owner };
		if (list) list.push(injection);
		else perNet.set(key, [injection]);
	};

	// A flattened subcircuit has no element of its own to point at, so its pins
	// are fed from the pieces it was built out of. Several series can arrive at
	// one terminal — a `.subckt` is free to hang three things off a port — and
	// they simply add.
	for (const instance of schematic.instances) {
		const ports = portFlow.get(instance.id);
		if (!ports) continue;
		const pins = new Map(instancePins(instance).map(({ pin, at }) => [pin.name, at] as const));
		for (const { port, element, sign } of ports) {
			const at = pins.get(port);
			const index = elementByName.get(element);
			if (at && index !== undefined) inject(at, index, sign, `${instance.id}:${port}`);
		}
	}

	// A pin with nothing on it: its leg can carry nothing, and left in it splits
	// the path through the other two, as with a meter's empty jack.
	const bare = (at: Point) => {
		const index = connectivity.netOfPoint.get(pointKey(at.x, at.y));
		return index !== undefined && connectivity.nets[index].pins.length < 2 && !segmentsByNet.has(index);
	};

	/** Each part's legs, and whose pin is at either end of one. */
	const partPaths: Leg[] = [];
	const legPins = new Map<Leg, [from: string | null, to: string | null]>();
	for (const instance of schematic.instances) {
		const element = instanceElement.get(instance.id);
		const flow = flowOf(instance.kind, instance.params);
		if (!flow || (element === undefined && !namedApart(flow))) continue;
		// A terminal with a series of its own, or the element's own current.
		const sourceOf = (series?: string) => (series ? elementByName.get(`${instance.name}${series}`) : element);

		const pins = instancePins(instance);
		for (const { pin, at } of pins) {
			for (const [name, sign, series] of flow) {
				if (name !== pin.name) continue;
				const source = sourceOf(series);
				if (source !== undefined) inject(at, source, sign, `${instance.id}:${name}`);
			}
		}

		const where = new Map(pins.map(({ pin, at }) => [pin.name, at] as const));
		for (const [n, [from, to, take]] of partLegs(instance.kind, flow).entries()) {
			const off = BRANCH[instance.kind] ?? { x: 0, y: 0 };
			const turned = rotatePoint(off.x, off.y, instance.rotation);
			const centre = { x: instance.x + turned.x, y: instance.y + turned.y };
			const a = from === null ? centre : where.get(from);
			const b = to === null ? centre : where.get(to);
			if (!a || !b) continue;
			if ((from === null && bare(b)) || (to === null && bare(a))) continue;
			const terms: Array<[number, number]> = [];
			for (const [name, sign, series] of flow) {
				const source = sourceOf(series);
				// Into the part at its first end, or out of it at its last.
				if (name === take && source !== undefined) terms.push([source, take === from ? -sign : sign]);
			}
			const leg: Leg = {
				key: n ? `i:${instance.id}:${n}` : `i:${instance.id}`,
				ax: a.x,
				ay: a.y,
				bx: b.x,
				by: b.y,
				from: from === null ? `c:${instance.id}` : pointKey(a.x, a.y),
				to: to === null ? `c:${instance.id}` : pointKey(b.x, b.y),
				wire: null,
				terms: terms satisfies Terms
			};
			partPaths.push(leg);
			legPins.set(leg, [from && `${instance.id}:${from}`, to && `${instance.id}:${to}`]);
		}
	}

	// A chip pin or a gate output drives its net and the run says nothing of
	// what it gives. Where it is the only pin of its net that can, it gives what
	// the others take; left out, the wire from it showed no current whenever the
	// net was summed from the other end.
	const drivers = new Set<string>();
	const unknown = new Set<number>();
	connectivity.nets.forEach((net, index) => {
		const silent = net.pins.filter(({ instance, pin }) => {
			if (flowOf(instance.kind) || NO_CURRENT.has(instance.kind)) return false;
			if (reported.has(`${instance.id}:${pin.name}`)) return false;
			return definitionFor(instance).pins.find((p) => p.name === pin.name)?.direction !== 'in';
		});
		if (silent.length === 0) return;
		const outputs = silent.filter(
			({ instance, pin }) => definitionFor(instance).pins.find((p) => p.name === pin.name)?.direction === 'out'
		);
		const driver = outputs.length === 1 ? outputs[0] : silent.length === 1 ? silent[0] : null;
		const def = driver && instancePins(driver.instance).find(({ pin }) => pin.name === driver.pin.name);
		for (const { instance, pin } of silent) {
			const at = instancePins(instance).find((p) => p.pin.name === pin.name)!.at;
			drivers.add(pointKey(at.x, at.y));
		}
		// Ground takes what nothing else accounts for, so nothing is known there.
		if (!driver || !def || net.isGround) {
			unknown.add(index);
			return;
		}
		const others = [...(injectionsByNet.get(index)?.values() ?? [])].flat();
		for (const { element, sign } of others) inject(def.at, element, -sign, `${driver.instance.id}:${driver.pin.name}`);
	});

	// Where each net meets a ground pin, in the order the parts were placed,
	// and then where it meets a name: found once for the drawing rather than
	// by every net going through every part.
	//
	// A label counts only where a namesake on its net makes it a way in: one
	// whose name nothing else on the net shares joins nothing, and rooting a
	// run there would send the run's current out along a dead end.
	const namesakes = new Map<string, number>();
	const nameKey = (instance: Instance) => {
		const pin = instancePins(instance)[0];
		const net = pin ? connectivity.netOfPoint.get(pointKey(pin.at.x, pin.at.y)) : undefined;
		return `${net}\u0000${netNameOf(instance)}`;
	};
	for (const instance of schematic.instances) {
		if (NAMED.has(instance.kind) && netNameOf(instance) !== null) {
			namesakes.set(nameKey(instance), (namesakes.get(nameKey(instance)) ?? 0) + 1);
		}
	}
	const joins = (instance: Instance) =>
		instance.kind === 'supply' || (netNameOf(instance) !== null && (namesakes.get(nameKey(instance)) ?? 0) > 1);
	const groundsByNet = new Map<number, string[]>();
	const namesByNet = new Map<number, string[]>();
	for (const instance of schematic.instances) {
		// A label named GND is a ground symbol, namesake or not.
		const grounding = instance.kind === 'ground' || (instance.kind === 'label' && isGroundName(netNameOf(instance) ?? ''));
		const into = grounding ? groundsByNet : NAMED.has(instance.kind) && joins(instance) ? namesByNet : null;
		if (!into) continue;
		for (const { at } of instancePins(instance)) {
			const key = pointKey(at.x, at.y);
			const net = connectivity.netOfPoint.get(key);
			if (net === undefined) continue;
			const list = into.get(net);
			if (list) list.push(key);
			else into.set(net, [key]);
		}
	}

	// A supply, an op-amp or a chip returns its current through ground without a
	// pin to draw it at, and a second ground symbol takes its own share. Only
	// with neither do the currents at the one ground add to nothing.
	const returnsUnseen =
		drivers.size > 0 ||
		portFlow.size > 0 ||
		schematic.instances.some((i) => new Set(flowOf(i.kind, i.params)?.map(([name]) => name)).size === 1);

	const plans: NetPlan[] = [];
	const wirePaths: Leg[] = [];
	/** Points where current can leave the drawing: a ground or a name. */
	const exits = new Set<string>();
	for (const [netIndex, segments] of segmentsByNet) {
		const injections = injectionsByNet.get(netIndex) ?? new Map<string, Injection[]>();
		const anchors = [...(groundsByNet.get(netIndex) ?? []), ...(namesByNet.get(netIndex) ?? [])];
		// Rooted where an unaccounted current belongs: ground, then a name, then
		// whatever drives the net.
		const roots = [...anchors, ...segments.flatMap((s) => [s.a, s.b]).map((p) => pointKey(p.x, p.y)).filter((key) => drivers.has(key))];
		const steps = planNet(segments, injections, roots);
		if (steps.length === 0) continue;
		plans.push({ steps, injections });

		// One ground or name on a net whose every current is known takes nothing.
		const closed =
			anchors.length <= 1 &&
			!unknown.has(netIndex) &&
			steps.filter((s) => !s.parent).length === 1 &&
			!(connectivity.nets[netIndex].isGround && (returnsUnseen || groundsByNet.size > 1));
		if (!closed) for (const key of anchors) exits.add(key);

		// The segments that can carry current: not the ones that close a loop of
		// wire, nor the ones with nothing to give it beyond them.
		const total = [...injections.values()].reduce((n, list) => n + list.length, 0);
		const beyond = new Map<string, number>();
		const carrying = new Set<string>();
		for (const step of steps) {
			const count = (beyond.get(step.point) ?? 0) + (injections.get(step.point)?.length ?? 0);
			if (!step.segmentId || !step.parent) continue;
			beyond.set(step.parent, (beyond.get(step.parent) ?? 0) + count);
			if (count > 0 && !(closed && count === total)) carrying.add(step.segmentId);
		}
		for (const { id, a, b } of segments) {
			if (!carrying.has(id)) continue;
			wirePaths.push({
				key: id,
				ax: a.x,
				ay: a.y,
				bx: b.x,
				by: b.y,
				from: pointKey(a.x, a.y),
				to: pointKey(b.x, b.y),
				wire: id,
				terms: null
			});
		}
	}

	// Where two legs meet alone and nothing else feeds the point, they are one
	// path — if what the pin gives is what the leg through the part carries. A
	// transistor's far terminal gives its own current, which is the near one's
	// and the base's or gate's together, so it starts a run of its own, in line
	// with the near one's for as long as the two agree.
	const runs = buildRuns([...wirePaths, ...partPaths], (point, a, b) => {
		// Nor across an output: what it gives may be known to nobody.
		if (exits.has(point) || drivers.has(point)) return false;
		const net = connectivity.netOfPoint.get(point);
		const here = net === undefined ? undefined : injectionsByNet.get(net)?.get(point);
		if (!here) return true;
		return here.every((injection) =>
			[a, b].some((leg) => {
				const ends = legPins.get(leg);
				const pin = ends && (leg.from === point ? ends[0] : ends[1]);
				return pin === injection.owner;
			})
		) && [a, b].every((leg) => {
			const ends = legPins.get(leg);
			if (!ends) return true;
			const into = leg.from === point;
			const given = here.filter((injection) => injection.owner === (into ? ends[0] : ends[1]));
			return given.length === 0 || sameSeries(given, leg.terms!, into ? -1 : 1);
		});
	});

	const levels = { low: family.v_low, high: family.v_high };
	const netLevels = new Map([...names].flatMap(([index, entry]) => (entry.levels ? [[index, entry.levels] as const] : [])));
	const highest = Math.max(levels.high, ...[...netLevels.values()].map((own) => own.high));
	const context: FlowContext = {
		run,
		plans,
		netSignal,
		netLogic,
		logicLevels: levels,
		netLevels,
		instanceElement,
		segmentElement,
		instanceFlow,
		runs,
		// A circuit with no analog side at all would otherwise scale its colours to
		// a range of ±1 V and paint every logic high the same saturated end of it.
		voltageRange: netLogic.size > 0 ? { lo: Math.min(0, levels.low), hi: highest } : { lo: 0, hi: 0 },
		currentScale: 1
	};
	rescale(context, run, 0, run.time.length - 1);
	return context;
}

/**
 * Fit the colour ramp and the animation speed to a stretch of the run.
 *
 * Called every frame with whatever is on screen, because a run that is still
 * going has no final answer to scale against — and because the interesting
 * currents move by orders of magnitude as a circuit switches.
 */
export function rescale(context: FlowContext, run: TransientRun, from: number, to: number): void {
	const lo = Math.max(Math.min(from, to), 0);
	const hi = Math.min(Math.max(from, to), run.time.length - 1);
	if (hi < lo) return;

	// Voltage: the range only ever grows. Colours that re-scaled every frame
	// would have a steady rail changing colour because something else spiked.
	const time = run.time;
	let low = context.voltageRange.lo;
	let high = context.voltageRange.hi;
	const take = (from: number, to: number) => {
		for (let i = 0; i < run.nodeCount; i++) {
			const samples = run.signalsByIndex[i];
			// A motor's speed is hundreds of volts to the engine, and would fade every colour.
			if (!samples || isSpeed(run.unknownNames[i])) continue;
			for (let k = from; k <= to; k++) {
				const v = samples[k];
				if (v < low) low = v;
				if (v > high) high = v;
			}
		}
	};
	const seen = context.voltageSeen;
	if (!seen || time[hi] < seen.from || time[lo] > seen.to) {
		take(lo, hi);
		context.voltageSeen = { from: time[lo], to: time[hi] };
	} else {
		// Only the ends of the window that stick out past what has been seen.
		if (time[lo] < seen.from) take(lo, sampleIndexAt(time, seen.from));
		if (time[hi] > seen.to) take(sampleIndexAt(time, seen.to), hi);
		context.voltageSeen = {
			from: Math.min(seen.from, time[lo]),
			to: Math.max(seen.to, time[hi])
		};
	}
	context.voltageRange = high - low < 1e-9 ? { lo: -1, hi: 1 } : { lo: low, hi: high };

	// Current: one figure per part — the mean of its magnitude over the window —
	// and then a high percentile across the parts.
	//
	// Averaged, not sampled at its peak, and that distinction is the whole
	// difference between a drawing that flows and one that flashes. A switching
	// circuit spends a thousandth of its time conducting: scaled to the peak of
	// the burst, everything the circuit does for the rest of the time normalises
	// to a thousandth of full speed, which is a stationary dot. Scaled to what
	// the part carries on average, a wire moves at a rate that means something —
	// how much charge is really going past — and the burst is a lurch on top.
	// Weighted by time, not by sample. The step controller crowds its samples
	// into the microsecond where something happens and takes one long step across
	// the fifty microseconds where nothing does, so counting samples equally
	// reports the burst as though the circuit were doing it all the time — which
	// put the reference three hundred times above what the wire really carries,
	// and left every dot on the drawing standing still.
	const stride = Math.max(1, Math.floor((hi - lo + 1) / SCALE_ROWS));
	const averages: number[] = [];
	for (const [element, series] of run.currents.entries()) {
		if (MECHANICAL.test(run.elementNames?.[element] ?? '')) continue;
		let charge = 0;
		let elapsed = 0;
		for (let k = lo; k + stride <= hi; k += stride) {
			const magnitude = Math.abs(series[k]);
			if (!Number.isFinite(magnitude)) continue;
			const width = time[k + stride] - time[k];
			charge += magnitude * width;
			elapsed += width;
		}
		// A part that carries nothing does not get a vote. Eleven supply terminals
		// feeding chips sit at the picoamp of gmin, and five resistors on lamps that
		// are off sit at nothing at all; against the one lamp that was lit, the
		// ninetieth percentile landed on a picoamp, and every dot on the drawing
		// was owed a billion spacings of travel.
		if (elapsed > 0 && charge / elapsed >= CURRENT_FLOOR) averages.push(charge / elapsed);
	}
	if (averages.length === 0) {
		context.currentScale = 1;
		return;
	}
	averages.sort((a, b) => a - b);
	context.currentScale = averages[Math.floor((averages.length - 1) * SCALE_PERCENTILE)];
}

/** Parts whose name joins wires that do not touch: a net can be several runs of wire. */
const NAMED = new Set(['label', 'supply']);

/** Parts that only mark or measure a net. */
const NO_CURRENT = new Set(['ground', 'label', 'supply', 'probe', 'port']);

/**
 * Breadth-first spanning trees of one net's wires, returned leaves-first.
 *
 * A net is one run of wire, or several joined by names. Each run gets its
 * own tree, rooted at a ground pin where it has one: ground is where any
 * imbalance belongs, since it is the return path the rest of the circuit is
 * measured against. Failing that at a label or supply, since the current a
 * run takes from its namesakes arrives there.
 */
function planNet(
	segments: NetSegment[],
	injections: Map<string, Injection[]>,
	/** Where to start a tree, best first: grounds, names, drivers. */
	anchors: readonly string[]
): PlanStep[] {
	const adjacency = new Map<string, Array<{ to: string; segmentId: string; forward: boolean }>>();
	const link = (from: string, to: string, segmentId: string, forward: boolean) => {
		const list = adjacency.get(from);
		const edge = { to, segmentId, forward };
		if (list) list.push(edge);
		else adjacency.set(from, [edge]);
	};

	for (const segment of segments) {
		const a = pointKey(segment.a.x, segment.a.y);
		const b = pointKey(segment.b.x, segment.b.y);
		if (a === b) continue;
		link(a, b, segment.id, true);
		link(b, a, segment.id, false);
	}
	if (adjacency.size === 0) return [];

	const order: PlanStep[] = [];
	const seen = new Set<string>();
	const roots = [...anchors.filter((key) => adjacency.has(key)), ...adjacency.keys()];
	for (const root of roots) {
		if (seen.has(root)) continue;
		seen.add(root);
		const queue: PlanStep[] = [{ point: root, parent: null, segmentId: null, reversed: false }];
		for (let next = 0; next < queue.length; next++) {
			const step = queue[next];
			order.push(step);
			for (const edge of adjacency.get(step.point) ?? []) {
				if (seen.has(edge.to)) continue;
				seen.add(edge.to);
				// `forward` means the wire runs step.point -> edge.to. Current flowing
				// from the child up to the parent therefore runs against it.
				queue.push({
					point: edge.to,
					parent: step.point,
					segmentId: edge.segmentId,
					reversed: edge.forward
				});
			}
		}
	}

	// Any point that only carries injections still needs to exist in the plan.
	for (const key of injections.keys()) {
		if (!seen.has(key) && adjacency.has(key)) {
			order.push({ point: key, parent: null, segmentId: null, reversed: false });
		}
	}

	return order.reverse();
}

/** Rows sampled when working out the current scale. */
const SCALE_ROWS = 512;

/**
 * Where among the parts the animation's full speed sits.
 *
 * Not the busiest one. A tenth of the circuit being drawn faster than full speed
 * is a far smaller lie than nine tenths of it being drawn as carrying nothing.
 */
const SCALE_PERCENTILE = 0.9;

/** Index of the sample at or just before `time`. Binary search on a sorted axis. */
export function sampleIndexAt(times: ArrayLike<number>, time: number): number {
	let lo = 0;
	let hi = times.length - 1;
	if (hi < 0) return 0;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (times[mid] <= time) lo = mid;
		else hi = mid - 1;
	}
	return lo;
}

/**
 * Evaluate what to draw for one frame.
 *
 * `since` is where the previous frame left off. Currents come back as the *mean*
 * over that interval rather than as the sample at its end, and that is the whole
 * difference between a flow and a flicker.
 *
 * A frame covers a stretch of simulated time — a couple of microseconds at an
 * ordinary timebase — and a switching circuit does its conducting in bursts far
 * shorter than that. Reading one instant per frame, the drawing missed almost
 * every burst and caught the occasional one whole: over a hundred and fifty
 * frames of a CMOS inverter, two of them showed any current at all and the rest
 * showed a dead circuit. The mean cannot miss anything: it is the charge that
 * moved, divided by the time it took, so a burst always contributes exactly
 * what it carried and the dots advance by the charge that went past them.
 *
 * Voltages stay instantaneous. A voltage is a level, not a flow, and averaging
 * it would only blur an edge that the scope beside it draws sharp.
 *
 * What the mean must never be taken across is a change to the circuit itself.
 * Averaging over one of those mixes two different circuits into a reading that
 * belongs to neither: flip an input of the half adder and the frame the playhead
 * crosses the transition on came back with a share of the old current in one
 * branch and a share of the new one in another — both lamps at half brightness,
 * a state the engine never solved. On a live run that frame is held for about a
 * second, because the playhead advances in steps far longer than a frame, so it
 * reads as the drawing being wrong rather than as a blur. The caller passes
 * `since === index` over such a frame, and gets the instant.
 */
export function sampleFlow(
	context: FlowContext,
	run: TransientRun,
	index: number,
	since = index
): FlowFrame {
	const last = Math.max(run.time.length - 1, 0);
	const at = Math.min(Math.max(index, 0), last);
	const from = latestChangeAt(run, Math.min(Math.max(since, 0), at), at);
	const span = (run.time[at] ?? 0) - (run.time[from] ?? 0);

	const currentOf = (element: number) => {
		const series = run.currents[element];
		if (!series) return 0;
		if (from >= at || span <= 0) return series[at] ?? 0;
		// Trapezoidal, on the solver's own grid: the samples are not evenly
		// spaced, and the gap around a burst is exactly where the step control
		// puts its shortest steps. Every current is the value at its sample, a
		// capacitor's too, so parts in series are integrated alike and add up.
		let charge = 0;
		for (let k = from; k < at; k++) {
			charge += 0.5 * ((series[k] ?? 0) + (series[k + 1] ?? 0)) * (run.time[k + 1] - run.time[k]);
		}
		return charge / span;
	};

	const netVoltage = new Map<number, number>();
	for (const [net, signal] of context.netSignal) {
		netVoltage.set(net, signal < 0 ? 0 : (run.signalsByIndex[signal]?.[at] ?? 0));
	}

	// The digital side, in volts. The events carry the instant they happened at
	// rather than a sample index — the digital domain does not step on the
	// solver's grid — so this is a search by time, not a lookup.
	const netUndriven = new Set<number>();
	const now = run.time[at] ?? 0;
	for (const [net, index] of context.netLogic) {
		// From the run handed over for this frame, not from the one the context was
		// built against: on a live run those are different objects, and the older one
		// stopped at the seed transition.
		// Inside a burst the net is switching faster than a frame can show, and
		// is drawn as neither level: what the eye would see of it.
		const busy = (run.bursts?.[index] ?? []).some((b) => b.from <= now && now <= b.to);
		const state = busy ? 'unknown' : levelAt(run.digital[index] ?? [], now);
		if (state === 'high') netVoltage.set(net, (context.netLevels.get(net) ?? context.logicLevels).high);
		else if (state === 'low') netVoltage.set(net, (context.netLevels.get(net) ?? context.logicLevels).low);
		else netUndriven.add(net);
	}

	const instanceCurrent = new Map<string, number>();
	for (const [id, element] of context.instanceElement) {
		instanceCurrent.set(id, currentOf(element));
	}

	const segmentCurrent = new Map<string, number>();
	for (const [key, element] of context.segmentElement) {
		segmentCurrent.set(key, currentOf(element));
	}

	const wireCurrent = new Map<string, number>();
	for (const plan of context.plans) {
		// Running total flowing up from each point toward the root.
		const accumulated = new Map<string, number>();
		for (const step of plan.steps) {
			let total = accumulated.get(step.point) ?? 0;
			for (const injection of plan.injections.get(step.point) ?? []) {
				total += injection.sign * currentOf(injection.element);
			}
			if (step.segmentId && step.parent) {
				wireCurrent.set(step.segmentId, step.reversed ? -total : total);
				accumulated.set(step.parent, (accumulated.get(step.parent) ?? 0) + total);
			}
		}
	}

	const runCurrent = new Map<string, number>();
	for (const path of context.runs) {
		const { leg, flip } = path.pieces[path.source];
		let value = 0;
		if (leg.terms) for (const [element, sign] of leg.terms) value += sign * currentOf(element);
		else value = wireCurrent.get(leg.wire!) ?? 0;
		runCurrent.set(path.key, flip ? -value : value);
	}

	return { netVoltage, netUndriven, wireCurrent, instanceCurrent, segmentCurrent, runCurrent };
}

/**
 * Where the circuit now on screen began, within a frame's span.
 *
 * The mean over a whole span is what keeps a burst shorter than a frame visible,
 * but taken across a change of state it mixes two different circuits into a
 * reading that belongs to neither. Flip an input of the half adder and the frame
 * the playhead crosses the transition on came back with a share of the old
 * current in one branch and a share of the new one in another — both lamps at
 * half brightness, a state the engine never solved, held for about a second
 * because a live run advances the playhead in steps far longer than a frame.
 *
 * The last digital transition inside the span is that boundary, so the mean is
 * taken from there rather than from where the previous frame ended. It is not a
 * threshold on the current itself, which would have to guess: a burst and a
 * change of level look alike in a single number, and only the event says which
 * it was. The switching burst of a CMOS inverter still counts in full, because
 * it happens *after* its transition, not before it.
 *
 * Detecting the operation instead is not enough, and that was the first attempt:
 * a gate takes its propagation delay to answer, so the electrical change lands
 * frames after the toggle the playhead has already crossed.
 */
function latestChangeAt(run: TransientRun, from: number, at: number): number {
	if (from >= at) return from;
	const lower = run.time[from] ?? 0;
	const upper = run.time[at] ?? 0;
	let latest = lower;
	for (const transitions of run.digital) {
		if (!transitions) continue;
		for (let k = transitions.length - 1; k >= 0; k--) {
			const time = transitions[k].time;
			if (time <= latest) break;
			if (time <= upper) {
				latest = time;
				break;
			}
		}
	}
	return latest > lower ? Math.min(sampleIndexAt(run.time, latest), at) : from;
}

