/**
 * What stands on the modules of an Arduino kit, with the sizes of `kits.ts`:
 * from the middle of each, and heights above the top of its circuit board.
 * What a run changes is made for a state, as the same pieces in the same order.
 */

import type { Rect } from '../../../canvas/geometry';
import { IR_REMOTE_KIND } from '../../../schematic/infrared';
import { BOARD_COLOURS } from '../../colours';
import type { Lamp } from '../../displays';
import { DHT11, L298N_KIT, MB102_KIT, LCD_HEIGHT, LCD_SIZES, MATRIX_1088, RELAY_ARM, RELAY_KIT, REMOTE, STEPPER, STEPPER_WIRES, TM1637, dht11Slots, lcdBezel, lcdView, matrix1088Lamps, remoteKey, tm1637Lamps, tm1637Level, type Tm1637Shown } from '../../kits';
import { PITCH } from '../../board';
import { INKS } from '../inks';
import { holderPrint, litPrint } from '../labels';
import { SKIN, moved, slab, turned, type Piece, type PieceMaterial } from '../pieces';
import { MM, PCB_TOP, SOCKET_TOP } from '../space';
import { cable, standing, type Standing } from './soldered';

const boxOf = ({ x, y, w, h }: Rect): Standing['box'] => [x, y, x + w, y + h];
const cornersOf = ({ x, y, w, h }: Rect) => [
	{ x, y },
	{ x: x + w, y },
	{ x: x + w, y: y + h },
	{ x, y: y + h }
];

/** A block over a rectangle. */
const block = ({ x, y, w, h }: Rect, from: number, to: number, colour: string, material: PieceMaterial = 'plastic', bevel = 0.3 * MM): Piece => ({ ...slab(x, y, w, h, from, to, colour, bevel), material });

/** A block with holes in its top, each so deep and dark at the bottom. */
function pierced(rect: Rect, holes: readonly Rect[], to: number, deep: number, colour: string): Piece[] {
	return [
		block(rect, 0, to - deep, colour, 'plastic', 0),
		{
			shape: 'extrude',
			geometry: { outline: cornersOf(rect), depth: deep, holes: holes.map(cornersOf) },
			at: { position: [0, to - deep, 0] },
			material: 'plastic',
			colour
		},
		...holes.map((hole) => block(hole, to - deep, to - deep + SKIN, BOARD_COLOURS.chip, 'plastic', 0))
	];
}

/** The openings go through the shell of the case, 0.8 mm of it. */
export function dht11Standing(): Standing[] {
	const { case: shell, height } = DHT11;
	// The ones in its sides are open at the side too, so they are laid over it and not cut.
	const slots = dht11Slots();
	const inside = slots.filter(({ x, w }) => x > shell.x && x + w < shell.x + shell.w);
	const beside = slots.filter((slot) => !inside.includes(slot));
	return [
		standing('case', boxOf(shell), 0, height, [
			...pierced(shell, inside, height, 0.8 * MM, '#2f7fd0'),
			...beside.map((slot) => block({ ...slot, x: slot.x + (slot.x > 0 ? SKIN : -SKIN) }, height - 0.8 * MM, height + SKIN / 2, BOARD_COLOURS.chip, 'plastic', 0))
		])
	];
}

/** How far the glass is under the frame round it. */
const RECESS = 0.7 * MM;

/** A frame of black steel round the glass, which a run paints on. */
export function lcdStanding(part: keyof typeof LCD_SIZES): Standing[] {
	const [bezel, view] = [lcdBezel(LCD_SIZES[part]), lcdView(LCD_SIZES[part])];
	const glass = LCD_HEIGHT - RECESS;
	return [
		standing('bezel', boxOf(bezel), 0, LCD_HEIGHT, [
			{
				shape: 'extrude',
				geometry: { outline: cornersOf(bezel), depth: LCD_HEIGHT, holes: [cornersOf(view)], bevel: 0.5 * MM },
				at: { position: [0, 0, 0] },
				material: 'gloss',
				colour: BOARD_COLOURS.chip
			}
		]),
		standing('glass', boxOf(view), 0, glass, [{ ...block(view, 0, glass, '#22408f', 'gloss', 0), role: 'screen' }])
	];
}

/** The terminal's top is level with a header's, so that jumpers go into both the same way. */
const TERMINAL_TOP = SOCKET_TOP - PCB_TOP;

