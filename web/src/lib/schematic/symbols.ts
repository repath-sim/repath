/**
 * Symbol geometry, as data.
 *
 * One definition feeds both renderers: the palette draws it as SVG, the editor
 * draws it as `Path2D` on canvas. Previously the shapes lived inside a Svelte
 * component, which meant the canvas could not reach them and a symbol had to be
 * drawn twice, in two places, to stay in sync. This is the single source.
 *
 * All coordinates are in schematic units, centred on the component's origin,
 * unrotated. Pin positions live in the catalog (`model.ts`) and must agree with
 * where the leads drawn here end.
 */

import {
	BLOCK_PREFIX,
	BLOCK_PORT_WIDTH,
	LABEL_TAG,
	blockNameLines,
	clippedName,
	definitionOf,
	gateInputCount,
	gatePins,
	gateReach,
	SUBCIRCUIT_PREFIX
} from './model';
import { BARS, DIGITS, RGB_CHANNELS, RGB_KIND, SEGMENTS, SEGMENT_SHAPES, digitSegment } from './led';
import { boardHole, CHIP_BODY_HALF_WIDTH, CHIP_PREFIX, chipOf, chipPinLayout, chipReach, pinFacing, rotatePoint, type Instance, type Rotation, ZENERS } from './model';
import { chipName, isUnused, type BoardShape, type ChipDef } from './chip-kinds';
import { chipIcon } from './chip-icon';
import type { Rect } from '$lib/canvas';
import { COUNTER_KIND, COUNTER_LEGS, COUNTER_SCREEN, WATTMETER_KIND, WATTMETER_LEGS, WATTMETER_SCREEN, GENERATOR_KIND, GENERATOR_SCREEN, METER_KIND, METER_LEGS, METER_SCREEN, SUPPLY_KIND, SUPPLY_SCREEN, supplyChannels } from './instruments';
import {
	LCD_KIND,
	LCD2004_KIND,
	LCD_PARALLEL_KIND,
	LCD2004_PARALLEL_KIND,
	LCD_PARALLEL_LEGS,
	LCDS,
	lcdParallelLegX,
	type LcdModel,
	LCD_LEGS,
	dotAt,
	lcdLegY
} from './lcd';
import {
	I2C_MASTER_KIND,
	I2C_MASTER_LEGS,
	MASTER_BODY,
	MASTER_LEG_X,
	MASTER_USB,
	masterLegY,
	SPI_MASTER_KIND,
	SPI_MASTER_LEGS
} from './adapter';
import {
	DOT_RADIUS,
	MATRIX_BOARD,
	MATRIX_FACE,
	MATRIX_KIND,
	MATRIX_LEG_X,
	MATRIX_LEGS,
	MATRIX_OUT_X,
	MATRIX_SIZE,
	matrixDot,
	matrixLegY
} from './max7219';
import {
	ENCODER_DETENTS,
	ENCODER_KIND,
	HAND_KINDS,
	HAND_SHAPES,
	handLegX,
	JOYSTICK_KIND,
	KEY_SIDE,
	KEYPAD_KEYS,
	KEYPAD_KIND,
	keyMiddle,
	MOTION_LENS,
	STICK,
	stickAt,
	TURN_KNOB
} from './hands';
import {
	SERVO_BODY,
	SERVO_BOSS,
	SERVO_KIND,
	SERVO_LEG_X,
	SERVO_LEGS,
	SERVO_SCALE,
	SERVO_SHAFT,
	SERVO_START_ANGLE,
	hornPath,
	servoDirection,
	servoLegY
} from './servo';
import {
	TRANSDUCER_RADIUS,
	TRANSDUCERS,
	ULTRASONIC_BOARD,
	ULTRASONIC_KIND,
	ULTRASONIC_LEG_Y,
	ULTRASONIC_LEGS,
	ultrasonicLegX
} from './ultrasonic';
import { OLED_BOARD, OLED_DOTS, OLED_GLASS, OLED_KIND, OLED_LEG_Y, OLED_LEGS, oledLegX } from './oled';
import { RELAY_MODULE_KIND } from './relay-module';
import { comparatorSensor, type ComparatorSensor } from './comparator-sensors';
import { TOUCH_KIND, WATER_KIND } from './pad-sensors';
import { LEDMATRIX_KIND, MATRIX_LEDS } from './led-matrix';
import { TM1637_BOARD, TM1637_FACE, TM1637_KIND, TM1637_LEG_Y, TM1637_LEGS, tm1637LegX } from './tm1637';
import { IR_RECEIVER_BODY, IR_RECEIVER_KIND, IR_REMOTE_KIND, REMOTE_KEY_RADIUS, REMOTE_KEYS, remoteKeyAt } from './infrared';
import { STEPPER_BOARD, STEPPER_KIND, STEPPER_LEG_X, STEPPER_LEGS, STEPPER_SHAFT, stepperLegY } from './stepper-motor';
import { DIP_KIND, DIP_PITCH, DIP_REACH, DIP_SLOT, dipCount, dipKeys, dipKnob, dipRest, dipRow } from './dip-switch';
import { DHT_BOARD, DHT_CASE, DHT_KIND, DHT_LEG_Y, DHT_LEGS, dhtLegX, dhtSlots } from './dht22';
import {
	PIXEL_BOARD,
	PIXEL_LEGS,
	PIXEL_LEG_X,
	PIXEL_OUT_X,
	PIXELS_KIND,
	type PixelParams,
	pixelCount,
	pixelLegY,
	pixelShape,
	symbolPixels
} from './ws2812';
import { MOTOR_RADIUS } from './motor';

export type Shape =
	| { kind: 'path'; d: string; fill?: boolean }
	/**
	 * A polarity mark: a plus or a minus centred on (x, y), `r` from the centre
	 * to the end of a bar. Unlike every other shape it does not turn with its
	 * part. A minus turned a quarter is a vertical bar, which reads as a `1` or
	 * an `I` beside the pin it was meant to name — so the bars are laid out in
	 * whatever direction comes out horizontal once the part's own turn is
	 * applied (`shapeToPathData`'s `rotation`).
	 */
	| { kind: 'sign'; x: number; y: number; r: number; plus: boolean; fill?: false }
	// A stroke of a figure on a screen, as a bar of a digit: it goes round with
	// the part, but a flip does not mirror it.
	| { kind: 'bar'; x1: number; y1: number; x2: number; y2: number; fill?: false }
	| { kind: 'circle'; cx: number; cy: number; r: number; fill?: boolean }
	| { kind: 'rect'; x: number; y: number; w: number; h: number; fill?: boolean };

export interface SymbolLabel {
	x: number;
	y: number;
	text: string;
	anchor?: 'start' | 'middle' | 'end';
	/** Schematic units. */
	size?: number;
	/**
	 * Print fine enough that it only exists at full size — a chip's leg numbers,
	 * say. The palette draws its icons into 46x34 pixels, where these come out
	 * around three pixels tall: unreadable, and paid for on every scrolled frame.
	 */
	fine?: boolean;
	/**
	 * Where the label goes instead once the part is turned on its side. A name
	 * along the bottom edge of a box is drawn upright whichever way the box is
	 * turned, so on a box turned a quarter it straddles a side edge, half of it
	 * outside: the middle of the body is the one place that is clear either way.
	 */
	onSide?: { x: number; y: number };
}

export interface SymbolGeometry {
	shapes: Shape[];
	labels: SymbolLabel[];
	/**
	 * What the palette draws instead, for a part whose own symbol is only a grey
	 * patch or an empty box at that size. Drawn about the origin, to fill
	 * `ICON_FRAME`.
	 */
	icon?: { shapes: Shape[]; labels: SymbolLabel[] };
}

/** The units an icon is framed in: half a pixel each in the palette's 46x34. */
const ICON_FRAME = { w: 92, h: 68 };

const path = (d: string, fill = false): Shape => ({ kind: 'path', d, fill });
const sign = (x: number, y: number, plus: boolean, r = 3.5): Shape => ({ kind: 'sign', x, y, r, plus });
const bar = ([x1, y1, x2, y2]: readonly [number, number, number, number]): Shape => ({ kind: 'bar', x1, y1, x2, y2 });
const rectShape = (r: { x: number; y: number; w: number; h: number }): Shape => ({ kind: 'rect', ...r });

/**
 * Names in a column down a part's left edge. Turned a quarter they stand side by
 * side, a pitch apart and wider than that, so every other one keeps a place
 * `deeper` in from the edge.
 */
const staggered = (labels: SymbolLabel[], deeper: number): SymbolLabel[] =>
	labels.map((label, i) => ({ ...label, onSide: { x: label.x + (i % 2) * deeper, y: label.y } }));

/**
 * A character LCD as it sits on a bench: the board with its four mounting
 * holes, the bezel and the glass, and its header, on the left for a backpack's
 * and along the bottom for the module's own. Each character position is
 * outlined so that, unpowered, it still reads as a character display; what
 * lights them is painted on the live layer.
 */
const lcdSymbol = (lcd: LcdModel): SymbolGeometry => {
	const { board, bezel, glass, legs, columns, lines } = lcd;
	const inset = 6;
	// The icon has two or four rows of characters, too few to close up into a white bar.
	const rows = lines === 2 ? [-5, 5] : [-9, -3, 3, 9];
	const height = lines === 2 ? 6 : 4;
	return {
		shapes: [
			rectShape(board),
			rectShape(bezel),
			rectShape(glass),
			...[board.x + inset, board.x + board.w - inset].flatMap((cx) =>
				[board.y + inset, board.y + board.h - inset].map((cy) => ({ kind: 'circle' as const, cx, cy, r: 2.5 }))
			),
			...Array.from({ length: columns * lines }, (_, cell) => {
				const corner = dotAt(lcd, cell, 0, 0);
				const far = dotAt(lcd, cell, 7, 4);
				return { kind: 'rect' as const, x: corner.x, y: corner.y, w: far.x + lcd.size.x - corner.x, h: far.y + lcd.size.y - corner.y };
			}),
			...(lcd.parallel
				? LCD_PARALLEL_LEGS.map((_, i) => path(`M${lcdParallelLegX(i)} ${legs} V${board.y + board.h}`))
				: LCD_LEGS.map((_, i) => path(`M${legs} ${lcdLegY(i)} H${board.x}`)))
		],
		labels: lcd.parallel
			? LCD_PARALLEL_LEGS.map((leg, i) => ({ x: lcdParallelLegX(i), y: board.y + board.h - 9, text: leg, size: 5, anchor: 'middle' as const, fine: true }))
			: staggered(
					LCD_LEGS.map((leg, i) => ({ x: board.x + 4, y: lcdLegY(i) + 0.5, text: leg, size: 6.5, anchor: 'start' as const, fine: true })),
					7
				),
		icon: {
			shapes: [
				{ kind: 'rect', x: -34, y: -22, w: 74, h: 44 },
				{ kind: 'rect', x: -26, y: -14, w: 58, h: 28 },
				...rows.flatMap((y) => [-20, -12, -4, 4, 12, 20].map((x) => ({ kind: 'rect' as const, x, y: y - height / 2, w: 4, h: height, fill: true }))),
				path(lcd.parallel ? 'M-24 22 V30 M-10 22 V30 M4 22 V30 M18 22 V30 M32 22 V30' : 'M-42 -15 H-34 M-42 -5 H-34 M-42 5 H-34 M-42 15 H-34')
			],
			labels: []
		}
	};
};

