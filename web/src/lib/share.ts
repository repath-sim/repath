/**
 * Putting a circuit in a URL.
 *
 * The point of a free simulator is that someone can answer a forum question with
 * a link and the person reading it sees the working circuit, not a screenshot.
 * That only holds if the link is self-contained — no server, no database, no
 * account — so the whole schematic is compressed into the fragment.
 *
 * The fragment is used rather than the query string because it is never sent to
 * the host, which keeps the promise that circuits stay on your machine.
 */

import {
	BLOCK_PREFIX,
	SUBCIRCUIT_PREFIX,
	isKnownKind,
	registerSubcircuits,
	type BlockDef,
	type Instance,
	type PartGroup,
	type Schematic,
	type Wire
} from './schematic/model';
import { t } from './i18n';
import { registerBlocks } from './schematic/blocks';
import { loadBoards } from './schematic/board-loader';
import { mustFit, type Sheet } from './schematic/size';
import { CURRENT_PROBE, mapProbePins, probePin } from './schematic/nets';
import { compactTrigger, readTrigger } from './trigger';
import { compactSpectrum, readSpectrum } from './spectrum';
import { readMath, readXy, remapScope } from './math-channels';
import {
	FORMAT_VERSION,
	NewerFormatError,
	isAnalysis,
	migrate,
	type CircuitSettings,
	type SharedCircuit
} from './format';
import type { Breadboard, Jumper, LegEnd, Placement } from './breadboard/lower';
import { readBreadboard } from './breadboard/stored';
import { CHIPS_OWN, readTwin, type OtherDrawing } from './breadboard/twins';

export type { CircuitSettings, SharedCircuit } from './format';

/**
 * A link's version is the document format's: the payload is the document
 * packed tighter, so a link from an older build is unpacked into the document
 * it was and brought up to date by the same migrations a file goes through.
 *
 * A probe as it travels: a pin, as the position of its part and the pin's name,
 * or a grid point written out as it stands. Added without bumping the version,
 * because it could be: a link written before this simply has no probes in it.
 */
type TravellingProbe = string | [number, string];

const PREFIX = 'c';

function toBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
	const padded = text.replace(/-/g, '+').replace(/_/g, '/');
	const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array | null> {
	let packer: CompressionStream;
	try {
		packer = new CompressionStream('deflate-raw');
	} catch {
		// There is none, or one that does not know this format, as in Node 18.
		return null;
	}
	const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(packer);
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Most a link may expand to.
 *
 * Deflate packs a run of zeros a thousand to one, so a link of a megabyte —
 * which a browser will open — can unpack to a gigabyte, and the tab hung on
 * it. Worse, the hash is what a fresh start reads first, so a reload opened
 * the same link and hung again. The largest drawing anybody makes is a few
 * hundred kilobytes of JSON; this is far past that and far short of harm.
 */
export const MAX_LINK_BYTES = 16 * 1024 * 1024;

async function inflate(bytes: Uint8Array): Promise<Uint8Array | null> {
	if (typeof DecompressionStream === 'undefined') return null;
	const reader = new Blob([bytes as BlobPart])
		.stream()
		.pipeThrough(new DecompressionStream('deflate-raw'))
		.getReader();
	const pieces: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.length;
		if (total > MAX_LINK_BYTES) {
			await reader.cancel();
			throw new Error(t('The link unpacks to far more data than a circuit. It was not opened.'));
		}
		pieces.push(value);
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const piece of pieces) {
		out.set(piece, at);
		at += piece.length;
	}
	return out;
}

/**
 * Longer than this, a link is at risk of being cut short on the way.
 *
 * Browsers open links of megabytes, but what carries them is less generous:
 * chat apps, mail clients and the servers in between truncate somewhere past a
 * few thousand characters, and a link cut short opens as damaged. Eight
 * thousand is the request-line limit common to web servers, and so the most a
 * link can be counted on surviving.
 */
export const LONG_LINK = 8000;

/** What to tell someone about a link before they paste it somewhere, or null. */
export function linkWarning(url: string): string | null {
	if (url.length <= LONG_LINK) return null;
	return t(
		'The link is {length} characters. Some apps cut links longer than {limit}. If it arrives damaged, send the file (File → Save to file).',
		{ length: url.length.toLocaleString('en'), limit: LONG_LINK.toLocaleString('en') }
	);
}

