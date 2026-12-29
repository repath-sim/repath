/**
 * The modules that lie beside a breadboard and join it by jumpers: a servo,
 * an LCD, a motor, a relay.
 *
 * Each has the shape a circuit board has (`BoardShape`), so both views draw
 * it and plug jumpers into it as they do an Uno. Sizes are the real ones, in
 * table units, where a pitch is 2.54 mm; the schematic's symbols are smaller,
 * and are put on the module at `face`. The sockets are on the edge nearest
 * the board, a pitch apart, whatever edge the real header is on.
 *
 * No import of the drawing: the compiler's code reads this too.
 */

import type { Vec2 } from '../canvas/geometry';
import type { BoardShape } from '../schematic/chips';
import { chipOf, numberedTransistor, type Instance } from '../schematic/model';
import { BRIDGE_KIND, FLAT_BRIDGE } from '../schematic/bridge';
import { BUZZER_KIND, isActiveBuzzer } from '../schematic/buzzer';
import { DHT_KIND, DHT_LEGS, dhtSlots } from '../schematic/dht22';
import {
	GENERATOR_KIND,
	GENERATOR_SCREEN,
	COUNTER_KIND,
	COUNTER_LEGS,
	COUNTER_SCREEN,
	WATTMETER_KIND,
	WATTMETER_LEGS,
	WATTMETER_SCREEN,
	METER_KIND,
	METER_LEGS,
	METER_MODES,
	METER_SCREEN,
	POST_INK,
	SUPPLY_AMPS,
	SUPPLY_KIND,
	SUPPLY_LEGS,
	SUPPLY_SCREEN,
	SUPPLY_VOLTS,
	meterMode,
	supplyChannels,
	supplySettings,
	type MeterMode,
	PATTERN_KIND,
	TRACER_KIND,
	TRACER_LEGS,
	PATTERN_LEGS
} from '../schematic/instruments';
import {
	ENCODER_KIND,
	ENCODER_LEGS,
	JOYSTICK_KIND,
	JOYSTICK_LEGS,
	KEY_SIDE,
	KEYPAD_KEYS,
	KEYPAD_KIND,
	KEYPAD_LEGS,
	keyMiddle,
	MOTION_KIND,
	MOTION_LEGS,
	MOTION_LENS
} from '../schematic/hands';
import { LCD_KIND, LCD2004_KIND, LCD_LEGS, LCD_PARALLEL_KIND, LCD_PARALLEL_LEGS, LCD2004_PARALLEL_KIND, LCDS } from '../schematic/lcd';
import { I2C_MASTER_KIND, I2C_MASTER_LEGS, MASTER_LIGHT, SPI_MASTER_KIND, SPI_MASTER_LEGS } from '../schematic/adapter';
import { MATRIX_FACE, MATRIX_KIND, MATRIX_LEGS } from '../schematic/max7219';
import { MOTOR_KIND } from '../schematic/motor';
import { OLED_GLASS, OLED_KIND, OLED_LEGS } from '../schematic/oled';
import { SERVO_BODY, SERVO_BOSS, SERVO_KIND, SERVO_LEGS, SERVO_SHAFT } from '../schematic/servo';
import { ULTRASONIC_KIND, ULTRASONIC_LEGS } from '../schematic/ultrasonic';
import { PIXELS_KIND, pixelCount, pixelShape, ringSpots, type PixelShape } from '../schematic/ws2812';
import { RELAY_MODULE_KIND } from '../schematic/relay-module';
import { DIP_KIND, dipCount } from '../schematic/dip-switch';
import { PITCH } from './board';
import { gateLook } from './carriers';
import { LCD_SIZES, dht11Module, lcdModule, matrix1088Module, relayModule } from './kits';
import { LEDMATRIX_KIND } from '../schematic/led-matrix';

export interface Module extends BoardShape {
	/** Where the symbol's origin is on the module, and how much larger the module is: what a run shows is drawn there. */
	face?: { x: number; y: number; scale: number };
	/** Where each of its addressable LEDs is, the first one first, and how far it is turned clockwise. */
	pixels?: ReadonlyArray<{ x: number; y: number; turn: number }>;
	/**
	 * It has a case of its own and 4 mm jacks, in place of a circuit board and a
	 * header: how high over the table its printed face is, and the mouths of its jacks.
	 */
	casing?: { face: number; sockets: number };
	/** Of a counter or a wattmeter: the outlines its case in 3D is raised from. */
	bench?: { case: ReturnType<typeof roundRect>; front: ReturnType<typeof roundRect>; bezel: ReturnType<typeof roundRect> };
	/** A dial that its settings turn: its middle, its grip as it is drawn pointing up, and how far it is turned, clockwise in degrees. */
	dial?: { x: number; y: number; grip: string; turn: (params: Instance['params']) => number };
	/** The same for each knob of an instrument with several. */
	knobs?: ReadonlyArray<NonNullable<Module['dial']>>;
	/** Keys that are lit or not by its settings. */
	keys?: ReadonlyArray<{ x: number; y: number; w: number; h: number; on: (params: Instance['params']) => boolean }>;
	/** Binding posts, each in its colour in both views. */
	posts?: ReadonlyArray<{ x: number; y: number; r: number; colour: string }>;
	/** What of the table it covers, when that is not the rectangle round it: its shadow is under these. */
	covers?: readonly Rectangle[];
	/** What is printed on it in a colour of its own, in 3D: under the rest of the print. */
	tints?: ReadonlyArray<{ path: string; colour: string }>;
	/** The colour of its circuit board, of its plug, or of its face, in 3D. */
	colour: string;
	/** What is printed on it in 3D, where the white of silkscreen would not show. */
	ink?: string;
	/**
	 * The names of its pins are nearly as large as a pitch in the flat view, to be
	 * read at the zoom a whole breadboard is seen at: turned a quarter over a row.
	 */
	largeNames?: boolean;
	/** Pins in a screw terminal: no header is over these. */
	bare?: readonly string[];
	/** Where its print is on top of what stands on it, and how high that is over the circuit board. */
	tops?: ReadonlyArray<{ rect: Rectangle; height: number }>;
}

/** A millimetre on the table. */
const MM = PITCH / 2.54;

/** Sockets in a row along the bottom, a pitch apart, about the middle and level with the board's columns. */
const row = (names: readonly string[], y: number) =>
	Object.fromEntries(names.map((name, i) => [name, { x: (i - Math.floor(names.length / 2)) * PITCH, y }]));