/** A master of a bus: a box with a USB socket at one end, and its lines named where they leave the other. */
const masterSymbol = (name: string, legs: readonly string[]) => {
	const edge = MASTER_BODY.x + MASTER_BODY.w;
	return {
		shapes: [rectShape(MASTER_BODY), rectShape(MASTER_USB), ...legs.map((_, i) => path(`M${edge} ${masterLegY(legs, i)} H${MASTER_LEG_X}`))],
		// A smaller box for the palette: the names of the lines are too small to read there.
		icon: {
			shapes: [rectShape({ x: -34, y: -26, w: 56, h: 52 }), rectShape({ x: -40, y: -9, w: 6, h: 18 }), ...legs.map((_, i) => path(`M22 ${(i - (legs.length - 1) / 2) * 12} H34`))],
			labels: [{ x: -6, y: 0.5, text: name, size: 22, anchor: 'middle' as const }]
		},
		labels: [
			...legs.map((leg, i) => ({ x: edge - 3, y: masterLegY(legs, i) + 0.5, text: leg, size: 6, anchor: 'end' as const, fine: true })),
			{ x: MASTER_BODY.x + 14, y: 0.5, text: name, size: 9, anchor: 'middle' as const }
		]
	};
};

/** The gates drawn from their input count rather than from a fixed shape. */
const GATES = new Set(['and', 'nand', 'or', 'nor', 'xor', 'xnor']);

/** From one line of a block's name to the next, for the size it is set in. */
const BLOCK_NAME_LINE = 11;
/** Lead length on a generated block, matching what the catalog places its pins at. */
const LEAD = 16;

/**
 * The drawing conventions a schematic can be read in.
 *
 * The same circuit is drawn three ways depending on where you learnt it: a
 * resistor is a zigzag in North America and a box everywhere else, an AND gate
 * is a D-shape or a box with an ampersand, and a source of EMF is a circle
 * with plus and minus or, east of the Oder, a circle with an arrow. None of
 * these change what the part is or where its pins are, only how it looks — so
 * the standard is a viewing preference, kept by the reader rather than by the
 * drawing, and a link opened in another country comes up in that reader's own
 * symbols.
 */
export type SymbolStandard = 'ansi' | 'iec' | 'gost';

export const SYMBOL_STANDARDS: ReadonlyArray<{
	value: SymbolStandard;
	label: string;
	description: string;
}> = [
	{ value: 'ansi', label: 'ANSI', description: 'Zigzag resistors and shaped gates (IEEE 315)' },
	{ value: 'iec', label: 'IEC', description: 'Box resistors and box gates with & and ≥1 (IEC 60617)' },
	{ value: 'gost', label: 'GOST', description: 'IEC shapes, sources drawn with an arrow (ГОСТ 2.7xx)' }
];

export const DEFAULT_STANDARD: SymbolStandard = 'ansi';

export function isSymbolStandard(value: string): value is SymbolStandard {
	return SYMBOL_STANDARDS.some((s) => s.value === value);
}

/**
 * The standard everything is currently drawn in.
 *
 * Module state rather than an argument, deliberately: the geometry is asked
 * for from the canvas renderer, the palette and the hit tester, none of which
 * has a reason to know about viewing preferences. The variant key carries the
 * standard, so every cache built on it misses by itself when this changes.
 */
let currentStandard: SymbolStandard = DEFAULT_STANDARD;

export function setSymbolStandard(standard: SymbolStandard): void {
	currentStandard = standard;
}

export function symbolStandard(): SymbolStandard {
	return currentStandard;
}

/** Which variant of a symbol a set of parameters selects. Used as a cache key. */
export function symbolVariant(kind: string, params: Record<string, unknown> = {}): string {
	return `${currentStandard}:${variantWithin(kind, params)}`;
}

function variantWithin(kind: string, params: Record<string, unknown>): string {
	switch (kind) {
		case 'diode':
			return `diode:${String(params.model ?? 'silicon')}`;
		case 'vsource':
			return `vsource:${String(params.waveform ?? 'dc')}`;
		case 'switch':
			return `switch:${String(params.action ?? 'manual')}:${String(params.start ?? 'open')}`;
		case 'tilt':
			return `tilt:${String(params.start ?? 'closed')}`;
		case DIP_KIND:
			return `dip:${String(params.positions ?? '8')}:${params.horn === 'live' ? 'live' : String(params.on ?? '')}`;
		case 'pushbutton':
			return `pushbutton:${String(params.start ?? 'open')}`;
		case 'relay':
		case RELAY_MODULE_KIND:
			return `${kind}:${String(params.start ?? 'open')}`;
		case 'spdt':
			return `spdt:${String(params.start ?? 'open')}`;
		case 'toggle':
			return `toggle:${String(params.state ?? 'low')}`;
		case 'port':
			return `port:${String(params.flow ?? 'in')}`;
		case 'label':
			return `label:${params.across ? 'across' : 'along'}`;
		case RGB_KIND:
			return `${kind}:${params.polarity === 'anode' ? 'anode' : 'cathode'}`;
		case 'potentiometer':
			return `potentiometer:${wiperStep(params)}`;
		case PIXELS_KIND:
			return `${kind}:${pixelShape(params as PixelParams)}:${pixelCount(params as PixelParams)}`;
		case SUPPLY_KIND:
			return `${kind}:${supplyChannels(params)}`;
		case SERVO_KIND:
			return `servo:${params.horn === 'live' ? 'live' : 'rest'}`;
		case ENCODER_KIND:
			return `${kind}:${params.horn === 'live' ? 'live' : 'rest'}`;
		case JOYSTICK_KIND: {
			const { x, y } = stickAt({ params: params as Instance['params'] });
			return `${kind}:${params.horn === 'live' ? 'live' : `${Math.round(x)}:${Math.round(y)}`}`;
		}
		case 'and':
		case 'nand':
		case 'or':
		case 'nor':
		case 'xor':
		case 'xnor':
			return `${kind}:${gateInputCount(params as Record<string, number | string>)}`;
		default:
			// A chip's family changes the number printed on it.
			if (params.family) return `${kind}:${params.family}`;
			// An imported block's shape is its port list, so the port list *is* the
			// cache key. Re-importing a definition under the same handle then misses
			// both this cache and the one holding the built paths, instead of needing
			// somebody to remember to clear them.
			if (kind.startsWith(SUBCIRCUIT_PREFIX) || kind.startsWith(BLOCK_PREFIX)) {
				// Built once per definition: a definition that changes is a new
				// object, so it misses this and is spelled out again.
				const def = definitionOf(kind);
				let key = blockVariants.get(def);
				if (key === undefined) {
					key = `${kind}(${def.pins.map((p) => `${p.name}@${p.x},${p.y}`).join(',')})${def.label}`;
					blockVariants.set(def, key);
				}
				return key;
			}
			return kind;
	}
}

const EMPTY: SymbolGeometry = { shapes: [], labels: [] };

/** Two arrows at a body from its upper left: light falling on it. */
const LIGHT_IN: readonly Shape[] = [path('M-13 -22 L-4 -13 M-8 -13 H-4 V-17'), path('M0 -22 L9 -13 M5 -13 H9 V-17')];

/** A thermometer in the box, and the name of its output: the leads alone would be anybody's. */
const thermometer = (out: string, ...more: SymbolGeometry['shapes'][number][]): SymbolGeometry => ({
	shapes: [
		{ kind: 'rect', x: -20, y: -20, w: 40, h: 40 },
		path('M0 -30 V-20 M20 0 H30 M0 20 V30'),
		path('M-13 4 V-11 A3 3 0 0 1 -7 -11 V4 A5.5 5.5 0 1 1 -13 4 Z'),
		{ kind: 'circle', cx: -10, cy: 8.5, r: 2.6, fill: true },
		path('M-10 6 V-5'),
		...more
	],
	labels: [{ x: 17, y: 0.5, text: out, anchor: 'end', size: 7, fine: true }]
});

