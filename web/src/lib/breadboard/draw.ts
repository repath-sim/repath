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
import type { Painter } from '../canvas/painter';
import { voltageColour } from '../schematic/animate';
import { labelPlacement, labelPosition, type SymbolPaths, type Theme } from '../schematic/draw';
import { chipName, type BoardShape } from '../schematic/chip-kinds';
import { SOUND, drawBoardLights, drawFace, drawPixel, pixelsAt, toneText, writeSpeed, type FaceView } from '../schematic/dynamic';
import type { HandState } from '../schematic/hands';
import { BUZZER_KIND, toneAt, type BuzzerTrack } from '../schematic/buzzer';
import { MOTOR_KIND } from '../schematic/motor';
import { RELAY_LED_ON, RELAY_MODULE_KIND } from '../schematic/relay-module';
import { paintMatrix1088, paintReed, paintRelayArm, paintStepperFlag, paintTm1637, paintTouch, paintWet } from './kit-faces';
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
import { boardPlace, caseKind, footprintFor, liesUnder, to220Print, to92Print } from './footprints';
import { holeKey, type Breadboard, type Jumper, type LegEnd, type Placement } from './lower';
import { stripKey, type BoardMistake } from './mistakes';
import type { InstrumentReading } from '../meter';
import { PIXEL, circuitBoard, holderShape, lookOf, moduleOf } from './modules';
import { LEDMATRIX_KIND } from '../schematic/led-matrix';
import { TM1637_KIND, tm1637Shown } from '../schematic/tm1637';
import { STEPPER_KIND, stepperDegrees } from '../schematic/stepper-motor';
import { frameAt } from '../schematic/lcd';
import { CONTACT_AT, comparatorSensor } from '../schematic/comparator-sensors';
import { TOUCH_KIND, WATER_KIND } from '../schematic/pad-sensors';
import { BICOLOUR_KIND, BOARD_COLOURS, HOLE_SIZE, JUMPER_INK, KEY_LIT, flatLensInk, lampInk, lensColour, lensLight } from './colours';
import { BUTTON, DIP, DISC, LED, RESISTOR, TO92, TRIMMER, edges, stands } from './bodies';
import { TOGGLE, carrierOf, isCarried, knobAt } from './carriers';
import { paintCarrierPrint } from './carrier-print';
import { caseMarks } from './case-marks';
import { BUZZER, atRest, caseOf, caseOutlines, casePlace, caseThrown, dipState, onCase } from './cases';
import { DIP_KIND, dipCount, dipKeys, dipRest } from '../schematic/dip-switch';
import { paintBoardPrint } from './print';
import { BATTERY_BODY, BOARD_BODY, batterySnaps, endPoint, type Table } from './table';
import { CURRENT_DOT, DOT_SPACING } from '../schematic/animate';
import { flagRows, probeFlag, probeName } from './flags';
import { currentDots, type BoardCurrent } from './flow';
import type { CurrentMark } from '../current';
import { segmentDistance, type Body } from './edit';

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
	// A board is often seen small, and dots that keep their size there run into one another.
	const largest = 0.2 * DOT_SPACING * painter.viewport.scale;
	currentDots(current, (x, y, radius, alpha) => painter.dot({ x, y }, Math.min(radius, largest), { color: CURRENT_DOT, alpha }));
}

/** The bare boards. */
export function drawBoards(painter: Painter, view: BreadboardView): void {
	for (const board of view.breadboard.boards) drawBoard(painter, view, board);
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
		if (instance) drawHolder(painter, view, instance, at);
	}
	const instances = new Map(view.schematic.instances.map((i) => [i.id, i] as const));
	const drawAll = (under: boolean) => {
		for (const placement of view.breadboard.placements) {
			const instance = instances.get(placement.part);
			if (instance && instance.kind !== 'probe' && liesUnder(instance.kind) === under) drawPart(painter, view, placement, instance);
		}
	};
	// A jumper goes over a chip and never under it.
	drawAll(true);
	for (const jumper of view.breadboard.jumpers) drawJumper(painter, view, jumper);
	drawAll(false);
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
	painter.rect(
		{ ...BOARD_BODY, x: board.x + BOARD_BODY.x, y: board.y + BOARD_BODY.y },
		{ color: BOARD_COLOURS.plastic },
		{ color: BOARD_COLOURS.edge, width: 1 }
	);
	// The channel a chip straddles, between e and f.
	const channel = at(-0.5, 8.15);
	painter.rect({ x: channel.x, y: channel.y, w: COLUMNS * PITCH, h: 0.7 * PITCH }, { color: BOARD_COLOURS.channel });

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
	for (const name of HOLES) {
		const offset = holeOffset(name)!;
		const colour = colours.get(name) ?? BOARD_COLOURS.hole;
		painter.rect(
			{ x: board.x + offset.x - half, y: board.y + offset.y - half, w: HOLE_SIZE, h: HOLE_SIZE },
			{ color: colour }
		);
	}
}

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

