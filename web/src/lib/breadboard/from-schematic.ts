/**
 * A breadboard made from a schematic: the other way from `schematic.ts`.
 *
 * What each thing in a drawing becomes (`translate`):
 *
 * - ground symbols, net labels, probes and blocks' ports: connections;
 * - a block: the parts inside it;
 * - a supply at 5 V or 3.3 V beside an Arduino: the board's own pin;
 * - any other supply, and a steady voltage source: a battery;
 * - a voltage source with a waveform: the signal generator, where it can give
 *   that signal exactly;
 * - a logic clock: the generator too, as a square wave between the two levels;
 * - a logic toggle: a changeover switch between the supply and 0 V;
 * - gates, inverters, buffers and flip-flops: units of 74 and 4000 series
 *   chips, several to a package, powered and with the spare inputs tied off;
 * - everything else: itself.
 *
 * What has then no footprint and no place beside the board is named, and there
 * is no board. A kind goes across on its own once it has one or the other.
 * `place.ts` finds the holes.
 *
 * The board is checked against the drawing before anybody sees it
 * (`boardMismatch`): the same parts with the same values, the same pins on the
 * same nets, and the same of them on 0 V. One that fails is refused.
 */

// Gates are swapped for the chips they come in, which takes the chips' table.
import '../schematic/every-board';
import { later, listed, sentences } from '../i18n';
import { unfoldBlocks } from '../schematic/blocks';
import { negativeSupply, positiveSupply } from '../schematic/chip-kinds';
import { REFERENCE_LEADS, SUPPLY_AMPS, SUPPLY_KIND, SUPPLY_LEGS, SUPPLY_VOLTS } from '../schematic/instruments';
import {
	blockOf,
	chipOf,
	CHIP_PREFIX,
	defaultParams,
	definitionFor,
	gateInputCount,
	gatePins,
	isGroundName,
	netNameOf,
	nextName,
	pinPosition,
	type Instance,
	type PinDef,
	type Schematic
} from '../schematic/model';
import { asDrawing } from '../schematic/chip-family';
import { DEFAULT_FAMILY, logicFamily } from '../schematic/logic';
import { buildConnectivity, mapProbePins, pinKey, probePin, type Connectivity } from '../schematic/nets';
import { PITCH, STRIPS, stripOf } from './board';
import { segmentDistance } from './edit';
import { CONNECTIONS } from './convertible';
import { footprintFor } from './footprints';
import { LOWERED_GROUND, NO_SUPPLY, lowerBreadboard, referenceSources, type Breadboard, type LegEnd } from './lower';
import { holderShape, lookOf } from './modules';
import { endPoint, layTable } from './table';
import { MAX_BOARDS, drain, layOut, type Placing } from './place';
import { partOver } from './room';

export interface BuiltBoard {
	/** The document's drawing as a board has it: the parts alone, no wires. */
	schematic: Schematic;
	breadboard: Breadboard;
	/** The probes of the drawing, on pins of the board's parts. */
	probes: string[];
	/** Names that are another's now, by the old one: a supply that is a battery. */
	renamed: Map<string, string>;
	/** What is not the part it was in the drawing, said in sentences (`later`). */
	changes: string[];
	/** The logic family it was made for, whose levels a clock's generator gives. */
	logic: string;
}

export type Conversion = BuiltBoard | { refused: string };

/** A bug in this file or in `place.ts`; a wrong board is never shown. */
export const BOARD_DIFFERS = later('Cannot make a breadboard of this circuit: the result does not match the schematic.');

/** The nets of 0 V and of the chips' supply, whatever the drawing calls them. */
const ZERO = '0V';
const VCC = 'vcc';

// ---- what a gate is ----------------------------------------------------------

/** The chip with gates of each kind, by the number of inputs of one. */
const GATE_CHIPS: Readonly<Record<string, Readonly<Record<number, string>>>> = {
	and: { 2: '7408', 3: '7411', 4: '7421' },
	nand: { 2: '7400', 3: '7410', 4: '7420', 8: '7430' },
	or: { 2: '7432' },
	nor: { 2: '7402', 3: '7427', 4: '4002' },
	xor: { 2: '7486' },
	// The 4077 and not the 74266, whose outputs are open on the real part.
	xnor: { 2: '4077' }
};

/** How a gate with more inputs than any chip has is built: a chain of these, and its own kind last. */
const CHAIN: Readonly<Record<string, string>> = { and: 'and', nand: 'and', or: 'or', nor: 'or', xor: 'xor', xnor: 'xor' };

interface Package {
	units: number;
	/** The inputs of a unit, and the level a spare one is tied to. */
	inputs: Readonly<Record<string, 0 | 1>>;
}

const low = (names: string): Record<string, 0> => Object.fromEntries([...names].map((n) => [n, 0]));

const PACKAGES: Readonly<Record<string, Package>> = {
	'7400': { units: 4, inputs: low('AB') },
	'7402': { units: 4, inputs: low('AB') },
	'7408': { units: 4, inputs: low('AB') },
	'7432': { units: 4, inputs: low('AB') },
	'7486': { units: 4, inputs: low('AB') },
	'4077': { units: 4, inputs: low('AB') },
	'7410': { units: 3, inputs: low('ABC') },
	'7411': { units: 3, inputs: low('ABC') },
	'7427': { units: 3, inputs: low('ABC') },
	'7420': { units: 2, inputs: low('ABCD') },
	'7421': { units: 2, inputs: low('ABCD') },
	'4002': { units: 2, inputs: low('ABCD') },
	'7430': { units: 1, inputs: low('ABCDEFGH') },
	'7404': { units: 6, inputs: low('A') },
	'4050': { units: 6, inputs: low('A') },
	'74126': { units: 4, inputs: { A: 0, OE: 0 } },
	// Preset and clear are low to act: a flip-flop not to be set or cleared has both high.
	'7474': { units: 2, inputs: { D: 0, CLK: 0, CLR: 1, PRE: 1 } }
};