const STATIC: Record<string, SymbolGeometry> = {
	resistor: {
		shapes: [
			path('M-30 0 H-18'),
			{ kind: 'rect', x: -18, y: -7, w: 36, h: 14 },
			path('M18 0 H30')
		],
		labels: []
	},

	// The same part, as North America draws it: six turns of the zigzag between
	// the same lead ends, so a drawing switched between the two moves nothing.
	'resistor@ansi': {
		shapes: [path('M-30 0 H-18 L-15 -7 L-9 7 L-3 -7 L3 7 L9 -7 L15 7 L18 0 H30')],
		labels: []
	},

	// A resistor with light falling on it: two arrows in, where an LED's go out.
	ldr: {
		shapes: [path('M-30 0 H-18'), { kind: 'rect', x: -18, y: -7, w: 36, h: 14 }, path('M18 0 H30'), ...LIGHT_IN],
		labels: []
	},
	'ldr@ansi': {
		shapes: [path('M-30 0 H-18 L-15 -7 L-9 7 L-3 -7 L3 7 L9 -7 L15 7 L18 0 H30'), ...LIGHT_IN],
		labels: []
	},

	// A resistor something other than a hand changes: the line across it has a
	// foot, where a trimmer's has an arrow. Down as the temperature goes up.
	thermistor: {
		shapes: [path('M-30 0 H-18'), { kind: 'rect', x: -18, y: -7, w: 36, h: 14 }, path('M18 0 H30'), path('M-20 14 H-13 L13 -14')],
		labels: [{ x: 8, y: 13.5, text: '−t°', anchor: 'start', size: 7, fine: true, onSide: { x: 0, y: 0 } }]
	},
	'thermistor@ansi': {
		shapes: [path('M-30 0 H-18 L-15 -7 L-9 7 L-3 -7 L3 7 L9 -7 L15 7 L18 0 H30'), path('M-20 14 H-13 L13 -14')],
		labels: [{ x: 8, y: 13.5, text: '−t°', anchor: 'start', size: 7, fine: true, onSide: { x: 0, y: 0 } }]
	},

	capacitor: {
		shapes: [path('M-30 0 H-5 M-5 -12 V12 M5 -12 V12 M5 0 H30')],
		labels: []
	},

	// Four diodes round a square, all pointing to the plus at the top.
	bridge: {
		shapes: [
			path('M-40 0 H-24 M24 0 H40 M0 -40 V-24 M0 24 V40 M-24 0 L0 -24 L24 0 L0 24 Z'),
			path('M-9.2 -14.8 L-11.3 -5.6 L-18.4 -12.7 Z M9.2 -14.8 L11.3 -5.6 L18.4 -12.7 Z', true),
			path('M-14.8 9.2 L-5.6 11.3 L-12.7 18.4 Z M14.8 9.2 L5.6 11.3 L12.7 18.4 Z', true),
			path('M-5.6 -11.3 L-12.7 -18.4 M5.6 -11.3 L12.7 -18.4 M-11.3 5.6 L-18.4 12.7 M11.3 5.6 L18.4 12.7'),
			sign(10, -34, true),
			sign(10, 34, false)
		],
		labels: [
			{ x: -33, y: -5, text: '~', anchor: 'middle', size: 9, fine: true },
			{ x: 33, y: -5, text: '~', anchor: 'middle', size: 9, fine: true }
		]
	},

	// The plus by the plate it belongs to; the other plate is curved in ANSI.
	electrolytic: {
		shapes: [path('M-30 0 H-5 M-5 -12 V12 M5 -12 V12 M5 0 H30 M-17 -10 H-9 M-13 -14 V-6')],
		labels: []
	},
	'electrolytic@ansi': {
		shapes: [path('M-30 0 H-5 M-5 -12 V12 M8 -12 Q2 0 8 12 M5 0 H30 M-17 -10 H-9 M-13 -14 V-6')],
		labels: []
	},

	inductor: {
		shapes: [
			path('M-30 0 H-18'),
			path('M-18 0 a4.5 4.5 0 0 1 9 0 a4.5 4.5 0 0 1 9 0 a4.5 4.5 0 0 1 9 0 a4.5 4.5 0 0 1 9 0'),
			path('M18 0 H30')
		],
		labels: []
	},

	// A capacitor with an arrow through it, as every standard draws something
	// you set by hand.
	varcap: {
		shapes: [
			path('M-30 0 H-5 M-5 -12 V12 M5 -12 V12 M5 0 H30'),
			path('M-13 13 L13 -13'),
			path('M6 -13 H13 V-6')
		],
		labels: []
	},

	// Two coils either side of a core, the primary's turns facing the
	// secondary's, and a dot on the end of each that rises with the other.
	transformer: {
		shapes: [
			path('M-30 -20 H-10 V-18'),
			path('M-10 -18 a4.5 4.5 0 0 1 0 9 a4.5 4.5 0 0 1 0 9 a4.5 4.5 0 0 1 0 9 a4.5 4.5 0 0 1 0 9'),
			path('M-10 18 V20 H-30'),
			path('M-2 -20 V20 M2 -20 V20'),
			path('M30 -20 H10 V-18'),
			path('M10 -18 a4.5 4.5 0 0 0 0 9 a4.5 4.5 0 0 0 0 9 a4.5 4.5 0 0 0 0 9 a4.5 4.5 0 0 0 0 9'),
			path('M10 18 V20 H30'),
			{ kind: 'circle', cx: -19, cy: -13, r: 1.8, fill: true },
			{ kind: 'circle', cx: 19, cy: -13, r: 1.8, fill: true }
		],
		labels: []
	},

	// The body with the element running through it, the IEC fuse.
	fuse: {
		shapes: [path('M-30 0 H30'), { kind: 'rect', x: -16, y: -6, w: 32, h: 12 }],
		labels: []
	},

	probe: {
		// A stalk up from the point being measured, with a ring on top: the shape
		// of every test point anyone has ever clipped a lead to.
		shapes: [path('M0 0 V-16'), { kind: 'circle', cx: 0, cy: -21, r: 5 }],
		labels: []
	},

	ground: {
		shapes: [path('M0 -10 V0 M-11 0 H11 M-7 4 H7 M-3 8 H3')],
		labels: []
	},

	supply: {
		// Ground's mirror image: a stem up to an arrow, saying which way the
		// potential goes, in one line with nothing across it.
		shapes: [path('M0 10 V-16 M-7 -9 L0 -16 L7 -9')],
		labels: []
	},

	// Two LEDs back to back between the same two leads.
	bicolour: {
		shapes: [
			path('M-30 0 H-16 M16 0 H30 M-16 -9 V9 M16 -9 V9'),
			path('M-16 -9 H-6 M6 -9 H16 M16 9 H6 M-6 9 H-16'),
			path('M-6 -15 L-6 -3 L6 -9 Z M6 3 L6 15 L-6 9 Z', true),
			path('M6 -15 V-3 M-6 3 V15'),
			path('M-4 -18 L1 -23 M-3 -23 H1 V-19'),
			path('M5 -16 L10 -21 M6 -21 H10 V-17')
		],
		labels: []
	},

	led: {
		shapes: [
			path('M-30 0 H-8'),
			path('M-8 -9 L-8 9 L8 0 Z', true),
			path('M8 -9 V9'),
			path('M8 0 H30'),
			// Two arrows leaving the junction: the mark that says this one emits.
			// Drawn clear of the body so the glow has somewhere to sit.
			path('M-6 -12 L1 -19 M-3 -19 H1 V-15'),
			path('M5 -12 L12 -19 M8 -19 H12 V-15')
		],
		labels: []
	},

	photodiode: {
		shapes: [path('M-30 0 H-8'), path('M-8 -9 L-8 9 L8 0 Z', true), path('M8 -9 V9'), path('M8 0 H30'), ...LIGHT_IN],
		labels: []
	},

	display7: {
		shapes: [
			// The package, then the eight bars unlit. What lights them is drawn on the
			// live layer over the top of these, so an unpowered drawing still shows a
			// digit rather than an empty box.
			{ kind: 'rect', x: -40, y: -46, w: 80, h: 92 },
			...SEGMENTS.map((segment) => bar(SEGMENT_SHAPES[segment])),
			// Leads out to the eight segment pins and the common one.
			...SEGMENTS.map((_, i) => path(`M-50 ${(i - 3.5) * 10} H-40`)),
			path('M0 46 V62')
		],
		labels: []
	},

	// Four of the single digit's bars in one package, the segment pins down the
	// left and a common pin under each digit.
	display7x4: {
		shapes: [
			{ kind: 'rect', x: -90, y: -45, w: 180, h: 85 },
			...DIGITS.flatMap((digit) =>
				SEGMENTS.map((segment) => bar(digitSegment(digit, segment)))
			),
			...SEGMENTS.map((_, i) => path(`M-100 ${(i - 4) * 10} H-90`)),
			...DIGITS.map((digit) => path(`M${(digit - 2.5) * 40} 40 V50`))
		],
		labels: DIGITS.map((digit) => ({
			x: (digit - 2.5) * 40 + 4,
			y: 36.5,
			text: String(digit),
			anchor: 'start' as const,
			size: 7,
			fine: true
		}))
	},

	[LCD_KIND]: lcdSymbol(LCDS[LCD_KIND]),
	[LCD2004_KIND]: lcdSymbol(LCDS[LCD2004_KIND]),
	[LCD_PARALLEL_KIND]: lcdSymbol(LCDS[LCD_PARALLEL_KIND]),
	[LCD2004_PARALLEL_KIND]: lcdSymbol(LCDS[LCD2004_PARALLEL_KIND]),

	[I2C_MASTER_KIND]: masterSymbol('I²C', I2C_MASTER_LEGS),
	[SPI_MASTER_KIND]: masterSymbol('SPI', SPI_MASTER_LEGS),

	// A stepper motor and its board as one box: the motor's shaft from above,
	// with its flag painted on the live layer, and the board's header at the side.
	[STEPPER_KIND]: {
		shapes: [
			rectShape(STEPPER_BOARD),
			{ kind: 'circle', cx: STEPPER_SHAFT.x, cy: STEPPER_SHAFT.y, r: STEPPER_SHAFT.radius },
			{ kind: 'circle', cx: STEPPER_SHAFT.x, cy: STEPPER_SHAFT.y, r: 4 },
			...STEPPER_LEGS.map((_, i) => path(`M${STEPPER_LEG_X} ${stepperLegY(i)} H${STEPPER_BOARD.x}`))
		],
		labels: [
			...STEPPER_LEGS.map((leg, i) => ({ x: STEPPER_BOARD.x + 3, y: stepperLegY(i) + 0.5, text: leg, size: 6.5, anchor: 'start' as const, fine: true })),
			{ x: STEPPER_SHAFT.x, y: STEPPER_BOARD.y + 24, text: '28BYJ-48', size: 7, anchor: 'middle' as const, fine: true }
		]
	},

	// A receiver from the front: its lens, and its three legs at the side.
	[IR_RECEIVER_KIND]: {
		shapes: [
			rectShape(IR_RECEIVER_BODY),
			{ kind: 'circle', cx: -7, cy: 0, r: 9 },
			...[-20, 0, 20].map((y) => path(`M20 ${y} H30`))
		],
		labels: [
			{ x: 18, y: -19.5, text: 'VCC', size: 6.5, anchor: 'end', fine: true },
			{ x: 18, y: 0.5, text: 'OUT', size: 6.5, anchor: 'end', fine: true },
			{ x: 18, y: 20.5, text: 'GND', size: 6.5, anchor: 'end', fine: true },
			{ x: -7, y: 20.5, text: 'IR', size: 7, anchor: 'middle', fine: true }
		]
	},

	// The display module from the front: the board, the face of its digits and
	// the header under it. The digits are painted on the live layer.
	[TM1637_KIND]: {
		shapes: [
			rectShape(TM1637_BOARD),
			rectShape(TM1637_FACE),
			...TM1637_LEGS.map((_, i) => path(`M${tm1637LegX(i)} ${TM1637_LEG_Y} V${TM1637_BOARD.y + TM1637_BOARD.h}`))
		],
		labels: TM1637_LEGS.map((leg, i) => ({ x: tm1637LegX(i), y: TM1637_BOARD.y + TM1637_BOARD.h - 8, text: leg, size: 6.5, anchor: 'middle' as const, fine: true }))
	},

	// The matrix module from the front: the board, the black face of the
	// 1088AS with its sixty-four LEDs, the input header on the left and DOUT
	// on the right. What lights the dots is painted on the live layer.
	[MATRIX_KIND]: {
		shapes: [
			rectShape(MATRIX_BOARD),
			rectShape(MATRIX_FACE),
			...Array.from({ length: MATRIX_SIZE * MATRIX_SIZE }, (_, i) => {
				const { x, y } = matrixDot(Math.floor(i / MATRIX_SIZE), i % MATRIX_SIZE);
				return { kind: 'circle' as const, cx: x, cy: y, r: DOT_RADIUS };
			}),
			...MATRIX_LEGS.map((_, i) => path(`M${MATRIX_LEG_X} ${matrixLegY(i)} H${MATRIX_BOARD.x}`)),
			path(`M${MATRIX_BOARD.x + MATRIX_BOARD.w} 0 H${MATRIX_OUT_X}`)
		],
		labels: [
			...staggered(
				MATRIX_LEGS.map((leg, i) => ({
					x: MATRIX_BOARD.x + 2,
					y: matrixLegY(i) + 0.5,
					text: leg,
					size: 5,
					anchor: 'start' as const,
					fine: true
				})),
				5.5
			),
			{
				x: MATRIX_BOARD.x + MATRIX_BOARD.w - 2,
				y: 0.5,
				text: 'DOUT',
				size: 5,
				anchor: 'end' as const,
				fine: true
			}
		],
		// Sixty-four rings close up into a grey square there; five dots a side do not.
		icon: {
			shapes: [
				{ kind: 'rect', x: -30, y: -30, w: 60, h: 60 },
				...[-20, -10, 0, 10, 20].flatMap((y) =>
					[-20, -10, 0, 10, 20].map((cx) => ({ kind: 'circle' as const, cx, cy: y, r: 2.8, fill: true }))
				),
				path('M-40 -20 H-30 M-40 -10 H-30 M-40 0 H-30 M-40 10 H-30 M-40 20 H-30 M30 0 H40')
			],
			labels: []
		}
	},

	// The quartz between its two electrodes, drawn the same in every standard.
	crystal: {
		shapes: [
			path('M-30 0 H-11 M-11 -10 V10'),
			{ kind: 'rect', x: -7, y: -12, w: 14, h: 24 },
			path('M11 -10 V10 M11 0 H30')
		],
		labels: []
	},

	// A circle with a cross in it: the filament, as every standard draws a lamp.
	lamp: {
		shapes: [
			path('M-30 0 H-10 M10 0 H30'),
			{ kind: 'circle', cx: 0, cy: 0, r: 10 },
			path('M-7 -7 L7 7 M-7 7 L7 -7')
		],
		labels: []
	},

	// A circle with an M in it, as every standard draws a motor.
	motor: {
		shapes: [path('M-30 0 H-18 M18 0 H30'), { kind: 'circle', cx: 0, cy: 0, r: MOTOR_RADIUS }],
		labels: [{ x: 0, y: 0.5, text: 'M', size: 14, anchor: 'middle' }]
	},

	// The usual buzzer: a dome on a flat base, its legs out of the bottom, and
	// an arc inside it for the disc. The + is the leg that goes to the pin.
	buzzer: {
		shapes: [
			path('M-18 6 A18 18 0 0 1 18 6 Z'),
			path('M-10 6 A10 10 0 0 1 10 6'),
			path('M-10 6 V30 M10 6 V30'),
			sign(-16, 20, true)
		],
		labels: []
	},

	// Two cells, long plate positive. Two rather than one because one cell is
	// how a single 1.5 V cell is drawn, and a battery is the stack.
	battery: {
		shapes: [
			path('M0 -30 V-8'),
			path('M-12 -8 H12 M-6 -3 H6 M-12 3 H12 M-6 8 H6'),
			path('M0 8 V30'),
			// On the side its name is not printed on.
			sign(-9, -16, true)
		],
		labels: []
	},

	bargraph: {
		shapes: [
			{ kind: 'rect', x: -30, y: -58, w: 60, h: 106 },
			// The bars unlit, as the digit's are; the live layer lights them.
			...BARS.map((_, i) => ({ kind: 'rect' as const, x: -16, y: (i - 5) * 10 - 3, w: 32, h: 6 })),
			...BARS.map((_, i) => path(`M-40 ${(i - 5) * 10} H-30 M30 ${(i - 5) * 10} H40`))
		],
		labels: [],
		// Half the bars, at a pitch the palette can keep apart.
		icon: {
			shapes: [
				{ kind: 'rect', x: -20, y: -32, w: 40, h: 64 },
				...[-24, -12, 0, 12, 24].flatMap((y) => [
					{ kind: 'rect' as const, x: -12, y: y - 3, w: 24, h: 6, fill: true },
					path(`M-28 ${y} H-20 M20 ${y} H28`)
				])
			],
			labels: []
		}
	},

	// Its LEDs where row and column meet, unlit: the live layer lights them.
	[LEDMATRIX_KIND]: {
		shapes: [
			{ kind: 'rect', x: -80, y: -80, w: 160, h: 160 },
			...Array.from({ length: 8 }, (_, i) => path(`M-90 ${-70 + 20 * i} H-80 M${-70 + 20 * i} -90 V-80`)),
			...MATRIX_LEDS.map(({ row, column }) => ({ kind: 'circle' as const, cx: -90 + 20 * Number(column.slice(1)), cy: -90 + 20 * Number(row.slice(1)), r: 6 }))
		],
		labels: [],
		icon: {
			shapes: [
				{ kind: 'rect', x: -32, y: -32, w: 64, h: 64 },
				...[-20, 0, 20].flatMap((y) => [-20, 0, 20].map((x) => ({ kind: 'circle' as const, cx: x, cy: y, r: 6 })))
			],
			labels: []
		}
	},

	nmos: {
		shapes: [
			path('M-30 0 H-16 M-16 -14 V14'),
			path('M-8 -14 V-8 M-8 -3 V3 M-8 8 V14'),
			path('M-8 -11 H10 M10 -11 V-30 M-8 11 H10 M10 11 V30'),
			// The body is tied to the source, below.
			path('M-8 0 H10 V11'),
			// The arrow points into the channel for an n-channel device: on the body
			// line, its tip at the channel.
			path('M-8 0 L0 -4.5 L0 4.5 Z', true)
		],
		labels: []
	},

	pmos: {
		shapes: [
			path('M-30 0 H-16 M-16 -14 V14'),
			path('M-8 -14 V-8 M-8 -3 V3 M-8 8 V14'),
			path('M-8 -11 H10 M10 -11 V-30 M-8 11 H10 M10 11 V30'),
			// Its source is the upper lead, and the body goes up to it.
			path('M-8 0 H10 V-11'),
			// …and out of it, towards the source, for a p-channel one.
			path('M4 0 L-4 -4.5 L-4 4.5 Z', true)
		],
		labels: []
	},

	npn: {
		shapes: [
			path('M-30 0 H-12 M-12 -15 V15'),
			path('M-12 -7 L10 -20 M10 -20 V-30'),
			path('M-12 7 L10 20 M10 20 V30'),
			path('M10 20 L1 18 L5 11 Z', true)
		],
		labels: []
	},

	// An NPN with light where its base's lead was.
	phototransistor: {
		shapes: [
			path('M-12 -15 V15'),
			path('M-12 -7 L10 -20 M10 -20 V-30'),
			path('M-12 7 L10 20 M10 20 V30'),
			path('M10 20 L1 18 L5 11 Z', true),
			path('M-28 -12 L-18 -2 M-22 -2 H-18 V-6'),
			path('M-28 0 L-18 10 M-22 10 H-18 V6')
		],
		labels: []
	},

	// The emitter of a PNP is the upper lead, pin (10, -30) in the catalog, and
	// its arrow points in along that lead, at the base.
	pnp: {
		shapes: [
			path('M-30 0 H-12 M-12 -15 V15'),
			path('M-12 -7 L10 -20 M10 -20 V-30'),
			path('M-12 7 L10 20 M10 20 V30'),
			path('M-12 -7 L-3 -9 L-7 -16 Z', true)
		],
		labels: []
	},

	// Two transistors in one: the first's emitter is the second's base.
	darlington: {
		shapes: [
			path('M-30 0 H-14 M-14 -12 V12 M0 -10 V10'),
			path('M-14 -6 L-6 -14 H10 M0 -4 L10 -14 V-30'),
			path('M-14 6 L-4 0 H0 M0 4 L10 14 V30'),
			path('M-6 1.2 L-9.6 6.9 L-12.7 1.7 Z M8 12 L1.6 9.9 L5.9 5.6 Z', true)
		],
		labels: []
	},
	darlingtonp: {
		shapes: [
			path('M-30 0 H-14 M-14 -12 V12 M0 -10 V10'),
			path('M-14 -6 L-4 0 H0 M0 -4 L10 -14 V-30'),
			path('M-14 6 L-6 14 H10 M0 4 L10 14 V30'),
			path('M-11.5 -4.5 L-4.9 -4 L-7.9 1.2 Z M2 -6 L8.3 -8.1 L4.1 -12.3 Z', true)
		],
		labels: []
	},

	regulator: {
		shapes: [
			{ kind: 'rect', x: -22, y: -16, w: 44, h: 32 },
			path('M-30 0 H-22 M22 0 H30 M0 16 V30')
		],
		labels: [
			{ x: -18, y: 0.5, text: 'IN', anchor: 'start', size: 7, fine: true },
			{ x: 18, y: 0.5, text: 'OUT', anchor: 'end', size: 7, fine: true },
			{ x: 0, y: 11, text: 'COM', anchor: 'middle', size: 7, fine: true, onSide: { x: 0, y: 9 } }
		],
		icon: {
			shapes: [
				{ kind: 'rect', x: -26, y: -22, w: 52, h: 34 },
				path('M-36 -5 H-26 M26 -5 H36 M0 12 V26')
			],
			labels: [{ x: 0, y: -4, text: 'REG', size: 19 }]
		}
	},

	temperature: thermometer('OUT'),
	// Pulses, for one that sends bits.
	ds18b20: thermometer('DQ', path('M0 -9 H3 V-14 H7 V-9 H10 V-14 H14 V-9 H17')),

	opamp: {
		shapes: [
			path('M-30 -10 H-20 M-30 10 H-20 M24 0 H30'),
			path('M-20 -22 L-20 22 L24 0 Z'),
			sign(-12.5, -10, true),
			sign(-12.5, 10, false)
		],
		labels: []
	},

	// IEC 60617 draws an amplifier as a box with a triangle and the gain, ∞
	// for an op-amp, in its top corner; the inputs are marked as on the
	// triangle. The leads end where the triangle's do.
	'opamp@iec': {
		shapes: [
			path('M-30 -10 H-20 M-30 10 H-20 M20 0 H30'),
			{ kind: 'rect', x: -20, y: -22, w: 40, h: 44 },
			path('M-4 -18 L6 -12.5 L-4 -7 Z'),
			sign(-13, -10, true),
			sign(-13, 10, false)
		],
		labels: [{ x: 13, y: -12.5, text: '∞', size: 12 }]
	},

	not: {
		shapes: [
			path('M-30 0 H-14 M22 0 H30'),
			path('M-14 -16 L14 0 L-14 16 Z'),
			{ kind: 'circle', cx: 18, cy: 0, r: 3.5 }
		],
		labels: []
	},

	buffer: {
		shapes: [path('M-30 0 H-14 M14 0 H30'), path('M-14 -16 L14 0 L-14 16 Z')],
		labels: []
	},

	tristate: {
		shapes: [
			path('M-30 0 H-14 M14 0 H30'),
			path('M-14 -16 L14 0 L-14 16 Z'),
			// The enable comes down onto the top edge, where it is read as a control
			// rather than as another thing being buffered.
			path('M0 -30 V-8')
		],
		labels: [{ x: 4, y: -18, text: 'EN', anchor: 'start', size: 8, fine: true }]
	},

	dff: {
		shapes: [
			path('M-30 -20 H-22 M-30 20 H-22 M22 -20 H30 M22 20 H30'),
			{ kind: 'rect', x: -22, y: -32, w: 44, h: 64 },
			// The wedge marking an edge-triggered clock input.
			path('M-22 14 L-14 20 L-22 26')
		],
		labels: [
			{ x: -17, y: -19, text: 'D', anchor: 'start', size: 13 },
			{ x: 17, y: -19, text: 'Q', anchor: 'end', size: 13 },
			{ x: 17, y: 20, text: 'Q̅', anchor: 'end', size: 13 }
		]
	},

	// The box forms of the single-input gates: a `1` in a rectangle, the
	// inversion as the same bubble the shaped form has. The body spans the same
	// 28 units as the triangle, so the leads and the bubble are where they were.
	'not@iec': {
		shapes: [
			path('M-30 0 H-14 M22 0 H30'),
			{ kind: 'rect', x: -14, y: -16, w: 28, h: 32 },
			{ kind: 'circle', cx: 18, cy: 0, r: 3.5 }
		],
		labels: [{ x: 0, y: 1, text: '1', size: 16 }]
	},

	'buffer@iec': {
		shapes: [path('M-30 0 H-14 M14 0 H30'), { kind: 'rect', x: -14, y: -16, w: 28, h: 32 }],
		labels: [{ x: 0, y: 1, text: '1', size: 16 }]
	},

	'tristate@iec': {
		shapes: [
			path('M-30 0 H-14 M14 0 H30'),
			{ kind: 'rect', x: -14, y: -16, w: 28, h: 32 },
			path('M0 -30 V-16'),
			// The triangle on its point that marks a three-state output. Without
			// it this was a plain buffer with a lead on top.
			path('M4 -3 H12 L8 4 Z')
		],
		labels: [
			{ x: -5, y: 3, text: '1', size: 14 },
			{ x: 0, y: -10, text: 'EN', size: 8, fine: true }
		]
	},

	clock: {
		shapes: [
			path('M22 0 H30'),
			{ kind: 'rect', x: -22, y: -16, w: 44, h: 32 },
			path('M-14 6 H-8 V-6 H0 V6 H8 V-6 H14')
		],
		labels: []
	}
};