/** What stands on the breadboard supply: its two sockets and its switch. */
export function mb102Standing(): Standing[] {
	const { jack, usb, switch: button } = MB102_KIT;
	return [
		standing('jack', boxOf(jack), 0, 11 * MM, [block(jack, 0, 11 * MM, BOARD_COLOURS.chip, 'plastic', 0.8 * MM)]),
		standing('usb', boxOf(usb), 0, 8 * MM, [block(usb, 0, 8 * MM, INKS.steel, 'metal')]),
		standing('switch', boxOf(button), 0, 6 * MM, [block(button, 0, 6 * MM, '#e8eaee')])
	];
}

/** The L298N's heat sink, fin by fin, and its three screw terminals. */
export function l298nStanding(): Standing[] {
	const { sink, height, motors, supply } = L298N_KIT;
	const base = { ...sink, h: 3 * MM };
	const fins = [0, 1, 2, 3, 4].map((i) => ({ x: sink.x + (i * (sink.w - 2 * MM)) / 4, y: sink.y, w: 2 * MM, h: sink.h }));
	return [
		standing('sink', boxOf(sink), 0, height, [block(base, 0, height, BOARD_COLOURS.chip), ...fins.map((fin) => block(fin, 0, height, BOARD_COLOURS.chip))]),
		...[...motors, supply].map((terminal, i) => standing(`terminal-${i}`, boxOf(terminal), 0, TERMINAL_TOP, [block(terminal, 0, TERMINAL_TOP, '#2f7d5a')]))
	];
}

/** The relay and the screw terminal. What is printed on the relay is the module's own print, on its top. */
export function relayStanding(): Standing[] {
	const { case: relay, height, terminal, wires, screws } = RELAY_KIT;
	const ways = [-1, 0, 1].map((i) => i * 2 * PITCH);
	const mouth = 2.6 * MM;
	return [
		// The arm is where it rests: a run puts it over.
		standing('relay', boxOf(relay), 0, height, [block(relay, 0, height, '#2459a8', 'plastic', 0.6 * MM), relayArm(false)]),
		standing('terminal', boxOf(terminal), 0, TERMINAL_TOP + 0.25 * MM, [
			block(terminal, 0, TERMINAL_TOP, '#2f7d5a'),
			// Dark on its top, as a header's holes are: the socket's own mark is on this.
			...ways.map((y) => block({ x: wires - mouth / 2, y: y - mouth / 2, w: mouth, h: mouth }, TERMINAL_TOP - SKIN, TERMINAL_TOP + SKIN / 2, BOARD_COLOURS.chip, 'plastic', 0)),
			...ways.flatMap((y): Piece[] => [
				{
					shape: 'cylinder',
					geometry: { radius: 1.7 * MM, height: 0.3 * MM, sides: 20 },
					at: { position: [screws, TERMINAL_TOP + 0.05 * MM, y] },
					material: 'metal',
					colour: INKS.steel
				},
				block({ x: screws - 0.25 * MM, y: y - 1.4 * MM, w: 0.5 * MM, h: 2.8 * MM }, TERMINAL_TOP, TERMINAL_TOP + 0.2 * MM + SKIN / 2, INKS.black, 'plastic', 0)
			]),
			// Where one way of it ends and the next begins.
			...[-1, 1].map((i) => block({ x: terminal.x, y: i * PITCH - 0.15 * MM, w: terminal.w, h: 0.3 * MM }, TERMINAL_TOP - SKIN, TERMINAL_TOP + SKIN / 2, BOARD_COLOURS.chip, 'plastic', 0))
		])
	];
}

/** The moving contact in what is printed on the relay: on NO when it is closed, on NC when it is not. */
export function relayArm(closed: boolean): Piece {
	const [from, to] = [RELAY_ARM.from, closed ? RELAY_ARM.closed : RELAY_ARM.open];
	const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
	const half = Math.atan2(dx, dz) / 2;
	return {
		shape: 'box',
		geometry: { size: [0.35 * MM, 0.1 * MM, Math.hypot(dx, dz) * MM] },
		at: { position: [((from[0] + to[0]) / 2) * MM, RELAY_KIT.height + 0.04 * MM, ((from[1] + to[1]) / 2) * MM], quaternion: [0, Math.sin(half), 0, Math.cos(half)] },
		material: 'mark',
		role: 'cap',
		colour: BOARD_COLOURS.silk
	};
}

/** How far an unlit segment is over the face, and a lit one over that. */
const PROUD = 0.05 * MM;
const lampPiece = (outline: Lamp['outline'], from: number, colour: string, material: PieceMaterial): Piece => ({
	shape: 'extrude',
	geometry: { outline: [...outline], depth: PROUD },
	at: { position: [0, from, 0] },
	material,
	colour
});

