/**
 * The beginner's mistakes, found on the board and said in its own words: a
 * hole or a body where another body is, a chip with no power or an input left
 * open, a part shorted by its own strip or by a jumper, a push button turned the
 * wrong way, a leg or a jumper end with nothing beside it, a rail nothing
 * powers, a battery with no way back to 0 V and, during a run, an LED the
 * wrong way round.
 *
 * Each is read from where the legs and jumper ends are, and from the lowered
 * connectivity. None changes what is simulated: a board wired wrong still
 * runs, and runs wrong, as it would on the bench.
 */

import { later, listed, sentences } from '../i18n';
import { SUBCIRCUIT_PREFIX, chipOf, definitionFor, type Instance, type Schematic } from '../schematic/model';
import { shortedWarning, supplyFaults, unpoweredWarning, type SupplyFault } from '../schematic/netlist';
import { pinKey, type Connectivity } from '../schematic/nets';
import { formatWithUnit } from '../units';
import { PITCH, holeAtOffset, holeOffset, railName, stripOf, type Sign, type Side } from './board';
import { clash, covers } from './bodies';
import { carrierOf, isCarried } from './carriers';
import { dipOf, packageOf } from './dip';
import { displayOf } from './displays';
import { RGB_KIND, spareColour } from '../schematic/led';
import { NO_PIN, footprintFor, legLabel, socketPrint, turnOf } from './footprints';
import { LOWERED_GROUND, holeKey, type Breadboard, type CompiledBreadboard, type Jumper, type LegEnd } from './lower';
import { circuitBoard, lookOf, moduleOf } from './modules';
import { GENERATOR_KIND, SUPPLY_KIND, PATTERN_KIND, TRACER_KIND } from '../schematic/instruments';
import { L298N_KIND } from '../schematic/l298n';
import { MB102_KIND } from '../schematic/mb102';
import { needed, unlit } from './needed';
import { bodiesOn, placeOf } from './room';

export interface BoardMistake {
	/**
	 * Which finding this is, unique on the board and the same while it lasts,
	 * whatever its message says: what the issues box keys and hovers by.
	 */
	id: string;
	/** What is wrong and where, for the issues box. */
	message: string;
	/** The strips it is about, by `stripKey`: marked on the board. */
	strips: string[];
	/** The parts and jumpers it is about, by id: marked on the board. */
	marks: string[];
	/** What a click on it selects: the part or jumper it is about, if any. */
	select: string | null;
	/** The compile's own warning this one says better, left out of the list beside it. */
	replaces?: string;
}

/** The compile's warnings, less those a mistake on the board says better. */
export function unreplaced(warnings: string[], mistakes: readonly BoardMistake[]): string[] {
	const replaced = new Set(mistakes.flatMap((m) => (m.replaces ? [m.replaces] : [])));
	return replaced.size === 0 ? warnings : warnings.filter((warning) => !replaced.has(warning));
}

/**
 * A strip is only unique on its board, so it is known by both: `bb1:12 a-e`,
 * `bb1:top +`. A socket of the Uno is a strip of one: `u1:D13`.
 */
export function stripKey(holder: string, strip: string): string {
	return `${holder}:${strip}`;
}

/** Something plugged into a strip: a part's leg or a jumper's end. */
type Occupant =
	| { kind: 'leg'; part: Instance; leg: string; pin: string; hole: string }
	| { kind: 'jumper'; jumper: Jumper; end: 'from' | 'to'; hole: string };

/** One conductor between two strips that is not a strip: a jumper, or legs joined inside a part. */
type Link =
	| { kind: 'jumper'; jumper: Jumper; a: string; b: string }
	| { kind: 'legs'; part: Instance; names: [string, string]; a: string; b: string }
	| { kind: 'pins'; part: Instance; names: [string, string]; a: string; b: string };

interface Plugged {
	boards: ReadonlySet<string>;
	instances: ReadonlyMap<string, Instance>;
	/** What is in each strip and socket, by `stripKey`. */
	occupants: Map<string, Occupant[]>;
	links: Link[];
}

/** The strip or socket an end is in, by `stripKey`; null in the air or in a hole that is not there. */
function nodeOf(plugged: Plugged, end: LegEnd): string | null {
	if (!('on' in end)) return null;
	if (plugged.boards.has(end.on)) {
		const strip = stripOf(end.hole);
		return strip ? stripKey(end.on, strip) : null;
	}
	return plugged.instances.has(end.on) ? stripKey(end.on, end.hole) : null;
}

function isSocket(plugged: Plugged, node: string): boolean {
	return !plugged.boards.has(node.slice(0, node.indexOf(':')));
}

