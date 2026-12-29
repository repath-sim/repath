/**
 * Drawing the live layer over the schematic.
 *
 * Sits on its own canvas above the static drawing, so a playing animation
 * repaints only this and never re-rasterizes the components underneath.
 *
 * Everything here is a function of the playback instant and nothing else, with
 * one exception: the current dots carry a phase, because motion is the one thing
 * that cannot be read off a single frozen moment. That exception is why `tick`
 * exists, and the phase advances with *playback* rather than with the wall
 * clock — so it holds still under a paused transport, and rewinds and races when
 * the timeline is dragged.
 */

import { rectExpand, type Painter, type Rect, type Vec2 } from '$lib/canvas';
import { CURRENT_DOT, advance, drawRun, holdReadings, voltageColour, type AnimationState } from './animate';
import {
	drawnReach,
	instanceVisible,
	JUNCTION_RADIUS,
	LABEL_GAP,
	leadAxis,
	symbolPaths,
	wireVisible
} from './draw';
import type { FlowContext, FlowFrame } from './flow';
import type { Piece } from './runs';
import {
	BARS,
	FILAMENT,
	brightness,
	lampLevel,
	lightLevel,
	RGB_CHANNELS,
	RGB_KIND,
	rgbLight,
	ledColour,
	SEGMENTS,
	SEGMENT_SHAPES,
	type Burnout,
	DIGITS,
	digitSegment
} from './led';
import { burnAt, drawBurn } from './burnout';
import { drawLight, whiteHot } from './light';
import { seeded } from './seeded';
import { formatWithUnit } from '$lib/units';
import {
	chipOf,
	definitionFor,
	definitionOf,
	narrowLabels,
	pointKey,
	transformPoint,
	wireStart,
	type Instance,
	type Schematic,
	type Wire
} from './model';
import { instanceBounds, instancePins } from './scene';
import { BUZZER_KIND, noteName, toneAt, type BuzzerTrack } from './buzzer';
import {
	LCD_KIND,
	LCDS,
	LCD2004_KIND,
	LCD2004_PARALLEL_KIND,
	LCD_PARALLEL_KIND,
	dotAt,
	frameAt,
	shownCells,
	type LcdFrame
} from './lcd';
import {
	DOT_RADIUS,
	MATRIX_FACE,
	MATRIX_KIND,
	MATRIX_SIZE,
	dotLit,
	matrixDot,
	type MatrixFrame
} from './max7219';
import { TM1637_FACE, TM1637_KIND } from './tm1637';
import { STEPPER_KIND } from './stepper-motor';
import { faceOf } from './part-code';
import { currentLanguage } from '../i18n';
import { supplyText, type InstrumentReading, type SupplyReading } from '../meter';
import { drawInstrumentScreen } from './instrument-screen';
import { onScreen } from './screen';
import { COUNTER_KIND, COUNTER_SCREEN, GENERATOR_KIND, GENERATOR_SCREEN, WATTMETER_KIND, WATTMETER_SCREEN, INSTRUMENT_KINDS, METER_KIND, METER_SCREEN, SUPPLY_KIND, SUPPLY_SCREEN, PATTERN_KIND, PATTERN_SCREEN, TRACER_KIND, TRACER_SCREEN } from './instruments';
import { RGB_ROWS } from './symbols';
import { MOTOR_KIND, MOTOR_RADIUS, motorSpeed } from './motor';
import { LEDMATRIX_KIND, MATRIX_LEDS } from './led-matrix';
import { comparatorSensor } from './comparator-sensors';
import { TOUCH_KIND, WATER_KIND } from './pad-sensors';
import { OLED_DOTS, OLED_GLASS, OLED_KIND, oledBands, oledRuns, type OledFrame } from './oled';
import { PIXELS_KIND, pixelLight, symbolPixels, type PixelFrame } from './ws2812';
import { drawHandFace } from './hand-face';
import { WORKED_KINDS, type HandState } from './hands';
import { SERVO_KIND, SERVO_START_ANGLE, hornPath, servoAt, type ServoFrame } from './servo';

export interface DynamicView {
	schematic: Schematic;
	frame: FlowFrame;
	context: FlowContext;
	animation: AnimationState;
	netOfPoint: ReadonlyMap<string, number>;
	/** Where three or more wires meet, drawn again here in the net's colour. */
	junctions: readonly Vec2[];
	showVoltage: boolean;
	showCurrent: boolean;
	showLight: boolean;
	showValues: boolean;
	/** Whether the transport is running. Read by the drawing, not by `tick`. */
	running: boolean;
	/** Where playback is, in simulated seconds. */
	time: number;
	/** The width of the screen in simulated seconds, which sets how long a blown fuse flashes. */
	stopTime: number;
	/** No motion wanted: an LED that burns goes dark, and nothing flies. */
	still?: boolean;
	/** Instance id -> the moment that LED failed. */
	burnouts: ReadonlyMap<string, Burnout>;
	/** What each LCD module showed during the run, by name, oldest first. */
	displays: ReadonlyMap<string, readonly LcdFrame[]>;
	/** What each LED matrix lit during the run, by name, oldest first. */
	matrices?: ReadonlyMap<string, readonly MatrixFrame[]>;
	/** What each OLED showed during the run, by name, oldest first. */
	oleds?: ReadonlyMap<string, readonly OledFrame[]>;
	/** What the addressable LEDs showed during the run, by name, oldest first. */
	pixels?: ReadonlyMap<string, readonly PixelFrame[]>;
	/** What each multimeter and bench supply shows, by name. */
	meters?: ReadonlyMap<string, InstrumentReading>;
	/** What each buzzer played during the run, by name. */
	buzzers: ReadonlyMap<string, BuzzerTrack>;
	/** Where each servo's horn was during the run, by name, oldest first. */
	servos: ReadonlyMap<string, readonly ServoFrame[]>;
	/** The modules that a hand works, by id. */
	hands?: ReadonlyMap<string, HandState>;
	/** How many times larger a module is drawn than its symbol, on a board. */
	times?: number;
	/** The colour symbols are drawn in, for what this layer draws of one. */
	ink: string;
	/**
	 * Nets whose voltage is an artifact rather than a measurement.
	 *
	 * A node with nothing holding it sits whereever the leakage in the model puts
	 * it, which here is somewhere near a rail. Printing that number beside the
	 * wire, in the same style as every real reading on the drawing, is how a
	 * floating input comes to look like a working one — so these say what they
	 * are instead, and keep the wire's plain colour rather than a voltage's.
	 */
	floating: ReadonlySet<number>;
	/** What is selected, and the halo colour — this layer paints over both. */
	selection: ReadonlySet<string>;
	selectionColour: string;
}

