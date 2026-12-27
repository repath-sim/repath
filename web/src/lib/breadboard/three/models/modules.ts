/**
 * What stands on the modules beside the board, in each one's own frame: `x`
 * and `z` from its centre, heights above the top of its circuit board. A
 * run lights the displays: the stage paints what each shows on its piece with
 * the role `screen`. A servo's horn stays where every servo starts. Addressable
 * LEDs are in `holder.ts`.
 */

import { DHT_KIND, dhtSlots } from '../../../schematic/dht22';
import { GENERATOR_KIND, GENERATOR_SCREEN, METER_KIND, METER_SCREEN } from '../../../schematic/instruments';
import { LCD_BEZEL, LCD_GLASS, LCD_KIND } from '../../../schematic/lcd';
import { MATRIX_FACE, MATRIX_KIND } from '../../../schematic/max7219';
import { MOTOR_KIND } from '../../../schematic/motor';
import { OLED_GLASS, OLED_KIND } from '../../../schematic/oled';
import { SERVO_BODY, SERVO_BOSS, SERVO_KIND, SERVO_SHAFT } from '../../../schematic/servo';
import { ULTRASONIC_KIND } from '../../../schematic/ultrasonic';
import { PITCH } from '../../board';
import { BOARD_COLOURS } from '../../colours';
import { DHT_CASE_AT, MOTOR_CASE, MOTOR_LEADS, OLED_PANEL, SERVO_CABLE, moduleOf, onFace, type Cable } from '../../modules';
import { slab, type Piece, type PieceMaterial } from '../pieces';
import { MM, PCB_TOP } from '../space';
import type { Standing } from './soldered';

type Rectangle = { x: number; y: number; w: number; h: number };

/** A block over a rectangle of the module's symbol, or over one of the module. */
function block(name: string, r: Rectangle, from: number, to: number, colour: string, material: PieceMaterial = 'plastic'): Standing {
	return {
		name,
		box: [r.x, r.y, r.x + r.w, r.y + r.h],
		from,
		to,
		pieces: [{ ...slab(r.x, r.y, r.w, r.h, from, to, colour, 0.3 * MM), material }]
	};
}

/** The same for a display, whose top is what a run is shown on. */
function screen(...of: Parameters<typeof block>): Standing {
	const made = block(...of);
	return { ...made, pieces: made.pieces.map((piece) => ({ ...piece, role: 'screen' as const })) };
}

const lcdFace = moduleOf(LCD_KIND)!.face!;
const matrixFace = moduleOf(MATRIX_KIND)!.face!;
const oledFace = moduleOf(OLED_KIND)!.face!;
const servoFace = moduleOf(SERVO_KIND)!.face!;

const servoCase = onFace(servoFace, SERVO_BODY);
const shaft = { x: servoFace.x + SERVO_SHAFT.x * servoFace.scale, y: servoFace.y };
const SERVO_BLUE = '#2f5fa8';
/** The case stands on the table, not on a circuit board. */
const TABLE = -PCB_TOP;

/** Points along one of a module's wires. */
const CABLE_STEPS = 16;

/**
 * A module's own wire: round and in its plastic, over the way the flat view
 * draws it, at one height where it leaves and another where it arrives. In
 * between it hangs down towards `sag`.
 */
function cable(name: string, way: Cable, from: number, to: number, sag: number, radius: number, colour: string): Standing {
	const path = Array.from({ length: CABLE_STEPS + 1 }, (_, i): [number, number, number] => {
		const t = i / CABLE_STEPS;
		const mix = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
		const [x, z] = [0, 1].map((k) => way.reduce((sum, point, j) => sum + point[k] * mix[j], 0));
		const along = from + (to - from) * t;
		return [x, along + (Math.min(sag, along) - along) * 4 * t * (1 - t), z];
	});
	const [xs, heights, zs] = [0, 1, 2].map((k) => path.map((p) => p[k]));
	return {
		name,
		box: [Math.min(...xs) - radius, Math.min(...zs) - radius, Math.max(...xs) + radius, Math.max(...zs) + radius],
		from: Math.min(...heights) - radius,
		to: Math.max(...heights) + radius,
		pieces: [{ shape: 'tube', geometry: { path, radius, sides: 8 }, at: { position: [0, 0, 0] }, material: 'plastic', colour }]
	};
}

/** An SG90's three, brown, red and orange; a small motor's two, red and black. */
const SERVO_WIRES = ['#7a4a2a', '#c8342b', '#e8861f'];
const MOTOR_WIRES = ['#c8342b', '#26282c'];