/**
 * Strip what does not need to travel.
 *
 * Ids are regenerated on load anyway, and dropping them takes roughly a third
 * off the payload — which matters, because a URL that wraps across three lines
 * of a chat message does not get clicked.
 */
type TravellingInstance = [
	string,
	string,
	number,
	number,
	number,
	Record<string, number | string>,
	(Instance['labels'] | null)?,
	boolean?
];

// Where a label was dragged to rides along only when one was: most parts have
// their labels where they fall, and an empty slot on each would lengthen every
// link. A flip is the same: absent for every part nobody flipped, and it has to
// come after the labels so that a link written before flips existed still reads
// its labels out of the slot they are in. `null` holds that place only when the
// mirrored slot follows it, so a flipped part with no moved labels still carries
// its flip and a part nobody touched carries nothing extra.
const packInstance = (n: Instance): TravellingInstance => {
	if (n.mirrored) return [n.kind, n.name, n.x, n.y, n.rotation, n.params, n.labels ?? null, true];
	return n.labels
		? [n.kind, n.name, n.x, n.y, n.rotation, n.params, n.labels]
		: [n.kind, n.name, n.x, n.y, n.rotation, n.params];
};
const packWire = (w: Wire): number[] => w.points.flatMap((p) => [p.x, p.y]);

function unpackWires(flat: number[][] | undefined, id: () => string): Wire[] {
	return (flat ?? [])
		.map((coords) => {
			const points: Array<{ x: number; y: number }> = [];
			for (let i = 0; i + 1 < coords.length; i += 2) points.push({ x: coords[i], y: coords[i + 1] });
			return { id: id(), points };
		})
		.filter((wire) => wire.points.length >= 2);
}

/**
 * A block as it travels: its insides packed the way the drawing is. Its
 * terminals are port parts among the instances, so nothing else needs to.
 */
type TravellingBlock = [string, string, TravellingInstance[], number[][], TravellingGroup[]?];

/** A group as it travels: its name, and its members by their index among the parts it is drawn with. */
type TravellingGroup = [string, number[]];

function packGroups(groups: readonly PartGroup[] | undefined, instances: readonly Instance[]): TravellingGroup[] {
	const at = new Map(instances.map((n, index) => [n.id, index] as const));
	return (groups ?? []).map((group) => [
		group.name,
		group.members.map((m) => at.get(m)).filter((i) => i !== undefined)
	]);
}

// The groups drawn inside a block ride along only when there are any, as a
// dragged label does: most blocks have none.
function packBlock(block: BlockDef): TravellingBlock {
	const packed: TravellingBlock = [block.id, block.name, block.instances.map(packInstance), block.wires.map(packWire)];
	if (block.groups && block.groups.length > 0) packed.push(packGroups(block.groups, block.instances));
	return packed;
}

function unpackBlock(packed: TravellingBlock, id: () => string): BlockDef {
	const [bid, name, instances, wires, groups] = packed;
	const unpacked = instances.map((packedInstance) => unpackInstance(packedInstance, id()));
	const block: BlockDef = { id: bid, name, instances: unpacked, wires: unpackWires(wires, id) };
	const kept = unpackGroups(groups, unpacked, id);
	if (kept.length > 0) block.groups = kept;
	return block;
}

const unpackGroups = (groups: readonly TravellingGroup[] | undefined, instances: readonly Instance[], id: () => string): PartGroup[] =>
	(groups ?? [])
		.map(([name, members]) => ({
			id: id(),
			name,
			members: members.map((m) => instances[m]?.id).filter((m) => m !== undefined)
		}))
		.filter((group) => group.members.length > 0);

function unpackInstance(
	[kind, name, x, y, rotation, params, labels, mirrored]: TravellingInstance,
	id: string
): Instance {
	// As the link has it: `migrate` brings it up from the link's format.
	return {
		id,
		kind,
		name,
		x,
		y,
		rotation: rotation as 0 | 90 | 180 | 270,
		params: params ?? {},
		...(labels ? { labels } : {}),
		...(mirrored ? { mirrored: true } : {})
	};
}

/**
 * A breadboard as it travels. A leg or jumper end in a hole is its holder and
 * the hole's name: a board by its id, a part by its index among the parts, as
 * a probe is. One in the air is where it is. Jumper ids are minted again on
 * the far side, as wire ids are.
 */
type TravellingEnd = [string | number, string] | [number, number];
type TravellingBreadboard = {
	b: Array<[string, number, number]>;
	p: Array<[number, Record<string, TravellingEnd>, number]>;
	j: Array<[TravellingEnd, TravellingEnd, string, number[]?]>;
};