/**
 * Advance the animation. Call once per frame, before drawing.
 *
 * `wall` is how far *playback* moved, in seconds of watching, not how long the
 * frame took — so it is negative when the timeline is dragged backwards — and
 * `multiple` is the speed setting.
 *
 * Which also means there is nothing to gate on the transport: paused and
 * untouched, playback has not moved, `wall` is zero, and the dots hold where
 * they are of their own accord.
 */
export function tick(view: DynamicView, wall: number, multiple = 1): void {
	if (wall === 0) return;
	// The figures are carried whether or not the dots are shown: held only while
	// they were, switching them off left every figure where it was at that moment.
	holdReadings(view.animation, view.frame.instanceCurrent, wall * multiple);
	if (!view.showCurrent) return;
	const scale = view.animation.scale ?? view.context.currentScale;
	advance(view.animation, view.frame, scale, wall, multiple, view.context.runs);
}

export function drawDynamic(painter: Painter, view: DynamicView, visible: Rect): void {
	const { frame, context, schematic } = view;
	const region = rectExpand(visible, 60);
	const inside = (x: number, y: number) =>
		x >= region.x && x <= region.x + region.w && y >= region.y && y <= region.y + region.h;

	if (view.showVoltage) {
		for (const wire of schematic.wires) {
			const start = wireStart(wire);
			const net = view.netOfPoint.get(pointKey(start.x, start.y));
			if (net === undefined) continue;
			const volts = frame.netVoltage.get(net);
			if (volts === undefined) continue;
			// Left in the plain wire colour: colouring it by a voltage nothing
			// decided would be the loudest claim on the drawing.
			if (view.floating.has(net)) continue;
			// By the box the wire spans, not by its corners: a long wire crossing
			// the view with both ends off it is on screen all the same.
			if (!wireVisible(wire, region)) continue;
			// Painted opaquely over the static wire, so a selected one would stop
			// looking selected the moment anything was running — which is exactly
			// when you are most likely to be picking wires out to look at. What it is
			// carrying is on the scope; that it is the one you picked is not.
			const chosen = view.selection.has(wire.id);
			painter.polyline(wire.points, {
				color: chosen ? view.selectionColour : voltageColour(volts, context.voltageRange),
				width: chosen ? 2.4 : 2
			});
		}

		// The wires just painted sit over the static layer, junction dots included,
		// so a junction on a live net vanished under its own wires the moment a
		// run started. Painted again on top, in the colour of the net it marks.
		for (const dot of view.junctions) {
			if (!inside(dot.x, dot.y)) continue;
			const net = view.netOfPoint.get(pointKey(dot.x, dot.y));
			if (net === undefined || view.floating.has(net)) continue;
			const volts = frame.netVoltage.get(net);
			if (volts === undefined) continue;
			painter.dot(dot, JUNCTION_RADIUS, { color: voltageColour(volts, context.voltageRange) });
		}
	}

	if (view.showCurrent) {
		const scale = view.animation.scale ?? context.currentScale;
		const shows = ({ leg }: Piece) => segmentVisible({ x: leg.ax, y: leg.ay }, { x: leg.bx, y: leg.by }, region);
		const { wrecks } = view.animation.burns;
		for (const run of context.runs) {
			// Nothing flows through a burnt LED, and the row that is still fading
			// there would be drawn across the gap in it.
			if (wrecks.size > 0 && run.pieces.some(({ leg }) => !leg.wire && wrecks.has(leg.key.slice(2)))) continue;
			// Until the envelope exists — the first frame of a run, or a paused one
			// just operated — the instant's own current stands in.
			const held = view.animation.level.get(run.key);
			drawRun(
				painter,
				run,
				held ?? Math.abs(frame.runCurrent.get(run.key) ?? 0),
				held === undefined ? 1 : (view.animation.glow.get(run.key) ?? 0),
				scale,
				// Not yet moved: in line with whatever it goes on from.
				view.animation.phase.get(run.key) ?? run.follows[0]?.shift ?? 0,
				CURRENT_DOT,
				shows
			);
		}
	}

	if (view.showValues) drawReadings(painter, view, inside);

	// Not gated on `showLight`: a part that has been destroyed is a fact about the
	// circuit, not a lighting effect. Switching the light layer off has to leave a
	// blown fuse looking blown, or the drawing contradicts both the panel and the
	// scope trace that steps at the moment it failed.
	for (const instance of schematic.instances) {
		const lights = chipOf(instance.kind)?.board?.lights ?? (comparatorSensor(instance.kind) ? SENSOR_LIGHTS : PAD_SENSOR_LIGHTS[instance.kind]);
		if (!LIT.has(instance.kind) && !lights && instance.kind !== SERVO_KIND && !WORKED_KINDS.has(instance.kind)) continue;
		if (!instanceVisible(instance, region, 0)) continue;
		if (lights) {
			if (view.showLight) drawBoardLights(painter, view.frame.segmentCurrent, instance, lights);
			continue;
		}
		if (instance.kind === 'led' || instance.kind === 'bicolour') drawLed(painter, view, instance);
		else if (instance.kind === RGB_KIND) drawRgb(painter, view, instance);
		else if (instance.kind === 'display7') drawDigit(painter, view, instance);
		else if (instance.kind === 'display7x4') drawDigits(painter, view, instance);
		else if (instance.kind === 'fuse' || instance.kind === 'electrolytic') drawFuse(painter, view, instance);
		else if (instance.kind === 'bargraph') drawBars(painter, view, instance);
		else if (instance.kind === LEDMATRIX_KIND) drawMatrixLeds(painter, view, instance);
		else if (instance.kind === 'lamp') drawLamp(painter, view, instance);
		else if (instance.kind === BUZZER_KIND) drawBuzzer(painter, view, instance);
		else if (instance.kind === MOTOR_KIND) drawMotor(painter, view, instance);
		else drawFace(painter, view, instance);
	}
}