const holderPathsByKind = new Map<string, SymbolPaths>();

/** The drawing of a part that holds sockets, the size it is beside a board: made once. */
function holderPaths(kind: string, shape: BoardShape): SymbolPaths {
	const known = holderPathsByKind.get(kind);
	if (known) return known;
	const stroke = new Path2D();
	const fill = new Path2D();
	for (const line of boardSymbol(shape, true).shapes) {
		if (line.kind === 'path') (line.fill ? fill : stroke).addPath(new Path2D(line.d));
	}
	const paths = { stroke, fill, hasFill: true };
	holderPathsByKind.set(kind, paths);
	return paths;
}

/** What the modules show of a run, as `drawFace` reads it. */
export function facesOf(live: LiveBoard | null, ink: string): FaceView {
	return {
		displays: live?.displays ?? new Map(),
		matrices: live?.matrices,
		oleds: live?.oleds,
		servos: live?.servos ?? new Map(),
		meters: live?.meters,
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
		if (module.pixels) {
			const colours = live && pixelsAt(live, instance.name);
			for (const [i, spot] of module.pixels.entries()) {
				const middle = { x: at.x + spot.x, y: at.y + spot.y };
				painter.circle(middle, PIXEL.window, undefined, { color: view.theme.symbol, width: 1 });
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
		painter.transformed(at, 0, () => drawSensed(painter, instance, live !== null, view.theme.symbol));
		if (instance.kind === RELAY_MODULE_KIND) {
			const closed = (live?.segmentCurrent.get(`${id}:IN`) ?? 0) > RELAY_LED_ON;
			painter.transformed(at, 0, () => paintRelayArm(painter, closed, BOARD_COLOURS.silk));
		}
		const { dial, face, knobs = [], keys = [] } = module;
		for (const knob of dial ? [dial, ...knobs] : knobs) painter.transformed({ x: at.x + knob.x, y: at.y + knob.y }, knob.turn(instance.params), () => painter.strokePath(new Path2D(knob.grip), { color: view.theme.symbol, width: 1.5 }));
		for (const { x, y, w, h, on } of keys) if (on(instance.params)) painter.rect({ x: at.x + x, y: at.y + y, w, h }, { color: KEY_LIT });
		if (!face) continue;
		if (instance.kind === MOTOR_KIND) {
			// Text is placed on the screen and not in a part's frame, so it is told its own size.
			const sensed = live?.segmentCurrent.get(`${id}:speed`);
			if (sensed !== undefined) writeSpeed(painter, sensed, { x: at.x + face.x, y: at.y + face.y }, 'center', view.theme.symbol, face.scale);
			continue;
		}
		painter.enlarged({ x: at.x + face.x, y: at.y + face.y }, face.scale, () =>
			drawFace(painter, { ...facesOf(live, view.theme.symbol), times: face.scale }, uprightOf(instance))
		);
	}
}

/** What shows on a sensor of what it senses: water on a plate or on the traces, a reed's blades, a touched pad. */
function drawSensed(painter: Painter, { kind, params }: Instance, running: boolean, ring: string): void {
	const sensor = comparatorSensor(kind);
	// Nothing is sensed with no run.
	const value = (key: string) => (running ? Number(params[key] ?? 0) : 0);
	if (sensor?.head === 'soil' || sensor?.head === 'rain') paintWet(painter, sensor.head, value(sensor.key), sensor.legs.length);
	if (sensor?.head === 'reed') paintReed(painter, value(sensor.key) >= CONTACT_AT, sensor.legs.length, BOARD_COLOURS.silk);
	if (kind === WATER_KIND) paintWet(painter, 'water', value('wetness'));
	if (kind === TOUCH_KIND && value('touched') >= CONTACT_AT) paintTouch(painter, ring);
}

/** How large a pin's name is in large print: two of them are a pitch apart. */
const LARGE_NAME = 17;

/** A part that holds sockets: an Uno's board art as the schematic draws it, unturned, or a module's own. */
function drawHolder(painter: Painter, view: BreadboardView, instance: Instance, at: Point): void {
	const { theme } = view;
	const scale = painter.viewport.scale;
	const colour = partMark(view, instance.id) ?? theme.symbol;
	const module = moduleOf(lookOf(instance));
	const shape = holderShape(lookOf(instance));
	if (!shape) return;
	const paths = holderPaths(lookOf(instance), shape);
	for (const { x, y, r, colour } of module?.posts ?? []) painter.circle({ x: at.x + x, y: at.y + y }, r, { color: colour });
	painter.transformed(at, 0, () => {
		painter.strokePath(paths.stroke, { color: colour, width: 1.5 });
		if (paths.hasFill) painter.fillPath(paths.fill, { color: colour });
	});
	const { labels } = boardSymbol(module?.largeNames ? { ...shape, silkscreen: {} } : shape);
	for (const label of labels) {
		const place = labelPosition(label, 0);
		painter.text(
			label.text,
			{ x: at.x + place.x, y: at.y + place.y },
			{ size: Math.min((label.size ?? 11) * scale, 15), color: colour, ...labelPlacement(label.anchor, 0), minSize: 7 }
		);
	}
	if (module?.largeNames && LARGE_NAME * scale >= 5) {
		for (const [name, { x, y }] of Object.entries(module.pins)) {
			const text = module.silkscreen[name] ?? '';
			const print = (from: Point, angle: number, align: 'left' | 'center') =>
				painter.transformed(from, angle, () => painter.print(text, { x: 0, y: 0 }, { size: LARGE_NAME, color: colour, align, baseline: 'middle' }));
			if (module.faces === 'x') print({ x: at.x + x + 8, y: at.y + y }, 0, 'left');
			// A minus on its side is a bar.
			else if (text.length === 1) print({ x: at.x + x, y: at.y + y - 14 }, 0, 'center');
			else print({ x: at.x + x, y: at.y + y - 6 }, -90, 'left');
		}
	}
	if (module) drawName(painter, instance.name, { x: at.x, y: at.y + module.body.y - 0.6 * PITCH }, colour);
	for (const [key, socket] of view.table.holes) {
		if (!key.startsWith(`${instance.id}:`)) continue;
		const lit = marked(view, view.holeNet.get(key), key);
		if (lit) painter.rect({ x: socket.x - 4, y: socket.y - 4, w: 8, h: 8 }, { color: lit });
	}
}

function drawJumper(painter: Painter, view: BreadboardView, jumper: Jumper): void {
	const from = endPoint(view.table, jumper.from);
	const to = endPoint(view.table, jumper.to);
	if (!from || !to) return;
	const points = [from, ...(jumper.bends ?? []), to];
	const net = [jumper.from, jumper.to]
		.map((end) => ('on' in end ? view.holeNet.get(holeKey(end.on, end.hole)) : undefined))
		.find((n) => n !== undefined);
	// The selection is a halo of its own, so a fault's colour on the jumper still shows.
	if (view.selection?.has(jumper.id)) painter.polyline(points, { color: view.theme.accent, width: px(painter, 10.5) });
	// Lit with its net on hover, named by a mistake, or on a net a failed solve blames.
	const blamed = net !== undefined && view.faultNets.has(net) ? view.theme.danger : null;
	const lit = net !== undefined && net === view.hoverNet ? view.theme.accent : (partMark(view, jumper.id) ?? blamed);
	painter.polyline(points, { color: lit ?? '#15181d', width: px(painter, lit ? 7.5 : 6.5) });
	painter.polyline(points, { color: JUMPER_INK[jumper.colour], width: px(painter, 4.5) });
	for (const end of [from, to]) painter.circle(end, 2.2, { color: BOARD_COLOURS.leg });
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
	for (const end of to) painter.line(from, end, { color: BOARD_COLOURS.leg, width: px(painter, width) });
	for (const end of to) painter.circle(end, 1.8, { color: BOARD_COLOURS.leg });
}

/** A part's name, printed beside its body on the board. */
function drawName(painter: Painter, text: string, at: Point, colour: string = BOARD_COLOURS.ink): void {
	const scale = painter.viewport.scale;
	painter.text(text, at, { size: Math.min(9 * scale, 13), color: colour, baseline: 'middle', minSize: 6, weight: '600' });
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
	painter.transformed(at, rotation, () => {
		dip.layout.forEach((_, i) => {
			const near = i < dip.layout.length / 2;
			const x = ((near ? i : dip.layout.length - 1 - i) - (dip.layout.length / 2 - 1) / 2) * PITCH;
			const y = (dip.rows / 2) * PITCH;
			painter.rect({ x: x - 5, y: near ? edge : -y + 1, w: 10, h: y - 1 - edge }, { color: BOARD_COLOURS.leg });
			painter.rect({ x: x - 2, y: near ? y - 2 : -y - 2, w: 4, h: 4 }, { color: BOARD_COLOURS.leg });
		});
		const [x, y] = [length / 2, width / 2];
		const notch = DIP.notch;
		const body = new Path2D(`M${-x} ${-y} H${x} V${y} H${-x} ${dip.notch ? `V${notch} A${notch} ${notch} 0 0 0 ${-x} ${-notch} ` : ''}Z`);
		painter.fillPath(body, { color: BOARD_COLOURS.chip });
		painter.strokePath(body, { color: fault ?? '#0f1013', width: fault ? 1.5 : 1 });
		painter.circle({ x: -x + 9, y: y - 9 }, 2.5, { color: BOARD_COLOURS.cap });
	});
	// Clear of the notch and the dot, which are at one end.
	const middle = { x: at.x + (dip.notch ? (rotation === 180 ? -4 : 4) : 0), y: at.y };
	const name = chipName(chipOf(instance.kind)!, String(instance.params.family ?? ''));
	// Smaller on one so short that its name is as long as it is.
	const size = Math.min(12, (length - 6) / (0.62 * name.length));
	painter.text(name, { x: middle.x, y: middle.y - 7 }, {
		size: Math.min(size * painter.viewport.scale, 15),
		color: BOARD_COLOURS.mark,
		baseline: 'middle',
		minSize: 5,
		weight: '600'
	});
	drawName(painter, instance.name, { x: middle.x, y: middle.y + 9 }, BOARD_COLOURS.silk);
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
	painter.transformed(at, rotation, () => {
		painter.fillPath(body, { color: BOARD_COLOURS.chip });
		painter.strokePath(body, { color: fault ?? '#0f1013', width: fault ? 1.5 : 1 });
		for (const path of lamps.values()) painter.fillPath(path, { color: BOARD_COLOURS.lamp });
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

const pluggedPaths = new Map<string, { board: Path2D; stroke: Path2D; fill: Path2D }>();

/** A board on its pins, as a Nano is: opaque, for it covers the holes between its rows. */
function drawPlugged(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null): void {
	const { kind } = instance;
	const shape = circuitBoard(kind)!;
	let paths = pluggedPaths.get(kind);
	if (!paths) {
		const [outline, ...strokes] = shape.art.strokes;
		paths = { board: new Path2D(outline), stroke: new Path2D(), fill: new Path2D() };
		for (const d of strokes) paths.stroke.addPath(new Path2D(d));
		for (const d of shape.art.fills) paths.fill.addPath(new Path2D(d));
		for (const { x, y } of shape.lights) paths.stroke.addPath(new Path2D(`M${x - 6} ${y - 3.5} h12 v7 h-12 Z`));
		pluggedPaths.set(kind, paths);
	}
	const { board, stroke, fill } = paths;
	const { at, rotation } = boardPlace(legs);
	const scale = painter.viewport.scale;
	const silk = { color: BOARD_COLOURS.silk };
	painter.transformed(at, rotation, () => {
		painter.fillPath(board, { color: BOARD_COLOURS.pcb });
		painter.strokePath(board, { color: fault ?? '#0f4a4d', width: fault ? 2 : 1 });
		// What reaches out over the edge covers holes too: the USB socket.
		painter.fillPath(stroke, { color: BOARD_COLOURS.pcb });
		painter.strokePath(stroke, { ...silk, width: 1 });
		painter.fillPath(fill, silk);
	});
	for (const leg of legs) painter.circle(leg, 2.5, { color: BOARD_COLOURS.leg });
	for (const label of symbolGeometry(kind, instance.params).labels) {
		const place = labelPosition(label, rotation);
		painter.text(
			label.text,
			{ x: at.x + place.x, y: at.y + place.y },
			{ size: Math.min((label.size ?? 11) * scale, 15), ...silk, ...labelPlacement(label.anchor, 0), minSize: 5 }
		);
	}
	// On the board, by its title: the strips beside it are where the jumpers go.
	const title = shape.art.print[0];
	const place = transformPoint(title.x, title.y + 0.9 * PITCH, rotation, false);
	drawName(painter, instance.name, { x: at.x + place.x, y: at.y + place.y }, BOARD_COLOURS.silk);
}

/** A carrier on its pins: its board covers the holes under it, and what is printed on it is the right way up. */
function drawCarrier(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null, high = atRest(instance).thrown ?? false): void {
	const carrier = carrierOf(lookOf(instance));
	if (!carrier) return;
	const { board } = carrier;
	const { at, rotation } = boardPlace(legs);
	painter.transformed(at, rotation, () => {
		painter.rect(board, { color: BOARD_COLOURS.carrier }, { color: fault ?? '#1f2640', width: fault ? 2 : 1 });
		if (instance.kind !== 'toggle') return;
		const { x, y, body, knob } = TOGGLE;
		const block = (middle: number, w: number, h: number, color: string) => painter.rect({ x: middle - w / 2, y: y - h / 2, w, h }, { color });
		block(x, body.w, body.h, BOARD_COLOURS.shell);
		block(x, body.w - 12, knob.h + 2, BOARD_COLOURS.chip);
		block(x + knobAt(high), knob.w, knob.h, BOARD_COLOURS.knob);
	});
	for (const leg of legs) painter.circle(leg, 3, { color: BOARD_COLOURS.leg });
	paintCarrierPrint(painter, instance, at, rotation, 15);
	const { x, y, w, h } = pluggedBounds(board, legs);
	// Between two rows of holes, below it.
	const row = Math.max(...legs.map((leg) => leg.y));
	drawName(painter, instance.name, { x: x + w / 2, y: row + (Math.ceil((y + h - row) / PITCH - 0.3) + 0.5) * PITCH });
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
	// Off to one side of the legs, square to them, so the name is not on the body.
	const normal = span > 0 ? { x: -(b.y - a.y) / span, y: (b.x - a.x) / span } : { x: 0, y: -1 };
	let reach = DISC.radius;

	if (instance.kind === 'resistor') {
		// Shorter than its body, it stands up on its first leg.
		const standing = stands(span, RESISTOR.length);
		const body = standing ? a : mid;
		drawLegs(painter, body, standing ? [b] : [a, b]);
		const length = standing ? 2 * RESISTOR.radius : RESISTOR.length;
		reach = standing ? RESISTOR.radius : RESISTOR.radius + 2;
		painter.transformed(body, angle, () => {
			const r = RESISTOR.radius;
			const ink = { color: BOARD_COLOURS.resistor };
			if (standing) {
				painter.circle({ x: 0, y: 0 }, r, ink, { color: fault ?? '#9b8a68', width: 1 });
				return;
			}
			painter.rect({ x: -length / 2 + r, y: -r, w: length - 2 * r, h: 2 * r }, ink);
			painter.circle({ x: -length / 2 + r, y: 0 }, r, ink);
			painter.circle({ x: length / 2 - r, y: 0 }, r, ink);
			const bands = resistorBands(Number(instance.params.resistance), Number(instance.params.tolerance));
			if (bands) {
				const band = (colour: BandColour, x: number) =>
					painter.rect({ x, y: -r, w: 0.14 * PITCH, h: 2 * r }, { color: BAND_INK[colour] });
				const start = -length / 2 + r + 0.05 * PITCH;
				bands.value.forEach((colour, i) => band(colour, start + i * 0.24 * PITCH));
				if (bands.tolerance) band(bands.tolerance, length / 2 - r - 0.1 * PITCH);
			}
			if (fault) painter.rect({ x: -length / 2, y: -r - 2, w: length, h: 2 * r + 4 }, undefined, { color: fault, width: 1.5 });
		});
	} else if (instance.kind === 'diode') {
		const { length, radius, body, band, lead, wide } = diodeSize(instance);
		const standing = stands(span, length);
		drawLegs(painter, standing ? a : mid, [a, b], (1.6 * lead) / 0.3);
		// The large one's name is nearer, clear of a small one two rows on.
		reach = wide > 1 ? radius - 3 : radius + 2;
		painter.transformed(standing ? a : mid, angle, () => {
			if (standing) {
				// Its cathode is up, with the other lead bent over from it.
				painter.circle({ x: 0, y: 0 }, radius, { color: body }, { color: fault ?? band, width: px(painter, 1.6) });
				painter.line({ x: 0, y: 0 }, { x: radius, y: 0 }, { color: BOARD_COLOURS.leg, width: px(painter, (1.6 * lead) / 0.3) });
				return;
			}
			painter.rect({ x: -length / 2, y: -radius, w: length, h: 2 * radius }, { color: body });
			// The band, by the cathode.
			painter.rect({ x: length / 2 - 0.35 * wide * PITCH, y: -radius, w: 0.2 * wide * PITCH, h: 2 * radius }, { color: band });
			if (fault) painter.rect({ x: -length / 2, y: -radius - 2, w: length, h: 2 * radius + 4 }, undefined, { color: fault, width: 1.5 });
		});
	} else if (instance.kind === 'led' || instance.kind === BICOLOUR_KIND || instance.kind === 'phototransistor') {
		drawLegs(painter, mid, [a, b]);
		reach = LED.radius;
		painter.transformed(mid, angle, () => {
			// The flat side of the rim is by the second leg: the cathode, or the collector.
			drawLens(painter, flatLensInk(lensColour(instance)), 1, fault);
			if (instance.kind === 'phototransistor') painter.rect({ x: -0.6 * MM, y: -0.6 * MM, w: 1.2 * MM, h: 1.2 * MM }, { color: BOARD_COLOURS.die });
		});
	} else {
		drawLegs(painter, mid, [a, b]);
		reach = DISC.thick / 2 + 2;
		painter.transformed(mid, angle, () => {
			const r = DISC.thick / 2;
			const end = DISC.radius - r;
			const edge = new Path2D(`M${-end} ${-r} H${end} A${r} ${r} 0 0 1 ${end} ${r} H${-end} A${r} ${r} 0 0 1 ${-end} ${-r} Z`);
			painter.fillPath(edge, { color: BOARD_COLOURS.capacitor });
			painter.strokePath(edge, { color: fault ?? '#9a6420', width: fault ? 1.5 : 1 });
		});
	}

	const gap = reach + 0.45 * PITCH;
	drawName(painter, instance.name, { x: mid.x + normal.x * gap, y: mid.y + normal.y * gap });
}

/** A round lens from above, flat on the side `way` it is turned to. In its own frame. */
function drawLens(painter: Painter, ink: string, way: 1 | -1, fault: string | null): void {
	painter.circle({ x: 0, y: 0 }, LED.radius, { color: ink, alpha: 0.85 }, { color: fault ?? '#00000066', width: fault ? 1.5 : 1 });
	const flat = LED.radius * 0.8;
	const chord = Math.sqrt(LED.radius ** 2 - flat ** 2);
	painter.line({ x: way * flat, y: -chord }, { x: way * flat, y: chord }, { color: '#00000088', width: px(painter, 1.5) });
}

/** Where each LED of an RGB one is in its lens, from the middle: in the order of their legs. */
const RGB_DICE: readonly number[] = [-1.1 * MM, 0.35 * MM, 1.2 * MM];

/** An RGB LED: a clear lens over the middle of its four legs, its three LEDs seen in it. */
function drawRgbLed(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null): void {
	const at = middle(legs[0], legs[3]);
	drawLegs(painter, at, legs);
	painter.transformed(at, legsAngle(legs[0], legs[3]), () => {
		drawLens(painter, ledInk('white'), -1, fault);
		RGB_CHANNELS.forEach(({ rgb }, i) => painter.circle({ x: RGB_DICE[i], y: 0 }, 0.4 * MM, { color: `rgb(${rgb.join(', ')})` }));
	});
	drawName(painter, instance.name, { x: at.x, y: Math.max(at.y + LED.radius, ...legs.map((leg) => leg.y)) + 0.45 * PITCH });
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
	const terminals = batterySnaps(at);
	for (const [from, to, colour] of [
		[terminals.plus, plus, JUMPER_INK.red],
		[terminals.minus, minus, JUMPER_INK.black]
	] as const) {
		painter.line(from, to, { color: '#15181d', width: px(painter, 5) });
		painter.line(from, to, { color: colour, width: px(painter, 3.2) });
		painter.circle(to, 2.2, { color: BOARD_COLOURS.leg });
	}
	painter.rect(
		{ x: at.x - w / 2, y: at.y - h / 2, w, h },
		{ color: BOARD_COLOURS.battery },
		{ color: fault ?? '#555b66', width: fault ? 1.5 : 1 }
	);
	painter.rect({ x: at.x - w / 2, y: at.y - h / 2, w: w * 0.3, h }, { color: BOARD_COLOURS.band });
	for (const [terminal, sign] of [
		[terminals.plus, '+'],
		[terminals.minus, '−']
	] as const) {
		painter.rect({ x: terminal.x - 4, y: terminal.y - 5, w: 4, h: 10 }, { color: BOARD_COLOURS.leg });
		painter.text(sign, { x: terminal.x + 9, y: terminal.y }, {
			size: Math.min(9 * painter.viewport.scale, 13),
			color: '#e8eaee',
			baseline: 'middle',
			minSize: 6
		});
	}
	// In the middle of the dark part of the block.
	painter.text(formatWithUnit(Number(instance.params.voltage), 'V'), { x: at.x + 0.15 * w, y: at.y }, {
		size: Math.min(16 * painter.viewport.scale, 18),
		color: '#e8eaee',
		baseline: 'middle',
		minSize: 6,
		weight: '600'
	});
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
	painter.rect(body, { color: BOARD_COLOURS.button }, { color: fault ?? '#000000', width: fault ? 1.5 : 1 });
	painter.circle(centre(body), BUTTON.cap.radius, { color: BOARD_COLOURS.cap }, { color: '#000000', width: 1 });
	drawName(painter, instance.name, { x: body.x + body.w / 2, y: around(legs, 0).y + around(legs, 0).h + 0.75 * PITCH });
}

/** Legs that come out of a body's side: each from its hole to the nearest point of the body. */
function drawTucked(painter: Painter, body: Rect, legs: readonly Point[]): void {
	const clamp = (value: number, from: number, size: number) => Math.min(Math.max(value, from), from + size);
	for (const leg of legs) {
		painter.line(leg, { x: clamp(leg.x, body.x, body.w), y: clamp(leg.y, body.y, body.h) }, { color: BOARD_COLOURS.leg, width: px(painter, 2.5) });
		painter.rect({ x: leg.x - 3, y: leg.y - 3, w: 6, h: 6 }, { color: BOARD_COLOURS.leg });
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
	painter.rect(body, { color: BOARD_COLOURS.trimmer }, { color: fault ?? '#1d3c6c', width: fault ? 1.5 : 1 });
	painter.circle(at, radius, { color: BOARD_COLOURS.knob });
	// A quarter of a turn either side of straight up is the end of the track.
	const axis = Math.atan2(legs[legs.length - 1].y - legs[0].y, legs[legs.length - 1].x - legs[0].x);
	const position = Math.min(Math.max(Number(instance.params.position ?? 0.5), 0), 1);
	const turn = axis - Math.PI / 2 + (position - 0.5) * 1.5 * Math.PI;
	const slot = radius * 0.9;
	painter.line(
		{ x: at.x - Math.cos(turn) * slot * 0.4, y: at.y - Math.sin(turn) * slot * 0.4 },
		{ x: at.x + Math.cos(turn) * slot, y: at.y + Math.sin(turn) * slot },
		{ color: '#1b1d21', width: px(painter, 2.5) }
	);
	drawName(painter, instance.name, { x: at.x, y: body.y + body.h + 0.45 * PITCH });
}

/** A TO-92 case from above: round behind, cut flat in front, over three legs in a row. */
function drawTo92(painter: Painter, instance: Instance, print: string, legs: readonly Point[], fault: string | null): void {
	const [first, last] = [legs[0], legs[legs.length - 1]];
	const at = middle(first, last);
	const { radius, flat } = TO92;
	for (const leg of legs) painter.circle(leg, 1.8, { color: BOARD_COLOURS.leg });
	const angle = (Math.atan2(last.y - first.y, last.x - first.x) * 180) / Math.PI;
	painter.transformed(at, angle, () => {
		const half = Math.sqrt(radius * radius - flat * flat);
		const body = new Path2D(`M${half} ${flat} A${radius} ${radius} 0 1 0 ${-half} ${flat} Z`);
		painter.fillPath(body, { color: BOARD_COLOURS.chip });
		painter.strokePath(body, { color: fault ?? '#0f1013', width: fault ? 1.5 : 1 });
	});
	painter.text(print, at, {
		size: Math.min(6 * painter.viewport.scale, 9),
		color: BOARD_COLOURS.silk,
		baseline: 'middle',
		minSize: 5
	});
	drawName(painter, instance.name, { x: at.x, y: at.y + radius + 0.45 * PITCH });
}

/** A part in a case of its own from above, as it is with no run, or as `state` says. */
function drawCase(painter: Painter, instance: Instance, legs: readonly Point[], fault: string | null, state = atRest(instance)): void {
	const cased = caseKind(instance);
	const { at, angle } = casePlace(cased, legs);
	drawLegs(painter, at, legs);
	const outlines = caseOutlines(cased, legs);
	const marks = caseMarks(instance, state);
	painter.transformed(at, angle, () => {
		// Twice as wide as it is seen: the half inside is under what is drawn next.
		for (const outline of caseOf(cased)!.outlines) painter.strokePath(outlinePath(outline), { color: fault ?? '#0f1013', width: fault ? 4 : 2 });
		for (const mark of marks) {
			if (mark.shape === 'outline') painter.fillPath(outlinePath(mark.points), { color: mark.fill });
			else if (mark.shape === 'line') painter.polyline(mark.points.map(({ x, y }) => ({ x: x * MM, y: y * MM })), { color: mark.colour, width: px(painter, mark.width * MM) });
		}
	});
	// Print is kept the right way up, as a chip's is. A TO-220 or a SOT-223 turned a quarter has the room for its pins and not
	// for its number, which goes with its name.
	const number = (cased === 'regulator' || cased === 'sot223') && Math.abs(Math.round(angle)) % 180 === 90 ? to220Print(instance).name : null;
	for (const mark of marks) {
		if (mark.shape !== 'text' || mark.text === number) continue;
		const size = mark.size * MM * painter.viewport.scale;
		painter.text(mark.text, onCase({ at, angle }, mark.at), { size: Math.min(size, 15), color: mark.colour, baseline: 'middle', minSize: 4.5, weight: '600' });
	}
	const { x, y, w, h } = around(outlines.flat(), 0);
	// Below it, and between two rows of holes.
	const row = Math.max(...legs.map((leg) => leg.y));
	const below = row + (Math.ceil((y + h - row) / PITCH - 0.3) + 0.5) * PITCH;
	drawName(painter, number ? `${instance.name} ${number}` : instance.name, { x: x + w / 2, y: below });
}

/** How far a buzzer's waves are from its middle, and how much of a turn each is, in both views. */
export const WAVES: readonly number[] = [8 * MM, 10.4 * MM];
export const WAVE_SWEEP = Math.PI / 2;

/** The jumpers over a part, again, after a run has painted it: they are over that too. */
function drawJumpersOver(painter: Painter, view: BreadboardView, placement: Placement, instance: Instance): void {
	const face = partBody(view.table, placement, instance)!.bounds;
	const over = view.breadboard.jumpers.filter((jumper) => passesOver(view.table, jumper, face));
	if (over.length > 0) painter.within(face, () => over.forEach((jumper) => drawJumper(painter, view, jumper)));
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
		if (instance.kind === 'pushbutton') {
			if (!live.pressed.has(instance.id)) continue;
			const body = around(legs, BUTTON_PAD);
			painter.circle(centre(body), BUTTON.cap.radius * 0.8, { color: view.theme.accent }, { color: '#000000', width: 1 });
			continue;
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
			continue;
		}
		if (rgb) {
			painter.transformed(at, legsAngle(legs[0], legs[legs.length - 1]), () =>
				RGB_CHANNELS.forEach(({ key }, i) => {
					if (gone(`${instance.id}:${key}`)) painter.circle({ x: RGB_DICE[i], y: 0 }, 0.4 * MM, { color: BOARD_COLOURS.burntLamp });
				})
			);
			const light = live.showLight ? rgbLight(instance.id, live.segmentCurrent, gone) : null;
			if (light) drawLight(painter, at, light.rgb, light.lit);
			continue;
		}
		if (!live.showLight) continue;
		const { rgb: colour, lit, halo } = lensLight(instance, live.instanceCurrent.get(instance.id) ?? 0);
		if (lit === 0) continue;
		if (halo) drawLight(painter, at, colour, lit);
		else painter.circle(at, 0.45 * LED.radius, { color: `rgb(${colour.join(', ')})`, alpha: Math.min(0.3 + 0.6 * lit, 0.9) });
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
