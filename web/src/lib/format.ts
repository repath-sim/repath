/**
 * The one shape a circuit is written down in.
 *
 * A saved `.repath` file, a share link and the draft a reload comes back to are
 * all this document. The link packs it tighter and the draft adds the editor's
 * own state, but what they hold is read by the same code, and what they were
 * written as is upgraded by the same code.
 *
 * Every document says which version of the format it is. Reading one walks it
 * up through `MIGRATIONS`, one step per version, until it is the current one;
 * a change to what a document holds is therefore a new version and a new
 * step, never an edit to how an old one is read. A document from a newer
 * build is refused whole, with a reason, rather than read as far as this
 * build happens to understand it.
 */

import { filled, migrateInstance, readWritten, type Instance, type Schematic } from './schematic/model';
import type { Breadboard } from './breadboard/lower';
import { readBreadboard } from './breadboard/stored';
import type { OtherDrawing, Twins } from './breadboard/twins';
import { documentMustFit } from './schematic/size';
import { t } from './i18n';
import type { SpectrumSettings } from './spectrum';
import type { MathChannel, XyPair } from './math-channels';
import type { TriggerSettings } from './trigger';

/**
 * How the circuit is run, as opposed to what it is.
 *
 * Travels with it because it changes the answer: the same drawing at 85 °C, in
 * another logic family or on another sample of its tolerances is a different
 * result, and a link that dropped these showed the person receiving it the
 * sender's circuit under their own settings. Every field is optional so a link
 * or file from before they travelled still reads — as the defaults.
 */
export interface CircuitSettings {
	temperature?: number;
	logicFamily?: string;
	sample?: number;
	sweepCount?: number;
	analysis?: Analysis;
	acStart?: number;
	acStop?: number;
	/** The source noise is referred to, by name; empty to pick one. */
	noiseInput?: string;
	/** The source a DC sweep turns, by name; empty for the first one drawn. */
	dcSource?: string;
	dcStart?: number;
	dcStop?: number;
	dcStep?: number;
	/** Parts whose current a DC sweep plots, by name. */
	dcCurrents?: string[];
	/** The scope's trigger, only what differs from its defaults. */
	trigger?: Partial<TriggerSettings>;
	/** The scope's spectrum, only what differs from its defaults. */
	spectrum?: Partial<SpectrumSettings>;
	/** The scope's math channels. */
	math?: MathChannel[];
	/** The traces the scope's XY display plots, when it is on. */
	xy?: XyPair;
}

/**
 * What Run does: follow the circuit in time, sweep its frequency response,
 * work out its noise over the same band, or sweep a source.
 */
export type Analysis = 'transient' | 'frequency' | 'noise' | 'dc';

export function isAnalysis(value: unknown): value is Analysis {
	return value === 'transient' || value === 'frequency' || value === 'noise' || value === 'dc';
}

/** What a document holds about the circuit itself. */
export interface SharedCircuit {
	schematic: Schematic;
	stopTime: number;
	probes?: string[];
	settings?: CircuitSettings;
	/** Present for a circuit built on a breadboard: where its parts' legs and its jumpers are. */
	breadboard?: Breadboard;
	/** The circuit's other drawing, when it has both. */
	other?: OtherDrawing;
}

/** One block open for editing: its id, and its insides as they stand. */
export interface EditorLevel {
	block?: string;
	schematic: Schematic;
	probes: string[];
}

/**
 * What only a draft keeps: the state of the editor around the circuit.
 *
 * `levels` are the blocks open for editing, outermost first; the document's
 * own `schematic` is the drawing underneath them all.
 */
export interface EditorState {
	exampleId: string;
	channels: Record<string, { gain: number; offset: number }>;
	levels: EditorLevel[];
}

export const FORMAT = 'repath';

/** The version this build writes, and the newest it reads. */
export const FORMAT_VERSION = 4;

export interface RepathDocument {
	format: typeof FORMAT;
	version: typeof FORMAT_VERSION;
	schematic: Schematic;
	stopTime: number;
	probes: string[];
	settings: CircuitSettings;
	/**
	 * Present for a circuit built on a breadboard. Its parts are the drawing's
	 * own instances, whose places on the schematic then mean nothing yet.
	 */
	breadboard?: Breadboard;
	/**
	 * The circuit's other drawing, when it has both: its schematic if
	 * `breadboard` is here, and its breadboard if not. `schematic`, `breadboard`
	 * and `probes` are of the drawing that was in view, and say all of the circuit
	 * without this one, so a build that does not know it loses only that drawing:
	 * the version does not move for it.
	 */
	other?: OtherDrawing;
	editor?: EditorState;
}

/** A document from a build newer than this one. */
export class NewerFormatError extends Error {
	constructor(
		readonly found: number,
		what: string
	) {
		super(tooNew(what, { found, known: FORMAT_VERSION }));
	}
}