function packBreadboard(breadboard: Breadboard, at: ReadonlyMap<string, number>): TravellingBreadboard {
	const end = (e: LegEnd): TravellingEnd => ('on' in e ? [at.get(e.on) ?? e.on, e.hole] : [e.x, e.y]);
	return {
		// Only the 830 with unbroken rails exists yet, so a board is where it is.
		b: breadboard.boards.map((board) => [board.id, board.x, board.y]),
		p: breadboard.placements.flatMap((placement): TravellingBreadboard['p'] => {
			const index = at.get(placement.part);
			if (index === undefined) return [];
			const legs = Object.fromEntries(Object.entries(placement.legs).map(([leg, e]) => [leg, end(e)]));
			return [[index, legs, placement.rotation]];
		}),
		j: breadboard.jumpers.map((jumper) => {
			const packed: TravellingBreadboard['j'][number] = [end(jumper.from), end(jumper.to), jumper.colour];
			if (jumper.bends && jumper.bends.length > 0) packed.push(jumper.bends.flatMap((p) => [p.x, p.y]));
			return packed;
		})
	};
}

/**
 * A travelling breadboard as the document has it, its parts pointed at the
 * ids they have just been given. Only the shape is checked here; what the
 * board holds is checked by `migrate`, and against the drawing where it opens.
 */
function unpackBreadboard(raw: unknown, instances: readonly Instance[], id: () => string): Breadboard {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Damaged('its breadboard');
	const data = raw as Record<string, unknown>;
	for (const key of ['b', 'p', 'j'] as const) {
		if (data[key] !== undefined && !Array.isArray(data[key])) throw new Damaged('its breadboard');
	}
	const end = (packed: unknown): LegEnd => {
		if (!Array.isArray(packed) || packed.length !== 2) throw new Damaged('an end on the breadboard');
		const [holder, second] = packed;
		if (isFiniteNumber(holder) && isFiniteNumber(second)) return { x: holder, y: second };
		if (typeof second !== 'string') throw new Damaged('an end on the breadboard');
		if (typeof holder === 'string') return { on: holder, hole: second };
		const part = Number.isInteger(holder) ? instances[holder] : undefined;
		if (!part) throw new Damaged('an end on the breadboard');
		return { on: part.id, hole: second };
	};
	const boards = ((data.b ?? []) as unknown[]).map((packed) => {
		if (!Array.isArray(packed) || typeof packed[0] !== 'string') throw new Damaged('a board');
		return { id: packed[0], x: packed[1], y: packed[2], size: '830', rails: 'continuous' };
	});
	const placements = ((data.p ?? []) as unknown[]).map((packed) => {
		if (!Array.isArray(packed) || typeof packed[1] !== 'object' || packed[1] === null || Array.isArray(packed[1])) {
			throw new Damaged('a part on the breadboard');
		}
		const part = Number.isInteger(packed[0]) ? instances[packed[0]] : undefined;
		if (!part) throw new Damaged('a part on the breadboard');
		const legs = Object.fromEntries(Object.entries(packed[1] as object).map(([leg, e]) => [leg, end(e)]));
		return { part: part.id, legs, rotation: packed[2] } as Placement;
	});
	const jumpers = ((data.j ?? []) as unknown[]).map((packed) => {
		if (!Array.isArray(packed)) throw new Damaged('a jumper');
		const [from, to, colour, flat] = packed;
		const jumper = { id: id(), from: end(from), to: end(to), colour } as Jumper;
		if (flat !== undefined) {
			if (!Array.isArray(flat) || flat.length % 2 !== 0 || !flat.every(isFiniteNumber)) throw new Damaged('a jumper');
			jumper.bends = [];
			for (let i = 0; i < flat.length; i += 2) jumper.bends.push({ x: flat[i], y: flat[i + 1] });
		}
		return jumper;
	});
	// Where a board is, its colour and how a part is turned are left as they
	// came, for `migrate` to refuse with the rest of a document.
	return { boards, placements, jumpers } as Breadboard;
}

/**
 * The circuit's other drawing as it travels. A part that is on both is its
 * index in the first and where it is here: it is written out again only where it
 * has other values. What a part stands for is a path of indexes, as `2/0#1`.
 */