/** A block with lights on its face, each a piece that says which it is. */
const lampBlock = (rect: Rect, height: number, lamps: readonly Lamp[], off: string): Standing[] => [
	standing('display', boxOf(rect), 0, height + PROUD, [
		block(rect, 0, height, BOARD_COLOURS.chip),
		...lamps.map((lamp) => ({ ...lampPiece(lamp.outline, height, off, 'plastic'), light: lamp.key }))
	])
];
/** What is lit of it, over its face. */
const lampMarks = (height: number, lamps: readonly Lamp[], level: (key: string) => number, ink: (level: number) => string): Piece[] =>
	lamps.flatMap(({ key, outline }) => {
		const lit = level(key);
		return lit > 0 ? [lampPiece(outline, height + PROUD, ink(lit), 'mark')] : [];
	});

export const tm1637Standing = (): Standing[] => lampBlock(TM1637.display, TM1637.height, tm1637Lamps(), '#4a4e57');
export const matrix1088Standing = (): Standing[] => lampBlock(MATRIX_1088.face, MATRIX_1088.height, matrix1088Lamps(), '#7d828b');

/** What is lit of it, over its face: `ink` gives the colour of a light by how lit it is. */
export const tm1637Marks = (shown: Tm1637Shown, ink: (level: number) => string): Piece[] => lampMarks(TM1637.height, tm1637Lamps(), (key) => tm1637Level(shown, key), ink);
/** The same for a matrix: `level` says how lit each light is, by its key. */
export const matrix1088Marks = (level: (key: string) => number, ink: (level: number) => string): Piece[] => lampMarks(MATRIX_1088.height, matrix1088Lamps(), level, ink);

/** The table, from the top of a circuit board. */
const TABLE = -PCB_TOP;

function lathe(x: number, y: number, profile: ReadonlyArray<readonly [number, number]>, colour: string, material: PieceMaterial = 'metal', sides = 36): Piece {
	return { shape: 'lathe', geometry: { profile: profile.map(([r, height]) => ({ x: r, y: height })), sides }, at: { position: [x, 0, y] }, material, colour };
}

/** Dull: as bare metal its face would be as white as the light on it. */
const MOTOR_STEEL = '#a4aab2';

/** The motor on its back on the table, its cable, and what is on its board. */
export function stepperStanding(): Standing[] {
	const { motor, shaft, ears, lid, socket, chip, chipTop } = STEPPER;
	const top = TABLE + motor.height;
	const half = ears.apart / 2;
	/** A strip with a round end at each side, and a hole in each. */
	const end = (side: number) =>
		Array.from({ length: 9 }, (_, i) => {
			const angle = Math.PI * (i / 8 - 0.5);
			return { x: side * (half + ears.radius * Math.cos(angle)), y: motor.y + side * ears.radius * Math.sin(angle) };
		});
	const eye = (side: number) => Array.from({ length: 14 }, (_, i) => ({ x: side * half + ears.hole * Math.cos((i * Math.PI) / 7), y: motor.y + ears.hole * Math.sin((i * Math.PI) / 7) }));
	return [
		standing('motor', [-half - ears.radius, motor.y - motor.radius, half + ears.radius, motor.y + motor.radius], TABLE, top + 1.5 * MM, [
			lathe(motor.x, motor.y, [[motor.radius - 1 * MM, TABLE], [motor.radius, TABLE + 1 * MM], [motor.radius, top - 0.6 * MM], [motor.radius - 0.6 * MM, top], [0, top]], MOTOR_STEEL, 'gloss'),
			{ shape: 'extrude', geometry: { outline: [...end(1), ...end(-1)], depth: 0.8 * MM, holes: [eye(-1), eye(1)] }, at: { position: [0, top - 0.9 * MM, 0] }, material: 'gloss', colour: MOTOR_STEEL },
			lathe(shaft.x, shaft.y, [[shaft.boss, top], [shaft.boss, top + 1.5 * MM], [0, top + 1.5 * MM]], MOTOR_STEEL, 'gloss', 24)
		]),
		standing('lid', boxOf(lid), TABLE + 1.5 * MM, top - 1.5 * MM, [block(lid, TABLE + 1.5 * MM, top - 1.5 * MM, '#2f5fa8')]),
		standing('socket', boxOf(socket), 0, 7 * MM, [block(socket, 0, 7 * MM, '#eceef1')]),
		standing('chip', boxOf(chip), 0, chipTop, [block(chip, 0.5 * MM, chipTop, BOARD_COLOURS.chip)]),
		// Out of the box near the table, and into the back of the connector.
		...STEPPER_WIRES.map(({ way, colour }, i) => cable(`lead-${i}`, way, TABLE + 5 * MM, 4 * MM, TABLE + 1 * MM, 0.6 * MM, colour))
	];
}