/** One unit of a package: what is on each of its legs, and which pin of the gate it stands for. */
interface Unit {
	chip: string;
	gate: Instance;
	legs: Array<{ leg: string; net: string; pin?: string }>;
}

/** The units that do what a gate does, its inputs and its output on the gate's nets. */
function unitsOf(gate: Instance, netAt: (pin: string) => string, fresh: () => string): Unit[] {
	const unit = (chip: string, legs: Unit['legs']): Unit => ({ chip, gate, legs });
	const from = (leg: string, pin: string): Unit['legs'][number] => ({ leg, net: netAt(pin), pin });
	switch (gate.kind) {
		case 'not':
			return [unit('7404', [from('A', 'a'), from('Y', 'y')])];
		case 'buffer':
			return [unit('4050', [from('A', 'a'), from('Y', 'y')])];
		case 'tristate':
			return [unit('74126', [from('A', 'a'), from('OE', 'en'), from('Y', 'y')])];
		case 'dff':
			return [unit('7474', [from('D', 'd'), from('CLK', 'clk'), from('Q', 'q'), from('QN', 'qn')])];
	}
	const chips = GATE_CHIPS[gate.kind];
	const inputs = gatePins(gateInputCount(gate.params))
		.map((p) => p.name)
		.filter((name) => name !== 'y');
	const size = Object.keys(chips)
		.map(Number)
		.find((n) => n >= inputs.length);
	if (size !== undefined) {
		const chip = chips[size];
		// A wider gate than asked, only a NAND here: its other inputs are high, which changes nothing.
		const legs = Object.keys(PACKAGES[chip].inputs).map((leg, i) => (i < inputs.length ? from(leg, inputs[i]) : { leg, net: VCC }));
		return [unit(chip, [...legs, from('Y', 'y')])];
	}
	const units: Unit[] = [];
	const chain = GATE_CHIPS[CHAIN[gate.kind]][2];
	let so = from('A', inputs[0]);
	for (let i = 1; i < inputs.length - 1; i++) {
		const net = fresh();
		units.push(unit(chain, [so, from('B', inputs[i]), { leg: 'Y', net }]));
		so = { leg: 'A', net };
	}
	units.push(unit(chips[2], [so, from('B', inputs[inputs.length - 1]), from('Y', 'y')]));
	return units;
}

const isGate = (kind: string) => kind in GATE_CHIPS || kind === 'not' || kind === 'buffer' || kind === 'tristate' || kind === 'dff';

// ---- the translation ---------------------------------------------------------

/** The drawing with its blocks opened out: the same circuit, on one sheet. */
function flatten(schematic: Schematic) {
	const unfolded = unfoldBlocks(schematic);
	const id = (old: string) => old.replaceAll('/', '_');
	const flat: Schematic = { ...unfolded.schematic, instances: unfolded.schematic.instances.map((i) => ({ ...i, id: id(i.id) })) };
	// Found before the ids lose their `/`: it is what keeps a block's labels to itself.
	const found = buildConnectivity(unfolded.schematic, unfolded.ties);
	const byId = new Map(flat.instances.map((i) => [i.id, i]));
	const netOfPin = new Map<string, number>();
	for (const part of unfolded.schematic.instances) {
		for (const { name } of definitionFor(part).pins) {
			const net = found.netOfPin.get(pinKey(part.id, name));
			if (net !== undefined) netOfPin.set(pinKey(id(part.id), name), net);
		}
	}
	const connectivity: Connectivity = {
		...found,
		netOfPin,
		nets: found.nets.map((net) => ({ ...net, pins: net.pins.map((ref) => ({ ...ref, instance: byId.get(id(ref.instance.id))! })) }))
	};
	return {
		drawing: flat,
		connectivity,
		cycles: unfolded.cycles,
		/** A probe of the drawing, on the sheet. */
		handle: (probe: string) => mapProbePins(probe, (part, pin) => probePin(id(part), pin))
	};
}

type Flat = ReturnType<typeof flatten>;

/** Whether an instance of a flat drawing is a part: not a symbol of connections, nor the box of a block. */
const isPart = (schematic: Schematic, instance: Instance) =>
	!CONNECTIONS.has(instance.kind) && blockOf(schematic, instance.kind) === null;

interface Translation {
	/** The parts of the board, in the drawing's order, and the chips after them. */
	instances: Instance[];
	/** The net each of their pins has to be on, by `pinKey`. */
	nets: Map<string, string>;
	/** Where each pin of the drawing that has a pin on the board went, by `pinKey`. */
	pins: Map<string, { part: string; pin: string }>;
	/** The net of each supply symbol that is a board's pin now, by `pinKey`. */
	absorbed: Map<string, string>;
	/** The supply nets, the one for the red rail first. */
	supplies: string[];
	renamed: Map<string, string>;
	changes: string[];
	/** The gates each chip holds, by the chip's id. */
	held: Map<string, string[]>;
	/** Whether something on the board can be the drawing's 0 V. */
	grounded: boolean;
}

const volts = (part: Instance) => Number(part.kind === 'supply' ? (part.params.voltage ?? 5) : (part.params.value ?? 0));

/**
 * The voltages a battery has: cells and stacks of them, and the 5 V of a USB
 * pack. Another is a bench supply's.
 */
const BATTERY_VOLTS: ReadonlySet<number> = new Set([1.5, 3, 4.5, 5, 6, 9, 12]);

