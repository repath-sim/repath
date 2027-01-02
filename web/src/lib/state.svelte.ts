/**
 * Editor state.
 *
 * Connectivity and the compiled netlist are derived, never stored. Anything that
 * caches them has to remember to invalidate, and the moment that goes wrong the
 * simulator quietly runs the circuit you drew a minute ago.
 */

import { later, listed, sentences } from './i18n';
import { TRACE_COLOURS } from '$lib/theme';
import {
	EngineError,
	ensureEngine,
	runDcSweep,
	runFrequencySweep,
	runNoise,
	runInSlices,
	I2C_DRAWN_STEP,
	type DcSweepRun,
	type FrequencyRun,
	type McuNotice,
	type SolveFailure,
	type TransientRun
} from './engine';
import { familiesLoaded, loadFamilies } from './family-loader.svelte';
import { failureReason, locateFailure, type LocatedFailure } from './schematic/culprits';
import { Spread } from './spread';
import { exampleFor } from './example-shelf';
import { sampleIndexAt } from './schematic/flow';
import { tm1637Part } from './schematic/tm1637';
import { STEPPER_STARTS_AT, STEPPER_TURNS_AT, stepperPart, type StepperFrame } from './schematic/stepper-motor';
import { IR_RECEIVER_KIND, IR_REMOTE_KIND } from './schematic/infrared';
import { contactControlFrom, inRun, isClosedAt, isHighAt, keptOperations } from './schematic/contacts';
import { looseWarning, portKey } from './schematic/loose-pins';
import { closedByHand, contactElement, contactKeys, contactPoints, controlId, engineLevel, handAt, keptWork, infraredPoints, movedBy, type HandState, WORKED_KINDS } from './schematic/hands';
import { dipFlipped } from './schematic/dip-switch';
import { Acquisition, type DebugListener } from './acquire';
import { dialled, dialSince, METER_RATE, readMeter, readSupply, type Dialled, type InstrumentReading, type ShownCurves } from './meter';
import { drivesSweep, INSTRUMENT_KINDS, METER_KIND, TRACER_KIND } from './schematic/instruments';
import { fetchParts, partsLoaded } from './part-loader.svelte';
import { liveChanges, type RetuneAt } from './retune';
import { acTap, currentHandle, currentLabel, leadsOf, probeTerms, sumTerms, type Lead, type Term } from './current';
import { nameRefusal } from './entry';
import type { Capture } from './capture';
import { Trace, endName, readEndName, wireRef, type EndToken, type JumperRef, type Step } from './trace';
import type { CircuitSettings, SharedCircuit } from './share';
import {
	DEFAULT_DC_START,
	DEFAULT_DC_STEP,
	DEFAULT_DC_STOP,
	currentCandidates,
	dcSweepValues,
	pickSweepSource,
	sweptRail,
	type SweepSource,
	sweepSources
} from './dc-sweep';
import { noiseInputs, noiseNets, noiseSource, type NoiseRun } from './noise';
import { DEFAULT_TRIGGER, compactTrigger, readTrigger, type TriggerSettings } from './trigger';
import { DEFAULT_SPECTRUM, compactSpectrum, readSpectrum, type SpectrumSettings } from './spectrum';
import { MATH_LIMIT, mapKey, mathKey, readMath, type MathChannel, type XyPair } from './math-channels';
import type { ReferenceTrace } from './reference';
import type { DecodeSettings } from './decode/settings';
import {
	isAnalysis,
	migrate,
	parseDocument,
	serializeDocument,
	toDocument,
	type Analysis,
	type EditorLevel,
	type EditorState,
	type RepathDocument
} from './format';
import { DEFAULT_AC_START, DEFAULT_AC_STOP, DEFAULT_TEMPERATURE, openCircuit, readSettings, settleBlocks } from './open';
import { parseSubcircuits } from './spice';
import { findBurnouts, type Burnout } from './schematic/led';
import { beyondSupplies, beyondWarning } from './schematic/beyond';
import { BACKLIGHT_ON, LCD_HISTORY, frameAt, lcdContrast, sameGlass, type GlassSpec, type LcdFrame } from './schematic/lcd';
import { MATRIX_HISTORY, sameMatrix, type MatrixFrame } from './schematic/max7219';
import { OLED_HISTORY, oledDevice, oledPart, type OledFrame } from './schematic/oled';
import { DHT_HISTORY, dhtDevice, dhtPart, type DhtFrame } from './schematic/dht22';
import { DS_HISTORY, dsDevice, dsPart, type DsFrame } from './schematic/ds18b20';
import { PIXEL_HISTORY, pixelsDevice, pixelsPart, samePixels, type PixelFrame } from './schematic/ws2812';
import {
	absorbTones,
	buzzerDevice,
	buzzerPart,
	emptyTrack,
	type BuzzerTrack
} from './schematic/buzzer';
import { Speaker } from './sound';
import { recordServo, servoAt, servoDeviceName, type ServoFrame } from './schematic/servo';
import { DEFAULT_FAMILY, isLogicFamily } from './schematic/logic';
import { groupFrame, outside } from './schematic/groups';
import {
	blockDefinitions,
	blockInUse,
	blockPorts,
	contains,
	flatConnectivity,
	followPorts,
	interior,
	joinedByBoxing,
	landedPins,
	type LandedPin,
	splitByBoxing,
	planBlock,
	reattachCopies,
	registerBlocks,
	selfContained,
	unfoldBlocks,
	writeBack,
	type OpenedFrom
} from './schematic/blocks';
import {
	DEFAULT_STANDARD,
	isSymbolStandard,
	setSymbolStandard,
	type SymbolStandard
} from './schematic/symbols';
import {
	BLOCK_PORT_WIDTH,
	BLOCK_PREFIX,
	blockOf,
	chipOf,
	GRID,
	entryKey,
	keyParts,
	narrowLabels,
	newParams,
	partChoice,
	presetOf,
	freshLabelName,
	definitionFor,
	definitionOf,
	CONTACTS,
	followRenames,
	nextName,
	OPERABLE,
	flipPlacement,
	pinPosition,
	pointKey,
	portFlow,
	READS_ITS_FACE,
	SINGLE_CONTACTS,
	registerKind,
	registerSubcircuits,
	simplifyPath,
	snap,
	transformPoint,
	SUBCIRCUIT_PREFIX,
	validateParam,
	wireSegments,
	withKinds,
	type BlockDef,
	type ComponentDef,
	type PartGroup,
	type Instance,
	type LabelSlot,
	type MirrorAxis,
	type Point,
	type Rotation,
	type Schematic,
	type SubcircuitDef,
	type Wire,
	paramValue
} from './schematic/model';
import { elbow, rerouteMoved, routeWire, type RouteBetween } from './schematic/route';
import { compileSchematic, levelSignal, railWarningsBeyond, withoutInitialConditions, type CompileResult } from './schematic/netlist';
import {
	compileBreadboard,
	holeKey,
	plugRefusal,
	type Breadboard,
	type CompiledBreadboard,
	type Jumper,
	type JumperColour,
	type LegEnd,
	type Placement
} from './breadboard/lower';
import { type Footprint, footprintFor, footprintOf, socketPrint } from './breadboard/footprints';
import { lookOf } from './breadboard/modules';
import { otherOrder, relaid, sitsAs } from './breadboard/relay';
import { roomRefusal } from './breadboard/room';
import { diodeCase } from './breadboard/diode';
import { JUMPER_COLOURS, breadboardRefusal, keptBreadboard } from './breadboard/stored';
import {
	blockedText,
	carriedJumpers,
	carriedProbes,
	probeInTheWay,
	freePlace,
	groupPoints,
	holdGroup,
	moveOf,
	onBoardOf,
	roomOn,
	type Group,
	type Shift
} from './breadboard/group';
import { onBoard, sameEnd, turnedPlacement } from './breadboard/edit';
import { layTable } from './breadboard/table';
import { findMistakes, reversedLeds, unreplaced, type BoardMistake } from './breadboard/mistakes';
import type { ConversionSteps } from './breadboard/from-schematic';
import type { Across } from './breadboard/pair';
import { readTwin, type OtherDrawing, type Twins } from './breadboard/twins';
import { PITCH, type Board } from './breadboard/board';
import { partsOf } from './breadboard/convertible';
import { addAt, freeAt, heldBy, movedBoard, pulled, removedBoard, rerouted, straddling } from './breadboard/clip';
import { busRequest, MASTER_KINDS, type BusLog } from './schematic/adapter';
import { serialBytes, usbSerialName, type LineEnding } from './schematic/serial';
import { appendSerial } from './serial-log';
import { bridgedByPaste, joinedByPaste, mergeSubcircuits, reachedDefinitions, renameSubcircuitKinds } from './schematic/paste';
import {
	buildConnectivity,
	netLabel,
	onlyMeasured,
	openForPins,
	pinKey,
	pinPartition,
	probePin,
	swappable,
	tidiedWires,
	unexpectedJoin,
	liesWithin,
	mapProbePins,
	type Connectivity,
	type Net
} from './schematic/nets';

/**
 * Wiring used to be a mode of its own. It is not any more: dragging off a pin or
 * off an existing wire draws one, which is the gesture people reached for
 * anyway, and a wire has to land on something at both ends regardless — so a
 * mode whose whole job was drawing freely had nothing left to do.
 */
export type Tool = { mode: 'select' } | { mode: 'place'; kind: string; part?: string } | { mode: 'wire' };

const SELECT_TOOL: Tool = { mode: 'select' };

/** Tools that still work while a run locks the drawing: they add no part to the circuit. */
const runTool = (tool: Tool): boolean =>
	tool.mode === 'select' || (tool.mode === 'place' && tool.kind === 'probe');

/** What a refused edit says while a run is going. */
export const LOCKED_NOTE = later('Stop to edit.');

/** What an edit to a board says with none shown. */
const NO_BOARD = later('There is no breadboard here.');
/** How long a conversion holds the page before it lets it paint, in ms. */
const CONVERTING_SLICE = 60;
const MID_DRAG = later('Finish the drag first.');
/** Said for a board whose schematic is not drawn: it does not stand for the board. */
export const CANNOT_DRAW = later('This board cannot be drawn as a schematic.');

/** A current probe: the leads it is on and what of the run adds up to it. */
export interface CurrentProbe {
	key: string;
	leads: Lead[];
	terms: Term[];
	/** The net the leads are on, and its node and logic net. */
	netIndex: number;
	analog?: string;
	digital?: string;
	label: string;
	colour: string;
}

/** A noise analysis: each plotted net's noise, and what it was referred to. */
export interface NoiseResult {
	traces: { net: string; run: NoiseRun }[];
	input: SweepSource | null;
	elapsedMs: number;
}

export interface ProbeInfo {
	/** Stable handle: a grid point the net passes through. */
	key: string;
	netIndex: number;
	analog?: string;
	digital?: string;
	label: string;
	colour: string;
}

/** Re-exported from where the rest of the palette is, for the code that already reads it here. */
export { TRACE_COLOURS };

