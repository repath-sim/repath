/**
 * What a run changes on the modules of the kit and on its sensors, from above,
 * with the sizes of `kits.ts` and `sensors.ts`. The origin of the painter is at the middle of the module. The 3D
 * view paints an LCD with the same.
 */

import type { Vec2 } from '../canvas/geometry';
import type { Painter } from '../canvas/painter';
import { shownCells, type LcdFrame } from '../schematic/lcd';
import { PITCH } from './board';
import type { Lamp } from './displays';
import { BOARD_COLOURS } from './colours';
import { LCD_SIZES, RELAY_ARM, REMOTE, STEPPER, lcdView, matrix1088Lamps, remoteKey, stepperFlag, tm1637Lamps, tm1637Level, type Tm1637Shown } from './kits';
import { HEADS, TOUCH, reedBlades, sensorPlaces, wetOn, type Plated } from './sensors';

const MM = PITCH / 2.54;
const GAP = 0.05;

/** The top left corner of a dot, from the middle of the module. */
export function lcdDot(part: keyof typeof LCD_SIZES, cell: number, row: number, column: number): { x: number; y: number } {
	const { columns, lines, dot, step } = LCD_SIZES[part];
	const [w, h] = [dot[0] + GAP, dot[1] + GAP];
	const left = -((columns - 1) * step[0] + 5 * w - GAP) / 2;
	const top = -((lines - 1) * step[1] + 8 * h - GAP) / 2;
	return {
		x: (left + (cell % columns) * step[0] + column * w) * MM,
		y: (top + Math.floor(cell / columns) * step[1] + row * h) * MM
	};
}

const LIT = { glass: '#2350c8', off: '#3463de', on: '#eef3ff', blocks: '#b9c9f5' };
const DARK = { glass: '#0d1730', off: '#132042', on: '#55617d', blocks: '#2c3a5e' };

/** The glass of an LCD at an instant. */
export function paintLcd(painter: Painter, part: keyof typeof LCD_SIZES, frame: LcdFrame, time: number): void {
	const size = LCD_SIZES[part];
	const ink = frame.backlight ? LIT : DARK;
	const [w, h] = [size.dot[0] * MM, size.dot[1] * MM];
	const paths = { off: new Path2D(), on: new Path2D(), blocks: new Path2D() };
	shownCells(frame, time).forEach((rows, cell) => {
		// Left in 1-line mode, it shows every dot of the lines that mode has.
		const rest = frame.overdriven && Math.floor(cell / size.columns) % 2 === 0 ? paths.blocks : paths.off;
		rows.forEach((bits, row) => {
			for (let column = 0; column < 5; column++) {
				const { x, y } = lcdDot(part, cell, row, column);
				((bits >> (4 - column)) & 1 ? paths.on : rest).rect(x, y, w, h);
			}
		});
	});
	painter.rect(lcdView(size), { color: ink.glass });
	painter.fillPath(paths.off, { color: ink.off });
	painter.fillPath(paths.blocks, { color: ink.blocks, alpha: 0.85 });
	painter.fillPath(paths.on, { color: ink.on });
}

/** A line so many table units wide. */
const line = (painter: Painter, from: Vec2, to: Vec2, colour: string, wide: number) => painter.line(from, to, { color: colour, width: wide * painter.viewport.scale });

/** The moving contact in the print of a relay module. */
export function paintRelayArm(painter: Painter, closed: boolean, colour: string): void {
	const at = ([x, y]: readonly [number, number]): Vec2 => ({ x: x * MM, y: y * MM });
	line(painter, at(RELAY_ARM.from), at(closed ? RELAY_ARM.closed : RELAY_ARM.open), colour, 0.35 * MM);
}

/** The lights of a TM1637 or of a matrix, those that are not lit too. */
function paintLamps(painter: Painter, lamps: readonly Lamp[], level: (key: string) => number, ink: (level: number) => string): void {
	for (const { key, outline } of lamps) {
		const lit = level(key);
		painter.fillPath(new Path2D(`M${outline.map(({ x, y }) => `${x} ${y}`).join(' L')} Z`), { color: lit > 0 ? ink(lit) : '#2b2e35' });
	}
}

/** The lights of a 1088AS: `level` says how lit each is, by its key, and `ink` its colour by that. */
export const paintMatrix1088 = (painter: Painter, level: (key: string) => number, ink: (level: number) => string): void => paintLamps(painter, matrix1088Lamps(), level, ink);

/** The digits of a TM1637, with those that are not lit: `ink` gives the colour of a light by how lit it is. */
export const paintTm1637 = (painter: Painter, shown: Tm1637Shown, ink: (level: number) => string): void => paintLamps(painter, tm1637Lamps(), (key) => tm1637Level(shown, key), ink);

/** The flag on the shaft of a stepper motor, turned so far clockwise from straight up. */
export const paintStepperFlag = (painter: Painter, degrees: number, colour: string): void => line(painter, STEPPER.shaft, stepperFlag(degrees), colour, STEPPER.flag[1]);

/** A ring round each key of the remote that is held. */
export function paintRemoteKeys(painter: Painter, held: readonly number[], colour: string): void {
	for (const key of held) painter.circle(remoteKey(key), REMOTE.key + 0.4 * MM, undefined, { color: colour, width: 0.8 * MM * painter.viewport.scale });
}

/** The blades of a reed switch on a board with so many pins. */
export function paintReed(painter: Painter, closed: boolean, count: number, colour: string): void {
	const { middle, top } = sensorPlaces('reed', count);
	const at = ({ x, y }: Vec2): Vec2 => ({ x: (middle + x) * MM, y: (top + HEADS.reed.y + y) * MM });
	for (const { from, to } of reedBlades(closed)) line(painter, at(from), at(to), colour, 0.35 * MM);
}

/** The water on a sensor, `amount` from 0 to 1. */
export function paintWet(painter: Painter, sensor: Plated | 'water', amount: number, count = 4): void {
	const fill = { color: BOARD_COLOURS.water, alpha: 0.45 };
	const { rects, drops } = wetOn(sensor, amount, count);
	for (const rect of rects) painter.rect(rect, fill);
	for (const { x, y, r } of drops) painter.circle({ x, y }, r, { ...fill, alpha: 0.7 });
}

/** A ring round a pad that is touched. */
export const paintTouch = (painter: Painter, colour: string): void =>
	painter.circle({ x: 0, y: TOUCH.pad.y * MM }, (TOUCH.pad.radius + 0.7) * MM, undefined, { color: colour, width: 0.8 * MM * painter.viewport.scale });