function servo(): Standing[] {
	const boss = SERVO_BOSS * servoFace.scale;
	const top = 22.5 * MM;
	const round: Piece = {
		shape: 'cylinder',
		geometry: { radius: boss, height: 4 * MM, sides: 24 },
		at: { position: [shaft.x, TABLE + top + 2 * MM, shaft.y] },
		material: 'plastic',
		colour: SERVO_BLUE
	};
	const ears = { x: servoCase.x - 36, y: servoCase.y + 6, w: servoCase.w + 72, h: servoCase.h - 12 };
	const horn = { x: shaft.x - 9, y: shaft.y - 63, w: 18, h: 76 };
	return [
		block('case', servoCase, TABLE, TABLE + top, SERVO_BLUE),
		block('ears', ears, TABLE + 16 * MM, TABLE + 18.5 * MM, SERVO_BLUE),
		{ name: 'boss', box: [shaft.x - boss, shaft.y - boss, shaft.x + boss, shaft.y + boss], from: TABLE + top, to: TABLE + top + 4 * MM, pieces: [round] },
		block('horn', horn, TABLE + top + 4 * MM, TABLE + top + 6 * MM, '#e8eaee'),
		// Flat cable, a millimetre a wire: out of the plug on its board, and into the case low on its side.
		...SERVO_CABLE.map((way, i) => cable(`cable-${i}`, way, 0.6 * MM, TABLE + 5 * MM, TABLE + 0.6 * MM, 0.55 * MM, SERVO_WIRES[i]))
	];
}

/** One of an HC-SR04's transducers: a steel can 16 mm across and 12 mm high, a dark mesh in its mouth. */
function can(name: string, x: number): Standing {
	const [y, radius, height] = [-12, 63, 12 * MM];
	const round = (r: number, from: number, to: number, colour: string, material: PieceMaterial): Piece => ({
		shape: 'cylinder',
		geometry: { radius: r, height: to - from, sides: 32 },
		at: { position: [x, (from + to) / 2, y] },
		material,
		colour
	});
	return {
		name,
		box: [x - radius, y - radius, x + radius, y + radius],
		from: 0,
		to: height,
		pieces: [round(radius, 0, height, BOARD_COLOURS.shell, 'metal'), round(radius - 10, height, height + 0.1 * MM, BOARD_COLOURS.chip, 'plastic')]
	};
}

/** A DHT22's white case, 7.7 mm high, with the dark of its slots in the top. */
function dht(): Standing[] {
	const top = 7.7 * MM;
	const case_ = block('case', DHT_CASE_AT, 0, top, '#e8eaee');
	const slots = dhtSlots(DHT_CASE_AT).map((r) => ({
		...slab(r.x, r.y, r.w, r.h, top, top + 0.1 * MM, BOARD_COLOURS.chip, 0),
		material: 'plastic' as const
	}));
	return [{ ...case_, to: top + 0.1 * MM, pieces: [...case_.pieces, ...slots] }];
}

/**
 * An instrument, until it has a body of its own: a box short of its row of
 * sockets, and its glass on top, where the run paints the reading (role
 * `screen`).
 */
function instrument(kind: string, glass: Rectangle, height: number, colour: string): Standing[] {
	const { body, face, pins } = moduleOf(kind)!;
	const short = Math.min(...Object.values(pins).map((pin) => pin.y)) - 2 * PITCH;
	const top = height - PCB_TOP;
	return [
		block('case', { ...body, h: short - body.y }, 0, top, colour),
		screen('glass', onFace(face!, glass), top, top + 0.2 * MM, '#10160f', 'gloss')
	];
}

/** What stands on each kind of module. */
export const MODULE_STANDING: Readonly<Record<string, readonly Standing[]>> = {
	[METER_KIND]: instrument(METER_KIND, METER_SCREEN, 27 * MM, '#d9a21b'),
	[GENERATOR_KIND]: instrument(GENERATOR_KIND, GENERATOR_SCREEN, 40 * MM, '#d5d7da'),
	[LCD_KIND]: [
		block('bezel', onFace(lcdFace, LCD_BEZEL), 0, 7 * MM, BOARD_COLOURS.chip),
		screen('glass', onFace(lcdFace, LCD_GLASS), 7 * MM, 7.2 * MM, '#22408f', 'gloss')
	],
	[MATRIX_KIND]: [
		screen('matrix', onFace(matrixFace, MATRIX_FACE), 0, 12 * MM, BOARD_COLOURS.chip, 'gloss'),
		block('driver', { x: -116, y: 104, w: 232, h: 44 }, 0, 4 * MM, BOARD_COLOURS.chip)
	],
	[OLED_KIND]: [
		block('panel', OLED_PANEL, 0, 1.45 * MM, '#0d1014', 'gloss'),
		screen('dots', onFace(oledFace, OLED_GLASS), 1.45 * MM, 1.5 * MM, '#07090c', 'gloss')
	],
	[SERVO_KIND]: servo(),
	[DHT_KIND]: dht(),
	[ULTRASONIC_KIND]: [can('T', -102), can('R', 102)],
	// The can lies on the table, 15 mm high, with the shaft out of the middle of its end.
	[MOTOR_KIND]: [
		block('case', { ...MOTOR_CASE, w: 200 }, TABLE, TABLE + 15 * MM, BOARD_COLOURS.shell, 'metal'),
		block('shaft', { x: MOTOR_CASE.x - 63, y: MOTOR_CASE.y + 57, w: 63, h: 16 }, TABLE + 6.5 * MM, TABLE + 8.5 * MM, BOARD_COLOURS.shell, 'metal'),
		...MOTOR_LEADS.map((way, i) => cable(`lead-${i}`, way, 0.6 * MM, TABLE + 6 * MM, TABLE + 0.7 * MM, 0.65 * MM, MOTOR_WIRES[i]))
	],
	// Short of the names by the sockets.
	relay: [block('case', { x: -75, y: -98, w: 150, h: 120 }, 0, 15.5 * MM, '#2459a8')]
};