type TravellingOther = {
	i: Array<[number, number, number, number, (Instance['labels'] | null)?, boolean?] | [number, TravellingInstance]>;
	w: number[][];
	g?: TravellingGroup[];
	d?: TravellingBreadboard;
	t: Array<[string, Array<string | null>]>;
	l?: string;
};

/** A reference of `Twins` with each id of its path changed, or null when one is not there. */
function mapTwin(ref: string, schematic: Schematic, change: (id: string, among: readonly Instance[]) => [string, Instance] | null): string | null {
	const { path } = readTwin(ref);
	if (path === CHIPS_OWN) return ref;
	let among: readonly Instance[] = schematic.instances;
	const out: string[] = [];
	for (const id of path.split('/')) {
		const found = change(id, among);
		if (!found) return null;
		out.push(found[0]);
		among = (schematic.blocks ?? []).find((b) => BLOCK_PREFIX + b.id === found[1].kind)?.instances ?? [];
	}
	return out.join('/') + ref.slice(path.length);
}

const toIndex = (id: string, among: readonly Instance[]): [string, Instance] | null => {
	const at = among.findIndex((i) => i.id === id);
	return at < 0 ? null : [String(at), among[at]];
};
const toId = (at: string, among: readonly Instance[]): [string, Instance] | null => (among[Number(at)] ? [among[Number(at)].id, among[Number(at)]] : null);

function packOther({ schematic, breadboard, twins, logic }: OtherDrawing, first: Schematic, at: ReadonlyMap<string, number>): TravellingOther {
	const own = new Map(schematic.instances.map((n, index) => [n.id, index] as const));
	const [sheet, board] = breadboard ? [first, schematic] : [schematic, first];
	const same = (a: Instance, b: Instance) => JSON.stringify([a.kind, a.name, a.params]) === JSON.stringify([b.kind, b.name, b.params]);
	return {
		i: schematic.instances.map((n) => {
			const index = at.get(n.id) ?? -1;
			if (index < 0 || !same(n, first.instances[index])) return [index, packInstance(n)];
			if (n.mirrored) return [index, n.x, n.y, n.rotation, n.labels ?? null, true];
			return n.labels ? [index, n.x, n.y, n.rotation, n.labels] : [index, n.x, n.y, n.rotation];
		}),
		w: schematic.wires.map(packWire),
		...(schematic.groups?.length ? { g: packGroups(schematic.groups, schematic.instances) } : {}),
		...(breadboard ? { d: packBreadboard(breadboard, own) } : {}),
		t: Object.entries(twins).flatMap(([id, refs]): TravellingOther['t'] => {
			// A symbol that the board does not show is one of the schematic's.
			const shown = board.instances.some((i) => i.id === id);
			const key = mapTwin(id, shown ? board : sheet, toIndex);
			return key === null ? [] : [[shown ? key : `-${key}`, refs.map((ref) => (ref === null ? null : mapTwin(ref, sheet, toIndex)))]];
		}),
		...(logic !== undefined ? { l: logic } : {})
	};
}

/** The other drawing of a link, its parts with the ids those of the first have been given. */
function unpackOther(raw: unknown, first: Schematic, id: () => string): OtherDrawing {
	const data = raw as TravellingOther;
	checkWires(data.w, 'the other drawing');
	if (data.g !== undefined) checkGroups(data.g, 'the other drawing');
	const instances = data.i.map((packed): Instance => {
		const shared = first.instances[packed[0]];
		if (Array.isArray(packed[1])) {
			checkInstance(packed[1], 'the other drawing');
			return unpackInstance(packed[1], shared?.id ?? id());
		}
		const [, x, y, rotation, labels, mirrored] = packed as [number, number, number, number, (Instance['labels'] | null)?, boolean?];
		const moved: TravellingInstance = [shared.kind, shared.name, x, y, rotation, { ...shared.params }, labels, mirrored];
		checkInstance(moved, 'the other drawing');
		return unpackInstance(moved, shared.id);
	});
	const schematic: Schematic = {
		subcircuits: first.subcircuits,
		blocks: first.blocks,
		instances,
		wires: unpackWires(data.w, id),
		groups: unpackGroups(data.g, instances, id)
	};
	const breadboard = data.d === undefined ? undefined : unpackBreadboard(data.d, instances, id);
	const [sheet, board] = breadboard ? [first, schematic] : [schematic, first];
	const twins = Object.fromEntries(
		data.t.flatMap(([key, refs]) => {
			const part = key.startsWith('-') ? mapTwin(key.slice(1), sheet, toId) : mapTwin(key, board, toId);
			return part === null ? [] : [[part, refs.map((ref) => (ref === null ? null : mapTwin(ref, sheet, toId)))]];
		})
	);
	return { schematic, ...(breadboard ? { breadboard } : {}), twins, ...(typeof data.l === 'string' ? { logic: data.l } : {}) };
}

