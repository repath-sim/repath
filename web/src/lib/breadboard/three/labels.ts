/**
 * What is printed on the parts themselves, all on one sheet: a battery's
 * label and the characters of its voltage, the digits of a capacitor's code, a
 * chip's number. The regions are here, plain numbers; `print.ts` paints them.
 */

import { chipName } from '../../schematic/chip-kinds';
import { CHIP_LIST } from '../../schematic/chip-list';
import { formatWithUnit } from '../../units';
import { BOARD_COLOURS } from '../colours';
import type { PieceTexture } from './pieces';

/** The texture they are painted on, once for every part. */
export const LABELS = 'labels';

/** The texture the chips' names are painted on: a sheet of its own, made for a board that has a chip on it. */
export const CHIP_NAMES = 'chip-names';

/** Whether a texture is print with nothing behind it, which goes over what it is on. */
export const isPrintOnly = (texture: string): boolean => texture === LABELS || texture === CHIP_NAMES;

/** The texture a board's print is painted to, by the kind of board. */
export const holderPrint = (kind: string) => `holder-print/${kind}`;

/** The same with its keys lit, as the ones that are held are. */
export const litPrint = (kind: string) => `lit-print/${kind}`;

/** The texture a carrier's print is painted to, by all that is on it. */
export const carrierPrintName = (print: string) => `${CARRIER_PRINT}${print}`;
export const CARRIER_PRINT = 'carrier-print/';

/** The texture of a probe's flag, by the name on it. */
export const probePrintName = (name: string) => `${PROBE_PRINT}${name}`;
export const PROBE_PRINT = 'probe-print/';

/** The sheet's side, in pixels, and where each label is on it: left, top, width, height. */
export const LABEL_SHEET = 1024;
export const LABEL_BOX = {
	/** A battery's side that looks up, and the one along the table, which is two bands of colour. As wide as each other. */
	batteryTop: [8, 8, 922, 482],
	batterySide: [8, 506, 922, 40],
	/** What is written on a transistor's flat face, one under another, right of the battery's side. */
	marks: [938, 8, 78, 540],
	/** The characters a battery's voltage and a capacitor's value are set in, two rows. */
	volts: [8, 562, 1008, 254],
	/** The digits 0 to 9, side by side. */
	digits: [8, 824, 640, 96],
	/** The top of an Uno's chip. */
	chip: [8, 936, 640, 80],
	/** The same chip in its square package. */
	squareChip: [664, 832, 176, 176],
	/** A Mega's chip. */
	largeChip: [848, 832, 168, 168]
} as const satisfies Record<string, readonly [number, number, number, number]>;

const region = (x: number, y: number, w: number, h: number, high = LABEL_SHEET): PieceTexture['region'] =>
	[x / LABEL_SHEET, y / high, (x + w) / LABEL_SHEET, (y + h) / high];

export function label(name: keyof typeof LABEL_BOX): PieceTexture {
	const [x, y, w, h] = LABEL_BOX[name];
	return { name: LABELS, region: region(x, y, w, h) };
}

/** The grey of the print on a package. */
export const MARK_INK = BOARD_COLOURS.mark;
/** The marks there are, as the flat view writes them. */
export const MARKS: readonly string[] = ['NPN', 'PNP', 'NMOS', 'PMOS', 'TMP36', 'LM35', '2N2222', '2N3904', 'BC547', 'S8050', '2N3906', 'BC557', 'S8550', '78L05', 'DALLAS', '18B20'];

/** How high one is for its width. */
export const MARK_ASPECT = LABEL_BOX.marks[3] / MARKS.length / LABEL_BOX.marks[2];

/** One mark of the column; null for one the sheet has not. */
export function markLabel(mark: string): PieceTexture | null {
	const [x, y, w, h] = LABEL_BOX.marks;
	const row = MARKS.indexOf(mark);
	return row < 0 ? null : { name: LABELS, region: region(x, y + (row * h) / MARKS.length, w, h / MARKS.length) };
}

/** The names that are printed on a package, by the chip's id, and their sheet: so many side by side. */
export const PACKAGED: ReadonlyMap<string, string> = new Map(CHIP_LIST.map((chip) => [chip.id, chipName(chip)] as const));
/** What else is printed in the same letters: what is on a TO-220 or a SOT-223 and its pins, a bridge rectifier and its, a transformer's two windings, and a DIP switch's positions. */
const WORDS = ['7805', '7809', '7812', '7815', '7905', '7912', '7915', 'LM317', 'AMS1117', '3.3', 'IRF520', 'IRLZ44N', 'TIP120', 'TIP122', 'TIP127', 'W04M', 'KBP206', 'RP2040', '+', '~', '−', 'IN', 'GND', 'OUT', 'ADJ', 'G', 'D', 'S', 'B', 'C', 'E', 'P', 'ON', '1', '2', '3', '4', '5', '6', '7', '8'];
/** Everything on that sheet, in its order. */
export const PRINTED: readonly string[] = [...PACKAGED.values(), ...WORDS];
/** The size its letters are set in, in pixels, and the room one takes at the most. */
export const NAME_EM = 40;
const LETTER = 0.72;
/** A row of the sheet, in pixels: the letters whole, and clear of the row below. */
const NAME_ROW = 1.3 * NAME_EM;