/** Where everything is plugged in, and what joins one strip to another besides the strips. */
function plug(schematic: Schematic, breadboard: Breadboard): Plugged {
	const plugged: Plugged = {
		boards: new Set(breadboard.boards.map((board) => board.id)),
		instances: new Map(schematic.instances.map((instance) => [instance.id, instance] as const)),
		occupants: new Map(),
		links: []
	};
	const occupy = (node: string, occupant: Occupant) => {
		const list = plugged.occupants.get(node);
		if (list) list.push(occupant);
		else plugged.occupants.set(node, [occupant]);
	};

	for (const placement of breadboard.placements) {
		const part = plugged.instances.get(placement.part);
		const footprint = part && footprintFor(part);
		if (!part || !footprint) continue;
		const first = new Map<string, { leg: string; node: string }>();
		for (const leg of footprint.legs) {
			const end = placement.legs[leg.name];
			const node = end && nodeOf(plugged, end);
			if (!end || !node || !('on' in end)) continue;
			occupy(node, { kind: 'leg', part, leg: leg.name, pin: leg.pin, hole: end.hole });
			if (leg.pin === NO_PIN) continue;
			// Two legs on one pin are one conductor, as a push button's pairs are.
			const before = first.get(leg.pin);
			if (!before) first.set(leg.pin, { leg: leg.name, node });
			else if (before.node !== node) {
				plugged.links.push({ kind: 'legs', part, names: [before.leg, leg.name], a: before.node, b: node });
			}
		}
	}

	for (const jumper of breadboard.jumpers) {
		const from = nodeOf(plugged, jumper.from);
		const to = nodeOf(plugged, jumper.to);
		if (from && 'on' in jumper.from) occupy(from, { kind: 'jumper', jumper, end: 'from', hole: jumper.from.hole });
		if (to && 'on' in jumper.to) occupy(to, { kind: 'jumper', jumper, end: 'to', hole: jumper.to.hole });
		if (from && to && from !== to) plugged.links.push({ kind: 'jumper', jumper, a: from, b: to });
	}

	// A board's pins that are one copper, as the Uno's three GND pins are: its
	// sockets, or the strips its own pins are in.
	const placements = new Map(breadboard.placements.map((placement) => [placement.part, placement] as const));
	for (const instance of schematic.instances) {
		const legs = circuitBoard(instance.kind)?.plugs ? placements.get(instance.id)?.legs ?? {} : null;
		const nodeAt = (pin: string) => (legs ? legs[pin] && nodeOf(plugged, legs[pin]) : stripKey(instance.id, pin));
		for (const group of chipOf(instance.kind)?.joined ?? []) {
			const a = nodeAt(group[0]);
			for (const other of group.slice(1)) {
				const b = nodeAt(other);
				if (a && b && a !== b) plugged.links.push({ kind: 'pins', part: instance, names: [group[0], other], a, b });
			}
		}
	}
	return plugged;
}

/** How a hole or socket is printed: `c12`, `U1 13`. */
function holeName(plugged: Plugged, end: LegEnd): string {
	if (!('on' in end)) return later('the air');
	const holder = plugged.boards.has(end.on) ? undefined : plugged.instances.get(end.on);
	if (holder) return `${holder.name} ${socketPrint(holder, end.hole)}`;
	const board = boardNumber(plugged, end.on);
	return board ? later('{hole} of board {board}', { hole: end.hole, board }) : end.hole;
}

/** Which of several boards one is, from 1; null where there is but the one, which needs no number. */
function boardNumber(plugged: Plugged, id: string): number | null {
	return plugged.boards.size > 1 ? [...plugged.boards].indexOf(id) + 1 : null;
}

/** How a strip or socket is printed: `12 a-e`, `top +`, `U1 13`. */
function stripName(plugged: Plugged, node: string): string {
	const cut = node.indexOf(':');
	const holder = node.slice(0, cut);
	const name = node.slice(cut + 1);
	const instance = plugged.boards.has(holder) ? undefined : plugged.instances.get(holder);
	if (instance) return `${instance.name} ${socketPrint(instance, name)}`;
	const [side, sign] = name.split(' ');
	const strip = side === 'top' ? later('top {sign}', { sign }) : side === 'bottom' ? later('bottom {sign}', { sign }) : name;
	const board = boardNumber(plugged, holder);
	return board ? later('{strip} of board {board}', { strip, board }) : strip;
}

/** A rail as a sentence names it, `the top + rail`, or null for a strip that is not one. */
function railCalled(rail: string, board: number | null): string | null {
	const [side, sign] = rail.split(' ');
	const called = side === 'top' ? later('the top {sign} rail', { sign }) : side === 'bottom' ? later('the bottom {sign} rail', { sign }) : null;
	return called && board ? later('{strip} of board {board}', { strip: called, board }) : called;
}