/** A generator set to give what a voltage source does, or null when it cannot exactly. */
function generatorFor(source: Instance, othersSweep: boolean): Record<string, number | string> | null {
	const number = (key: string, fallback: number) => Number(source.params[key] ?? fallback);
	const waveform = String(source.params.waveform ?? 'dc');
	const [value, offset, ac] = [number('value', 0), number('offset', 0), number('ac', 0)];
	// A generator always drives a sweep, with 1 V: a source that does not is one only where no other does.
	if (ac !== 1 && (ac !== 0 || othersSweep)) return null;
	const set = { ...defaultParams('generator'), frequency: number('frequency', 1000), load: 'hiz' };
	// It goes no slower than a microhertz.
	if (waveform !== 'dc' && !(set.frequency >= 1e-6)) return null;
	if (waveform === 'dc') return Math.abs(value) <= 10 ? { ...set, waveform: 'sine', amplitude: 0, offset: value } : null;
	if (waveform === 'sine') {
		if (value < 0 || number('phase', 0) % 360 !== 0 || Math.abs(offset) + value > 10) return null;
		return { ...set, waveform: 'sine', amplitude: 2 * value, offset };
	}
	// A pulse goes from the offset to the offset and the amplitude: a square about their middle.
	if (value <= 0 || offset < -10 || offset + value > 10) return null;
	const duty = Math.min(Math.max(number('duty', 0.5), 0.01), 0.99);
	return { ...set, waveform: 'square', amplitude: value, offset: offset + value / 2, duty };
}

/** A generator set to give the levels a logic clock does, or null when it cannot. */
function generatorForClock(clock: Instance, logic: string): Record<string, number | string> | null {
	const frequency = Number(clock.params.frequency ?? 1e6);
	const duty = Number(clock.params.duty ?? 0.5);
	// As low as a microhertz, and between 1 % and 99 % high.
	if (!(frequency >= 1e-6) || !(duty >= 0.01 && duty <= 0.99)) return null;
	const { v_low, v_high } = logicFamily(logic);
	const levels = { amplitude: v_high - v_low, offset: (v_high + v_low) / 2 };
	// A clock starts low and first rises when its low time is over.
	const delay = (1 - duty) / frequency;
	return { ...defaultParams('generator'), waveform: 'square', frequency, duty, ...levels, delay, load: 'hiz' };
}