let idCounter = 0;
const freshId = () => `e${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/**
 * Take on a whole document, definitions first.
 *
 * The catalog is global and an imported part is not, and the ordering between
 * them is not optional: the first thing to ask what an `x:` part looks like
 * throws if its definition has not been registered. Every path that installs a
 * document — opened, shared, undone — goes through here, rather than each
 * remembering on its own.
 */
/** `{ [key]: value }`, or nothing at all when there is no value. */
function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
	return value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });
}

function adopt(schematic: Schematic): Schematic {
	registerSubcircuits(schematic);
	registerBlocks(schematic);
	return schematic;
}

export type { RouteBetween } from './schematic/route';

/**
 * The spread of a Monte Carlo run: the lowest and highest each signal reached
 * across every sample, on the nominal run's time axis.
 */
export interface Envelope {
	time: Float64Array;
	low: Map<string, Float64Array>;
	high: Map<string, Float64Array>;
}

export { valueAt } from './measure';

/** Everything a drag needs to recompute itself from scratch on each frame. */
interface MoveOrigin {
	/** What was joined to what before anything moved. */
	joined: Connectivity;
	instances: Map<string, Point>;
	wires: Map<string, Point[]>;
	/** Wires left in place, with the end indices riding along with the selection. */
	followers: Map<string, Set<number>>;
	/** Wires being dragged, with the end indices that must stay plugged in. */
	anchors: Map<string, Set<number>>;
	/**
	 * Pairs of pins sitting on the same point with only one of them moving.
	 *
	 * Two pins that touch are joined, with no wire to show for it. Pulling them
	 * apart would silently disconnect the parts — while the same drag on the same
	 * two parts joined by a visible wire keeps them connected, because a wire
	 * follows what it is plugged into. Same picture, opposite outcome, decided by
	 * history the drawing does not record.
	 *
	 * So a wire is drawn as they separate. The id is claimed up front because
	 * `applyMove` runs on every frame of the drag: a fresh one each time would
	 * leave a trail of wires behind the cursor.
	 */
	bonds: Bond[];
	/** The redo stack as it was, so cancelling the drag can hand it back. */
	future: HistoryEntry[];
}

/** A pin-to-pin joint that a drag is about to pull apart. */
interface Bond {
	/** Where both pins are while they are still touching. */
	at: Point;
	/** Id for the wire this becomes, held steady across the frames of the drag. */
	wireId: string;
}

/** A point on the undo stack: the drawing, what is probed on it, and what was selected at the time. */
interface HistoryEntry {
	document: string;
	/**
	 * The breadboard, for a circuit built on one. It belongs to the document
	 * as a whole, whichever level is open, and goes back with every step.
	 */
	breadboard?: string;
	/**
	 * The circuit's other drawing at the time. Shared by every step made in one
	 * stay on this one, so it is not counted against the size of the history.
	 */
	kept: KeptDrawing | null;
	/**
	 * The probes picked on this level, which are as much the document as its
	 * parts: a file keeps them. Held apart from the drawing, so undo put back a
	 * renamed port without the probe on it, which went on following the new
	 * name and watched nothing.
	 */
	probes: string[];
	selection: string[];
	/**
	 * What else the step replaced, for one that replaced the whole document —
	 * an example opened, the drawing cleared. Undoing one of those brought the
	 * drawing back under the example's settings, with the example's probes
	 * pointing at parts that were no longer there.
	 */
	around?: DocumentAround;
	/**
	 * The levels under the open one that the step changed, as they were before
	 * it: slot `k` is `outside[k]`'s drawing and probes (`levelDocs`), left empty where the step did
	 * not touch that level. With a block open the drawing underneath waits on
	 * its own level, and an edit up here can still change it — leaving a block
	 * re-attaches the wires of its copies there, and a port renamed or moved
	 * from the inspector moves the pins of every copy wherever it is placed. A
	 * step that put back only the open level left those levels as the edit had
	 * them. Only what changed is kept, so a step that touched no other level
	 * costs nothing more.
	 */
	levels?: Array<string | undefined>;
	/** The window before a step that widened it, by putting the first board on the drawing. */
	window?: number;
}

/** The two drawings a circuit has. */
export type CircuitView = 'schematic' | 'breadboard';

/** What makes a board of a schematic and carries edits between the two: loaded when it is first needed. */
export type Pairing = typeof import('./breadboard/pair');

/** How going to the other drawing went: nothing to say, or what became of it. */
export interface Shown {
	/** Why it did not. */
	refused?: string;
	/** It was given up on. */
	cancelled?: boolean;
	/** What is another thing on the breadboard made just now than it is on the schematic. */
	changes?: readonly string[];
	/** One that was arranged by hand could not follow and was made again, which Undo takes back. */
	again?: boolean;
}

/** What is watched on a drawing, by what each trace is of there: see `AppState.takeOver`. */
interface Watched {
	probes: string[];
	math: MathChannel[];
	xy: XyPair | null;
	channels: Record<string, { gain: number; offset: number }>;
}

/** The drawing not in view, with what is needed to go back to it as it was left. */
interface KeptDrawing extends OtherDrawing {
	/** The one in view, as text, when the two were last one circuit: as long as it is this, nothing is to be carried. Absent for one from a file. */
	base?: string;
	/** Whether the one in view then was as repath made it. */
	mine?: boolean;
	/** What each trace and name here is there. */
	back: ReadonlyMap<string, string>;
	/** What was watched there and has nothing to stand for it here. */
	unseen: Watched;
}

/** The other drawing, ready to be put in view. */
interface Way extends OtherDrawing {
	made: boolean;
	again?: boolean;
	changes?: readonly string[];
	probes?: readonly string[];
}

/** What the part `id` of one drawing stands for on the one gone to. */
function standing(twins: Twins, id: string, view: CircuitView): string[] {
	const own = (ref: string | null) => (ref === null ? '' : readTwin(ref).path.split('/')[0]);
	if (view === 'schematic') return (twins[id] ?? []).map(own);
	return Object.keys(twins).filter((part) => twins[part].some((ref) => own(ref) === id));
}

const firstBoard = (): Board => ({ id: freshId(), x: 0, y: 0, size: '830', rails: 'continuous' });

const NOTHING_WATCHED: Watched = { probes: [], math: [], xy: null, channels: {} };

const keptFrom = (other: OtherDrawing | undefined): KeptDrawing | null => (other ? { ...other, back: new Map(), unseen: NOTHING_WATCHED } : null);

/** What goes with a drawing besides its parts: what is watched and how it is run. */
interface DocumentAround {
	stopTime: number;
	exampleId: string;
	settings: CircuitSettings;
}

/**
 * The editor as a draft keeps it: see `AppState.draft`. A document like any
 * other, with the editor's own state in `editor`.
 */
export type DraftDocument = RepathDocument & { editor: EditorState };

const HISTORY_LIMIT = 100;
/**
 * Ceiling on the serialized undo stack.
 *
 * A hundred snapshots of a large schematic is tens of megabytes held for the
 * whole session. Eight is generous for any circuit that fits on a screen and
 * still bounds the worst case; the oldest entries are the first to go, being the
 * ones least likely to be wanted.
 */
const HISTORY_BYTES = 8 * 1024 * 1024;

/** Whether two points on the history are the same document: the drawing and its probes. */
function sameState(a: HistoryEntry, b: HistoryEntry): boolean {
	return (
		a.document === b.document &&
		a.breadboard === b.breadboard &&
		a.probes.length === b.probes.length &&
		a.probes.every((probe, k) => probe === b.probes[k])
	);
}

/** What a step on the undo stack holds, against `HISTORY_BYTES`: its drawing and the other levels it changed. */
function entryBytes(entry: HistoryEntry): number {
	let bytes = entry.document.length + (entry.breadboard?.length ?? 0);
	for (const probe of entry.probes) bytes += probe.length;
	for (const level of entry.levels ?? []) bytes += level?.length ?? 0;
	return bytes;
}

/**
 * How many places a paste with nowhere to land tries, a few grid steps further
 * from the original each time, before saying it found nowhere clear.
 */
const PASTE_TRIES = 8;

/** What to do about a port whose pin would land on something outside its block. */
const CLEAR_OUTSIDE = later('Clear that place outside the block first.');

/**
 * How long a run lasts before anybody has said otherwise.
 *
 * Five milliseconds: long enough to see a supply settle or an audio-rate signal
 * go round a few times, short enough that a circuit doing something fast is not
 * a vertical line. Every example carries its own; this is what an empty sheet
 * starts with.
 */
const DEFAULT_STOP_TIME = 5e-3;
/** The window a board's program is watched in, as the examples have it: it plays at real time. */
const BOARD_STOP_TIME = 4;
const isBoard = (kind: string) => chipOf(kind)?.role === 'microcontrollers';

/**
 * What a part nobody has operated answers with: one list, not a new one per
 * question, so what is worked out from it can be kept against it.
 */
const NO_OPERATIONS: readonly number[] = Object.freeze([]);

/** The shortest a key of a module is held, in seconds. */
const TAP = 30e-3;

const STANDARD_KEY = 'repath.symbols';
/** Why a port name that would not fit inside the box's edge is refused. */
const PORT_TOO_LONG = later('A port name is at most {count} characters.', { count: BLOCK_PORT_WIDTH });

/** The standard chosen last time, if the browser kept it. */
function rememberedStandard(): SymbolStandard {
	try {
		const stored = localStorage.getItem(STANDARD_KEY);
		if (stored && isSymbolStandard(stored)) return stored;
	} catch {
		// No storage here; the default is fine.
	}
	return DEFAULT_STANDARD;
}

/** How a board is drawn: in 3D, or flat from above. */
export type BoardRender = '3d' | 'flat';

const BOARD_RENDER_KEY = 'repath.board';

/**
 * The way of drawing the board chosen last time, if the browser kept it.
 * Flat until somebody chooses 3D: a push to `main` is a deploy, and 3D is
 * still a preview.
 */
function rememberedBoardRender(): BoardRender {
	try {
		if (localStorage.getItem(BOARD_RENDER_KEY) === '3d') return '3d';
	} catch {
		// No storage here; the default is fine.
	}
	return 'flat';
}

/** `Block 1`, `Block 2`… — the first number not already in use. */
function nextBlockName(blocks: readonly BlockDef[]): string {
	const taken = new Set(blocks.map((b) => b.name));
	for (let n = 1; ; n++) {
		const name = `Block ${n}`;
		if (!taken.has(name)) return name;
	}
}

/** `Group 1`, `Group 2`… — the first number not already in use. */
function nextGroupName(groups: readonly PartGroup[]): string {
	const taken = new Set(groups.map((g) => g.name));
	for (let n = 1; ; n++) {
		const name = `Group ${n}`;
		if (!taken.has(name)) return name;
	}
}

/** What a microcontroller has said during a run. */
export interface McuLog {
	/** The serial output of each of its ports as text, the newest end of it. */
	text: string[];
	/** How many lines each port has sent in all: the text does not keep them. */
	lines: number[];
	/** How many bytes it has sent in all, which is where the next poll starts. */
	bytes: number;
	/** The parts of the chip it used that are not simulated, oldest first. */
	notices: McuNotice[];
	fault: { message: string; time: number } | null;
	/** The baud rate the receiver of each port is set to, or null while it is not listening. */
	listening: Array<number | null>;
}

export { appendSerial };

/** The names of the devices of one type in a compiled netlist. */
function devicesOfType(netlist: unknown, type: string): string[] {
	const devices = (netlist as { devices?: Array<{ type: string; name: string }> } | null)?.devices;
	return (devices ?? []).filter((device) => device.type === type).map((device) => device.name);
}

/**
 * The names of the servo parts in a compiled netlist: each is an engine
 * device under `servoDeviceName` of the part's name.
 */
function servoParts(netlist: unknown): string[] {
	const suffix = servoDeviceName('');
	return devicesOfType(netlist, 'servo').map((device) => device.slice(0, -suffix.length));
}

class AppState {
	/**
	 * An empty sheet.
	 *
	 * It used to open on the first example, on the grounds that a simulator has
	 * to show you something working before it asks you to build something. What
	 * that actually does is put somebody else's circuit in the way of yours:
	 * opening the app means clearing it first, every time. The examples are one
	 * menu away and the palette is already open, which is invitation enough.
	 */
	schematic = $state<Schematic>({ instances: [], wires: [] });
	/**
	 * Where the parts are plugged in, for a circuit built on a breadboard; null
	 * for one that is only drawn. The parts are the drawing's own instances, so
	 * a name or a value changed in the inspector is changed on the board. While
	 * there is one, the circuit is compiled from the board, not from where its
	 * parts are drawn.
	 */
	breadboard = $state<Breadboard | null>(null);
	/**
	 * The circuit's other drawing, once it has two: the schematic while the
	 * board is in view, and the board while the schematic is. It is as it was
	 * left, and what is edited meanwhile is carried to it when it is gone to.
	 */
	private kept = $state.raw<KeptDrawing | null>(null);
	/**
	 * How the board is drawn, in 3D or flat. The reader's choice and not the
	 * circuit's: kept per browser, never saved with a document or put in a
	 * link, which opens in whichever the reader's machine can show.
	 */
	boardRender = $state<BoardRender>(rememberedBoardRender());
	/** Whether the 3D board is the one on screen: set by it as it comes and goes. */
	board3d = $state(false);
	/** The colour the next jumper is drawn in: the last one chosen, so a run of red rail jumpers is quick. */
	jumperColour = $state<JumperColour>('red');
	/** What the board last refused, to be said where it happened; counted, so the same words twice are said twice. */
	boardNote = $state<{ text: string; serial: number; first: boolean } | null>(null);
	#tool = $state<Tool>({ mode: 'select' });
	/**
	 * What a press on the drawing does. While the run locks the drawing only
	 * the select tool, or a probe in the hand, is offered: the others build.
	 */
	get tool(): Tool {
		const tool = this.#tool;
		return this.locked && !runTool(tool) ? SELECT_TOOL : tool;
	}
	set tool(tool: Tool) {
		if (!runTool(tool) && this.refuse()) return;
		this.#tool = tool;
	}
	selection = $state<string[]>([]);
	/** A finger is picking several: a tap adds or takes out rather than replacing the selection. */
	selecting = $state(false);
	probes = $state<string[]>([]);
	/**
	 * Where each channel's knobs are set, by probe.
	 *
	 * A scope that fits everything for you is convenient and is not a scope: the
	 * whole craft of using one is turning a signal up until you can see what it is
	 * doing and sliding it clear of the others. Kept per probe rather than per
	 * trace index so a channel keeps its settings when another is switched off.
	 *
	 * `gain` multiplies, `offset` slides, in divisions of the grid.
	 */
	channels = $state<Record<string, { gain: number; offset: number }>>({});

	/** One step of a knob, in the 1-2-5 sequence every scope has ever used. */
	adjustGain(key: string, direction: number): void {
		const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
		const at = this.channels[key]?.gain ?? 1;
		const nearest = steps.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a));
		const next = steps[Math.min(Math.max(steps.indexOf(nearest) + direction, 0), steps.length - 1)];
		this.channels[key] = { gain: next, offset: this.channels[key]?.offset ?? 0 };
	}

	adjustOffset(key: string, direction: number): void {
		const current = this.channels[key] ?? { gain: 1, offset: 0 };
		this.channels[key] = { ...current, offset: current.offset + direction * 0.25 };
	}

	/** Put a channel back where it started. */
	resetChannel(key: string): void {
		delete this.channels[key];
		this.channels = { ...this.channels };
	}

	/**
	 * The scope's trigger. Off by default, which is the roll mode the scope
	 * always had; the rest is what a bench scope comes up with.
	 */
	trigger = $state<TriggerSettings>({ ...DEFAULT_TRIGGER });

	/** The spectrum under the scope, and how it is taken. */
	spectrum = $state<SpectrumSettings>({ ...DEFAULT_SPECTRUM });

	/** Change some of the trigger's settings, keeping the rest. */
	setTrigger(change: Partial<TriggerSettings>): void {
		this.trigger = readTrigger({ ...this.trigger, ...change });
	}

	setSpectrum(change: Partial<SpectrumSettings>): void {
		this.spectrum = readSpectrum({ ...this.spectrum, ...change });
		if (this.spectrum.on) this.xy = null;
	}

	/** The scope's math channels. */
	math = $state<MathChannel[]>([]);

	addMath(channel: MathChannel): void {
		this.math = readMath([...this.math, channel]).slice(0, MATH_LIMIT);
	}

	/** Change the channel at `index`, keeping what its knobs were set to. */
	setMath(index: number, change: Partial<MathChannel>): void {
		const was = this.math[index];
		if (!was) return;
		const now = { ...was, ...change };
		// The same sum twice is one channel.
		if (this.math.some((other, at) => at !== index && mathKey(other) === mathKey(now))) return;
		const knobs = this.channels[mathKey(was)];
		if (knobs) {
			delete this.channels[mathKey(was)];
			this.channels = { ...this.channels, [mathKey(now)]: knobs };
		}
		this.math = this.math.with(index, now);
	}

	removeMath(index: number): void {
		const was = this.math[index];
		if (!was) return;
		this.resetChannel(mathKey(was));
		this.math = this.math.toSpliced(index, 1);
	}

	/** The traces the XY display plots against each other, when it is on. */
	xy = $state<XyPair | null>(null);

	/** The scope's XY display, on or off. It takes the place of the spectrum. */
	setXy(pair: XyPair | null): void {
		this.xy = pair;
		if (pair && this.spectrum.on) this.setSpectrum({ on: false });
	}

	/** The traces saved off the screen, drawn behind what comes after. */
	reference = $state.raw<ReferenceTrace[] | null>(null);

	/** A net as a file takes it: edge by edge where the lanes show a band. The record is left as it is. */
	filedLine(net: number) {
		const aside = this.acquiring?.aside(this.result!.netNames[net]);
		return aside ? this.capture!.unfolded(net, aside) : null;
	}

	/** When a transfer on a signal was not drawn on its line, for a file to say so. */
	unseenOf(signal: string) {
		return this.acquiring?.unseen(signal);
	}

	/** The logic analyzer: null while it is shut. Of this session, and in no link. */
	get decoder(): DecodeSettings | null {
		return this.decoding;
	}

	set decoder(next: DecodeSettings | null) {
		this.decoding = next;
		const tx = next?.protocol === 'uart' ? next.lines.tx : undefined;
		if (tx?.startsWith('pin:')) this.listen(tx.slice(4));
		// A run that has stopped is told now, with no frame to do it: its folded edges are put back.
		if (next?.protocol && this.acquiring) {
			this.acquiring.follow();
			this.result = this.capture!.run();
		}
	}

	private decoding = $state.raw<DecodeSettings | null>(null);

	/**
	 * Pins the decoder has been asked to read, which are driven with nothing
	 * else on them. Kept when it closes, or closing it would start the run over.
	 */
	private heard = $state.raw<ReadonlySet<string>>(new Set());
	/** Those that are to be heard from the next run on. */
	private toHear = $state.raw<ReadonlySet<string>>(new Set());

	private listen(pin: string): void {
		if (this.heard.has(pin)) return;
		// A run that has stopped is of the circuit as it was compiled: a pin
		// driven now would make it another circuit, and put the run away.
		if (this.acquiring && !this.acquiring.sweeping) this.toHear = new Set(this.toHear).add(pin);
		else this.heard = new Set(this.heard).add(pin);
	}

	/** The pin a decoder takes that the run did not record, by name; else null. */
	unrecorded(key: string | undefined): string | null {
		if (!this.result || !key?.startsWith('pin:') || !this.toHear.has(key.slice(4))) return null;
		// The drawing names a signal for every net; the run has only those something drives.
		const signal = this.signalOfProbe(key);
		if (signal !== undefined && this.result.netNames.includes(signal)) return null;
		const cut = key.lastIndexOf(':');
		const part = this.schematic.instances.find((instance) => instance.id === key.slice(4, cut));
		return part ? `${part.name}.${key.slice(cut + 1)}` : null;
	}
	stopTime = $state(DEFAULT_STOP_TIME);
	/** Whether the window is one the person chose, which nothing else then changes. */
	private windowChosen = false;
	/**
	 * What the whole circuit is sitting at, in degrees Celsius.
	 *
	 * One number for the drawing rather than one per part, because that is the
	 * question people ask of it: does this still work in a cold car, or inside a
	 * hot enclosure. Twenty-seven is the temperature every datasheet quotes at.
	 */
	temperature = $state(DEFAULT_TEMPERATURE);
	/**
	 * Which logic family the digital parts belong to.
	 *
	 * Only ever visible where the two domains meet: it decides what voltage a
	 * gate puts out and what an input calls a one. One choice for the drawing,
	 * because a board is normally built out of one family.
	 */
	logicFamily = $state(DEFAULT_FAMILY);
	/**
	 * Which drawing standard the symbols are shown in.
	 *
	 * The reader's, not the drawing's: it is not in a share link or a saved
	 * file, because a resistor is the same resistor whichever way it is drawn,
	 * and the person opening the link reads best in the symbols they learnt.
	 * Kept in the browser so it is only ever chosen once.
	 */
	symbolStandard = $state<SymbolStandard>(rememberedStandard());
	/**
	 * Which sample of the circuit is being simulated.
	 *
	 * Zero means every part is exactly its marking, which is the circuit nobody
	 * has ever built. Anything else is a seed: each part is drawn once from inside
	 * its tolerance band and stays there for the run, so what comes out is one
	 * real circuit rather than an average of all of them. Kept as a number so the
	 * same sample can be re-run, shared and reported.
	 */
	sample = $state(0);
	/**
	 * How many samples a Monte Carlo run draws, or zero for none.
	 *
	 * One sample answers "does it work with these parts". This answers the
	 * question anyone actually has, which is "does it work with the parts I am
	 * going to be sent" — and the two have different answers whenever a design is
	 * leaning on a value being what the label says.
	 */
	sweepCount = $state(0);
	/**
	 * Where every sample went, against the nominal run's time axis.
	 *
	 * Kept as the outer edges rather than every trace: a hundred curves drawn on
	 * top of one another is a smear, and the useful thing is the band — how far
	 * the answer can move, not which draw moved it.
	 */
	envelope = $state<Envelope | null>(null);
	/** Set when not every sample of the last sweep ran: how many did, and why the first did not. */
	sweepShort = $state.raw<{ ran: number; of: number; reason: string } | null>(null);

	private dropBand(): void {
		this.envelope = null;
		this.sweepShort = null;
	}

	/** Which example is on screen, or empty for a drawing that is nobody's but yours. */
	exampleId = $state('');
	/**
	 * How many whole drawings have arrived — an example, a link, a file. The
	 * view goes to each one as it comes: a shared drawing is wherever its
	 * author left it, nowhere near the origin the view starts at, and it
	 * arrived under the same empty example id the default drawing already
	 * had, so nothing said it had changed.
	 */
	arrivals = $state(0);

	constructor() {
		setSymbolStandard(this.symbolStandard);
		// The circuit the app opens with is assigned to the field above, which is
		// the one way into the editor that skipped this. Loading an example, opening
		// a file and following a link all tidy first; the default did not, so the
		// schematic everybody sees on arrival was the only one still carrying wires
		// drawn in pieces — and a bare corner where two of them meet is a fixed
		// point that any re-route has to honour, which is what made dragging a part
		// send its wire up and over for no visible reason.
		this.tidyWires();
	}

	/** Net under the cursor, highlighted across every wire that carries it. */
	hoverNet = $state<number | null>(null);

	/** The group whose name is being typed over on the drawing, if any. */
	renamingGroup = $state<string | null>(null);

	/** The part label being typed over on the drawing, if any. */
	editingLabel = $state<{ id: string; slot: LabelSlot } | null>(null);

	/**
	 * What has been done to this editor, in replayable form.
	 *
	 * Always on. The cost is a line of text per operation, and the alternative is
	 * what this project has been doing until now: reconstructing someone's path
	 * from a screenshot and a description, which has been wrong more often than it
	 * has been right.
	 */
	trace = new Trace();

	/** How a trace names the current selection: parts by name, wires by their ends. */
	private selectionRef(): { parts: string[]; wires: string[] } {
		const chosen = new Set(this.selection);
		return {
			parts: this.schematic.instances.filter((i) => chosen.has(i.id)).map((i) => i.name),
			wires: this.schematic.wires.filter((w) => chosen.has(w.id)).map((w) => this.wireToken(w))
		};
	}

	/**
	 * A wire as the trace names it: by its two ends, and which of them it is
	 * where an earlier wire has the same two.
	 */
	private wireToken(wire: Wire): string {
		const ref = wireRef(wire.points);
		const alike = this.schematic.wires.filter((w) => wireRef(w.points) === ref);
		const nth = alike.findIndex((w) => w.id === wire.id);
		return nth > 0 ? `${ref}#${nth + 1}` : ref;
	}

	running = $state(false);
	/**
	 * Everything the instrument still remembers, in the shape a finished run has.
	 *
	 * Replaced on every acquired chunk rather than at the end of a run, because
	 * there is no end: this is a window onto a sweep that is still going.
	 *
	 * Raw, not deep: it is replaced whole and never written into. A deep proxy
	 * put a signal read in front of every sample the drawing touched, and made
	 * fresh proxies for the edge lists on every frame — the colour ramp's scan
	 * of the window alone was a fifth of the main thread.
	 */
	result = $state.raw<TransientRun | null>(null);
	/** The rolling memory behind `result`. */
	capture = $state<Capture | null>(null);
	/** The sweep itself, or null when nothing has been started. */
	acquiring = $state<Acquisition | null>(null);
	/** Follows the runs once somebody has opened it on a sketch; it is loaded then. */
	debugger = $state.raw<DebugListener | null>(null);
	/**
	 * When each part was operated by hand during this run, by instance id.
	 *
	 * Belongs to the run and not to the drawing: it is a record of what somebody
	 * did while it was going, and the next run starts from the circuit as drawn.
	 * The engine has already been told; this is so the blade on screen agrees
	 * with it.
	 */
	operations = $state<Map<string, number[]>>(new Map());
	/**
	 * How many operations of each part `operations` no longer lists: the ones
	 * from before what the run still remembers, let go so that a part worked a
	 * thousand times costs what one worked a dozen times does. Counted so the
	 * inspector can still say how many there were.
	 */
	private forgotten = new Map<string, number>();
	/**
	 * Every value changed while this run was going, and the instant of the run
	 * it changed at, oldest first.
	 *
	 * Unlike an operation, the edit is also written into the drawing — a knob
	 * turned stays turned, and the next run starts from where it was left. This
	 * is the run's own record of when: the run's first part was solved with the
	 * old values, and handing these to a fresh run of the circuit as it was
	 * drawn at the start lands every change on the same instant.
	 */
	retunes = $state<RetuneAt[]>([]);
	/**
	 * The netlist the running sweep is solving now: what it started from, with
	 * every retune since applied. What the next edit is compared with to decide
	 * whether it can go in live. Null when no transient sweep is going.
	 */
	private liveNetlist: unknown = null;
	/**
	 * What each microcontroller has said during this run, by name: the bytes it
	 * sent over serial, as text, and why its CPU stopped if it did.
	 *
	 * Belongs to the run, like `operations`: the engine keeps the log, and this
	 * is the part of it the screen has been shown, topped up every frame.
	 */
	mcuLogs = $state<Record<string, McuLog>>({});
	/** The microcontrollers in the run that is going, to be asked for their logs. */
	private mcuNames: string[] = [];
	/** What each bus master of the run has transferred, by name. */
	busLogs = $state.raw<Record<string, BusLog>>({});
	private busNames: string[] = [];
	/**
	 * What each LCD module has shown during this run, by name: one frame per
	 * change, oldest first, so the drawing can show the glass at whatever
	 * instant playback is at. Not reactive — the live layer is repainted every
	 * frame a run moves, and reads it then.
	 */
	lcdHistory = new Map<string, LcdFrame[]>();
	private lcdNames: string[] = [];
	private glasses: GlassSpec[] = [];
	/** The same for each LED matrix, each frame timed at the change itself. */
	matrixHistory = new Map<string, MatrixFrame[]>();
	private matrixNames: string[] = [];
	/** The same for each OLED. */
	oledHistory = new Map<string, OledFrame[]>();
	private oledNames: string[] = [];
	/** The same for the addressable LEDs. */
	pixelHistory = new Map<string, PixelFrame[]>();
	private pixelNames: string[] = [];
	/** What each DHT22 did during this run, for the inspector: a frame whenever it was asked or its supply changed. */
	private dhtHistory = new Map<string, DhtFrame[]>();
	private dhtNames: string[] = [];
	/** And each DS18B20. */
	private dsHistory = new Map<string, DsFrame[]>();
	private dsNames: string[] = [];
	/**
	 * What each buzzer has played during this run, by name. Not reactive, for
	 * the same reason as `lcdHistory`; a readout follows `playbackTime`.
	 */
	buzzerTracks = new Map<string, BuzzerTrack>();
	private buzzerNames: string[] = [];
	/** Plays the buzzers. Silent until `setSound(true)`, which only a click may call. */
	readonly speaker = new Speaker();
	/** Whether the buzzers are being played aloud. */
	soundOn = $state(false);
	/** When the run last moved, by the wall clock, in milliseconds; null while it is not moving. */
	private movedAt: number | null = null;
	/**
	 * Where each servo's horn was during this run, by the part's name: a frame
	 * whenever it moved or measured a different pulse, oldest first. Not
	 * reactive, like `lcdHistory`; `servoAt` reads it for the inspector.
	 */
	servoHistory = new Map<string, ServoFrame[]>();
	/** What each multimeter and bench supply shows, by name: read at the instant playback is at. */
	meterReadings = $state.raw<ReadonlyMap<string, InstrumentReading>>(new Map());
	/** What each curve tracer last drew, by name: in a run or out of one. */
	traces = $state.raw<ReadonlyMap<string, ShownCurves>>(new Map());
	/** The curves that are still of the drawing as it is: what a glass shows while nothing runs. */
	readonly freshTraces = $derived.by((): ReadonlyMap<string, ShownCurves> => {
		if (this.traces.size === 0) return this.traces;
		const netlist = this.compiled.netlist;
		return new Map(
			[...this.traces].filter(([name, { of }]) => {
				const tracer = this.schematic.instances.find((instance) => instance.name === name);
				return of.netlist === netlist && of.settings === JSON.stringify(tracer?.params);
			})
		);
	});
	/** What every instrument's glass shows. */
	readonly readings = $derived<ReadonlyMap<string, InstrumentReading>>(
		this.traces.size > 0 ? new Map([...this.meterReadings, ...this.traces]) : this.meterReadings
	);
	/** When the meters were last read, so a running display holds each figure a moment. */
	private metersReadAt = 0;
	/** What the meters' dials have put in the circuit during the run. */
	private dials: readonly Dialled[] = [];
	/** The servos in the run, and the last reading of each. */
	private servoReads = new Map<string, ServoFrame | null>();
	error = $state<string | null>(null);
	/**
	 * Where the solve behind `error` failed, in the engine's names, and the
	 * message it came with. Kept against the message rather than cleared
	 * alongside it: everything that clears or replaces the error then retires
	 * this too, without each of those places having to know it exists.
	 */
	private failedWith = $state<{ error: string; failure: SolveFailure } | null>(null);
	/**
	 * The parts and nets on the drawing the last failed solve blames, and a
	 * sentence in the drawing's own names. Null while the error showing is not
	 * a solve's, or there is none.
	 */
	failure = $derived.by((): LocatedFailure | null => {
		const failed = this.failedWith;
		if (!failed || failed.error !== this.error) return null;
		const located = locateFailure(failed.failure, this.compiled, this.schematic);
		return located.nets.length > 0 || located.parts.length > 0 ? located : null;
	});

	/** Show an engine error, keeping what it said about where. */
	private fail(message: string, failure: SolveFailure | null | undefined): void {
		this.error = message;
		this.failedWith = failure ? { error: message, failure } : null;
	}
	/**
	 * Whether results are being kept up to date with the circuit.
	 *
	 * Set by pressing Run and cleared by anything that replaces the whole drawing.
	 * Nothing simulates before that: opening the app on a circuit that is already
	 * running gives no moment to look at it before it moves, and the first thing
	 * anyone does is change something anyway.
	 */
	live = $state(false);
	/**
	 * Something the user needs to know that is not a simulation failure — a share
	 * link that could not be read, a file that would not open.
	 *
	 * Separate from `error` because a run clears that one on success, which is
	 * right for "could not simulate" and quietly wrong for "the link you followed
	 * was broken": the default circuit would load, simulate happily, wipe the
	 * message, and leave someone looking at a circuit that is not the one they
	 * were sent.
	 */
	notice = $state<string | null>(null);

	/** Which analysis the Run button performs. */
	analysis = $state<Analysis>('transient');
	/** Playback belongs to the transient result; stop it when leaving that mode. */
	setAnalysis(mode: Analysis): void {
		if (mode === this.analysis) return;
		this.trace.record({ op: 'analysis', mode });
		// Stopped, not just told it is: clearing `playing` alone left the
		// sweep solving every frame behind the Bode plot, a buzzer sounding,
		// and a Resume button offered for a run that was still going. What it
		// caught stays, frozen, for when the transient view comes back.
		this.stop();
		// The results that were being kept in step belong to the other
		// analysis. An edit from here on waits for Run, like on a fresh sheet.
		this.live = false;
		this.analysis = mode;
	}
	acStart = $state(DEFAULT_AC_START);
	acStop = $state(DEFAULT_AC_STOP);
	acResult = $state<FrequencyRun | null>(null);

	/** The source noise is referred to, by name; empty for whichever [`noiseSource`] picks. */
	noiseInput = $state('');
	/** The noise at each net that was plotted when it was worked out. */
	noiseResult = $state.raw<NoiseResult | null>(null);

	/**
	 * The source the DC sweep turns, by name. Empty, or naming a source that
	 * is no longer drawn, the sweep turns the first one there is.
	 */
	dcSource = $state('');
	dcStart = $state(DEFAULT_DC_START);
	dcStop = $state(DEFAULT_DC_STOP);
	dcStep = $state(DEFAULT_DC_STEP);
	/** Parts whose current the DC sweep plots, by name, in the order they were added. */
	dcCurrents = $state<string[]>([]);
	dcResult = $state<DcSweepRun | null>(null);

	/** Plot a part's current against the sweep, or stop plotting it. */
	toggleCurrent(name: string): void {
		this.dcCurrents = this.dcCurrents.includes(name)
			? this.dcCurrents.filter((n) => n !== name)
			: [...this.dcCurrents, name];
	}

	/** Whether any source is set up to drive the frequency sweep. */
	hasAcDrive = $derived(unfoldBlocks(this.schematic).schematic.instances.some(drivesSweep));

	// -- acquisition -------------------------------------------------------

	/**
	 * Whether the simulation is going.
	 *
	 * Not "whether a recording is being replayed", which is what this used to
	 * mean. Time only moves forward here, and it moves because the engine is
	 * being asked for the next piece of the run — so a switch thrown at this
	 * instant is thrown at this instant, once, and the past keeps whatever it
	 * already had in it.
	 */
	playing = $state(false);

	/**
	 * Whether a click on a switch, toggle or button works it. Only while a run is
	 * going: stopped, the drawing is being edited, and a click there selects and
	 * drags a part like any other rather than flipping it as it is picked up.
	 */
	get operating(): boolean {
		return this.playing && this.acquiring !== null && this.analysis === 'transient';
	}

	#asked = 0;
	/**
	 * For a drawing that takes a while to come, a file's or a link's: what this
	 * returns says whether nothing was asked for since, and it may still land.
	 */
	ask(): () => boolean {
		const mine = ++this.#asked;
		return () => mine === this.#asked;
	}

	/** How many drawings are on their way to the sheet. */
	#arriving = $state(0);
	/** Whether one is: what is drawn until it lands would be replaced by it, so nothing is. */
	get opening(): boolean {
		return this.#arriving > 0;
	}
	/** Hold the sheet for a drawing on its way. Call what this returns as it lands, or as it will not. */
	hold(): () => void {
		this.#arriving++;
		let held = true;
		return () => {
			if (held) this.#arriving--;
			held = false;
		};
	}
	/** What asks again for a drawing that did not come: offered beside the notice that says so, while it is up. */
	retry = $state.raw<{ notice: string; run: () => void } | null>(null);

	/**
	 * Whether the drawing is locked against edits: while a sweep is moving.
	 *
	 * A run is a bench with the circuit powered. Hands go on the controls —
	 * switches, buttons, a knob, a value the running circuit takes in place —
	 * and not on the layout. A stopped sweep is not locked: Stop is how
	 * editing comes back, and an edit then puts the stopped run away.
	 */
	get locked(): boolean {
		return this.playerOnly || this.opening || this.operating;
	}

	/**
	 * Set by the embedded page: the circuit is run and operated there and never
	 * edited, whether or not a run is going.
	 */
	playerOnly = $state(false);

	/** A part or a wire in the hand is put down when a run starts: it could not be used. */
	private putDownTool(): void {
		if (!runTool(this.#tool)) this.#tool = SELECT_TOOL;
	}

	/** Edits refused while locked, counted so the run-mode note can draw the eye. */
	refusals = $state(0);

	/** True, and counted, when the drawing is locked and the edit must not go in. */
	refuse(): boolean {
		if (!this.locked) return false;
		this.refusals++;
		return true;
	}

	/**
	 * Whether `value` for `key` goes into the running circuit in place: the
	 * netlist with it differs from the one now only in values a run can take.
	 * Compiled on a copy, so asking changes nothing.
	 */
	private takesLive(instance: Instance, key: string, value: number | string): boolean {
		const now = this.compiled.netlist;
		if (!now) return false;
		const params = { ...instance.params, [key]: value };
		const schematic = {
			...this.schematic,
			instances: this.schematic.instances.map((i) => (i.id === instance.id ? { ...i, params } : i))
		};
		const next = this.compileCircuit(schematic);
		return next.netlist !== null && liveChanges(now, next.netlist) !== null;
	}

	/**
	 * The selected part's values that a running circuit takes in place, by
	 * key. Null while nothing is locked. Each is tried on a copy with the value
	 * moved, which is a compile per field: only for the one part on show.
	 */
	private liveKeys = $derived.by((): { id: string; keys: Set<string> } | null => {
		if (!this.locked || this.selectedInstances.length !== 1) return null;
		const instance = this.selectedInstances[0];
		const keys = new Set<string>();
		for (const param of definitionFor(instance).params) {
			// All of a bus master's say what to send next, whatever is typed in them.
			if (MASTER_KINDS.has(instance.kind)) keys.add(param.key);
			if (param.hidden || keys.has(param.key)) continue;
			// An instrument's selectors are turned with the circuit running.
			const chosen = typeof param.default === 'string';
			if (chosen && !INSTRUMENT_KINDS.has(instance.kind)) continue;
			const value = chosen ? String(paramValue(instance, param)) : Number(paramValue(instance, param));
			const tries =
				typeof value === 'string'
					? (param.choices ?? []).map((c) => c.value)
					: // The last is for a level at 0 in a range about it, as an offset is.
						[value * 1.5, value * 0.5, ((param.min ?? 0) + (param.max ?? 1)) / 2, value + 1];
			const moved = tries.find((v) => v !== value && validateParam(param, v) === null);
			if (moved !== undefined && this.takesLive(instance, param.key, moved)) keys.add(param.key);
		}
		return { id: instance.id, keys };
	});

	/** Whether a value of a part can be edited now: always, unless a run locks it out. */
	editable(id: string, key: string): boolean {
		if (!this.locked) return true;
		const live = this.liveKeys;
		return live !== null && live.id === id && live.keys.has(key);
	}
	/**
	 * The instant the drawing is showing.
	 *
	 * The newest sample while the run is going. Frozen — and movable, within what
	 * memory still holds — once it is stopped, which is the one place a scope lets
	 * you look at something that has already happened.
	 */
	playbackTime = $state(0);
	/**
	 * How fast the sweep goes: a multiple of the default four-second sweep of
	 * the window, or `'real'` for a simulated second per real second whatever
	 * the window is.
	 *
	 * The two are different questions. A multiple keeps the trace moving across
	 * the screen at a pace the eye can follow, and a wide window then runs far
	 * faster than the clock on the wall — a hundred-second window at 1× is
	 * twenty-five seconds a second. Real time is what a lamp is judged by: a
	 * one-hertz blink is one a second, and no other setting shows it that way.
	 */
	playbackSpeed = $state<number | 'real'>(1);
	showVoltage = $state(true);
	showCurrent = $state(true);
	showLight = $state(true);
	/**
	 * Numbers on the drawing: what each net sits at, and what each part carries.
	 *
	 * Off by default. Colour and motion say *roughly* at a glance, which is what
	 * you want while watching something move; a number says exactly, which is what
	 * you want when you have stopped to check one. Showing both at once on every
	 * net buries the circuit under its own readout.
	 */
	showValues = $state(false);

	/**
	 * Which LEDs did not survive the run, and when each one went.
	 *
	 * The engine decides this during the run, not here — a failed part is open for
	 * the rest of it, so the waveforms already account for it. All this does is
	 * match the names back to the instances on the canvas.
	 */
	burnouts = $derived.by((): Burnout[] => {
		const run = this.result;
		if (!run || this.analysis !== 'transient') return [];
		return findBurnouts(this.schematic, run);
	});

	/**
	 * Current through a component at the instant playback is showing.
	 *
	 * What a probe on the schematic would read. Null when nothing has been run, or
	 * when the part is not in the result — a component added since the last run has
	 * no answer yet, and inventing a zero for it would read as "no current here"
	 * rather than "nobody asked".
	 */
	currentThrough(name: string): number | null {
		const run = this.result;
		if (!run || this.analysis !== 'transient') return null;
		const element = run.elementNames.indexOf(name);
		const series = element < 0 ? undefined : run.currents[element];
		if (!series) return null;
		return series[sampleIndexAt(run.time, this.playbackTime)] ?? null;
	}

	/** Simulated seconds per real second at the current speed setting. */
	get playbackRate(): number {
		if (this.playbackSpeed === 'real') return 1;
		return (this.stopTime / 4) * this.playbackSpeed;
	}

	/**
	 * Stop the sweep, and keep what is on the screen.
	 *
	 * A scope's Stop: the trace freezes where it is and stays there to be
	 * measured. The drawing keeps its colours and its readings too — they are the
	 * last instant of a real run, not a leftover — which is the opposite of what
	 * this used to do, when stopping wiped the overlay off entirely.
	 */
	stop(): void {
		this.playing = false;
		this.acquiring?.stop();
		this.hush();
		this.debugger?.rest();
		this.readMeters(true);
	}

	/**
	 * Turn the buzzers' sound on or off. On has to come from a click: a
	 * browser lets a page start making sound only then. False if this browser
	 * cannot play it.
	 */
	async setSound(on: boolean): Promise<boolean> {
		if (!on) {
			this.speaker.disable();
			this.soundOn = false;
			return true;
		}
		const ok = await this.speaker.enable();
		this.soundOn = ok;
		return ok;
	}

	/** Stop the speaker where it is: the instant stopped moving. */
	private hush(): void {
		this.movedAt = null;
		this.speaker.silence();
	}

	/**
	 * Throw the run away and go back to the drawing at rest.
	 *
	 * Stop keeps the trace on screen to be measured; this is the other thing a
	 * person wants after a run, which is to have it gone. Time goes back to zero,
	 * the scope empties, every switch shows the position it is drawn in, and
	 * nothing simulates again until Run is pressed — the same state the app opens
	 * in, and the one an edit no longer restarts from on its own.
	 */
	reset(): void {
		if (!this.acquiring && !this.result && !this.live) return;
		this.trace.record({ op: 'reset' });
		this.discardRun();
		this.live = false;
	}

	/** How fast the engine goes, against what is asked of it: 1 where it keeps up. */
	get keeping(): number {
		// The clock is what changes every frame; the acquisition object is the same
		// one throughout, and a plain field on it would never announce itself.
		void this.playbackTime;
		return this.acquiring?.keeping ?? 1;
	}

	/**
	 * Whether it is far enough behind to be worth saying. A stiff circuit cannot
	 * always be solved as fast as it is asked for, and that shows up as slow
	 * motion — better named than left for somebody to find by a clock.
	 */
	get lagging(): boolean {
		return this.playing && this.keeping < 0.85;
	}

	/** Whether there is a run to carry on: one that failed has nothing, and another analysis has no clock. */
	get stopped(): boolean {
		return this.analysis === 'transient' && this.acquiring !== null && !this.playing && !this.running && this.error === null;
	}

	togglePlay(): void {
		if (this.playing) {
			this.stop();
			return;
		}
		// Space with a part still on the pointer: a run started now would lock the
		// drawing under a move that goes on.
		if (this.dragging) return;
		// Picking a stopped sweep back up carries on from where it got to. Starting
		// from nothing is a new run, which is the Run button's job.
		if (!this.acquiring || !this.stopped) {
			void this.run();
			return;
		}
		if (this.debugger?.stays()) return;
		this.playing = true;
		this.putDownTool();
		// Edits follow a resumed sweep again, whatever stopped following them.
		this.live = true;
		this.acquiring.start();
	}

	/**
	 * What an edit that the running circuit cannot take does to the run.
	 *
	 * Called once the edit has settled, after `retuneLive` said no. A sweep
	 * that is going starts again on the new circuit, and a single shot that
	 * has finished is caught again, as a single shot: the window is what was
	 * asked for. A sweep somebody stopped is not started for them — an edit is
	 * not a Run — so it is put away instead, since its samples belong to a
	 * circuit that is no longer drawn. A run that failed is tried again,
	 * because changing the circuit is how a failure gets fixed.
	 */
	followEdit(): void {
		if (!this.live) return;
		const acquiring = this.acquiring;
		if (acquiring && !acquiring.sweeping && !acquiring.single && this.error === null) {
			this.discardRun();
			this.live = false;
			return;
		}
		// Nothing left to simulate is a sheet at rest, not a failure to report.
		if (this.schematic.instances.length === 0) {
			this.discardRun();
			this.live = false;
			return;
		}
		void this.run({ quiet: true, single: acquiring?.single ?? false });
	}

	/**
	 * Move the instant being looked at.
	 *
	 * Only while stopped, and only within what memory still holds. There is
	 * nothing to seek to in a running acquisition: the newest sample is the only
	 * instant that exists, and dragging backwards through one is the recording
	 * this stopped being.
	 */
	seek(time: number): void {
		if (this.playing || !this.capture) return;
		this.playbackTime = Math.min(Math.max(time, this.capture.earliest), this.capture.now);
		this.readMeters(true);
	}

	private undoStack: HistoryEntry[] = [];
	private redoStack: HistoryEntry[] = [];
	/**
	 * Bumped whenever either stack changes, so whether there is anything to undo
	 * can be shown. The stacks themselves are plain arrays of large strings,
	 * which there is no point in having Svelte watch entry by entry.
	 */
	private historyTick = $state(0);
	private historyCount = 0;
	/**
	 * Count a change to the history. Written without being read, so an effect
	 * that edits the drawing does not come to depend on the history it grows.
	 */
	private historyChanged(): void {
		this.historyTick = ++this.historyCount;
	}
	private get past(): HistoryEntry[] {
		return this.undoStack;
	}
	private set past(entries: HistoryEntry[]) {
		this.undoStack = entries;
		this.historyChanged();
	}
	private get future(): HistoryEntry[] {
		return this.redoStack;
	}
	private set future(entries: HistoryEntry[]) {
		this.redoStack = entries;
		this.historyChanged();
	}
	/** Running total of the serialized history, so it can be capped by size. */
	private historyBytes = 0;
	private clipboard = $state.raw<{
		instances: Instance[];
		wires: Wire[];
		groups?: PartGroup[];
		blocks?: BlockDef[];
		subcircuits?: SubcircuitDef[];
		/** Copied on a breadboard: where the legs and jumpers were. Its parts have no wires to take along. */
		board?: Group;
	} | null>(null);
	/** The step in the trace the clipboard was filled by. */
	private copied: Step | null = null;
	/** Snapshot taken at the start of a drag; null when nothing is being dragged. */
	private moveOrigin: MoveOrigin | null = null;
	private dragStarted = false;
	/** `narrowLabels` as a drag found them: a label passed on the way does not turn its tag and back. */
	private narrowBefore = $state.raw<ReadonlySet<string> | null>(null);
	/** The labels drawn with their tag along the stalk. */
	narrow = $derived(this.narrowBefore ?? narrowLabels(this.schematic.instances));
	/**
	 * The gesture in flight, for the trace.
	 *
	 * A drag is recomputed from its starting snapshot on every frame, so only the
	 * offset it ends on decides the result. That is what gets written down, once,
	 * when the gesture is released — rather than a line per frame saying the same
	 * thing sixty times.
	 */
	private gesture: Step | null = null;

	/**
	 * Compile a drawing as the circuit is run: from the breadboard when the
	 * document has one, from the drawing otherwise. `root` says whether the
	 * drawing is the document's own, which is the one the board is built of;
	 * the inside of a block on its own is compiled as drawn.
	 */
	private compileCircuit(schematic: Schematic, seed = this.sample, root = this.depth === 0): CompileResult {
		const breadboard = root ? this.breadboard : null;
		const kelvin = this.temperature + 273.15;
		if (breadboard) return compileBreadboard(schematic, breadboard, kelvin, seed, this.logicFamily, this.heard).compiled;
		return compileSchematic(schematic, kelvin, seed, this.logicFamily, [], this.heard);
	}

	/** Whether the worst-case panel is open. */
	worstCaseOpen = $state(false);

	/** Whether the parts list is open. */
	partsListOpen = $state(false);

	/** The drawing compiled with every part at its marked value, whatever sample is on. */
	compileMarked(): CompileResult {
		return this.compileCircuit(this.schematic, 0);
	}

	/** The breadboard compiled, with where each hole's net is; null with no board, or with a block open. */
	compiledBreadboard = $derived.by((): CompiledBreadboard | null => {
		partsLoaded();
		if (!this.breadboard || this.depth > 0) return null;
		familiesLoaded();
		const kelvin = this.temperature + 273.15;
		return compileBreadboard(this.schematic, this.breadboard, kelvin, this.sample, this.logicFamily, this.heard);
	});

	compiled = $derived.by(() => {
		familiesLoaded();
		partsLoaded();
		const compiled =
			this.compiledBreadboard?.compiled ??
			compileSchematic(this.schematic, this.temperature + 273.15, this.sample, this.logicFamily, [], this.heard);
		// A part whose code is not in the page yet: fetch it, and compile again.
		if (compiled.pending.length > 0) void fetchParts(compiled.pending);
		return compiled;
	});

	/** The mistakes on the board that show without a run: shorts, floating legs, rails nothing powers. */
	private boardChecks = $derived.by((): BoardMistake[] => {
		const board = this.compiledBreadboard;
		return board && this.breadboard ? findMistakes(this.schematic, this.breadboard, board) : [];
	});

	/** The last LEDs found the wrong way round, kept while the same, so the list does not change every frame. */
	private reversed: BoardMistake[] = [];

	/** LEDs the wrong way round at the instant the run shows. */
	private runChecks = $derived.by((): BoardMistake[] => {
		const board = this.compiledBreadboard;
		const run = this.result;
		let found: BoardMistake[] = [];
		if (board && this.breadboard && run && this.analysis === 'transient') {
			const at = sampleIndexAt(run.time, this.playbackTime);
			found = reversedLeds(this.schematic, this.breadboard, board, (net) => {
				const node = board.compiled.names.get(net)?.analog;
				if (!node) return undefined;
				return node === 'gnd' ? 0 : run.signals.get(`v(${node})`)?.[at];
			});
		}
		const before = this.reversed;
		// The same LEDs, saying the same, in the same strips: a leg moved to a strip on the same net is not the same.
		const sign = (m: BoardMistake) => `${m.id}|${m.message}|${m.strips.join(',')}`;
		const same = found.length === before.length && found.every((m, i) => sign(m) === sign(before[i]));
		return same ? before : (this.reversed = found);
	});

	/** What is wrong on the board, in its own words: what the issues box lists and the board marks. */
	boardMistakes = $derived([...this.boardChecks, ...this.runChecks]);

	/** Analog switches a run gave a signal beyond their supplies. */
	private beyondWarnings = $derived.by((): string[] => {
		const run = this.result;
		if (!run || this.analysis !== 'transient') return [];
		const { connectivity, names } = this.compiled;
		return beyondSupplies(connectivity, names, (node) => run.signals.get(`v(${node})`)).map(beyondWarning);
	});

	/**
	 * The port pins that are inputs with no pull-up as the run has them, by
	 * `pinKey`: with these, a chip's pin holds nothing, and its net may float.
	 */
	loosePins = $state.raw<ReadonlySet<string>>(new Set());
	/** The nets such a pin is on that float at the instant the run has reached: the scope says so. */
	looseNets = $state.raw<ReadonlySet<number>>(new Set());
	/** What has been said of a floating pin a program reads, once a pin in a run. */
	private looseReads = $state.raw<ReadonlyMap<string, string>>(new Map());
	/** What the run under way was compiled from and to. */
	private ran: { schematic: Schematic; compiled: CompileResult } | null = null;
	/** The pins and contacts `looseNets` was last worked out from. */
	private looseSeen = '';

	/** The stepper motors a run stepped too fast, by name, with the rate of the first such step. */
	private stalls = $state.raw<Readonly<Record<string, number>>>({});

	private stallWarnings = $derived.by((): string[] =>
		Object.entries(this.stalls).map(([name, rate]) =>
			later('{name}: {rate} steps a second is too fast, and the motor misses steps. It starts at up to {starts} and turns at up to {turns}.', {
				name,
				rate: Math.round(rate),
				starts: STEPPER_STARTS_AT,
				turns: STEPPER_TURNS_AT
			})
		)
	);

	/**
	 * The compile's warnings, less those a board mistake says better: a short
	 * is said in strips and jumpers there, not as a wire crossing a part.
	 * Inside a block, with the supplies the whole drawing finds at two
	 * voltages on one net, which the inside alone cannot see.
	 */
	warnings = $derived.by((): string[] => {
		const own = this.compiled.warnings;
		const all = this.depth > 0 ? [...own, ...railWarningsBeyond(own, this.circuit.warnings)] : own;
		return [...unreplaced(all, this.boardMistakes), ...this.looseReads.values(), ...this.beyondWarnings, ...this.stallWarnings];
	});

	/** The board mistake whose entry is under the pointer, by its id: lit on the board. */
	hoverMistake = $state<string | null>(null);

	/**
	 * The whole circuit compiled, wherever the editor stands.
	 *
	 * On the drawing it is `compiled`. With a block open, `compiled` is that
	 * block's inside on its own, which has no ground and whose ports lead
	 * nowhere — so the circuit's own errors are asked of the drawing as leaving
	 * the block would leave it, or every block opened read "No ground" when the
	 * ground was outside it, where it belongs.
	 */
	circuit = $derived.by((): CompileResult => {
		if (this.depth === 0) return this.compiled;
		const { level, definitions } = this.wholeDrawing();
		return withKinds(definitions, () => this.compileCircuit(level.schematic, this.sample, true));
	});

	/** Probes placed on the drawing, in the order they were put there. */
	probeInstances = $derived(this.schematic.instances.filter((i) => i.kind === 'probe'));

	activeProbes = $derived.by((): ProbeInfo[] => {
		const compiled = this.compiled;
		const out: ProbeInfo[] = [];
		// A probe on the drawing measures whether or not anyone asked it to: that
		// is what putting one there means. Its own name wins over anything derived
		// from the net, because someone chose it.
		// One that is there for its name only plots nothing.
		const placed = this.probeInstances.filter((i) => i.params.trace !== 'off').map((i) => probePin(i.id, 'p'));
		const named = new Map<string, string>(
			this.probeInstances.map((i) => [
				probePin(i.id, 'p'),
				String(i.params.label || '').trim() || i.name
			])
		);
		for (const key of [...placed, ...this.probes.filter((k) => !named.has(k))]) {
			const netIndex = this.netForProbe(key);
			if (netIndex === undefined) continue;
			const names = compiled.names.get(netIndex);
			const signal = names?.analog ?? names?.digital;
			if (!signal) continue;
			const net = compiled.connectivity.nets[netIndex];
			out.push({
				key,
				netIndex,
				analog: names?.analog,
				digital: levelSignal(names),
				// What someone called it, or failing that what it joins — anything but
				// the name the compiler happened to give it.
				label: named.get(key) ?? (net ? netLabel(net, signal) : signal),
				colour: TRACE_COLOURS[out.length % TRACE_COLOURS.length]
			});
		}
		return out;
	});

	/** The current probes on the scope, coloured after the voltages. */
	currentProbes = $derived.by((): CurrentProbe[] => {
		const out: CurrentProbe[] = [];
		for (const key of this.probes) {
			const leads = leadsOf(key);
			// One whose part is gone, or has no figure as drawn, is kept and not plotted.
			const terms = leads && probeTerms(leads, this.schematic, this.compiled);
			if (!leads || !terms) continue;
			const net = this.compiled.connectivity.netOfPin.get(pinKey(leads[0].instance, leads[0].pin));
			const names = net === undefined ? undefined : this.compiled.names.get(net);
			out.push({
				key,
				leads,
				terms,
				netIndex: net ?? -1,
				analog: names?.analog,
				digital: levelSignal(names),
				label: currentLabel(leads, this.schematic.instances),
				colour: TRACE_COLOURS[(this.activeProbes.length + out.length) % TRACE_COLOURS.length]
			});
		}
		return out;
	});

	/** What a frequency sweep is asked to read for the current probes. */
	acTaps = $derived(
		this.currentProbes.flatMap((probe) => {
			const tap = acTap(probe.leads, probe.terms, this.schematic, this.compiled);
			return tap ? [{ key: probe.key, ...tap }] : [];
		})
	);

	/** The current probes a frequency sweep has no figure for. */
	unswept = $derived(this.currentProbes.filter((probe) => !this.acTaps.some((tap) => tap.key === probe.key)));

	/** Put a current probe on these leads, or take it off. */
	toggleCurrentProbe(leads: readonly Lead[]): void {
		const handle = currentHandle(leads);
		this.checkpoint();
		this.probes = this.probes.includes(handle)
			? this.probes.filter((k) => k !== handle)
			: [...this.probes, handle];
		this.keepCurrents();
	}

	/** Have the run keep the probed currents as far back as it keeps the voltages. */
	private keepCurrents(): void {
		if (!this.capture) return;
		this.capture.tap(this.currentProbes.map(({ key, terms }) => ({ key, terms })));
		this.result = this.capture.run();
	}

	/** The sources on the drawing a DC sweep can turn. */
	dcSources = $derived(sweepSources(this.schematic, this.compiled.netlist));

	/** The source noise is referred back to. */
	noiseInputs = $derived(noiseInputs(this.schematic, this.compiled.netlist));
	noiseSource = $derived(noiseSource(this.schematic, this.noiseInputs, this.noiseInput));
	/** The one it does turn. */
	dcSwept = $derived.by(() => {
		const wanted = sweptRail(this.schematic, this.dcSources, this.dcSource);
		return wanted === null ? null : pickSweepSource(this.dcSources, wanted);
	});
	/** The values the sweep would solve at, or why it cannot. */
	dcPlan = $derived(dcSweepValues(this.dcStart, this.dcStop, this.dcStep));
	/** The parts whose current a DC sweep could plot. */
	dcCurrentCandidates = $derived(currentCandidates(this.schematic, this.compiled.netlist));

	/**
	 * The currents the DC sweep plots, each with its colour: after the nets',
	 * so a current never wears the colour of a voltage plotted beside it.
	 */
	plottedCurrents = $derived(
		this.dcCurrents.map((name, k) => ({
			name,
			label: `I(${name})`,
			colour: TRACE_COLOURS[(this.activeProbes.length + this.currentProbes.length + k) % TRACE_COLOURS.length]
		}))
	);

	/** Every current the DC sweep plots: the probes, then the parts picked by name. */
	sweepCurrents = $derived([
		...this.currentProbes.map(({ key, label, colour, terms }) => ({ key, label, colour, terms })),
		...this.plottedCurrents.map(({ name, label, colour }) => ({
			key: name,
			label,
			colour,
			terms: [{ element: name, factor: 1 }] as Term[]
		}))
	]);

	selectedInstances = $derived(
		this.schematic.instances.filter((i) => this.selection.includes(i.id))
	);

	/** The jumper selected, when it is all that is. */
	/** The board selected, by itself, with its number from 1. */
	selectedBoard = $derived.by((): { board: Board; number: number } | null => {
		if (!this.breadboard || this.depth > 0 || this.selection.length !== 1) return null;
		const at = this.breadboard.boards.findIndex((board) => board.id === this.selection[0]);
		return at < 0 ? null : { board: this.breadboard.boards[at], number: at + 1 };
	});

	/** Raised when boards are added, moved or removed: the views take them all in again. */
	boardsChanged = $state(0);

	selectedJumper = $derived.by((): Jumper | null => {
		if (!this.breadboard || this.depth > 0 || this.selection.length !== 1) return null;
		return this.breadboard.jumpers.find((jumper) => jumper.id === this.selection[0]) ?? null;
	});

	/** Whether the circuit is shown, and edited, on its breadboard: there is one, and no block is open. */
	get onBoard(): boolean {
		return this.breadboard !== null && this.depth === 0;
	}

	/** Which of the circuit's two drawings is in view. */
	get view(): CircuitView {
		return this.onBoard ? 'breadboard' : 'schematic';
	}

	/**
	 * The group the selection *is*, if it is exactly one: every member selected
	 * and no part selected from outside it. Anything looser is a selection that
	 * happens to overlap a group, and gets the plain multi-selection treatment.
	 */
	selectedGroup = $derived.by((): PartGroup | null => {
		const parts = this.selectedInstances.map((i) => i.id);
		if (parts.length === 0) return null;
		const chosen = new Set(parts);
		for (const group of this.schematic.groups ?? []) {
			if (group.members.length !== chosen.size) continue;
			if (group.members.every((id) => chosen.has(id))) return group;
		}
		return null;
	});

	/** Whether Undo would do anything, for a button to say so. */
	canUndo = $derived.by(() => {
		void this.historyTick;
		if (this.locked) return false;
		return this.undoStack.length > 0;
	});
	/** Whether Redo would do anything. */
	canRedo = $derived.by(() => {
		void this.historyTick;
		if (this.locked) return false;
		return this.redoStack.length > 0;
	});

	// -- history ----------------------------------------------------------

	private snapshot(around = false): HistoryEntry {
		return {
			document: JSON.stringify($state.snapshot(this.schematic)),
			...(this.breadboard ? { breadboard: JSON.stringify($state.snapshot(this.breadboard)) } : {}),
			kept: this.kept,
			probes: [...this.probes],
			selection: [...this.selection],
			...(around
				? {
						around: {
							stopTime: this.stopTime,
							exampleId: this.exampleId,
							settings: this.settings()
						}
					}
				: {})
		};
	}

	/** Put back what went with a drawing that a step replaced whole. */
	private restoreAround(around: DocumentAround): void {
		this.stopTime = around.stopTime;
		this.exampleId = around.exampleId;
		this.applySettings(around.settings);
	}

	/**
	 * Call immediately *before* mutating the schematic. `around` for a step that
	 * replaces the whole document, so undoing it brings back the probes and the
	 * settings along with the drawing.
	 */
	private checkpoint(around = false): void {
		const entry = this.snapshot(around);
		// An operation that changed nothing should not cost an undo press.
		const top = this.past[this.past.length - 1];
		if (top && sameState(top, entry)) {
			top.kept = entry.kept;
			return;
		}
		this.remember(entry);
	}

	/** Put a step on the undo stack, keeping the stack within its bounds. */
	private remember(entry: HistoryEntry): void {
		this.past.push(entry);
		this.historyChanged();
		this.historyBytes += entryBytes(entry);
		// Capped by size as well as by count: a hundred snapshots of a large
		// schematic is megabytes, and the oldest of them are worth the least.
		while (
			this.past.length > HISTORY_LIMIT ||
			(this.historyBytes > HISTORY_BYTES && this.past.length > 1)
		) {
			const dropped = this.past.shift();
			if (!dropped) break;
			this.historyBytes -= entryBytes(dropped);
		}
		this.clearedFuture = this.future;
		this.future = [];
	}

	/** The redo stack the latest checkpoint cleared, for an edit that is then refused. */
	private clearedFuture: HistoryEntry[] = [];

	/**
	 * Take back the checkpoint an edit took, for an edit that was refused.
	 *
	 * The redo stack comes back too: a refused edit changed nothing, and it used
	 * to cost everything that could have been redone.
	 */
	private withdrawCheckpoint(was: HistoryEntry): void {
		const top = this.past[this.past.length - 1];
		if (!top || !sameState(top, was)) return;
		const dropped = this.past.pop();
		this.historyChanged();
		if (dropped) this.historyBytes -= entryBytes(dropped);
		this.future = this.clearedFuture;
	}

	/** For a gesture called off, once it has put back what it changed: it costs no undo step. */
	takeBackStep(): void {
		this.withdrawCheckpoint(this.snapshot());
	}

	/** Each level under the open one, its drawing and its probes, as text: what a step's `levels` holds. */
	private levelDocs(): string[] {
		return this.outside.map((frame) =>
			JSON.stringify({ schematic: $state.snapshot(frame.schematic), probes: $state.snapshot(frame.probes) })
		);
	}

	/**
	 * Note on `entry` the levels under the open one that changed since `before`
	 * (`levelDocs` as it was), as they were then. A level the entry already
	 * holds keeps its older state: the entry is the moment before all of it.
	 * Counted against the history's budget when the entry is already on it.
	 * Returns whether any level changed.
	 */
	private noteLevels(entry: HistoryEntry, before: readonly string[]): boolean {
		const after = this.levelDocs();
		const counted = this.past.includes(entry);
		let changed = false;
		after.forEach((doc, k) => {
			if (doc === before[k]) return;
			changed = true;
			if (entry.levels?.[k] !== undefined) return;
			(entry.levels ??= [])[k] = before[k];
			if (counted) this.historyBytes += before[k].length;
		});
		return changed;
	}

	/**
	 * Put the levels under the open one back as `levels` has them, and return
	 * the same slots as they stood, for the step that goes the other way. The
	 * open level is put back after this, so its definitions are the ones the
	 * catalog ends with.
	 */
	private swapLevels(levels: ReadonlyArray<string | undefined>): Array<string | undefined> {
		const current = this.levelDocs();
		const was: Array<string | undefined> = [];
		levels.forEach((doc, k) => {
			const frame = this.outside[k];
			if (doc === undefined || !frame) return;
			was[k] = current[k];
			const level = JSON.parse(doc) as { schematic: Schematic; probes: string[] };
			frame.schematic = adopt(level.schematic);
			frame.probes = level.probes;
		});
		return was;
	}

	/**
	 * Whether a drag is under way. Anything else that edits the drawing waits
	 * for it to end: a drag and its release are one computation from one
	 * snapshot, and an undo or a paste in the middle of it was the snapshot
	 * changing under the drag — the part landed where no frame had shown it, and
	 * the move itself never reached the history.
	 */
	private get dragging(): boolean {
		return this.moveOrigin !== null;
	}

	/** Ids that still exist, so a restored selection cannot point at nothing. */
	private stillPresent(ids: readonly string[]): string[] {
		const present = new Set([
			...this.schematic.instances.map((i) => i.id),
			...this.schematic.wires.map((w) => w.id),
			// A jumper is selected as a part is, on the board at the top level.
			...(this.depth === 0 ? (this.breadboard?.jumpers ?? []) : []).map((j) => j.id)
		]);
		return ids.filter((id) => present.has(id));
	}

	/** Where the boards are, to tell whether a step moved, added or removed one. */
	private boardPlaces(): string {
		return this.breadboard?.boards.map((board) => `${board.x},${board.y}`).join(' ') ?? '';
	}

	/** Have the views take the boards in again when a step of the history changed where they are. */
	private takeInBoards(were: string): void {
		const are = this.boardPlaces();
		if (were && are && are !== were) this.boardsChanged++;
	}

	/**
	 * Put back the drawing of a step. One made on the circuit's other drawing
	 * goes there, so what it changes is seen: returns what was kept of it
	 * here, for what is watched to follow.
	 */
	private restoreDrawing(step: HistoryEntry): { from: KeptDrawing | null } | null {
		const crosses = (step.breadboard !== undefined) !== (this.breadboard !== null);
		const from = this.kept;
		this.schematic = adopt(JSON.parse(step.document) as Schematic);
		this.breadboard = step.breadboard ? (JSON.parse(step.breadboard) as Breadboard) : null;
		this.kept = step.kept;
		if (!crosses) return null;
		this.tool = SELECT_TOOL;
		return { from };
	}

	undo(): void {
		if (this.dragging) return;
		if (this.refuse()) return;
		this.trace.record({ op: 'undo' });
		const previous = this.past.pop();
		if (!previous) return;
		this.historyBytes -= entryBytes(previous);
		const now = this.snapshot(previous.around !== undefined);
		const boards = this.boardPlaces();
		if (previous.levels) now.levels = this.swapLevels(previous.levels);
		this.swapWindow(previous, now);
		this.future.push(now);
		this.historyChanged();
		const crossed = this.restoreDrawing(previous);
		this.probes = [...previous.probes];
		if (previous.around) this.restoreAround(previous.around);
		else if (crossed) this.followOver(crossed);
		this.takeInBoards(boards);
		// Put the selection back too: undoing a nudge and finding nothing selected
		// means re-picking the thing you were working on every single time.
		this.selection = this.stillPresent(previous.selection);
	}

	redo(): void {
		if (this.dragging) return;
		if (this.refuse()) return;
		this.trace.record({ op: 'redo' });
		const next = this.future.pop();
		if (!next) return;
		const now = this.snapshot(next.around !== undefined);
		const boards = this.boardPlaces();
		if (next.levels) now.levels = this.swapLevels(next.levels);
		this.swapWindow(next, now);
		this.past.push(now);
		this.historyChanged();
		this.historyBytes += entryBytes(now);
		const crossed = this.restoreDrawing(next);
		this.probes = [...next.probes];
		if (next.around) this.restoreAround(next.around);
		else if (crossed) this.followOver(crossed);
		this.takeInBoards(boards);
		this.selection = this.stillPresent(next.selection);
	}

	private swapWindow(step: HistoryEntry, now: HistoryEntry): void {
		if (step.window === undefined || this.windowChosen) return;
		now.window = this.stopTime;
		this.stopTime = step.window;
	}

	/** Whether parts of these kinds are the first boards this drawing gets. */
	private firstBoards(kinds: readonly string[]): boolean {
		return kinds.some(isBoard) && !this.whole.instances.some((part) => isBoard(part.kind));
	}

	/**
	 * A board blinks and talks in seconds: in a window of milliseconds, which
	 * plays hundreds of times slower than that, it looks dead. Written on the step
	 * just taken, so that one undo takes both back.
	 */
	private widenForBoard(): void {
		const step = this.past[this.past.length - 1];
		if (!step || this.windowChosen || this.stopTime >= BOARD_STOP_TIME) return;
		step.window = this.stopTime;
		this.stopTime = BOARD_STOP_TIME;
	}

	// -- editing ----------------------------------------------------------

	place(kind: string, x: number, y: number, rotation: Rotation = 0, part?: string): Instance | null {
		// A probe measures and adds nothing to the circuit, so it goes in mid-run.
		if (kind !== 'probe' && this.refuse()) return null;
		// The palette keeps such a block out of reach; this is for every other
		// way of asking — a replayed step, a part still in the hand from before.
		const block = blockOf(this.whole, kind);
		if (block && this.wouldContainItself(block.id)) {
			this.notice = later('Cannot put {block} here: it would be inside itself.', { block: block.name });
			return null;
		}
		// Only a port can join anything outside, and only inside a block. A pin
		// that had already landed before is said on leaving, not held against
		// this port.
		const was = kind === 'port' && this.outside.length > 0 ? this.snapshot() : null;
		const landedBefore = was ? this.landedNames() : null;
		const board = this.firstBoards([kind]);
		this.checkpoint();
		const instance: Instance = {
			id: freshId(),
			kind,
			name: nextName(this.schematic.instances, kind),
			x,
			y,
			rotation,
			params: newParams(kind, part)
		};
		// A new label is named for itself, so it joins nothing until it is
		// renamed or copied, and what it is called is on the drawing. Never a
		// name already in use: that would join it by accident.
		if (kind === 'label') instance.params.net = freshLabelName(this.schematic.instances, instance.name);
		this.schematic.instances.push(instance);
		this.makeRoomFor(instance);
		// A port inside a block is a new pin on every copy, and one landing on a
		// wire outside would join it there with nothing said.
		const landed = landedBefore ? this.newlyLanded(landedBefore) : null;
		if (was && landed) {
			this.schematic = adopt(JSON.parse(was.document) as Schematic);
			this.selection = this.stillPresent(was.selection);
			this.withdrawCheckpoint(was);
			this.notice = sentences([later('Not placed: {first} would be on the same net as {second}.', { first: landed.pin, second: landed.on }), CLEAR_OUTSIDE]);
			return null;
		}
		// Written down once placed: a replay stops at a step that is refused.
		this.trace.record({ op: 'place', kind: entryKey({ kind, part }), x, y, rotation });
		if (board) this.widenForBoard();
		this.selection = [instance.id];
		return instance;
	}

	/**
	 * Break any wire the part is now standing on, so it goes in series.
	 *
	 * Dropping a component onto a wire is how one gets put in a circuit, and it is
	 * what deleting a part and letting the gap heal leaves you set up to do. Left
	 * alone the wire runs straight past the new part and shorts it out, which is
	 * invisible on the canvas — a symbol on a line with a pin touching at either
	 * end is exactly what a series connection looks like.
	 */
	private makeRoomFor(instance: Instance): void {
		const pins = definitionFor(instance).pins.map((pin) => pinPosition(instance, pin));
		this.schematic.wires = openForPins(this.schematic, pins, freshId);
	}

	addWire(x1: number, y1: number, x2: number, y2: number): void {
		this.addWirePath([
			{ x: x1, y: y1 },
			{ x: x2, y: y2 }
		]);
	}

	/**
	 * Commit a routed path as one wire.
	 *
	 * One wire, not one per segment: it is one thing the user drew, and it should
	 * be one thing they can select, move and delete. The routing decision belongs
	 * to the tool that drew it, so the preview and the committed geometry cannot
	 * disagree.
	 */
	addWirePath(points: ReadonlyArray<Point>): void {
		if (this.refuse()) return;
		const path = simplifyPath(points);
		if (path.length < 2) return;
		this.trace.record({ op: 'wire', points: path.map((q) => ({ x: q.x, y: q.y })) });
		this.checkpoint();
		this.schematic.wires.push({ id: freshId(), points: path });
		this.tidyWires();
	}

	/**
	 * Fold wires that meet end to end back into single runs.
	 *
	 * Called after anything that changes wire structure. Never during a drag: the
	 * shape does not change, but the identities do, and the gesture is holding a
	 * snapshot keyed by them.
	 */
	private tidyWires(): void {
		this.schematic.wires = tidiedWires(this.schematic, freshId);
	}

	/**
	 * Delete the selection, closing the gap where that is unambiguous.
	 *
	 * Pulling a resistor out of a series chain used to leave two wires reaching
	 * for a component that no longer existed — two loose ends and a broken net,
	 * where the obvious reading is "join what it was between". So a two-pin part
	 * with wires on both pins is healed with a route across the gap. Anything with
	 * three or more pins is left alone: there is no one right answer for which of
	 * them should be joined to which.
	 */
	/** Whether every id names a placed probe, which a run lets come and go. */
	private onlyProbes(ids: readonly string[]): boolean {
		const chosen = new Set(ids);
		const parts = this.schematic.instances.filter((i) => chosen.has(i.id));
		return parts.length === chosen.size && parts.every((i) => i.kind === 'probe');
	}

	deleteSelection(route: RouteBetween = this.router()): void {
		if (this.selection.length === 0 || this.dragging) return;
		if (this.onBoard && this.selectedBoard) {
			const removed = this.removeBoard(this.selectedBoard.board.id);
			this.sayOnBoard('refused' in removed ? removed.refused : removed.said);
			return;
		}
		if (!this.onlyProbes(this.selection) && this.refuse()) return;
		const chosen = new Set(this.selection);
		const jumpers = this.onBoard ? this.breadboard!.jumpers.filter((jumper) => chosen.has(jumper.id)) : [];
		this.trace.record({
			op: 'delete',
			...this.selectionRef(),
			...(jumpers.length > 0 ? { jumpers: jumpers.map((jumper) => this.jumperRef(jumper)) } : {})
		});
		this.checkpoint();
		const doomed = new Set(this.selection);

		// Where the doomed parts' pins were: a wire that reached one of them has
		// nothing to reach any more.
		const vacated = new Set<string>();
		for (const instance of this.schematic.instances) {
			if (!doomed.has(instance.id)) continue;
			for (const pin of definitionFor(instance).pins) {
				const at = pinPosition(instance, pin);
				vacated.add(pointKey(at.x, at.y));
			}
		}

		const survivingWires = this.schematic.wires.filter((w) => !doomed.has(w.id));
		const wireEnds = new Set<string>();
		for (const wire of survivingWires) {
			for (const index of [0, wire.points.length - 1]) {
				wireEnds.add(pointKey(wire.points[index].x, wire.points[index].y));
			}
		}

		const gaps: Array<[Point, Point]> = [];
		for (const instance of this.schematic.instances) {
			if (!doomed.has(instance.id)) continue;
			const pins = definitionFor(instance).pins;
			if (pins.length !== 2) continue;
			const [a, b] = pins.map((pin) => pinPosition(instance, pin));
			if (wireEnds.has(pointKey(a.x, a.y)) && wireEnds.has(pointKey(b.x, b.y))) gaps.push([a, b]);
		}

		this.schematic.instances = this.schematic.instances.filter((i) => !doomed.has(i.id));
		this.schematic.wires = survivingWires;
		this.selection = [];
		this.forgetMembers(doomed);

		const healing = new Set(gaps.map(() => freshId()));
		const ids = [...healing];
		gaps.forEach(([a, b], index) => {
			// Routed after the removal, so the path may run through where the
			// component used to be — which is exactly where it should go.
			const id = ids[index];
			const path = simplifyPath(route(a, b, healing));
			if (path.length >= 2) this.schematic.wires.push({ id, points: path });
		});

		this.dropDangling(vacated);

		// Removing a component can leave two wires meeting at a bare point.
		this.tidyWires();

		// On the board, what was deleted takes its legs and jumpers with it, as a saved file would.
		if (this.onBoard) {
			const board = this.breadboard!;
			const left = { ...board, jumpers: board.jumpers.filter((jumper) => !doomed.has(jumper.id)) };
			this.breadboard = keptBreadboard(this.schematic, $state.snapshot(left) as Breadboard);
		}
	}

	/**
	 * Remove the wires that lead to nothing, starting from where pins were.
	 *
	 * Deleting a probe took the probe and left the wire that reached it lying
	 * on the drawing with one end in mid-air — which is exactly the wire the
	 * editor refuses to draw in the first place. A wire whose end is at one of
	 * `vacated` and touches nothing else there goes; the point it left at its
	 * other end is then vacated too, so a chain of wires that existed only to
	 * reach the part goes with it, back to the last pin or junction that is
	 * still doing something.
	 */
	private dropDangling(vacated: Set<string>): void {
		const pins = new Set<string>();
		for (const instance of this.schematic.instances) {
			for (const pin of definitionFor(instance).pins) {
				const at = pinPosition(instance, pin);
				pins.add(pointKey(at.x, at.y));
			}
		}
		const pending = [...vacated];
		while (pending.length > 0) {
			const key = pending.pop()!;
			if (pins.has(key)) continue;
			const [x, y] = key.split(',').map(Number);
			const here = { x, y };
			const touching = this.schematic.wires.filter((w) =>
				w.points.some((p) => p.x === x && p.y === y) ||
				wireSegments(w).some((s) => liesWithin(x, y, s.a, s.b))
			);
			// One wire ends here and nothing else is here: it dangles.
			if (touching.length !== 1) continue;
			const [wire] = touching;
			const first = wire.points[0];
			const last = wire.points[wire.points.length - 1];
			const atStart = first.x === here.x && first.y === here.y;
			const atEnd = last.x === here.x && last.y === here.y;
			if (!atStart && !atEnd) continue;
			this.schematic.wires = this.schematic.wires.filter((w) => w.id !== wire.id);
			const far = atStart ? last : first;
			pending.push(pointKey(far.x, far.y));
		}
	}

	/**
	 * Turn the parts selected on the board: a rigid one a quarter turn about
	 * its first leg, a flexible one with its legs swapped. All of them or none,
	 * and the board says why when it is none.
	 */
	private turnOnBoard(): string | null {
		const breadboard = this.breadboard!;
		const table = layTable(this.schematic, breadboard);
		const chosen = new Set(this.selection);
		const turned: Array<{ part: Instance; next: Placement }> = [];
		for (const placement of breadboard.placements) {
			const part = chosen.has(placement.part) && this.schematic.instances.find((i) => i.id === placement.part);
			const next = part && turnedPlacement(table, breadboard, placement, part);
			if (part && next) turned.push({ part, next });
		}
		if (turned.length === 0) return null;
		// Each against the others where they end up, not where they were.
		const ids = new Map(turned.map(({ next }) => [next.part, next] as const));
		const working: Breadboard = { ...breadboard, placements: breadboard.placements.map((p) => ids.get(p.part) ?? p) };
		const placements = turned.map(({ next }) => next);
		const probes = carriedProbes(this.schematic, breadboard, placements);
		let refused: string | null = null;
		for (const { part, next } of turned) refused ??= this.legsRefusal(part, next, working);
		refused ??= this.probeRefusal(placements, probes, breadboard);
		if (refused) {
			this.sayOnBoard(refused);
			return refused;
		}
		this.trace.record({ op: 'rotate', ...this.selectionRef() });
		this.checkpoint();
		this.putPlacements(breadboard, [...placements, ...probes]);
		return null;
	}

	/**
	 * Flip the selection over, bringing its wires along.
	 *
	 * The whole selection is reflected about its own centre, for the reason a turn
	 * is taken about the centre: a mirrored arrangement is a congruent figure, so
	 * everything in it keeps its shape and its relative place and the drawing that
	 * comes out is the one on screen, seen in a mirror. Reflecting each part about
	 * itself instead would swap its leads under the wires and turn a redraw into a
	 * reconnection — a transistor's collector and emitter would trade places, and
	 * the circuit with them.
	 *
	 * The rule for the wires is rotation's: one plugged into a pin stays plugged
	 * into it, so a wire whose end was on a pin that moved is routed to where that
	 * pin now is. A part whose two ends are the same piece of metal may have them
	 * swap without that counting as a change to the circuit.
	 */
	flipSelection(axis: MirrorAxis, route: RouteBetween = this.router()): void {
		if (this.selection.length === 0 || this.dragging) return;
		if (this.refuse()) return;
		// A part on a breadboard sits in a hole: it is turned with R, and there is
		// no flip for it to have. Said on the board, where the person is looking.
		if (this.onBoard) {
			this.sayOnBoard(later('A part in a board is turned with R. Flipping is for the schematic.'));
			return;
		}
		const chosen = new Set(this.selection);
		const flipping = this.schematic.instances.filter((i) => chosen.has(i.id));
		const turning = this.schematic.wires.filter((w) => chosen.has(w.id));
		if (flipping.length === 0 && turning.length === 0) return;

		// A display is read, not just drawn: its lit bars, dots and letters come
		// from the same frame as its symbol, so a mirrored display shows mirrored
		// digits and backwards text. Refused rather than half-done, because the
		// wires would follow a selection whose parts stayed put.
		const readOff = flipping.filter((i) => READS_ITS_FACE.has(i.kind));
		if (readOff.length > 0) {
			const names = readOff.map((i) => i.name).join(', ');
			this.notice =
				readOff.length === 1
					? later('{names} is read: flipping it would draw it backwards.', { names })
					: later('{names} are read: flipping them would draw them backwards.', { names });
			return;
		}

		this.trace.record({ op: 'mirror', axis, ...this.selectionRef() });
		const was = this.snapshot();
		const wasJoined = buildConnectivity(this.schematic);
		this.checkpoint();

		// Snapped, as a turn's pivot is, so an odd-sized group still lands on the
		// lattice.
		const xs = [...flipping.map((i) => i.x), ...turning.flatMap((w) => w.points.map((p) => p.x))];
		const ys = [...flipping.map((i) => i.y), ...turning.flatMap((w) => w.points.map((p) => p.y))];
		const pivot = {
			x: snap((Math.min(...xs) + Math.max(...xs)) / 2),
			y: snap((Math.min(...ys) + Math.max(...ys)) / 2)
		};
		/** The reflection about the pivot, matching `flipPlacement`'s axis. */
		const reflect = (p: Point): Point =>
			axis === 'h' ? { x: 2 * pivot.x - p.x, y: p.y } : { x: p.x, y: 2 * pivot.y - p.y };

		const stationaryPins = new Set<string>();
		for (const instance of this.schematic.instances) {
			if (chosen.has(instance.id)) continue;
			for (const pin of definitionFor(instance).pins) {
				const at = pinPosition(instance, pin);
				stationaryPins.add(pointKey(at.x, at.y));
			}
		}
		const stationaryWires = this.schematic.wires.filter((w) => !chosen.has(w.id));
		const wireEnds = new Set<string>();
		for (const wire of stationaryWires) {
			for (const index of [0, wire.points.length - 1]) {
				wireEnds.add(pointKey(wire.points[index].x, wire.points[index].y));
			}
		}
		// A pin joined to something by touching it alone — another pin, or a wire
		// it sits on — with no wire of its own to carry along.
		const bonded = (key: string, p: Point) =>
			!wireEnds.has(key) &&
			(stationaryPins.has(key) ||
				stationaryWires.some(
					(w) =>
						w.points.some((q) => q.x === p.x && q.y === p.y) ||
						wireSegments(w).some((s) => liesWithin(p.x, p.y, s.a, s.b))
				));

		// Where each pin was, and where it is about to be.
		const moved = new Map<string, Point>();
		// Joints that were made by touching become wires, as they do in a drag.
		const bonds: Array<{ from: Point; to: Point }> = [];
		for (const instance of flipping) {
			const before = definitionFor(instance).pins.map((pin) => pinPosition(instance, pin));
			const at = reflect({ x: instance.x, y: instance.y });
			instance.x = at.x;
			instance.y = at.y;
			const placement = flipPlacement(instance.rotation, instance.mirrored === true, axis);
			instance.rotation = placement.rotation;
			if (placement.mirrored) instance.mirrored = true;
			else delete instance.mirrored;
			const after = definitionFor(instance).pins.map((pin) => pinPosition(instance, pin));
			before.forEach((from, index) => {
				const key = pointKey(from.x, from.y);
				if (bonded(key, from)) bonds.push({ from, to: after[index] });
				// A point also held by something stationary keeps its wire.
				if (!stationaryPins.has(key)) moved.set(key, after[index]);
			});
		}

		// Wires in the selection are reflected with it, keeping the group's shape.
		for (const wire of turning) wire.points = simplifyPath(wire.points.map(reflect));

		// Worked out in full before any of it is routed, so each wire is routed
		// against where everything is going rather than where half of it was.
		const pending: Array<{ wire: Wire; from: Point; to: Point }> = [];
		for (const wire of this.schematic.wires) {
			if (chosen.has(wire.id)) continue;
			const ends = [0, wire.points.length - 1];
			let changed = false;
			const points = wire.points.map((p) => ({ x: p.x, y: p.y }));

			for (const index of ends) {
				const target = moved.get(pointKey(points[index].x, points[index].y));
				if (!target) continue;
				points[index] = { x: target.x, y: target.y };
				changed = true;
			}
			if (changed) pending.push({ wire, from: points[0], to: points[points.length - 1] });
		}

		for (const bond of bonds) {
			const wire: Wire = { id: freshId(), points: [bond.from, bond.to] };
			this.schematic.wires.push(wire);
			pending.push({ wire, from: bond.from, to: bond.to });
		}

		// Routed one at a time, each against the ones already settled, for the
		// reason a turn routes them that way: two of them routed against a page
		// where the others are still in mid-air can be drawn down one column.
		const settling = new Set([...turning.map((w) => w.id), ...pending.map((p) => p.wire.id)]);
		for (const { wire, from, to } of pending) {
			wire.points = simplifyPath(route(from, to, settling, wire.points));
			settling.delete(wire.id);
		}

		// Flipping must not change what is joined to what, any more than turning
		// may: the drawing differs, the circuit does not.
		const rerouted = new Set(pending.map((p) => p.wire.id));
		const stable = new Set<string>();
		for (const wire of this.schematic.wires) {
			if (chosen.has(wire.id) || rerouted.has(wire.id)) continue;
			for (const p of wire.points) stable.add(pointKey(p.x, p.y));
		}
		const nowJoined = buildConnectivity(this.schematic);
		const joined = unexpectedJoin(wasJoined, nowJoined, new Set(), stable);
		const names = flipping.map((i) => i.name).join(', ');
		if (this.refuseJoin(joined, was, later('Flipping {names}', { names }))) return;
		const ends = (pin: string) => {
			const [id, name] = pin.split(':');
			const part = this.schematic.instances.find((i) => i.id === id);
			// A resistor's two ends, a capacitor's two plates: the same metal, so a
			// flip that swaps them has changed nothing anyone can measure.
			return part && swappable(part) ? id : `${id}:${name}`;
		};
		if (pinPartition(wasJoined, ends) !== pinPartition(nowJoined, ends)) {
			this.schematic = adopt(JSON.parse(was.document) as Schematic);
			this.withdrawCheckpoint(was);
			this.notice = later('Flipping {names} would change the connections. Move it clear first.', { names });
			return;
		}

		this.tidyWires();
	}

	/**
	 * Turn the selection a quarter turn, bringing its wires along.
	 *
	 * The whole selection orbits its own centre, rather than each part spinning
	 * where it stands: turning a sub-circuit should turn the *arrangement*, not
	 * scramble it in place. For a single component the centre is its own origin,
	 * so a lone part still rotates on the spot.
	 *
	 * Rotation moves pins just as surely as dragging does, so it honours the same
	 * rule: a wire plugged into a pin stays plugged into it. Unlike a drag, every
	 * pin moves somewhere different, so the mapping is per pin rather than one
	 * shared offset.
	 */
	rotateSelection(route: RouteBetween = this.router()): void {
		if (this.selection.length === 0 || this.dragging) return;
		if (this.refuse()) return;
		if (this.onBoard) {
			this.turnOnBoard();
			return;
		}
		const chosen = new Set(this.selection);
		const rotating = this.schematic.instances.filter((i) => chosen.has(i.id));
		const turning = this.schematic.wires.filter((w) => chosen.has(w.id));
		if (rotating.length === 0 && turning.length === 0) return;

		this.trace.record({ op: 'rotate', ...this.selectionRef() });
		const was = this.snapshot();
		const wasJoined = buildConnectivity(this.schematic);
		this.checkpoint();

		// Snapped, so an odd-sized group still lands on the lattice.
		const xs = [...rotating.map((i) => i.x), ...turning.flatMap((w) => w.points.map((p) => p.x))];
		const ys = [...rotating.map((i) => i.y), ...turning.flatMap((w) => w.points.map((p) => p.y))];
		const pivot = {
			x: snap((Math.min(...xs) + Math.max(...xs)) / 2),
			y: snap((Math.min(...ys) + Math.max(...ys)) / 2)
		};
		/** A quarter turn about the pivot, matching `rotatePoint`'s direction. */
		const orbit = (p: Point): Point => ({
			x: pivot.x - (p.y - pivot.y),
			y: pivot.y + (p.x - pivot.x)
		});

		const stationaryPins = new Set<string>();
		for (const instance of this.schematic.instances) {
			if (chosen.has(instance.id)) continue;
			for (const pin of definitionFor(instance).pins) {
				const at = pinPosition(instance, pin);
				stationaryPins.add(pointKey(at.x, at.y));
			}
		}
		const stationaryWires = this.schematic.wires.filter((w) => !chosen.has(w.id));
		const wireEnds = new Set<string>();
		for (const wire of stationaryWires) {
			for (const index of [0, wire.points.length - 1]) {
				wireEnds.add(pointKey(wire.points[index].x, wire.points[index].y));
			}
		}
		// A pin joined to something by touching it alone — another pin, or a
		// wire it sits on — with no wire of its own to carry along.
		const bonded = (key: string, p: Point) =>
			!wireEnds.has(key) &&
			(stationaryPins.has(key) ||
				stationaryWires.some(
					(w) =>
						w.points.some((q) => q.x === p.x && q.y === p.y) ||
						wireSegments(w).some((s) => liesWithin(p.x, p.y, s.a, s.b))
				));

		// Where each pin was, and where it is about to be.
		const moved = new Map<string, Point>();
		// Joints that were made by touching become wires, as they do in a drag.
		const bonds: Array<{ from: Point; to: Point }> = [];
		for (const instance of rotating) {
			const before = definitionFor(instance).pins.map((pin) => pinPosition(instance, pin));
			const at = orbit({ x: instance.x, y: instance.y });
			instance.x = at.x;
			instance.y = at.y;
			instance.rotation = ((instance.rotation + 90) % 360) as Rotation;
			const after = definitionFor(instance).pins.map((pin) => pinPosition(instance, pin));
			before.forEach((from, index) => {
				const key = pointKey(from.x, from.y);
				if (bonded(key, from)) bonds.push({ from, to: after[index] });
				// A point also held by something stationary keeps its wire.
				if (!stationaryPins.has(key)) moved.set(key, after[index]);
			});
		}

		// Wires in the selection turn with it, keeping the group's shape.
		for (const wire of turning) wire.points = simplifyPath(wire.points.map(orbit));

		// Worked out in full before any of it is routed, so each wire is routed
		// against where everything is going rather than where half of it was.
		const pending: Array<{ wire: Wire; from: Point; to: Point }> = [];
		for (const wire of this.schematic.wires) {
			if (chosen.has(wire.id)) continue;
			const ends = [0, wire.points.length - 1];
			let changed = false;
			const points = wire.points.map((p) => ({ x: p.x, y: p.y }));

			for (const index of ends) {
				const target = moved.get(pointKey(points[index].x, points[index].y));
				if (!target) continue;
				points[index] = { x: target.x, y: target.y };
				changed = true;
			}
			if (changed) pending.push({ wire, from: points[0], to: points[points.length - 1] });
		}

		for (const bond of bonds) {
			const wire: Wire = { id: freshId(), points: [bond.from, bond.to] };
			this.schematic.wires.push(wire);
			pending.push({ wire, from: bond.from, to: bond.to });
		}

		// Routed one at a time, each against the ones already settled: routed all
		// against a page where the others are still in mid-air, two of them could
		// be drawn down the same column.
		const settling = new Set([...turning.map((w) => w.id), ...pending.map((p) => p.wire.id)]);
		for (const { wire, from, to } of pending) {
			wire.points = simplifyPath(route(from, to, settling, wire.points));
			settling.delete(wire.id);
		}

		// Turning a part must not change what is joined to what. The router keeps
		// its wires clear of everything, but a pin can still come down on a wire
		// or on another pin, and that is a connection nobody asked for. Checked
		// rather than trusted, and undone rather than warned about.
		const rerouted = new Set(pending.map((p) => p.wire.id));
		const stable = new Set<string>();
		for (const wire of this.schematic.wires) {
			if (chosen.has(wire.id) || rerouted.has(wire.id)) continue;
			for (const p of wire.points) stable.add(pointKey(p.x, p.y));
		}
		const joined = unexpectedJoin(wasJoined, buildConnectivity(this.schematic), new Set(), stable);
		const same = pinPartition(wasJoined) === pinPartition(buildConnectivity(this.schematic));
		if (joined || !same) {
			this.schematic = adopt(JSON.parse(was.document) as Schematic);
			this.withdrawCheckpoint(was);
			const names = rotating.map((i) => i.name).join(', ');
			this.notice = joined
				? later('Rotating {names} would put {first} on the same net as {second}. Move it clear first.', { names, first: joined[0], second: joined[1] })
				: later('Rotating {names} would change the connections. Move it clear first.', { names });
			return;
		}

		this.tidyWires();
	}

	/**
	 * Snapshot everything a drag will touch, before it moves.
	 *
	 * The whole gesture is then a pure function of how far the pointer has
	 * travelled, recomputed from this snapshot each frame. That is what makes
	 * dragging and releasing behave identically: there is only one code path, so
	 * the shape under the cursor is the shape that lands.
	 */
	beginMove(): void {
		if (this.refuse()) return;
		const chosen = new Set(this.selection);

		// Pins are what hold a wire end in place. Kept apart from wire ends on
		// purpose: two wires meeting on the same moving pin should both follow it,
		// so they must not count as anchoring each other.
		const stationaryPins = new Set<string>();
		const movingPins = new Set<string>();

		for (const instance of this.schematic.instances) {
			const moving = chosen.has(instance.id);
			for (const pin of definitionFor(instance).pins) {
				const at = pinPosition(instance, pin);
				(moving ? movingPins : stationaryPins).add(pointKey(at.x, at.y));
			}
		}

		// A wire being dragged also stays plugged into other wires it meets.
		const stationaryWireEnds = new Set<string>();
		for (const wire of this.schematic.wires) {
			if (chosen.has(wire.id)) continue;
			for (const index of [0, wire.points.length - 1]) {
				const p = wire.points[index];
				stationaryWireEnds.add(pointKey(p.x, p.y));
			}
		}

		const followers = new Map<string, Set<number>>();
		const anchors = new Map<string, Set<number>>();

		for (const wire of this.schematic.wires) {
			const ends = [0, wire.points.length - 1];
			if (chosen.has(wire.id)) {
				// A wire being dragged keeps hold of whatever it is plugged into.
				const held = new Set<number>();
				for (const index of ends) {
					const key = pointKey(wire.points[index].x, wire.points[index].y);
					if (stationaryPins.has(key) || stationaryWireEnds.has(key)) held.add(index);
				}
				if (held.size > 0) anchors.set(wire.id, held);
				continue;
			}

			const following = new Set<number>();
			for (const index of ends) {
				const key = pointKey(wire.points[index].x, wire.points[index].y);
				// Follows only if the point is leaving entirely. A point shared with a
				// stationary pin stays put, or moving one of two parts joined
				// pin-to-pin would take the wire off the one left behind.
				if (movingPins.has(key) && !stationaryPins.has(key)) following.add(index);
			}
			if (following.size > 0) followers.set(wire.id, following);
		}

		// A joint made of two touching pins, one of them about to leave. Only when
		// no wire already ends there: if one does it will follow the moving pin by
		// itself, and adding a second would double the connection.
		const wireEnds = new Set<string>();
		for (const wire of this.schematic.wires) {
			for (const index of [0, wire.points.length - 1]) {
				wireEnds.add(pointKey(wire.points[index].x, wire.points[index].y));
			}
		}
		// And a pin resting on a wire without a wire end of its own there — a part
		// that was dropped onto a rail — is joined by touching just the same.
		const stationaryWires = this.schematic.wires.filter((w) => !chosen.has(w.id));
		const restingOnWire = (x: number, y: number) =>
			stationaryWires.some(
				(w) =>
					w.points.some((q) => q.x === x && q.y === y) ||
					wireSegments(w).some((s) => liesWithin(x, y, s.a, s.b))
			);
		const bonds: Bond[] = [];
		for (const key of movingPins) {
			if (wireEnds.has(key)) continue;
			const [x, y] = key.split(',').map(Number);
			if (!stationaryPins.has(key) && !restingOnWire(x, y)) continue;
			bonds.push({ at: { x, y }, wireId: freshId() });
		}

		this.narrowBefore = this.narrow;
		this.moveOrigin = {
			joined: buildConnectivity(this.schematic),
			instances: new Map(
				this.schematic.instances
					.filter((i) => chosen.has(i.id))
					.map((i) => [i.id, { x: i.x, y: i.y }] as const)
			),
			wires: new Map(
				this.schematic.wires
					.filter((w) => chosen.has(w.id) || followers.has(w.id))
					.map((w) => [w.id, w.points.map((p) => ({ x: p.x, y: p.y }))] as const)
			),
			followers,
			anchors,
			bonds,
			future: [...this.future]
		};
		this.dragStarted = false;
	}

	/**
	 * Place the selection at `dx, dy` from where the drag began.
	 *
	 * Absolute rather than incremental: recomputing from the snapshot means the
	 * result cannot drift over a long gesture, and the same call with the final
	 * offset is what commits — so there is no "it tidied itself up on release".
	 */
	applyMove(dx: number, dy: number, route: RouteBetween): void {
		const origin = this.moveOrigin;
		if (!origin) return;
		if (dx === 0 && dy === 0 && !this.dragStarted) return;

		this.gesture = { op: 'move', ...this.selectionRef(), dx, dy };

		if (!this.dragStarted) {
			// One history entry per gesture, taken on the first actual movement.
			this.checkpoint();
			this.dragStarted = true;
		}

		for (const instance of this.schematic.instances) {
			const from = origin.instances.get(instance.id);
			if (!from) continue;
			instance.x = from.x + dx;
			instance.y = from.y + dy;
		}

		// Every wire this move rewrites. None of them is an obstacle for the
		// others: their positions are all in mid-air until the pass finishes.
		const settling = new Set([...origin.wires.keys(), ...origin.bonds.map((b) => b.wireId)]);

		// Pins that were touching and are not any more: the joint becomes a wire.
		// Torn down and rebuilt from the snapshot on every frame like everything
		// else here, so dragging back until they touch again removes it, and what
		// the preview shows is what lands.
		//
		// Guarded, because almost no drag has a bond: rebuilding the wire array on
		// every frame of every drag to remove nothing is work the canvas then has to
		// notice.
		const separated = dx !== 0 || dy !== 0;
		if (origin.bonds.length > 0) {
			this.schematic.wires = this.schematic.wires.filter(
				(w) => !origin.bonds.some((b) => b.wireId === w.id)
			);
		}
		if (separated) {
			for (const bond of origin.bonds) {
				const moved = { x: bond.at.x + dx, y: bond.at.y + dy };
				this.schematic.wires.push({
					id: bond.wireId,
					points: simplifyPath(route(bond.at, moved, settling))
				});
			}
		}

		for (const wire of this.schematic.wires) {
			const from = origin.wires.get(wire.id);
			if (!from) continue;

			const held = origin.anchors.get(wire.id);
			const following = origin.followers.get(wire.id);

			if (held) {
				// A dragged wire: the body moves, plugged-in ends stay, and the wire
				// grows a leg to reach back to them.
				let path = from.map((p) => ({ x: p.x + dx, y: p.y + dy }));
				if (held.has(from.length - 1)) {
					const anchor = from[from.length - 1];
					path = [...path, ...elbow(path[path.length - 1], anchor).slice(1)];
				}
				if (held.has(0)) {
					const anchor = from[0];
					path = [...elbow(anchor, path[0]).slice(0, -1), ...path];
				}
				wire.points = simplifyPath(path);
				continue;
			}

			if (following) {
				const moved = new Set(following);
				if (moved.size === 2) {
					// Both ends riding along: the whole thing travels, shape intact.
					wire.points = from.map((p) => ({ x: p.x + dx, y: p.y + dy }));
					continue;
				}

				/*
				 * One end riding along.
				 *
				 * There used to be two answers here — stretch the end and keep the old
				 * drawing, or re-route and redraw it — with a growing list of yes/no
				 * tests to pick between them: does it cross a body, is it more than one
				 * bend worse, does it double back on itself. Every reported case was one
				 * where neither candidate was what anyone wanted, and each fix added
				 * another test to the list.
				 *
				 * The question those tests were groping at is not *keep or redraw* but
				 * *how much of what was drawn is still worth keeping*, which is a matter
				 * of degree and belongs in the router's cost function. So: one route,
				 * handed the shape the wire already had. Departing from it costs, and
				 * everything the old rules were reaching for falls out of that — the
				 * rail under a lowered ground stays because moving all of it costs more
				 * than a stub, the feed under a part dragged sideways slides because
				 * moving a little of it costs less than a corner, and a stale detour is
				 * dropped because keeping it no longer pays for its own length.
				 */
				const last = from.length - 1;
				const ends = {
					start: moved.has(0) ? { x: from[0].x + dx, y: from[0].y + dy } : from[0],
					end: moved.has(last) ? { x: from[last].x + dx, y: from[last].y + dy } : from[last]
				};
				wire.points = simplifyPath(route(ends.start, ends.end, settling, from));
				continue;
			}

			wire.points = from.map((p) => ({ x: p.x + dx, y: p.y + dy }));
		}
	}

	/**
	 * Drag one leg of a wire, leaving the rest of it where it is.
	 *
	 * This is how a wire's shape gets edited. Dragging a two-point wire moves the
	 * whole thing, because the whole thing *is* one leg — so the old behaviour is
	 * the degenerate case of this one, and a wire with corners becomes editable
	 * without a second gesture to learn.
	 *
	 * A leg only moves across itself: sliding it along its own axis would shuffle
	 * its corners and change nothing anyone can see.
	 */
	applySegmentMove(wireId: string, index: number, dx: number, dy: number): void {
		const origin = this.moveOrigin;
		if (!origin) return;
		const from = origin.wires.get(wireId);
		if (!from || index < 0 || index + 1 >= from.length) return;
		if (dx === 0 && dy === 0 && !this.dragStarted) return;

		if (!this.dragStarted) {
			this.checkpoint();
			this.dragStarted = true;
		}

		const wire = this.schematic.wires.find((w) => w.id === wireId);
		if (!wire) return;

		this.gesture = { op: 'segment', wire: wireRef(from), index, dx, dy };

		const held = origin.anchors.get(wireId);
		if (!held || held.size === 0) {
			// Plugged into nothing, so there is no shape to preserve: it all slides.
			wire.points = from.map((p) => ({ x: p.x + dx, y: p.y + dy }));
			return;
		}

		const last = from.length - 1;
		const horizontal = from[index].y === from[index + 1].y;
		const shift = horizontal ? { x: 0, y: dy } : { x: dx, y: 0 };

		const points = from.map((p) => ({ x: p.x, y: p.y }));
		points[index] = { x: from[index].x + shift.x, y: from[index].y + shift.y };
		points[index + 1] = { x: from[index + 1].x + shift.x, y: from[index + 1].y + shift.y };

		// An end that is plugged in stays plugged in: the wire grows a corner
		// rather than pulling off the pin. Dragging the same leg back straightens
		// it out again, since `simplifyPath` drops the corner once it is collinear.
		if (index === 0 && held.has(0)) points.unshift({ x: from[0].x, y: from[0].y });
		if (index + 1 === last && held.has(last)) points.push({ x: from[last].x, y: from[last].y });

		wire.points = simplifyPath(points);
	}

	/**
	 * Abandon the drag and put everything back where it started.
	 *
	 * Escape means cancel, everywhere. Without this the gesture carried on to
	 * completion with the selection torn out from under it, so the parts landed
	 * wherever the pointer happened to stop and nothing was left selected to undo
	 * it with — the one outcome nobody wants from pressing Escape.
	 */
	cancelMove(): void {
		const origin = this.moveOrigin;
		if (!origin) return;

		for (const instance of this.schematic.instances) {
			const from = origin.instances.get(instance.id);
			if (!from) continue;
			instance.x = from.x;
			instance.y = from.y;
		}
		for (const wire of this.schematic.wires) {
			const from = origin.wires.get(wire.id);
			if (from) wire.points = from.map((p) => ({ x: p.x, y: p.y }));
		}
		// Putting things back is not enough on its own: a drag can *add* a wire, by
		// separating two pins that were touching. Restoring only the ones that
		// existed would leave that one behind, still drawn between two parts now
		// sitting on top of each other again.
		if (origin.bonds.length > 0) {
			this.schematic.wires = this.schematic.wires.filter(
				(w) => !origin.bonds.some((b) => b.wireId === w.id)
			);
		}

		if (this.dragStarted) {
			// The checkpoint was taken on the first movement. There is nothing left to
			// undo, so it goes, and the redo stack it cleared comes back.
			const dropped = this.past.pop();
			if (dropped) this.historyBytes -= entryBytes(dropped);
			this.future = origin.future;
			this.historyChanged();
		}

		this.moveOrigin = null;
		this.narrowBefore = null;
		this.dragStarted = false;
		this.gesture = null;
	}

	/**
	 * Move the selection a step, as the arrow keys do.
	 *
	 * The same three calls a drag makes, so a nudge lands exactly where a drag of
	 * the same distance would — wires follow, joints become wires, the route is
	 * the router's — and replays and undoes as one more move.
	 */
	nudgeSelection(dx: number, dy: number, route: RouteBetween): void {
		if (this.refuse()) return;
		if (this.selection.length === 0 || this.moveOrigin) return;
		this.beginMove();
		this.applyMove(dx, dy, route);
		this.endMove();
	}

	/**
	 * Release the snapshot. The geometry is already final.
	 *
	 * Unless it joined something nobody asked it to. A pin dropped onto another
	 * pin or a wire's end is a join the snap dot announced; a wire's corner
	 * coming down on a rail, or a pin grazing a wire on the way past, is a
	 * circuit nobody drew. Measured over random drags the graze is common —
	 * which is the reason to refuse it, not to allow it: the drawing looks the
	 * same and the answer is for a different circuit. Everything goes back
	 * where it was, and the notice says what it would have joined.
	 */
	endMove(): void {
		const origin = this.moveOrigin;
		if (this.dragStarted && origin) {
			const allowed = new Set<string>();
			const stationary = new Set<string>();
			const stable = new Set<string>();
			for (const instance of this.schematic.instances) {
				if (origin.instances.has(instance.id)) continue;
				for (const pin of definitionFor(instance).pins) {
					const at = pinPosition(instance, pin);
					stationary.add(pointKey(at.x, at.y));
				}
			}
			const bonded = new Set(origin.bonds.map((b) => b.wireId));
			for (const wire of this.schematic.wires) {
				if (origin.wires.has(wire.id) || bonded.has(wire.id)) continue;
				for (const p of wire.points) {
					stationary.add(pointKey(p.x, p.y));
					stable.add(pointKey(p.x, p.y));
				}
			}
			for (const instance of this.schematic.instances) {
				if (!origin.instances.has(instance.id)) continue;
				for (const pin of definitionFor(instance).pins) {
					const at = pinPosition(instance, pin);
					const key = pointKey(at.x, at.y);
					if (stationary.has(key)) allowed.add(key);
				}
			}
			const joined = unexpectedJoin(
				origin.joined,
				buildConnectivity(this.schematic),
				allowed,
				stable
			);
			if (joined) {
				this.cancelMove();
				this.notice = later('Not moved: {first} would be on the same net as {second}. Drop it in a clear area.', { first: joined[0], second: joined[1] });
				return;
			}
		}
		const changed = this.dragStarted;
		if (changed && this.gesture) this.trace.record(this.gesture);
		if (changed && this.moveOrigin) this.leaveGroups(this.moveOrigin.instances);
		this.gesture = null;
		this.moveOrigin = null;
		this.narrowBefore = null;
		this.dragStarted = false;
		// A pin grazing an unrelated wire never gets this far: the check above
		// refused the drop. What is left to tidy is joints — merging only ever
		// removes one, never moves a point, so nothing on screen shifts here.
		if (changed) this.tidyWires();
	}

	/** Pin positions of the components a drag is carrying, at a given offset. */
	movingPinsAt(dx: number, dy: number): Point[] {
		const origin = this.moveOrigin;
		if (!origin) return [];
		const out: Point[] = [];
		for (const instance of this.schematic.instances) {
			const from = origin.instances.get(instance.id);
			if (!from) continue;
			for (const pin of definitionFor(instance).pins) {
				const at = transformPoint(pin.x, pin.y, instance.rotation, instance.mirrored);
				out.push({ x: from.x + dx + at.x, y: from.y + dy + at.y });
			}
		}
		return out;
	}

	get isMoving(): boolean {
		return this.moveOrigin !== null;
	}

	/**
	 * Set a parameter. Returns why it was refused, or null on success.
	 *
	 * Refusing rather than clamping, and saying so rather than not: a zero
	 * resistance used to become 1 nΩ and a negative one its own magnitude, both
	 * silently, so the circuit that ran was not the circuit on screen.
	 */
	setParam(id: string, key: string, value: number | string): string | null {
		const instance = this.schematic.instances.find((i) => i.id === id);
		if (!instance) return null;

		const param = definitionFor(instance).params.find((p) => p.key === key);
		const refusal = param ? validateParam(param, value) : null;
		if (refusal) return refusal;

		if (instance.params[key] === value) return null;
		// A running circuit takes a new value in place, which is live tuning.
		// Anything that would make it another circuit waits for Stop.
		if (this.locked && !this.takesLive(instance, key, value)) {
			this.refuse();
			return LOCKED_NOTE;
		}
		const plugged = this.replugged({ ...instance, params: { ...instance.params, [key]: value } });
		if (typeof plugged === 'string') return plugged;
		this.trace.record({ op: 'param', part: instance.name, key, value });
		this.checkpoint();
		const was = instance.params[key];
		instance.params[key] = value;
		if (plugged) this.breadboard = plugged;
		// Choosing a preset fills the fields in rather than replacing what they
		// mean. They stay editable afterwards: the preset is where a part starts,
		// not what it is allowed to be.
		if (key === partChoice(instance.kind)?.key) {
			for (const [k, v] of Object.entries(presetOf(instance.kind, instance.params, was))) instance.params[k] = v;
		}
		return null;
	}

	/**
	 * The board with this part plugged in again, when it has other legs with
	 * the values it now has, as a gate with an input more: its connections stay.
	 * Null with nothing to change; a string says why it cannot be.
	 */
	private replugged(part: Instance, board: Breadboard | null = this.breadboard): Breadboard | string | null {
		const placement = board?.placements.find((p) => p.part === part.id);
		const footprint = placement && footprintFor(part);
		if (!board || !footprint) return null;
		// A regulator's legs are numbered: another one can sit the same and have its pins in another order.
		const was = this.schematic.instances.find((i) => i.id === part.id);
		// A diode in a larger case keeps its holes, if there is room round it.
		if (was && part.kind === 'diode' && diodeCase(part) !== diodeCase(was)) {
			const others = { ...board, placements: board.placements.filter((p) => p !== placement) };
			return roomRefusal(this.schematic, others, was, placement) ? null : roomRefusal(this.schematic, others, part, placement);
		}
		if (sitsAs(board, placement, footprint) && !otherOrder(was && footprintFor(was), footprint)) return null;
		const kept = $state.snapshot(keptBreadboard(this.schematic, board)) as Breadboard;
		const found = relaid(this.schematic, kept, part, freshId);
		if (typeof found === 'string') return found;
		return {
			...kept,
			placements: kept.placements.map((p) => (p.part === part.id ? found.placement : p)),
			jumpers: [...kept.jumpers, ...found.jumpers]
		};
	}

	/**
	 * Turn a knob: set `key` on every frame of a drag, a wheel or a key.
	 * `first` starts the turn, and only it costs an undo step; the trace keeps
	 * where the turn ended. Returns why it was refused, or null.
	 */
	turn(id: string, key: string, value: number | string, first: boolean): string | null {
		const instance = this.schematic.instances.find((i) => i.id === id);
		if (!instance) return null;
		const param = definitionFor(instance).params.find((p) => p.key === key);
		const refusal = param ? validateParam(param, value) : null;
		if (refusal) return refusal;
		if (instance.params[key] === value) return null;
		if (this.locked && !this.takesLive(instance, key, value)) {
			this.refuse();
			return LOCKED_NOTE;
		}
		const plugged = this.replugged({ ...instance, params: { ...instance.params, [key]: value } });
		if (typeof plugged === 'string') return plugged;
		const step: Step = { op: 'param', part: instance.name, key, value };
		if (first) {
			this.trace.record(step);
			this.checkpoint();
		} else {
			this.trace.amend(step);
		}
		instance.params[key] = value;
		if (plugged) this.breadboard = plugged;
		return null;
	}

	/**
	 * Flip a switch, and re-solve the circuit with it where it now is.
	 *
	 * The re-solve is the point. A switch you can move but whose circuit does not
	 * answer is a picture of a switch, and the answer is what you flipped it to
	 * find out. Only when something is already on screen, though: pressing Run is
	 * a decision, and a click on a part should not make it for you.
	 */
	toggleSwitch(id: string): void {
		const instance = this.schematic.instances.find((i) => i.id === id);
		if (!instance) return;
		if (!OPERABLE.has(instance.kind)) return;
		// Held, not clicked: see `pressButton`.
		if (instance.kind === 'pushbutton') return;

		// With a simulation going, this is a hand on the part: the engine is told to
		// move it at the instant the sweep has reached, and everything already
		// solved stays solved. Nothing is written into the drawing, which is what
		// keeps the operation from being replayed on the next run — and what keeps
		// an edit-triggered restart from happening on a click.
		if (this.acquiring && this.analysis === 'transient') {
			this.operateAt(instance, this.acquiring.time);
			return;
		}

		// Nothing running: the click sets where the part starts, which is a property
		// of the circuit and belongs in the drawing.
		if (CONTACTS.has(instance.kind)) {
			this.setParam(id, 'start', instance.params.start === 'closed' ? 'open' : 'closed');
		} else {
			this.setParam(id, 'state', instance.params.state === 'high' ? 'low' : 'high');
		}
	}

	/**
	 * Hand an operation at `at` to the running engine, and remember it for the
	 * drawing. Returns false when there is no run to hand it to.
	 */
	private operateAt(instance: Instance, at: number, control = ''): boolean {
		const acquiring = this.acquiring;
		if (!acquiring || this.analysis !== 'transient') return false;
		at = inRun(at);
		if (control) {
			this.workAt(instance, at, control);
			return true;
		}
		const all = [...(this.operations.get(instance.id) ?? []), at];
		const flips = keptOperations(instance, all, this.capture?.earliest ?? 0);
		if (flips.length < all.length) {
			this.forgotten.set(instance.id, this.operationCount(instance.id) + 1 - flips.length);
		}
		this.operations = new Map(this.operations).set(instance.id, flips);
		if (CONTACTS.has(instance.kind)) {
			// Only from the instant the run has reached: it never goes back for
			// the rest, and the whole history grew with every press.
			acquiring.setWaveform(`${instance.name}__actuator`, {
				type: 'pwl',
				points: contactControlFrom(instance, flips, acquiring.time)
			});
		} else {
			acquiring.setLogic(instance.name, isHighAt(instance, at, flips) ? 'high' : 'low');
		}
		return true;
	}

	/** The same for one control of a module that has several: what it moves inside the part goes to the engine. */
	private workAt(instance: Instance, at: number, control: string): void {
		const acquiring = this.acquiring!;
		const id = controlId(instance.id, control);
		const before = this.operationsOf(id);
		// A tap's release is kept a little after it: pressed again before that, it is let go first.
		const all = [...before, Math.max(at, (before[before.length - 1] ?? -1) + 1e-3)];
		const kept = keptWork(instance, control, all, this.capture?.earliest ?? 0);
		if (kept.length < all.length) this.forgotten.set(id, this.operationCount(id) + 1 - kept.length);
		this.operations = new Map(this.operations).set(id, kept);
		const worked = this.workedOn(instance.id);
		for (const key of movedBy(instance.kind, control)) {
			const points = contactPoints(instance, key, worked);
			// From the corner before now: a run never goes back for the rest.
			const from = Math.max(points.findLastIndex(([t]) => t <= acquiring.time), 0);
			const high = engineLevel(instance.kind);
			acquiring.setWaveform(contactElement(instance.name, key), { type: 'pwl', points: points.slice(from).map(([t, v]) => [t, v * high]) });
		}
		if (instance.kind !== IR_REMOTE_KIND) return;
		// Every receiver hears it: theirs are the contacts that move.
		const points = infraredPoints(this.schematic.instances, (id) => this.workedOn(id));
		const heard = points.slice(Math.max(points.findLastIndex(([t]) => t <= acquiring.time), 0));
		for (const { kind, name } of this.schematic.instances) {
			if (kind === IR_RECEIVER_KIND) acquiring.setWaveform(contactElement(name, 'rx'), { type: 'pwl', points: heard });
		}
	}

	/** What a hand has done to each control of a part during this run. */
	workedOn(id: string): (control: string) => readonly number[] {
		return (control) => this.operationsOf(controlId(id, control));
	}

	/** What a module worked by hand shows at an instant of the run. */
	handAt(instance: Instance, time: number): HandState {
		return handAt(instance, time, this.workedOn(instance.id), (control) => this.forgotten.get(controlId(instance.id, control)) ?? 0);
	}

	/** Every module worked by hand, as it is at an instant, by id. */
	handsAt(time: number): Map<string, HandState> {
		return new Map(this.schematic.instances.filter((i) => WORKED_KINDS.has(i.kind)).map((i) => [i.id, this.handAt(i, time)]));
	}

	/**
	 * Work a control of a module once, at the instant the sweep has reached: a
	 * detent of an encoder, or something that moves before a motion sensor.
	 */
	work(id: string, control: string): void {
		const instance = this.schematic.instances.find((i) => i.id === id);
		if (!instance || !WORKED_KINDS.has(instance.kind) || !this.operating || !this.acquiring) return;
		this.operateAt(instance, this.acquiring.time, control);
	}

	/** A click on a position of a DIP switch: a hand on it during a run, and with none going, where it starts. */
	flipPosition(id: string, control: string): void {
		const instance = this.schematic.instances.find((i) => i.id === id);
		if (!instance) return;
		if (this.operating && this.acquiring) this.work(id, control);
		else this.setParam(id, 'on', dipFlipped(instance, control));
	}

	/** Whether a push-button is being held down. */
	get pressing(): boolean {
		return this.held !== null;
	}

	/** The push-button being held down, and the instant of the run it went down at. */
	private held: { id: string; at: number; control: string } | null = null;

	/**
	 * Push a push-button down. Its contacts move at the instant the sweep has
	 * reached and stay moved until `releaseButton`.
	 *
	 * Only while the sweep is moving. A stopped one has a single instant to offer,
	 * and a press and a release at the same instant are no press at all.
	 *
	 * `control` says which, on a module with contacts of its own: a keypad's key.
	 */
	pressButton(id: string, control = ''): void {
		const instance = this.schematic.instances.find((i) => i.id === id);
		if (!instance || (control ? !contactKeys(instance.kind).includes(control) : instance.kind !== 'pushbutton')) return;
		if (this.held || !this.operating || !this.acquiring) return;
		const at = this.acquiring.time;
		if (!this.operateAt(instance, at, control)) return;
		this.held = { id, at: control ? this.operationsOf(controlId(id, control)).at(-1)! : at, control };
	}

	/**
	 * Let go of the push-button, and the spring takes the contacts back.
	 *
	 * A click can be over inside one frame, which is the same instant of the run
	 * as the press. The release is kept a little after it instead, so the press
	 * still happens, and so the control's corners stay in order: the engine reads
	 * a PWL front to back and would skip a release written before its press.
	 */
	releaseButton(): void {
		const held = this.held;
		this.held = null;
		if (!held || !this.acquiring) return;
		const instance = this.schematic.instances.find((i) => i.id === held.id);
		if (!instance) return;
		// A hundredth of the window: long enough to be seen on the scope, and never
		// under the few microseconds the contact's own edges take.
		const shortest = Math.max(this.stopTime / 100, 4e-6);
		// A key is read by a sketch that looks at each now and then, and a tap is over between two looks.
		const least = held.control ? Math.max(shortest, TAP) : shortest;
		this.operateAt(instance, Math.max(this.acquiring.time, held.at + least), held.control);
	}

	/** When a part was operated by hand during this run. */
	operationsOf(id: string): readonly number[] {
		return this.operations.get(id) ?? NO_OPERATIONS;
	}

	/** How many times a part was operated by hand during this run, counting the ones let go. */
	operationCount(id: string): number {
		return (this.operations.get(id)?.length ?? 0) + (this.forgotten.get(id) ?? 0);
	}

	/**
	 * Carry an edit into the sweep that is going, at the instant it has reached,
	 * instead of starting a new run. Returns whether it did.
	 *
	 * Only for an edit the running circuit can take — a value, not a change of
	 * what is connected to what: see `liveChanges`. Like a switch thrown during
	 * a sweep, the change lands at the newest instant, never in the past, and
	 * everything solved before it stays as it was solved. False sends the caller
	 * back to a restart, which is still what any other edit gets.
	 */
	retuneLive(): boolean {
		const acquiring = this.acquiring;
		if (!acquiring || this.analysis !== 'transient' || this.liveNetlist === null) return false;
		// A single shot that has finished is a captured window, and an edit to
		// it asks for the window again with the new value in it.
		if (acquiring.single && !acquiring.sweeping) return false;
		const next = this.compiled.netlist;
		if (!next) return false;
		const changes = liveChanges(this.liveNetlist, next);
		if (changes === null) return false;
		const at = acquiring.time;
		for (const { element, change } of changes) {
			// A refusal halfway through leaves the run part-changed, which is
			// fine only because the restart that follows throws it away.
			if (!acquiring.retune(element, change)) return false;
		}
		this.liveNetlist = next;
		if (changes.length > 0) {
			this.retunes = [...this.retunes, ...changes.map((c) => ({ ...c, at }))];
		}
		this.dials = dialled(this.dials, at, [...this.compiled.meters, ...this.compiled.supplies]);
		return true;
	}

	/** Rename a component. Returns why it was refused, or null on success. */
	rename(id: string, name: string): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		const trimmed = name.trim();
		const instance = this.schematic.instances.find((i) => i.id === id);
		if (!instance) return null;
		if (!trimmed) return later('A part needs a name.');
		// A port's name is a pin name on the box, and pin names are one word
		// that fits inside its edge.
		if (instance.kind === 'port' && /\s/.test(trimmed)) return later('A port name cannot have spaces in it.');
		if (instance.kind === 'port' && trimmed.length > BLOCK_PORT_WIDTH) return PORT_TOO_LONG;
		const unfit = nameRefusal(trimmed);
		if (unfit) return unfit;
		if (this.schematic.instances.some((i) => i.id !== id && i.name === trimmed)) {
			return later('{name} is already taken.', { name: trimmed });
		}
		this.trace.record({ op: 'rename', part: instance.name, to: trimmed });
		if (instance.name === trimmed) return null;
		this.checkpoint();
		const was = instance.name;
		instance.name = trimmed;
		// A controlled source names the source it reads, and goes on reading it.
		followRenames(this.schematic.instances, new Map([[was, trimmed]]));
		return null;
	}

	/**
	 * Put a part's legs where `placement` says, as one step, or say why not:
	 * a hole that is not there or already has something in it, a leg the part
	 * does not have. A part already on the board is moved, so its own legs do
	 * not stand in its way, and the probes on them go with it.
	 */
	plug(placement: Placement): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		if (this.dragging) return MID_DRAG;
		const breadboard = this.breadboard;
		if (!breadboard || this.depth > 0) return NO_BOARD;
		const part = this.schematic.instances.find((i) => i.id === placement.part);
		if (!part) return null;
		const probes = carriedProbes(this.schematic, breadboard, [placement]);
		const refused = this.legsRefusal(part, placement, breadboard) ?? this.probeRefusal([placement], probes, breadboard);
		if (refused) return refused;
		this.trace.record({ op: 'plug', part: part.name, ends: this.legTokens(lookOf(part), placement), rotation: placement.rotation });
		this.checkpoint();
		this.putPlacements(breadboard, [placement, ...probes]);
		return null;
	}

	/** Each placement in the place of its part's, or added where it had none. */
	private putPlacements(breadboard: Breadboard, placements: readonly Placement[]): void {
		for (const placement of placements) {
			const copy = $state.snapshot(placement) as Placement;
			const at = breadboard.placements.findIndex((p) => p.part === copy.part);
			if (at < 0) breadboard.placements.push(copy);
			else breadboard.placements[at] = copy;
		}
	}

	/** Why the probes on moved legs cannot go with them, or null when they can. */
	private probeRefusal(moved: readonly Placement[], probes: readonly Placement[], breadboard: Breadboard): string | null {
		const end = probeInTheWay(this.schematic, breadboard, moved, probes);
		if (!end) return null;
		const holder = this.schematic.instances.find((i) => i.id === end.on);
		return later('{hole} already has a probe.', { hole: holder ? socketPrint(holder, end.hole) : end.hole });
	}

	/** Why a part's legs cannot go where `placement` says on this board, or null when they can. */
	private legsRefusal(part: Instance, placement: Placement, breadboard: Breadboard): string | null {
		const footprint = footprintFor(part);
		if (!footprint) return later('{part} cannot go on a breadboard.', { part: part.name });
		const legs = new Set(footprint.legs.map((leg) => leg.name));
		// What a deleted part left behind is not in the way, as it is not in a saved file.
		const kept = keptBreadboard(this.schematic, breadboard);
		const others = { ...kept, placements: kept.placements.filter((p) => p.part !== part.id) };
		const used = new Set<string>();
		for (const [leg, end] of Object.entries(placement.legs)) {
			if (!legs.has(leg)) return later('{part} has no leg {leg}.', { part: part.name, leg });
			if (!('on' in end)) continue;
			const refused = plugRefusal(this.schematic, others, end, part.kind === 'probe');
			if (refused) return refused;
			const key = holeKey(end.on, end.hole);
			if (used.has(key)) return later("Two of {part}'s legs are in {hole}.", { part: part.name, hole: end.hole });
			used.add(key);
		}
		return roomRefusal(this.schematic, others, part, placement);
	}

	/**
	 * Put a new part on the board, its legs where `legs` says, as one step, or
	 * say why not. A part that holds sockets, as an Uno does, has no legs: it
	 * sits beside the board.
	 */
	addToBoard(kind: string, legs: Record<string, LegEnd>, rotation: Rotation = 0, part?: string): string | null {
		// A probe measures and adds nothing to the circuit, so it goes in mid-run.
		if (kind !== 'probe' && this.refuse()) return LOCKED_NOTE;
		if (this.dragging) return MID_DRAG;
		const breadboard = this.breadboard;
		if (!breadboard || this.depth > 0) return NO_BOARD;
		if (!onBoard(kind)) return later('That part cannot go on a breadboard.');
		const instance: Instance = {
			id: freshId(),
			kind,
			name: nextName(this.schematic.instances, kind),
			x: 0,
			y: 0,
			rotation: 0,
			params: newParams(kind, part)
		};
		// By the number it has, which may give its legs another order than the kind's.
		const look = lookOf(instance);
		const placement: Placement | null = footprintOf(look) ? { part: instance.id, legs, rotation } : null;
		if (placement) {
			const refused = this.legsRefusal(instance, placement, breadboard);
			if (refused) return refused;
		}
		this.trace.record({ op: 'add', kind: entryKey({ kind, part }), ends: placement ? this.legTokens(look, placement) : [], rotation });
		const board = this.firstBoards([kind]);
		this.checkpoint();
		if (board) this.widenForBoard();
		this.schematic.instances.push(instance);
		if (placement) breadboard.placements.push($state.snapshot(placement) as Placement);
		this.selection = [instance.id];
		return null;
	}

	/** Why a jumper cannot have these ends, or null when it can. `except` is the jumper being moved. */
	private jumperRefusal(breadboard: Breadboard, ends: readonly LegEnd[], except: string | null): string | null {
		const kept = keptBreadboard(this.schematic, breadboard);
		const others = { ...kept, jumpers: kept.jumpers.filter((jumper) => jumper.id !== except) };
		if (sameEnd(ends[0], ends[1])) return later('A jumper goes from one hole to another.');
		for (const end of ends) {
			if (!('on' in end)) continue;
			const refused = plugRefusal(this.schematic, others, end);
			if (refused) return refused;
		}
		return null;
	}

	/** Put a jumper from one hole to another, in the colour last chosen, as one step, or say why not. */
	addJumper(from: LegEnd, to: LegEnd, colour: JumperColour = this.jumperColour): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		if (this.dragging) return MID_DRAG;
		const breadboard = this.breadboard;
		if (!breadboard || this.depth > 0) return NO_BOARD;
		const refused = this.jumperRefusal(breadboard, [from, to], null);
		if (refused) return refused;
		this.trace.record({ op: 'jumper', from: this.endToken(from), to: this.endToken(to), colour });
		this.checkpoint();
		const jumper: Jumper = { id: freshId(), from: $state.snapshot(from), to: $state.snapshot(to), colour };
		breadboard.jumpers.push(jumper);
		this.selection = [jumper.id];
		return null;
	}

	/** Move a jumper's ends, keeping its colour and bends, as one step, or say why not. */
	moveJumper(id: string, from: LegEnd, to: LegEnd): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		if (this.dragging) return MID_DRAG;
		const breadboard = this.breadboard;
		if (!breadboard || this.depth > 0) return NO_BOARD;
		const jumper = breadboard.jumpers.find((j) => j.id === id);
		if (!jumper || (sameEnd(jumper.from, from) && sameEnd(jumper.to, to))) return null;
		const refused = this.jumperRefusal(breadboard, [from, to], id);
		if (refused) return refused;
		this.trace.record({ op: 'rejumper', jumper: this.jumperRef(jumper), from: this.endToken(from), to: this.endToken(to) });
		this.checkpoint();
		jumper.from = $state.snapshot(from);
		jumper.to = $state.snapshot(to);
		return null;
	}

	/** Give a jumper another colour, which the next one drawn takes too. */
	setJumperColour(id: string, colour: JumperColour): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		const jumper = this.breadboard?.jumpers.find((j) => j.id === id);
		if (!jumper) return null;
		this.jumperColour = colour;
		if (jumper.colour === colour) return null;
		this.trace.record({ op: 'colour', jumper: this.jumperRef(jumper), colour });
		this.checkpoint();
		jumper.colour = colour;
		return null;
	}

	/** Put a jumper's bends where `bends` says: corners for drawing only. */
	setJumperBends(id: string, bends: readonly Point[]): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		if (this.dragging) return MID_DRAG;
		const jumper = this.breadboard?.jumpers.find((j) => j.id === id);
		if (!jumper) return null;
		const was = jumper.bends ?? [];
		if (was.length === bends.length && was.every((b, i) => b.x === bends[i].x && b.y === bends[i].y)) return null;
		this.trace.record({ op: 'bends', jumper: this.jumperRef(jumper), points: bends.map((b) => ({ x: b.x, y: b.y })) });
		this.checkpoint();
		if (bends.length > 0) jumper.bends = bends.map((b) => ({ x: b.x, y: b.y }));
		else delete jumper.bends;
		return null;
	}

	/**
	 * Clip another board to the ones there are, under them or to their right,
	 * or at a point given, as one step.
	 */
	addBoard(where: 'below' | 'right' | Point = 'below'): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		if (this.dragging) return MID_DRAG;
		const breadboard = this.breadboard;
		if (!breadboard || this.depth > 0) return NO_BOARD;
		const at = typeof where === 'string' ? addAt(breadboard.boards, where) : { x: where.x, y: where.y };
		if (!freeAt(breadboard.boards, at)) return later('There is a board there already.');
		this.trace.record({ op: 'add-board', x: at.x, y: at.y });
		this.checkpoint();
		breadboard.boards.push({ id: freshId(), x: at.x, y: at.y, size: '830', rails: 'continuous' });
		this.boardsChanged++;
		return null;
	}

	/**
	 * Unclip a board and clip it elsewhere, what is plugged in it with it, as
	 * one step, or say why not: a part with legs on two boards holds them.
	 */
	moveBoard(id: string, to: Point): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		if (this.dragging) return MID_DRAG;
		const breadboard = this.breadboard;
		if (!breadboard || this.depth > 0) return NO_BOARD;
		const at = breadboard.boards.findIndex((board) => board.id === id);
		const board = breadboard.boards[at];
		if (!board || (board.x === to.x && board.y === to.y)) return null;
		if (!freeAt(breadboard.boards, to, id)) return later('There is a board there already.');
		const kept = keptBreadboard(this.schematic, breadboard);
		const holds = straddling(this.schematic, kept, id);
		if (holds) return later('{part} is on two boards. Move it first.', { part: holds.name });
		const before = $state.snapshot(breadboard) as Breadboard;
		const moved = movedBoard(before, id, to);
		const torn = pulled(this.schematic, before, moved);
		if (torn) return later('{part} is on two boards. Move it first.', { part: torn.name });
		this.trace.record({ op: 'move-board', board: at + 1, x: to.x, y: to.y });
		this.checkpoint();
		this.breadboard = rerouted(this.schematic, before, moved);
		this.boardsChanged++;
		return null;
	}

	/** Take a board off, with what is plugged in it, as one step. Says what went with it, or why not. */
	removeBoard(id: string): { refused: string } | { said: string } {
		if (this.refuse()) return { refused: LOCKED_NOTE };
		if (this.dragging) return { refused: MID_DRAG };
		const breadboard = this.breadboard;
		if (!breadboard || this.depth > 0) return { refused: NO_BOARD };
		const at = breadboard.boards.findIndex((board) => board.id === id);
		if (at < 0) return { refused: NO_BOARD };
		if (breadboard.boards.length === 1) return { refused: later('The only board stays.') };
		const held = heldBy(keptBreadboard(this.schematic, breadboard), id);
		const doomed = new Set(held.placements.map((p) => p.part));
		const names = this.schematic.instances.filter((i) => doomed.has(i.id)).map((i) => i.name);
		const jumpers = held.jumpers.length;
		const before = $state.snapshot(breadboard) as Breadboard;
		const left = removedBoard(before, id);
		const torn = pulled(this.schematic, before, left);
		if (torn) return { refused: later('{part} is on two boards. Move it first.', { part: torn.name }) };
		this.trace.record({ op: 'remove-board', board: at + 1 });
		this.checkpoint();
		this.breadboard = rerouted(this.schematic, before, left);
		this.schematic.instances = this.schematic.instances.filter((i) => !doomed.has(i.id));
		this.forgetMembers(doomed);
		this.selection = [];
		this.boardsChanged++;
		const count = jumpers === 0 ? null : jumpers === 1 ? later('1 jumper') : later('{count} jumpers', { count: jumpers });
		const gone = [...names, ...(count ? [count] : [])];
		return {
			said: sentences([
				gone.length > 0 ? later('Removed the board, with {what}.', { what: listed(gone) }) : later('Removed the board.'),
				later('Ctrl+Z to undo.')
			])
		};
	}

	/**
	 * Start a new circuit on an empty breadboard, as one step that can be
	 * undone, as clearing is. Any block open for editing is left first.
	 */
	newBreadboard(): string | null {
		if (this.dragging) return MID_DRAG;
		// A run is stopped first, as the menus have it; a replay is told so.
		if (this.refuse()) return LOCKED_NOTE;
		while (this.depth > 0) this.leaveBlock();
		this.clear();
		this.trace.record({ op: 'breadboard' });
		this.breadboard = {
			boards: [firstBoard()],
			placements: [],
			jumpers: []
		};
		// Fitted as any board that arrives is, wherever the last one was in view.
		this.arrivals++;
		return null;
	}

	/** A breadboard is being made of the drawing, and has taken long enough to say so: how far it has got. */
	converting = $state.raw<{ done: number; total: number } | null>(null);
	private givenUp = false;

	/** Give up the breadboard being made: the drawing stays as it is. */
	cancelConversion(): void {
		this.givenUp = true;
	}

	/** What carries edits between the two drawings, once it is here. */
	private pairing: Pairing | null = null;

	/**
	 * Go to the circuit's other drawing: from the schematic to the breadboard,
	 * and back. Each stays as it was left, with what was edited on the other
	 * carried to it; one that is not there yet is made. Going is no step of the
	 * history. `load` brings what makes a board and carries edits, which a
	 * circuit with neither to do never asks for.
	 *
	 * A board is placed a part at a time with the page let in between, so a large
	 * circuit shows how far it has got. That stops when it is cancelled, and as
	 * soon as the drawing changes.
	 */
	async showView(view: CircuitView, load: () => Promise<Pairing>): Promise<Shown> {
		if (view === this.view) return {};
		const arrivals = this.arrivals;
		let way = this.wayTo(view);
		if (way === null) {
			this.pairing = await load();
			if (view === this.view || this.arrivals !== arrivals) return { cancelled: true };
			way = this.wayTo(view)!;
		}
		if ('refused' in way) return way;
		if (!('make' in way)) return this.takeWay(view, way);

		const drawn = this.drawingText();
		// Read when the parts are placed, so what is plotted until then is carried over.
		const probes = [...this.probes];
		const family = this.logicFamily;
		const run = way.make(probes);
		const changed = () => this.logicFamily !== family || this.drawingText() !== drawn;
		this.givenUp = false;
		let since = performance.now();
		let next = run.next();
		try {
			while (!next.done) {
				if (performance.now() - since > CONVERTING_SLICE) {
					this.converting = { done: next.value.done, total: next.value.total };
					await new Promise((resume) => setTimeout(resume));
					// Another circuit can have the same drawing in view, and its own other one.
					if (this.givenUp || this.arrivals !== arrivals) return { cancelled: true };
					if (changed()) return { refused: later('The drawing changed. Try again.') };
					probes.splice(0, probes.length, ...this.probes);
					since = performance.now();
				}
				next = run.next();
			}
		} finally {
			this.converting = null;
		}
		const built = next.value;
		if (changed()) return { refused: later('The drawing changed. Try again.') };
		return 'refused' in built ? built : this.takeWay(view, { ...built, made: true, again: way.again });
	}

	/** `showView` at once, for a replay: with what it needs handed in. */
	showViewNow(view: CircuitView, pairing: Pairing | null = null): Shown {
		if (view === this.view) return {};
		this.pairing ??= pairing;
		const way = this.wayTo(view);
		if (way === null) return { refused: 'the placer is not loaded' };
		if ('refused' in way) return way;
		if (!('make' in way)) return this.takeWay(view, way);
		const run = way.make([...this.probes]);
		let next = run.next();
		while (!next.done) next = run.next();
		const built = next.value;
		return 'refused' in built ? built : this.takeWay(view, { ...built, made: true, again: way.again });
	}

	/** The drawing in view as text, to tell whether anything on it has changed. */
	private drawingText(): string {
		return JSON.stringify([$state.snapshot(this.schematic), $state.snapshot(this.breadboard)]);
	}

	/**
	 * How the other drawing is to be had: as it was left, with what was edited
	 * here, or made from this one, which takes a while for a board. Null when
	 * what does that is not loaded yet.
	 */
	private wayTo(view: CircuitView): Way | { make: (probes: string[]) => ReturnType<ConversionSteps>; again: boolean } | { refused: string } | null {
		if (this.dragging) return { refused: MID_DRAG };
		if (this.playerOnly || this.opening) return { refused: LOCKED_NOTE };
		while (this.depth > 0) this.leaveBlock();
		const kept = this.kept;
		// A clock on the board has the levels of the family it was made in.
		const levelled = view === 'schematic' || (kept?.logic ?? this.logicFamily) === this.logicFamily;
		if (kept && levelled && kept.base === this.drawingText()) return { ...kept, made: kept.made ?? false };

		const here = $state.snapshot(this.schematic) as Schematic;
		const { blocks, subcircuits } = here;
		// With no parts there is nothing to carry, and nothing to load for it.
		if (partsOf(here).length === 0) {
			const empty = kept && partsOf(kept.schematic).length === 0;
			if (view === 'schematic') {
				return { schematic: empty ? kept.schematic : { instances: [], wires: [], blocks, subcircuits }, twins: {}, made: false };
			}
			const boards = kept?.breadboard?.boards ?? [firstBoard()];
			return { schematic: { instances: [], wires: [], blocks, subcircuits }, breadboard: { boards, placements: [], jumpers: [] }, twins: {}, made: false };
		}
		const again = kept !== null && !kept.made;
		if (view === 'breadboard') {
			const { pairing, logicFamily } = this;
			if (!pairing) return null;
			if (kept?.breadboard) {
				const board = { schematic: kept.schematic, breadboard: kept.breadboard };
				const followed = pairing.boardFollows(here, board, kept.twins, logicFamily, freshId);
				if (followed) return 'refused' in followed ? followed : { ...followed, made: kept.made ?? false };
			}
			return { make: (probes) => pairing.conversionSteps(here, probes, freshId, logicFamily), again };
		}
		const { pairing } = this;
		if (!pairing) return null;
		const breadboard = $state.snapshot(this.breadboard) as Breadboard;
		if (kept) {
			const followed = pairing.sheetFollows({ schematic: here, breadboard }, kept.schematic, kept.twins, kept.logic ?? this.logicFamily, freshId);
			if (followed) return { ...followed, logic: kept.logic, made: kept.made ?? false };
		}
		const drawing = pairing.drawBoard(here, breadboard, this.compiledBreadboard!.compiled.connectivity);
		if ('refused' in drawing) return { refused: CANNOT_DRAW };
		return { ...drawing, made: true, again };
	}

	/**
	 * Put the other drawing in view, with the one that was kept as it is. What
	 * is watched and selected goes with it, and a run that was going goes on.
	 */
	private takeWay(view: CircuitView, way: Way): Shown {
		const sheet = view === 'breadboard' ? ($state.snapshot(this.schematic) as Schematic) : way.schematic;
		// One arranged by hand that is made again can be had back.
		if (way.again) this.checkpoint();
		this.trace.record({ op: 'view', view });
		const before = this.kept;
		const touched = before?.base !== this.drawingText();
		const left = {
			schematic: $state.snapshot(this.schematic) as Schematic,
			...(this.breadboard ? { breadboard: $state.snapshot(this.breadboard) as Breadboard } : {}),
			twins: way.twins,
			// The board left is still in the family it was last made or edited for.
			logic: view === 'schematic' ? (way.logic ?? this.logicFamily) : this.logicFamily,
			made: before?.mine === true && !touched
		};
		const chosen = this.selection.flatMap((id) => [id, ...standing(way.twins, id, view)]);
		this.schematic = adopt(structuredClone(way.schematic));
		this.breadboard = way.breadboard ? structuredClone(way.breadboard) : null;
		this.tool = SELECT_TOOL;
		this.selecting = false;
		this.selection = this.stillPresent([...new Set(chosen)]);

		const board = view === 'breadboard' ? way : left;
		const watched = this.takeOver(before, view, this.acrossOf(sheet, board, way.twins));
		// A probe that could not be clipped onto the board is plotted there.
		for (const handle of way.probes ?? []) {
			if (this.probes.includes(handle)) continue;
			this.probes.push(handle);
			watched.back.set(handle, '');
		}
		this.kept = { ...left, ...watched, base: this.drawingText(), mine: way.made };
		this.goOn();
		return { changes: way.changes, again: way.again };
	}

	/** What the pins and names of one drawing of a pair are on the other. */
	private acrossOf(sheet: Schematic | undefined, board: { schematic: Schematic; breadboard?: Breadboard } | null, twins: Twins): () => Across | undefined {
		const breadboard = board?.breadboard;
		// Asked for only by what did not come from there: it compiles both drawings.
		let across: Across | undefined;
		return () => {
			if (!sheet || !board || !breadboard || Object.keys(twins).length === 0) return undefined;
			return (across ??= this.pairing?.across(sheet, { schematic: board.schematic, breadboard }, twins, this.logicFamily));
		};
	}

	/**
	 * Point what is watched here at the drawing that has just come into view. A
	 * trace that came from there goes back to what it was; what has nothing to
	 * stand for it is kept aside for the way back.
	 */
	private takeOver(before: KeptDrawing | null, view: CircuitView, over: () => Across | undefined = () => undefined): { back: Map<string, string>; unseen: Watched } {
		const back = new Map<string, string>();
		const unseen: Watched = { probes: [], math: [], xy: null, channels: {} };
		const parts = new Set(this.schematic.instances.map((i) => i.id));
		const there = (handle: string) => mapProbePins(handle, (id) => (parts.has(id) ? id : null)) !== null;
		// A point of one drawing is no place on the other.
		const pinned = (handle: string | null) => (handle !== null && handle.includes('pin:') && there(handle) ? handle : null);
		const cross = (handle: string) => {
			const by = over();
			return by ? (view === 'breadboard' ? by.toBoard(handle) : by.toSheet(handle)) : handle;
		};
		const go = (handle: string): string | null => {
			const was = before?.back.get(handle);
			if (was === '') return null;
			const now = was !== undefined && there(was) ? was : pinned(cross(handle));
			if (now !== null && !back.has(now)) back.set(now, handle);
			return now;
		};
		const aside = before?.unseen ?? NOTHING_WATCHED;

		const probes: string[] = [];
		for (const handle of this.probes) {
			const now = go(handle);
			if (now !== null && !probes.includes(now)) probes.push(now);
			else if (before?.back.get(handle) !== '') unseen.probes.push(handle);
		}
		this.probes = [...probes, ...aside.probes.filter((handle) => there(handle) && !probes.includes(handle))];

		const math: MathChannel[] = [];
		for (const channel of this.math) {
			const [a, b] = [go(channel.a), go(channel.b)];
			if (a !== null && b !== null) math.push({ ...channel, a, b });
			else unseen.math.push(channel);
		}
		this.math = readMath([...math, ...aside.math]);

		const channels: Watched['channels'] = { ...aside.channels };
		for (const [key, knobs] of Object.entries(this.channels)) {
			const now = mapKey(key, go);
			if (now !== null) channels[now] = knobs;
			else unseen.channels[key] = knobs;
		}
		this.channels = channels;

		if (this.xy) {
			const [x, y] = [mapKey(this.xy.x, go), mapKey(this.xy.y, go)];
			if (x === null || y === null) unseen.xy = this.xy;
			this.xy = x !== null && y !== null ? { x, y } : null;
		} else this.xy = aside.xy;

		// What is asked of a source by name is asked of what it is there.
		const named = (name: string) => {
			const by = before?.back.has(`name ${name}`) ? undefined : over();
			const now = before?.back.get(`name ${name}`) ?? (by ? (view === 'breadboard' ? by.nameOnBoard(name) : by.nameOnSheet(name)) : name);
			back.set(`name ${now}`, name);
			return now;
		};
		if (this.dcSource) this.dcSource = named(this.dcSource);
		if (this.noiseInput) this.noiseInput = named(this.noiseInput);
		this.dcCurrents = this.dcCurrents.map(named);
		this.reference = null;
		return { back, unseen };
	}

	/** After a step of the history that goes to the other drawing, which has its probes but not the rest of what is watched. */
	private followOver({ from }: { from: KeptDrawing | null }): void {
		const { probes, view, kept } = this;
		const shown = { schematic: $state.snapshot(this.schematic) as Schematic, ...(this.breadboard ? { breadboard: $state.snapshot(this.breadboard) as Breadboard } : {}) };
		const [sheet, board] = view === 'breadboard' ? [kept, shown] : [shown, kept];
		this.takeOver(from, view, this.acrossOf(sheet?.schematic, board, kept?.twins ?? {}));
		this.probes = probes;
		this.goOn();
	}

	/** Run the drawing that came into view if the other was running. Its nets have other names, so what was recorded is put away. */
	private goOn(): void {
		const { acquiring } = this;
		const going = this.live && (this.running || acquiring === null || acquiring.sweeping || acquiring.single);
		this.discardRun();
		this.acResult = null;
		this.dcResult = null;
		this.noiseResult = null;
		this.live = false;
		if (going) void this.run({ quiet: true, single: acquiring?.single ?? false });
	}

	/** Something the board refused, to be said beside it. `first` is before the note that there is a run, which hides any other. */
	sayOnBoard(text: string, first = false): void {
		this.boardNote = { text, serial: (this.boardNote?.serial ?? 0) + 1, first };
	}

	/** How a trace writes an end: see `EndToken`. */
	private endToken(end: LegEnd | undefined): EndToken {
		if (!end) return '-';
		if (!('on' in end)) return `${end.x},${end.y}`;
		const holder = this.schematic.instances.find((i) => i.id === end.on);
		if (holder) return `${endName(holder.name)}.${end.hole}`;
		const index = this.breadboard?.boards.findIndex((board) => board.id === end.on) ?? -1;
		return index > 0 ? `${index + 1}/${end.hole}` : end.hole;
	}

	/** An end read back from a trace; undefined for a leg in nothing, null for one that names nothing here. */
	private endFromToken(token: EndToken): LegEnd | undefined | null {
		if (token === '-') return undefined;
		const air = /^([-\d.e+]+),([-\d.e+]+)$/.exec(token);
		if (air) {
			const [x, y] = [Number(air[1]), Number(air[2])];
			return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
		}
		const dot = token.lastIndexOf('.');
		if (dot > 0) {
			const name = readEndName(token.slice(0, dot));
			const holder = this.schematic.instances.find((i) => i.name === name);
			return holder ? { on: holder.id, hole: token.slice(dot + 1) } : null;
		}
		const boards = this.breadboard?.boards ?? [];
		const numbered = /^(\d+)\/(.+)$/.exec(token);
		const board = numbered ? boards[Number(numbered[1]) - 1] : boards[0];
		return board ? { on: board.id, hole: numbered ? numbered[2] : token } : null;
	}

	/** A part's legs as a trace writes them, in its footprint's order. */
	private legTokens(look: string, placement: Placement): EndToken[] {
		return (footprintOf(look)?.legs ?? []).map((leg) => this.endToken(placement.legs[leg.name]));
	}

	/** A part's legs read back from a trace, or why they cannot be. */
	private legsFromTokens(footprint: Footprint, tokens: readonly EndToken[]): Record<string, LegEnd> | string {
		if (tokens.length !== footprint.legs.length) return `expected ${footprint.legs.length} ends`;
		const legs: Record<string, LegEnd> = {};
		for (const [i, leg] of footprint.legs.entries()) {
			const end = this.endFromToken(tokens[i]);
			if (end === null) return `no hole ${tokens[i]}`;
			if (end) legs[leg.name] = end;
		}
		return legs;
	}

	/**
	 * How a trace names a jumper: its two ends, and after a `#` which one of
	 * those with the same ends it is, counting from 1, when it is not the first.
	 */
	private jumperRef(jumper: Jumper): JumperRef {
		const ends = (j: Jumper) => `${this.endToken(j.from)}>${this.endToken(j.to)}`;
		const name = ends(jumper);
		const same = (this.breadboard?.jumpers ?? []).filter((j) => ends(j) === name);
		const index = same.findIndex((j) => j.id === jumper.id);
		return index > 0 ? `${name}#${index + 1}` : name;
	}

	/** The jumper a trace names, by its ends and its place among those with the same ends. */
	private jumperByRef(ref: JumperRef): Jumper | undefined {
		const [, name, index] = /^(.*?)(?:#(\d+))?$/.exec(ref)!;
		const ends = (j: Jumper) => `${this.endToken(j.from)}>${this.endToken(j.to)}`;
		const same = (this.breadboard?.jumpers ?? []).filter((j) => ends(j) === name);
		return same[index ? Number(index) - 1 : 0];
	}

	/**
	 * Put one of a part's labels `offset` away from where it would sit on its
	 * own. Called on every frame of a drag; `first` is the frame that starts it,
	 * which is the one that costs an undo step.
	 */
	moveLabel(id: string, slot: LabelSlot, offset: Point, first: boolean): void {
		if (this.refuse()) return;
		const instance = this.schematic.instances.find((i) => i.id === id);
		if (!instance) return;
		const was = instance.labels?.[slot];
		if (was && was.x === offset.x && was.y === offset.y) return;
		if (!was && offset.x === 0 && offset.y === 0) return;
		if (first) this.checkpoint();
		// A new object each time rather than a field written in place: a pasted
		// copy shares the one it was copied from until either of them moves.
		const labels = { ...instance.labels };
		if (offset.x === 0 && offset.y === 0) delete labels[slot];
		else labels[slot] = { x: offset.x, y: offset.y };
		if (Object.keys(labels).length === 0) delete instance.labels;
		else instance.labels = labels;
	}

	// -- groups -----------------------------------------------------------

	/** The group a part belongs to, if any. */
	groupOf(instanceId: string): PartGroup | undefined {
		return (this.schematic.groups ?? []).find((g) => g.members.includes(instanceId));
	}

	/**
	 * A selection widened to whole groups: for every part in it that belongs to
	 * a group, the rest of that group and the wires running between its members.
	 *
	 * This is what a click on a member selects. The wires come along so the
	 * highlight shows what will move and a rotation turns the arrangement,
	 * though a move would carry them regardless.
	 */
	withGroups(ids: readonly string[]): string[] {
		const out = new Set(ids);
		const members = new Set<string>();
		for (const id of ids) {
			const group = this.groupOf(id);
			if (!group) continue;
			for (const member of group.members) {
				out.add(member);
				members.add(member);
			}
		}
		if (members.size === 0) return [...out];

		const pins = new Set<string>();
		for (const instance of this.schematic.instances) {
			if (!members.has(instance.id)) continue;
			for (const pin of definitionFor(instance).pins) {
				const at = pinPosition(instance, pin);
				pins.add(pointKey(at.x, at.y));
			}
		}
		for (const wire of this.schematic.wires) {
			const [a, b] = [wire.points[0], wire.points[wire.points.length - 1]];
			if (pins.has(pointKey(a.x, a.y)) && pins.has(pointKey(b.x, b.y))) out.add(wire.id);
		}
		return [...out];
	}

	/** Select every part and jumper on the breadboard. */
	selectAll(): void {
		if (!this.onBoard) return;
		const breadboard = this.breadboard!;
		this.selection = [...breadboard.placements.map((p) => p.part), ...breadboard.jumpers.map((j) => j.id)];
	}

	/** Add to the selection, or take out of it, what was clicked: a part brings its group. */
	toggleSelected(id: string): void {
		const ids = this.withGroups([id]);
		const chosen = new Set(this.selection);
		const out = ids.every((each) => chosen.has(each));
		for (const each of ids) {
			if (out) chosen.delete(each);
			else chosen.add(each);
		}
		// A board is picked by itself, never among others.
		for (const board of this.breadboard?.boards ?? []) chosen.delete(board.id);
		this.selection = [...chosen];
	}

	/** Start picking several by touch, with what was held if it was something. */
	startSelecting(id?: string): void {
		this.selecting = true;
		if (id && !this.selection.includes(id)) this.toggleSelected(id);
	}

	/** Done picking: nothing is left selected. */
	stopSelecting(): void {
		this.selecting = false;
		this.selection = [];
	}

	/**
	 * Make the selected parts a group.
	 *
	 * A part already in another group leaves it — groups do not nest, so this
	 * is the only reading that keeps every part in at most one. A group left
	 * empty is dropped, and one left with a single part is kept: a group of one
	 * is odd but it is what was asked for, and it can still be named.
	 */
	groupSelection(): PartGroup | null {
		if (this.refuse()) return null;
		const parts = this.selectedInstances.map((i) => i.id);
		if (parts.length === 0 || this.dragging) return null;
		if (this.selectedGroup) return this.selectedGroup;

		const name = nextGroupName(this.schematic.groups ?? []);
		this.trace.record({ op: 'group', parts: this.selectedInstances.map((i) => i.name), name });
		this.checkpoint();
		this.forgetMembers(new Set(parts));
		const group: PartGroup = { id: freshId(), name, members: parts };
		this.schematic.groups = [...(this.schematic.groups ?? []), group];
		this.selection = this.withGroups(this.selection);
		return group;
	}

	/** Dissolve every group that has a selected part in it. The parts stay selected. */
	ungroupSelection(): void {
		if (this.refuse()) return;
		if (this.dragging) return;
		const parts = this.selectedInstances.map((i) => i.id);
		const doomed = new Set(parts.map((id) => this.groupOf(id)?.id).filter((id) => id !== undefined));
		if (doomed.size === 0) return;
		this.trace.record({ op: 'ungroup', parts: this.selectedInstances.map((i) => i.name) });
		this.checkpoint();
		this.schematic.groups = (this.schematic.groups ?? []).filter((g) => !doomed.has(g.id));
	}

	/** Rename a group. Returns why it was refused, or null on success. */
	renameGroup(id: string, name: string): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		const trimmed = name.trim();
		const group = (this.schematic.groups ?? []).find((g) => g.id === id);
		if (!group) return null;
		if (!trimmed) return later('A group needs a name.');
		const member = this.schematic.instances.find((i) => i.id === group.members[0]);
		if (member) this.trace.record({ op: 'regroup', part: member.name, name: trimmed });
		if (group.name === trimmed) return null;
		this.checkpoint();
		group.name = trimmed;
		return null;
	}

	/**
	 * A part dragged clear of its group has left it.
	 *
	 * Clear of the frame the group had when the drag began: a part whose box
	 * no longer touches it is out, and one nudged around inside it stays. The
	 * frame is the one from before rather than one measured from the parts
	 * that stayed put, because two parts side by side each sit outside a frame
	 * drawn around the other, and a nudge of one would have taken it out. A
	 * group moved whole keeps everyone: nothing was left to be clear of. This
	 * runs at the end of every move, inside the same history entry as the
	 * move, so undoing the drag puts the part back in.
	 */
	private leaveGroups(moved: ReadonlyMap<string, Point>): void {
		if (!this.schematic.groups?.length) return;
		const now = new Map(this.schematic.instances.map((i) => [i.id, i]));
		// Every part where it was when the drag began.
		const before = new Map(
			this.schematic.instances.map((i) => {
				const from = moved.get(i.id);
				return [i.id, from ? { ...i, x: from.x, y: from.y } : i];
			})
		);
		const leaving = new Set<string>();
		for (const group of this.schematic.groups) {
			if (group.members.every((id) => moved.has(id))) continue;
			const frame = groupFrame(group, before, this.narrow);
			if (!frame) continue;
			for (const id of group.members) {
				const instance = now.get(id);
				if (moved.has(id) && instance && outside(instance, frame)) leaving.add(id);
			}
		}
		if (leaving.size > 0) this.forgetMembers(leaving);
	}

	/** Take these parts out of whatever groups hold them, dropping groups left empty. */
	private forgetMembers(ids: ReadonlySet<string>): void {
		if (!this.schematic.groups?.length) return;
		this.schematic.groups = this.schematic.groups
			.map((g) => ({ ...g, members: g.members.filter((m) => !ids.has(m)) }))
			.filter((g) => g.members.length > 0);
	}

	// -- blocks -----------------------------------------------------------

	/** The block the selection is one placed copy of, if that is what it is. */
	selectedBlock = $derived.by((): { instance: Instance; block: BlockDef } | null => {
		if (this.selectedInstances.length !== 1) return null;
		const instance = this.selectedInstances[0];
		const block = blockOf(this.schematic, instance.kind);
		return block ? { instance, block } : null;
	});

	/**
	 * The block whose inside is on the canvas, when the drawing has been left
	 * for one. `null` on the drawing itself.
	 */
	inside = $state<BlockDef | null>(null);

	/** How many blocks deep the canvas is: 0 on the drawing, 1 inside a block, and so on. */
	depth = $state(0);

	/**
	 * Where the drawing went while a block's inside is being edited: the
	 * document, its history and what was selected, so leaving the block puts
	 * everything back. One entry per level, since a block can be entered from
	 * inside another.
	 */
	private outside: Array<{
		schematic: Schematic;
		selection: string[];
		probes: string[];
		past: HistoryEntry[];
		future: HistoryEntry[];
		historyBytes: number;
		editing: BlockDef;
		/** The drawing as it stood on the way in, to undo the whole visit back to. */
		entered: HistoryEntry;
		/**
		 * The levels under that drawing as they stood on the way in, so the
		 * visit's step can put back the ones leaving changed (`levels`).
		 */
		enteredLevels: string[];
	}> = [];

	/**
	 * The whole document as it stands, without writing anything back: the
	 * drawing at the bottom, and every block — the ones open for editing with
	 * the inside as it is being edited, not as it was on the way in.
	 *
	 * Inside a block the open level is only part of the document. A question
	 * about the document — is this block used anywhere, would placing it here
	 * put it inside itself — asked of the open level alone was answered for a
	 * fraction of it, and a definition placed on the drawing underneath was
	 * deleted as unused. Read, never written: it shares its parts with the
	 * levels it is made of.
	 */
	private get whole(): Schematic {
		if (this.outside.length === 0) return this.schematic;
		const live = new Map<string, Schematic>();
		this.outside.forEach((frame, k) => {
			live.set(frame.editing.id, this.outside[k + 1]?.schematic ?? this.schematic);
		});
		// The innermost level holds the newest list of definitions: anything
		// boxed up or imported on the way down is only there.
		const blocks = (this.schematic.blocks ?? []).map((block) => {
			const level = live.get(block.id);
			return level ? { ...block, instances: level.instances, wires: level.wires, groups: level.groups } : block;
		});
		return { ...this.outside[0].schematic, blocks, subcircuits: this.schematic.subcircuits };
	}

	/** The blocks open for editing, outermost first. */
	private get openBlocks(): string[] {
		return this.outside.map((frame) => frame.editing.id);
	}

	/**
	 * Whether placing block `id` here would put a block inside itself: it is
	 * one of the blocks open around this level, or is built out of one. Asked
	 * of the whole document, so a block placed inside another on the way down
	 * is seen, which its stored definition does not yet say. `among` adds
	 * definitions the document does not hold yet, for a paste from elsewhere.
	 */
	wouldContainItself(id: string, among: readonly BlockDef[] = []): boolean {
		const open = this.openBlocks;
		if (open.length === 0) return false;
		const whole = this.whole;
		const known = new Set((whole.blocks ?? []).map((b) => b.id));
		const lookup: Schematic = {
			...whole,
			blocks: [...(whole.blocks ?? []), ...among.filter((b) => !known.has(b.id))]
		};
		return open.some((inside) => contains(lookup, id, inside));
	}

	/** How many parts of `kind` there are outside the open level: on the levels under it, and inside every block. */
	private usesElsewhere(kind: string): number {
		const whole = this.whole;
		const placed = (instances: readonly Instance[]) => instances.filter((i) => i.kind === kind).length;
		// The innermost open block's live inside is the open level itself.
		const innermost = this.outside.at(-1)?.editing.id;
		let count = this.outside.length > 0 ? placed(whole.instances) : 0;
		for (const block of whole.blocks ?? []) {
			if (block.id === innermost) continue;
			count += placed(block.instances);
		}
		return count;
	}

	/**
	 * Box the selected parts up as a block.
	 *
	 * The parts and the wires between them leave the drawing for the
	 * definition, with a port planted for every net that reached in from
	 * outside; one part stands where they were, and every wire that reached
	 * in is re-attached to the pin on the box that its net became. A group is
	 * taken whole and gives the block its name; otherwise the block is
	 * `Block 1`, and can be renamed. The definition joins the palette, so a
	 * second copy is a click away.
	 */
	boxSelection(route: RouteBetween = this.router()): BlockDef | null {
		if (this.refuse()) return null;
		const members = this.selectedInstances;
		if (members.length === 0 || this.dragging) return null;
		const memberIds = new Set(members.map((i) => i.id));
		const plan = planBlock(this.schematic, memberIds);
		if (!plan) return null;

		// Taken before the name is chosen: choosing it can drop an unused block
		// of that name, and a refusal below has to put that back too.
		const was = this.snapshot();
		const wasJoined = flatConnectivity(this.schematic);
		this.checkpoint();
		const name = this.freeBlockName(
			this.selectedGroup?.name ?? nextBlockName(this.schematic.blocks ?? [])
		);
		this.trace.record({ op: 'box', parts: members.map((i) => i.name), name });

		const block: BlockDef = {
			id: freshId(),
			name,
			instances: plan.instances,
			wires: plan.wires
		};
		this.schematic.blocks = [...(this.schematic.blocks ?? []), block];
		registerBlocks(this.schematic);

		const kind = BLOCK_PREFIX + block.id;
		this.forgetMembers(memberIds);
		const staying = this.schematic.instances.filter((i) => !memberIds.has(i.id));
		const placed: Instance = {
			id: freshId(),
			kind,
			// Named among what stays: a block boxed up inside this one has taken
			// its name with it.
			name: nextName(staying, kind),
			x: plan.at.x,
			y: plan.at.y,
			rotation: 0,
			params: {}
		};
		this.schematic.instances = [...staying, placed];
		this.schematic.wires = this.schematic.wires.filter((w) => !plan.inside.has(w.id));

		const pinAt = new Map(
			definitionFor(placed).pins.map((pin) => [pin.name, pinPosition(placed, pin)] as const)
		);
		// One at a time, each routed around the ones already settled: routed
		// all against a page where the others were still in mid-air, the wires
		// to a column of pins came down the same column, each with a corner
		// on the last, and every input of the box was one net.
		const settling = new Set(plan.reattach.map(({ wire }) => wire.id));
		for (const { wire, end, port } of plan.reattach) {
			const target = pinAt.get(port);
			const live = this.schematic.wires.find((w) => w.id === wire.id);
			if (!target || !live) continue;
			const from = live.points;
			const last = from.length - 1;
			const start = end === 0 ? target : from[0];
			const finish = end === 0 ? from[last] : target;
			live.points = simplifyPath(route(start, finish, settling, from));
			settling.delete(wire.id);
		}

		// Boxing must not change what is joined to what: the box is the parts,
		// seen from outside. Checked rather than trusted, and undone rather
		// than warned about. The parts inside kept their ids under the box's.
		const prefix = `${placed.id}/`;
		const sameAs = (id: string) => (id === placed.id ? null : id.startsWith(prefix) ? id.slice(prefix.length) : id);
		const joined = joinedByBoxing(wasJoined, this.schematic, sameAs);
		if (this.refuseJoin(joined, was, later('Boxing these up'))) return null;
		if (this.refuseSplit(splitByBoxing(wasJoined, this.schematic, sameAs), was, later('Boxing these up'))) return null;
		this.tidyWires();
		this.selection = [placed.id];
		return block;
	}

	/**
	 * Put the drawing back as it was before an edit that would have joined
	 * `joined[0]` to `joined[1]`, at no cost in undo steps, and say so.
	 * Returns whether it did.
	 */
	private refuseJoin(joined: [string, string] | null, was: HistoryEntry, what: string): boolean {
		if (!joined) return false;
		this.schematic = adopt(JSON.parse(was.document) as Schematic);
		registerBlocks(this.schematic);
		this.withdrawCheckpoint(was);
		this.notice = later('{edit} would put {first} on the same net as {second}. Move them clear first.', { edit: what, first: joined[0], second: joined[1] });
		return true;
	}

	/**
	 * Put the drawing back as it was before an edit that would have parted
	 * `split[0]` from `split[1]`, which a name had joined, and say so.
	 */
	private refuseSplit(split: [string, string] | null, was: HistoryEntry, what: string): boolean {
		if (!split) return false;
		this.schematic = adopt(JSON.parse(was.document) as Schematic);
		registerBlocks(this.schematic);
		this.withdrawCheckpoint(was);
		this.notice = later("{edit} would part {first} from {second}: a label's name does not reach into a block. Wire them first.", { edit: what, first: split[0], second: split[1] });
		return true;
	}

	/**
	 * The pins that ports added inside the open block would put on something
	 * outside it on the way out, each with what it lands on.
	 *
	 * Each copy of the block gets the new pin when the block is left, and a
	 * wire outside that already ended where it lands would be joined to it
	 * with no word. Asked of the document as leaving every level would leave
	 * it, the copies' wires re-attached first. Only the innermost block: a
	 * port added further out is asked about when that block is left.
	 */
	private newPinLandings(): LandedPin[] {
		const frame = this.outside.at(-1);
		if (!frame) return [];
		const had = new Set(blockPorts(frame.editing).map((port) => port.instance));
		const fresh = blockPorts({ ...frame.editing, instances: this.schematic.instances, wires: this.schematic.wires })
			.filter((port) => !had.has(port.instance))
			.map((port) => port.name);
		if (fresh.length === 0) return [];
		const { level, definitions } = this.wholeDrawing();
		const added = new Map([[BLOCK_PREFIX + frame.editing.id, new Set(fresh)]]);
		return withKinds(definitions, () => landedPins(level.schematic, added));
	}

	/** The pins already landed on something: what an edit is not to blame for. */
	private landedNames(): Set<string> {
		return new Set(this.newPinLandings().map((landed) => landed.key));
	}

	/** A pin that landed on something since `before` was taken; or null. */
	private newlyLanded(before: ReadonlySet<string>): LandedPin | null {
		return this.newPinLandings().find((landed) => !before.has(landed.key)) ?? null;
	}

	/**
	 * The router for every edit that is not a drag: a key, a button in the
	 * inspector, a replayed step. A drag routes sixty times a second and keeps
	 * a frame deadline; a one-off edit has no frame to keep, and gets the whole
	 * cell budget. It was a drag's deadline running out on a long wire that
	 * used to hand a turned block an elbow through a row of pins.
	 */
	router(within: Schematic = this.schematic): RouteBetween {
		return (from, to, settling, prefer) =>
			routeWire(within, from, to, { grid: GRID, ignoreWires: settling, prefer });
	}

	/**
	 * Open a placed block back up into the parts it is made of.
	 *
	 * They come back where the box stood, in the arrangement they were boxed up
	 * in, turned with the box if it was turned; the wires on the box's pins
	 * are re-attached where the ports inside stood, which is where the inside
	 * wires reach; and they come back as a group under the block's name, so
	 * boxing them up again is one keystroke. The definition stays in the
	 * palette. Every selected block is opened.
	 */
	unboxSelection(route: RouteBetween = this.router()): void {
		if (this.refuse()) return;
		const boxes = this.selectedInstances.filter((i) => blockOf(this.schematic, i.kind));
		if (boxes.length === 0 || this.dragging) return;
		this.trace.record({ op: 'unbox', parts: boxes.map((i) => i.name) });
		const was = this.snapshot();
		const wasJoined = flatConnectivity(this.schematic);
		this.checkpoint();
		const opened: string[] = [];
		// Each part that comes out, by its new id, under the id it had inside
		// the box as the engine saw it.
		const wasCalled = new Map<string, string>();
		for (const placed of boxes) {
			const block = blockOf(this.schematic, placed.kind);
			if (!block) continue;
			opened.push(...this.open(placed, block, route, wasCalled));
		}
		// Opening a box must not change what is joined to what either.
		const sameAs = (id: string) => {
			for (const [now, before] of wasCalled) {
				if (id === now) return before;
				if (id.startsWith(`${now}/`)) return `${before}/${id.slice(now.length + 1)}`;
			}
			return id;
		};
		const joined = joinedByBoxing(wasJoined, this.schematic, sameAs);
		const what = boxes.length === 1 ? later('Opening the box up') : later('Opening the boxes up');
		if (this.refuseJoin(joined, was, what)) return;
		if (this.refuseSplit(splitByBoxing(wasJoined, this.schematic, sameAs), was, what)) return;
		this.tidyWires();
		this.selection = this.withGroups(opened);
	}

	private open(
		placed: Instance,
		block: BlockDef,
		route: RouteBetween,
		wasCalled: Map<string, string>
	): string[] {
		const turn = (p: Point): Point => {
			const r = transformPoint(p.x, p.y, placed.rotation, placed.mirrored);
			return { x: placed.x + r.x, y: placed.y + r.y };
		};
		// A part inside is placed the box's way and then its own: the box's flip
		// turns the part's own turn the other way round (`R(r)·F = F·R(-r)`), and
		// the two flips cancel when there are two.
		const alongWith = (inner: Instance): { rotation: Rotation; mirrored: boolean } => {
			const turned = placed.mirrored ? placed.rotation - inner.rotation : placed.rotation + inner.rotation;
			return {
				rotation: (((turned % 360) + 360) % 360) as Rotation,
				mirrored: (placed.mirrored === true) !== (inner.mirrored === true)
			};
		};
		const fresh = new Map<string, Instance>();
		const existing = this.schematic.instances.filter((i) => i.id !== placed.id);
		for (const inner of block.instances) {
			// The ports are the box's terminals, and the box is going.
			if (inner.kind === 'port') continue;
			const at = turn(inner);
			const copy: Instance = {
				...inner,
				id: freshId(),
				// Its own name back if nothing has taken it since, which after
				// boxing up and opening again is the usual case.
				name: existing.some((i) => i.name === inner.name)
					? nextName(existing, inner.kind)
					: inner.name,
				x: at.x,
				y: at.y,
				rotation: alongWith(inner).rotation,
				params: { ...inner.params }
			};
			if (alongWith(inner).mirrored) copy.mirrored = true;
			else delete copy.mirrored;
			existing.push(copy);
			fresh.set(inner.id, copy);
			wasCalled.set(copy.id, `${placed.id}/${inner.id}`);
		}
		// A controlled source inside reads the source inside, under whatever
		// name that one came out with.
		const outNames = new Map<string, string>();
		for (const inner of block.instances) {
			const copy = fresh.get(inner.id);
			if (copy) outNames.set(inner.name, copy.name);
		}
		followRenames(fresh.values(), outNames);
		const wires: Wire[] = block.wires.map((w) => ({ id: freshId(), points: w.points.map(turn) }));

		// Where each pin of the box was, and where the port it stood for was.
		const outerPins = definitionFor(placed).pins;
		const moved = new Map<string, Point>();
		for (const port of blockPorts(block)) {
			const outerPin = outerPins.find((p) => p.name === port.name);
			const inner = block.instances.find((i) => i.id === port.instance);
			if (!outerPin || !inner) continue;
			const was = pinPosition(placed, outerPin);
			moved.set(pointKey(was.x, was.y), turn(inner));
		}

		// While the parts were boxed up, the wires round the box were drawn
		// across the space they come back to, and a pin coming down on one
		// of those would join it. Those wires are routed again, between the
		// ends they have, with the parts back in their way.
		const landing = [...fresh.values()].flatMap((copy) =>
			definitionFor(copy).pins.map((pin) => pinPosition(copy, pin))
		);
		const under = new Set(
			this.schematic.wires
				.filter((w) =>
					wireSegments(w).some((s) => landing.some((p) => liesWithin(p.x, p.y, s.a, s.b)))
				)
				.map((w) => w.id)
		);

		this.schematic.instances = [...existing];
		this.schematic.wires = [...this.schematic.wires, ...wires];
		// The inside wires come back as they were drawn. One of them can end
		// exactly where a pin of the box stood — the box sat where the parts
		// were — and that is not a wire that was plugged into the box.
		const inside = new Set(wires.map((w) => w.id));
		this.rewire(moved, route, this.schematic, { also: under, keep: inside });

		// Back as one group under the block's name, so boxing them up again
		// is one keystroke. Groups drawn inside the block are not kept apart:
		// a group holds parts and never groups, and the block's is the one
		// that says what these parts were.
		const members = [...fresh.values()].map((i) => i.id);
		this.schematic.groups = [
			...(this.schematic.groups ?? []),
			{ id: freshId(), name: block.name, members }
		];
		return members;
	}

	/**
	 * Every wire with an end at one of `moved`'s keys is re-routed to the
	 * point that key maps to, keeping its shape where it can. How a pin that
	 * moved keeps what was plugged into it. The wires in `also` are re-routed
	 * between the ends they have, for when what moved is under them; the
	 * wires in `keep` are never re-routed, whatever their ends sit on.
	 */
	private rewire(
		moved: ReadonlyMap<string, Point>,
		route: RouteBetween,
		within: Schematic = this.schematic,
		options: { also?: ReadonlySet<string>; keep?: ReadonlySet<string> } = {}
	): void {
		rerouteMoved(within, moved, route, options);
	}

	/**
	 * Leave the drawing for the inside of a block, to edit it there.
	 *
	 * The inside becomes the document on the canvas — its parts, wires and
	 * ports, editable like any drawing, with the palette to add to it — and
	 * the drawing waits, history and all, until `leaveBlock`. The block's
	 * definitions come along, so a block can be placed inside another; not
	 * this one or anything built from it, which the palette keeps out of
	 * reach.
	 */
	enterBlock(id: string): void {
		const block = (this.schematic.blocks ?? []).find((b) => b.id === id);
		if (!block) return;
		this.trace.record({ op: 'enter', name: block.name });
		this.descend(block);
	}

	private descend(block: BlockDef): void {
		this.discardRun();
		const enteredLevels = this.levelDocs();
		this.outside.push({
			schematic: this.schematic,
			selection: this.selection,
			probes: this.probes,
			past: this.past,
			future: this.future,
			historyBytes: this.historyBytes,
			editing: block,
			entered: this.snapshot(),
			enteredLevels
		});
		this.past = [];
		this.future = [];
		this.historyBytes = 0;
		// A copy, so that undo inside the block never reaches into the
		// definition: what is edited here is written back on the way out.
		const inside = structuredClone($state.snapshot(interior(block, this.schematic))) as Schematic;
		inside.blocks = this.schematic.blocks;
		inside.subcircuits = this.schematic.subcircuits;
		this.schematic = inside;
		this.selection = [];
		this.probes = [];
		this.inside = block;
		this.depth = this.outside.length;
		this.error = null;
		this.notice = null;
	}

	/**
	 * Back to the drawing, taking the edited inside with it.
	 *
	 * Every placed copy of the block changes with the definition. Its pins may
	 * have moved — a port renamed, added or taken away — so each copy's wires
	 * are re-attached to where its pins are now; a pin that is gone leaves
	 * its wire hanging, which is the truth of it.
	 */
	leaveBlock(): void {
		if (this.outside.length === 0) return;
		this.trace.record({ op: 'leave' });
		this.discardRun();
		// Placing a port is refused where its pin would land on something, but
		// moving one inside, or turning it round, can still put its pin there.
		// Leaving is never refused: what landed is said instead.
		const landed = this.newPinLandings()[0];
		this.ascend();
		if (landed) this.notice = later('{first} landed on {second} and is on its net now. Check the wiring there.', { first: landed.pin, second: landed.on });
	}

	/** Write the open level back into the one under it and go there: `leaveBlock` without the bookkeeping of a step taken. */
	private ascend(): void {
		const frame = this.outside.pop();
		if (!frame) return;
		const back = writeBack(this.plainFrame(frame), $state.snapshot(this.schematic) as Schematic, freshId);
		// Copies on the levels further down are drawn from the same catalog, so
		// their wires follow the pins too, before the catalog moves them.
		const edited = (back.schematic.blocks ?? []).find((b) => b.id === frame.editing.id);
		if (edited) {
			for (const below of this.outside) {
				reattachCopies(below.schematic, edited.id, frame.editing, edited, back.definitions, freshId);
				below.probes = followPorts(below.probes, below.schematic, edited.id, frame.editing, edited);
			}
		}
		// The editor's own drawing is the one written back, so the catalog
		// follows it: the copies of the block are drawn with their new pins.
		for (const def of back.definitions) registerKind(def);
		this.schematic = back.schematic;

		this.past = frame.past;
		this.future = frame.future;
		this.historyBytes = frame.historyBytes;
		// Everything done inside is one step on the drawing's history. Written
		// back without one, the edits could not be undone once outside, and the
		// next undo reached past them to whatever came before — taking the
		// edits with it as part of an unrelated step. The levels further down
		// that the visit changed are part of the same step: the copies there
		// whose wires leaving re-attached, and anything the inspector reached
		// from inside.
		this.probes = back.probes;
		const below = this.noteLevels(frame.entered, frame.enteredLevels);
		if (below || !sameState(frame.entered, this.snapshot())) {
			this.remember(frame.entered);
		}
		this.selection = this.stillPresent(frame.selection);
		// The block still open around this level is its definition in the drawing
		// just written back, not the one from before: a rename from here on has to
		// reach what the editor says it is inside.
		const around = this.outside.at(-1);
		if (around) {
			around.editing = (this.schematic.blocks ?? []).find((b) => b.id === around.editing.id) ?? around.editing;
		}
		this.inside = around?.editing ?? null;
		this.depth = this.outside.length;
		this.error = null;
		this.notice = null;
	}

	/** Every level left behind, for a load that replaces the whole document. */
	private leaveEverything(): void {
		this.outside = [];
		this.inside = null;
		this.depth = 0;
	}

	/** Rename a block. Returns why it was refused, or null on success. */
	renameBlock(id: string, name: string): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		const trimmed = name.trim();
		const block = (this.schematic.blocks ?? []).find((b) => b.id === id);
		if (!block) return null;
		if (!trimmed) return later('A block needs a name.');
		if (block.name === trimmed) return null;
		if ((this.schematic.blocks ?? []).some((b) => b.id !== id && b.name === trimmed)) {
			return later('A block called {name} already exists.', { name: trimmed });
		}
		this.trace.record({ op: 'reblock', from: block.name, to: trimmed });
		this.checkpoint();
		// The box is as wide as its name, so the pins can step outward.
		this.reshapeBlock(id, () => {
			block.name = trimmed;
		});
		return null;
	}

	/**
	 * Make one placed copy of a block a block of its own, so it can be renamed
	 * and edited without the other copies following.
	 *
	 * A box placed from the palette twice is the same block twice, the way
	 * two 7400s are the same chip. A copy pasted is not (`paste`), but a
	 * block placed twice from the palette can still be wanted apart later.
	 * The definition is copied under the next free name after this one, and
	 * only this box is pointed at it. Returns the new block, or null when the
	 * box is the only copy there is and is already its own.
	 */
	detachBlock(instanceId: string): BlockDef | null {
		if (this.refuse()) return null;
		const instance = this.schematic.instances.find((i) => i.id === instanceId);
		const block = instance ? blockOf(this.schematic, instance.kind) : null;
		if (!instance || !block) return null;
		if (this.copiesOf(block.id) < 2) return null;
		this.trace.record({ op: 'detach', part: instance.name });
		this.checkpoint();
		const own = this.ownBlock(block);
		// The name is part of the box's width, so the pins can step outward.
		this.reshape([instance], () => {
			instance.kind = BLOCK_PREFIX + own.id;
		});
		return own;
	}

	/**
	 * A block of its own made from `block`: the same inside under the next
	 * free name after it, added to the drawing's definitions. Blocks inside
	 * it are still the ones they were — a stage inside two different counters
	 * is one stage.
	 */
	private ownBlock(block: BlockDef): BlockDef {
		const own: BlockDef = {
			id: freshId(),
			name: this.freeBlockName(`${block.name} 2`),
			instances: block.instances.map((i) => ({ ...i, params: { ...i.params } })),
			wires: block.wires.map((w) => ({ id: w.id, points: w.points.map((p) => ({ x: p.x, y: p.y })) })),
			...(block.groups ? { groups: block.groups.map((g) => ({ ...g, members: [...g.members] })) } : {})
		};
		this.schematic.blocks = [...(this.schematic.blocks ?? []), own];
		registerBlocks(this.schematic);
		return own;
	}

	/**
	 * How many times a block is placed: on this level, on the levels under it,
	 * and inside every other block of the document.
	 */
	copiesOf(id: string): number {
		const kind = BLOCK_PREFIX + id;
		return this.schematic.instances.filter((i) => i.kind === kind).length + this.usesElsewhere(kind);
	}

	/**
	 * Apply a change to a block's definition that can move the pins on its
	 * placed copies — a longer name, a longer port name — and take their wires
	 * along. Where each pin was is noted first; `rename` maps a pin's name
	 * afterwards to its name before, for a change that is the name itself.
	 */
	private reshapeBlock(
		id: string,
		change: () => void,
		rename: (after: string) => string = (name) => name
	): void {
		const kind = BLOCK_PREFIX + id;
		// The copies inside the other blocks of the document move their pins as
		// well, and their wires are as much the circuit as this level's. Not the
		// blocks open around this level: what is stored for those is the inside
		// as it was on the way in, and leaving writes the open level over it.
		const open = new Set(this.openBlocks);
		const inside = (this.schematic.blocks ?? []).filter(
			(block) => !open.has(block.id) && block.instances.some((i) => i.kind === kind)
		);
		// So are the copies on the levels under this one, the drawing at the
		// bottom included: the catalog draws them with the new pins at once,
		// and they are the same step as this level's, undone with it.
		const before = this.levelDocs();
		this.reshape(
			this.schematic.instances.filter((i) => i.kind === kind),
			change,
			rename,
			inside,
			this.outside.map((frame) => frame.schematic)
		);
		const step = this.past.at(-1);
		if (step) this.noteLevels(step, before);
	}

	/**
	 * `reshapeBlock` for the given boxes, which may be about to become another
	 * block's. In each block of `inside`, every box of the same kind as one of
	 * `copies` is followed too, with the wires inside that block, and likewise
	 * on each drawing of `below` — the levels under the open one.
	 */
	private reshape(
		copies: Instance[],
		change: () => void,
		rename: (after: string) => string = (name) => name,
		inside: readonly BlockDef[] = [],
		below: readonly Schematic[] = []
	): void {
		const kinds = new Set(copies.map((c) => c.kind));
		const drawings = [
			{ drawing: this.schematic, copies, block: null as BlockDef | null, level: null as Schematic | null },
			...inside.map((block) => {
				const drawing = interior(block, this.schematic);
				return { drawing, copies: block.instances.filter((i) => kinds.has(i.kind)), block, level: null };
			}),
			...below.map((level) => ({
				drawing: level,
				copies: level.instances.filter((i) => kinds.has(i.kind)),
				block: null,
				level
			}))
		];
		const before = new Map<string, Point>();
		for (const { copies } of drawings) {
			for (const placed of copies) {
				for (const pin of definitionFor(placed).pins) {
					before.set(`${placed.id}:${pin.name}`, pinPosition(placed, pin));
				}
			}
		}
		change();
		registerBlocks(this.schematic);
		for (const { drawing, copies, block, level } of drawings) {
			const moved = new Map<string, Point>();
			for (const placed of copies) {
				for (const pin of definitionFor(placed).pins) {
					const was = before.get(`${placed.id}:${rename(pin.name)}`);
					const now = pinPosition(placed, pin);
					if (was && (was.x !== now.x || was.y !== now.y)) moved.set(pointKey(was.x, was.y), now);
				}
			}
			if (moved.size === 0) continue;
			this.rewire(moved, this.router(drawing), drawing);
			if (block) block.wires = tidiedWires(drawing, freshId);
			else if (level) level.wires = tidiedWires(level, freshId);
			else this.tidyWires();
		}
	}

	/**
	 * Rename one terminal of a block: the port inside it. Every placed copy
	 * follows, since the pin is the port. Returns why it was refused, or null
	 * on success.
	 */
	renamePort(id: string, port: string, name: string): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		const trimmed = name.trim();
		const block = (this.schematic.blocks ?? []).find((b) => b.id === id);
		const entry = block?.instances.find((i) => i.kind === 'port' && i.name === port);
		if (!block || !entry) return null;
		if (!trimmed) return later('A port needs a name.');
		if (/\s/.test(trimmed)) return later('A port name cannot have spaces in it.');
		if (trimmed.length > BLOCK_PORT_WIDTH) return PORT_TOO_LONG;
		if (entry.name === trimmed) return null;
		if (block.instances.some((i) => i.name === trimmed)) {
			return later('{block} already has a port or part called {name}.', { block: block.name, name: trimmed });
		}
		this.trace.record({ op: 'port', block: block.name, from: port, to: trimmed });
		this.checkpoint();
		const before = this.levelDocs();
		const kind = BLOCK_PREFIX + id;
		// The box is as wide as its longest names, so a longer name can push
		// every pin a step outward.
		this.reshapeBlock(
			id,
			() => {
				entry.name = trimmed;
			},
			(name) => (name === trimmed ? port : name)
		);
		// A probe on the pin is a probe on the port, and follows the name — on
		// this level and on every level under it, where the copies placed there
		// are watched as well.
		const follow = (probes: string[], drawing: Schematic) =>
			probes.map((handle) => {
				const owner = drawing.instances.find((i) => handle === probePin(i.id, port));
				return owner && owner.kind === kind ? probePin(owner.id, trimmed) : handle;
			});
		this.probes = follow(this.probes, this.schematic);
		for (const frame of this.outside) frame.probes = follow(frame.probes, frame.schematic);
		// The probes that followed underneath are the same step as the wires.
		const step = this.past.at(-1);
		if (step) this.noteLevels(step, before);
		return null;
	}

	/**
	 * Move one terminal of a block a step up or down its side of the box.
	 *
	 * The box reads its order off where the ports sit inside, so the first
	 * move writes that order onto every port and then swaps the two; from
	 * then on the order is the ports' own. Every placed copy follows, with its
	 * wires. Nothing happens at the top or bottom of the column.
	 */
	movePort(id: string, port: string, by: 'up' | 'down'): void {
		if (this.refuse()) return;
		const block = (this.schematic.blocks ?? []).find((b) => b.id === id);
		if (!block) return;
		const ports = blockPorts(block);
		const here = ports.find((p) => p.name === port);
		if (!here) return;
		const column = ports.filter((p) => p.side === here.side);
		const at = column.indexOf(here);
		const to = at + (by === 'up' ? -1 : 1);
		if (to < 0 || to >= column.length) return;
		this.trace.record({ op: 'portmove', block: block.name, port, by });
		this.checkpoint();
		const inside = (instance: string) => block.instances.find((i) => i.id === instance)!;
		this.reshapeBlock(id, () => {
			ports.forEach((p, n) => {
				inside(p.instance).params.order = n;
			});
			const a = inside(column[at].instance);
			const b = inside(column[to].instance);
			[a.params.order, b.params.order] = [b.params.order, a.params.order];
		});
	}

	/**
	 * Put one terminal of a block on the left or the right of the box. That
	 * is the port's flow — an input is on the left — so the port inside turns
	 * to match. Every placed copy follows, with its wires.
	 */
	setPortSide(id: string, port: string, side: 'left' | 'right'): void {
		if (this.refuse()) return;
		const block = (this.schematic.blocks ?? []).find((b) => b.id === id);
		const entry = block?.instances.find((i) => i.kind === 'port' && i.name === port);
		if (!block || !entry) return;
		const flow = side === 'left' ? 'in' : 'out';
		if (portFlow(entry) === flow) return;
		this.trace.record({ op: 'portside', block: block.name, port, side });
		this.checkpoint();
		this.reshapeBlock(id, () => {
			entry.params.flow = flow;
		});
	}

	/**
	 * Forget a block, and delete anything placed from it. Refused while another
	 * block is built out of it: that one would be left with a hole in it.
	 */
	removeBlock(id: string): boolean {
		if (this.refuse()) return false;
		const kind = BLOCK_PREFIX + id;
		const block = (this.schematic.blocks ?? []).find((b) => b.id === id);
		if (!block) return false;
		// Asked of the whole document. Inside a block, the drawing underneath and
		// the other blocks are not on this level, and deleting a definition one of
		// them still places left a box that nothing could build — a link that
		// would not open and a file that would not load.
		if (this.openBlocks.includes(id)) {
			this.notice = later('Cannot delete {block}: it is open for editing.', { block: block.name });
			return false;
		}
		if (this.usesElsewhere(kind) > 0) {
			const why =
				this.outside.length > 0 && this.whole.instances.some((i) => i.kind === kind)
					? later('it is in the circuit outside this block')
					: later('another block uses it');
			this.notice = later('Cannot delete {block}: {reason}.', { block: block.name, reason: why });
			return false;
		}
		this.trace.record({ op: 'unblock', name: block.name });
		this.checkpoint();
		this.schematic.instances = this.schematic.instances.filter((i) => i.kind !== kind);
		this.schematic.blocks = (this.schematic.blocks ?? []).filter((b) => b.id !== id);
		this.selection = this.stillPresent(this.selection);
		this.tidyWires();
		return true;
	}

	/**
	 * A name for a new block. The one asked for if it is free — or if the block
	 * that has it is placed nowhere, in which case that one is dropped: boxing
	 * a group up again after opening it is an edit, not a second block. Taken
	 * and in use, the new one is numbered after it.
	 */
	private freeBlockName(wanted: string): string {
		const blocks = this.schematic.blocks ?? [];
		const holder = blocks.find((b) => b.name === wanted);
		if (!holder) return wanted;
		// In use anywhere in the document, not only on this level: inside a
		// block, a same-named block placed on the drawing underneath is in use.
		const kind = BLOCK_PREFIX + holder.id;
		const placed = this.schematic.instances.some((i) => i.kind === kind) || this.usesElsewhere(kind) > 0;
		if (!placed && !this.openBlocks.includes(holder.id)) {
			this.schematic.blocks = blocks.filter((b) => b.id !== holder.id);
			return wanted;
		}
		const taken = new Set(blocks.map((b) => b.name));
		for (let n = 2; ; n++) {
			const name = `${wanted} ${n}`;
			if (!taken.has(name)) return name;
		}
	}

	clear(): void {
		if (this.dragging || this.opening) return;
		this.trace.record({ op: 'clear' });
		this.checkpoint(true);
		// Imported parts survive clearing the drawing. They are a library rather
		// than part of the circuit, and having to paste the op-amp again because
		// you started a new sketch with it would make importing one not worth doing.
		this.schematic = {
			instances: [],
			wires: [],
			subcircuits: this.schematic.subcircuits,
			blocks: this.schematic.blocks
		};
		// The board is the document's own drawing's: clearing a block's inside leaves it.
		if (this.depth === 0) this.breadboard = this.kept = null;
		this.selection = [];
		this.probes = [];
		// An empty sheet has nothing to keep in step with: an edit after this
		// waits for Run, as on a sheet that was never run, rather than trying to
		// simulate nothing and putting up an error nobody asked for.
		this.live = false;
		// Like every other path that replaces the whole drawing. Clearing `result`
		// alone left the sweep going: the engine's `Simulation` was never freed, the
		// transport still said it was playing, and the next frame put the samples
		// straight back on the screen — a live overlay of a circuit that no longer
		// existed, on an empty sheet.
		this.discardRun();
	}

	/**
	 * Take a SPICE file and turn every `.subckt` in it into a part.
	 *
	 * Returns what was added, or why nothing was. The whole file is kept against
	 * each definition it produced: a `.subckt` names its transistors and the
	 * `.model` cards that give those names meaning live elsewhere in the same
	 * file, so splitting them would leave a part referring to something that no
	 * longer exists.
	 */
	importSubcircuits(source: string): { added: string[]; ids: string[]; error?: string } {
		const found = parseSubcircuits(source);
		if (found.length === 0) {
			return { added: [], ids: [], error: later('No .subckt definition found.') };
		}

		const existing = this.schematic.subcircuits ?? [];
		const added: SubcircuitDef[] = [];
		for (const sub of found) {
			if (sub.ports.length === 0) continue;
			// Two terminals with one name would collide the moment anything asked
			// which net a pin is on: both would answer with whichever was wired last,
			// and the circuit would be quietly wrong rather than refused.
			const seen = new Set(sub.ports);
			if (seen.size !== sub.ports.length) {
				return { added: [], ids: [], error: later('{part} names the same terminal twice.', { part: sub.name }) };
			}
			// Re-importing under the same name replaces the definition rather than
			// adding a second part with an identical label, so a corrected file can
			// be pasted over the one it corrects and the parts already placed pick
			// up the change. The same name twice in one file is the later one.
			const same = (s: SubcircuitDef) => s.name === sub.name;
			const earlier = added.findIndex(same);
			if (earlier >= 0) added.splice(earlier, 1);
			const id = existing.find(same)?.id ?? this.freeSubcircuitId(sub.name, existing, added);
			added.push({ id, name: sub.name, ports: sub.ports, source });
		}
		if (added.length === 0) {
			return { added: [], ids: [], error: later('That definition has no terminals.') };
		}

		// In a run a new part does no harm, but another definition would change what runs.
		if (added.some(({ id }) => existing.some((s) => s.id === id)) && this.refuse()) {
			return { added: [], ids: [], error: later('Running. Stop to edit.') };
		}

		// A definition with other terminals has other legs: what is on the board from it is plugged in again.
		const earlier = $state.snapshot(existing) as SubcircuitDef[];
		registerSubcircuits({ ...this.schematic, subcircuits: added });
		let board: Breadboard | null = null;
		for (const part of this.breadboard ? this.schematic.instances : []) {
			if (!added.some(({ id }) => part.kind === SUBCIRCUIT_PREFIX + id)) continue;
			const next: Breadboard | string | null = this.replugged(part, board ?? this.breadboard);
			if (typeof next === 'string') {
				registerSubcircuits({ ...this.schematic, subcircuits: earlier });
				return { added: [], ids: [], error: next };
			}
			board = next ?? board;
		}

		this.checkpoint();
		const kept = existing.filter((s) => !added.some((a) => a.id === s.id));
		this.schematic.subcircuits = [...kept, ...added];
		registerSubcircuits(this.schematic);
		if (board) this.breadboard = board;
		this.trace.record({ op: 'import', source });
		return { added: added.map((s) => s.name), ids: added.map((s) => s.id) };
	}

	/**
	 * An id for a newly imported part, from its name, that no other part has.
	 *
	 * Names that differ only in case or punctuation — `OP_AMP` and `op-amp` —
	 * come down to the same id, and two parts under one id were one part in the
	 * catalog and a crash in the palette, which keys its list by it.
	 */
	private freeSubcircuitId(
		name: string,
		...taken: ReadonlyArray<readonly SubcircuitDef[]>
	): string {
		const used = new Set(taken.flatMap((list) => list.map((s) => s.id)));
		const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
		if (!used.has(base)) return base;
		for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
	}

	/** Forget an imported part, and delete anything placed from it. */
	removeSubcircuit(id: string): boolean {
		if (this.refuse()) return false;
		const kind = SUBCIRCUIT_PREFIX + id;
		const sub = (this.schematic.subcircuits ?? []).find((s) => s.id === id);
		if (!sub) return false;
		// Refused while anything outside this level places it, as a block is: the
		// copies inside a block, or on the drawing underneath, would be left
		// pointing at a definition that is gone.
		if (this.usesElsewhere(kind) > 0) {
			const why =
				this.outside.length > 0 && this.whole.instances.some((i) => i.kind === kind)
					? later('it is in the circuit outside this block')
					: later('a block uses it');
			this.notice = later('Cannot delete {part}: {reason}.', { part: sub.name, reason: why });
			return false;
		}
		this.trace.record({ op: 'unimport', name: sub.name });
		this.checkpoint();
		this.schematic.instances = this.schematic.instances.filter((i) => i.kind !== kind);
		this.schematic.subcircuits = (this.schematic.subcircuits ?? []).filter((s) => s.id !== id);
		this.selection = this.stillPresent(this.selection);
		this.tidyWires();
		return true;
	}

	// -- clipboard --------------------------------------------------------

	/** Copy the selection. Returns false when there was nothing to copy. */
	copySelection(): boolean {
		if (this.selection.length === 0) return false;
		const board = this.onBoard ? this.boardCopy() : null;
		const chosen = board?.chosen ?? new Set(this.selection);
		// A jumper into a socket of a board that stays is selected and cannot be
		// carried: copying nothing would empty the clipboard and write down a
		// copy that replays as none.
		const uncarried = board && !board.group.jumpers.length && !this.schematic.instances.some((i) => chosen.has(i.id));
		if (chosen.size === 0 || uncarried) return false;

		this.clipboard = {
			...(board ? { board: board.group } : {}),
			instances: this.schematic.instances
				.filter((i) => chosen.has(i.id))
				.map((i) => structuredClone($state.snapshot(i)) as Instance),
			wires: this.schematic.wires
				.filter((w) => chosen.has(w.id))
				.map((w) => structuredClone($state.snapshot(w)) as Wire),
			// A group travels only whole: half a group pasted is just parts.
			groups: (this.schematic.groups ?? [])
				.filter((g) => g.members.every((m) => chosen.has(m)))
				.map((g) => structuredClone($state.snapshot(g)) as PartGroup),
			// What a copied block or imported part is made of, in case it is pasted
			// into a drawing that has never seen it. Every definition travels — a
			// block inside the copied one needs its own along too — and the paste
			// takes only the ones the pasted parts reach.
			blocks: (this.whole.blocks ?? []).map((b) => structuredClone($state.snapshot(b)) as BlockDef),
			subcircuits: (this.schematic.subcircuits ?? []).map(
				(s) => structuredClone($state.snapshot(s)) as SubcircuitDef
			)
		};
		// In the middle of a drag the wires are where the trace never says they
		// were, and may never be: a paste then writes down what is held instead.
		this.copied = this.dragging ? null : { op: 'copy', ...(board?.refs ?? this.selectionRef()) };
		if (this.copied) this.trace.record(this.copied);
		return true;
	}

	/**
	 * What a copy on the breadboard takes: the parts selected, the jumpers
	 * picked or running between them, and where they all lie. A board selected
	 * by itself stands for what is on it.
	 */
	private boardCopy(): { chosen: Set<string>; group: Group; refs: { parts: string[]; wires: string[]; jumpers: JumperRef[] } } {
		const breadboard = keptBreadboard(this.schematic, this.breadboard!);
		const chosen = new Set(this.selectedBoard ? onBoardOf(breadboard, this.selectedBoard.board.id) : this.selection);
		const parts = this.schematic.instances.filter((i) => chosen.has(i.id));
		const ids = new Set(parts.map((part) => part.id));
		// A jumper into the socket of a board that stays has nowhere to go.
		const jumpers = carriedJumpers(breadboard, ids, chosen).filter((jumper) =>
			[jumper.from, jumper.to].every((end) => !('on' in end) || ids.has(end.on) || breadboard.boards.some((b) => b.id === end.on))
		);
		for (const jumper of jumpers) chosen.add(jumper.id);
		return {
			chosen,
			group: structuredClone($state.snapshot(holdGroup(layTable(this.schematic, breadboard), breadboard, ids, jumpers))) as Group,
			refs: { parts: parts.map((part) => part.name), wires: [], jumpers: jumpers.map((jumper) => this.jumperRef(jumper)) }
		};
	}

	/** Copy the selection and take it away: on a breadboard, the jumpers that were copied with it too. */
	cutSelection(): boolean {
		if (this.dragging || this.refuse()) return false;
		const copied = this.copySelection();
		// A jumper that cannot be copied is still cut.
		if (!copied && !(this.onBoard && !this.selectedBoard && this.selection.length > 0)) return false;
		const carried = copied ? (this.clipboard?.board?.jumpers ?? []) : [];
		if (this.onBoard && !this.selectedBoard) this.selection = [...new Set([...this.selection, ...carried.map((j) => j.id)])];
		this.deleteSelection();
		return true;
	}

	/**
	 * Write a paste down, after what it pastes: the clipboard outlives the
	 * drawing it was filled from, and the trace starts again with each one.
	 */
	private recordPaste(at?: Point): void {
		if (!this.copied || !this.trace.has(this.copied)) {
			this.copied = { op: 'clipboard', holds: JSON.stringify(this.clipboardNeeded()) };
			this.trace.record(this.copied);
		}
		this.trace.record(at ? { op: 'paste', at: { x: snap(at.x), y: snap(at.y) } } : { op: 'paste' });
	}

	/**
	 * The clipboard with only the definitions its parts are made of. It holds
	 * every one in the drawing it was filled from, and a trace is something
	 * people send.
	 */
	private clipboardNeeded(): typeof this.clipboard {
		const held = this.clipboard;
		if (!held) return null;
		const reached = reachedDefinitions(
			held.instances.map((i) => i.kind),
			{ instances: [], wires: [], blocks: held.blocks }
		);
		return {
			...held,
			blocks: held.blocks?.filter((b) => reached.blocks.has(b.id)),
			subcircuits: held.subcircuits?.filter((s) => reached.subcircuits.has(s.id))
		};
	}

	get hasClipboard(): boolean {
		return this.clipboard !== null;
	}

	/**
	 * Paste the clipboard. With `at`, the copied group's top-left corner lands
	 * there; without, it is nudged clear of the original so the two do not sit
	 * exactly on top of each other and look like one.
	 *
	 * A pasted box is a block of its own. Pasting a box used to put down a
	 * second copy of the same block, which is what a copy is for — until it
	 * is copied to be turned into something else: a "Second Hand" duplicated
	 * to draw the minute hand from was renamed, and the second hand was
	 * renamed with it. A box whose definition is already placed here gets one
	 * of its own; the palette is where a block is placed twice on purpose.
	 */
	paste(at?: { x: number; y: number }): void {
		if (this.refuse()) return;
		if (!this.clipboard || this.dragging) return;
		const clipboard = this.clipboard;
		const { instances, wires } = clipboard;
		if (this.onBoard) {
			this.pasteOnBoard(at);
			return;
		}
		if (clipboard.board) {
			this.notice = later('Parts copied from a breadboard have no wires. Paste them on a breadboard.');
			return;
		}
		if (instances.length === 0 && wires.length === 0) return;

		// What the pasted parts are made of, and only that: every definition
		// travels on the clipboard, and adding all of them put blocks in the
		// palette that nothing pasted had anything to do with.
		const whole = this.whole;
		const lookup: Schematic = {
			instances: [],
			wires: [],
			blocks: [...(whole.blocks ?? []), ...(clipboard.blocks ?? [])]
		};
		const reached = reachedDefinitions(
			instances.map((i) => i.kind),
			lookup
		);
		// A box pasted into a block it is, or into one it is built out of, would
		// contain itself.
		for (const id of reached.blocks) {
			if (!this.wouldContainItself(id, clipboard.blocks ?? [])) continue;
			const name = lookup.blocks?.find((b) => b.id === id)?.name ?? later('a block in it');
			this.notice = later('Cannot paste here: {name} would be inside itself.', { name });
			return;
		}

		const xs = [...instances.map((i) => i.x), ...wires.flatMap((w) => w.points.map((p) => p.x))];
		const ys = [...instances.map((i) => i.y), ...wires.flatMap((w) => w.points.map((p) => p.y))];
		const minX = Math.min(...xs);
		const minY = Math.min(...ys);
		// Without a place to land, the paste is nudged clear of the original — and
		// further, a step at a time, while where it would land joins it to
		// something. A paste at the cursor lands there or not at all.
		const offsets = at
			? [{ dx: snap(at.x) - snap(minX), dy: snap(at.y) - snap(minY) }]
			: Array.from({ length: PASTE_TRIES }, (_, n) => ({
					dx: GRID * 3 * (n + 1),
					dy: GRID * 3 * (n + 1)
				}));
		// One part on its own is placed rather than pasted: dropped on a wire it
		// goes in series, and on a pin it joins it, as placing it does.
		const lone = instances.length === 1 && wires.length === 0;
		// Without names: a pasted label meeting its namesakes is what it is for.
		const page = buildConnectivity(this.schematic, [], { names: false });
		// With block insides too: a name inside a pasted block reaches the page.
		const pageNamed = flatConnectivity(this.schematic);
		// Inside a block, with the whole document as well: a supply's name is a
		// rail on every sheet, so two names wired together here would join two
		// rails of the drawing, or of another block, that this sheet never shows.
		const docNamed = this.outside.length > 0 ? flatConnectivity(this.whole) : null;
		const clip = buildConnectivity({ ...lookup, instances, wires }, [], { names: false });

		// A pasted port inside a block is a new pin on every copy of it.
		const ports = this.outside.length > 0 && instances.some((i) => i.kind === 'port');
		const landedBefore = ports ? this.landedNames() : null;

		const was = this.snapshot();
		const board = this.firstBoards(instances.map((i) => i.kind));
		this.checkpoint();
		let joined: [string, string] | null = null;
		let landed: LandedPin | null = null;
		for (const { dx, dy } of offsets) {
			const copyOf = this.pasteAt(dx, dy, reached);
			// A lone part meets what it lands on as placing it would, but a block
			// can still carry two names that join two nets of the page.
			joined =
				(lone ? null : joinedByPaste(page, clip, buildConnectivity(this.schematic, [], { names: false }), copyOf, dx, dy)) ??
				bridgedByPaste(pageNamed, flatConnectivity(this.schematic)) ??
				(docNamed && bridgedByPaste(docNamed, flatConnectivity(this.whole)));
			landed = !joined && landedBefore ? this.newlyLanded(landedBefore) : null;
			if (!joined && !landed) {
				if (board) this.widenForBoard();
				this.recordPaste(at);
				return;
			}
			this.schematic = adopt(JSON.parse(was.document) as Schematic);
		}
		this.selection = this.stillPresent(was.selection);
		this.withdrawCheckpoint(was);
		if (joined) {
			this.notice = later('Not pasted: {first} would be on the same net as {second}. Paste in a clear area.', { first: joined[0], second: joined[1] });
		} else if (landed) {
			this.notice = sentences([later('Not pasted: {first} would be on the same net as {second}.', { first: landed.pin, second: landed.on }), CLEAR_OUTSIDE]);
		}
	}

	/**
	 * Paste on the breadboard, at the free place nearest to the pointer, or to
	 * where the copy was taken from.
	 */
	private pasteOnBoard(at?: { x: number; y: number }): void {
		const clipboard = this.clipboard!;
		const held = clipboard.board;
		if (!held) {
			this.sayOnBoard(later('Parts copied from a schematic have no holes. Add them from the palette.'));
			return;
		}
		const breadboard = this.breadboard!;
		const kept = keptBreadboard(this.schematic, $state.snapshot(breadboard) as Breadboard);
		const points = groupPoints(held);
		const corner = {
			x: Math.min(...points.map((p) => p.x)),
			y: Math.min(...points.map((p) => p.y))
		};
		const target: Shift =
			at && points.length > 0
				? { col: Math.round((snap(at.x) - corner.x) / PITCH), row: Math.round((snap(at.y) - corner.y) / PITCH) }
				: { col: 0, row: 0 };
		// An imported part is what its definition says, pins and all: one this
		// drawing has not seen is made known before room is looked for.
		const needed = reachedDefinitions(
			clipboard.instances.map((i) => i.kind),
			{ instances: [], wires: [], blocks: clipboard.blocks }
		);
		const imported = mergeSubcircuits(
			(clipboard.subcircuits ?? []).filter((s) => needed.subcircuits.has(s.id)),
			this.schematic.subcircuits ?? [],
			(name, ...taken) => this.freeSubcircuitId(name, ...taken)
		);
		registerSubcircuits({ instances: [], wires: [], subcircuits: imported.added });
		const known = (kind: string) => {
			const to = kind.startsWith(SUBCIRCUIT_PREFIX) ? imported.renamed.get(kind.slice(SUBCIRCUIT_PREFIX.length)) : undefined;
			return to ? SUBCIRCUIT_PREFIX + to : kind;
		};
		const parts = new Map(clipboard.instances.map((instance) => [instance.id, { ...instance, kind: known(instance.kind) }] as const));
		const found = freePlace(roomOn(this.schematic, kept), parts, kept, held, target);
		if (!found) {
			this.sayOnBoard(later('No free place for the copy. Add a board.'));
			return;
		}
		const board = this.firstBoards(clipboard.instances.map((i) => i.kind));
		this.checkpoint();
		if (board) this.widenForBoard();
		const reached = reachedDefinitions(
			clipboard.instances.map((i) => i.kind),
			{ instances: [], wires: [], blocks: [...(this.whole.blocks ?? []), ...(clipboard.blocks ?? [])] }
		);
		const renamed = this.pasteAt(0, 0, reached);
		const id = (old: string) => renamed.get(old) ?? old;
		const end = (e: LegEnd): LegEnd => ('on' in e ? { on: id(e.on), hole: e.hole } : e);
		for (const placement of found.laid.placements) {
			breadboard.placements.push({
				part: id(placement.part),
				rotation: placement.rotation,
				legs: Object.fromEntries(Object.entries(placement.legs).map(([leg, e]) => [leg, end(e)]))
			});
		}
		const jumpers = found.laid.jumpers.map((jumper) => ({ ...jumper, id: freshId(), from: end(jumper.from), to: end(jumper.to) }));
		breadboard.jumpers.push(...jumpers);
		this.selection = [...this.selection, ...jumpers.map((jumper) => jumper.id)];
		this.recordPaste(at);
	}

	/** Move the selected parts and jumpers by whole holes, all or none. Returns why none. */
	moveOnBoard(by: Shift): string | null {
		if (this.refuse()) return LOCKED_NOTE;
		if (this.dragging) return MID_DRAG;
		const breadboard = this.breadboard;
		if (!breadboard || this.depth > 0) return NO_BOARD;
		if (by.col === 0 && by.row === 0) return null;
		const kept = keptBreadboard(this.schematic, breadboard);
		const move = moveOf(layTable(this.schematic, kept), this.schematic, kept, new Set(this.selection), by);
		if (!move) return null;
		if (move.refused) return blockedText(move.refused);
		const moved = new Map([...move.probes, ...move.laid.placements].map((p) => [p.part, p] as const));
		const wires = new Map(move.laid.jumpers.map((j) => [j.id, j] as const));
		this.trace.record({
			op: 'move-on-board',
			// The probes that go along are carried again on a replay, so they are not named.
			parts: this.schematic.instances.filter((i) => move.laid.placements.some((p) => p.part === i.id)).map((i) => i.name),
			jumpers: breadboard.jumpers.filter((j) => wires.has(j.id)).map((j) => this.jumperRef(j)),
			col: by.col,
			row: by.row
		});
		this.checkpoint();
		breadboard.placements = breadboard.placements.map((p) => (moved.has(p.part) ? ($state.snapshot(moved.get(p.part)!) as Placement) : p));
		breadboard.jumpers = breadboard.jumpers.map((j) => (wires.has(j.id) ? ($state.snapshot(wires.get(j.id)!) as Jumper) : j));
		return null;
	}

	/**
	 * Put the clipboard down `(dx, dy)` from where it was copied, with the
	 * definitions it reaches. Returns each pasted part's clipboard id mapped to
	 * the id of its copy.
	 */
	private pasteAt(
		dx: number,
		dy: number,
		reached: { blocks: Set<string>; subcircuits: Set<string> }
	): Map<string, string> {
		const clipboard = this.clipboard!;
		const { instances, wires } = clipboard;

		const { added, renamed: retargeted } = mergeSubcircuits(
			(clipboard.subcircuits ?? []).filter((s) => reached.subcircuits.has(s.id)),
			this.schematic.subcircuits ?? [],
			(name, ...taken) => this.freeSubcircuitId(name, ...taken)
		);
		if (added.length > 0) {
			this.schematic.subcircuits = [...(this.schematic.subcircuits ?? []), ...added];
			registerSubcircuits(this.schematic);
		}
		const imported = (kind: string) => {
			if (!kind.startsWith(SUBCIRCUIT_PREFIX)) return kind;
			const to = retargeted.get(kind.slice(SUBCIRCUIT_PREFIX.length));
			return to ? SUBCIRCUIT_PREFIX + to : kind;
		};

		const known = new Set((this.schematic.blocks ?? []).map((b) => b.id));
		const missing = renameSubcircuitKinds(
			(clipboard.blocks ?? []).filter((b) => reached.blocks.has(b.id) && !known.has(b.id)),
			retargeted
		).map((b) => structuredClone(b));
		if (missing.length > 0) {
			this.schematic.blocks = [...(this.schematic.blocks ?? []), ...missing];
			registerBlocks(this.schematic);
		}
		const existing = [...this.schematic.instances];
		const fresh: string[] = [];
		// Where a pasted box's pins would have been under the block it was
		// copied from, mapped to where they are under its own: a longer name
		// is a wider box, and the wires pasted with it end at the old pins.
		const moved = new Map<string, Point>();

		const renamed = new Map<string, string>();
		const names = new Map<string, string>();
		for (const source of instances) {
			// Names have to be regenerated as we go, or pasting three resistors
			// would produce three of whatever R-number was free at the start.
			const copy: Instance = {
				...structuredClone(source),
				kind: imported(source.kind),
				id: freshId(),
				name: nextName(existing, source.kind),
				x: source.x + dx,
				y: source.y + dy
			};
			const block = blockOf(this.schematic, source.kind);
			// In use anywhere in the document, not only here: a box pasted inside a
			// block that is also placed on the drawing underneath shares nothing
			// with the copies down there.
			if (block && (blockInUse(this.schematic, block.id) || this.usesElsewhere(source.kind) > 0)) {
				const before = new Map(
					definitionFor(copy).pins.map((pin) => [pin.name, pinPosition(copy, pin)])
				);
				copy.kind = BLOCK_PREFIX + this.ownBlock(block).id;
				for (const pin of definitionFor(copy).pins) {
					const was = before.get(pin.name);
					const now = pinPosition(copy, pin);
					if (was && (was.x !== now.x || was.y !== now.y)) moved.set(pointKey(was.x, was.y), now);
				}
			}
			existing.push(copy);
			this.schematic.instances.push(copy);
			fresh.push(copy.id);
			renamed.set(source.id, copy.id);
			names.set(source.name, copy.name);
		}
		followRenames(
			this.schematic.instances.filter((i) => fresh.includes(i.id)),
			names
		);

		for (const source of wires) {
			const copy: Wire = {
				id: freshId(),
				points: source.points.map((p) => ({ x: p.x + dx, y: p.y + dy }))
			};
			this.schematic.wires.push(copy);
			fresh.push(copy.id);
		}

		for (const group of clipboard.groups ?? []) {
			this.schematic.groups = [
				...(this.schematic.groups ?? []),
				{
					id: freshId(),
					name: group.name,
					members: group.members.map((m) => renamed.get(m)).filter((m) => m !== undefined)
				}
			];
		}

		// A part pasted onto a wire goes in series, as one placed there does.
		// Without this the wire ran straight past both pins and shorted the part —
		// invisible, since a symbol on a line looks the same either way.
		for (const id of renamed.values()) {
			const copy = this.schematic.instances.find((i) => i.id === id);
			if (copy) this.makeRoomFor(copy);
		}

		this.selection = this.stillPresent(fresh);
		if (moved.size > 0) {
			this.rewire(moved, this.router());
			this.tidyWires();
		}
		return renamed;
	}

	duplicateSelection(): void {
		if (this.refuse()) return;
		if (this.dragging || !this.copySelection()) return;
		this.paste();
	}

	// -- probes -----------------------------------------------------------

	/**
	 * Resolve a probe handle to a net.
	 *
	 * Handles come in two forms. A pin — `pin:<instance>:<name>` — survives being
	 * moved, rotated or re-routed, which a bare coordinate does not: drag a whole
	 * circuit across the canvas and every point-keyed probe silently stops
	 * matching anything. A coordinate is the fallback for a net with no pins on it.
	 */
	private netForProbe(key: string): number | undefined {
		if (key.startsWith('pin:')) {
			return this.compiled.connectivity.netOfPin.get(key.slice(4));
		}
		return this.compiled.connectivity.netOfPoint.get(key);
	}

	/** The most durable handle for the net at a grid point. */
	private probeHandle(pointKeyValue: string): string | null {
		const netIndex = this.compiled.connectivity.netOfPoint.get(pointKeyValue);
		if (netIndex === undefined) return null;
		const net = this.compiled.connectivity.nets[netIndex];
		const pin = net?.pins[0];
		return pin ? probePin(pin.instance.id, pin.pin.name) : pointKeyValue;
	}

	toggleProbe(key: string): void {
		const netIndex = this.compiled.connectivity.netOfPoint.get(key);
		if (netIndex === undefined) return;
		// Probe the net, not the point: clicking anywhere on the same wire toggles
		// the same trace.
		// A step like any other edit: the probes are part of the document, and
		// one picked between two edits has to survive undoing the first.
		const existing = this.probes.find((k) => this.netForProbe(k) === netIndex);
		if (existing) {
			this.checkpoint();
			this.probes = this.probes.filter((k) => k !== existing);
			return;
		}
		const handle = this.probeHandle(key);
		if (!handle) return;
		this.checkpoint();
		this.probes = [...this.probes, handle];
	}

	/**
	 * Take one plotted signal off the scope, by the key `activeProbes` gave it.
	 *
	 * A probe placed on the drawing is plotted because it is there — that is
	 * what placing one means — so taking it off the scope takes it off the
	 * drawing, as one undoable step. It used to go through `toggleProbe`,
	 * which only knows the probes picked by name: the × on a placed probe did
	 * nothing, or plotted the same net a second time.
	 */
	unplot(key: string): void {
		const placed = this.placedProbe(key);
		if (!placed) {
			if (!this.probes.includes(key)) return;
			this.checkpoint();
			this.probes = this.probes.filter((k) => k !== key);
			return;
		}
		const kept = this.selection.filter((id) => id !== placed.id);
		this.selection = [placed.id];
		this.deleteSelection();
		this.selection = this.stillPresent(kept);
	}

	/** Whether a plotted signal's key is a probe standing on the drawing. */
	isPlacedProbe(key: string): boolean {
		return this.placedProbe(key) !== undefined;
	}

	private placedProbe(key: string): Instance | undefined {
		return this.probeInstances.find((i) => probePin(i.id, 'p') === key);
	}

	isProbed(netIndex: number): boolean {
		return this.activeProbes.some((p) => p.netIndex === netIndex);
	}

	/** Pick a few interesting nets so a freshly loaded circuit plots something. */
	autoProbe(): void {
		// The current probes were put on by hand, and stay.
		const chosen = [...this.interestingProbes(), ...this.probes.filter((k) => leadsOf(k))];
		if (chosen.length === this.probes.length && chosen.every((probe, k) => probe === this.probes[k])) return;
		// One step, like picking them by hand: Run probing an empty scope is an
		// edit to the document, and undoing it is taking those probes back off.
		this.checkpoint();
		this.probes = chosen;
	}

	/** `autoProbe`'s choice, for a step that already has its own checkpoint. */
	private pickProbes(): void {
		this.probes = this.interestingProbes();
	}

	/** The nets `autoProbe` would plot. */
	private interestingProbes(): string[] {
		const compiled = this.compileCircuit(this.schematic);
		const chosen: string[] = [];
		// A board's SDA and A4 are one net through two points of one part, with no
		// wire: wired as far as the points go, and not what anybody wants plotted.
		const drawn = new Set(this.schematic.wires.flatMap((w) => w.points.map((p) => pointKey(p.x, p.y))));
		const internal = (net: Net) =>
			net.pins.every((ref) => ref.instance.id === net.pins[0].instance.id) &&
			!net.points.some((key) => drawn.has(key));
		// Two legs of one part joined inside it — SDA and A4, AREF beside its
		// own pin — are copper on the board, never something to plot first.
		const joinedInside = (net: Net) => net.pins.length > 1 && internal(net);
		// A drawing that already carries probes has said what it wants plotted:
		// the servo, the melody and the matrix each put one on the wire they are
		// about, and topping those up with the board's own nets buried them.
		if (this.schematic.instances.some((i) => i.kind === 'probe' && i.params.trace !== 'off')) return [];
		// Wired nets first — a lone pin is rarely what you want — and pin-only ones
		// after, rather than never. An output with nothing hanging off it is exactly
		// what you want when the circuit is small enough that there is nothing else,
		// and requiring a wire is why the clock divider example carried a stub of wire
		// running to no part at all: it existed only to make Q plottable.
		for (const wired of [true, false]) {
			for (const net of compiled.connectivity.nets) {
				if (chosen.length >= 4) break;
				if (net.isGround || joinedInside(net)) continue;
				// A meter's bare lead has nothing on it to plot.
				if (net.pins.every((ref) => ref.instance.kind === METER_KIND) && internal(net)) continue;
				const names = compiled.names.get(net.index);
				if (!names?.analog && !names?.digital) continue;
				if ((net.points.length >= 2 && !internal(net)) !== wired) continue;
				const pin = net.pins[0];
				const handle = pin ? probePin(pin.instance.id, pin.pin.name) : net.points[0];
				if (handle !== undefined && !chosen.includes(handle)) chosen.push(handle);
			}
		}
		return chosen;
	}

	// -- examples ---------------------------------------------------------

	/**
	 * Load an example over whatever is on screen, as one step that can be undone.
	 *
	 * Picking an example used to empty the history along with the drawing, and a
	 * closed dropdown changes its value on an arrow key — so tabbing past the
	 * Examples menu and pressing Down could wipe a circuit for good. Now the
	 * drawing that was there is one undo away. Any block open for editing is
	 * left first, so the step being undone is the drawing's and not a block's.
	 */
	loadExample(id: string): void {
		if (this.opening) return;
		const example = exampleFor(id);
		this.trace.record({ op: 'example', id: example.id });
		while (this.depth > 0) this.leaveBlock();
		this.replaceDocument(() => {
			const schematic = example.build();
			this.checkpoint(true);
			this.schematic = schematic;
			this.breadboard = example.breadboard?.(schematic) ?? null;
			this.kept = null;
			this.tidyWires();
			this.stopTime = example.stopTime;
			this.windowChosen = false;
			this.exampleId = example.id;
			// Each example arrives in whichever analysis actually shows it off — a
			// resonant filter has nothing to say in the time domain.
			this.applySettings({
				analysis: example.analysis,
				acStart: example.frequencyRange?.start,
				acStop: example.frequencyRange?.stop,
				dcSource: example.dcSweep?.source,
				dcStart: example.dcSweep?.start,
				dcStop: example.dcSweep?.stop,
				dcStep: example.dcSweep?.step,
				dcCurrents: example.dcSweep?.currents
			});
			this.selection = [];
			this.discardRun();
			this.acResult = null;
			this.dcResult = null;
			this.noiseResult = null;
			this.error = null;
			this.notice = null;
			this.live = false;
			this.pickProbes();
		});
	}

	/** Adopt a circuit that arrived in a link. */
	loadShared(circuit: SharedCircuit): void {
		this.replaceDocument(() => {
			this.leaveEverything();
			this.past = [];
			this.future = [];
			this.historyBytes = 0;
			this.schematic = adopt(circuit.schematic);
			this.breadboard = circuit.breadboard ?? null;
			this.kept = keptFrom(circuit.other);
			settleBlocks(this.schematic);
			this.tidyWires();
			// Asked once here, so a part the catalog does not know throws now,
			// with the editor put back, rather than on every read from then on.
			this.mustHoldTogether();
			this.stopTime = circuit.stopTime;
			this.windowChosen = false;
			this.exampleId = '';
			this.applySettings(circuit.settings);
			this.selection = [];
			this.discardRun();
			this.acResult = null;
			this.dcResult = null;
			this.noiseResult = null;
			this.error = null;
			this.notice = null;
			this.live = false;
			// What the sender was watching, where the link carried it. Falling back to
			// picking a few nets is for a link written before probes travelled, and for
			// one sent with nothing probed.
			this.probes = circuit.probes ?? [];
			if (this.probes.length === 0) this.pickProbes();
		});
	}

	/**
	 * Put a whole new document in place, or leave the editor exactly as it was.
	 *
	 * Tidying and settling a document only work on the one in the editor, so a
	 * load has to install it before it can find out whether it holds together. A
	 * link or a file that threw halfway used to leave its broken drawing behind,
	 * and then every read of the circuit threw. The one arrival is counted only
	 * once the document is in.
	 */
	private replaceDocument(install: () => void): void {
		const before = {
			schematic: this.schematic,
			breadboard: this.breadboard,
			kept: this.kept,
			probes: this.probes,
			selection: this.selection,
			past: [...this.past],
			future: [...this.future],
			historyBytes: this.historyBytes,
			outside: this.outside,
			inside: this.inside,
			depth: this.depth,
			stopTime: this.stopTime,
			exampleId: this.exampleId,
			settings: this.settings(),
			channels: this.channels,
			notice: this.notice
		};
		try {
			install();
			// Its lines are the pins of the circuit that is going.
			this.decoder = null;
			this.heard = new Set();
			this.toHear = new Set();
		} catch (cause) {
			this.past = before.past;
			this.future = before.future;
			this.historyBytes = before.historyBytes;
			this.outside = before.outside;
			this.inside = before.inside;
			this.depth = before.depth;
			for (const frame of this.outside) adopt(frame.schematic);
			this.schematic = adopt(before.schematic);
			this.breadboard = before.breadboard;
			this.kept = before.kept;
			this.probes = before.probes;
			this.selection = before.selection;
			this.stopTime = before.stopTime;
			this.exampleId = before.exampleId;
			this.applySettings(before.settings);
			this.channels = before.channels;
			this.notice = before.notice;
			throw cause;
		}
		this.arrivals++;
	}

	/** How the circuit is run, as a link or a file carries it. */
	settings(): CircuitSettings {
		return {
			temperature: this.temperature,
			logicFamily: this.logicFamily,
			sample: this.sample,
			sweepCount: this.sweepCount,
			analysis: this.analysis,
			acStart: this.acStart,
			acStop: this.acStop,
			...(this.noiseInput !== '' ? { noiseInput: this.noiseInput } : {}),
			// The sweep's only once it is not the default, so the link of a
			// circuit that never used it is no longer than it was before it existed.
			...(this.dcSource !== '' ? { dcSource: this.dcSource } : {}),
			...(this.dcStart !== DEFAULT_DC_START ? { dcStart: this.dcStart } : {}),
			...(this.dcStop !== DEFAULT_DC_STOP ? { dcStop: this.dcStop } : {}),
			...(this.dcStep !== DEFAULT_DC_STEP ? { dcStep: this.dcStep } : {}),
			...(this.dcCurrents.length > 0 ? { dcCurrents: [...this.dcCurrents] } : {}),
			// The same for the scope's trigger and spectrum, field by field.
			...optional('trigger', compactTrigger(this.trigger)),
			...optional('spectrum', compactSpectrum(this.spectrum)),
			...(this.math.length > 0 ? { math: this.math.map((channel) => ({ ...channel })) } : {}),
			...(this.xy ? { xy: { ...this.xy } } : {})
		};
	}

	/**
	 * Take on the settings a document arrived with, and the defaults for the rest.
	 *
	 * Every arrival resets them. Carrying the last circuit's over — its 85 °C, its
	 * logic family, its sample — ran the new one under settings nobody chose for
	 * it and nothing on screen said so.
	 */
	private applySettings(settings: CircuitSettings = {}): void {
		Object.assign(this, readSettings(settings));
		this.dropBand();
		// Its traces are of the circuit that is going.
		this.reference = null;
	}

	// -- persistence ------------------------------------------------------

	/**
	 * The circuit as a document: what a saved file and a share link hold.
	 *
	 * The whole circuit, wherever the editor stands. With a block open, the
	 * drawing on screen is only that block's inside, and its edits reach the
	 * drawing on the way out; so the document is the drawing as leaving every
	 * open block would leave it, worked out on copies, with nothing in the
	 * editor or the catalog changed. Which block was open is not kept: a file
	 * or a link is the circuit, and opens on the drawing, as a file saved after
	 * leaving would. Coming back into the block is the draft's business.
	 */
	toDocument(): RepathDocument {
		const { level } = this.wholeDrawing();
		return toDocument({
			schematic: level.schematic,
			stopTime: this.stopTime,
			probes: [...level.probes],
			settings: this.settings(),
			...this.breadboardField(level.schematic),
			...this.otherField()
		});
	}

	/** The breadboard as it goes into a document with this drawing, as a field to spread in; nothing without one. */
	private breadboardField(schematic: Schematic): { breadboard?: Breadboard } {
		if (!this.breadboard) return {};
		return { breadboard: keptBreadboard(schematic, $state.snapshot(this.breadboard) as Breadboard) };
	}

	/** The circuit's other drawing as it goes into a document, as a field to spread in; nothing with only one. */
	private otherField(): { other?: OtherDrawing } {
		if (!this.kept) return {};
		const { schematic, breadboard, twins, logic, made } = this.kept;
		return {
			other: {
				schematic,
				...(breadboard ? { breadboard: keptBreadboard(schematic, breadboard) } : {}),
				twins,
				...(logic !== undefined && logic !== this.logicFamily ? { logic } : {}),
				...(made ? { made } : {})
			}
		};
	}

	/**
	 * The drawing as leaving every open block would leave it, and the block
	 * definitions that would be registered on the way: `toDocument`'s circuit,
	 * and what `circuit` compiles with a block open.
	 */
	private wholeDrawing(): {
		level: { schematic: Schematic; probes: string[] };
		definitions: ComponentDef[];
	} {
		let level = { schematic: $state.snapshot(this.schematic) as Schematic, probes: this.probes };
		// Innermost out, each level written back with the definitions the levels
		// above it produced, as leaving one at a time would have registered them.
		let definitions: ComponentDef[] = [];
		const frames = this.outside.map((frame) => this.plainFrame(frame));
		for (let k = frames.length - 1; k >= 0; k--) {
			const frame = frames[k];
			const back = withKinds(definitions, () => writeBack(frame, level.schematic, freshId));
			// The copies on the levels further down follow the block's pins, as
			// leaving would have had them follow.
			const edited = (back.schematic.blocks ?? []).find((b) => b.id === frame.editing.id);
			if (edited) {
				withKinds(definitions, () => {
					for (const below of frames.slice(0, k)) {
						reattachCopies(below.schematic, edited.id, frame.editing, edited, back.definitions, freshId);
						below.probes = followPorts(below.probes, below.schematic, edited.id, frame.editing, edited);
					}
				});
			}
			level = back;
			definitions = [...definitions, ...back.definitions];
		}
		return { level, definitions };
	}

	/** What `writeBack` needs of a level left behind, as plain data. */
	private plainFrame(frame: (typeof this.outside)[number]): OpenedFrom {
		return {
			schematic: $state.snapshot(frame.schematic) as Schematic,
			probes: [...frame.probes],
			editing: $state.snapshot(frame.editing) as BlockDef
		};
	}

	toJSON(): string {
		return serializeDocument(this.toDocument());
	}

	/** Open a saved file, of this format version or any older one. */
	fromJSON(text: string): void {
		const parsed = parseDocument(text);
		const schematic = parsed.schematic;
		// Inside `replaceDocument` from the first registration on: a file refused
		// halfway must not leave its definitions over the open drawing's own.
		this.replaceDocument(() => this.openParsed(schematic, parsed));
	}

	private openParsed(
		schematic: Schematic,
		parsed: { stopTime?: number; probes?: string[]; settings?: CircuitSettings; breadboard?: Breadboard; other?: OtherDrawing }
	): void {
		const opened = openCircuit({ ...parsed, schematic }, freshId);
		this.leaveEverything();
		this.past = [];
		this.future = [];
		this.historyBytes = 0;
		this.schematic = opened.schematic;
		this.breadboard = opened.breadboard;
		this.kept = keptFrom(opened.other);
		this.stopTime = opened.stopTime;
		this.windowChosen = false;
		this.exampleId = '';
		this.applySettings(opened.settings);
		this.acResult = null;
		this.dcResult = null;
		this.noiseResult = null;
		this.probes = opened.probes;
		this.selection = [];
		this.discardRun();
		this.error = null;
		this.notice = null;
		this.live = false;
		this.mustHoldTogether();
	}

	/**
	 * Everything a reload should come back to, as plain data.
	 *
	 * More than a saved file holds: the settings of the run and the scope's
	 * knobs, because losing those to a reload is losing work too — and every
	 * level of block being edited, the drawing underneath included, because an
	 * edit inside a block only reaches the drawing on the way out, and the power
	 * does not wait for that.
	 *
	 * Reading it reads all of it, so an effect that calls this runs again on any
	 * change worth keeping.
	 */
	draft(): DraftDocument {
		void this.depth;
		const frames = this.outside;
		// The drawing underneath everything is the document's own; each block open
		// above it is a level, named by the block it is the inside of.
		const root = frames[0] ?? { schematic: this.schematic, probes: this.probes };
		const open: EditorLevel[] = frames.slice(1).map((frame, k) => ({
			block: frames[k].editing.id,
			schematic: frame.schematic,
			probes: frame.probes
		}));
		if (frames.length > 0) {
			open.push({ block: frames[frames.length - 1].editing.id, schematic: this.schematic, probes: this.probes });
		}
		return $state.snapshot(
			toDocument(
				{
					schematic: root.schematic,
					stopTime: this.stopTime,
					probes: root.probes,
					settings: this.settings(),
					...this.breadboardField(root.schematic),
					...this.otherField()
				},
				{ exampleId: this.exampleId, channels: this.channels, levels: open }
			)
		) as DraftDocument;
	}

	/**
	 * Come back to a draft exactly as it was left.
	 *
	 * Unlike opening a file nothing is re-keyed or re-routed: the ids are this
	 * editor's own, and tidying a drawing that was already tidy could only move
	 * something the person had put where they wanted it.
	 */
	restoreDraft(raw: unknown): void {
		// Migrated like a file, so a draft kept by an older build comes back too.
		const doc = migrate(raw, 'saved draft');
		// Installed and then asked whether it holds together, with the editor
		// put back if it does not, as a link is. A draft that could not compile —
		// a part a newer build wrote, a block placed inside itself — used to be
		// restored on every start, in every new tab, and take the editor down
		// each time.
		this.replaceDocument(() => this.installDraft(doc));
	}

	/**
	 * Whether `restoreDraft` would open a stored draft. Only opening one can
	 * say, so it is opened, in an editor of its own: in this one it would close
	 * a run that is going.
	 */
	readsDraft(stored: string): boolean {
		try {
			new AppState().restoreDraft(JSON.parse(stored));
			return true;
		} catch {
			return false;
		} finally {
			// The two share the symbols and the catalog, where an older draft of
			// this drawing has left its own blocks under the same names.
			setSymbolStandard(this.symbolStandard);
			for (const frame of this.outside) adopt(frame.schematic);
			adopt(this.schematic);
		}
	}

	private installDraft(doc: ReturnType<typeof migrate>): void {
		const editor = doc.editor;
		this.leaveEverything();
		this.past = [];
		this.future = [];
		this.historyBytes = 0;
		this.schematic = adopt(doc.schematic);
		this.breadboard = doc.breadboard ?? null;
		this.kept = keptFrom(doc.other);
		this.probes = doc.probes;
		this.exampleId = editor?.exampleId ?? '';
		this.stopTime = doc.stopTime;
		this.windowChosen = false;
		this.applySettings(doc.settings);
		this.channels = editor?.channels ?? {};
		this.selection = [];
		this.discardRun();
		this.acResult = null;
		this.dcResult = null;
		this.noiseResult = null;
		this.dropBand();
		this.error = null;
		this.notice = null;
		this.live = false;
		// Back down into whatever block was open. A level whose block is gone —
		// a draft from an editor that disagreed about it — is where this stops,
		// on the last level that still makes sense.
		for (const level of editor?.levels ?? []) {
			const block = (this.schematic.blocks ?? []).find((b) => b.id === level.block);
			if (!block || !Array.isArray(level.schematic?.instances)) break;
			this.descend(block);
			this.schematic = adopt(level.schematic);
			this.probes = level.probes ?? [];
		}
		this.mustHoldTogether();
	}

	/**
	 * Throw if the document in the editor cannot be built: a part the catalog
	 * does not know, or a block placed inside itself. Asked of the whole
	 * document, every open level included, and of the level on screen.
	 */
	private mustHoldTogether(): void {
		const whole = this.toDocument().schematic;
		const looped = selfContained(whole);
		if (looped) throw new Error(later('{looped} is placed inside itself.', { looped }));
		if (this.breadboard) {
			const refused = breadboardRefusal(whole, this.breadboard);
			if (refused) throw new Error(refused);
		}
		void this.compileCircuit(whole, this.sample, true);
		void this.compiled;
	}

	/**
	 * Move to another sample of the circuit, or back to nominal.
	 *
	 * Rerolling is the whole point: one sample says nothing, and half a dozen say
	 * whether the corner of a filter or the trip point of a comparator is a
	 * property of the design or of the parts that happened to be in the drawer.
	 */
	setSample(seed: number): void {
		const next = Math.max(0, Math.round(seed));
		if (next === this.sample) return;
		this.trace.record({ op: 'sample', seed: next });
		this.sample = next;
	}

	/** How many samples the next run sweeps. Zero switches the sweep off. */
	setSweep(count: number): void {
		const next = Math.min(Math.max(0, Math.round(count)), 200);
		if (next === this.sweepCount) return;
		this.trace.record({ op: 'sweep', count: next });
		this.sweepCount = next;
		if (next === 0) {
			// And a sweep still going stops, rather than drawing its band later.
			this.runGeneration++;
			this.dropBand();
		}
	}

	/** Set the circuit temperature, in degrees Celsius. */
	setTemperature(celsius: number): void {
		if (!Number.isFinite(celsius) || celsius === this.temperature) return;
		// Bounded well outside anything electronics is asked to survive, but bounded:
		// absolute zero makes the thermal voltage zero and every junction infinite.
		const clamped = Math.min(Math.max(celsius, -273), 1000);
		this.trace.record({ op: 'temperature', celsius: clamped });
		this.temperature = clamped;
	}

	/** Choose the standard the symbols are drawn in, and remember it. */
	setSymbolStandard(value: string): void {
		if (!isSymbolStandard(value) || value === this.symbolStandard) return;
		setSymbolStandard(value);
		this.symbolStandard = value;
		try {
			localStorage.setItem(STANDARD_KEY, value);
		} catch {
			// Storage can be off, full or private; the choice still holds for the session.
		}
	}

	/**
	 * Choose how the board is drawn. Remembered, unless it is the board itself
	 * going back to flat because 3D failed: that holds for the session only.
	 */
	setBoardRender(value: BoardRender, remember = true): void {
		this.boardRender = value;
		if (!remember) return;
		try {
			localStorage.setItem(BOARD_RENDER_KEY, value);
		} catch {
			// Storage can be off, full or private; the choice still holds for the session.
		}
	}

	/** Set the logic family every digital part belongs to. */
	setLogicFamily(value: string): void {
		if (!isLogicFamily(value) || value === this.logicFamily) return;
		this.trace.record({ op: 'logic', family: value });
		this.logicFamily = value;
	}

	setStopTime(seconds: number): void {
		if (!(seconds > 0) || seconds === this.stopTime) return;
		this.trace.record({ op: 'stop', seconds });
		this.stopTime = seconds;
		this.windowChosen = true;
		// The timebase is the one setting a run can follow without starting over:
		// the sweep keeps going and the step ceiling tracks the screen from here.
		// Restarting for it, as a netlist change does, made zooming the screen
		// wipe the trace.
		this.acquiring?.setMaxStep(seconds / 200);
	}

	/**
	 * Re-perform a recorded trace, from wherever the editor is now.
	 *
	 * `route` is passed in rather than reached for, so a replay routes exactly the
	 * way the select tool does — a replay that used a different router would be
	 * reproducing a different editor.
	 *
	 * Stops at the first step it cannot carry out and says which. That failure is
	 * information, not an inconvenience: a step referring to a part or a wire that
	 * is not there means the replay had already diverged from the recording before
	 * whatever anyone was trying to look at.
	 */
	replay(steps: readonly Step[], route: RouteBetween, pairing?: Pairing): { done: number; failed?: string } {
		const partId = (name: string) => this.schematic.instances.find((i) => i.name === name)?.id;
		const wireId = (token: string) => {
			const [ref, nth = '1'] = token.split('#');
			return this.schematic.wires.filter((w) => wireRef(w.points) === ref)[Number(nth) - 1]?.id;
		};

		// What was copied before the recording is not part of it.
		this.clipboard = null;

		for (const [index, step] of steps.entries()) {
			const stop = (why: string) => ({ done: index, failed: `step ${index + 1} (${step.op}): ${why}` });
			switch (step.op) {
				case 'example':
					this.loadExample(step.id);
					break;
				case 'clear':
					this.clear();
					break;
				case 'breadboard': {
					const refused = this.newBreadboard();
					if (refused) return stop(refused);
					break;
				}
				case 'add-board': {
					const refused = this.addBoard({ x: step.x, y: step.y });
					if (refused) return stop(refused);
					break;
				}
				case 'move-board':
				case 'remove-board': {
					const board = this.breadboard?.boards[step.board - 1];
					if (!board) return stop(`no board ${step.board}`);
					const removed = step.op === 'remove-board' ? this.removeBoard(board.id) : null;
					const refused = step.op === 'move-board' ? this.moveBoard(board.id, { x: step.x, y: step.y }) : removed && 'refused' in removed ? removed.refused : null;
					if (refused) return stop(refused);
					break;
				}
				case 'view': {
					const gone = this.showViewNow(step.view, pairing);
					if (gone.refused) return stop(gone.refused);
					break;
				}
				case 'add': {
					const { kind, part } = keyParts(step.kind);
					try {
						definitionOf(kind);
					} catch {
						return stop(`no part type ${kind}`);
					}
					const footprint = footprintFor({ kind, params: newParams(kind, part) });
					const legs = footprint ? this.legsFromTokens(footprint, step.ends) : {};
					if (typeof legs === 'string') return stop(legs);
					const refused = this.addToBoard(kind, legs, step.rotation, part);
					if (refused) return stop(refused);
					break;
				}
				case 'plug': {
					const part = this.schematic.instances.find((i) => i.name === step.part);
					const footprint = part && footprintFor(part);
					if (!part || !footprint) return stop(`no part on the board named ${step.part}`);
					const legs = this.legsFromTokens(footprint, step.ends);
					if (typeof legs === 'string') return stop(legs);
					const refused = this.plug({ part: part.id, legs, rotation: step.rotation });
					if (refused) return stop(refused);
					break;
				}
				case 'jumper':
				case 'rejumper': {
					const from = this.endFromToken(step.from);
					const to = this.endFromToken(step.to);
					if (!from || !to) return stop(`no hole ${from ? step.to : step.from}`);
					let refused: string | null;
					if (step.op === 'jumper') {
						const colour = step.colour as JumperColour;
						if (!JUMPER_COLOURS.includes(colour)) return stop(`no jumper colour ${step.colour}`);
						refused = this.addJumper(from, to, colour);
					} else {
						const jumper = this.jumperByRef(step.jumper);
						if (!jumper) return stop(`no jumper ${step.jumper}`);
						refused = this.moveJumper(jumper.id, from, to);
					}
					if (refused) return stop(refused);
					break;
				}
				case 'colour':
				case 'bends': {
					const jumper = this.jumperByRef(step.jumper);
					if (!jumper) return stop(`no jumper ${step.jumper}`);
					let refused: string | null;
					if (step.op === 'bends') refused = this.setJumperBends(jumper.id, step.points);
					else {
						const colour = step.colour as JumperColour;
						if (!JUMPER_COLOURS.includes(colour)) return stop(`no jumper colour ${step.colour}`);
						refused = this.setJumperColour(jumper.id, colour);
					}
					if (refused) return stop(refused);
					break;
				}
				case 'import': {
					// Without this the one step that *creates* a part was skipped, and
					// every `place` after it threw `unknown component kind` — out of
					// `replay` entirely, not as a refusal it could report. A trace whose
					// author imported something is exactly the trace worth replaying.
					const { error } = this.importSubcircuits(step.source);
					if (error) return stop(error);
					break;
				}
				case 'unimport': {
					const sub = (this.schematic.subcircuits ?? []).find((s) => s.name === step.name);
					if (!sub) return stop(`no imported part called ${step.name}`);
					if (!this.removeSubcircuit(sub.id)) return stop(this.notice ?? `${step.name} stays`);
					break;
				}
				case 'unblock': {
					const block = (this.schematic.blocks ?? []).find((b) => b.name === step.name);
					if (!block) return stop(`no block called ${step.name}`);
					if (!this.removeBlock(block.id)) return stop(this.notice ?? `${step.name} stays`);
					break;
				}
				case 'place': {
					// Asked for by name, so it can name something this editor does not
					// have — an older trace, or one whose import failed above.
					const { kind, part } = keyParts(step.kind);
					try {
						definitionOf(kind);
					} catch {
						return stop(`no part type ${kind}`);
					}
					if (!this.place(kind, step.x, step.y, step.rotation, part)) {
						return stop(this.notice ?? `${kind} cannot be placed here`);
					}
					break;
				}
				case 'wire':
					this.addWirePath(step.points);
					break;
				case 'undo':
					this.undo();
					break;
				case 'redo':
					this.redo();
					break;
				case 'run':
					// Left to the caller: a replay is about the drawing, and awaiting the
					// engine here would make every step of it asynchronous.
					break;
				case 'reset':
					this.reset();
					break;
				case 'analysis':
					this.setAnalysis(isAnalysis(step.mode) ? step.mode : 'transient');
					break;
				case 'stop':
					this.setStopTime(step.seconds);
					break;
				case 'temperature':
					this.setTemperature(step.celsius);
					break;
				case 'logic':
					if (!isLogicFamily(step.family)) return stop(`no logic family called ${step.family}`);
					this.setLogicFamily(step.family);
					break;
				case 'sample':
					this.setSample(step.seed);
					break;
				case 'sweep':
					this.setSweep(step.count);
					break;
				case 'rename': {
					const id = partId(step.part);
					if (!id) return stop(`no part named ${step.part}`);
					this.rename(id, step.to);
					break;
				}
				case 'box':
				case 'unbox': {
					const ids: string[] = [];
					for (const name of step.parts) {
						const id = partId(name);
						if (!id) return stop(`no part named ${name}`);
						ids.push(id);
					}
					this.selection = ids;
					if (step.op === 'unbox') this.unboxSelection(route);
					else {
						const block = this.boxSelection(route);
						if (block) this.renameBlock(block.id, step.name);
					}
					break;
				}
				case 'reblock':
				case 'port':
				case 'portmove':
				case 'portside':
				case 'enter': {
					const wanted =
						step.op === 'reblock' ? step.from : step.op === 'enter' ? step.name : step.block;
					const block = (this.schematic.blocks ?? []).find((b) => b.name === wanted);
					if (!block) return stop(`no block called ${wanted}`);
					if (step.op === 'reblock') this.renameBlock(block.id, step.to);
					else if (step.op === 'port') this.renamePort(block.id, step.from, step.to);
					else if (step.op === 'portmove') this.movePort(block.id, step.port, step.by);
					else if (step.op === 'portside') this.setPortSide(block.id, step.port, step.side);
					else this.enterBlock(block.id);
					break;
				}
				case 'leave':
					this.leaveBlock();
					break;
			case 'group':
			case 'ungroup': {
					const ids: string[] = [];
					for (const name of step.parts) {
						const id = partId(name);
						if (!id) return stop(`no part named ${name}`);
						ids.push(id);
					}
					this.selection = ids;
					if (step.op === 'ungroup') this.ungroupSelection();
					else {
						const group = this.groupSelection();
						if (group) this.renameGroup(group.id, step.name);
					}
					break;
				}
				case 'regroup': {
					const id = partId(step.part);
					if (!id) return stop(`no part named ${step.part}`);
					const group = this.groupOf(id);
					if (!group) return stop(`${step.part} is not in a group`);
					this.renameGroup(group.id, step.name);
					break;
				}
				case 'detach': {
					const id = partId(step.part);
					if (!id) return stop(`no part named ${step.part}`);
					if (!this.detachBlock(id)) return stop(`${step.part} is not a copy of a block`);
					break;
				}
				case 'param': {
					const id = partId(step.part);
					if (!id) return stop(`no part named ${step.part}`);
					this.setParam(id, step.key, step.value);
					break;
				}
				case 'segment': {
					const id = wireId(step.wire);
					if (!id) return stop(`no wire running ${step.wire}`);
					this.selection = [id];
					this.beginMove();
					this.applySegmentMove(id, step.index, step.dx, step.dy);
					this.endMove();
					break;
				}
				case 'clipboard':
					try {
						this.clipboard = JSON.parse(step.holds);
					} catch {
						return stop('the clipboard cannot be read');
					}
					this.copied = step;
					this.trace.record(step);
					break;
				case 'paste': {
					if (!this.clipboard) return stop('nothing copied');
					const before = this.trace.steps.at(-1);
					this.paste(step.at);
					// A paste is written down once it is made, so none written is one refused.
					if (this.trace.steps.at(-1) === before) return stop('not pasted');
					break;
				}
				case 'move-on-board': {
					const ids: string[] = [];
					for (const name of step.parts) {
						const id = partId(name);
						if (!id) return stop(`no part named ${name}`);
						ids.push(id);
					}
					for (const ref of step.jumpers) {
						const jumper = this.jumperByRef(ref);
						if (!jumper) return stop(`no jumper ${ref}`);
						ids.push(jumper.id);
					}
					this.selection = ids;
					const refused = this.moveOnBoard({ col: step.col, row: step.row });
					if (refused) return stop(refused);
					break;
				}
				case 'copy':
				case 'delete':
				case 'rotate':
				case 'mirror':
				case 'move': {
					const ids: string[] = [];
					for (const name of step.parts) {
						const id = partId(name);
						if (!id) return stop(`no part named ${name}`);
						ids.push(id);
					}
					for (const ref of step.wires) {
						const id = wireId(ref);
						if (!id) return stop(`no wire running ${ref}`);
						ids.push(id);
					}
					for (const ref of step.op === 'delete' || step.op === 'copy' ? (step.jumpers ?? []) : []) {
						const jumper = this.jumperByRef(ref);
						if (!jumper) return stop(`no jumper ${ref}`);
						ids.push(jumper.id);
					}
					this.selection = ids;
					if (step.op === 'delete') this.deleteSelection(route);
					else if (step.op === 'copy') this.copySelection();
					// Locked or mid-drag, rotateSelection's own guards apply, as they did.
					else if (step.op === 'rotate' && this.onBoard && !this.locked && !this.dragging) {
						// A turn the board refuses stops the replay there, as any refused step does.
						const refused = this.turnOnBoard();
						if (refused) return stop(refused);
					} else if (step.op === 'rotate') this.rotateSelection(route);
					else if (step.op === 'mirror') this.flipSelection(step.axis, route);
					else {
						this.beginMove();
						this.applyMove(step.dx, step.dy, route);
						this.endMove();
					}
					break;
				}
			}
		}
		return { done: steps.length };
	}

	// -- simulation -------------------------------------------------------

	/**
	 * A fingerprint of what the engine would actually be given.
	 *
	 * Only the netlist, so moving a part around does not count as a change: the
	 * drawing shifts on every frame of a drag, and re-simulating for that would be
	 * a lot of work to arrive at the same answer.
	 */
	get netlistSignature(): string {
		const compiled = this.compiled;
		if (!compiled.netlist) return `error:${compiled.errors.join('|')}`;
		return JSON.stringify([
			compiled.netlist,
			// A sweep reads only the currents it was asked for, so a new probe is a new sweep.
			this.analysis === 'frequency' ? this.acTaps : null,
			// Noise is worked out per plotted net, so plotting another is another run.
			this.analysis === 'noise' ? [this.noiseSource?.name, noiseNets(this.activeProbes)] : null,
			this.analysis,
			this.acStart,
			this.acStop,
			this.dcSwept?.name ?? '',
			this.dcStart,
			this.dcStop,
			this.dcStep
		]);
	}

	/**
	 * Simulate.
	 *
	 * `keepPlayback` is for a re-run that follows an edit rather than a press:
	 * restarting the animation every time a value moves would make the overlay
	 * unwatchable while you are turning a knob.
	 */
	/**
	 * Run the circuit again, once per sample, and keep the outer edges.
	 *
	 * Each sample is a whole circuit built from parts drawn inside their bands, so
	 * every one gets its own compile and its own run — the point is that the
	 * *values* differ, and a shortcut that perturbed the answer instead of the
	 * circuit would be a decoration.
	 *
	 * Everything lands on the nominal run's time axis. The adaptive timestep gives
	 * each sample a grid of its own, and comparing two runs sample-by-sample when
	 * their samples are at different instants compares nothing.
	 */
	private async sweepTolerances(): Promise<void> {
		const nominal = this.result;
		if (!nominal || this.sweepCount <= 0) {
			this.dropBand();
			return;
		}
		// Which run this sweep belongs to. Anything that throws the run away
		// moves it on, and a sweep that finds it moved stops: its band would be
		// drawn around a circuit that is no longer the one on screen.
		const generation = this.runGeneration;
		const stale = () => generation !== this.runGeneration;
		// The samples draw what the nominal run drew, or an I²C transfer would
		// widen the band from its lows to samples that left the lines high.
		const watched = this.stopTime / 200 <= I2C_DRAWN_STEP * 1.001 ? this.watchedSignals() : [];

		const probed = this.currentProbes;
		const currentsOf = (elements: readonly string[], currents: readonly Float64Array[], length: number) =>
			probed.map(({ key, terms }) => [key, sumTerms(terms, elements, currents, length)] as const);
		const spread = new Spread(nominal.time, [
			...nominal.signals,
			...currentsOf(nominal.elementNames, nominal.currents, nominal.time.length)
		]);
		const of = this.sweepCount;
		let reason = '';

		for (let seed = 1; seed <= of; seed++) {
			// A turn of the event loop between samples. The engine call is
			// synchronous underneath, and its promise resolves as a microtask, so
			// two hundred of them in a row froze the page — no paint, no input, no
			// way to stop it — until the last one was done.
			await new Promise((resolve) => setTimeout(resolve, 0));
			if (stale()) return;
			const compiled = this.compileCircuit(this.schematic, seed);
			// A draw that will not solve is counted and said, not waited on: the
			// others still have their band.
			if (!compiled.netlist) {
				reason ||= sentences(compiled.errors);
				continue;
			}
			spread.begin();
			try {
				const ran = await runInSlices(
					compiled.netlist,
					this.stopTime,
					this.stopTime / 400,
					watched,
					(chunk, run) => {
						const series = new Map<string, Float64Array>(
							run.unknownNames.map((name, i) => [name, chunk.signalsByIndex[i]])
						);
						for (const [key, samples] of currentsOf(run.elementNames, chunk.currents, chunk.time.length)) {
							series.set(key, samples);
						}
						spread.read(
							chunk.time,
							spread.labels.map((label) => series.get(label))
						);
					},
					stale
				);
				if (!ran) return;
				spread.keep();
			} catch (cause) {
				reason ||= failureReason(cause, compiled, this.schematic);
			}
		}
		if (stale()) return;
		// One sample shows no spread, unless one is all that was asked for.
		const { time, low, high } = spread;
		this.envelope = spread.count >= Math.min(2, of) ? { time, low, high } : null;
		this.sweepShort = spread.count < of ? { ran: spread.count, of, reason } : null;
	}

	/** The nodes and nets under a probe, by name. */
	private watchedSignals(): string[] {
		// The nets of the current probes too: an I²C pull-up's current has the edges.
		return [...this.activeProbes, ...this.currentProbes].flatMap((p) =>
			[p.analog, p.digital].filter((s) => s !== undefined)
		);
	}

	/** The nets the logic analyzer reads, by the name a run has for them. */
	decodedSignals(): string[] {
		return Object.values(this.decoder?.protocol ? this.decoder.lines : {}).flatMap(
			(key) => this.signalOfProbe(key) ?? []
		);
	}

	/** The digital signal of the net a probe handle names, if it has one. */
	signalOfProbe(key: string): string | undefined {
		const net = this.netForProbe(key);
		return net === undefined ? undefined : levelSignal(this.compiled.names.get(net));
	}

	/** Put the nets of these probe handles on the scope, those that are not on it, as one step. */
	plot(keys: readonly string[]): void {
		const on = new Set(this.activeProbes.map((p) => p.netIndex));
		const added = keys.filter((key) => {
			const net = this.netForProbe(key);
			if (net === undefined || on.has(net)) return false;
			on.add(net);
			return true;
		});
		if (added.length === 0) return;
		this.checkpoint();
		this.probes = [...this.probes, ...added];
	}

	/** Moved on by `discardRun`, so work belonging to a discarded run can tell. */
	private runGeneration = 0;

	/**
	 * Start simulating.
	 *
	 * A new sweep, from zero, on the circuit as it is drawn — which is why the
	 * drawing holds a starting position for every switch. `single` sweeps one
	 * window's worth and stops there, the way a scope catches one event.
	 *
	 * There is no "keep playback" any more, because there is no playback: an edit
	 * to the circuit starts a new run of a new circuit, and the old samples belong
	 * to something that no longer exists.
	 */
	async run(options: { quiet?: boolean; single?: boolean } = {}): Promise<void> {
		// Only a deliberate press. A restart after an edit follows from the edit
		// that is already written down, and logging it would double every line.
		if (!options.quiet) this.trace.record({ op: 'run' });
		// The live layer, the probes and the scope all read the drawing on
		// screen, and inside a block that is one definition, which every copy of
		// it shares: there is no one copy whose voltages it could show. So a run
		// is of the drawing, and asked for from there, rather than simulating
		// the inside alone — which has no ground — and failing for it.
		if (this.depth > 0) {
			this.discardRun();
			this.notice = later('Leave the block to run the circuit. A block inside has no voltages: all copies share it.');
			return;
		}
		if (!this.compiled.netlist) {
			this.error = sentences(this.compiled.errors);
			this.discardRun();
			return;
		}
		this.running = true;
		this.error = null;
		this.live = true;
		try {
			// The circuit is read after the engine is ready, not before: the first
			// run waits for the engine to load, and an edit made meanwhile would
			// otherwise be left out of the run that follows it.
			await Promise.all([ensureEngine(), loadFamilies(), fetchParts(this.compiled.pending)]);
			// A drawing with a Pico runs on an engine of its own.
			await ensureEngine(this.compiled.netlist);
			if (this.toHear.size > 0) {
				this.heard = new Set([...this.heard, ...this.toHear]);
				this.toHear = new Set();
			}
			const compiled = this.compiled;
			if (!compiled.netlist) throw new Error(sentences(compiled.errors));
			if (this.analysis === 'frequency') {
				// Whatever transient sweep is left over is no longer what is on
				// screen: it is thrown away, not just cut off from edits, or it
				// stayed in memory and came back to be resumed as the run of a
				// circuit that may since have changed.
				this.discardRun();
				if (!this.hasAcDrive) {
					throw new Error(
						later('No source drives the sweep. Set the AC drive of a voltage source to 1.')
					);
				}
				// A sweep and an AC bias point are not the start of a transient: `.ic` does
				// not touch `.dc` or `.ac` in SPICE, and a capacitor pinned at its seeded
				// voltage would be held there at every point of the sweep instead of
				// being an open circuit.
				this.acResult = await runFrequencySweep(
					withoutInitialConditions(compiled.netlist),
					this.acStart,
					this.acStop,
					undefined,
					this.acTaps
				);
				if (this.probes.length === 0) this.autoProbe();
			} else if (this.analysis === 'noise') {
				this.discardRun();
				if (this.probes.length === 0) this.autoProbe();
				const netlist = withoutInitialConditions(compiled.netlist);
				const input = this.noiseSource;
				const started = performance.now();
				const traces: NoiseResult['traces'] = [];
				for (const net of noiseNets(this.activeProbes)) {
					const run = await runNoise(netlist, this.acStart, this.acStop, net, input?.name);
					traces.push({ net, run });
				}
				this.noiseResult = { traces, input, elapsedMs: performance.now() - started };
			} else if (this.analysis === 'dc') {
				this.discardRun();
				const source = this.dcSwept;
				if (!source) {
					throw new Error(
						later('There is no source to sweep. Add a voltage source, current source, battery or supply.')
					);
				}
				const plan = this.dcPlan;
				if ('error' in plan) throw new Error(plan.error);
				this.dcResult = await runDcSweep(
					withoutInitialConditions(compiled.netlist),
					source.name,
					plan.values
				);
				if (this.probes.length === 0 && this.dcCurrents.length === 0) this.autoProbe();
			} else {
				this.discardRun();
				// At least a couple of hundred points per window, so a flat trace is a
				// line rather than two dots joined up.
				const acquiring = new Acquisition(compiled.netlist, this.stopTime / 200, {
					onChunk: () => this.absorb(),
					onError: (message, failure) => {
						this.fail(message, failure);
						this.playing = false;
					},
					rate: () => this.playbackRate,
					watched: () => this.watchedSignals(),
					decoded: () => this.decodedSignals(),
					counted: () => this.compiled.readouts.flatMap((readout) => readout.nets),
					passes: () => this.debugger?.passes() ?? false
				});
				this.acquiring = acquiring;
				this.capture = acquiring.capture;
				this.operations = new Map();
				this.forgotten = new Map();
				this.retunes = [];
				this.liveNetlist = compiled.netlist;
				this.ran = { schematic: this.depth === 0 ? this.schematic : this.wholeDrawing().level.schematic, compiled };
				this.capture.average(compiled.meters, compiled.supplies);
				const names = acquiring.capture;
				this.capture.tallies = new Map(compiled.readouts.map((readout) => [readout.name, readout.start(names)]));
				this.dials = dialled([], 0, [...compiled.meters, ...compiled.supplies]);
				this.mcuNames = [...devicesOfType(compiled.netlist, 'mcu'), ...devicesOfType(compiled.netlist, 'pico')];
				this.busNames = devicesOfType(compiled.netlist, 'bus_adapter');
				this.busLogs = {};
				this.lcdNames = [...devicesOfType(compiled.netlist, 'i2c_lcd'), ...devicesOfType(compiled.netlist, 'char_lcd')];
				this.glasses = compiled.glasses;
				this.lcdHistory = new Map();
				this.matrixNames = [...devicesOfType(compiled.netlist, 'max7219'), ...devicesOfType(compiled.netlist, 'tm1637').map(tm1637Part), ...devicesOfType(compiled.netlist, 'stepper').map(stepperPart)];
				this.matrixHistory = new Map();
				this.oledNames = devicesOfType(compiled.netlist, 'i2c_oled').map(oledPart);
				this.oledHistory = new Map();
				this.pixelNames = devicesOfType(compiled.netlist, 'ws2812').map(pixelsPart);
				this.pixelHistory = new Map();
				this.dhtNames = devicesOfType(compiled.netlist, 'dht22').map(dhtPart);
				this.dhtHistory = new Map();
				this.dsNames = devicesOfType(compiled.netlist, 'ds18b20').map(dsPart);
				this.dsHistory = new Map();
				this.buzzerNames = devicesOfType(compiled.netlist, 'buzzer').map(buzzerPart);
				this.buzzerTracks = new Map();
				this.servoReads = new Map(
					servoParts(compiled.netlist).map((name) => [name, null] as [string, ServoFrame | null])
				);
				this.servoHistory = new Map();
				this.held = null;
				this.absorb();
				if (this.probes.length === 0) this.autoProbe();
				this.debugger?.begin(acquiring);
				this.playing = true;
				this.putDownTool();
				if (options.single) acquiring.startSingle(this.stopTime);
				else acquiring.start();
			}
			void this.traceCurves();
		} catch (cause) {
			this.fail(
				cause instanceof Error ? cause.message : String(cause),
				cause instanceof EngineError ? cause.failure : null
			);
			if (this.analysis === 'frequency') this.acResult = null;
			else if (this.analysis === 'noise') this.noiseResult = null;
			else if (this.analysis === 'dc') this.dcResult = null;
			else this.discardRun();
		} finally {
			this.running = false;
		}
	}

	/** Trace the curves of every curve tracer on the drawing, as it is now. */
	async traceCurves(): Promise<void> {
		const tracers = this.schematic.instances.filter((instance) => instance.kind === TRACER_KIND);
		const compiled = this.compiled;
		if (tracers.length === 0) return;
		const turn = ++this.traceTurn;
		// A tab gone offline, or older than what is now served, cannot fetch the tracer.
		const code = await import('./tracer').catch(() => null);
		const traces = new Map<string, ShownCurves>();
		for (const instance of tracers) {
			// Read before the trace is waited for: an edit meanwhile is of another circuit.
			const of = { netlist: compiled.netlist, settings: JSON.stringify(instance.params) };
			const traced = code
				? await code.traceCurves(compiled, instance).catch((cause: unknown) => ({
						refused: cause instanceof Error ? cause.message : String(cause)
					}))
				: { refused: later('Cannot load this view. Reload the page.') };
			traces.set(instance.name, { mode: 'curves', stamp: turn, traced, of });
		}
		// A trace asked for since is of a newer circuit.
		if (turn === this.traceTurn) this.traces = traces;
	}
	private traceTurn = 0;

	/** Sweep one window and stop, the way a scope catches a single event. */
	single(): void {
		void this.run({ single: true });
	}

	/** Take what has been acquired so far and put it where the screen reads it. */
	private absorb(): void {
		const capture = this.capture;
		const acquiring = this.acquiring;
		if (!capture || !acquiring) return;
		capture.tap(this.currentProbes.map(({ key, terms }) => ({ key, terms })));
		this.result = capture.run();
		this.readMcus(acquiring);
		this.readLoose(acquiring);
		this.readBuses(acquiring);
		this.readDisplays(acquiring);
		this.readBuzzers(acquiring);
		this.readServos(acquiring);
		// While the sweep is going, the instant on the drawing is the newest one
		// there is. Stopped, it stays where it was left, to be measured.
		if (acquiring.sweeping) {
			const from = this.playbackTime;
			this.playbackTime = capture.now;
			this.sound(from, capture.now);
			this.readMeters();
			return;
		}
		this.hush();
		const ended = this.playing;
		this.playing = false;
		if (ended) {
			this.playbackTime = capture.now;
			this.debugger?.rest();
		}
		this.readMeters(true);
		// A single sweep that has finished is a window with two ends, which is the
		// only shape a tolerance band fits: every sample of it can be put beside the
		// same instant of another run. A sweep that is still rolling has no such
		// axis to compare against.
		if (ended && !acquiring.halted && acquiring.single && this.sweepCount > 0) void this.sweepTolerances();
	}

	/**
	 * Type into a microcontroller's serial monitor: `text` and the line ending
	 * go out of the USB-serial converter on `port` at `baud`, from the instant the run
	 * has reached. False when there is no transient run to send them into.
	 */
	sendSerial(mcu: string, port: number, text: string, ending: LineEnding, baud: number): boolean {
		const acquiring = this.acquiring;
		if (!acquiring || this.analysis !== 'transient') return false;
		const bytes = serialBytes(text, ending);
		if (bytes.length === 0) return false;
		return acquiring.sendSerial(usbSerialName(mcu, port), bytes, baud);
	}

	/** Have a bus master send what its settings say, from the instant the run has reached. */
	sendBus(part: Instance): boolean {
		const acquiring = this.acquiring;
		if (!acquiring || this.analysis !== 'transient') return false;
		const { request, bad } = busRequest(part.kind, part.params);
		return !bad && acquiring.sendBus(part.name, request);
	}

	private readBuses(acquiring: Acquisition): void {
		for (const name of this.busNames) {
			const log = acquiring.transfers(name, this.busLogs[name]?.version ?? 0);
			if (log) this.busLogs = { ...this.busLogs, [name]: log };
		}
	}

	/**
	 * Take each chip's pins that only the circuit holds, and say which of the
	 * ones its program has read since the last frame nothing does.
	 */
	private readLoose(acquiring: Acquisition): void {
		if (!this.ran?.compiled.mcus?.size) return;
		const { schematic, compiled } = this.ran;
		const loose = new Set<string>();
		const reads: { key: string; device: string; port: string; analog: boolean }[] = [];
		for (const [device, { instance }] of this.ran.compiled.mcus) {
			// A converter input on no port never drives anything.
			for (const leg of onlyMeasured(instance)) loose.add(pinKey(instance.id, leg));
			const pins = acquiring.loosePins(device);
			if (!pins) continue;
			for (const port of pins.loose) {
				const key = portKey(compiled, device, port);
				if (key !== null) loose.add(key);
			}
			for (const [ports, analog] of [[pins.read, false], [pins.converted, true]] as const) {
				for (const port of ports) {
					const key = portKey(compiled, device, port);
					if (key !== null) reads.push({ key, device, port, analog });
				}
			}
		}
		const unsaid = reads.filter(({ key }) => !this.looseReads.has(key));
		const changed = loose.size !== this.loosePins.size || [...loose].some((key) => !this.loosePins.has(key));
		if (changed) this.loosePins = loose;

		const time = this.result?.time.at(-1) ?? 0;
		const closed = new Set(closedByHand(this.handsAt(time)));
		for (const instance of schematic.instances) {
			if (SINGLE_CONTACTS.has(instance.kind) && isClosedAt(instance, time, this.operationsOf(instance.id))) {
				closed.add(instance.id);
			}
		}
		for (const { key, device, port, analog } of unsaid) {
			const warning = looseWarning(schematic, compiled, device, port, analog, closed, loose);
			if (warning !== null && !this.looseReads.has(key)) {
				this.looseReads = new Map(this.looseReads).set(key, warning);
			}
		}

		const seen = `${[...loose].sort().join(',')}|${[...closed].sort().join(',')}`;
		if (seen === this.looseSeen) return;
		this.looseSeen = seen;
		const floating = compiled.floatingAt(closed, loose);
		const nets = [...loose].map((key) => compiled.connectivity.netOfPin.get(key));
		this.looseNets = new Set(nets.filter((net): net is number => net !== undefined && floating.has(net)));
	}

	/**
	 * Top up each microcontroller's log with what it has sent since the last
	 * frame. Only a log that changed is replaced, so a chip with nothing to say
	 * costs the screen nothing.
	 */
	private readMcus(acquiring: Acquisition): void {
		for (const name of this.mcuNames) {
			const log = this.mcuLogs[name] ?? {
				text: [],
				lines: [],
				bytes: 0,
				notices: [],
				fault: null,
				listening: []
			};
			const state = acquiring.mcuState(name, log.bytes);
			if (
				!state ||
				(state.serial.length === 0 &&
					state.notices.length === log.notices.length &&
					(state.fault === null) === (log.fault === null) &&
					state.listening.every((baud, port) => baud === (log.listening[port] ?? null)))
			) {
				continue;
			}
			this.mcuLogs[name] = {
				text: state.listening.map((_, n) => appendSerial(log.text[n] ?? '', state.serial.filter(({ port = 0 }) => port === n).map((b) => b.byte))),
				lines: state.listening.map((_, n) => (log.lines[n] ?? 0) + state.serial.filter(({ port = 0, byte }) => port === n && byte === 0x0a).length),
				bytes: state.sent,
				notices: state.notices,
				fault: state.fault,
				listening: state.listening
			};
		}
	}

	/**
	 * Add a frame to each LCD's history where what it shows has changed. Polled
	 * once a piece of the run, so a change is placed at the instant the engine
	 * had the module up to, not at the instant it happened; for a display that
	 * is a frame of the run at most.
	 */
	private readDisplays(acquiring: Acquisition): void {
		for (const name of this.lcdNames) {
			const state = acquiring.lcdState(name);
			if (!state) continue;
			const glass = this.glasses.find((g) => g.name === name);
			if (glass) {
				const volts = (node: string) => acquiring.capture.latest(`v(${node})`);
				state.backlight = acquiring.capture.latestCurrent(`${name}:backlight`) > BACKLIGHT_ON;
				state.contrast = lcdContrast(volts(glass.vdd) - volts(glass.vo));
			}
			const history = this.lcdHistory.get(name) ?? [];
			const last = history[history.length - 1];
			// A sketch rewriting the same text ten times a second changes nothing
			// worth a frame.
			// The backlight and the contrast are the circuit's, and change with no write.
			if (last && ((last.version === state.version && last.backlight === state.backlight && last.contrast === state.contrast) || sameGlass(last, state))) continue;
			history.push(state);
			if (history.length > LCD_HISTORY) history.splice(0, history.length - LCD_HISTORY);
			this.lcdHistory.set(name, history);
		}
		// A matrix's driver is on the nets, not inside a chip, so it is as far
		// on as the run, and says when its registers last changed: its frames
		// are placed at that instant.
		for (const name of this.matrixNames) {
			const state = acquiring.max7219State(name) ?? acquiring.tm1637State(name) ?? acquiring.stepperState(name);
			if (!state) continue;
			// Said once: what the motor does after is the shaft's to show.
			const { fast } = state as Partial<StepperFrame>;
			if (fast && !(name in this.stalls)) this.stalls = { ...this.stalls, [name]: fast };
			const history = this.matrixHistory.get(name) ?? [];
			const last = history[history.length - 1];
			if (last && (last.version === state.version || sameMatrix(last, state))) continue;
			history.push(state);
			if (history.length > MATRIX_HISTORY) history.splice(0, history.length - MATRIX_HISTORY);
			this.matrixHistory.set(name, history);
		}
		for (const name of this.oledNames) {
			const history = this.oledHistory.get(name) ?? [];
			const last = history[history.length - 1];
			const state = acquiring.oledState(oledDevice(name), last?.look);
			if (!state || (last && last.look === state.look && last.powered === state.powered && last.on === state.on && last.pump === state.pump)) continue;
			// The same picture with something else changed: the supply of a dark one, say.
			history.push(last?.look === state.look ? { ...state, pixels: last.pixels } : state);
			if (history.length > OLED_HISTORY) history.splice(0, history.length - OLED_HISTORY);
			this.oledHistory.set(name, history);
		}
		for (const name of this.pixelNames) {
			const state = acquiring.ws2812State(pixelsDevice(name));
			if (!state) continue;
			const history = this.pixelHistory.get(name) ?? [];
			const last = history[history.length - 1];
			if (last && samePixels(last, state)) continue;
			// Bits counted since the last change, with the same colours as before: seen now, not then.
			history.push(last?.version === state.version ? { ...state, time: acquiring.time } : state);
			if (history.length > PIXEL_HISTORY) history.splice(0, history.length - PIXEL_HISTORY);
			this.pixelHistory.set(name, history);
		}
		for (const name of this.dhtNames) {
			const state = acquiring.dht22State(dhtDevice(name));
			if (!state) continue;
			const history = this.dhtHistory.get(name) ?? [];
			if (history[history.length - 1]?.version === state.version) continue;
			history.push(state);
			if (history.length > DHT_HISTORY) history.splice(0, history.length - DHT_HISTORY);
			this.dhtHistory.set(name, history);
		}
		for (const name of this.dsNames) {
			const state = acquiring.ds18b20State(dsDevice(name));
			if (!state) continue;
			const history = this.dsHistory.get(name) ?? [];
			if (history[history.length - 1]?.version === state.version) continue;
			history.push(state);
			if (history.length > DS_HISTORY) history.splice(0, history.length - DS_HISTORY);
			this.dsHistory.set(name, history);
		}
	}

	/**
	 * Add each buzzer's new tones to its track. Polled once a piece of the
	 * run, like the displays; a tone is placed where the engine timed its
	 * edges, not where the poll found it.
	 */
	private readBuzzers(acquiring: Acquisition): void {
		for (const name of this.buzzerNames) {
			const track = this.buzzerTracks.get(name) ?? emptyTrack();
			const state = acquiring.buzzerState(buzzerDevice(name), track.finished);
			if (!state) continue;
			this.buzzerTracks.set(name, absorbTones(track, state));
		}
	}

	/** Play the stretch from `from` to `to` the run has just covered. */
	private sound(from: number, to: number): void {
		const now = performance.now();
		const wall = this.movedAt === null ? 0 : (now - this.movedAt) / 1000;
		this.movedAt = now;
		if (this.soundOn && this.buzzerNames.length > 0) {
			this.speaker.play(this.buzzerTracks, from, to, wall);
		}
	}

	/** Add a frame to each servo's history where its horn moved or its pulse changed. */
	private readServos(acquiring: Acquisition): void {
		for (const [name, previous] of this.servoReads) {
			const state = acquiring.servoState(servoDeviceName(name));
			if (!state) continue;
			const history = this.servoHistory.get(name) ?? [];
			recordServo(history, state, previous);
			this.servoHistory.set(name, history);
			this.servoReads.set(name, state);
		}
	}

	/**
	 * Each meter's function and jack and each supply's knobs, which not every
	 * netlist shows: volts DC and AC are one circuit.
	 */
	get meterDials(): string {
		const { meters, supplies } = this.compiled;
		return [
			...meters.map((meter) => `${meter.name} ${meter.mode} ${meter.jack}`),
			...supplies.map(({ name, channels }) => `${name} ${channels.map((c) => `${c.voltage} ${c.limit} ${c.on}`).join(' ')}`)
		].join();
	}

	/**
	 * Read the multimeters and the supplies at the playback instant: four times
	 * a second while the run goes, as a real one does, and at once when it
	 * rests. A turn of a knob starts its average again, and an instant solved
	 * with the knob elsewhere has no reading.
	 */
	readMeters(now = false): void {
		const { meters, supplies } = this.compiled;
		const run = this.result;
		const { readouts } = this.compiled;
		if (meters.length + supplies.length + readouts.length === 0 || !run) return;
		const wall = performance.now();
		if (!now && wall - this.metersReadAt < 1000 / METER_RATE) return;
		this.metersReadAt = wall;
		const time = this.playbackTime;
		// A turn not yet carried into the run lands at the instant it has reached.
		if (this.acquiring) this.dials = dialled(this.dials, this.acquiring.time, [...meters, ...supplies]);
		const readings = new Map<string, InstrumentReading>();
		for (const meter of meters) {
			const since = dialSince(this.dials, meter, time);
			if (since === null) continue;
			const before = this.meterReadings.get(meter.name);
			const last = before && 'beep' in before ? before : null;
			const reading = readMeter(meter, run, since, time, last, this.capture?.meterHistory);
			if (reading) readings.set(meter.name, reading);
		}
		for (const supply of supplies) {
			const since = dialSince(this.dials, supply, time);
			if (since === null) continue;
			const reading = readSupply(supply, run, since, time, this.capture?.meterHistory);
			if (reading) readings.set(supply.name, reading);
		}
		for (const readout of readouts) {
			const tally = this.capture?.tallies.get(readout.name);
			const shown = tally && readout.show(tally, time);
			if (shown) readings.set(readout.name, shown);
		}
		this.meterReadings = readings;
	}

	/**
	 * A servo as the run had it at the playback instant, or null with no run
	 * or before the run has read it. Reactive through the result and the
	 * playback instant, which move whenever its history can have.
	 */
	servoAt(name: string): ServoFrame | null {
		if (!this.result || this.analysis !== 'transient') return null;
		return servoAt(this.servoHistory.get(name) ?? [], this.playbackTime);
	}

	/** What addressable LEDs showed at the playback instant, or null with no run. Reactive as `servoAt` is. */
	pixelsAt(name: string): PixelFrame | null {
		if (!this.result || this.analysis !== 'transient') return null;
		return frameAt(this.pixelHistory.get(name) ?? [], this.playbackTime);
	}

	/** What an OLED showed at the playback instant, or null with no run. Reactive as `servoAt` is. */
	oledAt(name: string): OledFrame | null {
		if (!this.result || this.analysis !== 'transient') return null;
		return frameAt(this.oledHistory.get(name) ?? [], this.playbackTime);
	}

	/** What a DHT22 had done by the playback instant, or null with no run. Reactive as `servoAt` is. */
	dhtAt(name: string): DhtFrame | null {
		if (!this.result || this.analysis !== 'transient') return null;
		return frameAt(this.dhtHistory.get(name) ?? [], this.playbackTime);
	}

	/** What a DS18B20 had done by then, the same way. */
	dsAt(name: string): DsFrame | null {
		if (!this.result || this.analysis !== 'transient') return null;
		return frameAt(this.dsHistory.get(name) ?? [], this.playbackTime);
	}

	private discardRun(): void {
		this.runGeneration++;
		this.speaker.release();
		this.movedAt = null;
		this.buzzerNames = [];
		this.buzzerTracks = new Map();
		this.acquiring?.close();
		this.acquiring = null;
		this.debugger?.end();
		this.capture = null;
		this.result = null;
		this.operations = new Map();
		this.forgotten = new Map();
		this.retunes = [];
		this.liveNetlist = null;
		this.mcuLogs = {};
		this.mcuNames = [];
		this.ran = null;
		this.loosePins = new Set();
		this.looseNets = new Set();
		this.looseReads = new Map();
		this.looseSeen = '';
		this.busLogs = {};
		this.busNames = [];
		this.lcdNames = [];
		this.lcdHistory = new Map();
		this.matrixNames = [];
		this.matrixHistory = new Map();
		this.stalls = {};
		this.oledNames = [];
		this.oledHistory = new Map();
		this.pixelNames = [];
		this.pixelHistory = new Map();
		this.dhtNames = [];
		this.dhtHistory = new Map();
		this.dsNames = [];
		this.dsHistory = new Map();
		this.servoReads = new Map();
		this.servoHistory = new Map();
		this.meterReadings = new Map();
		this.traces = new Map();
		this.traceTurn += 1;
		this.metersReadAt = 0;
		this.dials = [];
		this.held = null;
		this.dropBand();
		this.playing = false;
		this.playbackTime = 0;
	}
}

export const app = new AppState();

/** The shape of `app`, for code that takes it rather than importing it. */
export type App = AppState;
export { pointKey };

// The whole editor hangs off this one object, so a hot reload that swaps the
// module leaves the running page holding the old instance — old rules, old bugs,
// with the source on disk saying otherwise. That turns "I fixed it" into "it
// still does it", which is a miserable thing to debug. Reload the page instead.
if (import.meta.hot) {
	import.meta.hot.accept(() => import.meta.hot?.invalidate());
}