/**
 * A gate, drawn for the number of inputs it actually has.
 *
 * The body stretches vertically and keeps its width, which is what a real
 * schematic does: a three-input AND is the same D, taller. Scaling it in both
 * directions instead would push the output pin off the grid and leave the wide
 * gates twice the size of the narrow ones sitting next to them.
 */
function gate(kind: string, count: number, standard: SymbolStandard): SymbolGeometry {
	const half = gateReach(count);
	const rounded = kind === 'and' || kind === 'nand';
	const inverted = kind === 'nand' || kind === 'nor' || kind === 'xnor';
	if (standard !== 'ansi') return boxGate(kind, count, half, inverted, standard);
	// Where the body ends on the right, which is where the bubble and the output
	// lead have to start from.
	const nose = rounded ? 18 : 20;

	const body = rounded
		? // A rectangle closed off by half an ellipse: tall gates keep the same
			// nose because the radius across is fixed and only the radius down grows.
			path(`M-18 ${-half} H0 A18 ${half} 0 0 1 0 ${half} H-18 Z`)
		: path(
				`M-20 ${-half} Q-6 0 -20 ${half} Q6 ${half} 20 0 Q6 ${-half} -20 ${-half} Z`
			);

	const shapes: Shape[] = [body];
	if (kind === 'xor' || kind === 'xnor') {
		// The second back, set off from the first. It is the whole difference
		// between an OR and an exclusive one.
		shapes.push(path(`M-26 ${-half} Q-12 0 -26 ${half}`));
	}

	// Each lead ends on the back it meets: on a curved one the outer inputs meet
	// it further left than the middle one, and on an exclusive gate the back is
	// the second curve, which a lead run on to the body would cross.
	const back = kind === 'xor' || kind === 'xnor' ? -26 : -20;
	const stop = (y: number) => {
		if (rounded) return -18;
		const t = (y + half) / (2 * half);
		return Math.round((back + 28 * t * (1 - t)) * 10) / 10;
	};
	for (const pin of gatePins(count)) {
		if (pin.name === 'y') continue;
		shapes.push(path(`M-30 ${pin.y} H${stop(pin.y)}`));
	}

	if (inverted) {
		shapes.push({ kind: 'circle', cx: nose + 3.5, cy: 0, r: 3.5 });
		shapes.push(path(`M${nose + 7} 0 H30`));
	} else {
		shapes.push(path(`M${nose} 0 H30`));
	}

	return { shapes, labels: [] };
}