/** What a module shows of a run: all its face needs, on the schematic or beside a breadboard. */
export type FaceView = Pick<
	DynamicView,
	'displays' | 'matrices' | 'oleds' | 'pixels' | 'servos' | 'meters' | 'hands' | 'times' | 'time' | 'ink' | 'selection' | 'selectionColour'
>;

/** What a module shows at the playback instant: a display's picture, a servo's horn. */
export function drawFace(painter: Painter, view: FaceView, instance: Instance): void {
	if (Object.hasOwn(LCDS, instance.kind)) drawLcd(painter, view, instance);
	else if (instance.kind === MATRIX_KIND) drawMatrix(painter, view, instance);
	else if (instance.kind === OLED_KIND) drawOled(painter, view, instance);
	else if (instance.kind === PIXELS_KIND) drawPixels(painter, view, instance);
	else if (instance.kind === SERVO_KIND) drawServo(painter, view, instance);
	else if (WORKED_KINDS.has(instance.kind)) drawHandFace(painter, { hands: view.hands, ink: view.selection.has(instance.id) ? view.selectionColour : view.ink, touch: SOUND, times: view.times }, instance);
	else if (INSTRUMENT_KINDS.has(instance.kind)) drawInstrumentScreen(painter, instance, view.meters?.get(instance.name));
	else {
		const frame = frameAt(view.matrices?.get(instance.name) ?? [], view.time);
		if (frame) faceOf(instance.kind)?.(painter, instance, frame);
	}
}

/** The part of a display's symbol `drawFace` paints all of. */
export const SCREENS: Readonly<Record<string, Rect>> = {
	...Object.fromEntries(Object.entries(LCDS).map(([kind, { glass }]) => [kind, glass])),
	[MATRIX_KIND]: MATRIX_FACE,
	[TM1637_KIND]: TM1637_FACE,
	[OLED_KIND]: OLED_GLASS,
	[METER_KIND]: METER_SCREEN,
	[GENERATOR_KIND]: GENERATOR_SCREEN,
	[SUPPLY_KIND]: SUPPLY_SCREEN,
	[COUNTER_KIND]: COUNTER_SCREEN,
	[WATTMETER_KIND]: WATTMETER_SCREEN,
	[PATTERN_KIND]: PATTERN_SCREEN,
	[TRACER_KIND]: TRACER_SCREEN
};

/** Another string whenever `drawFace` would paint another picture on a display, or null where it paints none. */
export function screenKey(view: FaceView, { kind, name, params }: Instance): string | null {
	if (kind === METER_KIND) {
		const reading = view.meters?.get(name);
		// A reading of another function is painted as dashes, whose unit is the jack's.
		return reading && 'beep' in reading && reading.mode === params.mode
			? `${reading.mode}/${reading.text}/${reading.unit}/${reading.beep}`
			: `${params.mode}/${params.input}`;
	}
	if (kind === SUPPLY_KIND) {
		const reading = view.meters?.get(name);
		return `${JSON.stringify(params)}/${JSON.stringify(reading?.mode === 'supply' ? shownSupply(reading) : null)}`;
	}
	if (kind === GENERATOR_KIND) return `${currentLanguage()}/${JSON.stringify(params)}`;
	if (kind === PATTERN_KIND) return `${currentLanguage()}/${JSON.stringify(params)}`;
	if (kind === TRACER_KIND) {
		const reading = view.meters?.get(name);
		return `${currentLanguage()}/${JSON.stringify(params)}/${reading?.mode === 'curves' ? reading.stamp : ''}`;
	}
	if (kind === COUNTER_KIND || kind === WATTMETER_KIND) {
		const reading = view.meters?.get(name);
		return `${currentLanguage()}/${JSON.stringify(params)}/${reading?.mode === 'readout' ? reading.text : ''}`;
	}
	if (Object.hasOwn(LCDS, kind)) {
		const frame = frameAt(view.displays.get(name) ?? [], view.time);
		const blink = frame?.blink == null ? 0 : Math.floor(view.time / frame.blinkInterval) % 2;
		return frame && `${frame.version}/${blink}/${frame.backlight}/${frame.contrast ?? 1}`;
	}
	if (kind === MATRIX_KIND || faceOf(kind)) {
		const frame = frameAt(view.matrices?.get(name) ?? [], view.time);
		return frame && String(frame.version);
	}
	return kind === OLED_KIND ? (frameAt(view.oleds?.get(name) ?? [], view.time)?.look ?? null) : null;
}

/** The figures of a supply as its glass prints them: another picture only when one of them turns. */
const shownSupply = ({ channels }: SupplyReading) => channels.map((channel) => ({ ...supplyText(channel), state: channel.state }));

/** A motor's speed in r/min, to three figures, with a minus when it turns backwards. */
export function writeSpeed(painter: Painter, sensed: number, at: Vec2, align: 'center' | 'left', color: string, times = 1): void {
	const speed = motorSpeed(sensed);
	const shown = Math.abs(speed) < 50 ? 0 : Number(speed.toPrecision(3));
	painter.text(`${String(shown).replace('-', '−')} r/min`, at, {
		size: Math.min(11 * times * painter.viewport.scale, 14),
		color,
		align,
		baseline: 'middle'
	});
}

/** The speed beside a motor on the schematic: under what is printed there, which is at the side of one that stands. */
function drawMotor(painter: Painter, view: DynamicView, instance: Instance): void {
	const sensed = view.frame.segmentCurrent.get(`${instance.id}:speed`);
	if (sensed === undefined) return;
	const standing = instance.rotation === 90 || instance.rotation === 270;
	// Its current is written there too when the values are shown.
	const down = view.showValues ? LINE : 0;
	const at = standing
		? { x: instance.x + MOTOR_RADIUS + 4, y: instance.y + 26 + down }
		: { x: instance.x, y: instance.y + MOTOR_RADIUS + 24 + down };
	writeSpeed(painter, sensed, at, standing ? 'left' : 'center', view.ink);
}

