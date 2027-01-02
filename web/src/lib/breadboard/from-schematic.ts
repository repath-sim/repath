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
import { CHIPS_OWN, readTwin, type Twins } from './twins';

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
	/** What its parts stand for on the schematic, where that is another part. */
	twins: Twins;
}

/**
 * A board that is there already, for one made of the schematic it goes with:
 * what stands for what stays so, and its parts keep what the schematic does not
 * say of them.
 */
export interface Known {
	twins: Twins;
	parts: ReadonlyMap<string, Instance>;
	/** The source of the schematic that its chips are on, by its path, whatever voltage that gives: else they go to one of 5 V. */
	feeds?: string;
}

export type Conversion = BuiltBoard | { refused: string };

/** A bug in this file or in `place.ts`; a wrong board is never shown. */
export const BOARD_DIFFERS = later('Cannot make a breadboard of this circuit: the result does not match the schematic.');

/** The nets of 0 V and of the chips' supply, whatever the drawing calls them. */
export const ZERO = '0V';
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

/** The gate that one unit of a chip is, and the leg each of its pins is on; null for a chip that holds no gates. */
export function gateIn(chip: string, unit: number): { kind: string; inputs?: number; legs: Map<string, string> } | null {
	const id = chip.slice(CHIP_PREFIX.length);
	const { units: size } = PACKAGES[id] ?? { units: 0 };
	if (unit >= size) return null;
	const sizes = Object.entries(GATE_CHIPS).flatMap(([kind, chips]) => Object.keys(chips).map((n) => ({ kind, inputs: Number(n) })));
	for (const gate of [...sizes, ...['not', 'buffer', 'tristate', 'dff'].map((kind) => ({ kind, inputs: undefined }))]) {
		const params = { ...defaultParams(gate.kind), ...(gate.inputs ? { inputs: gate.inputs } : {}) };
		const [only, more] = unitsOf({ id: '', kind: gate.kind, name: '', x: 0, y: 0, rotation: 0, params }, () => '', () => '');
		if (more || only.chip !== id) continue;
		return { ...gate, legs: new Map(only.legs.flatMap(({ leg, pin }) => (pin ? [[pin, size === 1 ? leg : `${unit + 1}${leg}`] as const] : []))) };
	}
	return null;
}

const isGate = (kind: string) => kind in GATE_CHIPS || kind === 'not' || kind === 'buffer' || kind === 'tristate' || kind === 'dff';

// ---- the translation ---------------------------------------------------------

/** The parts of a known board by what they stand for, as a reference of `Twins`. */
function standsFor(known: Known | undefined): Map<string, string[]> {
	const at = new Map<string, string[]>();
	for (const [id, refs] of Object.entries(known?.twins ?? {})) {
		if (!known!.parts.has(id)) continue;
		for (const ref of refs) if (ref !== null) at.set(ref, [...(at.get(ref) ?? []), id]);
	}
	return at;
}

/** The drawing with its blocks opened out: the same circuit, on one sheet. */
export function flatten(schematic: Schematic, known?: Known) {
	const unfolded = unfoldBlocks(schematic);
	const there = standsFor(known);
	const ids = new Map<string, string>();
	/** Where each part is, by the id it has here. */
	const paths = new Map<string, string>();
	for (const { id: path, kind } of unfolded.schematic.instances) {
		// Several supply symbols are one battery, and several gates one chip: those are told apart later.
		const own = (kind !== 'supply' && !isGate(kind) && there.get(path)?.[0]) || path.replaceAll('/', '_');
		ids.set(path, own);
		paths.set(own, path);
	}
	const id = (old: string) => ids.get(old) ?? old.replaceAll('/', '_');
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
		paths,
		cycles: unfolded.cycles,
		/** A probe of the drawing, on the sheet. */
		handle: (probe: string) => mapProbePins(probe, (part, pin) => probePin(id(part), pin))
	};
}

export type Flat = ReturnType<typeof flatten>;

/** Whether an instance of a flat drawing is a part: not a symbol of connections, nor the box of a block. */
const isPart = (schematic: Schematic, instance: Instance) =>
	!CONNECTIONS.has(instance.kind) && blockOf(schematic, instance.kind) === null;