/**
 * The same gate as a box with its function written inside, which is how IEC
 * 60617 and GOST 2.743 draw every gate. The box spans the width the shaped
 * body did, so the leads land on the same pins; the inversion is the same
 * bubble. The two standards differ only in what OR is called: `≥1` says "at
 * least one input", GOST simply writes `1`.
 */
function boxGate(
	kind: string,
	count: number,
	half: number,
	inverted: boolean,
	standard: SymbolStandard
): SymbolGeometry {
	const or = standard === 'gost' ? '1' : '≥1';
	const text =
		kind === 'and' || kind === 'nand' ? '&' : kind === 'xor' || kind === 'xnor' ? '=1' : or;
	const shapes: Shape[] = [{ kind: 'rect', x: -20, y: -half, w: 40, h: 2 * half }];
	for (const pin of gatePins(count)) {
		if (pin.name === 'y') continue;
		shapes.push(path(`M-30 ${pin.y} H-20`));
	}
	if (inverted) {
		shapes.push({ kind: 'circle', cx: 23.5, cy: 0, r: 3.5 });
		shapes.push(path('M27 0 H30'));
	} else {
		shapes.push(path('M20 0 H30'));
	}
	return { shapes, labels: [{ x: 0, y: 1, text, size: 16 }] };
}

/**
 * A switch, drawn in the position it rests in and in the shape of its actuator.
 *
 * The position matters more than it looks: a schematic showing a closed switch
 * and a run that starts with it open is a drawing that lies about the circuit
 * before anything has happened.
 */
/** Where a potentiometer's wiper is drawn, in hundredths of the track: a cache key as well as a shape. */
function wiperStep(params: Record<string, unknown>): number {
	const position = Number(params.position ?? 0.5);
	return Number.isFinite(position) ? Math.round(Math.min(Math.max(position, 0), 1) * 100) : 50;
}

/**
 * The resistor with an arrow brought down onto it: the wiper, pressing on the
 * track where it is set. The lead leaves the pin straight down and turns along
 * the track to the arrow, so the setting reads at a glance.
 */
function potentiometer(step: number, standard: SymbolStandard): SymbolGeometry {
	const ansi = standardFamily(standard) === 'ansi';
	const x = Math.round((-15 + (30 * step) / 100) * 10) / 10;
	const tip = ansi ? -9 : -8;
	const lead = x === 0 ? `M0 -30 V${tip - 5}` : `M0 -30 V-22 H${x} V${tip - 5}`;
	const body = ansi
		? [path('M-30 0 H-18 L-15 -7 L-9 7 L-3 -7 L3 7 L9 -7 L15 7 L18 0 H30')]
		: [path('M-30 0 H-18'), { kind: 'rect', x: -18, y: -7, w: 36, h: 14 } as Shape, path('M18 0 H30')];
	return {
		shapes: [...body, path(lead), path(`M${x - 4} ${tip - 6} L${x} ${tip} L${x + 4} ${tip - 6} Z`, true)],
		labels: []
	};
}

/** A switch with the ball that works it. */
function tiltSymbol(start: string): SymbolGeometry {
	const symbol = switchSymbol('manual', start);
	return { ...symbol, shapes: [...symbol.shapes, { kind: 'circle', cx: 0, cy: -16, r: 4 }] };
}

function switchSymbol(action: string, start: string): SymbolGeometry {
	const closed = start === 'closed';
	const shapes: Shape[] = [
		path('M-30 0 H-16'),
		path('M16 0 H30'),
		{ kind: 'circle', cx: -14, cy: 0, r: 2 },
		{ kind: 'circle', cx: 14, cy: 0, r: 2 }
	];

	if (action === 'momentary') {
		// A bar on a plunger: pressing it drives the bar down onto the contacts,
		// so a normally-closed button is drawn with the bar already resting there.
		const bar = closed ? 0 : -8;
		shapes.push(path(closed ? 'M-12 0 H12' : `M-14 ${bar} H14`));
		shapes.push(path(`M0 ${bar} V-18 M-8 -18 H8`));
	} else {
		// A blade on a pivot, lifted clear when the switch is open.
		//
		// Closed, it lies flat across both contacts. It was drawn on a slight
		// slope to keep it from reading as a plain piece of wire, which put its
		// left end above the pivot and its right end on the far contact — so it
		// read as hinged at the wrong end, like the open one mirrored. A blade
		// that is closed touches both contacts, and there is no way to say that
		// on a slope; the two terminal circles are what mark it as a switch.
		shapes.push(closed ? path('M-12 0 H12') : path('M-13 -2 L11 -16'));
	}
	return { shapes, labels: [] };
}

/**
 * The logic toggle: a slider, with the knob at the end it is set to.
 *
 * Deliberately nothing like the switch. They are next to each other in the
 * palette and do different things, and a reader who has to check the label to
 * tell which one is on the drawing has been given two symbols for one idea. So:
 * a closed body with a knob inside it and the level written on the face, rather
 * than a blade over an air gap. Nothing about it opens, which is the whole
 * point of the part.
 */
function toggleSymbol(state: string): SymbolGeometry {
	const high = state === 'high';
	return {
		shapes: [
			{ kind: 'rect', x: -26, y: -12, w: 44, h: 24 },
			// The knob, over the half it is set to.
			{ kind: 'rect', x: high ? -3 : -25, y: -11, w: 21, h: 22, fill: true },
			path('M18 0 H30')
		],
		labels: [{ x: high ? -14 : 7, y: 0, text: high ? '1' : '0', anchor: 'middle', size: 13 }]
	};
}

/**
 * A changeover, with the blade on whichever side it is at.
 *
 * NO above and NC below, the blade resting down on NC: the part at rest is
 * what a changeover is drawn in, and "thrown" lifts it onto NO.
 */
function changeoverSymbol(start: string): SymbolGeometry {
	const thrown = start === 'closed';
	return {
		shapes: [
			path('M-30 0 H-16 M16 -10 H30 M16 10 H30'),
			{ kind: 'circle', cx: -14, cy: 0, r: 2 },
			{ kind: 'circle', cx: 14, cy: -10, r: 2 },
			{ kind: 'circle', cx: 14, cy: 10, r: 2 },
			path(thrown ? 'M-13 -1 L12 -9' : 'M-13 1 L12 9')
		],
		labels: []
	};
}

function diode(variant: string): SymbolGeometry {
	const shapes: Shape[] = [path('M-30 0 H-8'), path('M-8 -9 L-8 9 L8 0 Z', true)];
	// The bar is the whole visual distinction: a zener's ends are bent out at a
	// slant, a Schottky's are hooked back square into an S.
	shapes.push(
		ZENERS.includes(variant)
			? path('M3 -11 L8 -7 V7 L13 11')
			: variant === 'schottky'
				? path('M3 -5 V-9 H8 V9 H13 V5')
				: path('M8 -9 V9')
	);
	shapes.push(path('M8 0 H30'));
	return { shapes, labels: [] };
}

function voltageSource(waveform: string, standard: SymbolStandard): SymbolGeometry {
	const shapes: Shape[] = [
		path('M0 -30 V-16 M0 16 V30'),
		{ kind: 'circle', cx: 0, cy: 0, r: 16 }
	];
	if (waveform === 'sine') {
		shapes.push(path('M-9 0 a4.5 4.5 0 0 1 9 0 a4.5 4.5 0 0 0 9 0'));
	} else if (waveform === 'pulse') {
		shapes.push(path('M-10 5 H-5 V-5 H2 V5 H8 V-5 H10'));
	} else if (standard === 'gost') {
		// A source of EMF is an arrow inside the circle, pointing at the
		// terminal the EMF raises — the plus pin, up here.
		shapes.push(path('M0 10 V-10 M-5 -5 L0 -10 L5 -5'));
	} else {
		shapes.push(sign(0, -6, true, 5), sign(0, 7, false, 5));
	}
	return { shapes, labels: [] };
}

/**
 * A current source. Under GOST the arrow of an EMF source is taken, so a
 * current source carries a double arrow instead: two shafts side by side,
 * which is what a Russian textbook draws for an ideal current source.
 */
function currentSource(standard: SymbolStandard): SymbolGeometry {
	const shapes: Shape[] = [
		path('M0 -30 V-16 M0 16 V30'),
		{ kind: 'circle', cx: 0, cy: 0, r: 16 }
	];
	if (standard === 'gost') {
		shapes.push(path('M-3 9 V-9 M-8 -4 L-3 -9 L2 -4'));
		shapes.push(path('M3 9 V-9 M-2 -4 L3 -9 L8 -4'));
	} else {
		shapes.push(path('M0 9 V-9 M-5 -4 L0 -9 L5 -4'));
	}
	return { shapes, labels: [] };
}

/**
 * A dependent source: the diamond every standard draws a controlled source
 * in, with what is inside it saying which kind. An arrow is a current, as on
 * the independent source; plus and minus, or an arrow under GOST, a voltage.
 * The diamond is the circle's size, so the two kinds line up on a drawing.
 */
function dependentSource(current: boolean, standard: SymbolStandard): SymbolGeometry {
	const shapes: Shape[] = [path('M0 -30 V-16 M0 16 V30 M0 -16 L16 0 L0 16 L-16 0 Z')];
	if (current && standard === 'gost') {
		shapes.push(path('M-3 7 V-7 M-6 -4 L-3 -7 L0 -4'));
		shapes.push(path('M3 7 V-7 M0 -4 L3 -7 L6 -4'));
	} else if (current || standard === 'gost') {
		shapes.push(path('M0 7 V-7 M-4 -3 L0 -7 L4 -3'));
	} else {
		shapes.push(sign(0, -5, true, 3.5), sign(0, 6, false, 3.5));
	}
	return { shapes, labels: [] };
}

const variantCache = new Map<string, SymbolGeometry>();
const blockVariants = new WeakMap<object, string>();

/**
 * Which hand-drawn set a standard reads from. GOST shares its box gates and
 * box resistor with IEC; what it draws differently is generated, not stored.
 */
function standardFamily(standard: SymbolStandard): 'ansi' | 'iec' {
	return standard === 'ansi' ? 'ansi' : 'iec';
}

/** Geometry for a component, memoized per variant. */
/**
 * A chip, drawn as the package rather than as what is inside it.
 *
 * The body, the notch that says which end pin 1 is at, the leg numbers outside
 * and the pin names inside. The numbers are the reason this is worth drawing at
 * all: without them the symbol is a box with names on it, and the whole point of
 * putting a 7400 on a drawing rather than four NANDs is being able to count legs
 * against the part in your hand.
 */
