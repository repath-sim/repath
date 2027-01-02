/**
 * The breadboard drawn flat from above: the boards, the Uno beside them, the
 * jumpers and the parts, and on a layer of its own the run shown on them.
 *
 * The board and the parts have the colours they have on a desk, whatever the
 * theme: a white board, red and blue rail lines, a resistor's bands. What the
 * editor adds to them — a net lit on hover, a net a failed solve blames, a
 * mistake on the board — is in the theme's colours, as on the schematic.
 */

import type { Rect, Vec2 } from '../canvas/geometry';
import type { Light, Painter } from '../canvas/painter';
import { voltageColour } from '../schematic/animate';
import { labelPlacement, labelPosition, type Theme } from '../schematic/draw';
import { chipName, type BoardShape } from '../schematic/chip-kinds';
import { SOUND, drawBoardLights, drawFace, drawPixel, pixelsAt, toneText, writeSpeed, type FaceView } from '../schematic/dynamic';
import type { HandState } from '../schematic/hands';
import { BUZZER_KIND, toneAt, type BuzzerTrack } from '../schematic/buzzer';
import { MOTOR_KIND } from '../schematic/motor';
import { RELAY_LED_ON, RELAY_MODULE_KIND } from '../schematic/relay-module';
import { paintMatrix1088, paintRelayArm, paintStepperFlag, paintTm1637 } from './kit-faces';
import { matrix1088Lamps } from './kits';
import type { LcdFrame } from '../schematic/lcd';
import { boltAcross } from '../schematic/burnout';
import { FILAMENT, RGB_CHANNELS, RGB_KIND, lampLevel, ledColour, ledInk, lightLevel, rgbLight, type Burnout } from '../schematic/led';
import { drawLight } from '../schematic/light';
import type { MatrixFrame } from '../schematic/max7219';
import type { OledFrame } from '../schematic/oled';
import type { PixelFrame } from '../schematic/ws2812';
import { chipOf, transformPoint, type Instance, type Point, type Rotation, type Schematic } from '../schematic/model';
import type { ServoFrame } from '../schematic/servo';
import { boardSymbol, symbolGeometry } from '../schematic/symbols';
import { formatWithUnit } from '../units';
import { BAND_INK, resistorBands, type BandColour } from './bands';
import { COLUMNS, HOLES, PITCH, STRIPS, holeOffset, stripOf, type Board, type Strip } from './board';
import { diodeCase } from './diode';
import { dipOf, packageOf, type Dip } from './dip';
import { crackAcross, displayOf, displayOutline, type Display } from './displays';
import { boardPlace, caseKind, footprintFor, liesUnder, pinHole, to220Print, to92Print } from './footprints';
import { holeKey, type Breadboard, type Jumper, type LegEnd, type Placement } from './lower';
import { stripKey, type BoardMistake } from './mistakes';
import type { InstrumentReading } from '../meter';
import { PIXEL, circuitBoard, holderShape, lookOf, moduleOf, type Module } from './modules';
import { LEDMATRIX_KIND } from '../schematic/led-matrix';
import { TM1637_KIND, tm1637Shown } from '../schematic/tm1637';
import { STEPPER_KIND, stepperDegrees } from '../schematic/stepper-motor';
import { frameAt } from '../schematic/lcd';
import { BICOLOUR_KIND, BOARD_COLOURS, HOLE_SIZE, JUMPER_INK, KEY_LIT, flatLensInk, lampInk, lensColour, lensInk, lensLight } from './colours';
import { BUTTON, DIP, DISC, LED, RESISTOR, TO92, TRIMMER, edges, stands } from './bodies';
import { TOGGLE, carrierOf, isCarried, knobAt } from './carriers';
import { paintCarrierPrint } from './carrier-print';
import { caseMarks } from './case-marks';
import { BUZZER, atRest, caseOf, caseOutlines, casePlace, caseThrown, dipState, onCase } from './cases';
import { DIP_KIND, dipCount, dipKeys, dipRest } from '../schematic/dip-switch';
import { paintBoardPrint } from './print';
import { BATTERY_BODY, BOARD_BODY, SNAP_LENGTH, batteryLead, batterySnaps, endPoint, type Table } from './table';
import { CURRENT_DOT, DOT_SPACING } from '../schematic/animate';
import { flagRows, probeFlag, probeName } from './flags';
import { currentDots, type BoardCurrent } from './flow';
import type { CurrentMark } from '../current';
import { jumperPath, segmentDistance, type Body } from './edit';

export { BOARD_COLOURS, HOLE_SIZE, JUMPER_INK };

export interface BreadboardView {
	/** The leads whose current is plotted. */
	currentMarks?: readonly CurrentMark[];
	schematic: Schematic;
	breadboard: Breadboard;
	table: Table;
	theme: Theme;
	/** Every hole and socket, by `holeKey`, to its net. */
	holeNet: ReadonlyMap<string, number>;
	/** The net lit as one: the one under the pointer, or an entry hovered elsewhere. */
	hoverNet: number | null;
	/** What the last failed solve blames. */
	faultNets: ReadonlySet<number>;
	faultParts: ReadonlySet<string>;
	/** Parts and jumpers selected, by id: outlined in the theme's accent. */
	selection?: ReadonlySet<string>;
	/** The mistakes on the board: their strips, parts and jumpers marked. */
	mistakes?: readonly BoardMistake[];
	/** The mistake whose entry is under the pointer, by its id: marked in the accent. */
	hoverMistake?: string | null;
	/** What each curve tracer's glass shows while nothing runs, by name. */
	curves?: ReadonlyMap<string, InstrumentReading>;
	/** What of the table is on the screen: the rest is not painted. All of it without. */
	visible?: Rect;
}

/** The run at the instant shown, for the live layer. */
export interface LiveBoard {
	netVoltage: ReadonlyMap<number, number>;
	voltageRange: { lo: number; hi: number };
	/** Nets at no particular potential, left untinted as the schematic leaves their wires. */
	floating: ReadonlySet<number>;
	instanceCurrent: ReadonlyMap<string, number>;
	segmentCurrent: ReadonlyMap<string, number>;
	burnouts: ReadonlyMap<string, Burnout>;
	time: number;
	/** What the LCDs, the LED matrices, the OLEDs, the addressable LEDs and the servos of the run have shown, by name. */
	displays: ReadonlyMap<string, readonly LcdFrame[]>;
	matrices: ReadonlyMap<string, readonly MatrixFrame[]>;
	oleds?: ReadonlyMap<string, readonly OledFrame[]>;
	pixels?: ReadonlyMap<string, readonly PixelFrame[]>;
	servos: ReadonlyMap<string, readonly ServoFrame[]>;
	/** What each multimeter shows, by name. */
	meters?: ReadonlyMap<string, InstrumentReading>;
	/** The modules that a hand works, by id. */
	hands?: ReadonlyMap<string, HandState>;
	/** What each buzzer has played, by name. */
	buzzers?: ReadonlyMap<string, BuzzerTrack>;
	/** Push buttons held down at this instant, and switches that are thrown. */
	pressed: ReadonlySet<string>;
	/** The bus masters that send at this instant, by id. */
	sending?: ReadonlySet<string>;
	showVoltage: boolean;
	showLight: boolean;
	/** The current's dots, or none with the Current switch off. */
	current?: BoardCurrent | null;
}

/** A millimetre on the table. */
const MM = PITCH / 2.54;

/** How far past its legs a push button is pressed or picked. */
const BUTTON_PAD = 0.3 * PITCH;

/** Screen pixels for a width in world units, since the painter strokes in pixels. */
const px = (painter: Painter, world: number) => world * painter.viewport.scale;

const shapes = new Map<string, Path2D>();

/** A path as it is written, made once: a picture has few that differ, and draws them often. */
function shape(d: string): Path2D {
	let path = shapes.get(d);
	if (!path) shapes.set(d, (path = new Path2D(d)));
	return path;
}

const block = ({ x, y, w, h }: Rect): string => `M${x} ${y} h${w} v${h} h${-w} Z`;
/** A block about the middle of its own frame, its corners cut round. */
const slab = (w: number, h: number, r: number): string =>
	`M${r - w / 2} ${-h / 2} H${w / 2 - r} A${r} ${r} 0 0 1 ${w / 2} ${r - h / 2} V${h / 2 - r} A${r} ${r} 0 0 1 ${w / 2 - r} ${h / 2} H${r - w / 2} A${r} ${r} 0 0 1 ${-w / 2} ${h / 2 - r} V${r - h / 2} A${r} ${r} 0 0 1 ${r - w / 2} ${-h / 2} Z`;
const disc = (r: number): string => `M${-r} 0 A${r} ${r} 0 1 1 ${r} 0 A${r} ${r} 0 1 1 ${-r} 0 Z`;

const DARK = '#000000';
const PALE = '#ffffff';

/**
 * How a body is seen from above. The light is from the top left for everything on the table, whichever way it is
 * turned: what stands there has a soft shadow on the other side, longer the higher it is.
 */
interface Look {
	/** What the editor marks it in, in place of its own edge. */
	fault?: string | null;
	/** How far its shadow falls. */
	high?: number;
	/** The light on it, in its own frame: none for what is small or thin. */
	lit?: Light;
	/** What is on it, under the light. */
	detail?: () => void;
	/** It lies on the table, which is dark: its edge catches the light. */
	onTable?: boolean;
}

/** The light on what is about its own middle, its edge so far from there. */
const about = (reach: number, rod = false): Light => ({ x: 0, y: 0, reach, rod });
const over = ({ x, y, w, h }: Rect): Light => ({ x: x + w / 2, y: y + h / 2, reach: (w + h) / 3 });

/** A body in its own frame: its shadow, its colour, what is on it, the light it is in, and a thin dark edge. */
function drawBody(painter: Painter, at: Point, turn: number, d: string | Path2D, colour: string, { fault, high = 3, lit, detail, onTable }: Look = {}): void {
	const path = typeof d === 'string' ? shape(d) : d;
	// From far out its soft edge is less than a pixel.
	for (const far of painter.viewport.scale >= 0.8 ? [high, high / 2] : [0.8 * high]) painter.transformed({ x: at.x + 0.7 * far, y: at.y + far }, turn, () => painter.fillPath(path, { color: DARK, alpha: 0.13 }));
	painter.transformed(at, turn, () => {
		painter.fillPath(path, { color: colour });
		detail?.();
		if (lit) painter.fillPath(path, { color: PALE, lit });
		painter.strokePath(path, fault ? { color: fault, width: 2 } : { color: onTable ? PALE : DARK, alpha: onTable ? 0.35 : 0.5, width: Math.min(Math.max(px(painter, 1.1), 0.5), 1.4) });
	});
}

/** A diode's case, in the table's units. */
function diodeSize(instance: Instance) {
	const { length, radius, ...colours } = diodeCase(instance);
	return { length: length * MM, radius: radius * MM, ...colours };
}