function compact(circuit: SharedCircuit): unknown {
	// Probes name a pin by *which* instance rather than by its id, because ids are
	// exactly what does not travel: they are dropped here and minted again on the
	// far side. An index survives that by construction, and is shorter besides.
	const at = new Map(circuit.schematic.instances.map((n, index) => [n.id, index] as const));
	return {
		v: FORMAT_VERSION,
		t: circuit.stopTime,
		i: circuit.schematic.instances.map(packInstance),
		// Corners flattened to a number list: a wire is mostly coordinates, and
		// every character saved here is a character of URL someone has to paste.
		w: circuit.schematic.wires.map(packWire),
		// Imported definitions travel with the drawing. A link that carried a part
		// but not what it is made of would open as a hole in someone's circuit.
		x: circuit.schematic.subcircuits?.map((s) => [s.id, s.name, s.ports, s.source]),
		b: circuit.schematic.blocks?.map(packBlock),
		// Groups, by the index of each member for the same reason probes are.
		g: circuit.schematic.groups?.map((group) => [
			group.name,
			group.members.map((m) => at.get(m)).filter((i) => i !== undefined)
		]),
		// What the sender was watching. A link is usually sent *because* of a
		// signal, and one that arrived with the scope empty made the person
		// receiving it go and find it again.
		p: (circuit.probes ?? []).flatMap((handle): TravellingProbe[] => {
			// A current probe is text whichever pins it is on, each as `pin:<index>:<name>`.
			if (handle.startsWith(CURRENT_PROBE)) {
				const travelling = mapProbePins(handle, (id, pin) => {
					const index = at.get(id);
					return index === undefined ? null : probePin(String(index), pin);
				});
				return travelling === null ? [] : [travelling];
			}
			if (!handle.startsWith('pin:')) return [handle];
			const rest = handle.slice('pin:'.length);
			const cut = rest.indexOf(':');
			const index = cut < 0 ? undefined : at.get(rest.slice(0, cut));
			return index === undefined ? [] : [[index, rest.slice(cut + 1)]];
		}),
		// The settings, added the way probes were: absent in an older link, and
		// ignored by an older build.
		// What the scope works out and plots names its parts by index too.
		s: circuit.settings && remapScope(circuit.settings, (id, pin) => probePin(String(at.get(id) ?? id), pin)),
		// Only on a circuit built on a breadboard, so no other link grows.
		...(circuit.breadboard ? { d: packBreadboard(circuit.breadboard, at) } : {}),
		// Left out where repath made it: it makes the same one again.
		...(circuit.other && !circuit.other.made ? { o: packOther(circuit.other, circuit.schematic, at) } : {})
	};
}

/** Why a link is refused, in terms of the link rather than of the code. What is damaged stays in English: it is for a bug report. */
class Damaged extends Error {
	constructor(what: string) {
		super(t('The link is damaged ({what}). Nothing was opened.', { what }));
	}
}

const isFiniteNumber = (value: unknown): value is number =>
	typeof value === 'number' && Number.isFinite(value);

function checkInstance(packed: unknown, where: string): void {
	if (!Array.isArray(packed) || packed.length < 5) throw new Damaged(`a part in ${where}`);
	const [kind, name, x, y, rotation, params] = packed;
	if (typeof kind !== 'string' || typeof name !== 'string') throw new Damaged(`a part in ${where}`);
	if (!isFiniteNumber(x) || !isFiniteNumber(y)) throw new Damaged(`where ${name} is`);
	if (![0, 90, 180, 270].includes(rotation)) throw new Damaged(`how ${name} is turned`);
	// Where its name and value were dragged to. Unchecked, a link could put text
	// in place of a coordinate, and the label was drawn at `NaN`.
	const labels = packed[6];
	if (labels !== undefined && labels !== null) {
		if (typeof labels !== 'object' || Array.isArray(labels)) throw new Damaged(`where ${name}'s labels are`);
		for (const [slot, at] of Object.entries(labels)) {
			const point = at as { x?: unknown; y?: unknown } | null;
			if (
				(slot !== 'name' && slot !== 'value') ||
				typeof point !== 'object' ||
				point === null ||
				!isFiniteNumber(point.x) ||
				!isFiniteNumber(point.y)
			) {
				throw new Damaged(`where ${name}'s labels are`);
			}
		}
	}
	if (params !== undefined && params !== null) {
		if (typeof params !== 'object' || Array.isArray(params)) throw new Damaged(`${name}'s values`);
		for (const value of Object.values(params)) {
			if (typeof value !== 'string' && !isFiniteNumber(value)) throw new Damaged(`${name}'s values`);
		}
	}
}