/** The names one after another in rows, each with the room its letters take. */
const NAME_ROOM = (() => {
	let [x, row] = [0, 0];
	const cells = PRINTED.map((name) => {
		const w = Math.ceil(name.length * LETTER * NAME_EM) + 4;
		if (x + w > LABEL_SHEET) [x, row] = [0, row + 1];
		x += w;
		return { x: x - w / 2, row, w: w - 4 };
	});
	return { cells, high: (row + 1) * NAME_ROW };
})();
/** How high the sheet of names is, in pixels: as many rows as there are. It is as wide as the other. */
export const NAME_SHEET_HEIGHT = NAME_ROOM.high;

/** The middle of a name on its sheet, and how much of the sheet it has. */
export function nameCell(index: number): { x: number; y: number; w: number; h: number } {
	const { x, row, w } = NAME_ROOM.cells[index];
	return { x, y: (row + 0.5) * NAME_ROW, w, h: NAME_ROW - 2 };
}

/** A piece of print, how wide it is for its height, and its height in ems. */
export interface NameLabel {
	texture: PieceTexture;
	aspect: number;
	ems: number;
}

/** A name or a word of the sheet; null for one that is not on it. */
export function nameLabel(text: string): NameLabel | null {
	const index = PRINTED.indexOf(text);
	if (index < 0) return null;
	const { x, y, w, h } = nameCell(index);
	return { texture: { name: CHIP_NAMES, region: region(x - w / 2, y - h / 2, w, h, NAME_SHEET_HEIGHT) }, aspect: w / h, ems: h / NAME_EM };
}

/** A chip's name; null for one that has none printed. */
export const chipNameLabel = (id: string): NameLabel | null => nameLabel(PACKAGED.get(id) ?? '');

/** The characters of a voltage, in the order they are on the sheet, and how wide each is set, in ems. */
export const VOLTS: readonly (readonly [string, number])[] = [
	...[...'0123456789'].map((digit) => [digit, 0.6] as const),
	['.', 0.3],
	['V', 0.68],
	['m', 0.9],
	['k', 0.6],
	['M', 0.88],
	['µ', 0.62],
	['F', 0.58]
];
const VOLTS_COLUMNS = 9;
/** An em on the sheet, in pixels: the widest character fills its cell. */
export const VOLTS_EM = 124;

/** The middle of a character's cell on the sheet, and the cell's height. */
export function voltsCell(index: number): { x: number; y: number; h: number } {
	const [x, y, w, h] = LABEL_BOX.volts;
	const cell = { w: w / VOLTS_COLUMNS, h: h / Math.ceil(VOLTS.length / VOLTS_COLUMNS) };
	return {
		x: x + ((index % VOLTS_COLUMNS) + 0.5) * cell.w,
		y: y + (Math.floor(index / VOLTS_COLUMNS) + 0.5) * cell.h,
		h: cell.h
	};
}

/** One character of a line of print: where its middle is along the line, from the line's middle, and its size, in ems. */
export interface Glyph {
	character: string;
	along: number;
	width: number;
	height: number;
	texture: PieceTexture;
}

/** A battery's voltage as it is printed on one, `9V` or `1.5V`. */
export const voltageGlyphs = (volts: number): GlyphLine | null => glyphsOf(formatWithUnit(volts, 'V').replace(' ', ''));

export interface GlyphLine {
	/** In ems. */
	width: number;
	glyphs: Glyph[];
}

/** A value as it is printed. Null for one the sheet has no characters for: nothing is printed rather than a part of it. */
export function glyphsOf(text: string): GlyphLine | null {
	const glyphs: Glyph[] = [];
	let width = 0;
	for (const character of text) {
		const index = VOLTS.findIndex(([known]) => known === character);
		if (index < 0) return null;
		const wide = VOLTS[index][1];
		const { x, y, h } = voltsCell(index);
		const across = wide * VOLTS_EM;
		glyphs.push({
			character,
			along: width + wide / 2,
			width: wide,
			height: h / VOLTS_EM,
			texture: { name: LABELS, region: region(x - across / 2, y - h / 2, across, h) }
		});
		width += wide;
	}
	for (const glyph of glyphs) glyph.along -= width / 2;
	return { width, glyphs };
}

/** One digit of the row. */
export function digitLabel(digit: number): PieceTexture {
	const [x, y, w, h] = LABEL_BOX.digits;
	return { name: LABELS, region: region(x + (digit * w) / 10, y, w / 10, h) };
}

/**
 * The three digits printed on a ceramic capacitor: two of the value in
 * picofarads, then how many zeros follow, so 104 is 100 nF. Two digits alone
 * under 100 pF. Null for a value three digits cannot say: nothing is printed
 * rather than something near it.
 */
export function capacitorCode(farads: number): string | null {
	const picofarads = farads * 1e12;
	if (!Number.isFinite(picofarads) || picofarads < 9.95) return null;
	let zeros = Math.floor(Math.log10(picofarads) + 1e-9) - 1;
	let digits = Math.round(picofarads / 10 ** zeros);
	if (digits >= 100) {
		digits = Math.round(digits / 10);
		zeros += 1;
	}
	// The room is for the arithmetic only: 100.4 nF is not 104.
	if (zeros > 7 || Math.abs(digits * 10 ** zeros - picofarads) > 1e-6 * picofarads) return null;
	return zeros === 0 ? String(digits) : `${digits}${zeros}`;
}
