/**
 * A schematic and a breadboard kept as two drawings of one circuit: what is
 * edited on the one in view is carried to the other when it is gone to.
 *
 * The one in view is right, whatever the other says. The two are compared
 * through `translate`, which says what each part of the schematic is on a board
 * and what its pins are joined to; only what differs is changed, so a part, a
 * wire and a jumper that were put somewhere by hand stay there. Each carry is
 * checked as a new board is (`boardMismatch`), and one that fails is not used:
 * null says that the other drawing has to be made again.
 */

import { later } from '../i18n';
import { registerBlocks } from '../schematic/blocks';
import {
	BLOCK_PREFIX,
	LABEL_TAG,
	blockOf,
	chipOf,
	definitionFor,
	isGroundName,
	netNameOf,
	nextName,
	pinPosition,
	type BlockDef,
	type Instance,
	type Schematic
} from '../schematic/model';
import { buildConnectivity, mapProbePins, pinKey, probePin, type Connectivity } from '../schematic/nets';
import { instanceBounds } from '../schematic/scene';
import { positiveSupply } from '../schematic/chip-kinds';
import { SUPPLY_KIND, SUPPLY_LEGS } from '../schematic/instruments';
import { ZERO, boardMismatch, clipProbes, flatten, missing, sameValues, toBoardPin, translate, type Flat, type Known, type Translation } from './from-schematic';
import { holeKey, lowerBreadboard, type Breadboard } from './lower';
import { mendBoard } from './mend-board';
import { joinedAlike, mendSheet } from './mend-sheet';
import { placeOnNet } from './schematic';
import { footprintFor } from './footprints';
import { CHIPS_OWN, readTwin, type Twins } from './twins';

export { boardFromSchematic, conversionSteps } from './from-schematic';
export { drawBoard } from './schematic';

/** A breadboard and the parts on it. */
export interface BoardSide {
	schematic: Schematic;
	breadboard: Breadboard;
}

const copy = <T>(value: T): T => structuredClone(value);
const knownOf = (board: BoardSide, twins: Twins): Known => ({ twins, parts: new Map(board.schematic.instances.map((i) => [i.id, i])) });
/** What both have of their own: the definitions of blocks and of imported parts. */
const library = ({ blocks, subcircuits }: Schematic) => ({ blocks, subcircuits });

/** The legs of a part, to tell whether it still goes in the same holes. */
const legsOf = (part: Instance) => JSON.stringify([footprintFor(part)?.shape, footprintFor(part)?.legs]);

function joinedOn(board: BoardSide): Connectivity {
	const lowered = lowerBreadboard(board.schematic, board.breadboard);
	return buildConnectivity(lowered.schematic, lowered.ties);
}

/** The source that the chips of the schematic's gates are on, or with none the switches of its toggles: its path there, and its volts here. */
function feedOf({ schematic: { instances } }: BoardSide, twins: Twins, { netOfPin }: Connectivity): { path: string; volts: number } | undefined {
	const chip = instances.find((i) => twins[i.id] && chipOf(i.kind)) ?? instances.find((i) => i.kind === 'spdt');
	const supply = chip && (chip.kind === 'spdt' ? 'no' : positiveSupply(chipOf(chip.kind)!));
	const net = supply && netOfPin.get(pinKey(chip.id, supply));
	for (const source of net === undefined ? [] : instances) {
		const legs = source.kind === 'battery' ? [['plus', 'voltage']] : source.kind === SUPPLY_KIND ? [[SUPPLY_LEGS[0][0], 'voltage'], [SUPPLY_LEGS[1][0], 'voltage2']] : [];
		for (const [n, [leg, volts]] of legs.entries()) {
			if (netOfPin.get(pinKey(source.id, leg)) !== net) continue;
			const ref = (twins[source.id] ?? [source.id]).find((one) => one !== null && readTwin(one).at === n);
			return ref ? { path: readTwin(ref).path, volts: Number(source.params[volts]) } : undefined;
		}
	}
	return undefined;
}