function checkGroups(groups: unknown, where: string): void {
	if (!Array.isArray(groups)) throw new Damaged(`the groups in ${where}`);
	for (const group of groups) {
		if (
			!Array.isArray(group) ||
			typeof group[0] !== 'string' ||
			!Array.isArray(group[1]) ||
			!group[1].every((m: unknown) => Number.isInteger(m))
		) {
			throw new Damaged(`a group in ${where}`);
		}
	}
}

function checkWires(wires: unknown, where: string): void {
	if (wires === undefined) return;
	if (!Array.isArray(wires)) throw new Damaged(`the wires in ${where}`);
	for (const wire of wires) {
		if (!Array.isArray(wire) || !wire.every(isFiniteNumber)) throw new Damaged(`a wire in ${where}`);
	}
}

/**
 * Check a decoded link from end to end before any of it is used.
 *
 * A link is text anyone can edit, or one from a newer build, and a part the
 * catalog does not know used to reach the editor: the drawing then threw on
 * every read, and nothing short of a reload got the editor back. So the shape
 * of everything is checked here, and every part is asked of the catalog once
 * the definitions the link carries have been registered.
 */
function check(data: Record<string, unknown>): void {
	for (const key of ['i', 'w', 'x', 'b', 'p', 'g'] as const) {
		if (data[key] !== undefined && !Array.isArray(data[key])) throw new Damaged(`its ${key} list`);
	}
	// The whole board, as `migrate` will read it, before anything is
	// registered; its parts are only counted here, so they stand in by place.
	if (data.d !== undefined) {
		const parts = ((data.i as unknown[]) ?? []).map((_, k) => ({ id: `#${k}` }) as Instance);
		readBreadboard(unpackBreadboard(data.d, parts, () => ''), 'link');
	}
	if (data.t !== undefined && !(isFiniteNumber(data.t) && data.t > 0)) throw new Damaged('the run length');
	for (const sub of (data.x as unknown[]) ?? []) {
		if (
			!Array.isArray(sub) ||
			typeof sub[0] !== 'string' ||
			typeof sub[1] !== 'string' ||
			!Array.isArray(sub[2]) ||
			!sub[2].every((p: unknown) => typeof p === 'string') ||
			typeof sub[3] !== 'string'
		) {
			throw new Damaged('an imported part');
		}
	}
	for (const block of (data.b as unknown[]) ?? []) {
		if (!Array.isArray(block) || typeof block[0] !== 'string' || typeof block[1] !== 'string') {
			throw new Damaged('a block');
		}
		if (!Array.isArray(block[2])) throw new Damaged(`block ${block[1]}`);
		for (const packed of block[2]) checkInstance(packed, `block ${block[1]}`);
		checkWires(block[3], `block ${block[1]}`);
		if (block[4] !== undefined) checkGroups(block[4], `block ${block[1]}`);
	}
	for (const packed of (data.i as unknown[]) ?? []) checkInstance(packed, 'the circuit');
	checkWires(data.w, 'the circuit');
	for (const probe of (data.p as unknown[]) ?? []) {
		const ok =
			typeof probe === 'string' ||
			(Array.isArray(probe) && Number.isInteger(probe[0]) && typeof probe[1] === 'string');
		if (!ok) throw new Damaged('the probes');
	}
	if (data.g !== undefined) checkGroups(data.g, 'the circuit');
	if (data.s !== undefined && (typeof data.s !== 'object' || data.s === null || Array.isArray(data.s))) {
		throw new Damaged('its settings');
	}
}

