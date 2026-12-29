/**
 * What stands on the modules beside the board, in each one's own frame: `x`
 * and `z` from its centre, heights above the top of its circuit board. A
 * run lights the displays: the stage paints what each shows on its piece with
 * the role `screen`. A servo's horn stays where every servo starts. Addressable
 * LEDs are in `holder.ts`, and the two instruments in `instruments.ts`.
 */

import { RELAY_MODULE_KIND } from '../../../schematic/relay-module';
import { dht11Standing, l298nStanding, lcdStanding, matrix1088Standing, mb102Standing, relayStanding, remoteStanding, stepperShaft, stepperShaftStanding, stepperStanding, tm1637Standing } from './kits';
import { LEDMATRIX_KIND } from '../../../schematic/led-matrix';
import { COMPARATOR_SENSORS } from '../../../schematic/comparator-sensors';
import { gasStanding, reedPieces, sensorStanding, touchMarks, touchStanding, waterStanding, wetPieces } from './sensors';
import { TOUCH_KIND, WATER_KIND } from '../../../schematic/pad-sensors';
import { TM1637_KIND } from '../../../schematic/tm1637';
import { STEPPER_KIND } from '../../../schematic/stepper-motor';
import { IR_REMOTE_KIND } from '../../../schematic/infrared';
import { I2C_MASTER_KIND, SPI_MASTER_KIND } from '../../../schematic/adapter';
import { DHT_KIND, dhtSlots } from '../../../schematic/dht22';
import { COUNTER_KIND, COUNTER_SCREEN, GENERATOR_KIND, METER_KIND, PATTERN_KIND, SUPPLY_KIND, TRACER_KIND, WATTMETER_KIND, WATTMETER_SCREEN } from '../../../schematic/instruments';
import { LCD_KIND, LCD2004_KIND, LCD_PARALLEL_KIND, LCD2004_PARALLEL_KIND, LCDS } from '../../../schematic/lcd';
import { MATRIX_FACE, MATRIX_KIND } from '../../../schematic/max7219';
import { MOTOR_KIND } from '../../../schematic/motor';
import { OLED_GLASS, OLED_KIND } from '../../../schematic/oled';
import { SERVO360_KIND, SERVO_BODY, SERVO_BOSS, SERVO_KIND, SERVO_SHAFT } from '../../../schematic/servo';
import { ULTRASONIC_KIND } from '../../../schematic/ultrasonic';
import { PITCH } from '../../board';
import { BOARD_COLOURS } from '../../colours';
import { moduleOf, onFace, roundRect, SHAPES } from '../../modules';
import { SKIN, moved, slab, turned, type Piece, type PieceMaterial } from '../pieces';
import { INKS } from '../inks';
import { MM, PCB_TOP } from '../space';
import { HAND_STANDING } from './hands';
import { bench, display, generator, meter, supply } from './instruments';
import { cable, lazily, usbSocket, type Standing } from './soldered';

export { capPieces, handMarks } from './hands';
export { dialPieces } from './instruments';
export { relayArm } from './kits';
export { reedPieces, touchMarks, wetPieces };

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

/** Where the symbol is on a module: what stands on it is over what the symbol draws. */
const faceOf = (kind: string) => moduleOf(kind)!.face!;

const SERVO_BLUE = '#2f5fa8';
/** The case stands on the table, not on a circuit board. */
const TABLE = -PCB_TOP;

/** An SG90's three, brown, red and orange; a small motor's two, red and black. */
const SERVO_WIRES = ['#7a4a2a', '#c8342b', '#e8861f'];
const MOTOR_WIRES = ['#c8342b', '#26282c'];