/** What the parts of a flat drawing are on a board, and which of their pins have to be joined. */
function translate({ drawing, connectivity }: Flat, logic: string): Translation {
	const parts = drawing.instances.filter((part) => isPart(drawing, part));
	// Nets that are one on the board though two in the drawing.
	const same = new Map<string, string>();
	const find = (net: string): string => {
		while (same.has(net)) net = same.get(net)!;
		return net;
	};
	const netOf = (part: Instance, pin: string): string => {
		const index = connectivity.netOfPin.get(pinKey(part.id, pin))!;
		return find(connectivity.nets[index].isGround ? ZERO : `net${index}`);
	};

	// An Arduino holds 5 V and 3.3 V: a supply of one of those is its pin.
	const rails = new Map<number, string>();
	for (const board of parts) {
		for (const [pin, held] of Object.entries(chipOf(board.kind)?.power?.rails ?? {})) {
			if (!rails.has(held)) rails.set(held, netOf(board, pin));
		}
	}
	const merged = new Set<string>();
	for (const part of parts) {
		if (part.kind !== 'supply') continue;
		// One of 0 V is more of the 0 V: there is no part to stand for it.
		const zero = volts(part) === 0;
		const rail = zero ? ZERO : rails.get(volts(part));
		if (rail === undefined) continue;
		const net = netOf(part, 'v');
		// A supply on 0 V or on another of the pins, or one for a pin that is
		// itself on 0 V, is a short or a fight: it stays one, as a battery.
		const held = [...rails.values()].map(find);
		if (!zero && (net === ZERO || find(rail) === ZERO)) continue;
		if (net !== find(rail) && held.includes(net)) continue;
		merged.add(part.id);
		if (net !== find(rail)) same.set(net, find(rail));
	}

	const absorbed = new Map([...merged].map((id) => [pinKey(id, 'v'), netOf(parts.find((p) => p.id === id)!, 'v')]));

	const instances: Instance[] = [];
	const nets = new Map<string, string>();
	const pins: Translation['pins'] = new Map();
	const renamed = new Map<string, string>();
	const generators: string[] = [];
	const put = (from: Instance, pin: string, to: Instance, as: string, net: string) => {
		nets.set(pinKey(to.id, as), net);
		pins.set(pinKey(from.id, pin), { part: to.id, pin: as });
	};
	/** A part that is another kind of part, under the same id and name. */
	const become = (part: Instance, kind: string, params: Instance['params']): Instance => {
		const other: Instance = { ...part, kind, params };
		delete other.labels;
		return other;
	};

	const sweeps = (part: Instance) =>
		part.kind === 'generator' || ((part.kind === 'vsource' || part.kind === 'isource') && Number(part.params.ac ?? 0) > 0);
	/** The sources another part reads the current of, which have to stay sources that report one. */
	const read = new Set(parts.map((p) => String(p.params.control ?? '')).filter(Boolean));
	const batteries = new Map<string, Instance>();
	const sources = new Set<string>();
	/** The batteries made here, by the names in the drawing each one stands for. */
	const made = new Map<Instance, string[]>();
	const units: Unit[] = [];
	/** The changeover switches that were logic toggles. */
	const levers: Instance[] = [];
	let internal = 0;

	for (const part of parts) {
		if (isGate(part.kind)) {
			units.push(...unitsOf(part, (pin) => netOf(part, pin), () => `inside${internal++}`));
			continue;
		}
		if (part.kind === 'supply') {
			if (merged.has(part.id)) continue;
			const plus = netOf(part, 'v');
			const value = volts(part);
			if (value !== 0) {
				// Every symbol of one rail is the one battery.
				const key = `${plus} ${value}`;
				let battery = batteries.get(key);
				if (!battery) {
					battery = become(part, 'battery', { ...defaultParams('battery'), voltage: Math.abs(value) });
					battery.name = nextName([...drawing.instances, ...instances], 'battery');
					batteries.set(key, battery);
					instances.push(battery);
					sources.add(value > 0 ? plus : ZERO);
					renamed.set(part.name, battery.name);
					made.set(battery, []);
				}
				made.get(battery)!.push(part.name);
				const [high, other] = value > 0 ? ['plus', 'minus'] : ['minus', 'plus'];
				put(part, 'v', battery, high, plus);
				nets.set(pinKey(battery.id, other), ZERO);
				continue;
			}
		}
		if (part.kind === 'vsource') {
			const value = volts(part);
			const steady = String(part.params.waveform ?? 'dc') === 'dc' && Number(part.params.ac ?? 0) === 0;
			// A battery has no 0 V setting, and a battery reports its current as a source does.
			if (steady && value !== 0) {
				const battery = become(part, 'battery', { ...defaultParams('battery'), voltage: Math.abs(value) });
				instances.push(battery);
				made.set(battery, [part.name]);
				// A negative one is a battery the other way round.
				const [plus, minus] = value > 0 ? ['plus', 'minus'] : ['minus', 'plus'];
				put(part, 'plus', battery, plus, netOf(part, 'plus'));
				put(part, 'minus', battery, minus, netOf(part, 'minus'));
				sources.add(nets.get(pinKey(battery.id, 'plus'))!);
				continue;
			}
			const generator =
				steady || read.has(part.name) ? null : generatorFor(part, parts.some((p) => p !== part && sweeps(p)));
			if (generator) {
				const other = become(part, 'generator', generator);
				instances.push(other);
				put(part, 'plus', other, 'OUT', netOf(part, 'plus'));
				put(part, 'minus', other, 'GND', netOf(part, 'minus'));
				generators.push(part.name);
				continue;
			}
		}
		// Its two throws are on the rails: the level it starts at is the throw it starts on.
		if (part.kind === 'toggle') {
			const start = part.params.state === 'high' ? 'closed' : 'open';
			const lever = become(part, 'spdt', { ...defaultParams('spdt'), start });
			instances.push(lever);
			put(part, 'y', lever, 'com', netOf(part, 'y'));
			levers.push(lever);
			continue;
		}
		// The generator drives a sweep of its own: not beside a source that is swept.
		const square = part.kind === 'clock' && !parts.some(sweeps) ? generatorForClock(part, logic) : null;
		if (square) {
			const other = become(part, 'generator', square);
			instances.push(other);
			put(part, 'out', other, 'OUT', netOf(part, 'out'));
			nets.set(pinKey(other.id, 'GND'), ZERO);
			generators.push(part.name);
			continue;
		}
		instances.push(part);
		for (const { name } of definitionFor(part).pins) put(part, name, part, name, netOf(part, name));
		if (part.kind === 'battery') sources.add(netOf(part, 'plus'));
	}

	// ---- the chips the gates are in
	const held = new Map<string, string[]>();
	const chips: Array<{ chip: Instance; id: string; units: Unit[] }> = [];
	const ordered = units
		.map((unit, i) => ({ unit, i }))
		.sort((a, b) => a.unit.gate.x - b.unit.gate.x || a.unit.gate.y - b.unit.gate.y || a.i - b.i)
		.map(({ unit }) => unit);
	for (const id of new Set(ordered.map((u) => u.chip))) {
		const all = ordered.filter((u) => u.chip === id);
		const { units: size } = PACKAGES[id];
		for (let i = 0; i < all.length; i += size) {
			const inside = all.slice(i, i + size);
			const { gate } = inside[0];
			const kind = CHIP_PREFIX + id;
			const chip: Instance = {
				...gate,
				id: `${gate.id}-${id}-${i / size}`,
				kind,
				name: nextName([...instances, ...chips.map((c) => c.chip)], kind),
				rotation: 0,
				// The gate symbols it takes in read with the drawing's family, and so does it.
				params: asDrawing(defaultParams(kind))
			};
			delete chip.labels;
			chips.push({ chip, id, units: inside });
		}
	}

	// ---- and what they and the switches run from
	const first = chips[0]?.chip ?? levers[0];
	if (first) {
		const five = instances.find(
			(p) => p.kind === 'battery' && Number(p.params.voltage) === 5 && nets.get(pinKey(p.id, 'minus')) === ZERO
		);
		let supply = rails.get(5) ?? (five && nets.get(pinKey(five.id, 'plus'))) ?? rails.get(3.3);
		if (supply === undefined) {
			const battery: Instance = {
				...first,
				id: `${first.id}-supply`,
				kind: 'battery',
				name: nextName([...drawing.instances, ...instances], 'battery'),
				x: Math.min(...parts.map((p) => p.x)) - 1,
				params: { ...defaultParams('battery'), voltage: 5 }
			};
			instances.push(battery);
			made.set(battery, []);
			nets.set(pinKey(battery.id, 'plus'), VCC);
			nets.set(pinKey(battery.id, 'minus'), ZERO);
			supply = VCC;
		}
		supply = find(supply);
		sources.add(supply);
		for (const lever of levers) {
			nets.set(pinKey(lever.id, 'no'), supply);
			nets.set(pinKey(lever.id, 'nc'), ZERO);
		}
		for (const { chip, id, units: inside } of chips) {
			instances.push(chip);
			const def = chipOf(chip.kind)!;
			const { units: size, inputs } = PACKAGES[id];
			const set = (pin: string, net: string) => nets.set(pinKey(chip.id, pin), net === VCC ? supply : net);
			set(positiveSupply(def)!, supply);
			set(negativeSupply(def)!, ZERO);
			for (let n = 0; n < size; n++) {
				const unit: Unit | undefined = inside[n];
				const pinName = (leg: string) => (size === 1 ? leg : `${n + 1}${leg}`);
				for (const { leg, net, pin } of unit?.legs ?? []) {
					set(pinName(leg), net);
					if (pin) pins.set(pinKey(unit!.gate.id, pin), { part: chip.id, pin: pinName(leg) });
				}
				for (const [leg, idle] of Object.entries(inputs)) {
					if (!nets.has(pinKey(chip.id, pinName(leg)))) set(pinName(leg), idle ? supply : ZERO);
				}
			}
			// What is left is an output nothing uses, open on its own.
			for (const { name } of definitionFor(chip).pins) {
				if (!nets.has(pinKey(chip.id, name))) set(name, `open ${chip.id} ${name}`);
			}
			held.set(chip.id, [...new Set(inside.map((u) => u.gate.name))]);
		}
	}
	// A battery does not stand in for every source: no battery has 7 V, and two
	// supplies on a bench are one instrument. A source another part reads stays a
	// battery, which reports its current to it.
	const bench = [...made.keys()].filter((cell) => !read.has(cell.name) && Number(cell.params.voltage) <= SUPPLY_VOLTS);
	const toBench = made.size > 1 || bench.some((cell) => !BATTERY_VOLTS.has(Number(cell.params.voltage)));
	const benched: string[] = [];
	if (toBench) {
		// Channel 1's minus is where a board takes its 0 V from.
		const onGround = (cell: Instance) => Number(nets.get(pinKey(cell.id, 'minus')) === ZERO);
		bench.sort((a, b) => onGround(b) - onGround(a));
		for (let i = 0; i < bench.length; i += 2) {
			const pair = bench.slice(i, i + 2);
			const name = nextName([...drawing.instances, ...instances], SUPPLY_KIND);
			const params: Instance['params'] = { ...defaultParams(SUPPLY_KIND), channels: String(pair.length) };
			const supply: Instance = { ...pair[0], kind: SUPPLY_KIND, name, params };
			const joined = pair.map((cell) => ['plus', 'minus'].map((pin) => nets.get(pinKey(cell.id, pin))!));
			for (const cell of pair) for (const pin of ['plus', 'minus']) nets.delete(pinKey(cell.id, pin));
			instances.splice(instances.indexOf(pair[0]), 1, supply);
			if (pair[1]) instances.splice(instances.indexOf(pair[1]), 1);
			pair.forEach((cell, n) => {
				const [plus, minus] = SUPPLY_LEGS[n];
				const channel = n === 0 ? '' : '2';
				params[`voltage${channel}`] = cell.params.voltage;
				// The most it gives, as the ideal source it stands for has no limit.
				params[`current${channel}`] = SUPPLY_AMPS;
				nets.set(pinKey(supply.id, plus), joined[n][0]);
				nets.set(pinKey(supply.id, minus), joined[n][1]);
			});
			// After both are read: channel 1 keeps the id of the first battery.
			for (const to of pins.values()) {
				const n = pair.findIndex((cell) => cell.id === to.part);
				if (n < 0) continue;
				to.pin = SUPPLY_LEGS[n][to.pin === 'plus' ? 0 : 1];
				to.part = supply.id;
			}
			// What was asked of a source by name is asked of its channel.
			pair.forEach((cell, n) => {
				const element = n === 0 ? name : `${name}:2`;
				for (const was of made.get(cell)!) {
					renamed.set(was, element);
					benched.push(was);
				}
			});
		}
	}
	for (const [level, net] of rails) if (level > 0) sources.add(find(net));

	// The red rail takes the supply most of the circuit is on: an Arduino's 5 V before a battery's.
	const uses = new Map<string, number>();
	for (const net of nets.values()) uses.set(net, (uses.get(net) ?? 0) + 1);
	const fromBoard = new Set([...rails.values()].map(find));
	const supplies = [...sources]
		.filter((net) => net !== ZERO && (uses.get(net) ?? 0) > 1)
		.sort((a, b) => Number(fromBoard.has(b)) - Number(fromBoard.has(a)) || uses.get(b)! - uses.get(a)!);

	const changes: string[] = [];
	const boxes = drawing.instances.filter((i) => blockOf(drawing, i.kind) && !i.id.includes('_')).map((i) => i.name);
	if (boxes.length > 0) changes.push(later('{names}: the block is now its parts.', { names: listed(boxes) }));
	for (const [id, gates] of held) {
		const chip = instances.find((i) => i.id === id)!;
		changes.push(
			later('{gates}: now in {chip}.', { gates: listed(gates), chip: `${chip.kind.slice(CHIP_PREFIX.length)} (${chip.name})` })
		);
	}
	if (generators.length > 0) changes.push(later('{names}: now a signal generator.', { names: listed(generators) }));
	if (benched.length > 0) changes.push(later('{names}: now a bench supply.', { names: listed(benched) }));
	if (levers.length > 0) {
		changes.push(later('{names}: now a changeover switch.', { names: listed(levers.map((lever) => lever.name)) }));
	}

	// A board's 0 V is an Arduino's GND, or else the minus of a battery, or of a source with no battery: there is no symbol to put it elsewhere.
	const onZero = (part: Instance, pin: string) => nets.get(pinKey(part.id, pin)) === ZERO;
	const cells = referenceSources(instances);
	/** The lead of an instrument that drives the circuit, which can be a board's 0 V. */
	const leadOf = (part: Instance) => REFERENCE_LEADS.find(([kind]) => kind === part.kind)?.[1];
	const grounded =
		instances.some((part) => definitionFor(part).pins.some((pin) => pin.reference && onZero(part, pin.name))) ||
		cells.some((part) => onZero(part, 'minus')) ||
		(cells.length === 0 && instances.some((part) => leadOf(part) !== undefined && onZero(part, leadOf(part)!)));
	if (!grounded && cells.length > 0 && [...nets.values()].includes(ZERO)) {
		changes.push(later('0 V is now at the minus of {name}.', { name: cells[0].name }));
	}
	// A drawing with a ground and no source: the board has nothing to be 0 V until one is added.
	const referenced = cells.length > 0 || instances.some((part) => leadOf(part) !== undefined || definitionFor(part).pins.some((pin) => pin.reference));
	if (!referenced && [...nets.values()].includes(ZERO)) changes.push(NO_SUPPLY);
	return { instances, nets, pins, absorbed, supplies, renamed, changes, held, grounded };
}