/** Whether any of the segment from `a` to `b` can be inside `region`. */
function segmentVisible(a: Vec2, b: Vec2, region: Rect): boolean {
	return !(
		Math.max(a.x, b.x) < region.x ||
		Math.min(a.x, b.x) > region.x + region.w ||
		Math.max(a.y, b.y) < region.y ||
		Math.min(a.y, b.y) > region.y + region.h
	);
}

// ---------------------------------------------------------------------------
// Readings
// ---------------------------------------------------------------------------

type Anchors = Map<number, { at: Vec2; clear: boolean }>;

/**
 * Where each net's voltage is written, for one state of the drawing.
 *
 * It depends on the geometry and the nets and on nothing that moves during a
 * run, so it is worked out when those change and not on every frame — which
 * was every wire point checked against every part, sixty times a second.
 */
const anchorCache = new WeakMap<
	ReadonlyMap<string, number>,
	{ wires: unknown; instances: unknown; anchors: Anchors }
>();

/** How far apart the places a reading may go are, along a wire. */
const READING_STEP = 10;

/**
 * The places along a wire a net's reading may be written: its corners, and
 * steps of about ten units between them. Corners alone were not enough — a
 * short wire from a source's pin to the next part has both ends against a
 * body, so the reading fell back to the pin and was written over the source,
 * while the middle of that same wire is clear. A wire is one net end to end,
 * so every place along it is filed under the net of its first point.
 */
export function readingCandidates(points: readonly Vec2[]): Vec2[] {
	const out: Vec2[] = [];
	for (let i = 0; i < points.length; i++) {
		const a = points[i];
		out.push(a);
		const b = points[i + 1];
		if (!b) continue;
		const steps = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / READING_STEP);
		for (let k = 1; k < steps; k++) {
			const t = k / steps;
			out.push({ x: Math.round(a.x + (b.x - a.x) * t), y: Math.round(a.y + (b.y - a.y) * t) });
		}
	}
	return out;
}

export function readingAnchors(view: DynamicView): Anchors {
	const { schematic, netOfPoint } = view;
	const known = anchorCache.get(netOfPoint);
	if (known && known.wires === schematic.wires && known.instances === schematic.instances) {
		return known.anchors;
	}

	// Where each part is, so a reading is not written across one.
	//
	// The label sits just above its anchor, and the topmost point of a net is
	// very often a pin — which put the reading inside the symbol it belongs to,
	// overlapping the drawing and, on a source, sitting in the middle of the
	// circle. A point out on the wiring says the same thing and can be read.
	const narrow = narrowLabels(schematic.instances);
	const bodies = schematic.instances.map((instance) => instanceBounds(instance, narrow));
	const clearOfParts = (p: Vec2) =>
		!bodies.some(
			(b) => p.x >= b.x - 6 && p.x <= b.x + b.w + 6 && p.y >= b.y - 14 && p.y <= b.y + b.h + 6
		);

	const anchor: Anchors = new Map();
	for (const wire of schematic.wires) {
		const first = wire.points[0];
		const net = first && netOfPoint.get(pointKey(first.x, first.y));
		if (net === undefined) continue;
		for (const point of readingCandidates(wire.points)) {
			const clear = clearOfParts(point);
			const best = anchor.get(net);
			// Clear of every symbol first, and only then highest and leftmost. A net
			// whose every point is under something keeps the old placement rather
			// than losing its reading altogether.
			const better =
				!best ||
				(clear && !best.clear) ||
				(clear === best.clear &&
					(point.y < best.at.y || (point.y === best.at.y && point.x < best.at.x)));
			if (better) anchor.set(net, { at: { x: point.x, y: point.y }, clear });
		}
	}
	anchorCache.set(netOfPoint, { wires: schematic.wires, instances: schematic.instances, anchors: anchor });
	return anchor;
}

/** Volts. Green, the way a meter's leads are, and clear of the two voltage poles. */
const VOLTS_INK = '#7fe3a0';
/** Amps, in the colour of the current dots, so the two read as one idea. */
const AMPS_INK = '#ffe9a8';
/** One line of text, in schematic units, for stacking a reading under a label. */
const LINE = 12;

/**
 * Significant figures in a reading.
 *
 * Three, not the four the catalog uses for values someone typed in. A typed
 * value is exact and deserves to be shown back exactly; a reading is a
 * measurement, and `2.695 V` claims a precision the circuit does not have while
 * being harder to read at a glance than `2.7 V`. The scope is there for anyone
 * who wants the fourth digit.
 */
const FIGURES = 3;

/**
 * The numbers behind the colours.
 *
 * Colour and motion say *roughly*, at a glance, which is what you want while
 * something is moving. A number says exactly, which is what you want once you
 * have stopped to check one. They are separate switches for that reason.
 *
 * One voltage per net rather than one per wire: a net is at a single potential
 * by definition, so labelling every leg would be the same number written five
 * times. It goes at the net's topmost-leftmost corner, which is stable — the
 * same net labels itself in the same place from frame to frame and run to run.
 *
 * Current is per component, because that is where the engine defines it.
 */
function drawReadings(
	painter: Painter,
	view: DynamicView,
	inside: (x: number, y: number) => boolean
): void {
	const size = Math.min(11 * painter.viewport.scale, 14);
	if (size < 7) return;

	const anchor = readingAnchors(view);

	for (const [net, { at }] of anchor) {
		const volts = view.frame.netVoltage.get(net);
		if (volts === undefined || !inside(at.x, at.y)) continue;
		// Nothing holds this node, so the number the solver settled on is a
		// property of the leakage in the model and not of the circuit. Saying so
		// is the only honest reading.
		const reading = view.floating.has(net) ? 'floating' : formatWithUnit(volts, 'V', FIGURES);
		painter.text(reading, { x: at.x, y: at.y - 7 }, {
			size,
			color: VOLTS_INK,
			align: 'center',
			baseline: 'bottom',
			minSize: 7
		});
	}

	for (const instance of view.schematic.instances) {
		const current = view.frame.instanceCurrent.get(instance.id);
		if (current === undefined || !inside(instance.x, instance.y)) continue;
		// The same figure the dots are moving on: a needle with a fall time, not
		// the instant. A part that conducts in bursts spends most of its frames
		// carrying nothing, and a label that reported each of those would sit at
		// zero and flick to a milliamp — while the dots beside it, which follow
		// the charge, kept moving. Two readouts of the same thing disagreeing is
		// worse than either being coarse.
		const reading = view.animation.reading.get(instance.id) ?? Math.abs(current);
		// Stacked under the name and the value rather than put somewhere of its own.
		// Those two already sit on the side the leads leave clear, and that is the
		// only side with room: dropping the reading anywhere else lands it on a wire
		// for one orientation or the other.
		const def = definitionFor(instance);
		const reach = drawnReach(def, instance.rotation);
		const sideways = leadAxis(def, instance.rotation) === 'x';
		const clear = (sideways ? reach.y : reach.x) + LABEL_GAP;
		painter.text(
			formatWithUnit(reading, 'A', FIGURES),
			sideways
				? { x: instance.x, y: instance.y + clear + LINE }
				: { x: instance.x + clear, y: instance.y + 8 + LINE },
			{
				size,
				color: AMPS_INK,
				align: sideways ? 'center' : 'left',
				baseline: 'top',
				minSize: 7
			}
		);
	}
}