const box = (x: number, y: number, w: number, h: number) => `M${x} ${y} H${x + w} V${y + h} H${x} Z`;
/** A wire of a module's own as it is seen from above: where it starts, the two places it is pulled to, and where it ends. */
export type Cable = ReadonlyArray<readonly [number, number]>;
const curve = ([a, b, c, d]: Cable) => `M${a} C${b} ${c} ${d}`;
const circle = (x: number, y: number, r: number) => `M${x - r} ${y} A${r} ${r} 0 0 0 ${x + r} ${y} A${r} ${r} 0 0 0 ${x - r} ${y}`;

type Rectangle = { x: number; y: number; w: number; h: number };

/** A rectangle of the symbol, where it is on the module. */
export function onFace(face: NonNullable<Module['face']>, r: Rectangle): Rectangle {
	return { x: face.x + r.x * face.scale, y: face.y + r.y * face.scale, w: r.w * face.scale, h: r.h * face.scale };
}
const boxOf = (r: Rectangle) => box(r.x, r.y, r.w, r.h);

/** A 16×2 module, 80 mm by 36 mm, with the glass a little above the middle. */
const LCD_FACE = { x: -13, y: -10, scale: 3.3 };
const LCD: Module = {
	pins: row(LCD_LEGS, 120),
	lead: 0,
	silkscreen: Object.fromEntries(LCD_LEGS.map((leg) => [leg, leg])),
	body: { x: -310, y: -140, w: 620, h: 280 },
	lights: [],
	face: LCD_FACE,
	colour: '#1f7a4a',
	art: {
		strokes: [
			box(-310, -140, 620, 280),
			boxOf(onFace(LCD_FACE, LCDS[LCD_KIND].bezel)),
			boxOf(onFace(LCD_FACE, LCDS[LCD_KIND].glass)),
			...[-1, 1].flatMap((side) => [circle(side * 294, -124, 11), circle(side * 294, 124, 11)])
		],
		fills: [],
		print: []
	}
};

/**
 * The I²C and SPI masters: a closed USB adapter, 25 mm by 39 mm, no maker's
 * design. A light case round a dark plate, as the signal generator, with a USB-C
 * socket at the end away from the reader and the header sunk in the other. It is
 * half a pitch to the left, as its header is.
 */
export const MASTER_CASE = {
	middle: -PITCH / 2,
	body: { x: -100 - PITCH / 2, y: -152, w: 200, h: 304 },
	round: 14,
	plate: { x: -86 - PITCH / 2, y: -138, w: 172, h: 264 },
	/** The header's row. The case is as high as it is. */
	header: 140,
	height: 8.5 * MM,
	/** How far the socket is out of the case; a USB-C one is 8.94 mm by 3.2 mm. */
	usb: { w: 8.94 * MM, h: 3.2 * MM, out: 1.4 * MM, from: 2.4 * MM }
};
/** The pattern generator: the masters' adapter, wider by the header ten lines take. */
export const PATTERN_CASE = {
	...MASTER_CASE,
	// Eleven pins, so it is not half a pitch over as the masters are.
	middle: 0,
	body: { x: -130, y: -152, w: 260, h: 304 },
	plate: { x: -116, y: -138, w: 232, h: 264 }
};
/** The curve tracer: the same adapter, its three leads on a header. */
export const TRACER_CASE = {
	...MASTER_CASE,
	// Three pins, so it is not half a pitch over either.
	middle: 0,
	body: { x: -100, y: -152, w: 200, h: 304 },
	plate: { x: -86, y: -138, w: 172, h: 264 }
};
const master = (name: string, legs: readonly string[], shape = MASTER_CASE): Module => {
	const { middle, body, round, plate, header, height, usb } = shape;
	return {
		pins: row(legs, header),
		lead: 0,
		silkscreen: Object.fromEntries(legs.map((leg) => [leg, leg])),
		inset: 20,
		// Small enough for MOSI beside MISO.
		printSize: 6,
		body,
		lights: shape === MASTER_CASE ? [{ name: MASTER_LIGHT, x: middle - 8, y: -46, colour: 'green' }] : [],
		colour: '#262b33',
		tops: [{ rect: plate, height }],
		art: {
			strokes: [closed(roundRect(body, round)), boxOf(plate), box(middle - usb.w / 2, body.y - usb.out, usb.w, usb.out)],
			fills: [],
			print: [
				{ x: middle, y: body.y + 30, text: 'USB', size: 11 },
				{ x: middle, y: 0, text: name, size: 22 }
			]
		}
	};
};

/** The MAX7219 module, 32 mm by 50 mm: the matrix over the chip, the way in at the bottom and the way out at the top. */
const MATRIX_FACE_AT = { x: 0, y: -30, scale: 2.9 };
const MATRIX: Module = {
	pins: { ...row(MATRIX_LEGS, 180), DOUT: { x: 0, y: -180 } },
	lead: 0,
	silkscreen: Object.fromEntries([...MATRIX_LEGS, 'DOUT'].map((leg) => [leg, leg])),
	body: { x: -130, y: -200, w: 260, h: 400 },
	lights: [],
	face: MATRIX_FACE_AT,
	colour: '#2b3a67',
	art: {
		strokes: [box(-130, -200, 260, 400), boxOf(onFace(MATRIX_FACE_AT, MATRIX_FACE)), box(-116, 104, 232, 44)],
		fills: [],
		print: [{ x: 0, y: 126, text: 'MAX7219', size: 11 }]
	}
};

/**
 * A 0.96 inch OLED module, 27.3 mm by 27.8 mm, with the panel's 26.7 mm by 19.3 mm
 * of glass on it. The dots are 21.7 mm across, which sets the scale.
 */
const OLED_FACE = { x: -10, y: -42, scale: 1.337 };
export const OLED_PANEL = { x: -115, y: -101, w: 210, h: 152 };
const OLED_BOARD_AT = { x: -117.5, y: -109.5, w: 215, h: 219 };
const OLED: Module = {
	pins: row(OLED_LEGS, 94),
	lead: 0,
	silkscreen: Object.fromEntries(OLED_LEGS.map((leg) => [leg, leg])),
	body: OLED_BOARD_AT,
	lights: [],
	face: OLED_FACE,
	colour: '#1d3f86',
	art: {
		strokes: [boxOf(OLED_BOARD_AT), boxOf(OLED_PANEL), boxOf(onFace(OLED_FACE, OLED_GLASS))],
		fills: [],
		print: []
	}
};