/** The shaft as it stands before anything has turned it. */
export function stepperShaftStanding(): Standing {
	const { motor, shaft } = STEPPER;
	const top = TABLE + motor.height;
	return standing('shaft', [shaft.x - shaft.boss, shaft.y - shaft.boss, shaft.x + shaft.boss, shaft.y + shaft.boss], top + 1.5 * MM, top + 10 * MM, stepperShaft(0));
}

/** The shaft with its two flats, and a flag on it, turned so far clockwise from straight up. */
export function stepperShaft(degrees: number): Piece[] {
	const { motor, shaft, flag } = STEPPER;
	const [from, to] = [TABLE + motor.height + 1.5 * MM, TABLE + motor.height + 10 * MM];
	const high = (to - from) / 2;
	const round = Array.from({ length: 24 }, (_, i) => ({ x: Math.min(Math.max(shaft.radius * Math.cos((i * Math.PI) / 12), -shaft.flat), shaft.flat), y: shaft.radius * Math.sin((i * Math.PI) / 12) }));
	const pieces: Piece[] = [
		{ shape: 'extrude', geometry: { outline: round, depth: 2 * high }, at: { position: [0, from, 0] }, material: 'metal', colour: '#d8b24a' },
		block({ x: -flag[1] / 2, y: -flag[0], w: flag[1], h: flag[0] + shaft.radius + 0.8 * MM }, to - 2.4 * MM, to - 0.8 * MM, '#e9edf2')
	];
	return pieces.map((piece) => ({ ...moved(turned(piece, degrees), [shaft.x, 0, shaft.y]), role: 'cap' }));
}

/** The remote on the table: its shell, and the window its light goes out of. */
export function remoteStanding(): Standing[] {
	const { body, height } = REMOTE;
	const top = TABLE + height;
	// Out of the far end, and clear of the case's box.
	const window: Rect = { x: -4 * MM, y: body.y - 0.8 * MM, w: 8 * MM, h: 0.75 * MM };
	return [
		standing('case', boxOf(body), TABLE, top, [block(body, TABLE, top, '#1d2026', 'plastic', 1 * MM)]),
		standing('window', boxOf(window), TABLE + 2 * MM, top - 2 * MM, [block(window, TABLE + 2 * MM, top - 2 * MM, '#3a1420', 'gloss')])
	];
}

/** How far the keys are out of the case, and how far one that is held goes in. */
const KEY_RISE = 1 * MM;
const KEY_TRAVEL = 0.7 * MM;

/** Its keys, each with its own part of the print on it: a held one is down and lit. */
export const remoteKeys = (count: number, held: readonly number[]): Piece[] =>
	Array.from({ length: count }, (_, index): Piece => {
		const { x, y } = remoteKey(index);
		const { body, height, key } = REMOTE;
		const down = held.includes(index);
		return {
			shape: 'extrude',
			geometry: {
				outline: KEY_OUTLINE,
				depth: KEY_RISE,
				bevel: 0.25 * MM,
				texture: {
					name: (down ? litPrint : holderPrint)(IR_REMOTE_KIND),
					region: [(x - key - body.x) / body.w, (y - key - body.y) / body.h, (x + key - body.x) / body.w, (y + key - body.y) / body.h]
				}
			},
			at: { position: [x, TABLE + height - (down ? KEY_TRAVEL : 0), y] },
			material: 'print',
			colour: '#3d434d',
			role: 'cap'
		};
	});
const KEY_OUTLINE = Array.from({ length: 32 }, (_, i) => ({ x: REMOTE.key * Math.cos((i * Math.PI) / 16), y: REMOTE.key * Math.sin((i * Math.PI) / 16) }));

/** A ring round each key that is held, as a held key of a keypad has. */
export const remoteMarks = (held: readonly number[], colour: string): Piece[] =>
	held.map((index) => {
		const { x, y } = remoteKey(index);
		const r = REMOTE.key + 0.8 * MM;
		return lathe(x, y, [[r - 0.8 * MM, TABLE + REMOTE.height], [r, TABLE + REMOTE.height], [r, TABLE + REMOTE.height + 0.3 * MM], [r - 0.8 * MM, TABLE + REMOTE.height + 0.3 * MM]], colour, 'mark', 28);
	});