// ---------------------------------------------------------------------------
// LEDs
// ---------------------------------------------------------------------------

/**
 * How much of the run an explosion plays over.
 *
 * A fraction rather than a fixed duration, because it is measured in simulated
 * time: that way the burst takes the same share of the replay whether the run
 * covers a microsecond or a minute, and scrubbing back over the moment replays
 * it instead of finding it already finished.
 */
const BURST_SPAN = 0.05;

/** What is left of a fuse or a bar of a display that has burnt, and the cracks through it. */
const CHAR = '#2b2521';
const CRACK = '#7a6250';

/**
 * The lit bars of a seven-segment digit.
 *
 * Each one is its own diode with its own current, so this is the same lighting
 * as a single LED done eight times over — but drawn as a stroke along the bar
 * rather than as a halo around a point, because what makes a digit readable is
 * the shape and not the glow. The unlit bars are already on the layer below, so
 * a segment carrying nothing simply is not painted here and shows through dark.
 */
/** The one LED of a sensor's board with no comparator. */
const PAD_SENSOR_LIGHTS: Record<string, Array<{ name: string; x: number; y: number; colour: string }>> = {
	[WATER_KIND]: [{ name: 'PWR', x: 0, y: 22, colour: 'red' }],
	[TOUCH_KIND]: [{ name: 'OUT', x: 0, y: 22, colour: 'red' }]
};

/** The two LEDs of a sensor's board, where its symbol has them. */
const SENSOR_LIGHTS = [
	{ name: 'PWR', x: -5, y: 22, colour: 'red' },
	{ name: 'DO', x: 5, y: 22, colour: 'green' }
];

function drawDigit(painter: Painter, view: DynamicView, instance: Instance): void {
	drawSegments(
		painter,
		view,
		instance,
		SEGMENTS.map((segment) => [segment, SEGMENT_SHAPES[segment]] as const),
		4.5
	);
}

/**
 * The four-digit display: the single digit's lighting, a digit at a time.
 *
 * Read from the frame's mean current like every other part, so a display being
 * multiplexed faster than the frame shows all four digits lit at once, each at
 * the brightness its share of the time gives it — which is what the eye makes
 * of it too. Slowed down far enough, the digits take turns.
 */
function drawDigits(painter: Painter, view: DynamicView, instance: Instance): void {
	drawSegments(
		painter,
		view,
		instance,
		DIGITS.flatMap((digit) =>
			SEGMENTS.map((segment) => [`${digit}${segment}`, digitSegment(digit, segment)] as const)
		),
		3.5
	);
}

function drawSegments(
	painter: Painter,
	view: DynamicView,
	instance: Instance,
	bars: ReadonlyArray<readonly [string, readonly [number, number, number, number]]>,
	width: number
): void {
	const { rgb } = ledColour(instance.params.colour);
	const ink = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;

	// A digit is a figure: turned with the part, never mirrored.
	painter.placed({ ...instance, mirrored: false }, () => {
		for (const [key, [x1, y1, x2, y2]] of bars) {
			const from = { x: x1, y: y1 };
			const to = { x: x2, y: y2 };
			if (drawBurntBar(painter, view, `${instance.id}:${key}`, from, to, width)) continue;
			if (!view.showLight) continue;
			const current = view.frame.segmentCurrent.get(`${instance.id}:${key}`) ?? 0;
			const lit = brightness(current);
			// Same floor as a single LED: below this it is leakage, and painting it
			// would leave every bar faintly on and the digit unreadable.
			if (lit < 0.05) continue;
			// A soft pass under a hard one: the spill says how hard it is driven and
			// the bar itself stays the same width, so a dim digit is still a digit.
			painter.polyline([from, to], { color: ink, width: width * 2, alpha: 0.18 + 0.22 * lit });
			painter.polyline([from, to], {
				color: whiteHot(rgb, Math.max(lit - 0.7, 0) * 0.6),
				width,
				alpha: Math.min(0.5 + lit * 0.5, 1)
			});
		}
	});
}

/**
 * One LED of a display or a bar graph that has burnt: the bar charred, with
 * a flash at its middle. The char is drawn whether or not the light layer is
 * on, and only the flash answers to it. True when the bar is burnt, so it is
 * not also lit.
 */
function drawBurntBar(
	painter: Painter,
	view: DynamicView,
	key: string,
	from: Vec2,
	to: Vec2,
	width: number
): boolean {
	const burn = view.burnouts.get(key);
	if (!burn || view.time < burn.time) return false;
	painter.polyline([from, to], { color: CHAR, width });
	const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
	painter.polyline(
		[
			{ x: middle.x - width / 2, y: middle.y - width / 2 },
			{ x: middle.x + width / 2, y: middle.y + width / 2 }
		],
		{ color: CRACK, width: 1.2 }
	);
	const progress = (view.time - burn.time) / Math.max(view.stopTime * BURST_SPAN, 1e-15);
	if (view.showLight && progress <= 1) drawBurst(painter, middle, progress, key);
	return true;
}

/**
 * A fuse that has blown, or an electrolytic that has failed: the body sooted
 * over and parted in the middle, with a flash.
 */