function dip(chip: ChipDef, family: string): SymbolGeometry {
	const count = chip.layout.length;
	const half = chipReach(count);
	const places = chipPinLayout(count);
	const body = CHIP_BODY_HALF_WIDTH;
	const shapes: Shape[] = [
		{ kind: 'rect', x: -body, y: -half, w: body * 2, h: half * 2 },
		// The notch, at the pin 1 end.
		path(`M-7 ${-half} A 7 7 0 0 0 7 ${-half}`)
	];
	const labels: SymbolLabel[] = [];
	// Turned a quarter, the names of a side stand a pitch apart. Where two of them
	// would touch, every other one is set deeper into the body.
	const wide = (name: string) => (isUnused(name) ? 0 : 0.6 * 9 * name.length);
	const crowded = chip.layout.some(
		(name, i) => i > 0 && i !== count / 2 && (wide(chip.layout[i - 1]) + wide(name)) / 2 + 1.5 > 20
	);

	for (const [i, name] of chip.layout.entries()) {
		const { x, y } = places[i];
		const inward = x < 0 ? 1 : -1;
		// An unconnected leg still gets its stub and its number: the numbering is
		// the thing that has to be right, and skipping one shifts everything after.
		shapes.push(path(`M${x} ${y} H${-body * inward}`));
		labels.push({
			// The number sits above its own leg, outside the body, the way it is
			// printed beside the socket rather than on the part.
			x: x + 8 * inward,
			y: y - 5,
			text: String(i + 1),
			size: 7,
			anchor: 'middle',
			fine: true
		});
		if (!isUnused(name)) {
			const row = i < count / 2 ? i : count - 1 - i;
			labels.push({
				x: x + 24 * inward,
				y: y + 0.5,
				text: name,
				size: 9,
				anchor: x < 0 ? 'start' : 'end',
				fine: true,
				...(crowded && row % 2 === 1 && { onSide: { x: x + 33 * inward, y: y + 0.5 } })
			});
		}
	}

	// The part number is fine print too, but only because the palette writes it
	// under the icon anyway. On the drawing it is the one label that has to stay.
	labels.push({
		x: 0,
		y: half - 9,
		text: chipName(chip, family),
		size: 11,
		anchor: 'middle',
		fine: true,
		onSide: { x: 0, y: 0 }
	});
	return { shapes, labels, icon: chipIcon(chip, currentStandard) };
}

/**
 * A board, drawn as the board: its outline and what is on it, a hole in a
 * header for every place, the lead from each hole out to where wires land,
 * and the silkscreen beside each one — 13, ~11, 5V — which is what anyone
 * holding the board reads. `onTable` leaves out the leads to the right, which
 * a Mega has: there a breadboard is where they would be.
 */
export function boardSymbol(board: BoardShape, onTable = false): SymbolGeometry {
	const shapes: Shape[] = [
		...board.art.strokes.map((d) => path(d)),
		...board.art.fills.map((d) => path(d, true))
	];
	const labels: SymbolLabel[] = [];
	for (const [name, tip] of Object.entries(board.pins)) {
		// Inward from the tip along the axis the pin faces, the same rule the
		// router reads a pin's direction by.
		const out = pinFacing({ ...tip, faces: tip.faces ?? board.faces });
		const hole = boardHole(board, tip);
		// The power header's first place is a hole with nothing behind it.
		if (!isUnused(name) && !(onTable && out.x > 0)) shapes.push(path(tip.path ?? `M${tip.x} ${tip.y} L${hole.x} ${hole.y}`));
		shapes.push(path(`M${hole.x - 2.5} ${hole.y - 2.5} h5 v5 h-5 Z`, true));
		const text = board.silkscreen[name];
		if (text) {
			const inset = board.staggered?.includes(name) ? 25 : (board.inset ?? 16);
			const size = tip.print?.size ?? board.printSize ?? 7;
			// Turned a quarter, a name by a top or bottom header runs along its leg:
			// far enough in that a long one clears the header's box.
			const deep = 9 + 0.3 * size * text.length;
			const onSide = tip.print?.onSide ?? (out.x === 0 && deep > inset ? { x: hole.x, y: hole.y - out.y * deep } : undefined);
			const at = tip.print ?? { x: hole.x - out.x * inset, y: hole.y - out.y * inset };
			labels.push({ x: at.x, y: at.y, text, size, anchor: 'middle', fine: true, ...(onSide && { onSide }) });
		}
	}
	for (const light of board.lights) {
		shapes.push(path(`M${light.x - 6} ${light.y - 3.5} h12 v7 h-12 Z`));
		labels.push({ x: light.x + 15, y: light.y, text: light.name, size: 7, anchor: 'middle', fine: true });
	}
	for (const print of board.art.print) labels.push({ ...print, anchor: 'middle', fine: true });
	return { shapes, labels };
}

export function symbolGeometry(
	kind: string,
	params: Record<string, unknown> = {}
): SymbolGeometry {
	const variant = symbolVariant(kind, params);
	const cached = variantCache.get(variant);
	if (cached) return cached;

	const standard = currentStandard;
	let geometry: SymbolGeometry;
	if (kind === 'diode') geometry = diode(String(params.model ?? 'silicon'));
	else if (kind === 'vsource') geometry = voltageSource(String(params.waveform ?? 'dc'), standard);
	else if (kind === 'isource') geometry = currentSource(standard);
	else if (kind === 'cccs' || kind === 'ccvs') geometry = dependentSource(kind === 'cccs', standard);
	else if (kind === 'switch') {
		geometry = switchSymbol(String(params.action ?? 'manual'), String(params.start ?? 'open'));
	}
	else if (kind === 'tilt') geometry = tiltSymbol(String(params.start ?? 'closed'));
	else if (kind === 'pushbutton') geometry = switchSymbol('momentary', String(params.start ?? 'open'));
	else if (kind === 'relay') geometry = relaySymbol(String(params.start ?? 'open'));
	else if (kind === RELAY_MODULE_KIND) geometry = relayModuleSymbol(String(params.start ?? 'open'));
	else if (comparatorSensor(kind)) geometry = comparatorSensorSymbol(comparatorSensor(kind)!);
	else if (kind === WATER_KIND) geometry = sensorBoxSymbol({ word: 'WATER', output: 'S', ao: false, comparator: false, lights: [0] });
	else if (kind === TOUCH_KIND) geometry = sensorBoxSymbol({ word: 'TOUCH', output: 'IO', ao: false, comparator: false, lights: [0] });
	else if (kind === DIP_KIND) geometry = dipSymbol(params);
	else if (kind === 'spdt') geometry = changeoverSymbol(String(params.start ?? 'open'));
	else if (kind === 'toggle') geometry = toggleSymbol(String(params.state ?? 'low'));
	else if (kind === 'port') geometry = portSymbol(String(params.flow ?? 'in'));
	else if (kind === 'label') geometry = labelSymbol(!!params.across);
	else if (kind === 'potentiometer') geometry = potentiometer(wiperStep(params), standard);
	else if (kind === RGB_KIND) geometry = rgbSymbol(params.polarity === 'anode');
	else if (kind === ULTRASONIC_KIND) geometry = ultrasonicSymbol();
	else if (kind === DHT_KIND) geometry = dhtSymbol();
	else if (HAND_KINDS.has(kind)) geometry = handSymbol(kind, params);
	else if (kind === OLED_KIND) geometry = oledSymbol();
	else if (kind === GENERATOR_KIND) geometry = generatorSymbol();
	else if (kind === METER_KIND) geometry = meterSymbol();
	else if (kind === COUNTER_KIND) geometry = readoutSymbol(COUNTER_SCREEN, COUNTER_LEGS, ['IN', 'GND'], -40);
	else if (kind === WATTMETER_KIND) geometry = readoutSymbol(WATTMETER_SCREEN, WATTMETER_LEGS, ['V+', 'V−', 'A+', 'A−'], -50);
	else if (kind === SUPPLY_KIND) geometry = supplySymbol(supplyChannels(params));
	else if (kind === PIXELS_KIND) geometry = pixelsSymbol(params as PixelParams);
	else if (kind === SERVO_KIND) geometry = servoSymbol(params.horn !== 'live');
	else if (GATES.has(kind)) {
		geometry = gate(kind, gateInputCount(params as Record<string, number | string>), standard);
	}
	else if (kind.startsWith(SUBCIRCUIT_PREFIX)) geometry = block(kind);
	else if (kind.startsWith(BLOCK_PREFIX)) geometry = block(kind, true);
	else if (kind.startsWith(CHIP_PREFIX) && !chipOf(kind)) {
		// A chip whose table has not come: the palette's icon is all that is asked
		// of it, and that takes its number alone. Not kept, for the legs to come.
		return { shapes: [], labels: [], icon: chipIcon({ id: kind.slice(CHIP_PREFIX.length) }, standard) };
	}
	else if (chipOf(kind)) {
		const chip = chipOf(kind)!;
		geometry = chip.board ? boardSymbol(chip.board) : dip(chip, String(params.family ?? ''));
	}
	else geometry = STATIC[`${kind}@${standardFamily(standard)}`] ?? STATIC[kind] ?? EMPTY;

	// Every edit of a block's ports is a variant nobody asks for again.
	if (variantCache.size >= 2000) variantCache.clear();
	variantCache.set(variant, geometry);
	return geometry;
}

/** Where each LED of an RGB one is on its symbol, from the red down. */
export const RGB_ROWS: readonly number[] = [-20, 0, 20];

/** Three LEDs in one lens, each on its own lead and all on the common one, the way round that one says. */
function rgbSymbol(anodeCommon: boolean): SymbolGeometry {
	// The triangle points at its cathode, where the bar is.
	const [base, tip] = anodeCommon ? [2, -10] : [-10, 2];
	return {
		shapes: [
			{ kind: 'rect', x: -32, y: -30, w: 58, h: 60 },
			...RGB_ROWS.flatMap((y): Shape[] => [
				path(`M-40 ${y} H-10 M2 ${y} H12`),
				path(`M${base} ${y - 6} V${y + 6} L${tip} ${y} Z`, true),
				path(`M${tip} ${y - 6} V${y + 6}`)
			]),
			path('M12 -20 V20 M12 0 H40'),
			path('M14 -18 L20 -24 M16 -24 H20 V-20')
		],
		labels: RGB_CHANNELS.map(({ key }, i) => ({ x: -27, y: RGB_ROWS[i] - 5, text: key[0].toUpperCase(), anchor: 'start', size: 7, fine: true }))
	};
}

/** An HC-SR04 seen from the front: the board, the two transducers and the header under them. */
function ultrasonicSymbol(): SymbolGeometry {
	const base = ULTRASONIC_BOARD.y + ULTRASONIC_BOARD.h;
	return {
		shapes: [
			rectShape(ULTRASONIC_BOARD),
			...TRANSDUCERS.flatMap(({ x, y }): Shape[] => [
				{ kind: 'circle', cx: x, cy: y, r: TRANSDUCER_RADIUS },
				{ kind: 'circle', cx: x, cy: y, r: TRANSDUCER_RADIUS - 5 }
			]),
			...ULTRASONIC_LEGS.map((_, i) => path(`M${ultrasonicLegX(i)} ${ULTRASONIC_LEG_Y} V${base}`))
		],
		labels: [
			...TRANSDUCERS.map(({ x, y, name }) => ({ x, y: y + 0.5, text: name, size: 8, anchor: 'middle' as const, fine: true })),
			...ULTRASONIC_LEGS.map((leg, i) => ({
				x: ultrasonicLegX(i),
				y: base - 6,
				text: leg,
				size: 6.5,
				anchor: 'middle' as const,
				fine: true,
				// Turned, a name runs along its leg: far enough in to clear the board's edge.
				onSide: { x: ultrasonicLegX(i), y: base - 9 }
			}))
		]
	};
}

/** A DIP switch from above: a slot for each position, its knob at the right when closed, between its two legs. */
function dipSymbol(params: Record<string, unknown>): SymbolGeometry {
	const count = dipCount({ params: params as Instance['params'] });
	const on = dipRest({ params: params as Instance['params'] });
	const half = (count * DIP_PITCH) / 2;
	const shapes: Shape[] = [{ kind: 'rect', x: -20, y: -half, w: 40, h: half * 2 }];
	const labels: SymbolLabel[] = [];
	for (const [i, key] of dipKeys(count).entries()) {
		const y = dipRow(i, count);
		const knob = dipKnob(i, count, on.has(key));
		shapes.push(path(`M${-DIP_REACH} ${y} H-20 M20 ${y} H${DIP_REACH}`), rectShape({ x: -DIP_SLOT.w / 2, y: y - DIP_SLOT.h / 2, w: DIP_SLOT.w, h: DIP_SLOT.h }));
		if (params.horn !== 'live') shapes.push({ kind: 'rect', ...knob, fill: on.has(key) });
		labels.push({ x: -15, y: y + 2.5, text: key, anchor: 'middle', size: 7, fine: true });
	}
	return { shapes, labels };
}