/** Settings as they arrived, each kept only if it is the kind of thing it says it is. */
function readSettings(raw: unknown): CircuitSettings {
	const s = (raw ?? {}) as Record<string, unknown>;
	const out: CircuitSettings = {};
	if (isFiniteNumber(s.temperature)) out.temperature = s.temperature;
	if (typeof s.logicFamily === 'string') out.logicFamily = s.logicFamily;
	if (isFiniteNumber(s.sample)) out.sample = s.sample;
	if (isFiniteNumber(s.sweepCount)) out.sweepCount = s.sweepCount;
	if (isAnalysis(s.analysis)) out.analysis = s.analysis;
	if (isFiniteNumber(s.acStart) && s.acStart > 0) out.acStart = s.acStart;
	if (isFiniteNumber(s.acStop) && s.acStop > 0) out.acStop = s.acStop;
	if (typeof s.noiseInput === 'string') out.noiseInput = s.noiseInput;
	if (typeof s.dcSource === 'string') out.dcSource = s.dcSource;
	if (isFiniteNumber(s.dcStart)) out.dcStart = s.dcStart;
	if (isFiniteNumber(s.dcStop)) out.dcStop = s.dcStop;
	if (isFiniteNumber(s.dcStep)) out.dcStep = s.dcStep;
	if (Array.isArray(s.dcCurrents) && s.dcCurrents.every((name) => typeof name === 'string')) {
		out.dcCurrents = s.dcCurrents;
	}
	// Read the way the editor reads them, and kept only where that differs from
	// the defaults, so a link carries back what it was given and no more.
	const trigger = s.trigger === undefined ? undefined : compactTrigger(readTrigger(s.trigger));
	if (trigger) out.trigger = trigger;
	const spectrum = s.spectrum === undefined ? undefined : compactSpectrum(readSpectrum(s.spectrum));
	if (spectrum) out.spectrum = spectrum;
	const math = readMath(s.math);
	if (math.length) out.math = math;
	const xy = readXy(s.xy);
	if (xy) out.xy = xy;
	return out;
}

/** What counts towards the size of a sheet, as it travels: a wire is its corners, flattened. */
const sheetOf = (instances: readonly TravellingInstance[] = [], wires: readonly number[][] = []): Sheet => ({
	kinds: instances.map(([kind]) => kind),
	corners: wires.reduce((sum, wire) => sum + Math.max(wire.length / 2, 1), 0)
});

function expand(raw: unknown): SharedCircuit {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Damaged('not a circuit');
	const data = raw as {
		v?: number;
		t?: number;
		i?: TravellingInstance[];
		w?: number[][];
		x?: Array<[string, string, string[], string]>;
		b?: TravellingBlock[];
		p?: Array<string | [number, string]>;
		g?: Array<[string, number[]]>;
		s?: unknown;
		d?: unknown;
		o?: unknown;
	};
	// Every link so far has said which version it is; one that does not is
	// treated as the oldest there is, and walked up like any other.
	const found = typeof data.v === 'number' && Number.isInteger(data.v) && data.v >= 0 ? data.v : 0;
	if (found > FORMAT_VERSION) throw new NewerFormatError(found, 'link');
	check(data as Record<string, unknown>);

	// Before its definitions are registered, which already reads what is in them.
	mustFit(
		sheetOf(data.i, data.w),
		(data.b ?? []).map(([id, , instances, wires]) => ({ id, sheet: sheetOf(instances, wires) }))
	);

	// Every part is one the catalog knows or one the link defines, checked before
	// anything is registered: registering first would put the link's definitions
	// over the open drawing's own even for a link that is then refused.
	const defined = new Set([
		...(data.x ?? []).map(([sid]) => SUBCIRCUIT_PREFIX + sid),
		...(data.b ?? []).map(([bid]) => BLOCK_PREFIX + bid)
	]);
	const known = (kind: string) =>
		kind.startsWith(SUBCIRCUIT_PREFIX) || kind.startsWith(BLOCK_PREFIX)
			? defined.has(kind)
			: isKnownKind(kind);
	for (const [kind] of [...(data.i ?? []), ...(data.b ?? []).flatMap((block) => block[2])]) {
		if (!known(kind)) throw new Error(t('The link has a part type this version does not know ({kind}).', { kind }));
	}

	let counter = 0;
	const id = () => `s${++counter}`;

	// Definitions first, and registered before a single instance is read: the very
	// next line asks the catalog what each part is, and a part whose definition
	// arrived later would have thrown before it got there.
	const subcircuits = (data.x ?? []).map(([sid, name, ports, source]) => ({
		id: sid,
		name,
		ports,
		source
	}));
	registerSubcircuits({ instances: [], wires: [], subcircuits });
	const blocks = (data.b ?? []).map((packed) => unpackBlock(packed, id));
	registerBlocks({ instances: [], wires: [], blocks });

	const instances = (data.i ?? []).map((packed) => unpackInstance(packed, id()));
	const breadboard = data.d === undefined ? undefined : unpackBreadboard(data.d, instances, id);
	const schematic: Schematic = { subcircuits, blocks, instances, wires: unpackWires(data.w, id), groups: unpackGroups(data.g, instances, id) };
	// The drawing in view is the whole circuit: one that is damaged beside it is left out.
	let other: OtherDrawing | undefined;
	try {
		if (data.o !== undefined) other = unpackOther(data.o, schematic, id);
	} catch {}

	// Unpacked into the document it was written as, then brought up to date.
	const doc = migrate(
		{
			version: found,
			stopTime: data.t ?? 1e-3,
			// A name that is no index is a link's from before they travelled as one.
			settings: remapScope(readSettings(data.s), (index, pin) => probePin(instances[Number(index)]?.id ?? index, pin)),
			// A pin probe travelled as the position of its part, so it is pointed back
			// at whatever id that part has just been given. A probe on bare wire
			// travelled as the grid point it sits on, which did not move.
			probes: (data.p ?? []).flatMap((entry) => {
				if (typeof entry === 'string') {
					if (!entry.startsWith(CURRENT_PROBE)) return [entry];
					const found = mapProbePins(entry, (index, pin) => {
						const instance = instances[Number(index)];
						return instance ? probePin(instance.id, pin) : null;
					});
					return found === null ? [] : [found];
				}
				const instance = instances[entry[0]];
				return instance ? [probePin(instance.id, entry[1])] : [];
			}),
			schematic,
			...(other ? { other } : {}),
			...(breadboard ? { breadboard } : {})
		},
		'link'
	);
	return {
		schematic: doc.schematic,
		stopTime: doc.stopTime,
		probes: doc.probes,
		settings: doc.settings,
		...(doc.breadboard ? { breadboard: doc.breadboard } : {}),
		...(doc.other ? { other: doc.other } : {})
	};
}

