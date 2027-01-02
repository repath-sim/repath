/**
 * The modules of an Arduino kit that lie beside a breadboard: how each is seen
 * from above, and the sizes both views draw it with.
 *
 * Every size is from a data sheet or from who sells the module, named beside
 * it. Shops sell the same module in other sizes. Millimetres are turned into
 * table units here, from the middle of the module and down the screen. A
 * module is made with the names of its pins: which part it is, and what a run
 * says of it, is said where it is registered.
 */

import type { Rect, Vec2 } from '../canvas/geometry';
import { PITCH } from './board';
import { BOARD_COLOURS } from './colours';
import { digit, type Lamp } from './displays';
import type { Paint } from '../schematic/chip-kinds';
import type { Cable, Module } from './modules';

const MM = PITCH / 2.54;
const mm = (x: number, y: number, w: number, h: number): Rect => ({ x: x * MM, y: y * MM, w: w * MM, h: h * MM });
/** A rectangle about the middle, or about a place on the line down the middle. */
const about = (w: number, h: number, y = 0): Rect => mm(-w / 2, y - h / 2, w, h);

/** What of a rectangle is so many millimetres in from each side. */
const inner = ({ x, y, w, h }: Rect, by = 0.4): Rect => ({ x: x + by * MM, y: y + by * MM, w: w - 2 * by * MM, h: h - 2 * by * MM });