/** A module that a hand works, from the front, with its header at the bottom. What moves is left off while a run draws it. */
function handSymbol(kind: string, params: Record<string, unknown>): SymbolGeometry {
	const { body, legs, legY } = HAND_SHAPES[kind];
	const base = body.y + body.h;
	const ring = (cx: number, cy: number, r: number): Shape => ({ kind: 'circle', cx, cy, r });
	const shapes: Shape[] = [rectShape(body), ...legs.map((_, i) => path(`M${handLegX(kind, i)} ${legY} V${base}`))];
	const labels: SymbolLabel[] = legs.map((leg, i) => ({
		x: handLegX(kind, i),
		y: base - 6,
		text: leg,
		size: 6.5,
		anchor: 'middle',
		fine: true,
		onSide: { x: handLegX(kind, i), y: base - 9 }
	}));
	if (kind === KEYPAD_KIND) {
		for (const key of KEYPAD_KEYS) {
			const { x, y } = keyMiddle(key);
			shapes.push(rectShape({ x: x - KEY_SIDE / 2, y: y - KEY_SIDE / 2, w: KEY_SIDE, h: KEY_SIDE }));
			labels.push({ x, y: y + 0.5, text: key, size: 13, anchor: 'middle', fine: true });
		}
	} else if (kind === IR_REMOTE_KIND) {
		for (const [i, [, print]] of REMOTE_KEYS.entries()) {
			const { x, y } = remoteKeyAt(i);
			shapes.push(ring(x, y, REMOTE_KEY_RADIUS));
			labels.push({ x, y: y + 0.5, text: print, size: print.length > 3 ? 4.5 : print.length > 1 ? 6 : 9, anchor: 'middle', fine: true });
		}
	} else if (kind === JOYSTICK_KIND) {
		shapes.push(ring(STICK.x, STICK.y, STICK.well));
		const { x, y } = stickAt({ params: params as Instance['params'] });
		if (params.horn !== 'live') shapes.push(ring(x, y, STICK.cap), ring(x, y, STICK.cap - 6));
	} else if (kind === ENCODER_KIND) {
		const { x, y, r } = TURN_KNOB;
		shapes.push(ring(x, y, r));
		if (params.horn !== 'live') shapes.push(path(`M${x} ${y - r * 0.45} V${y - r * 0.9}`));
		const ticks = Array.from({ length: ENCODER_DETENTS }, (_, i) => {
			const [sin, cos] = [Math.sin((i * 2 * Math.PI) / ENCODER_DETENTS), Math.cos((i * 2 * Math.PI) / ENCODER_DETENTS)];
			return `M${(x + 35 * sin).toFixed(1)} ${(y - 35 * cos).toFixed(1)} L${(x + 38 * sin).toFixed(1)} ${(y - 38 * cos).toFixed(1)}`;
		});
		shapes.push(path(ticks.join(' ')));
	} else {
		const { x, y, r } = MOTION_LENS;
		// The facets of a Fresnel lens.
		const spokes = Array.from({ length: 6 }, (_, i) => {
			const [c, s] = [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)];
			return `M${(x + 14 * c).toFixed(1)} ${(y + 14 * s).toFixed(1)} L${(x + r * c).toFixed(1)} ${(y + r * s).toFixed(1)}`;
		});
		shapes.push(ring(x, y, r), ring(x, y, 14), path(spokes.join(' ')));
	}
	return { shapes, labels };
}

/** A DHT22 from the front: the board, the case with its slots, and the header under it. */
function dhtSymbol(): SymbolGeometry {
	const base = DHT_BOARD.y + DHT_BOARD.h;
	return {
		shapes: [
			rectShape(DHT_BOARD),
			rectShape(DHT_CASE),
			...dhtSlots(DHT_CASE).map(rectShape),
			...DHT_LEGS.map((_, i) => path(`M${dhtLegX(i)} ${DHT_LEG_Y} V${base}`))
		],
		labels: DHT_LEGS.map((leg, i) => ({
			x: dhtLegX(i),
			y: base - 7,
			text: leg,
			size: 6,
			anchor: 'middle' as const,
			fine: true,
			// Turned, DATA only just fits between the case and the board's edge.
			onSide: { x: dhtLegX(i), y: base - 8 }
		}))
	};
}

/** An OLED module from the front: the board, the glass and where the dots are in it, and the header over it. */
function oledSymbol(): SymbolGeometry {
	return {
		shapes: [
			rectShape(OLED_BOARD),
			rectShape(OLED_GLASS),
			rectShape(OLED_DOTS),
			...OLED_LEGS.map((_, i) => path(`M${oledLegX(i)} ${OLED_LEG_Y} V${OLED_BOARD.y}`))
		],
		labels: OLED_LEGS.map((leg, i) => ({ x: oledLegX(i), y: OLED_BOARD.y + 9, text: leg, size: 6.5, anchor: 'middle' as const, fine: true }))
	};
}

/**
 * A signal generator as a bench one is: a box with its glass, a knob, and its
 * two leads where a source has them. What the glass says is painted over it.
 */
function generatorSymbol(): SymbolGeometry {
	return {
		shapes: [
			rectShape({ x: -40, y: -30, w: 80, h: 60 }),
			rectShape(GENERATOR_SCREEN),
			{ kind: 'circle', cx: 33, cy: 8, r: 5 },
			path('M0 -40 V-30 M0 30 V40 M33 8 V4')
		],
		// Halfway between the case and the glass; turned on its side, where the case
		// has no room beside the glass, at the end of it.
		labels: [
			{ x: 14, y: -23.75, text: 'OUT', size: 6.5, anchor: 'middle' as const, fine: true, onSide: { x: 33, y: -21 } },
			{ x: 14, y: 23.75, text: 'GND', size: 6.5, anchor: 'middle' as const, fine: true, onSide: { x: 33, y: 22 } }
		]
	};
}

/** A bench supply from the front: the wide glass, two knobs a channel, and a + above and a − below each. */
function supplySymbol(channels: number): SymbolGeometry {
	const xs = [-20, 20].slice(0, channels);
	return {
		shapes: [
			rectShape({ x: -40, y: -30, w: 80, h: 60 }),
			rectShape(SUPPLY_SCREEN),
			...xs.flatMap((x) => [-7, 7].map((off): Shape => ({ kind: 'circle', cx: x + off, cy: 13, r: 5 }))),
			path(xs.map((x) => `M${x} -40 V-30 M${x} 30 V40 M${x - 7} 13 V9 M${x + 7} 13 V9`).join(' '))
		],
		labels: xs.flatMap((x) => [
			{ x: x + 8, y: -25, text: '+', size: 9, anchor: 'middle' as const, fine: true },
			{ x: x + 8, y: 24.5, text: '−', size: 9, anchor: 'middle' as const, fine: true }
		])
	};
}

/** A handheld multimeter from the front: the glass, the dial and the three jacks. */
/** A counter or a wattmeter: a case with its glass, over a row of terminals named. */
function readoutSymbol(screen: Rect, legs: readonly string[], names: readonly string[], top: number): SymbolGeometry {
	const jack = -top - 16;
	const x = (i: number) => (i - (legs.length - 1) / 2) * (legs.length > 2 ? 20 : 40);
	return {
		shapes: [
			rectShape({ x: -40, y: top + 2, w: 80, h: -2 * top - 12 }),
			rectShape(screen),
			...legs.flatMap((_, i): Shape[] => [{ kind: 'circle', cx: x(i), cy: jack, r: 3.5 }, path(`M${x(i)} ${jack + 3.5} V${-top}`)])
		],
		labels: names.map((text, i) => ({ x: x(i), y: jack - 11, text, size: 6.5, anchor: 'middle' as const, fine: true }))
	};
}

function meterSymbol(): SymbolGeometry {
	return {
		shapes: [
			rectShape({ x: -40, y: -58, w: 80, h: 98 }),
			rectShape(METER_SCREEN),
			{ kind: 'circle', cx: 0, cy: 5, r: 14 },
			path('M0 5 L-9 -4'),
			...METER_LEGS.flatMap((_, i): Shape[] => [
				{ kind: 'circle', cx: (i - 1) * 20, cy: 34, r: 3.5 },
				path(`M${(i - 1) * 20} 37.5 V50`)
			])
		],
		// Between the dial and the jacks; on a meter turned on its side, where
		// there is no room there, between one jack and the next.
		labels: METER_LEGS.map((leg, i) => ({
			x: (i - 1) * 20,
			y: 25,
			text: leg,
			size: 6.5,
			anchor: 'middle' as const,
			fine: true,
			onSide: { x: (i - 1) * 20 + 8, y: 32 }
		}))
	};
}

/** Addressable LEDs from the front. What lights them is painted on the live layer. */
function pixelsSymbol(params: PixelParams): SymbolGeometry {
	const { spots, radius } = symbolPixels(params);
	const right = PIXEL_BOARD.x + PIXEL_BOARD.w;
	const label = (text: string, x: number, y: number, anchor: 'start' | 'end') => ({ x, y: y + 0.5, text, size: 5, anchor, fine: true });
	return {
		shapes: [
			rectShape(PIXEL_BOARD),
			...spots.map(({ x, y }) => ({ kind: 'circle' as const, cx: x, cy: y, r: radius })),
			...PIXEL_LEGS.map((_, i) => path(`M${PIXEL_LEG_X} ${pixelLegY(i)} H${PIXEL_BOARD.x}`)),
			path(`M${right} 0 H${PIXEL_OUT_X}`)
		],
		labels: [
			...staggered(
				PIXEL_LEGS.map((leg, i) => label(leg, PIXEL_BOARD.x + 2, pixelLegY(i), 'start')),
				5.5
			),
			label('DOUT', right - 2, 0, 'end')
		],
		icon: {
			shapes: [
				{ kind: 'rect', x: -34, y: -14, w: 68, h: 28 },
				...[-21, 0, 21].map((cx) => ({ kind: 'circle' as const, cx, cy: 0, r: 6 })),
				path('M-44 -8 H-34 M-44 0 H-34 M-44 8 H-34 M34 0 H44')
			],
			labels: []
		}
	};
}

/**
 * A servo seen from above: the case, the boss round the output shaft, the
 * marks at every 45° of its travel, and the three wires coming out of the
 * end. The horn is drawn at rest, at 90°, with `horn` — and left off while a
 * run is drawing it where the run has it, on the live layer.
 */
function servoSymbol(horn: boolean): SymbolGeometry {
	const marks = [0, 45, 90, 135, 180].map((angle) => {
		const u = servoDirection(angle);
		const from = { x: SERVO_SHAFT.x + u.x * SERVO_SCALE.inner, y: SERVO_SHAFT.y + u.y * SERVO_SCALE.inner };
		const to = { x: SERVO_SHAFT.x + u.x * SERVO_SCALE.outer, y: SERVO_SHAFT.y + u.y * SERVO_SCALE.outer };
		return path(`M${from.x.toFixed(2)} ${from.y.toFixed(2)} L${to.x.toFixed(2)} ${to.y.toFixed(2)}`);
	});
	return {
		shapes: [
			rectShape(SERVO_BODY),
			{ kind: 'circle', cx: SERVO_SHAFT.x, cy: SERVO_SHAFT.y, r: SERVO_BOSS },
			...marks,
			...SERVO_LEGS.map((_, i) => path(`M${SERVO_LEG_X} ${servoLegY(i)} H${SERVO_BODY.x}`)),
			...(horn ? [path(hornPath(SERVO_START_ANGLE), true)] : [])
		],
		labels: staggered(
			SERVO_LEGS.map((leg, i) => ({
				x: SERVO_BODY.x + 4,
				y: servoLegY(i) + 0.5,
				text: leg,
				size: 6.5,
				anchor: 'start' as const,
				fine: true
			})),
			7
		)
	};
}