/** Why the two are not one circuit, or null when they are. A leg in the air is for the board to say. */
export function differs(sheet: Schematic, board: BoardSide, twins: Twins, logic: string): string | null {
	return boardMismatch(sheet, { ...board, twins, logic }, { loose: true, feeds: feedOf(board, twins, joinedOn(board))?.path });
}

/** The board's connectivity, and the name the schematic's side has for each of its nets. */
function netsOf(board: BoardSide, { nets }: Translation): { found: Connectivity; nameOf: (net: number | undefined) => string | undefined } {
	const found = joinedOn(board);
	return {
		found,
		nameOf: (net) => {
			for (const ref of net === undefined ? [] : found.nets[net].pins) {
				const name = nets.get(pinKey(ref.instance.id, ref.pin.name));
				if (name !== undefined) return name;
			}
			return undefined;
		}
	};
}

/** The nets of the schematic by the name both sides have for them. */
function sheetNets({ connectivity }: Flat, { pins, nets, absorbed }: Translation): Map<string, number[]> {
	const here = new Map<string, number[]>();
	const names = [...[...pins].map(([key, to]) => [key, nets.get(pinKey(to.part, to.pin))] as const), ...absorbed];
	for (const [key, name] of names) {
		const net = connectivity.netOfPin.get(key);
		if (name !== undefined && net !== undefined) here.set(name, [...(here.get(name) ?? []), net]);
	}
	return here;
}

/**
 * The board with what was edited on the schematic, or why it cannot be one; null
 * when it has to be made again.
 */
export function boardFollows(sheet: Schematic, board: BoardSide, twins: Twins, logic: string, newId: () => string): (BoardSide & { twins: Twins }) | { refused: string } | null {
	const known = knownOf(board, twins);
	const flat = flatten(sheet, known);
	if (flat.cycles.length > 0) return { refused: later('{name} is placed inside itself. Delete the copy inside it.', { name: flat.cycles[0] }) };
	const feed = feedOf(board, twins, joinedOn(board));
	const source = feed && flat.drawing.instances.find((i) => (flat.paths.get(i.id) ?? i.id) === feed.path);
	const volts = source && Math.abs(Number(source.params.voltage ?? source.params.value));
	// Chips stay on the source they are on, unless it is made one they cannot take.
	const stays = volts === feed?.volts || volts === 5 || volts === 3.3;
	const translation = translate(flat, logic, stays ? { ...known, feeds: feed?.path } : known);
	const without = missing(translation);
	if (without) return { refused: without };

	const probes = board.schematic.instances.filter((i) => i.kind === 'probe');
	const parts = board.schematic.instances.filter((i) => i.kind !== 'probe');
	const wanted = new Map(translation.instances.map((i) => [i.id, i]));
	const there = new Set(parts.map((i) => i.id));
	const instances: Instance[] = [
		...parts.flatMap((part) => {
			const now = wanted.get(part.id);
			return now ? [now.kind === part.kind ? { ...part, name: now.name, params: { ...now.params } } : now] : [];
		}),
		...translation.instances.filter((i) => !there.has(i.id))
	];
	const clips = new Set(probes.map((i) => i.id));
	const bare: BoardSide = {
		schematic: { ...board.schematic, ...library(sheet), instances },
		breadboard: { ...board.breadboard, placements: board.breadboard.placements.filter((p) => !clips.has(p.part)) }
	};
	const clipped = board.breadboard.placements.filter((p) => clips.has(p.part));
	const fits = instances.length === parts.length && instances.every((part, i) => part.kind === parts[i].kind && legsOf(part) === legsOf(parts[i]));
	if (!fits || differs(sheet, bare, translation.twins, logic)) {
		const holes = clipped.flatMap((p) => Object.values(p.legs).flatMap((end) => ('on' in end ? [holeKey(end.on, end.hole)] : [])));
		const mended = mendBoard({ ...board.schematic, instances: parts }, bare.breadboard, { ...translation, instances, ground: ZERO }, new Set(holes), newId);
		if (!mended) return null;
		bare.breadboard = mended;
	}
	const probed = { schematic: { ...bare.schematic, instances: [...instances, ...probes] }, breadboard: { ...bare.breadboard, placements: [...bare.breadboard.placements, ...clipped] } };
	const { found, nameOf } = netsOf(probed, translation);
	const shown = sheetNets(flat, translation);
	const tags = clipProbes(flat, translation, bare.breadboard, newId, {
		probes,
		placements: clipped,
		twins,
		// The supply of the chips can be on the board alone: a probe there is on nothing of the schematic.
		netOf: (probe) => {
			const name = nameOf(found.netOfPin.get(pinKey(probe, 'p')));
			return name !== undefined && shown.has(name) ? name : undefined;
		}
	});
	const next = {
		schematic: { ...bare.schematic, instances: [...instances, ...tags.probes] },
		breadboard: { ...bare.breadboard, placements: [...bare.breadboard.placements, ...tags.placements] },
		twins: { ...translation.twins, ...tags.twins }
	};
	return differs(sheet, next, next.twins, logic) ? null : next;
}