/** A strip as a sentence names it: `strip 12 a-e`, `the top + rail`, `socket U1 13`. */
function inStrip(plugged: Plugged, node: string): string {
	const name = stripName(plugged, node);
	if (isSocket(plugged, node)) return later('socket {name}', { name });
	const cut = node.indexOf(':');
	return railCalled(node.slice(cut + 1), boardNumber(plugged, node.slice(0, cut))) ?? later('strip {name}', { name });
}

/** A leg as a sentence names it: `D1's cathode`, `BT1's minus lead`, `R1's leg a`. */
function legName(part: Instance, leg: string): string {
	const name = part.name;
	if (part.kind === 'led') {
		return leg === 'anode' ? later("{name}'s anode", { name }) : later("{name}'s cathode", { name });
	}
	if (part.kind === 'battery') {
		return leg === 'plus' ? later("{name}'s plus lead", { name }) : later("{name}'s minus lead", { name });
	}
	if (part.kind === 'potentiometer' && leg === 'wiper') return later("{name}'s wiper", { name });
	return later("{name}'s leg {leg}", { name, leg: legLabel(part, leg) });
}

/** Pins of a chip or a display that have nothing in their strips and need it. */
function openPins(part: Instance, layout: readonly string[], missing: readonly string[], strips: string[]): BoardMistake {
	const values = { part: part.name, pins: listed(missing.map((pin) => chipPin(layout, pin))) };
	const message =
		missing.length === 1
			? later('{part} needs a connection on pin {pins}.', values)
			: later('{part} needs a connection on pins {pins}.', values);
	return { id: `open:${part.id}`, message, strips, marks: [part.id], select: part.id };
}

/** A chip's pin as a sentence names it, by its number and its name: `16 (VDD)`. */
const chipPin = (layout: readonly string[], pin: string): string => `${layout.indexOf(pin) + 1} (${pin})`;

/** What to do about a supply pin of a chip. */
function supplyAdvice(layout: readonly string[], { leg, why, other }: SupplyFault): string {
	const pin = chipPin(layout, leg);
	if (why === 'joined') return later('Pins {pin} and {other} are joined.', { pin, other: chipPin(layout, other) });
	if (why === 'grounded') return later('Pin {pin} is on 0 V. Connect it to the supply.', { pin });
	if (leg === 'VEE') return later('Connect pin {pin} to the negative supply or to 0 V.', { pin });
	return leg === 'GND' || leg === 'VSS' ? later('Connect pin {pin} to 0 V.', { pin }) : later('Connect pin {pin} to the supply.', { pin });
}

/** A link as a sentence names it, read from `from`: `the jumper from c12 to c20`. */
function linkName(plugged: Plugged, link: Link, from: string): string {
	switch (link.kind) {
		case 'jumper': {
			const [near, far] = nodeOf(plugged, link.jumper.from) === from ? ['from', 'to'] as const : ['to', 'from'] as const;
			return later('the jumper from {start} to {end}', {
				start: holeName(plugged, link.jumper[near]),
				end: holeName(plugged, link.jumper[far])
			});
		}
		case 'legs':
			return later("{part}'s legs {first} and {second}", {
				part: link.part.name,
				first: link.names[0],
				second: link.names[1]
			});
		case 'pins':
			return later("{part}'s pins {first} and {second}", {
				part: link.part.name,
				first: link.names[0],
				second: link.names[1]
			});
	}
}

/** A part shorted by something else: `links` is what joins the two strips, empty when nothing plugged in does. */
function joinedBy(
	part: Instance,
	single: boolean,
	values: { part: string; start: string; end: string; links: string }
): string {
	if (part.kind === 'pushbutton') {
		if (!values.links) return later('{part} is always closed: its sides are in {start} and {end}, and these are joined.', values);
		return single
			? later('{part} is always closed: its sides are in {start} and {end}, and {links} joins them.', values)
			: later('{part} is always closed: its sides are in {start} and {end}, and {links} join them.', values);
	}
	if (part.kind === 'battery') {
		if (!values.links) return later('{part} is shorted: its leads are in {start} and {end}, and these are joined.', values);
		return single
			? later('{part} is shorted: its leads are in {start} and {end}, and {links} joins them.', values)
			: later('{part} is shorted: its leads are in {start} and {end}, and {links} join them.', values);
	}
	if (!values.links) return later('{part} is shorted: its legs are in {start} and {end}, and these are joined.', values);
	return single
		? later('{part} is shorted: its legs are in {start} and {end}, and {links} joins them.', values)
		: later('{part} is shorted: its legs are in {start} and {end}, and {links} join them.', values);
}

/**
 * The fewest links from any of `from` to any of `to`, each with the strip it
 * is crossed from, leaving out the links inside the part `except`; null when
 * none join them.
 */