/** Why there is no board, naming what has no real part to stand for it yet. */
function missing({ instances, held }: Translation): string | null {
	// By what is missing, with the names of what needs it: a name alone tells nobody what it is.
	const kinds = new Map<string, string[]>();
	for (const part of instances) {
		if (footprintFor(part) || holderShape(lookOf(part))) continue;
		const gates = held.get(part.id);
		const kind = gates ? part.kind.slice(CHIP_PREFIX.length) : definitionFor(part).label;
		const of = kinds.get(kind) ?? [];
		of.push(...(gates ?? [part.name]));
		kinds.set(kind, of);
	}
	const names = [...kinds].map(([kind, of]) => `${later(kind as 'Logic toggle')} (${of.join(', ')})`);
	if (names.length === 0) return null;
	return sentences([later('Cannot make a breadboard.'), later('No breadboard part yet for: {parts}.', { parts: listed(names) })]);
}

/** A part's pin on a net, for a probe on it: of a part with two ends before one of a board's pins. */
function pinOn(instances: readonly Instance[], nets: ReadonlyMap<string, string>, net: string): string | null {
	let found: { handle: string; pins: number } | null = null;
	for (const part of instances) {
		const pins: PinDef[] = definitionFor(part).pins;
		for (const { name } of pins) {
			if (nets.get(pinKey(part.id, name)) !== net) continue;
			if (!found || pins.length < found.pins) found = { handle: probePin(part.id, name), pins: pins.length };
		}
	}
	return found?.handle ?? null;
}