const box = ({ x, y, w, h }: Rect) => `M${x} ${y} H${x + w} V${y + h} H${x} Z`;
const circle = (x: number, y: number, r: number) => `M${x - r} ${y} A${r} ${r} 0 0 0 ${x + r} ${y} A${r} ${r} 0 0 0 ${x - r} ${y}`;
/** A line through places in millimetres. */
const line = (...points: ReadonlyArray<readonly [number, number]>) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x * MM} ${y * MM}`).join(' ');
/** The four screw holes of a board, so far apart each way. */
const corners = (across: number, down: number, radius: number, y = 0) =>
	[-1, 1].flatMap((i) => [-1, 1].map((j) => circle((i * across * MM) / 2, (y + (j * down) / 2) * MM, radius * MM)));

/** Sockets in a row, from the first one's place. */
const pins = (names: readonly string[], x: number, y: number, step = PITCH) => Object.fromEntries(names.map((name, i) => [name, { x: x + i * step, y }]));
/** A row about the middle, level with the board's columns. */
const row = (names: readonly string[], y: number) => pins(names, -Math.floor(names.length / 2) * PITCH, y);
const printed = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, name]));

/** A hole through a board: the dark under it. */
const HOLE = '#101215';
const FOUR_HOLES = Array<string>(4).fill(HOLE);
/** The same with the one at the lower left under what stands there. */
const UNDER = [HOLE, null, HOLE, HOLE];
/** A screw terminal, the white of a case, and a line printed on a dark one. */
const GREEN = '#2f7d5a';
const WHITE = '#e8eaee';
const MARK = ['#e9f2f1', 2] as const;

// ---- DHT11 ---------------------------------------------------------------

/**
 * A DHT11 on its board. The case is 12.5 by 16 mm and 6 mm high (Aosong, DHT11
 * manual, figure 1); the board is 16 by 27 mm (joy-it.net, SEN-KY015TF).
 */
export const DHT11 = { board: about(16, 27), case: about(12.5, 16, -4.9), height: 6 * MM };

/** The openings in the face of its case: three columns of six, and three more in each side. */
export function dht11Slots(): Rect[] {
	const { x, y, w } = DHT11.case;
	const side = 1.6 * MM;
	const down = (i: number) => y + (0.2 + 2.5 * i) * MM;
	const face = [0, 1, 2, 3, 4, 5].flatMap((i) => [-1, 0, 1].map((j) => ({ x: x + w / 2 + j * 2.45 * MM - side / 2, y: down(i), w: side, h: side })));
	const sides = [2, 3, 4].flatMap((i) => [x, x + w - side].map((left) => ({ x: left, y: down(i), w: side, h: side })));
	return [...face, ...sides];
}

export function dht11Module(legs: readonly string[]): Module {
	return {
		pins: row(legs, 11.2 * MM),
		lead: 0,
		faces: 'y',
		silkscreen: printed(legs),
		body: DHT11.board,
		lights: [],
		colour: '#1f4f9a',
		art: { paint: ['#1f4f9a', '#2f7fc4', ...dht11Slots().map(() => '#143a5e')], strokes: [box(DHT11.board), box(DHT11.case), ...dht11Slots().map(box)], fills: [], print: [{ x: 0, y: 4.9 * MM, text: 'DHT11', size: 9 }] }
	};
}

// ---- character LCDs ------------------------------------------------------

/** A character LCD: its board, what frames the glass, the glass that is seen, and the characters on it, in millimetres. */
export interface LcdSize {
	columns: number;
	lines: number;
	board: readonly [number, number];
	/** Between the middles of its screw holes, and how wide one is. */
	screws: readonly [number, number, number];
	bezel: readonly [number, number];
	view: readonly [number, number];
	/** One dot. A character is five by eight of them, 0.05 mm apart. */
	dot: readonly [number, number];
	/** From one character to the next, and from one line to the next. */
	step: readonly [number, number];
	/** Its first pin, from the middle of the board. */
	first: number;
}

/**
 * - 1602: board, screws, frame and pins from Hantronix, HDM16216H-5
 *   (mouser.com/datasheet/2/178/16216h5-18812.pdf); the view from
 *   pololu.com/product/773; the characters from vishay.com/docs/37301/37301.pdf.
 *   Its first pin is a millimetre out of place, in line with the board's columns.
 * - 2004: board, screws, view and characters from page 1 of
 *   vishay.com/docs/37268/020m004b.pdf. The frame and the first pin are measured
 *   off its picture: the drawing on page 2 is of another module. The gaps
 *   between its characters are those of a 1602.
 */
export const LCD_SIZES: Readonly<Record<'1602' | '2004', LcdSize>> = {
	'1602': { columns: 16, lines: 2, board: [80, 36], screws: [75, 31, 2.5], bezel: [73, 27.1], view: [64.5, 16.4], dot: [0.55, 0.65], step: [3.55, 5.95], first: -33.02 },
	'2004': { columns: 20, lines: 4, board: [98, 60], screws: [93, 55, 3.5], bezel: [96.2, 38.7], view: [77, 25.2], dot: [0.55, 0.55], step: [3.55, 5.15], first: -38.1 }
};

/** How far a frame stands over its board, with an LED backlight: 8.6 mm less the board (vishay.com/docs/37301/37301.pdf). */
export const LCD_HEIGHT = 7 * MM;

/** The glass of an LCD that is seen in its frame. */
export const lcdView = ({ view }: LcdSize): Rect => about(...view);
export const lcdBezel = ({ bezel }: LcdSize): Rect => about(...bezel);

/** An LCD with its pins along the bottom: all 16 from the left end, or the four of an I2C board about the middle. */
export function lcdModule(part: keyof typeof LCD_SIZES, legs: readonly string[]): Module {
	const size = LCD_SIZES[part];
	const [w, h] = size.board;
	const y = (h / 2 - 2.5) * MM;
	return {
		pins: legs.length > 4 ? pins(legs, size.first * MM, y) : row(legs, y),
		lead: 0,
		faces: 'y',
		silkscreen: printed(legs),
		// Between the frame and the header of a 1602 there is room for no more.
		...(part === '1602' ? { inset: 9, printSize: 6 } : {}),
		body: about(w, h),
		lights: [],
		colour: '#1f7a4a',
		art: { paint: ['#1f7a4a', BOARD_COLOURS.chip, '#22408f', ...FOUR_HOLES], strokes: [box(about(w, h)), box(lcdBezel(size)), box(lcdView(size)), ...corners(size.screws[0], size.screws[1], size.screws[2] / 2)], fills: [], print: [] }
	};
}

// ---- relay ---------------------------------------------------------------

/**
 * A relay on its board, 38 by 26 mm (joy-it.net, COM-KY019RM). The relay is at
 * most 19.2 by 15.6 mm and 15.8 mm high (Songle, SRD series); the screw
 * terminal has its three ways 5.08 mm apart. It lies on its side, as its symbol does: its pins on the left and the
 * terminal on the right, so that no jumper has to go over the relay.
 */
export const RELAY_KIT = {
	board: about(38, 26),
	case: mm(-8.5, -7.8, 19.2, 15.6),
	height: 15.8 * MM,
	terminal: mm(11, -7.62, 7.6, 15.24),
	/** The columns of its wires and of its screws. */
	wires: 16.6 * MM,
	screws: 13.1 * MM
};

/** The contact as it is printed on the relay, in millimetres: where its arm turns, and its end on NO and on NC. */
export const RELAY_ARM = { from: [5.2, 0], open: [1, 2.5], closed: [1, -2.5] } as const;

/** `input` down the left side, and `contacts` down the terminal, from the top. */
export function relayModule(input: readonly string[], contacts: readonly string[]): Module {
	const { board, case: relay, terminal, wires, screws } = RELAY_KIT;
	const column = (names: readonly string[], x: number, step: number) => Object.fromEntries(names.map((name, i) => [name, { x, y: (i - 1) * step }]));
	const ways = column(contacts, wires, 2 * PITCH);
	return {
		pins: { ...column(input, -wires, PITCH), ...ways },
		lead: 0,
		faces: 'x',
		silkscreen: { ...printed(input), ...Object.fromEntries(contacts.map((name) => [name, ''])) },
		largeNames: true,
		body: board,
		lights: [
			{ name: 'PWR', x: -11 * MM, y: -9.5 * MM, colour: 'red' },
			{ name: 'IN', x: -11 * MM, y: 9.5 * MM, colour: 'green' }
		],
		bare: contacts,
		tops: [{ rect: inner(relay, 0.6), height: RELAY_KIT.height }],
		colour: '#1b2433',
		tints: [{ path: box(relay), colour: '#2459a8' }],
		art: {
			paint: ['#1b2433', '#2459a8', GREEN, ...contacts.map(() => BOARD_COLOURS.shell), ...Array<Paint>(3).fill(MARK), ['#e9f2f1', 2.5], MARK, MARK, ...FOUR_HOLES],
			strokes: [
				box(board),
				box(relay),
				box(terminal),
				...Object.values(ways).map(({ y }) => circle(screws, y, 1.7 * MM)),
				line([6, -5.08], [1, -5.08], [1, -3.2]),
				line([6, 5.08], [1, 5.08], [1, 3.2]),
				line([6, 0], RELAY_ARM.from),
				box(mm(-4.7, -3.5, 3, 7)),
				line([-3.2, -3.5], [-3.2, -5.5], [-5.6, -5.5]),
				line([-3.2, 3.5], [-3.2, 5.5], [-5.6, 5.5]),
				...corners(33, 21, 1.5)
			],
			fills: [],
			print: [...contacts.map((text, i) => ({ x: 8.3 * MM, y: (i - 1) * 2 * PITCH, text, size: 14 })), { x: -4.2 * MM, y: 6.7 * MM, text: 'SRD-05VDC', size: 9 }]
		}
	};
}

// ---- MB102 ---------------------------------------------------------------

/**
 * The breadboard power supply: 53 by 33 mm (components101), with a barrel jack
 * and a USB socket for what feeds it, a switch and two jumpers. Where those are
 * is from no drawing.
 */
export const MB102_KIT = {
	board: about(53, 33),
	jack: mm(-26.5, -12, 14, 9),
	usb: mm(-26.5, 2, 14, 13),
	switch: mm(-9, -13, 7, 7)
};

export function mb102Module(legs: readonly string[]): Module {
	const { board, jack, usb, switch: button } = MB102_KIT;
	return {
		pins: pins(legs, 0, 5 * PITCH, 2 * PITCH),
		lead: 0,
		silkscreen: printed(legs),
		body: board,
		lights: [{ name: 'PWR', x: 1 * MM, y: -9.5 * MM, colour: 'green' }],
		tops: [
			{ rect: inner(jack, 0.6), height: 11 * MM },
			{ rect: inner(usb, 0.6), height: 8 * MM }
		],
		colour: '#1b2433',
		art: {
			paint: ['#1b2433', BOARD_COLOURS.header, BOARD_COLOURS.shell, BOARD_COLOURS.button, ...UNDER],
			strokes: [box(board), box(jack), box(usb), box(button), ...corners(48, 28, 1.4)],
			fills: [],
			print: [{ x: 10 * MM, y: -5 * MM, text: 'MB102', size: 14 }]
		}
	};
}

// ---- L298N ---------------------------------------------------------------

/**
 * The red motor driver board: 43 by 43 mm and 27 mm high with its heat sink
 * (as shops list it). A screw terminal at each side for a motor, one at the
 * front for the supplies, and a header for the logic. The heat sink's size is
 * from no data sheet.
 */
export const L298N_KIT = {
	board: about(43, 43),
	sink: about(23, 15, -8),
	height: 25 * MM,
	/** The terminals: the motors' two, and the supplies'. */
	motors: [mm(-21.5, -5.2, 6.8, 10.4), mm(14.7, -5.2, 6.8, 10.4)],
	supply: mm(-20.3, 14.4, 15.4, 6.8)
};

/** `supply` and `header` along the front, `left` and `right` down the sides. */
export function l298nModule(supply: readonly string[], header: readonly string[], left: readonly string[], right: readonly string[]): Module {
	const { board, sink, motors, supply: terminal } = L298N_KIT;
	const front = 7 * PITCH;
	const sides = {
		...Object.fromEntries(left.map((name, i) => [name, { x: -front, y: (2 * i - 1) * PITCH }])),
		...Object.fromEntries(right.map((name, i) => [name, { x: front, y: (2 * i - 1) * PITCH }]))
	};
	const names = [...supply, ...header, ...left, ...right];
	return {
		pins: { ...pins(supply, -front, front, 2 * PITCH), ...pins(header, 0, front), ...sides },
		lead: 0,
		// The terminals stand over where a name by its pin would be: theirs are printed beside them.
		silkscreen: { ...printed(header), ...Object.fromEntries([...supply, ...left, ...right].map((name) => [name, ''])) },
		body: board,
		lights: [{ name: 'PWR', x: -6 * MM, y: 10 * MM, colour: 'red' }],
		bare: [...supply, ...left, ...right],
		tops: [{ rect: inner(sink, 0.6), height: L298N_KIT.height }],
		colour: '#8f2323',
		tints: [{ path: box(sink), colour: BOARD_COLOURS.chip }],
		art: {
			paint: ['#8f2323', BOARD_COLOURS.chip, GREEN, GREEN, GREEN, ...Array<Paint>(5).fill(['#4b505a', 9]), ...UNDER],
			strokes: [
				box(board),
				box(sink),
				...[...motors, terminal].map(box),
				// The fins.
				...[-7, -3.5, 0, 3.5, 7].map((x) => line([x, -15.5], [x, -0.5])),
				...corners(37, 37, 1.6)
			],
			fills: [],
			print: [
				{ x: 0, y: 4.5 * MM, text: 'L298N', size: 14 },
				...supply.map((text, i) => ({ x: (2 * i - 7) * PITCH, y: 12.6 * MM, text, size: 10 })),
				...left.map((text, i) => ({ x: -12.9 * MM, y: (2 * i - 1) * PITCH, text, size: 8 })),
				...right.map((text, i) => ({ x: 12.9 * MM, y: (2 * i - 1) * PITCH, text, size: 8 }))
			]
		}
	};
}

// ---- TM1637 --------------------------------------------------------------

/**
 * Four digits of 0.36 in on a TM1637's board. The board is 42 by 24 mm with
 * holes 38 by 20 mm apart (as shops list it); the display is 30 by 14 mm and
 * 7.2 mm high (LCSC C132660, ARKLED SR410361N).
 */
export const TM1637 = { board: about(42, 24), display: about(30, 14, -2.6), height: 7.2 * MM, step: 7.5 };

/** Each light of it: a digit's segment, `1a` to `4g`, or `colon`, twice. In table units from the middle of the module. */
export function tm1637Lamps(): Lamp[] {
	// The digits of the larger display, as much smaller as these are.
	const small = 0.36 / 0.56;
	const middle = TM1637.display.y + TM1637.display.h / 2;
	const digits = [1, 2, 3, 4].flatMap((n) =>
		digit(0, String(n))
			.filter(({ key }) => !key.endsWith('dp'))
			.map((lamp) => ({ ...lamp, outline: lamp.outline.map(({ x, y }) => ({ x: (x * small + (n - 2.5) * TM1637.step) * MM, y: y * small * MM + middle })) }))
	);
	const dots = [-1, 1].map((side) => ({
		key: 'colon',
		group: 'colon',
		outline: Array.from({ length: 12 }, (_, i) => ({ x: 0.55 * MM * Math.cos((i * Math.PI) / 6), y: middle + (side * 1.9 + 0.55 * Math.sin((i * Math.PI) / 6)) * MM }))
	}));
	return [...digits, ...dots];
}

/** What a TM1637 shows: a byte a digit with segment a as its lowest bit, and how bright, 0 to 7. */
export interface Tm1637Shown {
	segments: readonly number[];
	colon: boolean;
	brightness: number;
}

/** How lit a light of it is, 0 for one that is not. Even at its lowest it is plain to see. */
export function tm1637Level({ segments, colon, brightness }: Tm1637Shown, key: string): number {
	const lit = key === 'colon' ? colon : ((segments[Number(key[0]) - 1] ?? 0) >> 'abcdefg'.indexOf(key[1])) & 1;
	return lit ? 0.4 + (0.6 * brightness) / 7 : 0;
}

export function tm1637Module(legs: readonly string[]): Module {
	const { board, display } = TM1637;
	return {
		pins: row(legs, 9.5 * MM),
		lead: 0,
		faces: 'y',
		silkscreen: printed(legs),
		// Between the display and the header.
		inset: 11,
		printSize: 6.5,
		body: board,
		lights: [],
		colour: '#1f4f9a',
		art: { paint: ['#1f4f9a', '#17181c', ...FOUR_HOLES], strokes: [box(board), box(display), ...corners(38, 20, 1.1)], fills: [], print: [{ x: 12 * MM, y: 7.4 * MM, text: 'TM1637', size: 8 }] }
	};
}

// ---- 8x8 matrix ----------------------------------------------------------

/**
 * An 8x8 matrix of LEDs, 1088AS: 32 mm square and 8 mm high, its lights 3 mm
 * across and 4 mm apart (waveshare.com/w/upload/5/59/MATRIX.pdf, page 2). Its
 * two rows of pins are 24 mm apart, which is no number of holes, and it would
 * cover every hole of a breadboard on both sides. So it is on a board of its
 * own, with each row brought out to a header: no maker's design. That board is
 * half a pitch to the left, so that eight sockets about its middle are level
 * with the board's columns.
 */
export const MATRIX_1088 = {
	board: { ...about(36, 46), x: -18 * MM - PITCH / 2 },
	face: { ...about(32, 32), x: -16 * MM - PITCH / 2 },
	height: 8 * MM,
	dot: 1.5 * MM,
	step: 4 * MM
};

/**
 * What each of its pins is: 1 to 8 along the bottom from the left, and 16 to 9 along the top. The columns and R1
 * to R3 are by its data sheet. R4 to R8 are from memory of the usual pinout, and were not read from a drawing.
 */
export const MATRIX_1088_PINS = {
	bottom: ['R5', 'R7', 'C2', 'C3', 'R8', 'C5', 'R6', 'R3'],
	top: ['C8', 'C7', 'R2', 'C1', 'R4', 'C6', 'C4', 'R1']
} as const;

/** Each light of it, `11` to `88`: its row from the top, then its column from the left. In table units from the middle of the module. */
export const matrix1088Lamps = (): Lamp[] =>
	Array.from({ length: 64 }, (_, i) => {
		const [row, column] = [Math.floor(i / 8), i % 8];
		const at = { x: (column - 3.5) * MATRIX_1088.step - PITCH / 2, y: (row - 3.5) * MATRIX_1088.step };
		return {
			key: `${row + 1}${column + 1}`,
			group: '',
			outline: Array.from({ length: 18 }, (_, k) => ({ x: at.x + MATRIX_1088.dot * Math.cos((k * Math.PI) / 9), y: at.y + MATRIX_1088.dot * Math.sin((k * Math.PI) / 9) }))
		};
	});

export function matrix1088Module(bottom: readonly string[] = MATRIX_1088_PINS.bottom, top: readonly string[] = MATRIX_1088_PINS.top): Module {
	const { board, face } = MATRIX_1088;
	const y = 21 * MM;
	return {
		pins: { ...row(bottom, y), ...row(top, -y) },
		lead: 0,
		faces: 'y',
		silkscreen: printed([...bottom, ...top]),
		body: board,
		lights: [],
		colour: '#1b2433',
		art: { paint: ['#1b2433', '#17181c'], strokes: [box(board), box(face)], fills: [], print: [] }
	};
}

// ---- stepper -------------------------------------------------------------

/**
 * A 28BYJ-48 and its ULN2003 board. The motor is 28 mm across and 19 mm high,
 * its shaft 8 mm out of the middle, its ears 35 mm apart, the box of its cable
 * 14.6 mm wide and 17 mm out (Kiatronics, 28BYJ-48). The board is 32 mm square
 * (joy-it.net, SBC-MOTO1). The connector and the chip are as they are drawn on
 * such boards; no drawing gives their places.
 */
export const STEPPER = {
	board: mm(-16, 4.5, 32, 32),
	motor: { x: 0, y: -22.5 * MM, radius: 14 * MM, height: 19 * MM },
	shaft: { x: 0, y: -30.5 * MM, radius: 2.5 * MM, flat: 1.5 * MM, boss: 4.5 * MM },
	ears: { apart: 35 * MM, radius: 3.5 * MM, hole: 2.1 * MM },
	lid: mm(-7.3, -14.5, 14.6, 9),
	socket: mm(-7.5, 6, 15, 5.8),
	chip: mm(-9.7, 15.3, 19.4, 6.4),
	chipTop: 4.5 * MM,
	/** A flag on the shaft, so that it is seen to turn: how long, and how wide. */
	flag: [12 * MM, 2 * MM]
} as const;

/** Its five wires, from the motor to the board, in the colours of the sheet. */
export const STEPPER_WIRES = ['#3b6fc9', '#e58ab0', '#e3c433', '#e8861f', '#c8342b'].map((colour, i) => {
	const [from, to] = [(i - 2) * 2 * MM, (i - 2) * 2.5 * MM];
	const [top, bottom] = [-5.5 * MM, 8.5 * MM];
	const way: Cable = [
		[from, top],
		[from * 1.3, top + 5 * MM],
		[to * 1.25, bottom - 6 * MM],
		[to, bottom]
	];
	return { colour, way };
});

/** Where the flag's end is for an angle, clockwise in degrees from straight up. */
export function stepperFlag(degrees: number): Vec2 {
	const angle = (degrees * Math.PI) / 180;
	return { x: STEPPER.shaft.x + STEPPER.flag[0] * Math.sin(angle), y: STEPPER.shaft.y - STEPPER.flag[0] * Math.cos(angle) };
}

export function stepperModule(legs: readonly string[]): Module {
	const { board, motor, shaft, ears, lid, socket, chip } = STEPPER;
	const ear = ears.apart / 2 + ears.radius;
	const half = ears.apart / 2;
	return {
		pins: row(legs, 33.8 * MM),
		lead: 0,
		faces: 'y',
		silkscreen: printed(legs),
		body: { x: -ear, y: motor.y - motor.radius, w: 2 * ear, h: board.y + board.h - motor.y + motor.radius },
		covers: [board, { x: -motor.radius, y: motor.y - motor.radius, w: 2 * motor.radius, h: 2 * motor.radius }],
		lights: ['A', 'B', 'C', 'D'].map((name, i) => ({ name, x: (-11.5 + i * 7) * MM, y: 26.5 * MM, colour: 'red' })),
		colour: '#1f6b46',
		tints: [{ path: box(chip), colour: BOARD_COLOURS.chip }],
		tops: [{ rect: inner(chip), height: STEPPER.chipTop }],
		art: {
			// The board first: it is what the sockets are in.
			paint: ['#1f6b46', BOARD_COLOURS.shell, null, null, '#aeb4bd', '#dcb863', '#2f6fd6', WHITE, BOARD_COLOURS.chip, ...STEPPER_WIRES.map(({ colour }) => [colour, 6] as const)],
			strokes: [
				box(board),
				circle(motor.x, motor.y, motor.radius),
				...[-1, 1].map((side) => circle((side * ears.apart) / 2, motor.y, ears.hole)),
				circle(shaft.x, shaft.y, shaft.boss),
				circle(shaft.x, shaft.y, shaft.radius),
				box(lid),
				box(socket),
				box(chip),
				...STEPPER_WIRES.map(({ way: [a, b, c, d] }) => `M${a} C${b} ${c} ${d}`)
			],
			fills: [],
			print: [{ x: 0, y: chip.y + chip.h / 2, text: 'ULN2003', size: 9 }],
			// The strip it is held by, across it from ear to ear.
			over: [
				[`M${-half} ${motor.y - ears.radius} H${half} a${ears.radius} ${ears.radius} 0 0 1 0 ${2 * ears.radius} H${-half} a${ears.radius} ${ears.radius} 0 0 1 0 ${-2 * ears.radius} Z`, BOARD_COLOURS.shell],
				...[-half, half].map((x) => [circle(x, motor.y, ears.hole), HOLE] as const)
			]
		}
	};
}

// ---- infrared remote -----------------------------------------------------

/** A remote of 21 keys, 40 by 86 mm and 7 mm thick (thepihut.com, Mini IR Remote Control). It lies on the table and has no pins. */
export const REMOTE = { body: about(40, 86), height: 7 * MM, columns: 3, key: 3.7 * MM };

/** How large each key's print is: as large as its key takes, by its letters. */
const REMOTE_PRINT = [32, 26, 24, 20];

/** The middle of a key, from the first at the top left, row by row. */
export const remoteKey = (index: number): Vec2 => ({ x: ((index % REMOTE.columns) - 1) * 11.5 * MM, y: (-31 + Math.floor(index / REMOTE.columns) * 10.2) * MM });

/** `keys` as they are printed, from the top left. */
export function remoteModule(keys: readonly string[]): Module {
	const { body, height, key } = REMOTE;
	const places = keys.map((text, i) => ({ text, ...remoteKey(i) }));
	return {
		pins: {},
		lead: 0,
		silkscreen: {},
		body,
		lights: [],
		// Its symbol is at two units a millimetre: see `remoteKeyAt`.
		face: { x: 0, y: 0, scale: MM / 2 },
		casing: { face: height, sockets: height },
		colour: '#1d2026',
		ink: '#e9ecf0',
		leastPrint: 5,
		// From the table, and not from the top of a circuit board.
		tops: [{ rect: inner(body, 1), height: height - 1.6 * MM }],
		tints: places.map(({ x, y }) => ({ path: circle(x, y, key), colour: '#3d434d' })),
		art: { paint: ['#1d2026', ...places.map(() => '#3d434d')], strokes: [box(body), ...places.map(({ x, y }) => circle(x, y, key))], fills: [], print: places.map(({ text, x, y }) => ({ x, y, text, size: REMOTE_PRINT[Math.min(text.length, 4) - 1] })) }
	};
}