function pathBetween(
	plugged: Plugged,
	from: readonly string[],
	to: ReadonlySet<string>,
	except: string
): Array<{ link: Link; at: string }> | null {
	const adjacent = new Map<string, Link[]>();
	for (const link of plugged.links) {
		if (link.kind !== 'jumper' && link.part.id === except) continue;
		for (const node of [link.a, link.b]) {
			const list = adjacent.get(node);
			if (list) list.push(link);
			else adjacent.set(node, [link]);
		}
	}
	const came = new Map<string, { link: Link; at: string } | null>(from.map((node) => [node, null] as const));
	const queue = [...from];
	for (let i = 0; i < queue.length; i++) {
		const node = queue[i];
		if (to.has(node)) {
			const path: Array<{ link: Link; at: string }> = [];
			for (let step = came.get(node); step; step = came.get(step.at)) path.unshift(step);
			return path;
		}
		for (const link of adjacent.get(node) ?? []) {
			const next = link.a === node ? link.b : link.a;
			if (came.has(next)) continue;
			came.set(next, { link, at: node });
			queue.push(next);
		}
	}
	return null;
}

/** Nets joined through parts, for asking what a net can reach; `skip` leaves one part out. */
function reach(connectivity: Connectivity, schematic: Schematic, skip: string | null): (net: number) => number {
	const parent = connectivity.nets.map((_, i) => i);
	const find = (i: number): number => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]];
		return i;
	};
	for (const instance of schematic.instances) {
		// A module takes its power from the board, and gives none.
		if (instance.id === skip || moduleOf(instance.kind)) continue;
		// A board's supplies, ground, driven ports and pulled-up pins are all
		// held against its 0 V; VIN and AREF are held by nothing, and join nothing.
		const board = chipOf(instance.kind)?.board ? boardSources(instance.kind) : null;
		const nets = definitionFor(instance)
			.pins.filter((pin) => !board || board.has(pin.name))
			.map((pin) => connectivity.netOfPin.get(pinKey(instance.id, pin.name)))
			.filter((net): net is number => net !== undefined);
		for (const net of nets.slice(1)) parent[find(net)] = find(nets[0]);
	}
	return find;
}

/**
 * The pins of a board on its cable, as the Uno is, that can power a rail:
 * its supplies and ground, the port pins its program drives, and a pin it
 * pulls up, as RESET. Not VIN or AREF, which nothing on the board holds.
 */
function boardSources(kind: string): ReadonlySet<string> {
	const chip = chipOf(kind);
	const pins = new Set<string>();
	if (!chip?.board) return pins;
	if (chip.power) {
		for (const rail of Object.keys(chip.power.rails)) pins.add(rail);
		pins.add(chip.power.ground);
	}
	for (const block of chip.blocks ?? []) {
		for (const port of block.ports ?? []) pins.add(block.legs?.[port] ?? port);
	}
	for (const pin of Object.keys(chip.pullUps ?? {})) pins.add(pin);
	for (const group of chip.joined ?? []) if (group.some((pin) => pins.has(pin))) group.forEach((pin) => pins.add(pin));
	return pins;
}

/** Can this pin power a rail: a battery's, a supply's, the reference, or a board's that drives? */
function powers(instance: Instance, pin: string): boolean {
	if (instance.kind === 'battery' || instance.kind === SUPPLY_KIND || instance.kind === 'supply' || instance.kind === 'ground' || instance.kind === MB102_KIND) return true;
	// An L298N's 78M05 feeds what its 5 V terminal is wired to, and its ground is one.
	if (instance.kind === L298N_KIND) return pin === 'GND' || (pin === '5V' && String(instance.params.regulator ?? 'fitted') === 'fitted');
	// The pattern generator's ground lead makes the rail it is on 0 V.
	if (instance.kind === PATTERN_KIND) return pin === 'GND';
	// So does a curve tracer's E.
	if (instance.kind === TRACER_KIND) return pin === 'E';
	// A generator can feed a rail: that is what its output is for.
	if (instance.kind === GENERATOR_KIND) return pin === 'OUT';
	// On a carrier: a source, what comes out of a gate or an op-amp, and whatever is in a subcircuit.
	if (isCarried(instance.kind)) {
		const drives = definitionFor(instance).pins.find(({ name }) => name === pin);
		return drives?.direction === 'out' || (drives?.direction === 'inout' && (instance.kind !== 'opamp' || pin === 'out'));
	}
	return boardSources(instance.kind).has(pin);
}

/**
 * The mistakes on a board that can be seen without running it: shorts,
 * a button turned the wrong way, floating legs and jumper ends, rails with
 * nothing powering them, and batteries with no path to 0 V.
 */