/** An SG90, 23 mm by 12 mm with an ear at each end, and its cable down to a plug. */
const SERVO_FACE = { x: -15, y: -20, scale: 2.25 };
const SERVO_CASE = onFace(SERVO_FACE, SERVO_BODY);
const EAR = 36;
const PLUG = { x: -1.6 * PITCH, y: 92, w: 3.2 * PITCH, h: 44 };
/** Brown, red and orange, from the plug to the side of the case. */
export const SERVO_CABLE: readonly Cable[] = SERVO_LEGS.map((_, i) => {
	const [x, out] = [(i - 1) * PITCH, ((i - 1) * PITCH) / 2 - 60];
	return [
		[x, PLUG.y],
		[x, 60],
		[out, 70],
		[out, SERVO_CASE.y + SERVO_CASE.h]
	];
});
const SERVO: Module = {
	pins: row(SERVO_LEGS, 120),
	lead: 0,
	silkscreen: Object.fromEntries(SERVO_LEGS.map((leg) => [leg, leg])),
	body: {
		x: SERVO_CASE.x - EAR,
		y: SERVO_CASE.y - 40,
		w: SERVO_CASE.w + 2 * EAR,
		h: PLUG.y + PLUG.h - (SERVO_CASE.y - 40)
	},
	lights: [],
	face: SERVO_FACE,
	colour: '#26282c',
	art: {
		// The plug first: it is what the sockets are in.
		strokes: [
			boxOf(PLUG),
			boxOf(SERVO_CASE),
			boxOf({ x: SERVO_CASE.x - EAR, y: SERVO_CASE.y + 6, w: EAR, h: SERVO_CASE.h - 12 }),
			boxOf({ x: SERVO_CASE.x + SERVO_CASE.w, y: SERVO_CASE.y + 6, w: EAR, h: SERVO_CASE.h - 12 }),
			circle(SERVO_FACE.x + SERVO_SHAFT.x * SERVO_FACE.scale, SERVO_FACE.y, SERVO_BOSS * SERVO_FACE.scale),
			...SERVO_CABLE.map(curve)
		],
		fills: [],
		print: []
	}
};

/** An HC-SR04, 45 mm by 20 mm, face up. Nothing on it changes in a run. */
const CAN = { x: 102, y: -12, r: 63 };
const ULTRASONIC: Module = {
	pins: row(ULTRASONIC_LEGS, 66),
	lead: 0,
	silkscreen: Object.fromEntries(ULTRASONIC_LEGS.map((leg) => [leg, leg])),
	body: { x: -177, y: -79, w: 354, h: 158 },
	lights: [],
	colour: '#1f4f9a',
	art: {
		strokes: [
			box(-177, -79, 354, 158),
			...[-1, 1].flatMap((side) => [circle(side * CAN.x, CAN.y, CAN.r), circle(side * CAN.x, CAN.y, CAN.r - 14)])
		],
		fills: [],
		print: [
			{ x: -CAN.x, y: CAN.y, text: 'T', size: 14 },
			{ x: CAN.x, y: CAN.y, text: 'R', size: 14 },
			{ x: 0, y: -62, text: 'HC-SR04', size: 10 }
		]
	}
};

/**
 * A DHT22 on its board, face up. The sizes are estimates: a case of 15 mm by 25 mm,
 * and a board of 20 mm by 38 mm, as they differ from shop to shop.
 */
export const DHT_CASE_AT = { x: -59, y: -138, w: 118, h: 197 };
const DHT_BOARD_AT = { x: -79, y: -150, w: 158, h: 300 };
const DHT: Module = {
	pins: row(DHT_LEGS, 128),
	lead: 0,
	silkscreen: Object.fromEntries(DHT_LEGS.map((leg) => [leg, leg])),
	body: DHT_BOARD_AT,
	lights: [],
	colour: '#1f4f9a',
	art: {
		strokes: [boxOf(DHT_BOARD_AT), boxOf(DHT_CASE_AT), ...dhtSlots(DHT_CASE_AT).map(boxOf)],
		fills: [],
		print: [{ x: 0, y: 76, text: 'DHT22', size: 11 }]
	}
};

/**
 * A membrane keypad, 69 mm by 76 mm, the way Parallax's 27899 is, with its
 * ribbon down to a plug. The ribbon is under half of its length: the rest is folded away.
 */
const KEYPAD_FACE = { x: -10, y: 67, scale: 3.5 };
const KEYPAD_PANEL = { x: -282, y: -358, w: 544, h: 598 };
const KEYPAD_RIBBON = { x: -88, w: 156, y: 240, h: 330 };
const KEYPAD_PLUG = { x: -92, y: 570, w: 164, h: 44 };
const keyBox = (key: string): Rectangle => {
	const { x, y } = keyMiddle(key);
	return onFace(KEYPAD_FACE, { x: x - KEY_SIDE / 2, y: y - KEY_SIDE / 2, w: KEY_SIDE, h: KEY_SIDE });
};
const KEYPAD: Module = {
	pins: row(KEYPAD_LEGS, 592),
	lead: 0,
	silkscreen: Object.fromEntries(KEYPAD_LEGS.map((leg) => [leg, leg])),
	body: { ...KEYPAD_PANEL, h: KEYPAD_PLUG.y + KEYPAD_PLUG.h - KEYPAD_PANEL.y },
	lights: [],
	face: KEYPAD_FACE,
	covers: [KEYPAD_PANEL, { ...KEYPAD_PLUG, y: KEYPAD_RIBBON.y, h: KEYPAD_RIBBON.h + KEYPAD_PLUG.h }],
	colour: '#1b1f26',
	tints: [
		{ path: box(KEYPAD_RIBBON.x, KEYPAD_RIBBON.y, KEYPAD_RIBBON.w, KEYPAD_RIBBON.h), colour: '#5b626d' },
		...KEYPAD_KEYS.map((key) => ({ path: boxOf(keyBox(key)), colour: /\d/.test(key) ? '#2459a8' : '#b3302a' }))
	],
	art: {
		strokes: [
			`M${KEYPAD_PANEL.x} ${KEYPAD_PANEL.y} H${KEYPAD_PANEL.x + KEYPAD_PANEL.w} V${KEYPAD_RIBBON.y} H${KEYPAD_RIBBON.x + KEYPAD_RIBBON.w} V${KEYPAD_PLUG.y} H${KEYPAD_PLUG.x + KEYPAD_PLUG.w} V${KEYPAD_PLUG.y + KEYPAD_PLUG.h} H${KEYPAD_PLUG.x} V${KEYPAD_PLUG.y} H${KEYPAD_RIBBON.x} V${KEYPAD_RIBBON.y} H${KEYPAD_PANEL.x} Z`,
			`M${KEYPAD_RIBBON.x} ${KEYPAD_RIBBON.y} h${KEYPAD_RIBBON.w} M${KEYPAD_PLUG.x} ${KEYPAD_PLUG.y} h${KEYPAD_PLUG.w}`,
			...KEYPAD_LEGS.map((_, i) => `M${(i - 4) * PITCH} ${KEYPAD_RIBBON.y} v${KEYPAD_RIBBON.h - 24}`),
			...KEYPAD_KEYS.map((key) => boxOf(keyBox(key)))
		],
		fills: [],
		print: [
			...KEYPAD_KEYS.map((key) => {
				const { x, y, w, h } = keyBox(key);
				return { x: x + w / 2, y: y + h / 2, text: key, size: 46 };
			})
		]
	}
};

