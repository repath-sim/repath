/**
 * The shapes of the kit modules beside a board.
 * They come with the parts' own code: see `schematic/families/`.
 */

import { box, boxOf, circle, curve, onFace, registerModule, row, SHAPES, WHITE, type Cable, type Module, type Rectangle } from '../modules';
import { BOARD_COLOURS } from '../colours';
import { l298nModule, matrix1088Module, mb102Module, relayModule } from '../kits';
import { PITCH } from '../board';
import {
	ENCODER_KIND,
	ENCODER_LEGS,
	JOYSTICK_KIND,
	JOYSTICK_LEGS,
	KEY_SIDE,
	keyMiddle,
	KEYPAD_KEYS,
	KEYPAD_KIND,
	KEYPAD_LEGS,
	MOTION_KIND,
	MOTION_LEGS,
	MOTION_LENS,
	STICK,
	TURN_KNOB
} from '../../schematic/hands';
import { MOTOR_KIND } from '../../schematic/motor';
import { SERVO360_KIND, SERVO_BODY, SERVO_BOSS, SERVO_KIND, SERVO_LEGS, SERVO_SHAFT } from '../../schematic/servo';
import { RELAY_MODULE_KIND } from '../../schematic/relay-module';
import { MB102_KIND, MB102_LEGS } from '../../schematic/mb102';
import { L298N_KIND, L298N_POWER, L298N_INPUTS, L298N_OUTPUTS } from '../../schematic/l298n';
import { LEDMATRIX_KIND } from '../../schematic/led-matrix';

/** A hole through a board: the dark under it. */
const HOLE = '#101215';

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
		paint: ['#26282c', '#2f5fa8', '#2f5fa8', '#2f5fa8', '#3d6fbb', ['#7a4a2a', 7], ['#c8342b', 7], ['#e8861f', 7]],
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
		paint: ['#1b1f26', ['#3a414c', 2], ...KEYPAD_LEGS.map(() => ['#8b939f', 4] as const), ...KEYPAD_KEYS.map((key) => (/\d/.test(key) ? '#2459a8' : '#b3302a'))],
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
		paint: ['#23262d', '#3a3e47', '#2f6a55', '#2f6a55', ...Array<string>(4).fill(HOLE)],
		over: [[circle(JOYSTICK_FACE.x + STICK.x * JOYSTICK_FACE.scale, JOYSTICK_FACE.y + STICK.y * JOYSTICK_FACE.scale, JOYSTICK_CASE.w / 2 - 3), '#16181c']],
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
		paint: ['#23262d', BOARD_COLOURS.shell, HOLE, HOLE],
		over: [[circle(ENCODER_FACE.x + TURN_KNOB.x * ENCODER_FACE.scale, ENCODER_FACE.y + TURN_KNOB.y * ENCODER_FACE.scale, TURN_KNOB.r * ENCODER_FACE.scale), '#3c414a']],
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
		paint: ['#1f6b3f', WHITE, '#f4f5f7', HOLE, HOLE],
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
		over: [[box(MOTOR_CASE.x + MOTOR_CASE.w - 24, MOTOR_CASE.y, 24, MOTOR_CASE.h), '#2b2e35'], [box(MOTOR_CASE.x - 10, MOTOR_CASE.y + 42, 10, 46), BOARD_COLOURS.brass]],
		paint: ['#26282c', BOARD_COLOURS.shell, '#9aa1ac', ['#c8342b', 7], ['#2b2e35', 7]],
		strokes: [boxOf(MOTOR_PLUG), boxOf(MOTOR_CASE), box(MOTOR_CASE.x - 63, MOTOR_CASE.y + 57, 63, 16), ...MOTOR_LEADS.map(curve)],
		fills: [],
		print: []
	}
};

registerModule(MOTOR_KIND, MOTOR);
registerModule(RELAY_MODULE_KIND, relayModule(['VCC', 'GND', 'IN'], ['NO', 'COM', 'NC']));
registerModule(MB102_KIND, mb102Module(MB102_LEGS));
registerModule(L298N_KIND, l298nModule(L298N_POWER, L298N_INPUTS, L298N_OUTPUTS.slice(0, 2), L298N_OUTPUTS.slice(2)));
registerModule(LEDMATRIX_KIND, matrix1088Module());
registerModule(KEYPAD_KIND, KEYPAD);
registerModule(JOYSTICK_KIND, JOYSTICK);
registerModule(ENCODER_KIND, ENCODER);
registerModule(MOTION_KIND, MOTION);
registerModule(SERVO_KIND, SERVO);
registerModule(SERVO360_KIND, SERVO);

Object.assign(SHAPES, { ENCODER_CAN, JOYSTICK_CASE, JOYSTICK_TRACKS, MOTOR_CASE, MOTOR_LEADS, SERVO_CABLE });