/** The board's name for a net of the drawing, by the pins on it; null when the board has none of them. */
function boardNet(connectivity: Connectivity, { nets, pins, absorbed }: Translation, index: number | undefined): string | null {
	for (const ref of index === undefined ? [] : connectivity.nets[index].pins) {
		const there = pins.get(pinKey(ref.instance.id, ref.pin.name));
		if (there) return nets.get(pinKey(there.part, there.pin))!;
		const held = absorbed.get(pinKey(ref.instance.id, ref.pin.name));
		if (held !== undefined) return held;
	}
	return null;
}

/**
 * The names a drawing gives its nets, clipped onto the board as probes: each
 * probe symbol with its own, and for a labelled net with no probe one that
 * names it and plots nothing. `clipped` is the symbols that went across.
 */
function clipProbes({ drawing, connectivity }: Flat, translation: Translation, board: Breadboard, newId: () => string) {
	const { instances, nets } = translation;
	const probes: Instance[] = [];
	const placements: Breadboard['placements'] = [];
	const clipped = new Set<string>();
	const taken = new Set<string>();
	const key = (end: Extract<LegEnd, { on: string }>) => `${end.on}:${end.hole}`;
	const used = new Set(
		[...board.placements.flatMap((p) => Object.values(p.legs)), ...board.jumpers.flatMap((j) => [j.from, j.to])].flatMap((end) => ('on' in end ? [key(end)] : []))
	);
	const table = layTable({ instances: [...instances], wires: [] }, board);
	// The leads of the parts that lie over the board, which would hide a probe under them.
	const leads = board.placements.flatMap((placement) => {
		const part = instances.find((i) => i.id === placement.part)!;
		if (part.kind === 'battery' || footprintFor(part)!.shape.kind !== 'flexible') return [];
		const [a, b] = Object.values(placement.legs).map((end) => endPoint(table, end));
		return a && b ? [[a, b] as const] : [];
	});
	/** Whether a hole has nothing in it or over it. */
	const open = (end: Extract<LegEnd, { on: string }>) => {
		if (used.has(key(end)) || taken.has(key(end))) return false;
		const at = endPoint(table, end)!;
		return !partOver({ instances: [...instances], wires: [] }, board, end) && !leads.some(([a, b]) => segmentDistance(at, a, b) < PITCH / 2);
	};
	/**
	 * A hole on a net with no probe in it: an empty one of a strip or rail the
	 * net is in, nearest what is plugged there, where it is seen; or else one a
	 * leg, a jumper or a socket has.
	 */
	const holeOn = (net: string): Extract<LegEnd, { on: string }> | null => {
		const ends: LegEnd[] = [];
		for (const placement of board.placements) {
			const part = instances.find((i) => i.id === placement.part)!;
			for (const leg of footprintFor(part)!.legs) {
				if (nets.get(pinKey(part.id, leg.pin)) === net) ends.push(placement.legs[leg.name]);
			}
		}
		for (const part of instances) {
			for (const socket of holderShape(lookOf(part)) ? definitionFor(part).pins : []) {
				if (nets.get(pinKey(part.id, socket.name)) !== net) continue;
				const end = { on: part.id, hole: socket.name };
				ends.push(end);
				// A socket is wired to the net's strip, where there may be room.
				for (const jumper of board.jumpers) {
					if ('on' in jumper.from && key(jumper.from) === key(end)) ends.push(jumper.to);
					if ('on' in jumper.to && key(jumper.to) === key(end)) ends.push(jumper.from);
				}
			}
		}
		const plugged = ends.filter((end): end is Extract<LegEnd, { on: string }> => 'on' in end);
		for (const end of plugged) {
			const strip = STRIPS.find((s) => s.name === stripOf(end.hole))?.holes ?? [];
			const from = strip.indexOf(end.hole);
			const free = [...strip].sort((a, b) => Math.abs(strip.indexOf(a) - from) - Math.abs(strip.indexOf(b) - from)).find((hole) => open({ on: end.on, hole }));
			if (free) return { on: end.on, hole: free };
		}
		return plugged.find((end) => !taken.has(key(end))) ?? null;
	};
	const clip = (end: Extract<LegEnd, { on: string }>, part: Instance) => {
		taken.add(key(end));
		probes.push(part);
		placements.push({ part: part.id, legs: { p: end }, rotation: 0 });
	};
	const probe = (id: string, name: string, params: Instance['params']): Instance => ({ id, kind: 'probe', name, x: 0, y: 0, rotation: 0, params });
	const netOf = (symbol: Instance) => connectivity.netOfPin.get(pinKey(symbol.id, 'p'));
	const labels = drawing.instances.filter((i) => i.kind === 'label' && !isGroundName(netNameOf(i) ?? 'GND'));
	const named = new Set<number>();
	for (const symbol of drawing.instances.filter((i) => i.kind === 'probe')) {
		const index = netOf(symbol);
		const net = boardNet(connectivity, translation, index);
		const end = net === null ? null : holeOn(net);
		if (!end) continue;
		// Without a name of its own it takes the one its net was given.
		const given = labels.find((label) => netOf(label) === index);
		const name = String(symbol.params.label || '').trim() || (given && netNameOf(given)) || '';
		// A probe with a name of its own leaves the net's name to be kept beside it.
		if (given && name === netNameOf(given)) named.add(index!);
		clip(end, probe(symbol.id, symbol.name, { ...symbol.params, label: name }));
		clipped.add(symbol.id);
	}
	for (const label of labels) {
		const index = netOf(label);
		if (index === undefined || named.has(index)) continue;
		named.add(index);
		const net = boardNet(connectivity, translation, index);
		const end = net === null ? null : holeOn(net);
		if (!end) continue;
		const name = nextName([...drawing.instances, ...instances, ...probes], 'probe');
		clip(end, probe(newId(), name, { ...defaultParams('probe'), label: netNameOf(label)!, trace: 'off' }));
	}
	return { probes, placements, clipped };
}