/** A KY-023, 26 mm by 34 mm: the stick over the header. */
const JOYSTICK_FACE = { x: 0, y: 22, scale: 2.8 };
const JOYSTICK_BOARD = { x: -102.5, y: -142, w: 205, h: 268 };
/** The housing of its stick, 16 mm square, and the two tracks at its sides. */
export const JOYSTICK_CASE = { x: -63, y: -103, w: 126, h: 126 };
export const JOYSTICK_TRACKS = [
	{ x: -87, y: -83, w: 24, h: 86 },
	{ x: -43, y: -127, w: 86, h: 24 }
] as const;
const JOYSTICK: Module = {
	pins: row(JOYSTICK_LEGS, 108),
	lead: 0,
	silkscreen: Object.fromEntries(JOYSTICK_LEGS.map((leg) => [leg, leg])),
	body: JOYSTICK_BOARD,
	lights: [],
	face: JOYSTICK_FACE,
	colour: '#23262d',
	art: {
		strokes: [
			boxOf(JOYSTICK_BOARD),
			boxOf(JOYSTICK_CASE),
			// Its two tracks, on two of its sides.
			boxOf(JOYSTICK_TRACKS[0]),
			boxOf(JOYSTICK_TRACKS[1]),
			...[-88, 88].flatMap((x) => [circle(x, -127, 10), circle(x, 110, 10)])
		],
		fills: [],
		print: []
	}
};

/** A KY-040, 19.5 mm by 26.5 mm: the encoder over the header, with a knob of 14 mm on its shaft. */
const ENCODER_FACE = { x: 0, y: 3, scale: 1.7 };
const ENCODER_BOARD = { x: -77, y: -115, w: 154, h: 209 };
/** The metal body of the encoder, 12 mm by 13.4 mm. */
export const ENCODER_CAN = { x: -47, y: -91, w: 94, h: 106 };
const ENCODER: Module = {
	pins: row(ENCODER_LEGS, 76),
	lead: 0,
	silkscreen: Object.fromEntries(ENCODER_LEGS.map((leg) => [leg, leg])),
	body: ENCODER_BOARD,
	lights: [],
	face: ENCODER_FACE,
	colour: '#23262d',
	art: {
		strokes: [
			boxOf(ENCODER_BOARD),
			boxOf(ENCODER_CAN),
			circle(-62, -101, 9),
			circle(62, -101, 9)
		],
		fills: [],
		print: []
	}
};

/** An HC-SR501, 32 mm across, its lens of 23 mm up. The real board is 24 mm the other way, and has its header on the back. */
const MOTION_FACE = { x: 0, y: 25, scale: 2.83 };
const MOTION_BOARD = { x: -126, y: -135, w: 252, h: 255 };
const MOTION: Module = {
	pins: row(MOTION_LEGS, 102),
	lead: 0,
	silkscreen: Object.fromEntries(MOTION_LEGS.map((leg) => [leg, leg])),
	body: MOTION_BOARD,
	lights: [],
	face: MOTION_FACE,
	colour: '#1f6b3f',
	art: {
		strokes: [
			boxOf(MOTION_BOARD),
			...[MOTION_LENS.r, 14].map((r) => circle(MOTION_FACE.x + MOTION_LENS.x * MOTION_FACE.scale, MOTION_FACE.y + MOTION_LENS.y * MOTION_FACE.scale, r * MOTION_FACE.scale)),
			circle(-109, 102, 11),
			circle(109, 102, 11)
		],
		fills: [],
		print: [{ x: 0, y: 66, text: 'HC-SR501', size: 11 }]
	}
};

/** A 130 motor, 27.5 mm by 20 mm lying down, its 2 mm shaft out to the left and its two leads in a plug. */
export const MOTOR_CASE = { x: -108, y: -165, w: 216, h: 130 };
const MOTOR_PLUG = { x: -34, y: 38, w: 48, h: 41 };
/** Red and black, from the plug to the side of the can near its back. */
export const MOTOR_LEADS: readonly Cable[] = [
	[
		[-PITCH, MOTOR_PLUG.y],
		[-PITCH, 4],
		[40, 14],
		[40, MOTOR_CASE.y + MOTOR_CASE.h]
	],
	[
		[0, MOTOR_PLUG.y],
		[0, 14],
		[70, 24],
		[70, MOTOR_CASE.y + MOTOR_CASE.h]
	]
];
const MOTOR: Module = {
	pins: row(['plus', 'minus'], 66),
	lead: 0,
	silkscreen: { plus: '+', minus: '−' },
	body: { x: MOTOR_CASE.x - 63, y: MOTOR_CASE.y, w: MOTOR_CASE.w + 63, h: MOTOR_PLUG.y + MOTOR_PLUG.h - MOTOR_CASE.y },
	lights: [],
	// Its speed is written on its case.
	face: { x: 0, y: MOTOR_CASE.y + 59, scale: 1.6 },
	colour: '#8d949e',
	art: {
		// The plug first: it is what the sockets are in.
		strokes: [boxOf(MOTOR_PLUG), boxOf(MOTOR_CASE), box(MOTOR_CASE.x - 63, MOTOR_CASE.y + 57, 63, 16), ...MOTOR_LEADS.map(curve)],
		fills: [],
		print: []
	}
};

/**
 * A bare relay, 19 mm by 15.5 mm, with its five pins in a row: the real ones
 * are on no lattice a breadboard has, so it is wired up from beside it. The
 * coil's two are A1 and A2, as IEC 60947 names them.
 */