/** Where a part's legs are drawn, in its footprint's order; null if any is in a hole not on the table. */
export function legPoints(table: Table, placement: Placement, instance: Instance): Point[] | null {
	const footprint = footprintFor(instance);
	if (!footprint) return null;
	const points: Point[] = [];
	for (const leg of footprint.legs) {
		const end: LegEnd | undefined = placement.legs[leg.name];
		const at = end && endPoint(table, end);
		if (!at) return null;
		points.push(at);
	}
	return points;
}

/** Where a two-legged part's body is: halfway between its legs. */
function middle(a: Point, b: Point): Point {
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** The table under the boards: plain, with no grid. */
export function drawTable(painter: Painter, theme: Theme, visible: Rect): void {
	painter.rect(visible, { color: theme.background });
}

/**
 * What the board is painted in, bottom first, each on a canvas of its own. The
 * voltages change all through a run but lie on the board, under the jumpers and
 * the parts, which cover holes: they cannot go on top with the rest of the run.
 */
export const BOARD_LAYERS: Readonly<
	Record<'board' | 'voltages' | 'parts' | 'dynamic', (painter: Painter, view: BreadboardView, live: LiveBoard | null) => void>
> = {
	board: drawBoards,
	voltages: (painter, view, live) => live && drawVoltages(painter, view, live),
	parts: drawParts,
	dynamic: (painter, view, live) => {
		drawModules(painter, view, live);
		if (!live) return;
		drawLive(painter, view, live);
		if (live.current) drawCurrent(painter, live.current);
	}
};

/** The dots that show current, along the jumpers and the legs. */
function drawCurrent(painter: Painter, current: BoardCurrent): void {
	// A board is often seen small, where dots that keep their size run into one another and hide the wire's colour.
	const largest = 0.15 * DOT_SPACING * painter.viewport.scale;
	currentDots(current, (x, y, radius, alpha) => painter.dot({ x, y }, Math.min(radius, largest), { color: CURRENT_DOT, alpha }));
}

/** Whether a box on the table is on the screen, with the shadow and the name by it. */
const seen = ({ visible }: BreadboardView, box: Rect): boolean => {
	const pad = 2 * PITCH;
	return !visible || !apart(visible, { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad });
};

const boardBox = (board: Board): Rect => ({ ...BOARD_BODY, x: board.x + BOARD_BODY.x, y: board.y + BOARD_BODY.y });

/** The bare boards. */
export function drawBoards(painter: Painter, view: BreadboardView): void {
	for (const board of view.breadboard.boards) if (seen(view, boardBox(board))) drawBoard(painter, view, board);
}

/**
 * Where the arrow of a lead's current goes: beside its hole or socket, on the
 * side away from the part, pointing in. Null for a lead that is not plugged in.
 */
export function leadArrow(
	table: Table,
	breadboard: Breadboard,
	instance: Instance,
	pin: string
): { at: Point; arrow: [Point, Point, Point]; socket: boolean } | null {
	const socket = table.holders.has(instance.id);
	const placement = breadboard.placements.find((p) => p.part === instance.id);
	const leg = footprintFor(instance)?.legs.find((l) => l.pin === pin);
	const end = socket ? { on: instance.id, hole: pin } : leg && placement?.legs[leg.name];
	const at = end && endPoint(table, end);
	if (!at) return null;
	const body = partBody(table, placement, instance)?.bounds;
	const centre = body ? { x: body.x + body.w / 2, y: body.y + body.h / 2 } : at;
	const length = Math.hypot(at.x - centre.x, at.y - centre.y);
	// A lead under the middle of its part has no side away from it: from above, then.
	const [ux, uy] = length > 1e-6 ? [(at.x - centre.x) / length, (at.y - centre.y) / length] : [0, -1];
	const back = (along: number, across: number): Point => ({
		x: at.x + (ux * along - uy * across) * PITCH,
		y: at.y + (uy * along + ux * across) * PITCH
	});
	return { at, arrow: [back(0.3, 0), back(1.05, 0.42), back(1.05, -0.42)], socket };
}

function drawCurrentMarks(painter: Painter, view: BreadboardView): void {
	for (const mark of view.currentMarks ?? []) {
		const instance = view.schematic.instances.find((i) => i.id === mark.instance);
		const found = instance && leadArrow(view.table, view.breadboard, instance, mark.pin);
		if (!found) continue;
		const [tip, left, right] = found.arrow;
		const path = new Path2D();
		path.moveTo(tip.x, tip.y);
		path.lineTo(left.x, left.y);
		path.lineTo(right.x, right.y);
		path.closePath();
		painter.fillPath(path, { color: mark.colour });
		// An edge in the board's own colour: the arrow crosses holes, legs and jumpers.
		painter.strokePath(path, { color: view.theme.background, width: 1 });
	}
}

/** What is on the boards and beside them: the Uno, the jumpers and the parts. */
export function drawParts(painter: Painter, view: BreadboardView): void {
	for (const [id, at] of view.table.holders) {
		const instance = view.schematic.instances.find((i) => i.id === id);
		const body = instance && partBody(view.table, undefined, instance);
		if (body && seen(view, body.bounds)) drawHolder(painter, view, instance, at);
	}
	const instances = new Map(view.schematic.instances.map((i) => [i.id, i] as const));
	// What lies low, then what stands over it, then the batteries with their leads, and the jumpers, which go over all of it.
	const layer = (kind: string) => (kind === 'battery' ? 2 : liesUnder(kind) ? 0 : 1);
	for (const on of [0, 1, 2]) {
		for (const placement of view.breadboard.placements) {
			const instance = instances.get(placement.part);
			if (!instance || instance.kind === 'probe' || layer(instance.kind) !== on) continue;
			// A battery's leads go to where it is not.
			const body = view.visible && on !== 2 && partBody(view.table, placement, instance);
			if (!body || seen(view, body.bounds)) drawPart(painter, view, placement, instance);
		}
	}
	drawJumpers(painter, view, view.breadboard.jumpers);
	drawNames(painter, view, instances);
	drawProbes(painter, view, instances);
	drawCurrentMarks(painter, view);
	if (!view.selection?.size) return;
	const placements = new Map(view.breadboard.placements.map((p) => [p.part, p] as const));
	for (const id of view.selection) {
		const instance = instances.get(id);
		const body = instance && partBody(view.table, placements.get(id), instance, painter.viewport.scale);
		if (!body) continue;
		const pad = 0.2 * PITCH;
		const { x, y, w, h } = body.bounds;
		painter.rect({ x: x - pad, y: y - pad, w: w + 2 * pad, h: h + 2 * pad }, undefined, {
			color: view.theme.accent,
			width: 1.5,
			dash: [4, 3]
		});
	}
}

/** What the mistakes that `has` picks are marked in: the accent for the one hovered, else the warning colour. */
function mistakeColour(view: BreadboardView, has: (mistake: BoardMistake) => boolean): string | null {
	let colour: string | null = null;
	for (const mistake of view.mistakes ?? []) {
		if (!has(mistake)) continue;
		if (mistake.id === view.hoverMistake) return view.theme.accent;
		colour = view.theme.warn;
	}
	return colour;
}

/**
 * What a strip is drawn in where the editor marks it, by its net and its
 * `stripKey`: lit on hover, blamed by a failed solve, or named by a mistake.
 */
function marked(view: BreadboardView, net: number | undefined, strip: string): string | null {
	if (net !== undefined && net === view.hoverNet) return view.theme.accent;
	const mistake = mistakeColour(view, (m) => m.strips.includes(strip));
	if (mistake === view.theme.accent) return mistake;
	if (net !== undefined && view.faultNets.has(net)) return view.theme.danger;
	return mistake;
}

/** What a part or a jumper is outlined in: blamed by a failed solve, or named by a mistake. */
function partMark(view: BreadboardView, id: string): string | null {
	const mistake = mistakeColour(view, (m) => m.marks.includes(id));
	if (mistake === view.theme.accent) return mistake;
	return view.faultParts.has(id) ? view.theme.danger : mistake;
}

function drawBoard(painter: Painter, view: BreadboardView, board: Board): void {
	const at = (x: number, y: number): Vec2 => ({ x: board.x + x * PITCH, y: board.y + y * PITCH });
	const { x, y, w, h } = boardBox(board);
	painter.rect({ x, y, w, h }, { color: BOARD_COLOURS.plastic }, { color: BOARD_COLOURS.edge, width: 1 });
	// Its edge, and the channel a chip straddles between e and f, in the light from the top left.
	const channel = { ...at(-0.5, 8.15), w: COLUMNS * PITCH, h: 0.7 * PITCH };
	painter.rect(channel, { color: BOARD_COLOURS.channel });
	const line = (color: string, x1: number, y1: number, x2: number, y2: number, alpha = 1) => painter.line({ x: x1, y: y1 }, { x: x2, y: y2 }, { color, alpha, width: px(painter, 2), cap: 'butt' });
	line(PALE, x + 1, y + 1, x + w, y + 1);
	line(PALE, x + 1, y, x + 1, y + h);
	line(BOARD_COLOURS.edge, x, y + h - 1, x + w, y + h - 1);
	line(BOARD_COLOURS.edge, x + w - 1, y, x + w - 1, y + h);
	line(DARK, channel.x, channel.y + 1, channel.x + channel.w, channel.y + 1, 0.16);
	line(PALE, channel.x, channel.y + channel.h + 1, channel.x + channel.w, channel.y + channel.h + 1);

	paintBoardPrint(painter, board, { maxSize: 12 });

	// A marked strip is outlined whole: what is connected to this, or what is wrong.
	const colours = new Map<string, string>();
	for (const strip of STRIPS) {
		const colour = marked(view, view.holeNet.get(holeKey(board.id, strip.holes[0])), stripKey(board.id, strip.name));
		if (!colour) continue;
		outlineStrip(painter, board, strip, colour);
		for (const hole of strip.holes) colours.set(hole, colour);
	}

	const half = HOLE_SIZE / 2;
	// The mouth of each hole slopes in. Too small to see from far out.
	if (painter.viewport.scale >= 0.6) {
		for (const [by, color] of [[1.1, PALE], [-0.7, '#b6bcc6']] as const) painter.transformed({ x: board.x + by, y: board.y + by }, 0, () => painter.fillPath(shape(MOUTHS), { color }));
	}
	for (const name of HOLES) {
		const offset = holeOffset(name)!;
		const colour = colours.get(name) ?? BOARD_COLOURS.hole;
		painter.rect(
			{ x: board.x + offset.x - half, y: board.y + offset.y - half, w: HOLE_SIZE, h: HOLE_SIZE },
			{ color: colour }
		);
	}
}

/** Every hole of a board, a little larger than it is. */
const MOUTHS = HOLES.map((name) => {
	const { x, y } = holeOffset(name)!;
	const side = HOLE_SIZE + 1.6;
	return block({ x: x - side / 2, y: y - side / 2, w: side, h: side });
}).join('');

const STRIP_BY_NAME = new Map(STRIPS.map((strip) => [strip.name, strip] as const));
/** The strip each hole is in, by name. */
const STRIP_OF = new Map(STRIPS.flatMap((strip) => strip.holes.map((hole) => [hole, strip.name] as const)));

function outlineStrip(painter: Painter, board: Board, strip: Strip, colour: string, width = 1.5): void {
	const first = holeOffset(strip.holes[0])!;
	const last = holeOffset(strip.holes[strip.holes.length - 1])!;
	const pad = 0.42 * PITCH;
	const x = board.x + Math.min(first.x, last.x) - pad;
	const y = board.y + Math.min(first.y, last.y) - pad;
	painter.rect(
		{ x, y, w: Math.abs(last.x - first.x) + 2 * pad, h: Math.abs(last.y - first.y) + 2 * pad },
		undefined,
		{ color: colour, width }
	);
}

/**
 * Mark where an end would go, while a part or a jumper is being dragged: the
 * whole strip a hole is in, so where it connects is seen before it is let go,
 * or the socket alone. `colour` is the theme's accent, or its danger colour
 * for a hole that would refuse it.
 */
export function markEnd(painter: Painter, view: BreadboardView, end: LegEnd, colour: string): void {
	const at = endPoint(view.table, end);
	if (!at || !('on' in end)) return;
	const board = view.breadboard.boards.find((b) => b.id === end.on);
	const strip = board && STRIP_BY_NAME.get(stripOf(end.hole) ?? '');
	if (board && strip) outlineStrip(painter, board, strip, colour, 2);
	const half = HOLE_SIZE;
	painter.rect({ x: at.x - half, y: at.y - half, w: 2 * half, h: 2 * half }, undefined, { color: colour, width: 2 });
}

/** A circuit board from above, and what stands on it. */
function drawArt(painter: Painter, board: BoardShape, colour: string, at: Point, turn: number, fault: string | null): void {
	board.art.strokes.forEach((d, i) => {
		const paint = i === 0 ? colour : board.art.paint[i];
		if (!paint) return;
		if (typeof paint === 'string') drawBody(painter, at, turn, d, paint, i === 0 ? { fault, high: 5, lit: over(board.body), onTable: !board.plugs } : { high: 2 });
		else painter.transformed(at, turn, () => painter.strokePath(shape(d), { color: paint[0], width: px(painter, paint[1]), cap: 'butt' }));
	});
	for (const [d, paint] of board.art.over ?? []) drawBody(painter, at, turn, d, paint, { high: 4 });
	painter.transformed(at, turn, () => {
		for (const d of board.art.fills) painter.fillPath(shape(d), { color: BOARD_COLOURS.brass });
		// Its LEDs, with no light in them.
		for (const { x, y } of board.lights) painter.rect({ x: x - 6, y: y - 3.5, w: 12, h: 7 }, { color: BOARD_COLOURS.silk, alpha: 0.75 });
	});
}

/** What is printed on a part beside the board is in. Its USB socket is steel, and marked in black. */
const inkOf = (module: Module | undefined): string => module?.ink ?? BOARD_COLOURS.silk;

/** What the modules show of a run, as `drawFace` reads it. */
export function facesOf(live: LiveBoard | null, ink: string, curves?: BreadboardView['curves']): FaceView {
	return {
		displays: live?.displays ?? new Map(),
		matrices: live?.matrices,
		oleds: live?.oleds,
		servos: live?.servos ?? new Map(),
		meters: live ? live.meters : curves,
		hands: live?.hands,
		time: live?.time ?? 0,
		ink,
		selection: new Set<string>(),
		selectionColour: ink
	};
}

/** A module's part in its symbol's own frame: how it is turned on the schematic is nothing to the board. */
export const uprightOf = (instance: Instance): Instance => ({ ...instance, x: 0, y: 0, rotation: 0, mirrored: false });

/**
 * What the modules beside the board show, at the instant shown: with no run,
 * a servo's horn where every servo starts.
 */
function drawModules(painter: Painter, view: BreadboardView, live: LiveBoard | null): void {
	const instances = new Map(view.schematic.instances.map((i) => [i.id, i] as const));
	for (const [id, at] of view.table.holders) {
		const instance = instances.get(id);
		const module = instance && moduleOf(lookOf(instance));
		if (!instance || !module) continue;
		const ink = inkOf(module);
		if (module.pixels) {
			const colours = live && pixelsAt(live, instance.name);
			for (const [i, spot] of module.pixels.entries()) {
				const middle = { x: at.x + spot.x, y: at.y + spot.y };
				painter.circle(middle, PIXEL.window, { color: '#cfd3c4' }, { color: DARK, alpha: 0.5, width: 1 });
				if (colours) drawPixel(painter, middle, colours[i] ?? 0, PIXEL.window);
			}
			continue;
		}
		// The LEDs on a module's board, and a relay module's contact where it is at the instant.
		for (const light of module.lights) {
			const lit = live?.showLight ? lightLevel(live.segmentCurrent.get(`${id}:${light.name}`) ?? 0) : 0;
			if (lit > 0) painter.circle({ x: at.x + light.x, y: at.y + light.y }, 0.9 * MM, { color: lampInk(ledColour(light.colour).rgb, lit) });
		}
		if (instance.kind === LEDMATRIX_KIND) painter.transformed(at, 0, () => drawMatrixModule(painter, live, id));
		if (instance.kind === TM1637_KIND) painter.transformed(at, 0, () => drawDigitModule(painter, live, instance.name));
		if (instance.kind === STEPPER_KIND) {
			const frame = live && frameAt(live.matrices.get(instance.name) ?? [], live.time);
			painter.transformed(at, 0, () => paintStepperFlag(painter, frame ? stepperDegrees(frame) : 0, BOARD_COLOURS.silk));
		}
		const { sensed } = module;
		if (sensed) painter.transformed(at, 0, () => sensed(painter, instance.params, live !== null, ink));
		if (instance.kind === RELAY_MODULE_KIND) {
			const closed = (live?.segmentCurrent.get(`${id}:IN`) ?? 0) > RELAY_LED_ON;
			painter.transformed(at, 0, () => paintRelayArm(painter, closed, BOARD_COLOURS.silk));
		}
		const { dial, face, knobs = [], keys = [] } = module;
		for (const knob of dial ? [dial, ...knobs] : knobs) painter.transformed({ x: at.x + knob.x, y: at.y + knob.y }, knob.turn(instance.params), () => painter.strokePath(new Path2D(knob.grip), { color: BOARD_COLOURS.silk, width: 1.5 }));
		for (const { x, y, w, h, on } of keys) if (on(instance.params)) painter.rect({ x: at.x + x, y: at.y + y, w, h }, { color: KEY_LIT });
		if (!face) continue;
		if (instance.kind === MOTOR_KIND) {
			// Text is placed on the screen and not in a part's frame, so it is told its own size.
			const sensed = live?.segmentCurrent.get(`${id}:speed`);
			if (sensed !== undefined) writeSpeed(painter, sensed, { x: at.x + face.x, y: at.y + face.y }, 'center', ink, face.scale);
			continue;
		}
		painter.enlarged({ x: at.x + face.x, y: at.y + face.y }, face.scale, () =>
			drawFace(painter, { ...facesOf(live, ink, view.curves), times: face.scale }, uprightOf(instance))
		);
	}
}

/** How large a pin's name is in large print: two of them are a pitch apart. */
const LARGE_NAME = 17;

/** A part that holds sockets: an Uno's board art as the schematic draws it, unturned, or a module's own. */
function drawHolder(painter: Painter, view: BreadboardView, instance: Instance, at: Point): void {
	const scale = painter.viewport.scale;
	const module = moduleOf(lookOf(instance));
	const shape = holderShape(lookOf(instance));
	if (!shape) return;
	const colour = inkOf(module);
	const [board] = shape.art.paint;
	drawArt(painter, shape, typeof board === 'string' ? board : BOARD_COLOURS.pcb, at, 0, partMark(view, instance.id));
	// A socket is a dark mouth in black plastic, the next to it a pitch on.
	for (const name of module?.casing ? [] : Object.keys(shape.pins)) {
		const hole = pinHole(shape, name)!;
		const [x, y] = [at.x + hole.x, at.y + hole.y];
		if (!module?.bare?.includes(name)) painter.rect({ x: x - 10, y: y - 9, w: 20, h: 18 }, { color: BOARD_COLOURS.header });
		painter.rect({ x: x - 4, y: y - 4, w: 8, h: 8 }, { color: BOARD_COLOURS.mark });
		painter.rect({ x: x - 3, y: y - 3, w: 6, h: 6 }, { color: DARK });
	}
	const { labels } = boardSymbol(module?.largeNames ? { ...shape, silkscreen: {} } : shape);
	for (const label of labels) {
		const place = labelPosition(label, 0);
		painter.text(
			label.text,
			{ x: at.x + place.x, y: at.y + place.y },
			{ size: Math.min((label.size ?? 11) * scale, 15), color: label.text === 'USB' ? DARK : colour, ...labelPlacement(label.anchor, 0), minSize: module?.leastPrint ?? 5 }
		);
	}
	if (module?.largeNames && LARGE_NAME * scale >= 5) {
		for (const [name, { x, y }] of Object.entries(module.pins)) {
			const text = module.silkscreen[name] ?? '';
			const print = (from: Point, angle: number, align: 'left' | 'center') =>
				painter.transformed(from, angle, () => painter.print(text, { x: 0, y: 0 }, { size: LARGE_NAME, color: colour, align, baseline: 'middle' }));
			if (module.faces === 'x') print({ x: at.x + x + 13, y: at.y + y }, 0, 'left');
			// A minus on its side is a bar.
			else if (text.length === 1) print({ x: at.x + x, y: at.y + y - 19 }, 0, 'center');
			else print({ x: at.x + x, y: at.y + y - 12 }, -90, 'left');
		}
	}
	if (module) drawName(painter, instance.name, { x: at.x, y: at.y + module.body.y - (module.out ?? 0) - 0.6 * PITCH }, view.theme.labelStrong);
	for (const [key, socket] of view.table.holes) {
		if (!key.startsWith(`${instance.id}:`)) continue;
		const lit = marked(view, view.holeNet.get(key), key);
		if (lit) painter.rect({ x: socket.x - 4, y: socket.y - 4, w: 8, h: 8 }, { color: lit });
	}
}

/** A wire as it is seen: `mark` is the editor's, in place of its edge. Its ends are bare pins in a sleeve, or as `plugs` has them. */
interface Wire {
	points: readonly Point[];
	colour: string;
	width: number;
	mark?: string | null;
	plugs?: readonly [boolean, boolean];
}

function drawJumpers(painter: Painter, view: BreadboardView, jumpers: readonly Jumper[]): void {
	const jacks: Array<[Point, string]> = [];
	const wires = jumpers.flatMap((jumper): Wire[] => {
		const points = jumperPath(view.table, jumper);
		if (!points || !seen(view, around(points, 0))) return [];
		const ends = [jumper.from, jumper.to];
		const net = ends.map((end) => ('on' in end ? view.holeNet.get(holeKey(end.on, end.hole)) : undefined)).find((n) => n !== undefined);
		// The selection is a halo of its own, so a fault's colour on the jumper still shows.
		if (view.selection?.has(jumper.id)) painter.polyline(points, { color: view.theme.accent, width: px(painter, 10.5) });
		// Lit with its net on hover, named by a mistake, or on a net a failed solve blames.
		const blamed = net !== undefined && view.faultNets.has(net) ? view.theme.danger : null;
		const mark = net !== undefined && net === view.hoverNet ? view.theme.accent : (partMark(view, jumper.id) ?? blamed);
		const colour = JUMPER_INK[jumper.colour];
		const [from, to] = ends.map((end) => 'on' in end && view.table.jacks.has(end.on));
		if (from) jacks.push([points[0], colour]);
		if (to) jacks.push([points[points.length - 1], colour]);
		return [{ points, colour, width: 4.5, mark, plugs: [!from, !to] }];
	});
	drawWires(painter, wires);
	// A banana plug from behind, and the relief its wire comes out of.
	for (const [at, colour] of jacks) {
		drawBody(painter, at, 0, disc(4.3 * MM), colour, { high: 5, lit: about(4.3 * MM) });
		drawBody(painter, at, 0, disc(1.7 * MM), BOARD_COLOURS.sleeve);
	}
}

/**
 * Wires on top of all they cross: their shadow there, and each with a dark edge and the light along it, then the
 * ends of all of them, a pin in its hole and a sleeve over it. A board has hundreds, so what is alike is one path.
 */
export function drawWires(painter: Painter, wires: readonly Wire[]): void {
	if (wires.length === 0) return;
	const line = (points: readonly Point[]) => `M${points.map(({ x, y }) => `${x} ${y}`).join('L')}`;
	const all = (at: Point, color: string, alpha: number, width: number, paths: readonly string[]) =>
		painter.transformed(at, 0, () => painter.strokePath(new Path2D(paths.join('')), { color, alpha, width: px(painter, width), cap: 'butt' }));
	all({ x: 1.8, y: 2.8 }, DARK, 0.2, 5.5, wires.map(({ points }) => line(points)));
	const near = painter.viewport.scale >= 0.8;
	for (const { points, colour, width, mark } of wires) {
		painter.polyline(points, { color: mark ?? (colour === JUMPER_INK.black ? '#6f7681' : '#15181d'), width: px(painter, width + (mark ? 3 : 2)) });
		painter.polyline(points, { color: colour, width: px(painter, width) });
		if (near) painter.polyline(points.map(({ x, y }) => ({ x: x - 0.7, y: y - 0.7 })), { color: PALE, alpha: 0.4, width: px(painter, 1) });
	}
	const sleeves: string[] = [];
	const pins: string[] = [];
	for (const { points, plugs = [true, true] } of wires) {
		[points, [...points].reverse()].forEach(([end, next], i) => {
			const far = Math.hypot(next.x - end.x, next.y - end.y);
			if (!plugs[i] || far < 1) return;
			const on = (by: number): Point => ({ x: end.x + ((next.x - end.x) * by) / far, y: end.y + ((next.y - end.y) * by) / far });
			sleeves.push(line([on(3), on(3 + Math.min(9, 0.22 * far))]));
			pins.push(line([on(-1.5), on(3.5)]));
		});
	}
	all({ x: 0, y: 0 }, BOARD_COLOURS.sleeve, 1, 7, sleeves);
	all({ x: 0, y: 0 }, BOARD_COLOURS.brass, 1, 3, pins);
}

/** Whether a jumper could be over a rectangle: a part of it is, or passes by its corner. */
function passesOver(table: Table, jumper: Jumper, { x, y, w, h }: Rect): boolean {
	const from = endPoint(table, jumper.from);
	const to = endPoint(table, jumper.to);
	if (!from || !to) return false;
	const path = [from, ...(jumper.bends ?? []), to];
	return path.slice(1).some((b, i) => {
		const a = path[i];
		return Math.max(a.x, b.x) > x && Math.min(a.x, b.x) < x + w && Math.max(a.y, b.y) > y && Math.min(a.y, b.y) < y + h;
	});
}

function drawLegs(painter: Painter, from: Point, to: readonly Point[], width = 1.6): void {
	for (const [colour, more] of [['#6f7681', 1.4], ['#d5d8dd', 0]] as const) {
		for (const end of to) painter.line(from, end, { color: colour, width: px(painter, width + more) });
	}
}

/** How far out the names of the parts are still shown. */
const LEAST_NAMED = 0.4;

/** A part's name, or a word on it, no smaller than it can be read. */
function drawName(painter: Painter, text: string, at: Point, colour: string = BOARD_COLOURS.ink, halo?: string): void {
	const { scale } = painter.viewport;
	// From so far out it would be over what is next to it.
	if (scale < LEAST_NAMED) return;
	painter.text(text, at, { size: Math.min(Math.max(9 * scale, 8), 13), color: colour, baseline: 'middle', weight: '600', halo });
}

const apart = (a: Rect, b: Rect): boolean => a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;

/**
 * The name of each part on a board by its body, over the jumpers: on the side where it is on no other part, no
 * other name and the fewest jumpers, and between two rows of holes.
 */
function drawNames(painter: Painter, view: BreadboardView, instances: ReadonlyMap<string, Instance>): void {
	const { scale } = painter.viewport;
	if (scale < LEAST_NAMED) return;
	const size = Math.max(9, 8 / scale);
	const wires = view.breadboard.jumpers.flatMap((jumper) => {
		const path = jumperPath(view.table, jumper) ?? [];
		return path.slice(1).map((to, i) => ({ a: path[i], b: to, box: around([path[i], to], 4) }));
	});
	const bodies = view.breadboard.placements.flatMap((placement) => {
		const instance = instances.get(placement.part);
		const legs = instance && instance.kind !== 'probe' && instance.kind !== 'battery' && legPoints(view.table, placement, instance);
		const body = legs && partBody(view.table, placement, instance)?.bounds;
		return body ? [{ instance, legs, body }] : [];
	});
	const taken = bodies.map(({ body }) => body);
	bodies.forEach(({ instance, legs, body }, own) => {
		// These have it on them.
		if (packageOf(instance.kind) || (circuitBoard(instance.kind) && !isCarried(instance.kind))) return;
		const number = numberBeside(instance, legs);
		const text = number ? `${instance.name} ${number}` : instance.name;
		const w = 0.62 * size * text.length;
		const middle = centre(body);
		const row = (y: number, way: -1 | 0 | 1) => legs[0].y + ((way < 0 ? Math.floor : way > 0 ? Math.ceil : Math.round)((y - legs[0].y) / PITCH - 0.5) + 0.5) * PITCH;
		const [below, above] = [row(body.y + body.h + 4, 1), row(body.y - 4, -1)];
		const beside = row(middle.y, 0);
		const level = [{ x: middle.x, y: below }, { x: middle.x, y: above }];
		const sides = [0, -PITCH, PITCH].flatMap((by) => [body.x + body.w + 4 + w / 2, body.x - 4 - w / 2].map((x) => ({ x, y: beside + by })));
		let best = level[0];
		let least = Infinity;
		for (const at of body.h > 1.5 * body.w ? [...sides, ...level] : [...level, ...sides]) {
			const box = { x: at.x - w / 2, y: at.y - size / 2, w, h: size };
			const over = taken.filter((other, i) => i !== own && !apart(box, other)).length;
			// By its box first: there are hundreds of jumpers, and few are near.
			const crossed = wires.filter((wire) => !apart(box, wire.box) && [box.x, at.x, box.x + w].some((x) => segmentDistance({ x, y: at.y }, wire.a, wire.b) < 6)).length;
			// The lines along the rails are for reading too, and so is the edge of the board.
			const lined = view.breadboard.boards.some((board) => [-1.5, -0.6, 1.55, 15.45, 17.6, 18.5].some((line) => Math.abs(board.y + line * PITCH - at.y) < size / 2 + 1)) ? 2 : 0;
			const cost = 10 * over + crossed + lined;
			if (cost >= least) continue;
			[best, least] = [at, cost];
			if (cost === 0) break;
		}
		taken.push({ x: best.x - w / 2, y: best.y - size / 2, w, h: size });
		drawName(painter, text, best, BOARD_COLOURS.ink, BOARD_COLOURS.plastic);
	});
}

/** The number of a part whose case has no room for it, turned as it is: it goes with its name. */
function numberBeside(instance: Instance, legs: readonly Point[]): string | null {
	const cased = caseKind(instance);
	if (cased !== 'regulator' && cased !== 'sot223') return null;
	return Math.abs(Math.round(casePlace(cased, legs).angle)) % 180 === 90 ? to220Print(instance).name : null;
}

function probeBody(table: Table, instance: Instance, at: Point, scale: number): Body {
	// From far out the flags are drawn larger, and then stack otherwise.
	const grow = probeGrow(scale);
	const rows = grow === 1 ? table.flags : flagRows(table.probes, grow);
	const flag = probeFlag(probeName(instance), at, grow, rows.get(instance.id));
	return {
		bounds: { x: at.x - 5, y: flag.y, w: flag.x + flag.w - at.x + 5, h: at.y + 5 - flag.y },
		hit: (p, tolerance) => {
			// The holes round the flag stay holes, however wide the finger.
			const near = Math.min(tolerance, 3);
			return (
				Math.hypot(p.x - at.x, p.y - at.y) <= 5 + near ||
				(p.x >= flag.x - near && p.x <= flag.x + flag.w + near && p.y >= flag.y - near && p.y <= flag.y + flag.h + near)
			);
		}
	};
}

/** How much larger than it is a flag is drawn from far out. */
const probeGrow = (scale: number) => Math.max(1, 8 / (9 * scale));

/** A test clip on its hole, with a flag that says what it is called; hollow where it only names. */
function drawProbe(painter: Painter, instance: Instance, at: Point, fault: string | null, row = 0): void {
	const { scale } = painter.viewport;
	const flag = probeFlag(probeName(instance), at, probeGrow(scale), row);
	const ink = fault ?? BOARD_COLOURS.probe;
	painter.line(at, { x: flag.x, y: flag.y + flag.h }, { color: ink, width: px(painter, 1.6) });
	painter.circle(at, Math.max(3.5, 2.5 / scale), instance.params.trace === 'off' ? undefined : { color: ink }, { color: ink, width: px(painter, 1.6) });
	painter.rect(flag, { color: BOARD_COLOURS.chip }, { color: ink, width: 1 });
	painter.text(probeName(instance), { x: flag.x + flag.w / 2, y: flag.y + flag.h / 2 }, {
		size: Math.max(8, Math.min(9 * scale, 13)),
		color: BOARD_COLOURS.silk,
		align: 'center',
		baseline: 'middle',
		weight: '600'
	});
}

/** The probes, over all the rest; the higher flags first, so the lower ones are over their wires. */
function drawProbes(painter: Painter, view: BreadboardView, instances: ReadonlyMap<string, Instance>): void {
	const probes = view.breadboard.placements.flatMap((placement) => {
		const instance = instances.get(placement.part);
		const at = instance?.kind === 'probe' && legPoints(view.table, placement, instance)?.[0];
		return instance && at ? [{ id: instance.id, name: probeName(instance), at, instance, placement }] : [];
	});
	const rows = flagRows(probes, probeGrow(painter.viewport.scale));
	for (const { id, instance, placement } of probes.sort((a, b) => rows.get(b.id)! - rows.get(a.id)!)) {
		drawPart(painter, view, placement, instance, rows.get(id));
	}
}

/** A part drawn over its legs: also what a part being placed or dragged is drawn as. */
export function drawPart(painter: Painter, view: BreadboardView, placement: Placement, instance: Instance, row = 0): void {
	const legs = legPoints(view.table, placement, instance);
	if (!legs) return;
	const fault = partMark(view, instance.id);
	const cased = caseKind(instance);
	switch (cased) {
		case 'probe':
			return drawProbe(painter, instance, legs[0], fault, row);
		case 'resistor':
		case 'capacitor':
		case 'diode':
		case 'led':
		case BICOLOUR_KIND:
		case 'phototransistor':
			return drawTwoLegs(painter, instance, legs[0], legs[1], fault);
		case RGB_KIND:
			return drawRgbLed(painter, instance, legs, fault);
		case 'battery':
			return drawBattery(painter, view, instance, legs[0], legs[1], fault);
		case 'pushbutton':
			return drawButton(painter, instance, legs, fault);
		case 'potentiometer':
			return drawPot(painter, instance, legs, fault);
		case 'to92':
			return drawTo92(painter, instance, to92Print(instance), legs, fault);
	}
	if (caseOf(cased)) return drawCase(painter, instance, legs, fault);
	if (isCarried(instance.kind)) return drawCarrier(painter, instance, legs, fault);
	const display = displayOf(instance.kind);
	if (display) return drawDisplay(painter, instance, display, legs, fault);
	const dip = dipOf(instance.kind);
	if (dip) drawDip(painter, instance, dip, legs, fault);
	else if (circuitBoard(instance.kind)) drawPlugged(painter, instance, legs, fault);
}

/** A chip from above, its notch at the end pin 1 is at and a dot by that pin. What it is printed with is the right way up. */
function drawDip(painter: Painter, instance: Instance, dip: Dip, legs: readonly Point[], fault: string | null): void {
	const { at, rotation } = boardPlace(legs);
	const [length, width] = [dip.length * MM, dip.width * MM];
	const edge = width / 2 - 1;
	const y = (dip.rows / 2) * PITCH;
	// Each leg comes out wide and goes into its hole narrow.
	const leg = (_: unknown, i: number) => {
		const x = (i - (dip.layout.length / 2 - 1) / 2) * PITCH;
		return [1, -1].map((side) => `M${x - 5} ${side * edge} V${side * (y - 3)} H${x - 2.2} V${side * (y + 2.2)} H${x + 2.2} V${side * (y - 3)} H${x + 5} V${side * edge} Z`).join('');
	};
	drawBody(painter, at, rotation, Array.from({ length: dip.layout.length / 2 }, leg).join(''), BOARD_COLOURS.shell, { high: 2 });
	const { notch } = DIP;
	drawBody(painter, at, rotation, slab(length, width, 2), BOARD_COLOURS.chip, {
		fault,
		high: 4,
		lit: about((length + width) / 3),
		detail: () => {
			// Its sides slope down from a flat top.
			painter.strokePath(shape(slab(length - 7, width - 7, 1)), { color: PALE, alpha: 0.13, width: px(painter, 1) });
			if (dip.notch) painter.fillPath(shape(`M${-length / 2} ${-notch} A${notch} ${notch} 0 0 1 ${-length / 2} ${notch} Z`), { color: '#0b0c0e' });
			painter.circle({ x: 9 - length / 2, y: width / 2 - 9 }, 2.6, { color: BOARD_COLOURS.mark });
		}
	});
	// Clear of the notch and the dot, which are at one end.
	const middle = { x: at.x + (dip.notch ? (rotation === 180 ? -4 : 4) : 0), y: at.y };
	const name = chipName(chipOf(instance.kind)!, String(instance.params.family ?? ''));
	// Smaller on one so short that its name is as long as it is.
	const size = Math.min(14, (length - 14) / (0.62 * name.length));
	painter.text(name, { x: middle.x, y: middle.y - 7 }, {
		size: Math.min(size * painter.viewport.scale, 18),
		color: BOARD_COLOURS.silk,
		baseline: 'middle',
		minSize: 5,
		weight: '600'
	});
	drawName(painter, instance.name, { x: middle.x, y: middle.y + 10 }, BOARD_COLOURS.mark);
}

/** An outline in millimetres as a path on the table. */
const outlinePath = (outline: readonly Vec2[]): Path2D => new Path2D(`M${outline.map(({ x, y }) => `${x * MM} ${y * MM}`).join(' L')} Z`);

const displayPaths = new Map<Display, { body: Path2D; lamps: Map<string, Path2D> }>();

function pathsOf(display: Display) {
	let paths = displayPaths.get(display);
	if (!paths) {
		paths = { body: outlinePath(displayOutline(display)), lamps: new Map(display.lamps.map((lamp) => [lamp.key, outlinePath(lamp.outline)])) };
		displayPaths.set(display, paths);
	}
	return paths;
}

/** A display from above: its face, and each LED on it, off. It covers its own legs. */
function drawDisplay(painter: Painter, instance: Instance, display: Display, legs: readonly Point[], fault: string | null): void {
	const { at, rotation } = boardPlace(legs);
	const { body, lamps } = pathsOf(display);
	drawBody(painter, at, rotation, body, BOARD_COLOURS.chip, {
		fault,
		high: 5,
		lit: about(((display.length + display.width) * MM) / 3),
		detail: () => {
			for (const path of lamps.values()) painter.fillPath(path, { color: BOARD_COLOURS.lamp });
		}
	});
	// In the margin under what lights.
	drawName(painter, instance.name, { x: at.x, y: at.y + (display.width / 2 - 1.15) * MM }, BOARD_COLOURS.silk);
}

/** The four digits of a TM1637's module: all dark until the program writes them. */
function drawDigitModule(painter: Painter, live: LiveBoard | null, name: string): void {
	const frame = live && frameAt(live.matrices.get(name) ?? [], live.time);
	const shown = frame ? tm1637Shown(frame) : { segments: [], colon: false, brightness: 0 };
	paintTm1637(painter, shown, (lit) => lampInk(ledColour('red').rgb, lit));
}

/** The LEDs of a bare matrix: lit by their current, or burnt. */
function drawMatrixModule(painter: Painter, live: LiveBoard | null, id: string): void {
	const gone = (key: string) => live !== null && live.time >= (live.burnouts.get(`${id}:${key}`)?.time ?? Infinity);
	const level = (key: string) => (live?.showLight && !gone(key) ? lightLevel(live.segmentCurrent.get(`${id}:${key}`) ?? 0) : 0);
	paintMatrix1088(painter, level, (lit) => lampInk(ledColour('red').rgb, lit));
	for (const lamp of matrix1088Lamps().filter(({ key }) => gone(key)))
		painter.fillPath(new Path2D(`M${lamp.outline.map(({ x, y }) => `${x} ${y}`).join(' L')} Z`), { color: BOARD_COLOURS.burntLamp });
}

/** The LEDs of a display as the run has them: lit by their current, or burnt. */
function drawLamps(painter: Painter, live: LiveBoard, instance: Instance, display: Display, legs: readonly Point[]): void {
	const { at, rotation } = boardPlace(legs);
	const paths = pathsOf(display).lamps;
	const { rgb } = ledColour(instance.params.colour);
	painter.transformed(at, rotation, () => {
		for (const lamp of display.lamps) {
			const key = `${instance.id}:${lamp.key}`;
			const path = paths.get(lamp.key)!;
			const burn = live.burnouts.get(key);
			if (burn && live.time >= burn.time) {
				painter.fillPath(path, { color: BOARD_COLOURS.burntLamp });
				painter.polyline(crackAcross(lamp).map(({ x, y }) => ({ x: x * MM, y: y * MM })), { color: BOARD_COLOURS.crack, width: px(painter, 1.6), cap: 'butt', join: 'miter' });
				continue;
			}
			const lit = live.showLight ? lightLevel(live.segmentCurrent.get(key) ?? 0) : 0;
			if (lit > 0) painter.fillPath(path, { color: lampInk(rgb, lit) });
		}
	});
}

/** A pin of what is plugged in, through its plated hole. */
function drawPads(painter: Painter, legs: readonly Point[]): void {
	for (const leg of legs) painter.circle(leg, 4.4, { color: BOARD_COLOURS.brass }, { color: DARK, alpha: 0.45, width: px(painter, 0.8) });
	for (const leg of legs) painter.rect({ x: leg.x - 2, y: leg.y - 2, w: 4, h: 4 }, { color: '#fff3cf' });
}

/** A board on its pins, as a Nano is: opaque, for it covers the holes between its rows. */
function drawPlugged(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null): void {
	const { kind } = instance;
	const board = circuitBoard(kind)!;
	const { at, rotation } = boardPlace(legs);
	const scale = painter.viewport.scale;
	drawArt(painter, board, board.colour ?? BOARD_COLOURS.pcb, at, rotation, fault);
	drawPads(painter, legs);
	for (const label of symbolGeometry(kind, instance.params).labels) {
		const place = labelPosition(label, rotation);
		painter.text(
			label.text,
			{ x: at.x + place.x, y: at.y + place.y },
			{ size: Math.min((label.size ?? 11) * scale, 15), color: label.text === 'USB' ? DARK : BOARD_COLOURS.silk, ...labelPlacement(label.anchor, 0), minSize: 4.5, weight: '600' }
		);
	}
	// On the board, by its title: the strips beside it are where the jumpers go.
	const title = board.art.print.reduce((best, print) => (print.size > best.size ? print : best));
	const place = transformPoint(title.x, title.y + 0.9 * PITCH, rotation, false);
	drawName(painter, instance.name, { x: at.x + place.x, y: at.y + place.y }, BOARD_COLOURS.silk);
}

/** A carrier on its pins: its board covers the holes under it, and what is printed on it is the right way up. */
function drawCarrier(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null, high = atRest(instance).thrown ?? false): void {
	const carrier = carrierOf(lookOf(instance));
	if (!carrier) return;
	const { board } = carrier;
	const { at, rotation } = boardPlace(legs);
	drawBody(painter, at, rotation, block(board), BOARD_COLOURS.carrier, {
		fault,
		high: 4,
		lit: over(board),
		detail: () => {
			if (instance.kind !== 'toggle') return;
			const { x, y, body, knob } = TOGGLE;
			const part = (middle: number, w: number, h: number, color: string) => painter.rect({ x: middle - w / 2, y: y - h / 2, w, h }, { color });
			part(x, body.w, body.h, BOARD_COLOURS.shell);
			part(x, body.w - 12, knob.h + 2, BOARD_COLOURS.chip);
			part(x + knobAt(high), knob.w, knob.h, BOARD_COLOURS.knob);
		}
	});
	drawPads(painter, legs);
	paintCarrierPrint(painter, instance, at, rotation, 15);
}

/** The box over a plugged board, its USB socket too. */
function pluggedBounds(body: Rect, legs: readonly Point[]): Rect {
	const { at, rotation } = boardPlace(legs);
	const corners = [
		{ x: body.x, y: body.y },
		{ x: body.x + body.w, y: body.y + body.h }
	].map((p) => turnedAbout({ at, rotation }, p.x, p.y));
	return around(corners, 0);
}

/** A point of a part's own frame on the table. */
function turnedAbout({ at, rotation }: { at: Point; rotation: Rotation }, x: number, y: number): Point {
	const turned = transformPoint(x, y, rotation, false);
	return { x: at.x + turned.x, y: at.y + turned.y };
}

/** Which way a part on two legs points, in degrees. */
const legsAngle = (a: Point, b: Point) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;

/** A resistor, a diode, an LED or a capacitor: a body between two legs. */
function drawTwoLegs(painter: Painter, instance: Instance, a: Point, b: Point, fault: string | null): void {
	const span = Math.hypot(b.x - a.x, b.y - a.y);
	const angle = legsAngle(a, b);
	const mid = middle(a, b);

	if (instance.kind === 'resistor') {
		// Shorter than its body, it stands up on its first leg.
		const standing = stands(span, RESISTOR.length);
		const r = RESISTOR.radius;
		if (standing) {
			drawBody(painter, a, angle, disc(r), BOARD_COLOURS.resistor, { fault, high: 5, lit: about(r) });
			drawLegs(painter, a, [b]);
			return;
		}
		drawLegs(painter, mid, [a, b]);
		const [x, m] = [RESISTOR.length / 2, r - 1.5];
		// Wider at each end, over the caps its leads are on.
		const end = (i: number, j: number) => `Q${i * x} ${j * r} ${i * (x - 4)} ${j * r} H${i * (x - 10)} Q${i * (x - 12)} ${j * r} ${i * (x - 14)} ${j * m}`;
		const back = (i: number, j: number) => `Q${i * (x - 12)} ${j * r} ${i * (x - 10)} ${j * r} H${i * (x - 4)} Q${i * x} ${j * r} ${i * x} 0`;
		const body = `M${-x} 0 ${end(-1, -1)} H${x - 14} ${back(1, -1)} ${end(1, 1)} H${14 - x} ${back(-1, 1)} Z`;
		drawBody(painter, mid, angle, body, BOARD_COLOURS.resistor, {
			fault,
			lit: about(r, true),
			detail: () => {
				const bands = resistorBands(Number(instance.params.resistance), Number(instance.params.tolerance));
				if (!bands) return;
				const band = (colour: BandColour, at: number) => painter.rect({ x: at, y: -m, w: 0.15 * PITCH, h: 2 * m }, { color: BAND_INK[colour] });
				bands.value.forEach((colour, i) => band(colour, r + 1 - x + i * 0.25 * PITCH));
				if (bands.tolerance) band(bands.tolerance, x - r - 0.1 * PITCH);
			}
		});
	} else if (instance.kind === 'diode') {
		const { length, radius, body, band, lead, wide } = diodeSize(instance);
		const wire = (1.6 * lead) / 0.3;
		if (stands(span, length)) {
			// Its cathode is up, with the other lead bent over from it: the band is round the end that is seen.
			const ring = () => {
				painter.circle({ x: 0, y: 0 }, radius, { color: band });
				painter.circle({ x: 0, y: 0 }, radius - 2.5, { color: body });
			};
			drawBody(painter, a, angle, disc(radius), body, { fault, high: 5, lit: about(radius), detail: ring });
			drawLegs(painter, a, [b], wire);
			return;
		}
		drawLegs(painter, mid, [a, b], wire);
		drawBody(painter, mid, angle, slab(length, 2 * radius, 2.5), body, {
			fault,
			lit: about(radius, true),
			// The band, by the cathode.
			detail: () => painter.rect({ x: length / 2 - 0.35 * wide * PITCH, y: -radius, w: 0.2 * wide * PITCH, h: 2 * radius }, { color: band })
		});
	} else if (instance.kind === 'capacitor') {
		drawLegs(painter, mid, [a, b]);
		const [w, h] = [2 * DISC.radius, DISC.thick];
		drawBody(painter, mid, angle, slab(w, h, h / 2), BOARD_COLOURS.capacitor, { fault, high: 5, lit: about(h / 2, true) });
	} else {
		drawLegs(painter, mid, [a, b]);
		// The flat side of the rim is by the second leg: the cathode, or the collector.
		drawLens(painter, mid, angle, lensColour(instance), 1, fault, () => {
			if (instance.kind === 'phototransistor') painter.rect({ x: -0.6 * MM, y: -0.6 * MM, w: 1.2 * MM, h: 1.2 * MM }, { color: BOARD_COLOURS.die });
		});
	}
}

/** An LED from above: the rim, cut flat on the side `way` it is turned to, and the dome on it, with what is seen in that. */
function drawLens(painter: Painter, at: Point, angle: number, colour: unknown, way: 1 | -1, fault: string | null, inside: () => void): void {
	const { radius: r, flat } = LED.flange;
	const chord = Math.sqrt(r ** 2 - flat ** 2);
	// One that is clear is as pale as what is under it.
	const rim = colour === 'white' ? '#a9b5c6' : lensInk(colour);
	drawBody(painter, at, angle, `M${way * flat} ${-chord} A${r} ${r} 0 1 ${way > 0 ? 0 : 1} ${way * flat} ${chord} Z`, rim, {
		fault,
		high: 5,
		detail: () => {
			painter.circle({ x: 0, y: 0 }, LED.radius - 2, { color: flatLensInk(colour), alpha: 0.6 }, { color: DARK, alpha: 0.25, width: px(painter, 1) });
			painter.circle({ x: 0, y: 0 }, 0.4 * LED.radius, { color: rim, alpha: 0.6 });
			inside();
		},
		lit: about(r)
	});
	// The light in the dome, on the side it comes from.
	painter.circle({ x: at.x - 0.4 * LED.radius, y: at.y - 0.4 * LED.radius }, 0.17 * LED.radius, { color: PALE, alpha: 0.75 });
}

/** Where each LED of an RGB one is in its lens, from the middle: in the order of their legs. */
const RGB_DICE: readonly number[] = [-1.1 * MM, 0.35 * MM, 1.2 * MM];

/** An RGB LED: a clear lens over the middle of its four legs, its three LEDs seen in it. */
function drawRgbLed(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null): void {
	const at = middle(legs[0], legs[3]);
	drawLegs(painter, at, legs);
	drawLens(painter, at, legsAngle(legs[0], legs[3]), 'white', -1, fault, () =>
		RGB_CHANNELS.forEach(({ rgb }, i) => painter.circle({ x: RGB_DICE[i], y: 0 }, 0.4 * MM, { color: `rgb(${rgb.join(', ')})` }))
	);
}

/** A 9 V block on the table, its leads red from + and black from -. */
function drawBattery(
	painter: Painter,
	view: BreadboardView,
	instance: Instance,
	plus: Point,
	minus: Point,
	fault: string | null
): void {
	const at = view.table.batteries.get(instance.id);
	if (!at) return;
	const { w, h } = BATTERY_BODY;
	const snaps = batterySnaps(at);
	// The stud is the plus and the wide socket the minus, as on every 9 V battery.
	for (const [snap, r] of [
		[snaps.plus, 2.9 * MM],
		[snaps.minus, 4 * MM]
	] as const) {
		const from = { x: snap.x - SNAP_LENGTH / 2, y: snap.y };
		drawBody(painter, from, 90, slab(2 * r, SNAP_LENGTH, 3), BOARD_COLOURS.shell, {
			lit: about(r),
			// The socket is slit, to open round a stud.
			detail: () => r > 3 * MM && [-0.5, 0, 0.5].forEach((by) => painter.line({ x: by * r, y: 1 - SNAP_LENGTH / 2 }, { x: by * r, y: SNAP_LENGTH / 2 }, { color: DARK, alpha: 0.5, width: px(painter, 1.6) }))
		});
	}
	const text = (said: string, x: number, y: number, size: number, color: string, least = 6) =>
		painter.text(said, { x: at.x + x * w, y: at.y + y * h }, { size: size * painter.viewport.scale, color, baseline: 'middle', weight: '700', minSize: least });
	drawBody(painter, at, 0, slab(w, h, 8), BOARD_COLOURS.shell, {
		fault,
		high: 8,
		lit: about((w + h) / 3),
		detail: () => {
			// The steel shows where its wrapper ends.
			painter.rect({ x: 8 - w / 2, y: -h / 2, w: w - 16, h }, { color: BOARD_COLOURS.battery });
			painter.rect({ x: -w / 2 + 8, y: -h / 2, w: 0.3 * w, h }, { color: BOARD_COLOURS.band });
			painter.rect({ x: -w / 2 + 8 + 0.3 * w, y: -h / 2, w: 3, h }, { color: BOARD_COLOURS.knob });
		}
	});
	const sign = (2.5 * PITCH) / h;
	text('+', -0.37, -sign, 42, BOARD_COLOURS.battery, 5);
	text('−', -0.37, sign, 42, BOARD_COLOURS.battery, 5);
	// On the dark part of the block, as large as it takes.
	const volts = formatWithUnit(Number(instance.params.voltage), 'V').replace(' ', '');
	text(volts, 0.16, -0.05, Math.min(74, (0.56 * w) / (0.62 * volts.length)), '#e8eaee', 5);
	text('ALKALINE', 0.16, 0.3, 20, BOARD_COLOURS.band);
	const leads = [batteryLead(at, 'plus', plus, minus), batteryLead(at, 'minus', minus, plus)];
	drawWires(painter, leads.map((points, i) => ({ points, colour: i === 0 ? JUMPER_INK.red : JUMPER_INK.black, width: 4, plugs: [false, true] })));
	for (const [snap] of leads) painter.circle(snap, 0.9 * MM, { color: BOARD_COLOURS.mark }, { color: DARK, alpha: 0.5, width: px(painter, 1) });
	drawName(painter, instance.name, { x: at.x, y: at.y + h / 2 + 0.6 * PITCH }, view.theme.labelStrong);
}

/** The box around some points, grown by `pad` on every side. */
function around(points: readonly Point[], pad: number): Rect {
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	const x = Math.min(...xs) - pad;
	const y = Math.min(...ys) - pad;
	return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

const centre = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** A square body's four corners' box, about the middle of some legs. */
const squareOver = (legs: readonly Point[], side: number): Rect => around([centre(around(legs, 0))], side / 2);

/** A tactile push button: a square body between its four legs, the cap in the middle. */
function drawButton(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null): void {
	const body = squareOver(legs, BUTTON.side);
	drawTucked(painter, body, legs);
	const { side, cap } = BUTTON;
	// A steel plate over black plastic, held down by a stud at each corner.
	drawBody(painter, centre(body), 0, slab(side, side, 2), BOARD_COLOURS.button, {
		fault,
		high: 4,
		lit: about(side / 2),
		detail: () => {
			painter.fillPath(shape(slab(side - 4, side - 4, 2)), { color: BOARD_COLOURS.shell });
			for (const x of [-1, 1]) for (const y of [-1, 1]) painter.circle({ x: x * 2.2 * MM, y: y * 2.2 * MM }, 0.5 * MM, { color: BOARD_COLOURS.button });
		}
	});
	drawBody(painter, centre(body), 0, disc(cap.radius), BOARD_COLOURS.cap, { lit: about(cap.radius) });
}

/** Legs that come out of a body's side: each from its hole to the nearest point of the body. */
function drawTucked(painter: Painter, body: Rect, legs: readonly Point[]): void {
	const clamp = (value: number, from: number, size: number) => Math.min(Math.max(value, from), from + size);
	for (const leg of legs) {
		drawLegs(painter, leg, [{ x: clamp(leg.x, body.x, body.w), y: clamp(leg.y, body.y, body.h) }], 4);
	}
}

/**
 * The largest push button body that can be pressed. Only legs spread across
 * the table make one larger, and a body that size is no button to aim at:
 * it would also have the scene index every cell of the table it covers.
 */
const MAX_BUTTON = 10 * PITCH;

/** Each push button's body that can be pressed, by id, in the order they are drawn. */
export function buttonBodies(table: Table, breadboard: Breadboard, schematic: Schematic): Array<{ id: string; body: Rect }> {
	const instances = new Map(schematic.instances.map((i) => [i.id, i] as const));
	const bodies: Array<{ id: string; body: Rect }> = [];
	for (const placement of breadboard.placements) {
		const instance = instances.get(placement.part);
		if (instance?.kind !== 'pushbutton') continue;
		const legs = legPoints(table, placement, instance);
		const body = legs && around(legs, BUTTON_PAD);
		if (body && body.w <= MAX_BUTTON && body.h <= MAX_BUTTON) bodies.push({ id: instance.id, body });
	}
	return bodies;
}

/** The push button whose body is under a point, by id, or null: the one drawn last where two overlap. */
export function buttonAt(table: Table, breadboard: Breadboard, schematic: Schematic, point: Point): string | null {
	const found = buttonBodies(table, breadboard, schematic).findLast(
		({ body }) => point.x >= body.x && point.x <= body.x + body.w && point.y >= body.y && point.y <= body.y + body.h
	);
	return found?.id ?? null;
}

const boxBody = (bounds: Rect): Body => ({
	bounds,
	hit: (p, tolerance) =>
		p.x >= bounds.x - tolerance &&
		p.x <= bounds.x + bounds.w + tolerance &&
		p.y >= bounds.y - tolerance &&
		p.y <= bounds.y + bounds.h + tolerance
});

/** A round body at `at`, and the legs from it, which are as good a handle. */
const roundBody = (at: Point, radius: number, legs: readonly Point[]): Body => ({
	bounds: around([at, ...legs], radius),
	hit: (p, tolerance) =>
		Math.hypot(p.x - at.x, p.y - at.y) <= radius + tolerance ||
		legs.some((leg) => segmentDistance(p, at, leg) <= tolerance)
});

/**
 * A part's body where it is drawn, for the hit test and the selection: the
 * board of a part that holds sockets, or the body over a placed part's legs.
 * Null for a part that is neither.
 */
export function partBody(table: Table, placement: Placement | undefined, instance: Instance, scale = 1): Body | null {
	const holder = table.holders.get(instance.id);
	const shape = holderShape(lookOf(instance))?.body;
	if (holder && shape) return boxBody({ ...shape, x: holder.x + shape.x, y: holder.y + shape.y });
	const legs = placement && legPoints(table, placement, instance);
	if (!legs) return null;
	const cased = caseKind(instance);
	switch (cased) {
		case 'probe':
			return probeBody(table, instance, legs[0], scale);
		case 'resistor': {
			const [a, b] = legs;
			const span = Math.hypot(b.x - a.x, b.y - a.y);
			if (stands(span, RESISTOR.length)) return roundBody(a, 2 * RESISTOR.radius / 2, [b]);
			const r = RESISTOR.radius;
			return {
				bounds: around([a, b], r),
				hit: (p, tolerance) => segmentDistance(p, a, b) <= r + tolerance
			};
		}
		case 'diode': {
			const [a, b] = legs;
			const { length, radius } = diodeSize(instance);
			if (stands(Math.hypot(b.x - a.x, b.y - a.y), length)) return roundBody(a, radius, [b]);
			return { bounds: around([a, b], radius), hit: (p, tolerance) => segmentDistance(p, a, b) <= radius + tolerance };
		}
		case 'led':
		case BICOLOUR_KIND:
		case 'phototransistor':
		case RGB_KIND:
			return roundBody(middle(legs[0], legs[legs.length - 1]), LED.radius, legs);
		case 'capacitor':
			return roundBody(middle(legs[0], legs[1]), DISC.radius, legs);
		case 'battery': {
			const at = table.batteries.get(instance.id);
			if (!at) return null;
			const { w, h } = BATTERY_BODY;
			return boxBody({ x: at.x - w / 2, y: at.y - h / 2, w, h });
		}
		case 'pushbutton':
			return boxBody(around(legs, BUTTON_PAD));
		case 'potentiometer':
			return boxBody(squareOver(legs, TRIMMER.side));
		case 'to92':
			return roundBody(centre(around(legs, 0)), TO92.radius, legs);
	}
	if (caseOf(cased)) {
		const outlines = caseOutlines(cased, legs);
		const { at } = casePlace(cased, legs);
		return {
			bounds: around([...outlines.flat(), ...legs], 0),
			hit: (p, tolerance) =>
				outlines.some((outline) => edges(outline).every((edge) => p.x * edge.x + p.y * edge.y <= edge.at + tolerance)) || legs.some((leg) => segmentDistance(p, at, leg) <= tolerance)
		};
	}
	const pack = packageOf(instance.kind);
	if (pack) return boxBody(around([{ x: -pack.length / 2, y: -pack.width / 2 }, { x: pack.length / 2, y: pack.width / 2 }].map((p) => turnedAbout(boardPlace(legs), p.x * MM, p.y * MM)), 0));
	const plugged = carrierOf(lookOf(instance))?.board ?? circuitBoard(instance.kind)?.body;
	return plugged ? boxBody(pluggedBounds(plugged, legs)) : null;
}

/** A trimmer: a square body over its three legs, the knob turned to where the wiper is. */
function drawPot(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null): void {
	const body = squareOver(legs, TRIMMER.side);
	const at = centre(body);
	const radius = TRIMMER.shaft.radius;
	drawTucked(painter, body, legs);
	drawBody(painter, at, 0, slab(body.w, body.h, 3), BOARD_COLOURS.trimmer, { fault, high: 5, lit: about(body.w / 2) });
	drawBody(painter, at, 0, disc(radius), BOARD_COLOURS.knob, { lit: about(radius) });
	// A quarter of a turn either side of straight up is the end of the track.
	const axis = Math.atan2(legs[legs.length - 1].y - legs[0].y, legs[legs.length - 1].x - legs[0].x);
	const position = Math.min(Math.max(Number(instance.params.position ?? 0.5), 0), 1);
	const turn = axis - Math.PI / 2 + (position - 0.5) * 1.5 * Math.PI;
	const slot = radius * 0.9;
	painter.line(
		{ x: at.x - Math.cos(turn) * slot * 0.4, y: at.y - Math.sin(turn) * slot * 0.4 },
		{ x: at.x + Math.cos(turn) * slot, y: at.y + Math.sin(turn) * slot },
		{ color: '#1b1d21', width: px(painter, 3.5) }
	);
}

/** A TO-92 case from above: round behind, cut flat in front, over three legs in a row. */
function drawTo92(painter: Painter, instance: Instance, print: string, legs: readonly Point[], fault: string | null): void {
	const [first, last] = [legs[0], legs[legs.length - 1]];
	const at = middle(first, last);
	const { radius, flat } = TO92;
	drawLegs(painter, at, legs);
	const half = Math.sqrt(radius * radius - flat * flat);
	drawBody(painter, at, legsAngle(first, last), `M${half} ${flat} A${radius} ${radius} 0 1 0 ${-half} ${flat} Z`, BOARD_COLOURS.chip, { fault, high: 5, lit: about(radius) });
	painter.text(print, { x: at.x, y: at.y - 2 }, {
		size: Math.min(8 * painter.viewport.scale, 11),
		color: BOARD_COLOURS.silk,
		baseline: 'middle',
		minSize: 5,
		weight: '600'
	});
}

/** A part in a case of its own from above, as it is with no run, or as `state` says. */
function drawCase(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null, state = atRest(instance)): void {
	const cased = caseKind(instance);
	const { at, angle } = casePlace(cased, legs);
	drawLegs(painter, at, legs);
	const marks = caseMarks(instance, state);
	const own = caseOf(cased)!.outlines;
	for (const outline of own) drawBody(painter, at, angle, outlinePath(outline), BOARD_COLOURS.chip, { high: 5, fault });
	painter.transformed(at, angle, () => {
		for (const mark of marks) {
			if (mark.shape === 'outline') painter.fillPath(outlinePath(mark.points), { color: mark.fill });
			else if (mark.shape === 'line') painter.polyline(mark.points.map(({ x, y }) => ({ x: x * MM, y: y * MM })), { color: mark.colour, width: px(painter, mark.width * MM) });
		}
		for (const outline of own) painter.fillPath(outlinePath(outline), { color: PALE, lit: over(around(outline.map(({ x, y }) => ({ x: x * MM, y: y * MM })), 0)) });
	});
	// Print is kept the right way up, as a chip's is.
	const number = numberBeside(instance, legs);
	for (const mark of marks) {
		if (mark.shape !== 'text' || mark.text === number) continue;
		const size = mark.size * MM * painter.viewport.scale;
		painter.text(mark.text, onCase({ at, angle }, mark.at), { size: Math.min(size, 15), color: mark.colour, baseline: 'middle', minSize: 4.5, weight: '600' });
	}
}

/** How far a buzzer's waves are from its middle, and how much of a turn each is, in both views. */
export const WAVES: readonly number[] = [8 * MM, 10.4 * MM];
export const WAVE_SWEEP = Math.PI / 2;

/** The jumpers over a part, again, after a run has painted it: they are over that too. */
function drawJumpersOver(painter: Painter, view: BreadboardView, placement: Placement, instance: Instance): void {
	const face = partBody(view.table, placement, instance)!.bounds;
	const over = view.breadboard.jumpers.filter((jumper) => passesOver(view.table, jumper, face));
	if (over.length > 0) painter.within(face, () => drawJumpers(painter, view, over));
}

/** What a run changes in a case: a knob moved over, a fuse blown, a lamp lit, a buzzer sounding. True once its body is painted again. */
function drawLiveCase(painter: Painter, view: BreadboardView, live: LiveBoard, instance: Instance, legs: readonly Point[]): boolean {
	const { at, angle } = casePlace(caseKind(instance), legs);
	switch (instance.kind) {
		case 'switch':
		case 'tilt':
		case 'spdt': {
			const thrown = live.pressed.has(instance.id);
			if (thrown === atRest(instance).thrown) return false;
			drawCase(painter, instance, legs, partMark(view, instance.id), caseThrown(instance, thrown));
			return true;
		}
		case DIP_KIND: {
			const closed = live.hands?.get(instance.id)?.down;
			const rest = dipRest(instance);
			if (!closed || dipKeys(dipCount(instance)).every((key) => closed.has(key) === rest.has(key))) return false;
			drawCase(painter, instance, legs, partMark(view, instance.id), dipState(instance, closed));
			return true;
		}
		case 'electrolytic': {
			const burn = live.burnouts.get(instance.id);
			if (!burn || live.time < burn.time) return false;
			drawCase(painter, instance, legs, partMark(view, instance.id), { burnt: true });
			return true;
		}
		case 'fuse': {
			const burn = live.burnouts.get(instance.id);
			if (!burn || live.time < burn.time) return false;
			drawCase(painter, instance, legs, partMark(view, instance.id), { burnt: true });
			return true;
		}
		case 'lamp': {
			const lit = live.showLight ? lampLevel(live.instanceCurrent.get(instance.id) ?? 0, instance.params) : 0;
			if (lit > 0) drawLight(painter, at, FILAMENT, lit);
			return false;
		}
		case BUZZER_KIND: {
			const tone = toneAt(live.buzzers?.get(instance.name), live.time);
			if (!tone) return false;
			const waves = new Path2D();
			for (const radius of WAVES) {
				for (const side of [0, Math.PI]) {
					const from = side - WAVE_SWEEP / 2;
					waves.moveTo(radius * Math.cos(from), radius * Math.sin(from));
					waves.arc(0, 0, radius, from, side + WAVE_SWEEP / 2);
				}
			}
			// Over the white of the board, so with an edge of its own.
			painter.transformed(at, angle, () => {
				painter.strokePath(waves, { color: BOARD_COLOURS.ink, width: 4, cap: 'round' });
				painter.strokePath(waves, { color: SOUND, width: 2.5, cap: 'round' });
			});
			drawName(painter, toneText(tone.frequency), { x: at.x, y: at.y + 0.5 * BUZZER.radius * MM }, SOUND);
			return false;
		}
	}
	return false;
}

/** Each hole tinted with its net's voltage. */
export function drawVoltages(painter: Painter, view: BreadboardView, live: LiveBoard): void {
	if (!live.showVoltage) return;
	const half = HOLE_SIZE / 2;
	// One colour a net, not one a hole: a strip is five holes and a rail fifty.
	const colours = new Map<number, string>();
	for (const board of view.breadboard.boards) {
		if (!seen(view, boardBox(board))) continue;
		// Read once: the board is reactive state, and this is done every frame.
		const { id, x, y } = board;
		for (const name of HOLES) {
			const net = view.holeNet.get(holeKey(id, name));
			// A marked net keeps its mark: it is what someone is looking at.
			if (net === undefined || live.floating.has(net) || marked(view, net, stripKey(id, STRIP_OF.get(name)!))) continue;
			let colour = colours.get(net);
			if (colour === undefined) {
				const volts = live.netVoltage.get(net);
				if (volts === undefined) continue;
				colour = voltageColour(volts, live.voltageRange);
				colours.set(net, colour);
			}
			const offset = holeOffset(name)!;
			painter.rect({ x: x + offset.x - half, y: y + offset.y - half, w: HOLE_SIZE, h: HOLE_SIZE }, { color: colour });
		}
	}
}

/** What a run changes in a button or an LED: the cap held down, the lens lit or burnt. True where it painted something. */
function drawLiveBody(painter: Painter, view: BreadboardView, live: LiveBoard, instance: Instance, legs: readonly Point[]): boolean {
	if (instance.kind === 'pushbutton') {
		if (!live.pressed.has(instance.id)) return false;
		const body = around(legs, BUTTON_PAD);
		painter.circle(centre(body), BUTTON.cap.radius * 0.8, { color: view.theme.accent }, { color: '#000000', width: 1 });
		return true;
	}
	const at = middle(legs[0], legs[legs.length - 1]);
	const gone = (key: string) => live.time >= (live.burnouts.get(key)?.time ?? Infinity);
	const rgb = instance.kind === RGB_KIND;
	if (rgb ? RGB_CHANNELS.every(({ key }) => gone(`${instance.id}:${key}`)) : gone(instance.id)) {
		// The failure is a fact about the circuit, not a lighting effect: drawn whatever the light toggle says.
		// The symbol's bolt, across the lens as it is across the symbol.
		painter.transformed(at, legsAngle(legs[0], legs[legs.length - 1]), () => {
			painter.circle({ x: 0, y: 0 }, LED.radius, { color: BOARD_COLOURS.burnt }, { color: BOARD_COLOURS.bolt, width: 1 });
			painter.polyline(boltAcross(LED.radius), { color: BOARD_COLOURS.bolt, width: px(painter, 2.6), cap: 'butt', join: 'miter' });
		});
		return true;
	}
	if (rgb) {
		painter.transformed(at, legsAngle(legs[0], legs[legs.length - 1]), () =>
			RGB_CHANNELS.forEach(({ key }, i) => {
				if (gone(`${instance.id}:${key}`)) painter.circle({ x: RGB_DICE[i], y: 0 }, 0.4 * MM, { color: BOARD_COLOURS.burntLamp });
			})
		);
		const light = live.showLight ? rgbLight(instance.id, live.segmentCurrent, gone) : null;
		if (light) drawLight(painter, at, light.rgb, light.lit);
		return true;
	}
	if (!live.showLight) return false;
	const { rgb: colour, lit, halo } = lensLight(instance, live.instanceCurrent.get(instance.id) ?? 0);
	if (lit === 0) return false;
	if (halo) {
		// The whole lens is lit, and not only what is in it.
		painter.circle(at, LED.radius - 1, { color: `rgb(${colour.join(', ')})`, alpha: Math.min(0.35 + 0.65 * lit, 1) });
		drawLight(painter, at, colour, lit);
	} else painter.circle(at, 0.45 * LED.radius, { color: `rgb(${colour.join(', ')})`, alpha: Math.min(0.3 + 0.6 * lit, 0.9) });
	return true;
}

/**
 * The run on the parts: the LEDs lit by their current or burnt, and those of
 * the displays, the Uno's own LEDs, a button held down, and what a run changes
 * in the parts with a case of their own.
 */
export function drawLive(painter: Painter, view: BreadboardView, live: LiveBoard): void {
	const instances = new Map(view.schematic.instances.map((i) => [i.id, i] as const));
	for (const placement of view.breadboard.placements) {
		const instance = instances.get(placement.part);
		// An electrolytic's case goes by its value, not by its kind.
		if (instance && (caseOf(instance.kind) || instance.kind === 'electrolytic')) {
			const legs = legPoints(view.table, placement, instance);
			if (legs && drawLiveCase(painter, view, live, instance, legs)) drawJumpersOver(painter, view, placement, instance);
			continue;
		}
		if (instance?.kind === 'toggle') {
			const legs = legPoints(view.table, placement, instance);
			const high = live.pressed.has(instance.id);
			if (!legs || high === atRest(instance).thrown) continue;
			drawCarrier(painter, instance, legs, partMark(view, instance.id), high);
			drawJumpersOver(painter, view, placement, instance);
			continue;
		}
		const display = instance && displayOf(instance.kind);
		if (!instance || (instance.kind !== 'led' && instance.kind !== BICOLOUR_KIND && instance.kind !== RGB_KIND && instance.kind !== 'pushbutton' && !display)) continue;
		const legs = legPoints(view.table, placement, instance);
		if (!legs) continue;
		if (display) {
			drawLamps(painter, live, instance, display, legs);
			drawJumpersOver(painter, view, placement, instance);
			continue;
		}
		if (drawLiveBody(painter, view, live, instance, legs)) drawJumpersOver(painter, view, placement, instance);
	}

	if (!live.showLight) return;
	const lightBoard = (id: string, at: Point, rotation: Rotation) => {
		const instance = instances.get(id);
		const lights = instance && chipOf(instance.kind)?.board?.lights;
		if (instance && lights) drawBoardLights(painter, live.segmentCurrent, { ...instance, ...at, rotation, mirrored: false }, lights);
	};
	for (const [id, at] of view.table.holders) {
		lightBoard(id, at, 0);
		const instance = live.sending?.has(id) && instances.get(id);
		for (const { x, y, colour } of (instance && moduleOf(instance.kind)?.lights) || []) drawLight(painter, { x: at.x + x, y: at.y + y }, ledColour(colour).rgb, 1, [8, 22], [1.8, 2.5]);
	}
	for (const placement of view.breadboard.placements) {
		const instance = instances.get(placement.part);
		const legs = instance && circuitBoard(instance.kind) && legPoints(view.table, placement, instance);
		if (!legs) continue;
		const { at, rotation } = boardPlace(legs);
		lightBoard(placement.part, at, rotation);
	}
}