// Written out for each kind of document: in most languages the article and the
// verb go with the noun.
function tooNew(what: string, formats: { found: number; known: number }): string {
	if (what === 'link') {
		return t(
			'That link was made by a newer version of repath (format {found}). This version can read up to format {known}. Reload the page and open it again.',
			formats
		);
	}
	if (what === 'saved draft') {
		return t(
			'That saved draft was made by a newer version of repath (format {found}). This version can read up to format {known}. Reload the page and open it again.',
			formats
		);
	}
	return t(
		'That file was made by a newer version of repath (format {found}). This version can read up to format {known}. Reload the page and open it again.',
		formats
	);
}

function notACircuit(what: string): Error {
	if (what === 'link') return new Error(t('That link is not a repath circuit.'));
	if (what === 'saved draft') return new Error(t('That saved draft is not a repath circuit.'));
	return new Error(t('That file is not a repath circuit.'));
}

type Raw = Record<string, unknown>;
type Migration = (doc: Raw) => Raw;

const isObject = (value: unknown): value is Raw =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * v0 is anything written before documents said what they were: a bare
 * schematic, or a schematic with its run length beside it.
 */
function migrate_v0_to_v1(doc: Raw): Raw {
	if (Array.isArray(doc.instances)) return { version: 1, schematic: doc };
	return { ...doc, version: 1 };
}

/**
 * v1 came in two shapes: the file (`schematic` with `stopTime`, `probes` and
 * `settings` beside it) and the draft (the settings flat, and every open level,
 * the drawing included, in `levels`). v2 is the file's shape with a `format`
 * marker, and a draft is that plus `editor`.
 */
function migrate_v1_to_v2(doc: Raw): Raw {
	if (!Array.isArray(doc.levels)) {
		return {
			format: FORMAT,
			version: 2,
			schematic: doc.schematic,
			stopTime: doc.stopTime,
			probes: doc.probes ?? [],
			settings: doc.settings ?? {}
		};
	}
	const [root, ...open] = doc.levels as Raw[];
	return {
		format: FORMAT,
		version: 2,
		schematic: root?.schematic,
		stopTime: doc.stopTime,
		probes: root?.probes ?? [],
		settings: {
			temperature: doc.temperature,
			logicFamily: doc.logicFamily,
			sample: doc.sample,
			sweepCount: doc.sweepCount,
			analysis: doc.analysis,
			acStart: doc.acStart,
			acStop: doc.acStop
		},
		editor: {
			exampleId: doc.exampleId ?? '',
			channels: doc.channels ?? {},
			levels: open
		}
	};
}

/**
 * v3 can hold a breadboard. A v2 document is a v3 one without one, so nothing
 * changes; the version moves so that a v2 build, which would drop the board
 * and show a pile of unwired parts, refuses a v3 document instead.
 */
function migrate_v2_to_v3(doc: Raw): Raw {
	return { ...doc, version: 3 };
}

/**
 * v4 lets a part be flipped, which v3 has no field for. Nothing has to move: a
 * part that was never flipped says so by saying nothing. The number moves on
 * anyway, because the opposite silence is worse — a v3 build reading a v4 file
 * would drop the flips and draw a different circuit without a word.
 */
function migrate_v3_to_v4(doc: Raw): Raw {
	return { ...doc, version: 4 };
}

/** `MIGRATIONS[n]` turns a version-n document into a version n+1 one. */
export const MIGRATIONS: readonly Migration[] = [
	migrate_v0_to_v1,
	migrate_v1_to_v2,
	migrate_v2_to_v3,
	migrate_v3_to_v4
];

/** Which version a document says it is; one that says nothing is v0. */
export function versionOf(raw: Raw): number {
	return typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version >= 0
		? raw.version
		: 0;
}

/** The drawing with every part, those of its blocks too, brought up from the format it was written in. */
function upgradeParts(schematic: Schematic, written: number): Schematic {
	const parts = (instances: Instance[]) =>
		instances.map((part) => (isObject(part) && isObject(part.params) ? filled(migrateInstance(readWritten(part), written)) : part));
	const { blocks } = schematic;
	return {
		...schematic,
		instances: parts(schematic.instances),
		...(Array.isArray(blocks)
			? { blocks: blocks.map((b) => (Array.isArray(b?.instances) ? { ...b, instances: parts(b.instances) } : b)) }
			: {})
	};
}

/** The blocks a draft was left inside, brought up as the drawing is. */
function upgradeLevels(editor: EditorState, written: number): EditorState {
	const levels = editor.levels.map((level) =>
		Array.isArray(level?.schematic?.instances) ? { ...level, schematic: upgradeParts(level.schematic, written) } : level
	);
	return { ...editor, levels };
}

/**
 * Bring a document of any version this build knows up to the current one.
 *
 * Only the envelope is checked here: that it is a document, of a version that
 * can be read, with a drawing in it. What the drawing holds is checked where it
 * is opened, which has to know the catalog anyway. `what` names the document in
 * the error, the way the person handed it over: a file, a link, a draft.
 */