/**
 * The coil on the left, the changeover on the right, and the dashed line that
 * says the one works the other. `closed` is the coil pulled in, blade on NO:
 * the drawing passes that in during a run, the same way it moves a switch.
 * The contacts are named, since nothing else on the symbol says which of the
 * three is which.
 */
/** The relay module: its board, the coil its driver works, and the changeover at its terminal. */
function relayModuleSymbol(start: string): SymbolGeometry {
	return {
		shapes: [
			{ kind: 'rect', x: -30, y: -30, w: 60, h: 60 },
			path('M-40 -20 H-30 M-40 0 H-30 M-40 20 H-30 M30 -20 H40 M30 0 H40 M30 20 H40'),
			{ kind: 'rect', x: -13, y: -10, w: 8, h: 20 },
			path('M-2 0 H1 M4 0 H7'),
			path(`M30 -20 H6 V-10 M30 20 H6 V10 M30 0 H14 L7 ${start === 'closed' ? -8 : 8}`),
			{ kind: 'circle', cx: 6, cy: -9, r: 1.5 },
			{ kind: 'circle', cx: 6, cy: 9, r: 1.5 }
		],
		labels: [
			...(['VCC', 'IN', 'GND'] as const).map((text, i) => ({ x: -27, y: -20 + 20 * i + 2.5, text, anchor: 'start' as const, size: 7, fine: true })),
			// Each clear of its lead, and COM of the arm on either side.
			...(['NO', 'COM', 'NC'] as const).map((text, i) => ({ x: 28.5, y: [-23, -3.5, 25][i], text, anchor: 'end' as const, size: 7, fine: true }))
		]
	};
}

/** What a sensor's board senses, as short as its box takes. */
const SENSOR_WORDS: Record<ComparatorSensor['head'], string> = { gas: 'GAS', soil: 'SOIL', rain: 'RAIN', flame: 'FLAME', sound: 'SOUND', hall: 'HALL', reed: 'REED', line: 'LINE', obstacle: 'OBST', vibration: 'VIB' };

function comparatorSensorSymbol({ head, legs, output }: ComparatorSensor): SymbolGeometry {
	return sensorBoxSymbol({ word: SENSOR_WORDS[head], output, ao: legs.includes('AO'), comparator: true, lights: [-5, 5] });
}

/** A sensor's board: its comparator if it has one, what it senses and its LEDs. The word is all that tells one icon from the next. */
function sensorBoxSymbol({ word, output, ao, comparator, lights }: { word: string; output: string; ao: boolean; comparator: boolean; lights: readonly number[] }): SymbolGeometry {
	const box: Shape = { kind: 'rect', x: -30, y: -30, w: 60, h: 60 };
	const leads = path(`M-40 -20 H-30 M-40 20 H-30 M30 -20 H40${ao ? ' M30 20 H40' : ''}`);
	return {
		icon: { shapes: [box, leads], labels: [{ x: 0, y: 5, text: word, anchor: 'middle', size: 14 }] },
		shapes: [
			box,
			leads,
			...(comparator ? [path('M-5 -27 L6 -21.5 L-5 -16 Z')] : []),
			...lights.map((cx): Shape => ({ kind: 'circle', cx, cy: 22, r: 3 }))
		],
		labels: [
			{ x: -27, y: -17.5, text: 'VCC', anchor: 'start', size: 7, fine: true },
			{ x: -27, y: 22.5, text: 'GND', anchor: 'start', size: 7, fine: true },
			{ x: 27, y: -17.5, text: output, anchor: 'end', size: 7, fine: true },
			...(ao ? [{ x: 27, y: 22.5, text: 'AO', anchor: 'end' as const, size: 7, fine: true }] : []),
			// In the middle, where however the part is turned it stays.
			{ x: 0, y: 3, text: word, anchor: 'middle', size: 9, fine: true }
		]
	};
}

function relaySymbol(start: string): SymbolGeometry {
	const pulled = start === 'closed';
	return {
		shapes: [
			path('M-20 -30 V-12 M-20 12 V30'),
			{ kind: 'rect', x: -28, y: -12, w: 16, h: 24 },
			path('M-12 0 H-8 M-4 0 H0 M4 0 H8 M12 0 H16'),
			path('M40 0 H32 M10 -30 V-12 M10 30 V12'),
			{ kind: 'circle', cx: 30, cy: 0, r: 2 },
			{ kind: 'circle', cx: 10, cy: -10, r: 2 },
			{ kind: 'circle', cx: 10, cy: 10, r: 2 },
			path(pulled ? 'M29 -1 L12 -9' : 'M29 1 L12 9')
		],
		labels: [
			{ x: 14, y: -22, text: 'NO', anchor: 'start', size: 8, fine: true },
			{ x: 14, y: 22, text: 'NC', anchor: 'start', size: 8, fine: true },
			{ x: 36, y: -8, text: 'COM', anchor: 'middle', size: 8, fine: true }
		]
	};
}

/** What the palette draws for a part, without the print too fine to read there. */
export function symbolIcon(
	kind: string,
	params: Record<string, unknown> = {}
): { shapes: Shape[]; labels: SymbolLabel[] } {
	const geometry = symbolGeometry(kind, params);
	if (geometry.icon) return geometry.icon;
	return { shapes: geometry.shapes, labels: geometry.labels.filter((label) => !label.fine) };
}

/**
 * The part of the plane an icon shows: the symbol's own box, centred, in a frame
 * of one size for every part that fits it, so a ground is not blown up to the
 * size of a transformer. A bigger part gets a bigger frame.
 *
 * Centred on even units and set back by one, which in the palette puts the
 * lines of the ten-unit grid on the middle of a pixel instead of between two.
 */
export function iconFrame(
	kind: string,
	params: Record<string, unknown> = {}
): { x: number; y: number; w: number; h: number } {
	const own = symbolGeometry(kind, params).icon !== undefined;
	const box = own ? { x: 0, y: 0, w: 0, h: 0 } : definitionOf(kind).box;
	const w = Math.max(ICON_FRAME.w, box.w + 8);
	const h = Math.max(ICON_FRAME.h, box.h + 8);
	const even = (n: number) => 2 * Math.round(n / 2);
	return { x: even(box.x + box.w / 2) - w / 2 - 1, y: even(box.y + box.h / 2) - h / 2 - 1, w, h };
}

/**
 * An imported subcircuit: a box with its terminals named on the inside.
 *
 * Drawn from the part's own pin list rather than from a stored drawing, so a
 * five-terminal op-amp and a two-terminal filter are one piece of code. The
 * names matter more here than on any other symbol — a `.subckt` numbers its
 * terminals `1 2 3` and nothing but their position says which is the output.
 */
function block(kind: string, named = false): SymbolGeometry {
	const def = definitionOf(kind);
	const { x, y, w, h } = def.box;
	const bodyX = x + LEAD;
	const bodyW = w - LEAD * 2;

	const shapes: Shape[] = [{ kind: 'rect', x: bodyX, y, w: bodyW, h }];
	const labels: SymbolLabel[] = [];
	for (const pin of def.pins) {
		const onLeft = pin.x < 0;
		shapes.push(path(`M${pin.x} ${pin.y} H${onLeft ? bodyX : bodyX + bodyW}`));
		labels.push({
			x: (onLeft ? bodyX : bodyX + bodyW) + (onLeft ? 5 : -5),
			y: pin.y,
			text: clippedName(pin.name, BLOCK_PORT_WIDTH),
			anchor: onLeft ? 'start' : 'end',
			size: 8,
			fine: true
		});
	}
	// A boxed-up circuit is known by the name it was given, which is the one
	// thing that says what is inside. Along the bottom edge, under the ports,
	// on as many lines as the box made room for.
	if (named) {
		const lines = blockNameLines(def.label);
		lines.forEach((text, i) => {
			const baseline = y + h - 7 - (lines.length - 1 - i) * BLOCK_NAME_LINE;
			// Stacked about the middle of the body on a box turned on its side.
			const middle = y + h / 2 + (i - (lines.length - 1) / 2) * BLOCK_NAME_LINE;
			labels.push({
				x: 0,
				y: baseline,
				text,
				size: 9,
				anchor: 'middle',
				fine: true,
				onSide: { x: 0, y: middle }
			});
		});
	}
	return { shapes, labels };
}

/**
 * A block's terminal, from the inside: a flag pointing the way the signal
 * goes, with its pin at the tip for an input and at the tail for an output,
 * so both read left to right. The name is drawn by the canvas, since a
 * symbol does not know which instance it is.
 */
function portSymbol(flow: string): SymbolGeometry {
	const out = flow === 'out';
	return {
		shapes: [path(out ? 'M0 -8 H34 L40 0 L34 8 H0 Z' : 'M-40 -8 H-6 L0 0 L-6 8 H-40 Z')],
		labels: []
	};
}

/**
 * A tag on a stalk, the name written in it: square-ended, so it is not taken
 * for a port's arrow. `across` for a label turned upright (`LABEL_TAG`).
 */
function labelSymbol(across: boolean): SymbolGeometry {
	const tag = across ? LABEL_TAG.across : LABEL_TAG.along;
	return {
		shapes: [path(`M0 0 H${tag.stalk}`), { kind: 'rect', ...tag.box }],
		labels: [],
		// A tag with nothing written in it is only a box.
		icon: {
			shapes: [path('M-36 0 H-26'), { kind: 'rect', x: -26, y: -12, w: 60, h: 24 }],
			labels: [{ x: 4, y: 1, text: 'NET', size: 18 }]
		}
	};
}

/** SVG `d` for a shape, so the palette can render one element per shape. */
export function shapeToPathData(shape: Shape, rotation: Rotation = 0, mirrored = false): string {
	switch (shape.kind) {
		case 'path':
			return shape.d;
		case 'bar': {
			// Mirrored here, so that the part's own flip undoes it.
			const side = mirrored ? -1 : 1;
			return `M${fix(side * shape.x1)} ${fix(shape.y1)} L${fix(side * shape.x2)} ${fix(shape.y2)}`;
		}
		case 'sign': {
			// The bar that has to come out horizontal on the page, in the part's
			// own frame: the part's placement undone. The placement is the flip and
			// then the turn, so undoing it is the turn back and then the flip again.
			const back = ((360 - rotation) % 360) as Rotation;
			const inFrame = (x: number, y: number) => {
				const turned = rotatePoint(x, y, back);
				return mirrored ? { x: -turned.x, y: turned.y } : turned;
			};
			const along = inFrame(shape.r, 0);
			const across = inFrame(0, shape.r);
			const bar = (u: { x: number; y: number }) =>
				`M${fix(shape.x - u.x)} ${fix(shape.y - u.y)} L${fix(shape.x + u.x)} ${fix(shape.y + u.y)}`;
			return shape.plus ? `${bar(along)} ${bar(across)}` : bar(along);
		}
		case 'rect':
			return `M${shape.x} ${shape.y} h${shape.w} v${shape.h} h${-shape.w} Z`;
		case 'circle': {
			const { cx, cy, r } = shape;
			return `M${cx - r} ${cy} a${r} ${r} 0 1 0 ${r * 2} 0 a${r} ${r} 0 1 0 ${-r * 2} 0`;
		}
	}
}

/** Path numbers without the floating-point dust a negated zero leaves. */
function fix(n: number): string {
	return String(Math.round(n * 1000) / 1000 + 0);
}

/** Whether any part of a symbol is drawn differently depending on its turn. */
export function turnsApart(geometry: SymbolGeometry): boolean {
	return geometry.shapes.some((shape) => shape.kind === 'sign' || shape.kind === 'bar');
}