export interface Translation {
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
	twins: Record<string, Array<string | null>>;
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
export function translate({ drawing, connectivity, paths }: Flat, logic: string, known?: Known): Translation {
	const parts = drawing.instances.filter((part) => isPart(drawing, part));
	const there = standsFor(known);
	const pathOf = (part: Instance) => paths.get(part.id) ?? part.id;
	/** A part as the board has it already: with its own name, and what `set` does not say of its values. */
	const kept = (part: Instance, set: Instance['params'], named = false): Instance => {
		const before = known?.parts.get(part.id);
		if (before?.kind !== part.kind) return part;
		return { ...part, params: { ...before.params, ...set }, ...(named ? { name: before.name } : {}) };
	};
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
	/** The battery that stands for a rail already, by one of its symbols. */
	const standing = new Map<string, string>();
	const spoken = new Set<string>();
	for (const part of parts) {
		if (part.kind !== 'supply' || merged.has(part.id)) continue;
		const key = `${netOf(part, 'v')} ${volts(part)}`;
		const id = there.get(pathOf(part))?.find((at) => known!.parts.get(at)!.kind === 'battery');
		if (!id || standing.has(key) || spoken.has(id)) continue;
		standing.set(key, id);
		spoken.add(id);
	}
	const sources = new Set<string>();
	/** The batteries made here, by the names in the drawing each one stands for. */
	const made = new Map<Instance, string[]>();
	/** And by where those parts are. */
	const stands = new Map<Instance, string[]>();
	const twins: Translation['twins'] = {};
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
					// Another rail's battery may have the id of a symbol that was on it.
					battery.id = standing.get(key) ?? (spoken.has(part.id) ? `${part.id}-${instances.length}` : part.id);
					battery.name = nextName([...drawing.instances, ...instances], 'battery');
					battery = kept(battery, { voltage: Math.abs(value) }, true);
					stands.set(battery, []);
					batteries.set(key, battery);
					instances.push(battery);
					sources.add(value > 0 ? plus : ZERO);
					renamed.set(part.name, battery.name);
					made.set(battery, []);
				}
				made.get(battery)!.push(part.name);
				stands.get(battery)!.push(pathOf(part));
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
				const battery = kept(become(part, 'battery', { ...defaultParams('battery'), voltage: Math.abs(value) }), { voltage: Math.abs(value) });
				instances.push(battery);
				made.set(battery, [part.name]);
				stands.set(battery, [pathOf(part)]);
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
				twins[other.id] = [pathOf(part)];
				put(part, 'plus', other, 'OUT', netOf(part, 'plus'));
				put(part, 'minus', other, 'GND', netOf(part, 'minus'));
				generators.push(part.name);
				continue;
			}
		}
		// Its two throws are on the rails: the level it starts at is the throw it starts on.
		if (part.kind === 'toggle') {
			const start = part.params.state === 'high' ? 'closed' : 'open';
			const lever = kept(become(part, 'spdt', { ...defaultParams('spdt'), start }), { start });
			instances.push(lever);
			twins[lever.id] = [pathOf(part)];
			put(part, 'y', lever, 'com', netOf(part, 'y'));
			levers.push(lever);
			continue;
		}
		// The generator drives a sweep of its own: not beside a source that is swept.
		const square = part.kind === 'clock' && !parts.some(sweeps) ? generatorForClock(part, logic) : null;
		if (square) {
			const before = known?.parts.get(part.id)?.params;
			// On a board its phase is its own, until the signal is another.
			if (before && before.frequency === square.frequency && before.duty === square.duty) square.delay = before.delay;
			const other = become(part, 'generator', square);
			instances.push(other);
			twins[other.id] = [pathOf(part)];
			put(part, 'out', other, 'OUT', netOf(part, 'out'));
			nets.set(pinKey(other.id, 'GND'), ZERO);
			generators.push(part.name);
			continue;
		}
		instances.push(part);
		if (pathOf(part) !== part.id) twins[part.id] = [pathOf(part)];
		for (const { name } of definitionFor(part).pins) put(part, name, part, name, netOf(part, name));
		if (part.kind === 'battery') sources.add(netOf(part, 'plus'));
	}

	// ---- the chips the gates are in
	const held = new Map<string, string[]>();
	const chips: Array<{ chip: Instance; id: string; units: Array<Unit | undefined> }> = [];
	/** How the schematic calls each unit: by its gate, and which of the gate's it is. */
	const refs = new Map<Unit, string>();
	for (const unit of units) {
		const nth = units.filter((u) => u.gate === unit.gate).indexOf(unit);
		refs.set(unit, nth === 0 ? pathOf(unit.gate) : `${pathOf(unit.gate)}#${nth}`);
	}
	const chipped = (units: ReadonlyArray<Unit | undefined>) => units.map((unit) => (unit ? refs.get(unit)! : null));
	const ordered = units
		.map((unit, i) => ({ unit, i }))
		.sort((a, b) => a.unit.gate.x - b.unit.gate.x || a.unit.gate.y - b.unit.gate.y || a.i - b.i)
		.map(({ unit }) => unit);
	for (const id of new Set(ordered.map((u) => u.chip))) {
		let all = ordered.filter((u) => u.chip === id);
		const { units: size } = PACKAGES[id];
		const kind = CHIP_PREFIX + id;
		// Each gate stays in the unit it is in, and a new one takes a spare unit before a chip more.
		for (const [was, held] of Object.entries(known?.twins ?? {})) {
			const before = known!.parts.get(was);
			if (before?.kind !== kind) continue;
			const inside = Array.from({ length: size }, (_, n) => all.find((u) => refs.get(u) === held[n]));
			if (!inside.some(Boolean)) continue;
			all = all.filter((u) => !inside.includes(u));
			chips.push({ chip: { ...before }, id, units: inside });
		}
		for (const { units: inside } of chips.filter((chip) => chip.id === id)) {
			for (let n = 0; n < size; n++) inside[n] ??= all.shift();
		}
		for (let i = 0; i < all.length; i += size) {
			const inside = all.slice(i, i + size);
			const { gate } = inside[0];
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
			while (known?.parts.has(chip.id)) chip.id += '-';
			chips.push({ chip, id, units: inside });
		}
	}

	// ---- and what they and the switches run from
	const first = chips[0]?.chip ?? levers[0];
	if (first) {
		const five = instances.find(
			(p) => p.kind === 'battery' && Number(p.params.voltage) === 5 && nets.get(pinKey(p.id, 'minus')) === ZERO
		);
		// The one a board has for its chips stays, whatever else comes to give 5 V.
		const [at, second] = [there.get(CHIPS_OWN)?.[0], there.get(`${CHIPS_OWN}@1`)?.[0]];
		const own = at !== undefined && known!.parts.get(at)!.kind === 'battery' ? at : undefined;
		const channel = own ? undefined : at !== undefined ? known!.parts.get(at)!.params.voltage : second !== undefined ? known!.parts.get(second)!.params.voltage2 : undefined;
		const feeding = known?.feeds === undefined ? undefined : instances.find((i) => i.kind === 'battery' && (stands.get(i)?.includes(known.feeds!) || pathOf(i) === known.feeds));
		const fed = feeding && nets.get(pinKey(feeding.id, 'plus'));
		let supply = own || channel !== undefined ? undefined : (fed ?? rails.get(5) ?? (five && nets.get(pinKey(five.id, 'plus'))) ?? rails.get(3.3));
		if (own) {
			const battery = { ...known!.parts.get(own)! };
			instances.push(battery);
			nets.set(pinKey(battery.id, 'plus'), VCC);
			nets.set(pinKey(battery.id, 'minus'), ZERO);
			twins[battery.id] = [CHIPS_OWN];
			supply = VCC;
		} else if (supply === undefined) {
			const battery: Instance = {
				...first,
				id: `${first.id}-supply`,
				kind: 'battery',
				name: nextName([...drawing.instances, ...instances], 'battery'),
				x: Math.min(...parts.map((p) => p.x)) - 1,
				params: { ...defaultParams('battery'), voltage: channel ?? 5 }
			};
			instances.push(battery);
			made.set(battery, []);
			stands.set(battery, [CHIPS_OWN]);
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
			held.set(chip.id, [...new Set(inside.flatMap((u) => u?.gate.name ?? []))]);
			twins[chip.id] = chipped(Array.from({ length: size }, (_, n) => inside[n]));
		}
	}
	// A battery does not stand in for every source: no battery has 7 V, and two
	// supplies on a bench are one instrument. A source another part reads stays a
	// battery, which reports its current to it.
	const bench = [...made.keys()].filter((cell) => !read.has(cell.name) && Number(cell.params.voltage) <= SUPPLY_VOLTS);
	// The channels of a bench supply that is there, and the sources that are not on the board in any way yet.
	const channels = new Map<string, Array<Instance | undefined>>();
	const fresh = bench.filter((cell) => {
		if (known?.parts.get(cell.id)?.kind === 'battery') return false;
		for (const path of stands.get(cell)!) {
			for (const n of [0, 1]) {
				// One that is a supply on its own has its id, and is in no list.
				const id = [...(there.get(n === 0 ? path : `${path}@${n}`) ?? []), ...(n === 0 ? [path] : [])].find((at) => known?.parts.get(at)?.kind === SUPPLY_KIND);
				if (!id) continue;
				const pair = channels.get(id) ?? [];
				if (pair[n]) continue;
				pair[n] = cell;
				channels.set(id, pair);
				return false;
			}
		}
		return true;
	});
	const toBench = (known ? fresh : [...made.keys()]).length > 1 || fresh.some((cell) => !BATTERY_VOLTS.has(Number(cell.params.voltage)));
	const benched: string[] = [];
	if (toBench || channels.size > 0) {
		// Channel 1's minus is where a board takes its 0 V from.
		const onGround = (cell: Instance) => Number(nets.get(pinKey(cell.id, 'minus')) === ZERO);
		fresh.sort((a, b) => onGround(b) - onGround(a));
		const pairs: Array<{ id?: string; cells: Array<Instance | undefined> }> = [...channels].map(([id, cells]) => ({ id, cells }));
		for (let i = 0; toBench && i < fresh.length; i += 2) pairs.push({ cells: fresh.slice(i, i + 2) });
		for (const { id, cells } of pairs) {
			const before = id === undefined ? undefined : known!.parts.get(id);
			// A channel whose source is gone leaves the other where it is.
			const pair = cells.map((cell, n) => ({ cell: cell!, n })).filter(({ cell }) => cell);
			const first = pair[0].cell;
			const name = before?.name ?? nextName([...drawing.instances, ...instances], SUPPLY_KIND);
			const params: Instance['params'] = before ? { ...before.params } : { ...defaultParams(SUPPLY_KIND), channels: String(pair.length) };
			const supply: Instance = { ...first, ...(id === undefined ? {} : { id }), kind: SUPPLY_KIND, name, params };
			const joined = pair.map(({ cell }) => ['plus', 'minus'].map((pin) => nets.get(pinKey(cell.id, pin))!));
			for (const { cell } of pair) for (const pin of ['plus', 'minus']) nets.delete(pinKey(cell.id, pin));
			instances.splice(instances.indexOf(first), 1, supply);
			if (pair[1]) instances.splice(instances.indexOf(pair[1].cell), 1);
			pair.forEach(({ cell, n }, i) => {
				const [plus, minus] = SUPPLY_LEGS[n];
				const channel = n === 0 ? '' : '2';
				params[`voltage${channel}`] = cell.params.voltage;
				// The most it gives, as the ideal source it stands for has no limit.
				if (!before) params[`current${channel}`] = SUPPLY_AMPS;
				nets.set(pinKey(supply.id, plus), joined[i][0]);
				nets.set(pinKey(supply.id, minus), joined[i][1]);
			});
			// A channel with nothing to stand for is open.
			SUPPLY_LEGS.slice(0, Number(params.channels)).forEach((legs, n) => {
				for (const leg of cells[n] ? [] : legs) nets.set(pinKey(supply.id, leg), `open ${supply.id} ${leg}`);
			});
			twins[supply.id] = pair.flatMap(({ cell, n }) => stands.get(cell)!.map((path) => (n === 0 ? path : `${path}@${n}`)));
			for (const { cell } of pair) stands.delete(cell);
			// After both are read: channel 1 keeps the id of the first battery.
			for (const to of pins.values()) {
				const held = pair.find(({ cell }) => cell.id === to.part);
				if (!held) continue;
				to.pin = SUPPLY_LEGS[held.n][to.pin === 'plus' ? 0 : 1];
				to.part = supply.id;
			}
			// What was asked of a source by name is asked of its channel.
			pair.forEach(({ cell, n }) => {
				const element = n === 0 ? name : `${name}:2`;
				for (const was of made.get(cell)!) {
					renamed.set(was, element);
					benched.push(was);
				}
			});
		}
	}
	for (const [battery, paths] of stands) twins[battery.id] = paths;
	// A part under the id of what it stands for needs no telling.
	for (const [id, refs] of Object.entries(twins)) if (refs.length === 1 && refs[0] === id) delete twins[id];
	// A name given to one of these on the board may be another part's by now.
	for (const part of known ? instances : []) {
		if (drawing.instances.some((i) => i.id === part.id && i.name === part.name) || !instances.some((other) => other !== part && other.name === part.name)) continue;
		part.name = nextName([...drawing.instances, ...instances], part.kind);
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
	return { instances, nets, pins, absorbed, supplies, renamed, changes, held, grounded, twins };
}