const RELAY: Module = {
	// The coil over the rails and a transistor, the contact that closes over what it feeds.
	pins: row(['no', 'nc', 'com', 'a', 'b'], 48),
	lead: 0,
	silkscreen: { a: 'A1', b: 'A2', com: 'COM', no: 'NO', nc: 'NC' },
	body: { x: -75, y: -104, w: 150, h: 165 },
	lights: [],
	colour: '#2459a8',
	art: { strokes: [box(-75, -104, 150, 165)], fills: [], print: [{ x: 0, y: -38, text: 'RELAY', size: 11 }] }
};

/** A WS2812B is 5 mm square, with a round window. */
export const PIXEL = { side: 39, window: 15 };
const PIXEL_COLOUR = '#17191d';
const PIXEL_PINS = ['VCC', 'DIN', 'GND', 'DOUT'];

const square = ({ x, y, turn }: { x: number; y: number; turn: number }, side: number) => {
	const [c, s] = [(Math.cos(turn) * side) / 2, (Math.sin(turn) * side) / 2];
	const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => `${(x + i * c - j * s).toFixed(1)} ${(y + i * s + j * c).toFixed(1)}`);
	return `M${corners.join(' L')} Z`;
};

/**
 * Addressable LEDs. A strip has them 6.35 mm apart, as an eight-LED stick does.
 * A ring has them 7.7 mm apart round it, as the usual rings of 12, 16 and 24
 * do, and a tab for the header, which those do not have.
 */
function pixelModule(shape: PixelShape, count: number): Module {
	const row4 = { from: -2.6 * PITCH, to: 1.6 * PITCH };
	const middle = -PITCH / 2;
	const common = {
		lead: 0,
		silkscreen: Object.fromEntries(PIXEL_PINS.map((leg) => [leg, leg])),
		lights: [],
		colour: PIXEL_COLOUR
	};
	if (shape === 'strip') {
		const pitch = 2.5 * PITCH;
		const w = Math.max(count * pitch + 10, row4.to - row4.from);
		const body = { x: middle - w / 2, y: -56, w, h: 120 };
		const pixels = Array.from({ length: count }, (_, i) => ({ x: middle + (i - (count - 1) / 2) * pitch, y: -24, turn: 0 }));
		return {
			...common,
			pins: row(PIXEL_PINS, 48),
			body,
			pixels,
			art: { strokes: [boxOf(body), ...pixels.map((p) => square(p, PIXEL.side))], fills: [], print: [] }
		};
	}
	const radius = Math.max((count * 60.6) / (2 * Math.PI), 48);
	const [outer, inner] = [radius + 30, radius - 30];
	const pixels = ringSpots(count, radius).map((spot) => ({ ...spot, x: spot.x + middle }));
	const bottom = outer + 1.6 * PITCH;
	// Round from one side of the tab to the other, in chords too short to see.
	const half = (row4.to - row4.from) / 2;
	const open = Math.asin(half / outer);
	const steps = Math.max(24, Math.round(outer / 3));
	const round = Array.from({ length: steps + 1 }, (_, i) => {
		const angle = Math.PI / 2 + open + (i / steps) * 2 * (Math.PI - open);
		return `${(middle + outer * Math.cos(angle)).toFixed(1)} ${(outer * Math.sin(angle)).toFixed(1)}`;
	});
	return {
		...common,
		pins: row(PIXEL_PINS, bottom - 0.8 * PITCH),
		body: { x: middle - outer, y: -outer, w: 2 * outer, h: outer + bottom },
		pixels,
		art: {
			strokes: [
				`M${round.join(' L')} L${middle + half} ${bottom} L${middle - half} ${bottom} Z`,
				// A hole too small for the LEDs to stand round is left out.
				...(inner > 20 ? [circle(middle, 0, inner)] : []),
				...pixels.map((p) => square(p, PIXEL.side))
			],
			fills: [],
			print: []
		}
	};
}

/** A rectangle with round corners, as its corners' points. */
export function roundRect({ x, y, w, h }: Rectangle, r: number): Vec2[] {
	const STEPS = 6;
	return [
		[x + r, y + r, 180],
		[x + w - r, y + r, 270],
		[x + w - r, y + h - r, 0],
		[x + r, y + h - r, 90]
	].flatMap(([cx, cy, from]) =>
		Array.from({ length: STEPS + 1 }, (_, i) => {
			const angle = ((from + (i * 90) / STEPS) * Math.PI) / 180;
			return { x: Math.round((cx + r * Math.cos(angle)) * 10) / 10, y: Math.round((cy + r * Math.sin(angle)) * 10) / 10 };
		})
	);
}
const closed = (points: readonly Vec2[]) => `M${points.map((p) => `${p.x} ${p.y}`).join(' L')} Z`;
/** A rectangle with every side so far out. */
export const grown = ({ x, y, w, h }: Rectangle, by: number): Rectangle => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });

/** A 4 mm jack in its collar, from the middle of it. */
export const JACK = { radius: 5.2 * MM, well: 3.9 * MM };

/**
 * A handheld multimeter lying face up, 70 mm by 126 mm, its jacks on the edge
 * nearest the board: a holster round a dark face. The jacks are 19 mm apart,
 * as they are on every meter.
 */
const METER_FACE = { x: 0, y: -110, scale: 6 };
const METER_BODY_AT = { x: -276, y: -496, w: 552, h: 992 };
export const METER_HOLSTER = roundRect(METER_BODY_AT, 72);
export const METER_FRONT = roundRect(grown(METER_BODY_AT, -36), 46);
export const METER_BEZEL = roundRect(grown(onFace(METER_FACE, METER_SCREEN), 14), 16);
const JACKS_AT = 400;