function drawFuse(painter: Painter, view: DynamicView, instance: Instance): void {
	const burn = view.burnouts.get(instance.id);
	if (!burn || view.time < burn.time) return;
	const at = { x: instance.x, y: instance.y };
	const paths = symbolPaths(instance.kind, instance.params, instance.rotation, instance.mirrored);
	painter.placed(instance, () => {
		painter.strokePath(paths.stroke, { color: CHAR, width: 3 });
		painter.polyline(
			[
				{ x: -12, y: 0 },
				{ x: -4, y: 0 },
				{ x: -2, y: -3 }
			],
			{ color: CRACK, width: 1.6 }
		);
		painter.polyline(
			[
				{ x: 12, y: 0 },
				{ x: 5, y: 0 },
				{ x: 3, y: 3 }
			],
			{ color: CRACK, width: 1.6 }
		);
	});
	const progress = (view.time - burn.time) / Math.max(view.stopTime * BURST_SPAN, 1e-15);
	if (view.showLight && progress <= 1) drawBurst(painter, at, progress, instance.id);
}

/** Parts that give off light, and so are drawn again once something flows. */
const LIT = new Set([
	'led',
	'bicolour',
	RGB_KIND,
	'display7',
	'display7x4',
	'bargraph',
	'lamp',
	'fuse',
	'electrolytic',
	LCD_KIND,
	LCD2004_KIND,
	LCD_PARALLEL_KIND,
	LCD2004_PARALLEL_KIND,
	MATRIX_KIND,
	TM1637_KIND,
	STEPPER_KIND,
	OLED_KIND,
	PIXELS_KIND,
	MOTOR_KIND,
	BUZZER_KIND,
	METER_KIND,
	GENERATOR_KIND,
	SUPPLY_KIND,
	COUNTER_KIND,
	WATTMETER_KIND,
	TRACER_KIND
]);

/** The colours of addressable LEDs at the playback instant, or null for a part the run has not reached. */
export function pixelsAt(view: Pick<FaceView, 'pixels' | 'time'>, name: string): readonly number[] | null {
	return frameAt(view.pixels?.get(name) ?? [], view.time)?.colours ?? null;
}

/** One addressable LED that is lit: a light the size of its window, and a halo that stays off the next one's. */
export function drawPixel(painter: Painter, at: Vec2, colour: number, radius: number): void {
	const { rgb, lit } = pixelLight(colour);
	if (lit === 0) return;
	painter.glow(at, radius * (1.6 + 1.6 * lit), rgb, 0.25 + 0.45 * lit);
	painter.circle(at, radius, { color: `rgb(${rgb.join(' ')})`, alpha: 0.35 + 0.65 * lit });
}

/** The addressable LEDs on the schematic. Not gated on `showLight`, as the matrix is not: it is the circuit's output. */
function drawPixels(painter: Painter, view: FaceView, instance: Instance): void {
	const colours = pixelsAt(view, instance.name);
	if (!colours) return;
	const { spots, radius } = symbolPixels(instance.params);
	for (const [i, spot] of spots.entries()) {
		const turned = transformPoint(spot.x, spot.y, instance.rotation, instance.mirrored);
		drawPixel(painter, { x: instance.x + turned.x, y: instance.y + turned.y }, colours[i] ?? 0, radius);
	}
}

/**
 * The LEDs of a matrix module, as the run had them at the playback instant:
 * the lit ones red, brighter with the intensity register, the rest the dull
 * red of an LED that is off. A module the run knows nothing of — one that was
 * not powered — is left as the layer below draws it.
 *
 * Not gated on `showLight`, for the same reason as the LCD: what it shows is
 * the circuit's output.
 */
function drawMatrix(painter: Painter, view: FaceView, instance: Instance): void {
	const frame = frameAt(view.matrices?.get(instance.name) ?? [], view.time);
	if (!frame) return;
	const on = new Path2D();
	const off = new Path2D();
	for (let row = 0; row < MATRIX_SIZE; row++) {
		for (let column = 0; column < MATRIX_SIZE; column++) {
			const { x, y } = matrixDot(row, column);
			const target = dotLit(frame.lit, row, column) ? on : off;
			target.moveTo(x + DOT_RADIUS, y);
			target.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
		}
	}
	onScreen(painter, instance, MATRIX_FACE, instance.rotation, () => {
		painter.rect(MATRIX_FACE, { color: '#161616' });
		painter.fillPath(off, { color: '#3d1716' });
		// The lowest intensity is a thirty-second duty cycle, and still plainly lit.
		painter.fillPath(on, { color: '#ff3a2e', alpha: 0.55 + 0.45 * Math.sqrt(frame.duty) });
	});
}

/** The dots of each picture as something to fill, made once for a colour: a picture stays for many frames of the drawing. */
const oledPaths = new WeakMap<OledFrame, { colour: unknown; bands: Array<{ ink: string; dots: Path2D }> }>();

function oledDots(frame: OledFrame, colour: unknown): Array<{ ink: string; dots: Path2D }> {
	const known = oledPaths.get(frame);
	if (known && known.colour === colour) return known.bands;
	const bands = oledBands(colour).map((band) => ({ ...band, dots: new Path2D() }));
	for (const { column, row, length } of oledRuns(frame.pixels)) {
		bands.find((band) => row < band.to)?.dots.rect(OLED_DOTS.x + column, OLED_DOTS.y + row, length, 1);
	}
	oledPaths.set(frame, { colour, bands });
	return bands;
}

/**
 * An OLED as the run had it at the playback instant: what is not lit gives no
 * light at all, so it is black. The lowest contrast is about half as bright
 * as the highest. Not gated on `showLight`, for the same reason as the LCD.
 */
function drawOled(painter: Painter, view: FaceView, instance: Instance): void {
	const frame = frameAt(view.oleds?.get(instance.name) ?? [], view.time);
	if (!frame) return;
	onScreen(painter, instance, OLED_GLASS, instance.rotation, () => {
		painter.rect(OLED_GLASS, { color: '#07090c' });
		for (const { ink, dots } of oledDots(frame, instance.params.colour)) {
			painter.fillPath(dots, { color: ink, alpha: 0.6 + (0.4 * frame.contrast) / 255 });
		}
	});
}

