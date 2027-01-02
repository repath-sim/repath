/**
 * The shapes of the modules beside a board that show or measure: the LCDs, the
 * OLED, the matrix, the distance and humidity sensors.
 * They come with the parts' own code: see `schematic/families/`.
 */

import { dht11Module, LCD_SIZES, lcdModule } from '../kits';
import { box, boxOf, circle, MM, onFace, registerLook, registerModule, row, SHAPES, WHITE, type Module } from '../modules';
import { BOARD_COLOURS } from '../colours';
import { DHT_KIND, DHT_LEGS, dhtSlots } from '../../schematic/dht22';
import { LCD2004_KIND, LCD2004_PARALLEL_KIND, LCD_KIND, LCD_LEGS, LCD_PARALLEL_KIND, LCD_PARALLEL_LEGS, LCDS } from '../../schematic/lcd';
import { MATRIX_FACE, MATRIX_KIND, MATRIX_LEGS } from '../../schematic/max7219';
import { OLED_GLASS, OLED_KIND, OLED_LEGS } from '../../schematic/oled';
import { ULTRASONIC_KIND, ULTRASONIC_LEGS } from '../../schematic/ultrasonic';

const CHIP = BOARD_COLOURS.chip;
/** A hole through a board: the dark under it. */
const HOLE = '#101215';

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
		paint: ['#1f7a4a', CHIP, '#22408f', ...Array<string>(4).fill(HOLE)],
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
		paint: ['#2b3a67', '#17181c', CHIP],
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
		paint: ['#1d3f86', '#14161b', '#05070a'],
		strokes: [boxOf(OLED_BOARD_AT), boxOf(OLED_PANEL), boxOf(onFace(OLED_FACE, OLED_GLASS))],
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
		paint: ['#1f4f9a', ...[0, 1].flatMap(() => [BOARD_COLOURS.shell, '#3c4048'])],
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
		paint: ['#1f4f9a', WHITE, ...dhtSlots(DHT_CASE_AT).map(() => '#5a606a')],
		strokes: [boxOf(DHT_BOARD_AT), boxOf(DHT_CASE_AT), ...dhtSlots(DHT_CASE_AT).map(boxOf)],
		fills: [],
		print: [{ x: 0, y: 76, text: 'DHT22', size: 11 }]
	}
};

/** A module drawn to its data sheet, with the glass of its symbol laid over the window in its frame. */
function glassModule(kind: string, part: keyof typeof LCD_SIZES, legs: readonly string[]): Module {
	const { glass } = LCDS[kind];
	const scale = (LCD_SIZES[part].view[0] * MM) / glass.w;
	return { ...lcdModule(part, legs), face: { x: -(glass.x + glass.w / 2) * scale, y: -(glass.y + glass.h / 2) * scale, scale } };
}

registerModule(LCD_KIND, LCD);
registerModule(LCD2004_KIND, glassModule(LCD2004_KIND, '2004', LCD_LEGS));
registerModule(LCD_PARALLEL_KIND, glassModule(LCD_PARALLEL_KIND, '1602', LCD_PARALLEL_LEGS));
registerModule(LCD2004_PARALLEL_KIND, glassModule(LCD2004_PARALLEL_KIND, '2004', LCD_PARALLEL_LEGS));
registerModule(MATRIX_KIND, MATRIX);
registerModule(OLED_KIND, OLED);
registerModule(ULTRASONIC_KIND, ULTRASONIC);
registerModule(DHT_KIND, DHT);
// The other sensor comes on a board of its own.
registerLook(`${DHT_KIND}-DHT11`, dht11Module(DHT_LEGS));

Object.assign(SHAPES, { DHT_CASE_AT, OLED_PANEL });