/** Encode a circuit into a URL fragment (without the leading `#`). */
export async function encodeCircuit(circuit: SharedCircuit): Promise<string> {
	const json = JSON.stringify(compact(circuit));
	const bytes = new TextEncoder().encode(json);
	const squashed = await deflate(bytes);
	// `z` for compressed, `u` for uncompressed, so a browser without
	// CompressionStream still produces a link that anyone else can open.
	return squashed ? `${PREFIX}z${toBase64Url(squashed)}` : `${PREFIX}u${toBase64Url(bytes)}`;
}

/**
 * Decode a fragment produced by `encodeCircuit`. Throws on anything malformed.
 * Reading a circuit registers the parts it brings, so one that is no longer
 * `wanted` when its board has arrived is not read: it would replace those of the
 * circuit that came after it.
 */
export async function decodeCircuit(fragment: string, wanted: () => boolean = () => true): Promise<SharedCircuit> {
	const text = fragment.startsWith('#') ? fragment.slice(1) : fragment;
	if (!text.startsWith(PREFIX)) throw new Error(t('That is not a repath link.'));

	const mode = text[1];
	const payload = fromBase64Url(text.slice(2));

	let bytes: Uint8Array;
	if (mode === 'z') {
		const expanded = await inflate(payload);
		if (!expanded) throw new Error(t('This browser cannot decompress that link.'));
		bytes = expanded;
	} else if (mode === 'u') {
		bytes = payload;
	} else {
		throw new Error(t('That link is in a format repath does not recognise.'));
	}

	const json = new TextDecoder().decode(bytes);
	await loadBoards(json);
	if (!wanted()) throw new DOMException('Another circuit was opened.', 'AbortError');
	return expand(JSON.parse(json));
}

/**
 * Full shareable URL for a circuit, based on the page's current location. The
 * drawing not in view goes too, unless it is what makes the link too long to
 * arrive: it is made again from the one in view.
 */
export async function shareUrl(circuit: SharedCircuit, base: URL): Promise<string> {
	const link = async (shared: SharedCircuit) => `${base.origin}${base.pathname}#${await encodeCircuit(shared)}`;
	const both = await link(circuit);
	if (both.length <= LONG_LINK || !circuit.other) return both;
	const alone = await link({ ...circuit, other: undefined });
	return alone.length <= LONG_LINK ? alone : both;
}