export function migrate(raw: unknown, what = 'file'): RepathDocument {
	if (!isObject(raw)) throw notACircuit(what);
	if (raw.format !== undefined && raw.format !== FORMAT) {
		throw notACircuit(what);
	}
	const found = versionOf(raw);
	if (found > FORMAT_VERSION) throw new NewerFormatError(found, what);
	let doc = raw;
	for (let v = found; v < FORMAT_VERSION; v++) doc = MIGRATIONS[v](doc);
	const schematic = doc.schematic as Schematic | undefined;
	if (!isObject(schematic) || !Array.isArray(schematic.instances)) {
		throw notACircuit(what);
	}
	// A draft is what was on this screen, and nobody else can have made it: it
	// comes back whatever its size, rather than keep somebody from their work.
	if (what !== 'saved draft') documentMustFit(schematic);
	// A draft keeps its values, being what was on this screen: it gets only what
	// holds for a document of the current format.
	const written = what === 'saved draft' ? FORMAT_VERSION : found;
	const drawing = upgradeParts(schematic, written);
	const editor = isObject(doc.editor) ? readEditor(doc.editor) : null;
	const stopTime = doc.stopTime;
	return {
		format: FORMAT,
		version: FORMAT_VERSION,
		schematic: { ...drawing, wires: Array.isArray(drawing.wires) ? drawing.wires : [] },
		stopTime: typeof stopTime === 'number' && Number.isFinite(stopTime) && stopTime > 0 ? stopTime : 1e-3,
		probes: Array.isArray(doc.probes) ? doc.probes.filter((p): p is string => typeof p === 'string') : [],
		settings: isObject(doc.settings) ? (doc.settings as CircuitSettings) : {},
		...(doc.breadboard !== undefined ? { breadboard: readBreadboard(doc.breadboard, what) } : {}),
		...readOther(doc, written, what),
		...(editor ? { editor: upgradeLevels(editor, written) } : {})
	};
}

/**
 * The circuit's other drawing, as a field to spread in. One that cannot be read
 * is left out: the drawing in view is the whole circuit, and opens without it.
 */
function readOther(doc: Raw, written: number, what: string): { other?: OtherDrawing } {
	const raw = doc.other;
	if (!isObject(raw) || !isObject(raw.schematic) || !Array.isArray(raw.schematic.instances)) return {};
	// It is the other one of the two, or it is none.
	if ((raw.breadboard === undefined) === (doc.breadboard === undefined)) return {};
	const schematic = raw.schematic as unknown as Schematic;
	const refs = (value: unknown) => Array.isArray(value) && value.every((ref) => ref === null || typeof ref === 'string');
	try {
		// With the blocks of the drawing in view, which are the ones it is opened with.
		const { blocks, subcircuits } = doc.schematic as Schematic;
		if (what !== 'saved draft') documentMustFit({ ...schematic, blocks, subcircuits });
		const drawing = upgradeParts(schematic, written);
		return {
			other: {
				schematic: { ...drawing, wires: Array.isArray(drawing.wires) ? drawing.wires : [] },
				...(raw.breadboard !== undefined ? { breadboard: readBreadboard(raw.breadboard, what) } : {}),
				twins: Object.fromEntries(Object.entries(isObject(raw.twins) ? raw.twins : {}).filter(([, value]) => refs(value))) as Twins,
				...(typeof raw.logic === 'string' ? { logic: raw.logic } : {}),
				...(raw.made === true ? { made: true } : {})
			}
		};
	} catch {
		return {};
	}
}

function readEditor(raw: Raw): EditorState {
	return {
		exampleId: typeof raw.exampleId === 'string' ? raw.exampleId : '',
		channels: isObject(raw.channels) ? (raw.channels as EditorState['channels']) : {},
		levels: Array.isArray(raw.levels) ? (raw.levels as EditorLevel[]) : []
	};
}

/** A circuit as a current document. */
export function toDocument(circuit: SharedCircuit, editor?: EditorState): RepathDocument {
	return {
		format: FORMAT,
		version: FORMAT_VERSION,
		schematic: circuit.schematic,
		stopTime: circuit.stopTime,
		probes: circuit.probes ?? [],
		settings: circuit.settings ?? {},
		...(circuit.breadboard ? { breadboard: circuit.breadboard } : {}),
		...(circuit.other ? { other: circuit.other } : {}),
		...(editor ? { editor } : {})
	};
}

/** A document as the text of a `.repath` file. */
export function serializeDocument(doc: RepathDocument): string {
	// Indented, because a file is something people diff, attach to an issue and
	// now and then fix by hand; a link is where the bytes are counted.
	return JSON.stringify(doc, null, 2);
}

/** The text of a `.repath` file, of any version, as a current document. */
export function parseDocument(text: string, what = 'file'): RepathDocument {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		throw notACircuit(what);
	}
	return migrate(raw, what);
}