/** The dial, and the grip across it, which points up the face until it is turned. */
export const METER_DIAL = { x: 0, y: 80, r: 120 };
export const METER_GRIP: readonly Vec2[] = [
	{ x: -20, y: 106 },
	{ x: 20, y: 106 },
	{ x: 28, y: 92 },
	{ x: 28, y: -76 },
	{ x: 0, y: -112 },
	{ x: -28, y: -76 },
	{ x: -28, y: 92 }
];
/** How far the dial is turned for a function, clockwise in degrees: the six of them round its upper side. */
export const dialTurn = (mode: MeterMode) => -125 + 50 * METER_MODES.findIndex(({ value }) => value === mode);
/** A place so far from the dial's middle, where it points for a function. */
const byDial = (mode: MeterMode, r: number): Vec2 => {
	const angle = (dialTurn(mode) * Math.PI) / 180;
	return { x: Math.round(METER_DIAL.x + r * Math.sin(angle)), y: Math.round(METER_DIAL.y - r * Math.cos(angle)) };
};
/** What is by each function: a letter, a mark that is drawn as no font has them all, or both. */
const FUNCTIONS: Readonly<Record<MeterMode, { text?: string; mark?: 'dc' | 'ac' | 'sound' }>> = {
	vdc: { text: 'V', mark: 'dc' },
	vac: { text: 'V', mark: 'ac' },
	adc: { text: 'A', mark: 'dc' },
	aac: { text: 'A', mark: 'ac' },
	ohm: { text: 'Ω' },
	cont: { mark: 'sound' }
};
const MARKS = {
	dc: ({ x, y }: Vec2) => `M${x + 2} ${y - 5} h22 M${x + 2} ${y + 5} h5 m3.5 0 h5 m3.5 0 h5`,
	ac: ({ x, y }: Vec2) => `M${x + 2} ${y} c5.5 -14 5.5 -14 11 0 s5.5 14 11 0`,
	sound: ({ x, y }: Vec2) => `M${x - 13} ${y} h1 M${x - 6} ${y - 6} q6 6 0 12 M${x + 2} ${y - 10} q10 10 0 20 M${x + 10} ${y - 14} q14 14 0 28`
};
const functionPlaces = METER_MODES.map(({ value }) => ({ ...FUNCTIONS[value], at: byDial(value, 200), tick: [byDial(value, 128), byDial(value, 148)] }));

const METER_MODULE: Module = {
	pins: Object.fromEntries(METER_LEGS.map((leg, i) => [leg, { x: (i - 1) * 150, y: JACKS_AT }])),
	lead: 0,
	silkscreen: { A: 'A', COM: 'COM', V: 'V Ω' },
	// Up the face with a line to each, where a plug in the jack does not hide it.
	inset: JACKS_AT - 262,
	printSize: 32,
	body: METER_BODY_AT,
	lights: [],
	face: METER_FACE,
	casing: { face: 24.5 * MM, sockets: 25.5 * MM },
	dial: { ...METER_DIAL, grip: `${closed(METER_GRIP)} M0 -94 V-24`, turn: (params) => dialTurn(meterMode(params.mode)) },
	colour: '#2b2e35',
	art: {
		strokes: [
			closed(METER_HOLSTER),
			closed(METER_FRONT),
			closed(METER_BEZEL),
			circle(METER_DIAL.x, METER_DIAL.y, METER_DIAL.r),
			...functionPlaces.map(({ tick: [a, b] }) => `M${a.x} ${a.y} L${b.x} ${b.y}`),
			...functionPlaces.flatMap(({ mark, at }) => (mark ? [MARKS[mark](at)] : [])),
			...METER_LEGS.map((_, i) => `M${(i - 1) * 150} 286 V350`),
			...METER_LEGS.flatMap((_, i) => [JACK.radius, JACK.well].map((r) => circle((i - 1) * 150, JACKS_AT, r)))
		],
		fills: [],
		print: [
			{ x: 0, y: -148, text: 'MULTIMETER', size: 24 },
			...functionPlaces.flatMap(({ text, mark, at }) => (text ? [{ x: at.x - (mark ? 12 : 0), y: at.y, text, size: 32 }] : []))
		]
	}
};

/**
 * A compact bench generator, 110 mm by 64 mm: a light case framed round a
 * dark front that looks up. Its BNC is on the side nearest the board, with an
 * adapter on it to two posts, 19 mm apart: the signal's red, 0 V's black.
 */
const GENERATOR_FACE = { x: -174, y: -75, scale: 6 };
const GENERATOR_CASE_AT = { x: -433, y: -252, w: 866, h: 504 };
export const GENERATOR_CASE = roundRect(GENERATOR_CASE_AT, 34);
export const GENERATOR_FRONT = roundRect(grown(GENERATOR_CASE_AT, -22), 18);
export const GENERATOR_BEZEL = roundRect(grown(onFace(GENERATOR_FACE, GENERATOR_SCREEN), 12), 10);
export const GENERATOR_KNOB = { x: 240, y: -70, r: 78 };
/** The BNC: across, and where its flange, the adapter's collar and the adapter's block each end. */
export const BNC = { x: 240, face: 252, flange: 262, barrel: 5.4 * MM, collar: { from: 282, to: 340, r: 7 * MM } };
export const ADAPTER = { x: BNC.x - 134, y: BNC.collar.to, w: 268, h: 96 };
const POST_APART = 75;
const POSTS_AT = ADAPTER.y + ADAPTER.h / 2;
/** A key for each waveform under the screen, its shape printed under it. */
export const GENERATOR_KEYS: readonly Rectangle[] = [0, 1, 2, 3].map((i) => ({ x: -378 + i * 94, y: 74, w: 78, h: 42 }));
const WAVE_MARKS = ['c7 -26 13 -26 20 0 s13 26 20 0', 'm0 10 v-20 h20 v20 h20 v-20', 'm0 10 l20 -20 l20 20', 'm0 10 l20 -20 v20 l20 -20 v20'];

const GENERATOR_MODULE: Module = {
	pins: { OUT: { x: BNC.x - POST_APART, y: POSTS_AT }, GND: { x: BNC.x + POST_APART, y: POSTS_AT } },
	lead: 0,
	silkscreen: { OUT: 'OUT', GND: 'GND' },
	inset: POSTS_AT - 182,
	printSize: 32,
	body: { x: GENERATOR_CASE_AT.x, y: GENERATOR_CASE_AT.y, w: GENERATOR_CASE_AT.w, h: ADAPTER.y + ADAPTER.h + 4 - GENERATOR_CASE_AT.y },
	lights: [],
	face: GENERATOR_FACE,
	casing: { face: 28 * MM, sockets: 26 * MM },
	colour: '#262b33',
	art: {
		strokes: [
			closed(GENERATOR_CASE),
			closed(GENERATOR_FRONT),
			closed(GENERATOR_BEZEL),
			circle(GENERATOR_KNOB.x, GENERATOR_KNOB.y, GENERATOR_KNOB.r),
			`M${GENERATOR_KNOB.x} ${GENERATOR_KNOB.y - 62} v30`,
			...GENERATOR_KEYS.map(boxOf),
			...GENERATOR_KEYS.map((key, i) => `M${key.x + 19} 142 ${WAVE_MARKS[i]}`),
			box(BNC.x - BNC.barrel, BNC.face, 2 * BNC.barrel, BNC.collar.from - BNC.face),
			box(BNC.x - BNC.collar.r, BNC.collar.from, 2 * BNC.collar.r, BNC.collar.to - BNC.collar.from),
			boxOf(ADAPTER),
			...[-1, 1].flatMap((side) => [JACK.radius, JACK.well].map((r) => circle(BNC.x + side * POST_APART, POSTS_AT, r)))
		],
		fills: [],
		print: [
			{ x: GENERATOR_FACE.x - 24, y: -208, text: 'SIGNAL GENERATOR', size: 24 },
			{ x: BNC.x, y: 132, text: '50 Ω', size: 24 }
		]
	}
};

