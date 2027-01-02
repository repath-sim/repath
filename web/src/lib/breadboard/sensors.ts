/**
 * The sensor modules of an Arduino kit that lie beside a breadboard. Most are
 * one board: a comparator, the trimmer that sets it, a light for the power and
 * one for its output, and three or four pins. What differs is the head at the
 * other end, or the plate on two wires beside it.
 *
 * SunFounder sells them and says how large each board is: 32 by 14 mm
 * (docs.sunfounder.com/projects/umsk, IR Obstacle Avoidance Sensor Module and
 * Raindrop Detection Module), and the others where they are named below. Where
 * things are on a board is by the pictures there: no maker's drawing was found.
 * Sizes are in millimetres until they are in a `Rect`, from the middle of the
 * module and down the screen, as in `kits.ts`.
 */

import { SHAPES } from './modules';
import type { Rect, Vec2 } from '../canvas/geometry';
import { PITCH } from './board';
import { BOARD_COLOURS } from './colours';
import type { Paint } from '../schematic/chip-kinds';
import type { Cable, Module } from './modules';

const MM = PITCH / 2.54;
/** A rectangle about a place. */
const about = (x: number, y: number, w: number, h: number): Rect => ({ x: (x - w / 2) * MM, y: (y - h / 2) * MM, w: w * MM, h: h * MM });
const box = ({ x, y, w, h }: Rect) => `M${x} ${y} H${x + w} V${y + h} H${x} Z`;
const outlined = (points: readonly Vec2[]) => `M${points.map(({ x, y }) => `${x} ${y}`).join(' L')} Z`;
/** A hole through the board. */
const hole = (x: number, y: number, r: number) => `M${(x - r) * MM} ${y * MM} A${r * MM} ${r * MM} 0 0 0 ${(x + r) * MM} ${y * MM} A${r * MM} ${r * MM} 0 0 0 ${(x - r) * MM} ${y * MM}`;
/** A circle that is only printed: its half turns go the other way. */
const ring = (x: number, y: number, r: number) => `M${(x - r) * MM} ${y * MM} A${r * MM} ${r * MM} 0 0 1 ${(x + r) * MM} ${y * MM} A${r * MM} ${r * MM} 0 0 1 ${(x - r) * MM} ${y * MM}`;
const line = (...points: ReadonlyArray<readonly [number, number]>) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x * MM} ${y * MM}`).join(' ');

const row = (names: readonly string[], y: number) => Object.fromEntries(names.map((name, i) => [name, { x: (i - Math.floor(names.length / 2)) * PITCH, y: y * MM }]));
const printed = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, name]));
/** Its pins are level with the board's columns, so a board with four has its middle half a pitch to the left of them. */
const middleOf = (count: number) => (count % 2 ? 0 : -1.27);

const BLUE = '#1f4f9a';
/** A hole through a board: the dark under it. */
const HOLE = '#101215';
const LEG = [BOARD_COLOURS.leg, 4] as const;

// ---- one board with a comparator ----------------------------------------

export type SensorHead = 'soil' | 'rain' | 'flame' | 'sound' | 'hall' | 'reed' | 'line' | 'obstacle' | 'vibration';

/**
 * The boards that are not 32 by 14 mm: the flame sensor's (umsk, Flame Sensor
 * Module), and the line tracker's (3in1-kit-r4, Line Tracking Module), too
 * narrow for its trimmer and its chip to be side by side.
 */
const BOARDS: Partial<Record<SensorHead, readonly [w: number, h: number]>> = { flame: [14, 31], line: [10, 42] };

/** Where things are on a sensor's board, by its head and how many pins it has. */
export interface SensorPlaces {
	/** The middle of the board across, and its two ends, in millimetres. */
	middle: number;
	top: number;
	bottom: number;
	board: Rect;
	/** A trimmer 6.6 by 7 mm and 4.9 mm high, as Bourns' 3362P. */
	trimmer: Rect;
	/** The LM393 over its legs: 4.9 by 6 mm in an SO-8. */
	chip: Rect;
	/** The middles of the resistors and capacitors between them and the head. */
	small: Vec2[];
}

export function sensorPlaces(head: SensorHead, count: number): SensorPlaces {
	const [w, h] = BOARDS[head] ?? [14, 32];
	const middle = middleOf(count);
	const [top, bottom] = [-h / 2, h / 2];
	const narrow = w < 14;
	const y = bottom - 17.4;
	return {
		middle,
		top,
		bottom,
		board: about(middle, 0, w, h),
		trimmer: narrow ? about(middle, y + 1.4, 6.6, 7) : about(middle + 3.1, y, 6.6, 7),
		chip: narrow ? about(middle, y - 6, 4.9, 6) : about(middle - 3.7, y, 4.9, 6),
		// A microphone is between the outer two.
		small: (narrow ? [-2.6, 0, 2.6] : head === 'sound' ? [-5.4, 5.4] : [-4.8, -1.6, 1.6, 4.8]).map((x) => ({ x: (middle + x) * MM, y: (narrow ? y - 11.4 : y - 5.4) * MM }))
	};
}

export const TRIMMER_HEIGHT = 4.9 * MM;
export const SO8_HEIGHT = 1.6 * MM;

/**
 * The heads, in millimetres:
 *
 * - `led`: a 5 mm LED on its side, clear of the table: its rim is 5.8 mm across, and it is 8.6 mm long.
 * - `can`: an electret microphone, 9.7 mm across and 4.5 mm high (CUI, CMA-4544PF-W).
 * - `hall`: 4.1 by 3 mm and 1.5 mm thick on three legs 1.27 mm apart (Allegro, A3144 in its UA package).
 * - `reed`: a glass tube 12.7 mm long and 1.8 mm across, its leads 0.5 mm (Littelfuse, MDSR-7).
 * - `eye`: a TCRT5000, 10.2 by 5.8 mm and 7 mm high (vishay.com/docs/83760/tcrt5000.pdf, page 4). On
 *   the real module it is under the board and looks down; here it is on top, where it is seen.
 * - `shaken`: an SW-420, 5.5 mm across and 13 mm long, measured off the picture in umsk, Vibration Sensor Module.
 */
export const HEADS = {
	led: { rim: 2.9, radius: 2.5, length: 8.6, axis: 1.4, apart: 6.2 },
	can: { radius: 4.85, height: 4.5, y: 5.1 },
	hall: { w: 4.1, h: 3, thick: 1.5, legs: 1.27, out: 2 },
	reed: { length: 12.7, radius: 0.9, axis: 2.2, y: 3, overlap: 1.2, gap: 0.55 },
	eye: { w: 10.2, h: 5.8, body: 4.6, height: 7, apart: 4.6, dome: 1.75, y: 4.4 },
	shaken: { length: 13, radius: 2.75, y: 3.4 }
} as const;

/** The two blades of a reed switch, from the middle of the tube, in millimetres: apart until a magnet closes them. */
export function reedBlades(closed: boolean): Array<{ from: Vec2; to: Vec2 }> {
	const { length, overlap, gap } = HEADS.reed;
	return [-1, 1].map((side) => ({ from: { x: (side * length) / 2, y: 0 }, to: { x: -side * overlap, y: side * (closed ? 0.15 : gap) } }));
}

/**
 * The plate on two wires beside its board. The fork is 60 by 20 mm and the
 * plate for rain 54 by 40 mm, as shops list them.
 */
export const PLATES = {
	soil: { w: 20, h: 60, y: -4, thick: 1.6, bodyColour: '#363b45', track: '#c9ccd2' },
	rain: { w: 40, h: 54, y: -4, thick: 1.6, bodyColour: '#2b2f37', track: '#d9a07c' }
} as const;
export type Plated = keyof typeof PLATES;
/** The plug on each end of its wires. */
export const PLUG = [5.4, 2.6] as const;

/** The middle of a plate across, from the middle of the module: the board first, then 6 mm for the wires. */
const plateX = (head: Plated, middle: number) => middle + 7 + 6 + PLATES[head].w / 2;

/** A plate's edge, and what is plated on it, in table units. */
export function platePlaces(head: Plated, count: number): { outline: Vec2[]; bounds: Rect; tracks: Rect[]; pins: Vec2[] } {
	const { w, h, y } = PLATES[head];
	const x = plateX(head, middleOf(count));
	const [left, right, top, bottom] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2];
	const at = (points: ReadonlyArray<readonly [number, number]>) => points.map(([px, py]) => ({ x: px * MM, y: py * MM }));
	const bounds = about(x, y, w, h);
	const pins = at([-1.27, 1.27].map((dx) => [x + dx, top + 2.2] as const));
	if (head === 'soil') {
		// Two prongs with a point each, 6 mm wide.
		const [prong, neck, point] = [6, top + 17, bottom - 5];
		return {
			outline: at([[left, top], [right, top], [right, point], [right - prong / 2, bottom], [right - prong, point], [right - prong, neck], [left + prong, neck], [left + prong, point], [left + prong / 2, bottom], [left, point]]),
			bounds,
			tracks: [-1, 1].map((side) => about(x + side * (w / 2 - prong / 2), (neck - 6 + point) / 2, prong - 2, point - neck + 6)),
			pins
		};
	}
	// Two combs, each with its teeth between the other's.
	const [from, to] = [top + 7, bottom - 4];
	const [teeth, step] = [14, 2.5];
	return {
		outline: at([[left, top], [right, top], [right, bottom], [left, bottom]]),
		bounds,
		tracks: [
			about(x, from, (teeth - 1) * step + 1.3, 1.2),
			about(x, to, (teeth - 1) * step + 1.3, 1.2),
			...Array.from({ length: teeth }, (_, i) => about(x + (i - (teeth - 1) / 2) * step, (from + to) / 2 + (i % 2 ? 1 : -1), 1.3, to - from - 2.4))
		],
		pins
	};
}

/** The two wires from a board to its plate, over the end of each. */
export function plateWires(head: Plated, count: number): Array<{ way: Cable; colour: string }> {
	const { middle, top } = sensorPlaces(head, count);
	// One wire bends inside the other, so the left end of one is the right end of the plate's.
	return platePlaces(head, count).pins.reverse().map((pin, i) => {
		const x = (middle + (i ? 1.27 : -1.27)) * MM;
		// The outer one of the bend is the one that starts on the left.
		const over = (i ? 3.5 : 8.5) * MM;
		return {
			colour: i ? '#2b2e35' : '#c8342b',
			way: [
				[x, (top + 1.8) * MM],
				[x, Math.min(pin.y, (top + 1.8) * MM) - over],
				[pin.x - (i ? 5 : 7) * MM, pin.y - over * 0.5],
				[pin.x, pin.y]
			]
		};
	});
}

/** A sensor on a comparator's board: `legs` from the left, and the names of its two lights. */
export function sensorModule(head: SensorHead, legs: readonly string[], [power, output]: readonly [string, string] = ['PWR', 'DO']): Module {
	const places = sensorPlaces(head, legs.length);
	const { middle, top, bottom, board, trimmer, chip, small } = places;
	const narrow = board.w < 14 * MM;
	// Over the names of the pins.
	const screw = bottom - (narrow ? 8.2 : 8.8);
	// Far enough from the pins to be seen over what is plugged on them. A name is printed to the right of its light.
	const lit = bottom - (narrow ? 10.9 : 11.4);
	const [left, right] = narrow ? [-3.8, 0.6] : [-5, 2.6];
	const paint: Paint[] = [BLUE, '#2f5fa8', BOARD_COLOURS.knob, BOARD_COLOURS.chip, ...small.map(() => '#b59a74'), HOLE];
	const strokes = [box(board), box(trimmer), ring((trimmer.x + trimmer.w / 2) / MM, (trimmer.y + trimmer.h / 2) / MM, 2.2), box(chip), ...small.map(({ x, y }) => box({ x: x - 5, y: y - 8, w: 10, h: 16 })), hole(middle, screw, narrow ? 1.2 : 1.5)];
	const plate = head === 'soil' || head === 'rain' ? platePlaces(head, legs.length) : null;
	let body: Rect = board;
	/** How far over the end of the board its head reaches. */
	const reach = (by: number, half = board.w / 2 / MM) => (body = about(middle, (top - by + bottom) / 2, Math.max(2 * half, board.w / MM), bottom - top + by));

	if (plate) {
		const { bodyColour, track } = PLATES[head as Plated];
		const wires = plateWires(head as Plated, legs.length);
		paint.push(bodyColour, BOARD_COLOURS.header, BOARD_COLOURS.header, ...plate.tracks.map(() => track), ...wires.map(({ colour }) => [colour, 7] as const));
		strokes.push(outlined(plate.outline), box(about(middle, top + 1.8, ...PLUG)), box(about((plate.pins[0].x + plate.pins[1].x) / 2 / MM, plate.pins[0].y / MM, ...PLUG)), ...plate.tracks.map(box), ...wires.map(({ way: [a, b, c, d] }) => `M${a} C${b} ${c} ${d}`));
		const y = Math.min(plate.bounds.y, board.y) - 5 * MM;
		body = { x: board.x, y, w: plate.bounds.x + plate.bounds.w - board.x, h: Math.max(plate.bounds.y + plate.bounds.h, board.y + board.h) - y };
	} else if (head === 'flame' || head === 'obstacle') {
		const { rim, radius, length, apart } = HEADS.led;
		for (const x of head === 'flame' ? [middle] : [middle - apart / 2, middle + apart / 2]) {
			const [base, tip] = [top - 0.4, top - 0.4 - length];
			// The one that listens is dark, and the one that lights an obstacle clear.
			const lens = head === 'obstacle' && x < middle ? '#b9c4d6' : '#23262e';
			paint.push(lens, lens, LEG, LEG);
			strokes.push(box(about(x, base - 0.5, 2 * rim, 1)), `M${(x - radius) * MM} ${(base - 1) * MM} V${(tip + radius) * MM} A${radius * MM} ${radius * MM} 0 0 1 ${(x + radius) * MM} ${(tip + radius) * MM} V${(base - 1) * MM} Z`, line([x - 1.27, base], [x - 1.27, top + 3]), line([x + 1.27, base], [x + 1.27, top + 3]));
		}
		reach(length + 0.4);
	} else if (head === 'sound') {
		const { radius, y } = HEADS.can;
		paint.push(BOARD_COLOURS.shell, '#1a1c20');
		strokes.push(ring(middle, top + y, radius), ring(middle, top + y, radius - 0.9));
	} else if (head === 'hall') {
		const { w, h, legs: step, out: far } = HEADS.hall;
		paint.push(BOARD_COLOURS.chip, LEG, LEG, LEG);
		strokes.push(box(about(middle, top - far - h / 2, w, h)), ...[-1, 0, 1].map((i) => line([middle + i * step, top - far], [middle + i * step, top + 2.6])));
		reach(far + h);
	} else if (head === 'reed') {
		const { length, radius, y } = HEADS.reed;
		paint.push('#7f9a90');
		strokes.push(box(about(middle, top + y, length, 2 * radius)));
	} else if (head === 'line') {
		const { w, h, y, apart, dome } = HEADS.eye;
		paint.push(BOARD_COLOURS.chip, '#5d6f9a', '#0c0d10');
		strokes.push(box(about(middle, top + y, w, h)), ...[-1, 1].map((side) => ring(middle + (side * apart) / 2, top + y, dome)));
	} else {
		const { length, radius, y } = HEADS.shaken;
		paint.push(BOARD_COLOURS.shell);
		strokes.push(box(about(middle, top + y, length, 2 * radius)));
	}
	return {
		pins: row(legs, bottom - 2),
		lead: 0,
		faces: 'y',
		silkscreen: printed(legs),
		largeNames: true,
		inset: 11,
		printSize: 6,
		body,
		...(plate && { covers: [board, plate.bounds] }),
		lights: [
			{ name: power, x: (middle + right) * MM, y: lit * MM, colour: 'red' },
			{ name: output, x: (middle + left) * MM, y: lit * MM, colour: 'green' }
		],
		colour: BLUE,
		tints: [{ path: box({ ...chip, y: chip.y + 8, h: chip.h - 16 }), colour: BOARD_COLOURS.chip }],
		tops: [{ rect: { x: chip.x + 3, y: chip.y + 11, w: chip.w - 6, h: chip.h - 22 }, height: SO8_HEIGHT }],
		art: {
			paint,
			strokes,
			fills: [],
			print: [
				{ x: chip.x + chip.w / 2, y: chip.y + chip.h / 2, text: 'LM393', size: 7 }
			]
		}
	};
}

// ---- gas -----------------------------------------------------------------

/**
 * An MQ-2 on a board 32 by 20 mm (umsk, Gas/Smoke Sensor Module). The sensor is
 * 19 mm across and stands 16 mm over its board, by the drawing in
 * universal-solder.ca, 26170, page 2. Its chip and trimmer are under the board.
 */
export const GAS = { w: 20, h: 32, y: -5.4, radius: 9.5, rim: 5.4, step: [7.9, 7.4], mesh: [7.7, 6.2], height: 15.7 } as const;

export function gasModule(legs: readonly string[], [power, output]: readonly [string, string] = ['PWR', 'DO']): Module {
	const middle = middleOf(legs.length);
	const board = about(middle, 0, GAS.w, GAS.h);
	return {
		pins: row(legs, 14),
		lead: 0,
		faces: 'y',
		silkscreen: printed(legs),
		largeNames: true,
		inset: 11,
		printSize: 6,
		body: board,
		lights: [
			{ name: power, x: (middle + 6.4) * MM, y: 7.6 * MM, colour: 'red' },
			{ name: output, x: (middle - 6.4) * MM, y: 7.6 * MM, colour: 'green' }
		],
		colour: BLUE,
		art: {
			paint: [BLUE, BOARD_COLOURS.shell, '#8f959e', '#6a7079', HOLE, HOLE],
			strokes: [box(board), ring(middle, GAS.y, GAS.radius), ring(middle, GAS.y, GAS.mesh[0]), ring(middle, GAS.y, GAS.mesh[1]), ...[-1, 1].map((side) => hole(middle + side * 8, 13.8, 1.3))],
			fills: [],
			print: [
				{ x: middle * MM, y: 7.4 * MM, text: 'MQ-2', size: 10 },
			]
		}
	};
}

// ---- water level ---------------------------------------------------------

/** A water level sensor, 65 by 20 mm (Iduino, SE045), with ten bare tracks: every other one is joined to the supply. */
export const WATER = { w: 20, h: 65, tracks: { from: -31, to: 8, count: 10, step: 1.8, wide: 0.9 } } as const;

export const waterTracks = (): Rect[] => {
	const { from, to, count, step, wide } = WATER.tracks;
	return Array.from({ length: count }, (_, i) => about((i - (count - 1) / 2) * step, (from + to) / 2, wide, to - from));
};

export function waterModule(legs: readonly string[], power = 'PWR'): Module {
	const board = about(0, 0, WATER.w, WATER.h);
	return {
		pins: row(legs, 30.5),
		lead: 0,
		faces: 'y',
		silkscreen: printed(legs),
		largeNames: true,
		inset: 11,
		printSize: 8,
		body: board,
		lights: [{ name: power, x: 6 * MM, y: 18 * MM, colour: 'red' }],
		colour: '#a8282e',
		art: {
			paint: ['#a8282e', ...waterTracks().map(() => '#c9ccd2'), HOLE, HOLE],
			strokes: [box(board), ...waterTracks().map(box), ...[-1, 1].map((side) => hole(side * 7.4, 28.8, 1.6))],
			fills: [],
			print: [
				{ x: 0, y: 11.6 * MM, text: 'WATER LEVEL', size: 9 },
			]
		}
	};
}

// ---- touch ---------------------------------------------------------------

/** A TTP223 touch pad: 24 mm square, its pad 11 mm across (AZ-Delivery, TTP223B). The rest is by the picture in ultimate-sensor-kit, Touch Sensor Module. */
export const TOUCH = { side: 24, pad: { y: -3.6, radius: 5.5 }, chip: about(-7.4, 6, 2.9, 2.8) } as const;

export function touchModule(legs: readonly string[], output = 'OUT'): Module {
	const board = about(0, 0, TOUCH.side, TOUCH.side);
	const { y, radius } = TOUCH.pad;
	return {
		pins: row(legs, 10),
		lead: 0,
		faces: 'y',
		silkscreen: printed(legs),
		largeNames: true,
		inset: 11,
		printSize: 7,
		body: board,
		lights: [{ name: output, x: 7.4 * MM, y: 6 * MM, colour: 'red' }],
		colour: BLUE,
		art: {
			paint: [BLUE, ...[0, 1, 2, 3, 4].map(() => ['#dcb863', 3] as const), BOARD_COLOURS.chip, HOLE, HOLE, HOLE, HOLE],
			strokes: [box(board), ...[0, 1, 2, 3, 4].map((i) => ring(0, y, radius - i * 1.1)), box(TOUCH.chip), ...[-1, 1].flatMap((i) => [-1, 1].map((j) => hole(i * 9.8, j * 9.8, 1.1)))],
			fills: [],
			print: [{ x: 0, y: 4 * MM, text: 'TOUCH', size: 9 }]
		}
	};
}

// ---- what is on a sensor -------------------------------------------------

/** The water on a sensor, seen from above in table units: how far it has come up its tracks, or drops on a plate. */
export type Wet = { rects: Rect[]; drops: Array<Vec2 & { r: number }> };

/** `amount` is from 0, dry, to 1. Water comes up from the end that is put in it. */
export function wetOn(sensor: Plated | 'water', amount: number, count = 4): Wet {
	const level = Math.min(Math.max(amount, 0), 1);
	if (level === 0) return { rects: [], drops: [] };
	if (sensor === 'water') {
		const { from, to } = WATER.tracks;
		const [top, high] = [-WATER.h / 2, (to - from) * level + from + WATER.h / 2];
		return { rects: [about(0, top + high / 2, WATER.w, high)], drops: [] };
	}
	const { bounds, tracks } = platePlaces(sensor, count);
	if (sensor === 'soil')
		return { rects: tracks.map(({ x, y, w, h }) => ({ x: x - 1 * MM, y: y + h * (1 - level), w: w + 2 * MM, h: h * level + 0.6 * MM })), drops: [] };
	// Each drop is where the one before it is not: a step round by the golden angle.
	return {
		rects: [],
		drops: Array.from({ length: Math.ceil(level * 24) }, (_, i) => {
			const [angle, far] = [i * 2.39996, Math.sqrt((i + 0.5) / 24)];
			return { x: bounds.x + bounds.w * (0.5 + 0.42 * far * Math.cos(angle)), y: bounds.y + bounds.h * (0.54 + 0.38 * far * Math.sin(angle)), r: (1.1 + 0.35 * (i % 3)) * MM };
		})
	};
}

Object.assign(SHAPES, {
	GAS,
	HEADS,
	PLATES,
	PLUG,
	SO8_HEIGHT,
	TOUCH,
	TRIMMER_HEIGHT,
	WATER,
	platePlaces,
	plateWires,
	reedBlades,
	sensorPlaces,
	waterTracks,
	wetOn
});