export function findMistakes(schematic: Schematic, whole: Breadboard, board: CompiledBreadboard): BoardMistake[] {
	// A probe only measures: it can be in a part's way no more than a part can be in its.
	const probes = new Set(schematic.instances.filter((i) => i.kind === 'probe').map((i) => i.id));
	const breadboard = { ...whole, placements: whole.placements.filter((p) => !probes.has(p.part)) };
	const plugged = plug(schematic, breadboard);
	const { connectivity } = board.compiled;
	const mistakes: BoardMistake[] = [];
	const occupants = (node: string) => plugged.occupants.get(node) ?? [];

	// Each placed part's legs, by pin: the strips they are in, and those in the air.
	const placed = breadboard.placements.flatMap((placement) => {
		const part = plugged.instances.get(placement.part);
		const footprint = part && footprintFor(part);
		if (!part || !footprint) return [];
		const pins = new Map<string, { legs: string[]; nodes: string[] }>();
		const air: string[] = [];
		const spare: Array<{ leg: string; node: string }> = [];
		for (const leg of footprint.legs) {
			const end = placement.legs[leg.name];
			const node = end && nodeOf(plugged, end);
			// A leg with no end stored, as one left in a socket of a deleted Uno, is out of any hole too.
			if (!end || !('on' in end)) air.push(leg.name);
			if (!node) continue;
			if (leg.pin === NO_PIN) {
				spare.push({ leg: leg.name, node });
				continue;
			}
			const entry = pins.get(leg.pin) ?? { legs: [], nodes: [] };
			entry.legs.push(leg.name);
			if (!entry.nodes.includes(node)) entry.nodes.push(node);
			pins.set(leg.pin, entry);
		}
		return [{ part, pins, air, spare }];
	});

	// What a bench has no room for, as a board saved before this was refused can have it.
	const bodies = bodiesOn(schematic, breadboard);
	const used = [
		...breadboard.placements.flatMap((p) => Object.values(p.legs).map((end) => ({ end, id: p.part }))),
		...breadboard.jumpers.flatMap((j) => [j.from, j.to].map((end) => ({ end, id: j.id })))
	];
	bodies.forEach(({ part, body }, i) => {
		for (const { end, id } of used) {
			if (id === part.id || !('on' in end)) continue;
			const at = placeOf(breadboard, end);
			if (!at || !covers(body, at)) continue;
			const message = later('{hole} is under {part}. Nothing can be plugged in there.', { hole: end.hole, part: part.name });
			mistakes.push({ id: `under:${part.id}:${id}:${end.hole}`, message, strips: [], marks: [part.id, id], select: id });
		}
		for (const other of bodies.slice(i + 1)) {
			if (!clash(body, other.body)) continue;
			const message = later('{part} and {other} are in the same space. Move one of them.', { part: part.name, other: other.part.name });
			mistakes.push({ id: `clash:${part.id}:${other.part.id}`, message, strips: [], marks: [part.id, other.part.id], select: part.id });
		}
	});

	// Shorts: a two-pin part whose pins are one conductor.
	for (const { part, pins } of placed) {
		// No current goes through a gate: one with its pins joined is a circuit, if a strange one.
		if (isCarried(part.kind) && definitionFor(part).pins.every((pin) => pin.domain === 'digital')) continue;
		const names = definitionFor(part).pins.map((pin) => pin.name);
		// The compile's warning speaks of a wire, and a board has none.
		if (names.length > 2) {
			const nets = new Set(names.map((name) => connectivity.netOfPin.get(pinKey(part.id, name))));
			if (nets.size === 1 && !nets.has(undefined)) {
				const message = later('All legs of {part} are joined, so no current goes through it.', { part: part.name });
				mistakes.push({ id: `short:${part.id}`, message, strips: [], marks: [part.id], select: part.id, replaces: shortedWarning(part.name) });
			}
		}
		if (names.length !== 2) continue;
		const [one, two] = names.map((name) => pins.get(name));
		if (!one || !two) continue;
		const shared = one.nodes.find((node) => two.nodes.includes(node));
		const net = connectivity.netOfPin.get(pinKey(part.id, names[0]));
		const sameNet = net !== undefined && net === connectivity.netOfPin.get(pinKey(part.id, names[1]));
		const replaces = sameNet ? shortedWarning(part.name) : undefined;
		if (shared) {
			const where = inStrip(plugged, shared);
			const message =
				part.kind === 'pushbutton'
					? later('{part} is always closed: a leg of each side is in {where}. Turn it a quarter turn.', { part: part.name, where })
					: part.kind === 'battery'
						? later('Both leads of {part} are in {where}. This shorts the battery.', { part: part.name, where })
						: part.kind === 'vsource' || part.kind === 'ccvs'
							? later('Both legs of {part} are in {where}. This shorts the source.', { part: part.name, where })
							: later('Both legs of {part} are in {where}, so no current goes through it.', { part: part.name, where });
			mistakes.push({ id: `short:${part.id}`, message, strips: [shared], marks: [part.id], select: part.id, replaces });
			continue;
		}
		if (!sameNet) continue;
		const path = pathBetween(plugged, one.nodes, new Set(two.nodes), part.id);
		const start = path?.[0]?.at ?? one.nodes[0];
		const last = path?.[path.length - 1];
		const end = last ? (last.link.a === last.at ? last.link.b : last.link.a) : two.nodes[0];
		// One jumper joins them; two jumpers, or a part's two legs, join them.
		const single = path?.length === 1 && path[0].link.kind === 'jumper';
		const message = joinedBy(part, single, {
			part: part.name,
			start: stripName(plugged, start),
			end: stripName(plugged, end),
			links: listed((path ?? []).map((step) => linkName(plugged, step.link, step.at)))
		});
		const marks = [part.id];
		for (const step of path ?? []) {
			const id = step.link.kind === 'jumper' ? step.link.jumper.id : step.link.part.id;
			if (!marks.includes(id)) marks.push(id);
		}
		mistakes.push({ id: `short:${part.id}`, message, strips: [start, end], marks, select: part.id, replaces });
	}

	/** Whether nothing else is in the strips a pin is in. */
	const alone = (part: Instance, pin: string, nodes: readonly string[]): boolean =>
		nodes.every(
			(node) => !isSocket(plugged, node) && occupants(node).every((o) => o.kind === 'leg' && o.part.id === part.id && o.pin === pin)
		);

	/** What a chip has to have: its supply, and then a level on each input its used outputs come from. */
	const chipMistakes = (
		part: Instance,
		layout: readonly string[],
		pins: ReadonlyMap<string, { nodes: string[] }>,
		open: (pin: string) => boolean
	): BoardMistake[] => {
		const stripsOf = (names: readonly string[]) => names.flatMap((name) => pins.get(name)?.nodes ?? []);
		const faults = supplyFaults(part, board.lowered.schematic, connectivity);
		if (faults.length > 0) {
			return [
				{
					id: `power:${part.id}`,
					message: sentences([later('{part} has no power.', { part: part.name }), ...faults.map((fault) => supplyAdvice(layout, fault))]),
					strips: stripsOf(faults.map((fault) => fault.leg)),
					marks: [part.id],
					select: part.id,
					replaces: unpoweredWarning(part.name, faults[0])
				}
			];
		}
		const missing = needed(chipOf(part.kind)!, open);
		return missing.length === 0 ? [] : [openPins(part, layout, missing, stripsOf(missing))];
	};

	/** What a display has to have: a way out of each of its LEDs that has a way in. */
	const displayMistakes = (part: Instance, pins: ReadonlyMap<string, { nodes: string[] }>, open: (pin: string) => boolean): BoardMistake[] => {
		const missing = unlit(part.kind, open);
		if (missing.length === 0) return [];
		const names = displayOf(part.kind)!.legs.map(({ pin }) => pin);
		return [openPins(part, names, missing, missing.flatMap((pin) => pins.get(pin)?.nodes ?? []))];
	};

	// Floating legs: one in the air, or a pin whose strips have nothing else in them.
	for (const { part, pins, air, spare } of placed) {
		// A Nano off the end of a board is one mistake, not one for each of its pins, and it needs nothing on most of them.
		const dip = dipOf(part.kind);
		const carrier = carrierOf(lookOf(part));
		if (air.length > 0 && (packageOf(part.kind) || circuitBoard(part.kind) || carrier)) {
			const message = later('{part} has pins in no hole. Move it along the board.', { part: part.name });
			mistakes.push({ id: `air:${part.id}`, message, strips: [], marks: [part.id], select: part.id });
			continue;
		}
		const inStrips = [...pins.values()].flatMap(({ nodes }) => nodes);
		if (turnOf(part.kind) === 180 && new Set(inStrips).size < inStrips.length) {
			const oneRow = carrier?.pins.every(({ y }) => y === carrier.pins[0].y);
			const message = oneRow
				? later('{part} has its pins in one rail, so they are joined. Put it in rows a to j.', { part: part.name })
				: later('{part} is not across the channel, so its pins are joined. Put a row of pins on each side.', { part: part.name });
			const shared = [...new Set(inStrips.filter((node, i) => inStrips.indexOf(node) !== i))];
			mistakes.push({ id: `across:${part.id}`, message, strips: shared, marks: [part.id], select: part.id });
			continue;
		}
		if (dip) {
			mistakes.push(...chipMistakes(part, dip.layout, pins, (pin) => alone(part, pin, pins.get(pin)?.nodes ?? [])));
			continue;
		}
		if (displayOf(part.kind)) {
			mistakes.push(...displayMistakes(part, pins, (pin) => alone(part, pin, pins.get(pin)?.nodes ?? [])));
			continue;
		}
		// A leg the simulation has nothing on: what is wired to it goes nowhere.
		for (const { leg, node } of spare) {
			if (occupants(node).every((o) => o.kind === 'leg' && o.part.id === part.id)) continue;
			const message = later('{leg} is not used. Connect to another leg.', { leg: legName(part, leg) });
			mistakes.push({ id: `spare:${part.id}:${leg}`, message, strips: [node], marks: [part.id], select: part.id });
		}
		// An output of a gate need not go anywhere, nor a pin of a subcircuit, whose maker alone knows which are needed.
		const optional = !carrier
			? (chipOf(part.kind)?.optional ?? [])
			: definitionFor(part).pins.flatMap(({ name, direction }) => (direction === 'out' || part.kind.startsWith(SUBCIRCUIT_PREFIX) ? [name] : []));
		for (const leg of air) {
			const message = later('{leg} is not plugged in.', { leg: legName(part, leg) });
			mistakes.push({ id: `air:${part.id}:${leg}`, message, strips: [], marks: [part.id], select: part.id });
		}
		for (const [pin, { legs, nodes }] of pins) {
			if (optional.includes(pin)) continue;
			if (!alone(part, pin, nodes)) continue;
			if (part.kind === RGB_KIND && spareColour(pin, (name) => alone(part, name, pins.get(name)?.nodes ?? []))) continue;
			const strips = listed(nodes.map((node) => stripName(plugged, node)));
			const message =
				legs.length === 1
					? later('{leg} is in {strip} and nothing else is.', {
							leg: legName(part, legs[0]),
							strip: inStrip(plugged, nodes[0])
						})
					: part.kind === 'battery'
						? later("{part}'s leads {legs} are in {strips}, and nothing else is.", {
								part: part.name,
								legs: listed(legs),
								strips
							})
						: later("{part}'s legs {legs} are in {strips}, and nothing else is.", {
								part: part.name,
								legs: listed(legs),
								strips
							});
			mistakes.push({ id: `alone:${part.id}:${pin}`, message, strips: nodes, marks: [part.id], select: part.id });
		}
	}

	// Jumper ends with nothing beside them, and the nearest thing a hole away.
	for (const jumper of breadboard.jumpers) {
		const ends = [
			['from', 'to'],
			['to', 'from']
		] as const;
		if (!('on' in jumper.from) && !('on' in jumper.to)) {
			const message = later('A jumper is not plugged in.');
			mistakes.push({ id: `air:${jumper.id}`, message, strips: [], marks: [jumper.id], select: jumper.id });
			continue;
		}
		for (const [near, far] of ends) {
			const end = jumper[near];
			const other = holeName(plugged, jumper[far]);
			if (!('on' in end)) {
				mistakes.push({
					id: `air:${jumper.id}:${near}`,
					message: later('One end of the jumper from {other} is not plugged in.', { other }),
					strips: [],
					marks: [jumper.id],
					select: jumper.id
				});
				continue;
			}
			const node = nodeOf(plugged, end);
			if (!node || isSocket(plugged, node) || occupants(node).length > 1) continue;
			const beside = besideHole(plugged, end, node);
			mistakes.push({
				id: `alone:${jumper.id}:${near}`,
				message: sentences([
					later('The jumper from {other} ends in {hole}, where nothing else is.', { other, hole: end.hole }),
					...(beside ? [beside] : [])
				]),
				strips: [node],
				marks: [jumper.id],
				select: jumper.id
			});
		}
	}

	// Rails with something in them and no path to anything that powers them.
	const reached = reach(connectivity, board.lowered.schematic, null);
	const powered = new Set<number>();
	for (const net of connectivity.nets) {
		if (net.isGround || net.pins.some((ref) => powers(ref.instance, ref.pin.name))) powered.add(reached(net.index));
	}
	for (const id of plugged.boards) {
		for (const [side, sign] of [
			['top', '+'],
			['top', '-'],
			['bottom', '+'],
			['bottom', '-']
		] as Array<[Side, Sign]>) {
			const rail = `${side} ${sign}`;
			const node = stripKey(id, rail);
			const inRail = occupants(node);
			// A leg or a jumper end alone in a rail is said as that. Otherwise the
			// rail matters when a part is on its net, in it or through a jumper.
			if (inRail.length < 2) continue;
			const net = board.holeNet.get(holeKey(id, railName(side, sign, 1)));
			if (net === undefined || powered.has(reached(net))) continue;
			if (!connectivity.nets[net]?.pins.some((ref) => ref.instance.id !== LOWERED_GROUND)) continue;
			// Nothing joins boards but jumpers: a second board's rails are said to be its own.
			const number = boardNumber(plugged, id);
			mistakes.push({
				id: `rail:${node}`,
				message: number
					? side === 'top'
						? later('The top {sign} rail of board {board} is not connected to anything that powers it.', { sign, board: number })
						: later('The bottom {sign} rail of board {board} is not connected to anything that powers it.', { sign, board: number })
					: side === 'top'
						? later('The top {sign} rail is not connected to anything that powers it.', { sign })
						: later('The bottom {sign} rail is not connected to anything that powers it.', { sign }),
				strips: [node],
				marks: [],
				select: null
			});
		}
	}

	// A battery or a voltage source whose minus reaches 0 V through no part but itself.
	for (const { part, pins } of placed) {
		if ((part.kind !== 'battery' && part.kind !== 'vsource') || part.id === board.lowered.reference) continue;
		const minus = connectivity.netOfPin.get(pinKey(part.id, 'minus'));
		if (minus === undefined) continue;
		const find = reach(connectivity, board.lowered.schematic, part.id);
		const target = find(minus);
		if (connectivity.nets.some((net) => net.isGround && find(net.index) === target)) continue;
		mistakes.push({
			id: `ground:${part.id}`,
			message: later('{part} is not connected to 0 V.', { part: part.name }),
			strips: pins.get('minus')?.nodes ?? [],
			marks: [part.id],
			select: part.id
		});
	}

	return mistakes;
}