/** The drawing's probes on the board's pins: symbols that are not clipped on as such, then the plotted pins. */
function probesOn({ drawing, connectivity, handle }: Flat, translation: Translation, probes: readonly string[], clipped: ReadonlySet<string>): string[] {
	const { instances, nets, pins, absorbed } = translation;
	// A probe on a symbol or on a block's box, which the board has not: the net, on a part of it.
	const symbols = new Set(drawing.instances.filter((i) => !isPart(drawing, i)).map((i) => i.id));
	const move = (id: string, pin: string): string | null => {
		const to = pins.get(pinKey(id, pin));
		if (to) return probePin(to.part, to.pin);
		const rail = absorbed.get(pinKey(id, pin));
		if (rail !== undefined) return pinOn(instances, nets, rail);
		if (!symbols.has(id)) return null;
		const index = connectivity.netOfPin.get(pinKey(id, pin));
		if (index === undefined || connectivity.nets[index].isGround) return null;
		const net = boardNet(connectivity, translation, index);
		return net === null ? null : pinOn(instances, nets, net);
	};
	const placed = drawing.instances.filter((i) => i.kind === 'probe' && !clipped.has(i.id)).map((i) => probePin(i.id, 'p'));
	const moved = [...placed, ...probes.flatMap((p) => handle(p) ?? [])].flatMap((h) => mapProbePins(h, move) ?? []);
	return [...new Set(moved)];
}

// ---- the check ---------------------------------------------------------------

/**
 * Why a board does not stand for the drawing it was made from, or null when it
 * does: read from the board as it will be compiled, not from how it was made.
 * Every part is there with its name and values, two pins are one net on the
 * board exactly when they have to be, and every pin of the drawing is on the
 * net it was on: nets become one only where a supply symbol is a board's pin.
 */