/** A name for a block made out of another: the same, with the next number. */
function nextBlockName(blocks: readonly BlockDef[], name: string): string {
	const taken = new Set(blocks.map((b) => b.name));
	for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`)) return `${name} ${n}`;
}

/**
 * The part at a path of the schematic, to be changed in place. One inside a
 * block that is placed more than once gets a block of its own first: the other
 * copies stay as they are.
 */
function partAt(sheet: Schematic, path: string, newId: () => string): Instance | undefined {
	const [first, ...inside] = path.split('/');
	let part = sheet.instances.find((i) => i.id === first);
	for (const id of inside) {
		let block = part && blockOf(sheet, part.kind);
		if (!part || !block) return undefined;
		const kind = part.kind;
		const copies = [...sheet.instances, ...(sheet.blocks ?? []).flatMap((b) => b.instances)].filter((i) => i.kind === kind).length;
		if (copies > 1) {
			block = { ...copy(block), id: newId(), name: nextBlockName(sheet.blocks ?? [], block.name) };
			sheet.blocks = [...(sheet.blocks ?? []), block];
			part.kind = BLOCK_PREFIX + block.id;
		}
		part = block.instances.find((i) => i.id === id);
	}
	return part;
}

/** The values of a source that gives what a generator is set to. Whether it does is for the check to say. */
function sourceFrom({ params }: Instance): Instance['params'] | null {
	const [amplitude, offset] = [Number(params.amplitude), Number(params.offset)];
	if (params.waveform === 'sine' && amplitude === 0) return { waveform: 'dc', value: offset };
	if (params.waveform === 'sine') return { waveform: 'sine', value: amplitude / 2, offset, frequency: params.frequency };
	if (params.waveform === 'square') return { waveform: 'pulse', value: amplitude, offset: offset - amplitude / 2, frequency: params.frequency, duty: params.duty };
	return null;
}

/** Set the parts of the schematic that `now`, a part of the board, stands for to what it is set to. False when they cannot be. */
function setSources(sheet: Schematic, now: Instance, refs: readonly string[], newId: () => string): boolean {
	for (const ref of refs) {
		const { path, at } = readTwin(ref);
		if (path === CHIPS_OWN) continue;
		const source = partAt(sheet, path, newId);
		if (!source) return false;
		const sign = (key: string) => (Number(source.params[key]) < 0 ? -1 : 1);
		if (now.kind === 'battery' || now.kind === SUPPLY_KIND) {
			const volts = Number(now.params[at === 0 ? 'voltage' : 'voltage2']);
			const key = source.kind === 'supply' ? 'voltage' : 'value';
			source.params[key] = sign(key) * volts;
		} else if (now.kind === 'spdt' && source.kind === 'toggle') {
			source.params.state = now.params.start === 'closed' ? 'high' : 'low';
		} else if (now.kind === 'generator' && source.kind === 'clock') {
			source.params = { ...source.params, frequency: now.params.frequency, duty: now.params.duty };
		} else if (now.kind === 'generator' && source.kind === 'vsource') {
			const set = sourceFrom(now);
			if (!set) return false;
			source.params = { ...source.params, ...set };
		} else return false;
	}
	return true;
}

/**
 * The schematic with what was edited on the board, or null when it has to be
 * drawn again. `logic` is the family the two were last the same in.
 */
export function sheetFollows(board: BoardSide, before: Schematic, twins: Twins, logic: string, newId: () => string): SheetSide | null {
	let sheet: Schematic = { ...copy(before), ...copy(library(board.schematic)) };
	registerBlocks(sheet);
	const found = joinedOn(board);
	const parts = new Map(board.schematic.instances.flatMap((i) => (i.kind === 'probe' ? [] : [[i.id, i]])));
	const meaning = () => {
		const known: Known = { ...knownOf(board, twins), feeds: feedOf(board, twins, found)?.path };
		const flat = flatten(sheet, known);
		return flat.cycles.length > 0 ? null : { flat, translation: translate(flat, logic, known) };
	};
	let says = meaning();
	if (!says) return null;
	const alike = ({ translation }: NonNullable<typeof says>) =>
		translation.instances.length === parts.size && translation.instances.every((i) => parts.get(i.id)?.kind === i.kind) && joinedAlike(found, translation);
	if (!alike(says)) {
		const mended = mendSheet(sheet, { parts, found, twins }, says.flat, says.translation, newId);
		if (!mended) return null;
		sheet = mended.schematic;
		twins = mended.twins;
		says = meaning();
		if (!says || !alike(says)) return null;
		// What stands for what is read off the new drawing; the names of nets are kept as they were.
		const symbols = Object.entries(twins).filter(([id, refs]) => !parts.has(id) && (refs.length === 0 || sheet.instances.some((i) => i.id === refs[0])));
		twins = { ...says.translation.twins, ...Object.fromEntries(symbols) };
	}
	const expected = says.translation.instances;
	for (const was of expected) {
		const now = parts.get(was.id)!;
		const refs = (twins[now.id] ?? [now.id]).filter((ref) => ref !== null);
		const same = sameValues(now.params, was.params);
		if (same && now.name === was.name) continue;
		const own = refs.length === 1 ? partAt(sheet, readTwin(refs[0]).path, newId) : undefined;
		if (own && own.kind !== 'supply' && now.name !== was.name) own.name = innerName(now.name, was.name);
		if (same) continue;
		if (own?.kind === now.kind) own.params = { ...now.params };
		else if (!setSources(sheet, now, refs, newId)) return null;
	}
	registerBlocks(sheet);
	apartNames(sheet, new Set(expected.map((i) => i.id)));
	if (differs(sheet, board, twins, logic)) return null;
	const probed = probesFollow(board, sheet, twins, logic);
	return probed;
}

/** A name of a part inside a block, without the name of the box that the board puts before it. */
function innerName(name: string, was: string): string {
	const box = was.slice(0, was.lastIndexOf('.') + 1);
	return name.startsWith(box) ? name.slice(box.length) : name.slice(name.lastIndexOf('.') + 1);
}

/** A name given on the board can be that of a symbol the board does not show: the symbol takes another. */
function apartNames(sheet: Schematic, parts: ReadonlySet<string>): void {
	const taken = new Set(sheet.instances.filter((i) => parts.has(i.id)).map((i) => i.name));
	for (const symbol of sheet.instances) {
		if (parts.has(symbol.id) || !taken.has(symbol.name)) continue;
		symbol.name = nextName(sheet.instances, symbol.kind);
	}
}

/** A schematic that follows its board, what stands for what, and the pins on it to plot. */
export interface SheetSide {
	schematic: Schematic;
	twins: Twins;
	probes: string[];
}

/** The probes of the board as symbols of the schematic: moved, added and taken away as they were there. */
function probesFollow(board: BoardSide, sheet: Schematic, twins: Twins, logic: string): SheetSide | null {
	const known = { ...knownOf(board, twins), feeds: feedOf(board, twins, joinedOn(board))?.path };
	const flat = flatten(sheet, known);
	const translation = translate(flat, logic, known);
	const { found, nameOf } = netsOf(board, translation);
	const probes = board.schematic.instances.filter((i) => i.kind === 'probe');
	const ids = new Set(probes.map((i) => i.id));
	const holds = (next: Schematic) => differs(next, board, twins, logic) === null;
	const left = Object.fromEntries(Object.entries(twins).filter(([id]) => known.parts.has(id)));

	// A label stands for the name of a net: its tag on the board renames it, or takes it away.
	for (const [id, refs] of Object.entries(twins)) {
		const label = refs.length === 1 && refs[0] ? sheet.instances.find((i) => i.id === refs[0] && i.kind === 'label') : undefined;
		const name = label && netNameOf(label);
		if (!label || !name) continue;
		const now = String(known.parts.get(id)?.params.label ?? '').replace(/\s+/g, '');
		if (now === name) continue;
		const alike = (i: Instance) => i.kind === 'label' && netNameOf(i) === name;
		const renamed = now !== '' && now.length <= LABEL_TAG.chars && !isGroundName(now) && !sheet.instances.some((i) => netNameOf(i) === now);
		if (now !== '' && !renamed) continue;
		const instances = renamed
			? sheet.instances.map((i) => (alike(i) ? { ...i, params: { ...i.params, net: now } } : i))
			: sheet.instances.filter((i) => !alike(i));
		if (holds({ ...sheet, instances })) sheet = { ...sheet, instances };
		// Labels that join by their name stay, and are no longer a name on the board.
		else if (now === '') for (const i of sheet.instances) if (alike(i)) left[i.id] = [];
	}

	// A probe that is gone from the board goes from the drawing, if it was ever on it.
	for (const { id } of sheet.instances) if (!ids.has(id) && twins[id]?.length === 0) left[id] = [];
	sheet = { ...sheet, instances: sheet.instances.filter((i) => i.kind !== 'probe' || ids.has(i.id) || left[i.id]) };

	const here = sheetNets(flat, translation);
	/** Whether a symbol is on the net that the board has its probe on, or on nothing where that is not on the schematic. */
	const onNet = (at: number, nets: number[]) => (nets.length > 0 ? nets.includes(at) : flat.connectivity.nets[at].pins.length === 1);
	/** The net of a pin of the schematic: the flat drawing has some parts under the ids of the board. */
	const netAt = (id: string, pin: string) => flat.connectivity.netOfPin.get(flat.handle(probePin(id, pin))!.slice('pin:'.length));
	const netsOn = (probe: Instance) => here.get(nameOf(found.netOfPin.get(pinKey(probe.id, 'p'))) ?? '') ?? [];
	/** The schematic with a symbol put on one of these nets, or null where it would join others. */
	const put = (symbol: Instance, nets: number[]): Schematic | null => {
		const own = buildConnectivity(sheet);
		const rest = { ...sheet, instances: sheet.instances.filter((i) => i.id !== symbol.id) };
		const pins = rest.instances.flatMap((part) =>
			definitionFor(part).pins.flatMap((pin) => {
				const net = netAt(part.id, pin.name);
				return net !== undefined && nets.includes(net) ? [{ at: pinPosition(part, pin), net: own.netOfPin.get(pinKey(part.id, pin.name)) }] : [];
			})
		);
		const boxes = rest.instances.map((i) => instanceBounds(i));
		for (const at of placeOnNet(rest, buildConnectivity(rest), symbol, pins, boxes)) {
			const next = { ...rest, instances: [...rest.instances, { ...symbol, x: at.x, y: at.y, rotation: 0 as const }] };
			// Where two wires cross without joining, a pin would join them.
			if (holds(next)) return next;
		}
		return null;
	};

	// A tag that was moved takes its label with it.
	for (const probe of probes) {
		const ref = left[probe.id]?.[0];
		const label = ref ? sheet.instances.find((i) => i.id === ref && i.kind === 'label') : undefined;
		const at = label && netAt(label.id, 'p');
		if (!label || at === undefined || onNet(at, netsOn(probe))) continue;
		const alike = sheet.instances.filter((i) => i.kind === 'label' && netNameOf(i) === netNameOf(label));
		if (alike.length > 1) {
			// These join by their name and stay: the tag is a probe of its own from here on.
			for (const { id } of alike) left[id] = [];
			delete left[probe.id];
			continue;
		}
		const next = put(label, netsOn(probe));
		if (!next) return null;
		sheet = next;
	}

	for (const probe of probes) {
		if (left[probe.id]) continue;
		const nets = netsOn(probe);
		const symbol = sheet.instances.find((i) => i.id === probe.id);
		if (symbol) {
			const at = netAt(symbol.id, 'p');
			const given = sheet.instances.find((i) => i.kind === 'label' && netAt(i.id, 'p') === at);
			const shown = String(symbol.params.label || '').trim() || (given && netNameOf(given)) || '';
			const params = probe.params.label === shown ? { ...probe.params, label: symbol.params.label } : { ...probe.params };
			sheet = { ...sheet, instances: sheet.instances.map((i) => (i === symbol ? { ...i, name: probe.name, params } : i)) };
			if (at !== undefined && onNet(at, nets)) continue;
		}
		const next = put(probe, nets);
		if (!next) return null;
		sheet = next;
	}
	// A label has no trace of its own: one that its tag on the board has is plotted.
	const traced = Object.entries(left).flatMap(([id, refs]) => {
		const label = known.parts.get(id)?.kind === 'probe' && known.parts.get(id)!.params.trace !== 'off' && sheet.instances.find((i) => i.id === refs[0] && i.kind === 'label');
		return label ? [probePin(label.id, 'p')] : [];
	});
	return { schematic: sheet, twins: left, probes: traced };
}

/** What a pin and a name of one drawing are on the other. */
export interface Across {
	toBoard: (handle: string) => string | null;
	toSheet: (handle: string) => string | null;
	nameOnBoard: (name: string) => string;
	nameOnSheet: (name: string) => string;
}

export function across(sheet: Schematic, board: BoardSide, twins: Twins, logic: string): Across {
	const known: Known = { ...knownOf(board, twins), feeds: feedOf(board, twins, joinedOn(board))?.path };
	const flat: Flat = flatten(sheet, known);
	const translation = translate(flat, logic, known);
	const move = toBoardPin(flat, translation);
	const has = (part: Instance | undefined, pin: string) => part !== undefined && definitionFor(part).pins.some((p) => p.name === pin);
	const parts = new Map(flat.drawing.instances.map((i) => [i.id, i]));
	const back = new Map([...translation.pins].map(([key, to]) => [pinKey(to.part, to.pin), key]));
	const handleOf = (key: string) => {
		const cut = key.indexOf(':');
		return probePin(flat.paths.get(key.slice(0, cut)) ?? key.slice(0, cut), key.slice(cut + 1));
	};
	return {
		toBoard: (handle) => {
			const there = flat.handle(handle);
			return there === null ? null : mapProbePins(there, (id, pin) => (known.parts.get(id)?.kind === 'probe' && parts.get(id)?.kind !== 'label' ? probePin(id, pin) : move(id, pin)));
		},
		toSheet: (handle) =>
			mapProbePins(handle, (id, pin) => {
				if (has(parts.get(id), pin) && parts.get(id)!.kind === known.parts.get(id)?.kind) return handleOf(pinKey(id, pin));
				// The tag of a label is that label there.
				const label = twins[id]?.length === 1 ? sheet.instances.find((i) => i.id === twins[id][0] && i.kind === 'label') : undefined;
				if (label) return probePin(label.id, 'p');
				const own = back.get(pinKey(id, pin));
				if (own) return handleOf(own);
				const net = translation.nets.get(pinKey(id, pin));
				const other = net === undefined ? undefined : [...translation.pins].find(([, to]) => translation.nets.get(pinKey(to.part, to.pin)) === net);
				return other ? handleOf(other[0]) : null;
			}),
		nameOnBoard: (name) => translation.renamed.get(name) ?? name,
		nameOnSheet: (name) => [...translation.renamed].find(([, now]) => now === name)?.[0] ?? name
	};
}