/**
 * What is a hole away from an end with nothing beside it, as a sentence: the
 * part in the strip next to it (`R1 is in c12.`), or a jumper's end, nearest
 * first. Null when nothing is.
 */
function besideHole(plugged: Plugged, end: { on: string; hole: string }, node: string): string | null {
	const at = holeOffset(end.hole);
	if (!at) return null;
	let best: { occupant: Occupant; distance: number } | null = null;
	for (const [dx, dy] of [
		[-PITCH, 0],
		[PITCH, 0],
		[0, -PITCH],
		[0, PITCH]
	]) {
		const hole = holeAtOffset({ x: at.x + dx, y: at.y + dy });
		const strip = hole && stripOf(hole);
		const next = strip && stripKey(end.on, strip);
		if (!next || next === node) continue;
		for (const occupant of plugged.occupants.get(next) ?? []) {
			const place = holeOffset(occupant.hole)!;
			// A leg before a jumper end at the same distance: a part is what a jumper is meant to reach.
			const distance = Math.hypot(place.x - at.x, place.y - at.y) + (occupant.kind === 'leg' ? 0 : 0.5);
			if (!best || distance < best.distance) best = { occupant, distance };
		}
	}
	if (!best) return null;
	const { occupant } = best;
	return occupant.kind === 'leg' 
		? later('{part} is in {hole}.', { part: occupant.part.name, hole: occupant.hole })
		: later('A jumper is in {hole}.', { hole: occupant.hole });
}