/**
 * A bench supply lying face up, 112 mm by 95 mm: a dark case round a light
 * front, with the glass across it and under it, for each channel, a voltage
 * and a current knob, the output key and a red and a black post, 19 mm apart.
 */
const SUPPLY_FACE = { x: 0, y: -58, scale: 10.5 };
const SUPPLY_CASE_AT = { x: -440, y: -336, w: 880, h: 750 };
export const SUPPLY_CASE = roundRect(SUPPLY_CASE_AT, 30);
export const SUPPLY_FRONT = roundRect(grown(SUPPLY_CASE_AT, -20), 14);
export const SUPPLY_BEZEL = roundRect(grown(onFace(SUPPLY_FACE, SUPPLY_SCREEN), 12), 10);
/** As near the edge and as low as they go, for a lead not to pass in front of the knobs and the glass. */
const SUPPLY_POSTS_AT = 324;
/** Far enough under the glass not to hide it from the first camera. */
export const SUPPLY_KNOB = { y: 90, r: 46 };
/** The collar under a post: wide, to be seen round a plug of any colour. */
export const SUPPLY_COLLAR = 64;
/** The middle of each channel, and from there its knobs and its key: one alone has room to spare. */
const SUPPLY_COLUMNS: Readonly<Record<1 | 2, readonly number[]>> = { 1: [0], 2: [-206, 206] };
const SUPPLY_CONTROLS = { 1: { knobs: [-250, -90], key: 126 }, 2: { knobs: [-138, -14], key: 84 } } as const;
/** All the way round but a quarter, from the lower left. */
const knobTurn = (share: number) => -135 + 270 * share;

function supplyModule(channels: 1 | 2): Module {
	const legs = SUPPLY_LEGS.slice(0, channels).flat();
	const columns = SUPPLY_COLUMNS[channels];
	const controls = SUPPLY_CONTROLS[channels];
	const posts = columns.flatMap((x) => [
		{ x: x - POST_APART, y: SUPPLY_POSTS_AT, r: SUPPLY_COLLAR, colour: POST_INK.plus },
		{ x: x + POST_APART, y: SUPPLY_POSTS_AT, r: SUPPLY_COLLAR, colour: POST_INK.minus }
	]);
	const knobs = columns.flatMap((x, i) =>
		controls.knobs.map((at, which) => ({
			x: x + at,
			y: SUPPLY_KNOB.y,
			grip: 'M0 -42 V-16',
			turn: (params: Instance['params']) => {
				const { voltage, limit } = supplySettings(params)[i];
				return knobTurn(which === 0 ? voltage / SUPPLY_VOLTS : limit / SUPPLY_AMPS);
			}
		}))
	);
	const keys = columns.map((x, i) => ({ x: x + controls.key, y: SUPPLY_KNOB.y - 32, w: 96, h: 64, on: (params: Instance['params']) => supplySettings(params)[i].on }));
	return {
		pins: Object.fromEntries(legs.map((leg, i) => [leg, { x: posts[i].x, y: posts[i].y }])),
		lead: 0,
		faces: 'y',
		silkscreen: Object.fromEntries(legs.map((leg, i) => [leg, `${channels === 2 ? Math.floor(i / 2) + 1 : ''}${i % 2 === 0 ? '+' : '−'}`])),
		inset: 90,
		printSize: channels === 2 ? 44 : 64,
		body: { ...SUPPLY_CASE_AT, h: SUPPLY_CASE_AT.h + 4 },
		lights: [],
		face: SUPPLY_FACE,
		casing: { face: 28 * MM, sockets: 30.5 * MM },
		knobs,
		keys,
		posts,
		colour: '#dfe2e6',
		ink: '#20242b',
		art: {
			strokes: [
				closed(SUPPLY_CASE),
				closed(SUPPLY_FRONT),
				closed(SUPPLY_BEZEL),
				...knobs.map((knob) => circle(knob.x, knob.y, SUPPLY_KNOB.r)),
				...keys.map(boxOf),
				...posts.flatMap(({ x, y, r }) => [r, JACK.well].map((radius) => circle(x, y, radius))),
				...(channels === 2 ? ['M0 30 V386'] : [])
			],
			fills: [],
			print: [
				{ x: 0, y: -296, text: 'BENCH SUPPLY', size: 24 },
				...columns.flatMap((x) => [
					{ x: x + controls.knobs[0], y: 157, text: 'V', size: 32 },
					{ x: x + controls.knobs[1], y: 157, text: 'A', size: 32 },
					{ x: x + controls.key + 48, y: 157, text: 'OUT', size: 32 }
				])
			]
		}
	};
}

/** A module drawn to its data sheet, with the glass of its symbol laid over the window in its frame. */
function glassModule(kind: string, part: keyof typeof LCD_SIZES, legs: readonly string[]): Module {
	const { glass } = LCDS[kind];
	const scale = (LCD_SIZES[part].view[0] * MM) / glass.w;
	return { ...lcdModule(part, legs), face: { x: -(glass.x + glass.w / 2) * scale, y: -(glass.y + glass.h / 2) * scale, scale } };
}

const TWO_CHANNELS = supplyModule(2);

/**
 * A counter or a wattmeter lying face up, in a case like the supply's: the
 * glass across it, over a row of binding posts.
 */
