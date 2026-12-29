/**
 * The character LCDs, 16×2 and 20×4, on an I2C backpack or on their own
 * 16-pin header: how each is drawn, and what a run reports about it.
 *
 * The backpack is a PCF8574 expander soldered to the back, which is how nearly
 * everybody buys one — four wires, GND, VCC, SDA and SCL, instead of sixteen.
 * The engine simulates the chips (`i2c` and `char_lcd` in repath-core); the
 * editor only places a module, wires it, and paints what the engine says the
 * glass shows.
 */

import type { Rect } from '$lib/canvas';
import { LCD_SIZES } from '$lib/breadboard/kits';

export const LCD_KIND = 'lcd1602';
export const LCD2004_KIND = 'lcd2004';
export const LCD_PARALLEL_KIND = 'lcd1602_parallel';
export const LCD2004_PARALLEL_KIND = 'lcd2004_parallel';

const hex = (value: number) => `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;

function address(chip: string, value: number, jumpers: number) {
	const open = [2, 1, 0].filter((bit) => jumpers & (1 << bit)).map((bit) => `A${bit}`);
	const state =
		open.length === 3 ? 'jumpers open' : open.length === 0 ? 'all bridged' : `${open.join(' ')} open`;
	return { value: hex(value), label: `${hex(value)} — ${chip}, ${state}` };
}

/**
 * The addresses a backpack can be set to. The A0–A2 jumpers on its back are
 * pulled up, so all three open is 0x27 on the PCF8574T and 0x3F on the
 * PCF8574AT, the two chips the boards come with; bridging a pair pulls that
 * bit low.
 */
export const LCD_ADDRESSES: ReadonlyArray<{ value: string; label: string }> = [
	...[7, 6, 5, 4, 3, 2, 1, 0].map((a) => address('PCF8574T', 0x20 + a, a)),
	...[7, 6, 5, 4, 3, 2, 1, 0].map((a) => address('PCF8574AT', 0x38 + a, a))
];

export const DEFAULT_LCD_ADDRESS = '0x27';

/** The 7-bit address a module's parameter names; the default for anything unreadable. */
export function lcdAddress(value: unknown): number {
	const parsed = Number.parseInt(String(value ?? DEFAULT_LCD_ADDRESS), 16);
	return Number.isInteger(parsed) && parsed >= 0 && parsed < 0x80 ? parsed : 0x27;
}

// ---- geometry ------------------------------------------------------------

/** What the backpack pulls SDA and SCL up with, ohms. */
export const LCD_PULL_UP = 4700;

/** The header on the backpack, top to bottom, as printed beside its pins. */
export const LCD_LEGS = ['GND', 'VCC', 'SDA', 'SCL'] as const;
/** Ten apart, on the grid: the header is 2.54 mm on a board 36 mm tall. */
export const lcdLegY = (index: number) => (index - 1) * 10;

/** The module's own header, left to right, as the data sheets number it. */
export const LCD_PARALLEL_LEGS = ['VSS', 'VDD', 'VO', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'] as const;
/** Twenty apart, about the middle: ten would leave no room for what is wired to them. */
export const lcdParallelLegX = (index: number) => (index - 7.5) * 20;

export interface LcdModel {
	columns: number;
	lines: number;
	/** On its own 16-pin header, not behind a backpack. */
	parallel: boolean;
	/** The circuit board, the bezel round the glass, and the glass. */
	board: Rect;
	bezel: Rect;
	glass: Rect;
	/** Where the legs end: left of the board, or below it. */
	legs: number;
	/** From one dot to the next, from one character and line to the next, and the side of a dot. */
	dot: { x: number; y: number };
	cell: { x: number; y: number };
	size: { x: number; y: number };
}

const about = (w: number, h: number): Rect => ({ x: -w / 2, y: -h / 2, w, h });

/** A backpack module: dots 1.6 apart, each a little smaller than its pitch, as on the glass. */
const backpack = (columns: number, lines: number, board: Rect, bezel: Rect, glass: Rect): LcdModel => ({
	columns,
	lines,
	parallel: false,
	board,
	bezel,
	glass,
	legs: board.x - 20,
	dot: { x: 1.6, y: 1.6 },
	cell: { x: 5 * 1.6 + 1.2, y: 8 * 1.6 + 2.4 },
	size: { x: 1.6 * 0.82, y: 1.6 * 0.82 }
});

/** Schematic units to a millimetre of a module drawn to its data sheet's figures. */
export const LCD_UNITS = 2.5;

function bare(part: keyof typeof LCD_SIZES, board: Rect): LcdModel {
	const { columns, lines, bezel, view, dot, step } = LCD_SIZES[part];
	const units = ([x, y]: readonly [number, number]) => ({ x: x * LCD_UNITS, y: y * LCD_UNITS });
	return {
		columns,
		lines,
		parallel: true,
		board,
		bezel: about(bezel[0] * LCD_UNITS, bezel[1] * LCD_UNITS),
		glass: about(view[0] * LCD_UNITS, view[1] * LCD_UNITS),
		legs: board.y + board.h + 10,
		// The dots are 0.05 mm apart.
		dot: units([dot[0] + 0.05, dot[1] + 0.05]),
		cell: units(step),
		size: units(dot)
	};
}

export const LCDS: Readonly<Record<string, LcdModel>> = {
	[LCD_KIND]: backpack(16, 2, { x: -100, y: -40, w: 200, h: 80 }, { x: -76, y: -26, w: 160, h: 52 }, { x: -72, y: -20, w: 152, h: 40 }),
	[LCD2004_KIND]: backpack(20, 4, { x: -120, y: -70, w: 250, h: 140 }, { x: -96, y: -42, w: 202, h: 75 }, { x: -92, y: -36, w: 192, h: 63 }),
	// Wider than the module on a bench, for its sixteen legs.
	[LCD_PARALLEL_KIND]: bare('1602', about(340, 100)),
	[LCD2004_PARALLEL_KIND]: bare('2004', about(340, 140))
};

/** The top-left corner of dot (`row`, `column`) of character position `cell`. */
export function dotAt({ columns, lines, glass, dot, cell: step, size }: LcdModel, cell: number, row: number, column: number): { x: number; y: number } {
	// The characters sit in the middle of the glass.
	const width = (columns - 1) * step.x + 4 * dot.x + size.x;
	const height = (lines - 1) * step.y + 7 * dot.y + size.y;
	return {
		x: glass.x + (glass.w - width) / 2 + (cell % columns) * step.x + column * dot.x,
		y: glass.y + (glass.h - height) / 2 + Math.floor(cell / columns) * step.y + row * dot.y
	};
}

// ---- what a run reports --------------------------------------------------

/** The glass at one instant, as the engine's `lcdState` gives it. */
export interface LcdFrame {
	/** The instant it is as of, in simulated seconds. */
	time: number;
	version: number;
	backlight: boolean;
	/** How well its dots show, 0 to 1, where the circuit sets it with a voltage on VO; 1 when not given. */
	contrast?: number;
	/** The character positions, line by line; eight rows of five dots each, leftmost as bit 4. */
	cells: number[][];
	cursor: number | null;
	blink: number | null;
	/** The controller is in the 1-line mode it powers up in: the first line shows as blocks. */
	overdriven: boolean;
	blinkInterval: number;
}

/**
 * How many changes of one display a run keeps, oldest dropped first: a
 * counter ticking ten times a second can be scrubbed back through six
 * minutes of it.
 */
export const LCD_HISTORY = 4000;

/** Whether two frames show the same thing, whenever each was taken. */
export function sameGlass(a: LcdFrame, b: LcdFrame): boolean {
	return (
		a.backlight === b.backlight &&
		a.contrast === b.contrast &&
		a.overdriven === b.overdriven &&
		a.cursor === b.cursor &&
		a.blink === b.blink &&
		a.cells.every((rows, cell) => rows.every((row, i) => row === b.cells[cell]?.[i]))
	);
}

/**
 * What the display showed at `time`: the newest frame as of then, or the
 * first there is for an instant before any — a display is read at the end
 * of each piece of a run, so the first frame stands for everything before.
 * Any display's history will do: the LED matrix keeps one the same way.
 */
export function frameAt<F extends { time: number }>(history: readonly F[], time: number): F | null {
	if (history.length === 0) return null;
	let lo = 0;
	let hi = history.length - 1;
	if (history[0].time > time) return history[0];
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (history[mid].time <= time) lo = mid;
		else hi = mid - 1;
	}
	return history[lo];
}

/**
 * The dots of each character position as they show at `time`: the cursor's
 * underline on the eighth row, and every dot of the blinking position set —
 * the solid block an HD44780 flashes, dark on the glass — on every other
 * interval.
 */
export function shownCells(frame: LcdFrame, time: number): number[][] {
	return frame.cells.map((rows, cell) => {
		if (cell === frame.blink && Math.floor(time / frame.blinkInterval) % 2 === 0) {
			return rows.map(() => 0x1f);
		}
		if (cell === frame.cursor) return rows.map((row, i) => (i === 7 ? 0x1f : row));
		return rows;
	});
}

/** Where an LCD on its own header takes its contrast from: the two nodes. */
export interface GlassSpec {
	name: string;
	vdd: string;
	vo: string;
}

/**
 * The bias ladder a module has from VDD down to VO, ohms: five resistors of
 * 2.2 kΩ. With VO left open there is no voltage across the glass, and nothing
 * shows.
 */
export const LCD_BIAS = 11_000;

/**
 * In series with the backlight's white LEDs, ohms: 20 mA at the 4.2 V the data
 * sheet gives between A and K (Vishay LCD-016N002B, edge-lit), and 33 mA of the
 * 40 mA it allows with 5 V straight on them.
 */
export const LCD_BACKLIGHT_SERIES = 55;

/** Current of a module's backlight from which its glass is drawn lit, amperes. */
export const BACKLIGHT_ON = 0.5e-3;

/**
 * How well the dots show with `volts` from VDD to VO, the liquid crystal's drive:
 * the data sheets give 3.7 V for a 1602 (Vishay LCD-016N002B) and 4.5 V for a
 * 2004 (LCD-020M004B). Nothing shows below 2.5 V and all of it from 3.5 V, in
 * steps of a twentieth so that noise on VO is not a new picture.
 */
export function lcdContrast(volts: number): number {
	return Math.round(Math.min(Math.max(volts - 2.5, 0), 1) * 20) / 20;
}