/** Why there is no board, naming what has no real part to stand for it yet. */
export function missing({ instances, held }: Translation): string | null {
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
export function pinOn(instances: readonly Instance[], nets: ReadonlyMap<string, string>, net: string): string | null {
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
export function boardNet(connectivity: Connectivity, { nets, pins, absorbed }: Translation, index: number | undefined): string | null {
	for (const ref of index === undefined ? [] : connectivity.nets[index].pins) {
		const there = pins.get(pinKey(ref.instance.id, ref.pin.name));
		if (there) return nets.get(pinKey(there.part, there.pin))!;
		const held = absorbed.get(pinKey(ref.instance.id, ref.pin.name));
		if (held !== undefined) return held;
	}
	return null;
}

/** The probes on a board already, and the net each is on. */
interface ClippedProbes {
	probes: readonly Instance[];
	placements: Breadboard['placements'];
	twins: Twins;
	netOf: (probe: string) => string | undefined;
}

/**
 * The names a drawing gives its nets, clipped onto the board as probes: each
 * probe symbol with its own, and for a labelled net with no probe one that
 * names it and plots nothing. `clipped` is the symbols that went across.
 * `there` is the probes a board has already: one that is on its net stays in
 * its hole.
 */
export function clipProbes({ drawing, connectivity, paths }: Flat, translation: Translation, board: Breadboard, newId: () => string, there?: ClippedProbes) {
	const { instances, nets } = translation;
	const probes: Instance[] = [];
	const placements: Breadboard['placements'] = [];
	const clipped = new Set<string>();
	/** The labels that the probes made here stand for, and the symbols left out. */
	const twins: Translation['twins'] = {};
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
	const standing = (label: Instance) => there?.probes.find((p) => there.twins[p.id]?.includes(paths.get(label.id)!));
	const labels = drawing.instances.filter((i) => {
		if (i.kind !== 'label' || isGroundName(netNameOf(i) ?? 'GND')) return false;
		// One that only draws what the board has joined is not a name for it.
		const ref = paths.get(i.id)!;
		if (there?.twins[ref]?.length !== 0) return true;
		twins[ref] = [];
		return false;
	});
	const named = new Set<number>();
	/** The hole a probe is in, where that is on the net: for one that is on nothing, a strip with nothing in it. */
	const holeOf = (probe: Instance | undefined, net: string | null): Extract<LegEnd, { on: string }> | null => {
		const end = probe && there!.netOf(probe.id) === (net ?? undefined) ? there!.placements.find((p) => p.part === probe.id)?.legs.p : undefined;
		return end && 'on' in end && !taken.has(key(end)) ? end : null;
	};
	const symbols = drawing.instances.filter((i) => i.kind === 'probe');
	// Those that stay have their holes before another is found one.
	const staying = new Map<string, Extract<LegEnd, { on: string }>>();
	const stay = (ref: string, probe: Instance | undefined, index: number | undefined) => {
		const end = holeOf(probe, boardNet(connectivity, translation, index));
		if (!end) return;
		taken.add(key(end));
		staying.set(ref, end);
	};
	for (const symbol of symbols) stay(symbol.id, there?.probes.find((p) => p.id === symbol.id), netOf(symbol));
	for (const label of labels) stay(label.id, standing(label), netOf(label));
	for (const symbol of symbols) {
		const index = netOf(symbol);
		const net = boardNet(connectivity, translation, index);
		const end = staying.get(symbol.id) ?? (net === null ? null : holeOn(net));
		if (!end) {
			twins[symbol.id] = [];
			continue;
		}
		// Without a name of its own it takes the one its net was given.
		const given = labels.find((label) => netOf(label) === index);
		const name = String(symbol.params.label || '').trim() || (given && netNameOf(given)) || '';
		// A probe with a name of its own leaves the net's name to be kept beside it.
		if (given && name === netNameOf(given)) named.add(index!);
		clip(end, probe(symbol.id, symbol.name, { ...symbol.params, label: name }));
		clipped.add(symbol.id);
	}
	// Of the labels of one net, the one that a probe stands for speaks first.
	for (const label of [...labels].sort((a, b) => Number(staying.has(b.id)) - Number(staying.has(a.id)))) {
		const index = netOf(label);
		if (index === undefined || named.has(index)) continue;
		named.add(index);
		const net = boardNet(connectivity, translation, index);
		const end = staying.get(label.id) ?? (net === null ? null : holeOn(net));
		if (!end) continue;
		const before = staying.has(label.id) ? standing(label)! : undefined;
		const name = before?.name ?? nextName([...drawing.instances, ...instances, ...probes], 'probe');
		const made = probe(before?.id ?? newId(), name, { ...(before?.params ?? { ...defaultParams('probe'), trace: 'off' }), label: netNameOf(label)! });
		twins[made.id] = [paths.get(label.id)!];
		clip(end, made);
	}
	return { probes, placements, clipped, twins };
}

/** Where a pin of the drawing is on the board: on the part that stands for its own, or else on its net. */
export function toBoardPin({ drawing, connectivity }: Flat, translation: Translation): (id: string, pin: string) => string | null {
	const { instances, nets, pins, absorbed } = translation;
	// A probe on a symbol or on a block's box, which the board has not: the net, on a part of it.
	const symbols = new Set(drawing.instances.filter((i) => !isPart(drawing, i)).map((i) => i.id));
	return (id, pin) => {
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
}

/** The drawing's probes on the board's pins: symbols that are not clipped on as such, then the plotted pins. */
function probesOn(flat: Flat, translation: Translation, probes: readonly string[], clipped: ReadonlySet<string>): string[] {
	const { drawing, handle } = flat;
	const move = toBoardPin(flat, translation);
	const placed = drawing.instances.filter((i) => i.kind === 'probe' && !clipped.has(i.id)).map((i) => probePin(i.id, 'p'));
	const moved = [...placed, ...probes.flatMap((p) => handle(p) ?? [])].flatMap((h) => mapProbePins(h, move) ?? []);
	return [...new Set(moved)];
}

// ---- the check ---------------------------------------------------------------

/** Whether two parts have the same values, in whatever order they were given. */
export function sameValues(a: Instance['params'], b: Instance['params']): boolean {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * Why a board does not stand for the drawing it was made from, or null when it
 * does: read from the board as it will be compiled, not from how it was made.
 * Every part is there with its name and values, two pins are one net on the
 * board exactly when they have to be, and every pin of the drawing is on the
 * net it was on: nets become one only where a supply symbol is a board's pin.
 */
export function boardMismatch(
	schematic: Schematic,
	built: Pick<BuiltBoard, 'schematic' | 'breadboard' | 'logic' | 'twins'>,
	/** For a board that somebody has had their hands on: with legs in the air, and the source its chips are on. */
	{ loose = false, feeds }: { loose?: boolean; feeds?: string } = {}
): string | null {
	const known: Known = { twins: built.twins, parts: new Map(built.schematic.instances.map((i) => [i.id, i])), feeds };
	const flat = flatten(schematic, known);
	const { instances, nets, pins, grounded } = translate(flat, built.logic, known);
	// Probes change nothing of what is joined.
	const byId = new Map(built.schematic.instances.filter((i) => i.kind !== 'probe').map((i) => [i.id, i]));
	if (byId.size !== instances.length) return 'parts';
	for (const part of instances) {
		const there = byId.get(part.id);
		if (!there || there.kind !== part.kind || there.name !== part.name || !sameValues(there.params, part.params)) {
			return `part ${part.name}`;
		}
		if (!loose && footprintFor(part) && !built.breadboard.placements.some((p) => p.part === part.id)) return `unplaced ${part.name}`;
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

	if (loose) return null;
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

export type ConversionSteps = typeof conversionSteps;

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
		logic,
		twins: { ...translation.twins, ...tags.twins }
	};
	return boardMismatch(schematic, built) ? { refused: BOARD_DIFFERS } : built;
}