/** A voltage as a mistake says it: to a tenth of a volt, `5 V`, `0 V`. */
const volts = (value: number) => formatWithUnit(Math.round(value * 10) / 10 + 0, 'V', 3);

/** How far the short leg may be above the long one before the LED is taken to be in backwards. */
const REVERSED = 1;

/**
 * LEDs the wrong way round at the instant shown: the cathode above the anode
 * by more than a volt. `voltage` reads a net at that instant, or undefined
 * for one the run does not have.
 */
export function reversedLeds(
	schematic: Schematic,
	breadboard: Breadboard,
	board: CompiledBreadboard,
	voltage: (net: number) => number | undefined
): BoardMistake[] {
	const plugged = plug(schematic, breadboard);
	const { connectivity } = board.compiled;
	const mistakes: BoardMistake[] = [];
	for (const placement of breadboard.placements) {
		const part = plugged.instances.get(placement.part);
		if (part?.kind !== 'led') continue;
		const anode = connectivity.netOfPin.get(pinKey(part.id, 'anode'));
		const cathode = connectivity.netOfPin.get(pinKey(part.id, 'cathode'));
		if (anode === undefined || cathode === undefined || anode === cathode) continue;
		const high = voltage(cathode);
		const low = voltage(anode);
		if (high === undefined || low === undefined || !(high - low > REVERSED)) continue;
		const strips = [placement.legs.anode, placement.legs.cathode]
			.map((end) => end && nodeOf(plugged, end))
			.filter((node): node is string => !!node);
		mistakes.push({
			id: `reversed:${part.id}`,
			message: later(
				'{part} is the wrong way round: its long leg is at {anode} and its short leg at {cathode}.',
				{ part: part.name, anode: volts(low), cathode: volts(high) }
			),
			strips,
			marks: [part.id],
			select: part.id
		});
	}
	return mistakes;
}