function servo(): Standing[] {
	const face = faceOf(SERVO_KIND);
	const servoCase = onFace(face, SERVO_BODY);
	const shaft = { x: face.x + SERVO_SHAFT.x * face.scale, y: face.y };
	const boss = SERVO_BOSS * face.scale;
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
		...SHAPES.SERVO_CABLE.map((way, i) => cable(`cable-${i}`, way, 0.6 * MM, TABLE + 5 * MM, TABLE + 0.6 * MM, 0.55 * MM, SERVO_WIRES[i]))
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

/** A bus master's case, as high as the header that is sunk in its near end, with a USB socket out of the other. */
function master(kind: string, shape: Pick<typeof SHAPES.MASTER_CASE, 'middle' | 'body' | 'round' | 'header' | 'height' | 'usb'> = SHAPES.MASTER_CASE): Standing[] {
	const { middle, body, round, header, height, usb } = shape;
	const xs = Object.values(moduleOf(kind)!.pins).map(({ x }) => x);
	const slot = { from: Math.min(...xs) - PITCH / 2 - SKIN, to: Math.max(...xs) + PITCH / 2 + SKIN, back: header - PITCH / 2 - SKIN };
	const near = body.y + body.h;
	// From its near right corner, round to the left one, and in round the header.
	const corners = roundRect(body, round);
	const start = corners.findIndex((p, i) => [p, corners[(i + 1) % corners.length]].every(({ y }) => near - y < 1e-6)) + 1;
	const outline = [...corners.slice(start), ...corners.slice(0, start), ...[[slot.to, near], [slot.to, slot.back], [slot.from, slot.back], [slot.from, near]].map(([x, y]) => ({ x, y }))];
	const long = 2 * usb.out;
	const socket = usbSocket({
		box: [-long / 2, -usb.w / 2, long / 2, usb.w / 2],
		height: usb.h,
		sill: 0.3 * MM,
		wall: 0.3 * MM,
		cut: 0.55 * MM,
		// Just out of the case, whose end is behind it.
		back: -0.15 * MM,
		tongue: { inset: 0.4 * MM, half: 3.3 * MM, from: 1.25 * MM, to: 1.95 * MM, colour: INKS.black }
	});
	return [
		{
			name: 'case',
			box: [body.x, body.y, body.x + body.w, slot.back],
			from: 0,
			to: height,
			pieces: [{ shape: 'extrude', geometry: { outline, depth: height, bevel: 0.5 * MM }, at: { position: [0, 0, 0] }, material: 'plastic', colour: '#d3d6da' }]
		},
		{
			name: 'usb',
			box: [middle - usb.w / 2, body.y - usb.out, middle + usb.w / 2, body.y + usb.out],
			from: usb.from,
			to: usb.from + usb.h,
			pieces: socket.pieces.map((piece) => moved(turned(piece, 90), [middle, usb.from, body.y]))
		}
	];
}

/** The same case with the glass of an instrument on it, a pattern generator's or a curve tracer's. Its frame is over the line that is printed there. */
const glazed = (kind: string, shape: typeof SHAPES.PATTERN_CASE): Standing[] => [...master(kind, shape), ...display(moduleOf(kind)!, shape.screen, SHAPES.adapterBezel(shape, 8), shape.height, '#08140f')];

/** A DHT22's white case, 7.7 mm high, with the dark of its slots in the top. */
function dht(): Standing[] {
	const top = 7.7 * MM;
	const case_ = block('case', SHAPES.DHT_CASE_AT, 0, top, '#e8eaee');
	const slots = dhtSlots(SHAPES.DHT_CASE_AT).map((r) => ({
		...slab(r.x, r.y, r.w, r.h, top, top + 0.1 * MM, BOARD_COLOURS.chip, 0),
		material: 'plastic' as const
	}));
	return [{ ...case_, to: top + 0.1 * MM, pieces: [...case_.pieces, ...slots] }];
}

/** A reed switch's glass with its blades in it, open as it is with no magnet. */
function bladed(standing: Standing[], count: number): Standing[] {
	return count === 0 ? standing : standing.map((thing) => (thing.name === 'reed' ? { ...thing, pieces: [...thing.pieces, ...reedPieces(false, count)] } : thing));
}

/** The shaft of a stepper motor turned so far, in the order its pieces stand. */
export const stepperTurned = (degrees: number): Piece[] => stepperShaft(degrees);

/** What stands on each kind of module. */
export const MODULE_STANDING: Readonly<Record<string, readonly Standing[]>> = lazily<readonly Standing[]>({
	...HAND_STANDING,
	[METER_KIND]: () => meter(),
	[GENERATOR_KIND]: () => generator(),
	[SUPPLY_KIND]: () => supply(1),
	[`${SUPPLY_KIND}-2`]: () => supply(2),
	[COUNTER_KIND]: () => bench(COUNTER_KIND, COUNTER_SCREEN),
	[WATTMETER_KIND]: () => bench(WATTMETER_KIND, WATTMETER_SCREEN),
	[LCD_KIND]: () => [
		block('bezel', onFace(faceOf(LCD_KIND), LCDS[LCD_KIND].bezel), 0, 7 * MM, BOARD_COLOURS.chip),
		screen('glass', onFace(faceOf(LCD_KIND), LCDS[LCD_KIND].glass), 7 * MM, 7.2 * MM, '#22408f', 'gloss')
	],
	[LCD2004_KIND]: () => lcdStanding('2004'),
	[LCD_PARALLEL_KIND]: () => lcdStanding('1602'),
	[LCD2004_PARALLEL_KIND]: () => lcdStanding('2004'),
	[MATRIX_KIND]: () => [
		screen('matrix', onFace(faceOf(MATRIX_KIND), MATRIX_FACE), 0, 12 * MM, BOARD_COLOURS.chip, 'gloss'),
		block('driver', { x: -116, y: 104, w: 232, h: 44 }, 0, 4 * MM, BOARD_COLOURS.chip)
	],
	[I2C_MASTER_KIND]: () => master(I2C_MASTER_KIND),
	[SPI_MASTER_KIND]: () => master(SPI_MASTER_KIND),
	[PATTERN_KIND]: () => glazed(PATTERN_KIND, SHAPES.PATTERN_CASE),
	[TRACER_KIND]: () => glazed(TRACER_KIND, SHAPES.TRACER_CASE),
	[OLED_KIND]: () => [
		block('panel', SHAPES.OLED_PANEL, 0, 1.45 * MM, '#0d1014', 'gloss'),
		screen('dots', onFace(faceOf(OLED_KIND), OLED_GLASS), 1.45 * MM, 1.5 * MM, '#07090c', 'gloss')
	],
	[SERVO_KIND]: () => servo(),
	[SERVO360_KIND]: () => servo(),
	[DHT_KIND]: () => dht(),
	[`${DHT_KIND}-DHT11`]: () => dht11Standing(),
	[RELAY_MODULE_KIND]: () => relayStanding(),
	l298n: () => l298nStanding(),
	mb102: () => mb102Standing(),
	[LEDMATRIX_KIND]: () => matrix1088Standing(),
	[TM1637_KIND]: () => tm1637Standing(),
	[STEPPER_KIND]: () => [...stepperStanding(), stepperShaftStanding()],
	[IR_REMOTE_KIND]: () => remoteStanding(),
	...Object.fromEntries(
		Object.entries(COMPARATOR_SENSORS).map(([kind, { head, legs }]) => [kind, () => (head === 'gas' ? gasStanding(legs.length) : bladed(sensorStanding(head, legs.length), head === 'reed' ? legs.length : 0))])
	),
	[WATER_KIND]: () => waterStanding(),
	[TOUCH_KIND]: () => touchStanding(),
	[ULTRASONIC_KIND]: () => [can('T', -102), can('R', 102)],
	// The can lies on the table, 15 mm high, with the shaft out of the middle of its end.
	[MOTOR_KIND]: () => [
		block('case', { ...SHAPES.MOTOR_CASE, w: 200 }, TABLE, TABLE + 15 * MM, BOARD_COLOURS.shell, 'metal'),
		block('shaft', { x: SHAPES.MOTOR_CASE.x - 63, y: SHAPES.MOTOR_CASE.y + 57, w: 63, h: 16 }, TABLE + 6.5 * MM, TABLE + 8.5 * MM, BOARD_COLOURS.shell, 'metal'),
		...SHAPES.MOTOR_LEADS.map((way, i) => cable(`lead-${i}`, way, 0.6 * MM, TABLE + 6 * MM, TABLE + 0.7 * MM, 0.65 * MM, MOTOR_WIRES[i]))
	],
	// Short of the names by the sockets.
	relay: () => [block('case', { x: -75, y: -98, w: 150, h: 120 }, 0, 15.5 * MM, '#2459a8')]
});