/**
 * The glass of an LCD module, as the run had it at the playback instant.
 *
 * The blue modules: white dots on a blue backlight, the unlit ones a shade
 * lighter than the glass so the matrix shows, as it does on the real thing.
 * Backlight off, the glass goes nearly black and the text stays, faint, the
 * way it reads in room light. A module the run knows nothing of — one that
 * was not powered — is left as the layer below draws it: dark.
 *
 * Not gated on `showLight`: what a display shows is its output, the thing
 * the circuit exists to produce, not a lighting effect over it.
 */
function drawLcd(painter: Painter, view: FaceView, instance: Instance): void {
	const frame = frameAt(view.displays.get(instance.name) ?? [], view.time);
	if (!frame) return;
	const lit = frame.backlight;
	const glass = lit ? '#2350c8' : '#0d1730';
	const unlit = lit ? '#3463de' : '#132042';
	const ink = lit ? '#eef3ff' : '#55617d';
	const blocks = lit ? '#b9c9f5' : '#2c3a5e';
	const lcd = LCDS[instance.kind];
	const contrast = frame.contrast ?? 1;
	const cells = shownCells(frame, view.time);
	const on = new Path2D();
	const off = new Path2D();
	const overdriven = new Path2D();
	for (const [cell, rows] of cells.entries()) {
		for (let row = 0; row < 8; row++) {
			for (let column = 0; column < 5; column++) {
				const { x, y } = dotAt(lcd, cell, row, column);
				const set = (rows[row] >> (4 - column)) & 1;
				// Left in 1-line mode, it shows every dot of the lines that mode has.
				const rest = frame.overdriven && Math.floor(cell / lcd.columns) % 2 === 0 ? overdriven : off;
				(set ? on : rest).rect(x, y, lcd.size.x, lcd.size.y);
			}
		}
	}
	onScreen(painter, instance, lcd.glass, instance.rotation, () => {
		painter.rect(lcd.glass, { color: glass });
		// With too little voltage across it, the glass stays plain.
		if (contrast === 0) return;
		painter.fillPath(off, { color: unlit, alpha: contrast });
		// A controller left in 1-line mode shows every dot of its first line:
		// the row of blocks of a module nothing initialised.
		painter.fillPath(overdriven, { color: blocks, alpha: 0.85 * contrast });
		painter.fillPath(on, { color: ink, alpha: contrast });
	});
}

/** The colour of a buzzer's sound on the drawing. */
export const SOUND = '#ffd166';

/** What a buzzer sounds, in words: the frequency, and the note when it is one. */
export function toneText(frequency: number): string {
	const note = noteName(frequency);
	return `${formatWithUnit(frequency, 'Hz', 3)}${note ? ` · ${note}` : ''}`;
}

/**
 * A buzzer, while it is sounding at the playback instant: waves off both
 * sides of the dome, and the pitch above it — the frequency, and the note
 * when it is one. Not gated on `showLight`, for the reason the LCD is not:
 * the sound is what the part is for.
 */
function drawBuzzer(painter: Painter, view: DynamicView, instance: Instance): void {
	const tone = toneAt(view.buzzers.get(instance.name), view.time);
	if (!tone) return;
	const waves = new Path2D();
	for (const radius of [24, 30]) {
		const sweep = Math.PI / 5;
		waves.moveTo(Math.cos(-sweep * 1.6) * radius, 6 + Math.sin(-sweep * 1.6) * radius);
		waves.arc(0, 6, radius, -sweep * 1.6, -sweep * 0.4);
		waves.moveTo(Math.cos(Math.PI + sweep * 0.4) * radius, 6 + Math.sin(Math.PI + sweep * 0.4) * radius);
		waves.arc(0, 6, radius, Math.PI + sweep * 0.4, Math.PI + sweep * 1.6);
	}
	painter.placed(instance, () => {
		painter.strokePath(waves, { color: SOUND, width: 2, cap: 'round', alpha: 0.85 });
	});
	const size = Math.min(11 * painter.viewport.scale, 14);
	const above = transformPoint(0, -24, instance.rotation, instance.mirrored);
	painter.text(
		toneText(tone.frequency),
		{ x: instance.x + above.x, y: instance.y + above.y },
		{ size, color: SOUND, baseline: 'bottom', minSize: 6 }
	);
}

/**
 * A servo's horn, where the run had it at the playback instant. The symbol
 * underneath leaves it off while a run is live, so this is the only horn on
 * the drawing; before the run has read the servo at all, it is where every
 * servo starts. Not gated on `showLight`, for the reason the LCD is not: the
 * angle is what the part is for.
 */
function drawServo(painter: Painter, view: FaceView, instance: Instance): void {
	const frame = servoAt(view.servos.get(instance.name) ?? [], view.time);
	const angle = frame?.angle ?? SERVO_START_ANGLE;
	const colour = view.selection.has(instance.id) ? view.selectionColour : view.ink;
	painter.placed(instance, () => {
		painter.fillPath(new Path2D(hornPath(angle)), { color: colour });
	});
}

/** A bar graph: the digit's lighting, one bar at a time. */
function drawBars(painter: Painter, view: DynamicView, instance: Instance): void {
	const { rgb } = ledColour(instance.params.colour);
	const ink = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;

	painter.placed(instance, () => {
		for (const [i, bar] of BARS.entries()) {
			const y = (i - 5) * 10;
			const from = { x: -14, y };
			const to = { x: 14, y };
			if (drawBurntBar(painter, view, `${instance.id}:${bar}`, from, to, 5)) continue;
			if (!view.showLight) continue;
			const current = view.frame.segmentCurrent.get(`${instance.id}:${bar}`) ?? 0;
			const lit = brightness(current);
			if (lit < 0.05) continue;
			painter.polyline([from, to], { color: ink, width: 9, alpha: 0.18 + 0.22 * lit });
			painter.polyline([from, to], {
				color: whiteHot(rgb, Math.max(lit - 0.7, 0) * 0.6),
				width: 5,
				alpha: Math.min(0.5 + lit * 0.5, 1)
			});
		}
	});
}