const BENCH_SCALE = 10.5;
function benchModule(title: string, screen: Rectangle, posts: ReadonlyArray<{ leg: string; x: number; colour: string; mark: string }>): Module {
	const h = screen.h * BENCH_SCALE + 330;
	const at = { x: -440, y: -Math.round(h / 2), w: 880, h: Math.round(h) };
	const face = { x: 0, y: at.y + 90 - screen.y * BENCH_SCALE, scale: BENCH_SCALE };
	const row = at.y + at.h - 100;
	const placed = posts.map(({ x, colour }) => ({ x, y: row, r: SUPPLY_COLLAR, colour }));
	const outline = roundRect(at, 30);
	const front = roundRect(grown(at, -20), 14);
	const bezel = roundRect(grown(onFace(face, screen), 12), 10);
	return {
		pins: Object.fromEntries(posts.map(({ leg, x }) => [leg, { x, y: row }])),
		lead: 0,
		faces: 'y',
		silkscreen: Object.fromEntries(posts.map(({ leg, mark }) => [leg, mark])),
		inset: 90,
		printSize: 52,
		body: { ...at, h: at.h + 4 },
		lights: [],
		face,
		casing: { face: 28 * MM, sockets: 30.5 * MM },
		posts: placed,
		bench: { case: outline, front, bezel },
		colour: '#dfe2e6',
		ink: '#20242b',
		art: {
			strokes: [closed(outline), closed(front), closed(bezel), ...placed.flatMap(({ x, y, r }) => [r, JACK.well].map((radius) => circle(x, y, radius)))],
			fills: [],
			print: [{ x: 0, y: at.y + 50, text: title, size: 24 }]
		}
	};
}

const COUNTER_MODULE = benchModule(
	'FREQUENCY COUNTER',
	COUNTER_SCREEN,
	COUNTER_LEGS.map((leg, i) => ({ leg, x: i === 0 ? -POST_APART : POST_APART, colour: i === 0 ? POST_INK.plus : POST_INK.minus, mark: ['IN', 'GND'][i] }))
);
const WATTMETER_MODULE = benchModule(
	'POWER METER',
	WATTMETER_SCREEN,
	WATTMETER_LEGS.map((leg, i) => ({ leg, x: (i < 2 ? -250 : 250) + (i % 2 === 0 ? -POST_APART : POST_APART), colour: i % 2 === 0 ? POST_INK.plus : POST_INK.minus, mark: ['V+', 'V−', 'A+', 'A−'][i] }))
);

const MODULES: Record<string, Module> = {
	[METER_KIND]: METER_MODULE,
	[GENERATOR_KIND]: GENERATOR_MODULE,
	[SUPPLY_KIND]: supplyModule(1),
	[COUNTER_KIND]: COUNTER_MODULE,
	[WATTMETER_KIND]: WATTMETER_MODULE,
	[MOTOR_KIND]: MOTOR,
	relay: RELAY,
	[RELAY_MODULE_KIND]: relayModule(['VCC', 'GND', 'IN'], ['NO', 'COM', 'NC']),
	[LEDMATRIX_KIND]: matrix1088Module(),
	[ULTRASONIC_KIND]: ULTRASONIC,
	[DHT_KIND]: DHT,
	[KEYPAD_KIND]: KEYPAD,
	[JOYSTICK_KIND]: JOYSTICK,
	[ENCODER_KIND]: ENCODER,
	[MOTION_KIND]: MOTION,
	[LCD_KIND]: LCD,
	[LCD2004_KIND]: glassModule(LCD2004_KIND, '2004', LCD_LEGS),
	[LCD_PARALLEL_KIND]: glassModule(LCD_PARALLEL_KIND, '1602', LCD_PARALLEL_LEGS),
	[LCD2004_PARALLEL_KIND]: glassModule(LCD2004_PARALLEL_KIND, '2004', LCD_PARALLEL_LEGS),
	[I2C_MASTER_KIND]: master('I2C MASTER', I2C_MASTER_LEGS),
	[SPI_MASTER_KIND]: master('SPI MASTER', SPI_MASTER_LEGS),
	[PATTERN_KIND]: master('PATTERN', PATTERN_LEGS, PATTERN_CASE),
	[TRACER_KIND]: master('TRACER', TRACER_LEGS, TRACER_CASE),
	[MATRIX_KIND]: MATRIX,
	[OLED_KIND]: OLED,
	[SERVO_KIND]: SERVO,
	[PIXELS_KIND]: pixelModule('strip', 8)
};

const kinds = Object.keys(MODULES);

/** The kinds of module that go beside a breadboard: with those whose code has come. */
export const MODULE_KINDS: readonly string[] = kinds;

/** A module that comes with its part's own code, so that an embed fetches it for a circuit that has one: see `../schematic/part-code.ts`. */
export function registerModule(kind: string, module: Module): void {
	if (!(kind in MODULES)) kinds.push(kind);
	MODULES[kind] = module;
}

const pixelModules = new Map<string, Module>();

/**
 * What a part looks like, as `footprintOf`, `moduleOf` and `holderShape` take it: its kind,
 * and with it what else decides its shape, for a part that has more than one.
 */
export function lookOf({ kind, params }: Pick<Instance, 'kind' | 'params'>): string {
	if (kind === 'regulator' || numberedTransistor({ kind, params })) return `${kind}-${params.part}`;
	if (kind === BRIDGE_KIND && params.part === FLAT_BRIDGE) return `${kind}-${params.part}`;
	if (kind === SUPPLY_KIND && supplyChannels(params) === 2) return `${kind}-2`;
	if (kind === DHT_KIND && params.part === 'DHT11') return `${kind}-DHT11`;
	if (kind === DIP_KIND && dipCount({ params }) === 4) return `${kind}-4`;
	if (kind === BUZZER_KIND && isActiveBuzzer(params)) return `${kind}-${params.part}`;
	return kind === PIXELS_KIND ? `${kind}-${pixelShape(params)}-${pixelCount(params)}` : (gateLook({ kind, params }) ?? kind);
}

/** How a module of this look is, beside a breadboard, or undefined for a part that is not one. A kind alone is as it is new. */
let dht11: Module | undefined;

export function moduleOf(kind: string): Module | undefined {
	if (kind === `${SUPPLY_KIND}-2`) return TWO_CHANNELS;
	// The other sensor comes on a board of its own.
	if (kind === `${DHT_KIND}-DHT11`) return (dht11 ??= dht11Module(DHT_LEGS));
	const known = pixelModules.get(kind);
	if (known) return known;
	const [, shape, count] = /^ws2812-(strip|ring)-(\d+)$/.exec(kind) ?? [];
	if (shape) {
		const made = pixelModule(shape as PixelShape, Number(count));
		pixelModules.set(kind, made);
		return made;
	}
	return Object.hasOwn(MODULES, kind) ? MODULES[kind] : undefined;
}

/** The shape of a part that is a circuit board: an Uno's, a Nano's, or a module's. */
export function circuitBoard(kind: string): BoardShape | undefined {
	return chipOf(kind)?.board ?? moduleOf(kind);
}

/** The shape of one that lies beside the board and holds sockets: any but one that plugs in, as a Nano does. */
export function holderShape(kind: string): BoardShape | undefined {
	const shape = circuitBoard(kind);
	return shape?.plugs ? undefined : shape;
}