export function boardMismatch(schematic: Schematic, built: BuiltBoard): string | null {
	const flat = flatten(schematic);
	const { instances, nets, pins, grounded } = translate(flat, built.logic);
	// Probes change nothing of what is joined.
	const byId = new Map(built.schematic.instances.filter((i) => i.kind !== 'probe').map((i) => [i.id, i]));
	if (byId.size !== instances.length) return 'parts';
	for (const part of instances) {
		const there = byId.get(part.id);
		if (!there || there.kind !== part.kind || there.name !== part.name || JSON.stringify(there.params) !== JSON.stringify(part.params)) {
			return `part ${part.name}`;
		}
		if (footprintFor(part) && !built.breadboard.placements.some((p) => p.part === part.id)) return `unplaced ${part.name}`;
	}

	const lowered = lowerBreadboard(built.schematic, built.breadboard);
	const board = buildConnectivity(lowered.schematic, lowered.ties);
	const onBoard = new Map<string, number>();
	const wanted = new Map<number, string>();
	for (const part of lowered.schematic.instances) {
		if (part.id === LOWERED_GROUND || part.kind === 'probe') continue;
		for (const { name } of definitionFor(part).pins) {
			const key = pinKey(part.id, name);
			const net = board.netOfPin.get(key);
			const expected = nets.get(key);
			if (net === undefined || expected === undefined) return `pin ${part.name}.${name}`;
			if ((onBoard.get(expected) ?? net) !== net) return `open ${part.name}.${name}`;
			if ((wanted.get(net) ?? expected) !== expected) return `short ${part.name}.${name}`;
			onBoard.set(expected, net);
			wanted.set(net, expected);
		}
	}
	// Where the drawing says what 0 V is, the board has to say the same.
	const zero = onBoard.get(ZERO);
	if (grounded && zero !== undefined && !board.nets[zero].isGround) return '0 V';

	const merged = mergedWrongly(flat, board, pins);
	if (merged) return merged;

	// And no two legs or jumper ends are in one hole.
	const ends = [
		...built.breadboard.placements.filter((p) => byId.has(p.part)).flatMap((p) => Object.values(p.legs)),
		...built.breadboard.jumpers.flatMap((j) => [j.from, j.to])
	].map((end) => ('on' in end ? `${end.on}:${end.hole}` : null));
	if (ends.includes(null) || new Set(ends).size !== ends.length) return 'holes';
	return null;
}

/** The drawing's own nets against the board's, pin by pin, whatever the translation made of them. */
function mergedWrongly({ drawing, connectivity }: Flat, board: Connectivity, pins: Translation['pins']): string | null {
	const there = new Map<number, number>();
	const here = new Map<number, Set<number>>();
	for (const part of drawing.instances) {
		if (!isPart(drawing, part) || part.kind === 'supply') continue;
		for (const { name } of definitionFor(part).pins) {
			const to = pins.get(pinKey(part.id, name));
			if (!to) return `dropped ${part.name}.${name}`;
			const net = connectivity.netOfPin.get(pinKey(part.id, name))!;
			const on = board.netOfPin.get(pinKey(to.part, to.pin))!;
			if ((there.get(net) ?? on) !== on) return `split ${part.name}.${name}`;
			there.set(net, on);
			if (!here.has(on)) here.set(on, new Set());
			here.get(on)!.add(net);
		}
	}
	/** The voltage a drawing's net is held at by a symbol or a board's pin. */
	const level = (index: number): number | undefined => {
		const net = connectivity.nets[index];
		if (net.isGround) return 0;
		for (const { instance, pin } of net.pins) {
			if (instance.kind === 'supply') return volts(instance);
			const rail = chipOf(instance.kind)?.power?.rails[pin.name];
			if (rail !== undefined) return rail;
		}
		return undefined;
	};
	for (const joined of here.values()) {
		if (joined.size < 2) continue;
		const levels = [...joined].map(level);
		if (levels.some((at) => at === undefined || at !== levels[0])) return 'joined';
	}
	return null;
}

/**
 * The breadboard of a drawing, or why there is none. The drawing's blocks must
 * be registered, as an open document's are.
 */
export function boardFromSchematic(
	schematic: Schematic,
	probes: readonly string[],
	newId: () => string,
	logic: string = DEFAULT_FAMILY
): Conversion {
	return drain(conversionSteps(schematic, probes, newId, logic));
}

/** `boardFromSchematic` a part at a time, for a circuit large enough to hold a page up. */
export function* conversionSteps(
	schematic: Schematic,
	probes: readonly string[],
	newId: () => string,
	logic: string = DEFAULT_FAMILY
): Generator<Placing, Conversion> {
	const flat = flatten(schematic);
	if (flat.cycles.length > 0) {
		return { refused: later('{name} is placed inside itself. Delete the copy inside it.', { name: flat.cycles[0] }) };
	}
	if (!flat.drawing.instances.some((part) => isPart(flat.drawing, part))) {
		return { refused: later('There are no parts to put on a breadboard.') };
	}
	const translation = translate(flat, logic);
	const without = missing(translation);
	if (without) return { refused: without };
	const { instances, nets, supplies, renamed, changes } = translation;

	// Which of a part's joined pins the drawing had a wire on, to take that socket.
	const wirePoints = new Set(flat.drawing.wires.flatMap((w) => w.points.map((p) => `${p.x},${p.y}`)));
	const wired = (part: Instance, pin: string) => {
		const def = definitionFor(part).pins.find((p) => p.name === pin)!;
		const at = pinPosition(part, def);
		return wirePoints.has(`${at.x},${at.y}`);
	};

	// The boxes' definitions stay in the library; nothing on the board is one.
	const drawing: Schematic = { ...schematic, instances, wires: [], groups: [] };
	const layout = yield* layOut({
		schematic: drawing,
		netOf: (part, pin) => nets.get(pinKey(part.id, pin))!,
		ground: [...nets.values()].includes(ZERO) ? ZERO : null,
		supplies,
		wired,
		newId
	});
	if ('unplaced' in layout) {
		return {
			refused: later('Cannot make a breadboard: there is no room for {count} of the parts on {boards} boards.', {
				count: layout.unplaced,
				boards: MAX_BOARDS
			})
		};
	}

	const tags = clipProbes(flat, translation, layout, newId);
	const built: BuiltBoard = {
		schematic: { ...drawing, instances: [...drawing.instances, ...tags.probes] },
		breadboard: { ...layout, placements: [...layout.placements, ...tags.placements] },
		probes: probesOn(flat, translation, probes, tags.clipped),
		renamed,
		changes,
		logic
	};
	return boardMismatch(schematic, built) ? { refused: BOARD_DIFFERS } : built;
}