/** A matrix: each LED where its row and column meet, lit by its own current. */
function drawMatrixLeds(painter: Painter, view: DynamicView, instance: Instance): void {
	const { rgb } = ledColour('red');
	painter.placed(instance, () => {
		for (const { key } of MATRIX_LEDS) {
			const middle = { x: -90 + 20 * Number(key[1]), y: -90 + 20 * Number(key[0]) };
			if (drawBurntBar(painter, view, `${instance.id}:${key}`, { x: middle.x - 5, y: middle.y }, { x: middle.x + 5, y: middle.y }, 8)) continue;
			if (!view.showLight) continue;
			const lit = brightness(view.frame.segmentCurrent.get(`${instance.id}:${key}`) ?? 0);
			if (lit < 0.05) continue;
			painter.circle(middle, 6, { color: whiteHot(rgb, Math.max(lit - 0.7, 0) * 0.6), alpha: Math.min(0.5 + lit * 0.5, 1) });
		}
	});
}

/** A filament lamp, lit by the current in it: see `lampLevel`. */
function drawLamp(painter: Painter, view: DynamicView, instance: Instance): void {
	if (!view.showLight) return;
	const lit = lampLevel(view.frame.instanceCurrent.get(instance.id) ?? 0, instance.params);
	if (lit === 0) return;
	const at = { x: instance.x, y: instance.y };
	painter.glow(at, 16 + 36 * lit, FILAMENT, Math.min(0.2 + lit * 0.5, 0.9));
	painter.glow(at, (16 + 36 * lit) * 0.45, FILAMENT, Math.min(0.25 + lit * 0.55, 1));
}

/**
 * The LEDs on a board: an LED's glow, smaller, where the board has the part.
 * They are surface-mount and a millimetre or two across, and a halo the size
 * of a through-hole one's would cover the headers beside them.
 */
export function drawBoardLights(
	painter: Painter,
	segmentCurrent: ReadonlyMap<string, number>,
	instance: Instance,
	lights: ReadonlyArray<{ name: string; x: number; y: number; colour: string }>
): void {
	for (const light of lights) {
		const lit = lightLevel(segmentCurrent.get(`${instance.id}:${light.name}`) ?? 0);
		if (lit === 0) continue;
		const turned = transformPoint(light.x, light.y, instance.rotation, instance.mirrored);
		const at = { x: instance.x + turned.x, y: instance.y + turned.y };
		drawLight(painter, at, ledColour(light.colour).rgb, lit, [8, 22], [1.8, 2.5]);
	}
}

function drawLed(painter: Painter, view: DynamicView, instance: Instance): void {
	if (!view.showLight) return;
	const burn = view.burnouts.get(instance.id);
	if (burn && view.time >= burn.time) {
		// What is left of it is on the drawing underneath, light or no light.
		drawBurn(painter, instance, burn, {
			progress: view.animation.burns.progress.get(instance.id) ?? burnAt(view.time - burn.time, view.stopTime),
			ink: view.selection.has(instance.id) ? view.selectionColour : view.ink,
			still: view.still === true
		});
		return;
	}
	const current = view.frame.instanceCurrent.get(instance.id) ?? 0;
	// A two-colour one says by the way its current goes which of its two is lit.
	const both = instance.kind === 'bicolour';
	const lit = lightLevel(both ? Math.abs(current) : current);
	const colour = both ? (current < 0 ? 'green' : 'red') : instance.params.colour;
	if (lit > 0) drawLight(painter, { x: instance.x, y: instance.y }, ledColour(colour).rgb, lit);
}

/** The one light three LEDs give, and those of them that have burnt. */
function drawRgb(painter: Painter, view: DynamicView, instance: Instance): void {
	painter.placed(instance, () => {
		for (const [i, { key }] of RGB_CHANNELS.entries()) {
			const y = RGB_ROWS[i];
			drawBurntBar(painter, view, `${instance.id}:${key}`, { x: -8, y }, { x: 0, y }, 8);
		}
	});
	if (!view.showLight) return;
	const light = rgbLight(instance.id, view.frame.segmentCurrent, (key) => hasBurnt(view, key));
	// In the middle of the lens.
	if (light) painter.placed(instance, () => drawLight(painter, { x: -4, y: 0 }, light.rgb, light.lit));
}

/** Whether an LED of a package has burnt by the instant shown. */
const hasBurnt = (view: DynamicView, key: string): boolean => {
	const burn = view.burnouts.get(key);
	return burn !== undefined && view.time >= burn.time;
};

/**
 * The flash a fuse or one bar of a display goes out with, as a function of
 * how far through it we are.
 *
 * No state is kept between frames: the shard directions come from the instance
 * id, so the same part blows the same way every time it is replayed, and
 * scrubbing backwards and forwards over the moment is stable rather than
 * reshuffling the debris on every pass.
 */
function drawBurst(painter: Painter, at: Vec2, progress: number, seed: string): void {
	const fade = 1 - progress;

	// The flash. Brief, white-hot, and gone before the ring has travelled far.
	if (progress < 0.35) {
		const heat = 1 - progress / 0.35;
		painter.glow(at, 18 + 30 * (1 - heat), [255, 238, 205], 0.9 * heat);
	}

	// The shock front, expanding and thinning as it goes.
	painter.circle(at, 6 + 46 * progress, undefined, {
		color: '#ffb066',
		width: 2.6 * fade,
		alpha: fade * 0.9
	});

	// Pieces of the package on their way out, each a short streak along its path.
	const random = seeded(seed);
	for (let i = 0; i < 9; i++) {
		const angle = random() * Math.PI * 2;
		const reach = (24 + random() * 28) * progress;
		const dx = Math.cos(angle);
		const dy = Math.sin(angle);
		const tail = 8 * fade;
		painter.line(
			{ x: at.x + dx * reach, y: at.y + dy * reach },
			{ x: at.x + dx * (reach + tail), y: at.y + dy * (reach + tail) },
			{ color: '#ffd9a0', width: 1.8, alpha: fade }
		);
	}

	// Smoke, once the light has gone out of it.
	if (progress > 0.3) {
		const drift = (progress - 0.3) / 0.7;
		painter.glow({ x: at.x, y: at.y - 26 * drift }, 11 + 26 * drift, [128, 128, 140], 0.3 * (1 - drift));
	}
}
