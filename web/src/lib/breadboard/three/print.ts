/**
 * The textures the 3D board paints once and keeps: a breadboard's print, the
 * print of a circuit board such as an Uno's, each with the strokes the flat
 * view paints on the colour of what they are printed on, and the labels of
 * the parts.
 */

import type { Rect } from '../../canvas/geometry';
import { DEFAULT_FAMILY, Painter } from '../../canvas/painter';
import { Viewport } from '../../canvas/viewport';
import { labelPlacement } from '../../schematic/draw';
import type { Instance } from '../../schematic/model';
import { SOUND } from '../../schematic/dynamic';
import { boardSymbol, symbolGeometry } from '../../schematic/symbols';
import { BOARD_COLOURS } from '../colours';
import { PITCH } from '../board';
import { paintCarrierPrint } from '../carrier-print';
import { carrierOf } from '../carriers';
import { PLATE_LETTERS, plateSize } from '../flags';
import { circuitBoard, lookOf, moduleOf } from '../modules';
import { paintBoardPrint } from '../print';
import { BOARD_BODY } from '../table';
import { INKS } from './inks';
import { LABEL_BOX, LABEL_SHEET, MARKS, MARK_INK, NAME_EM, NAME_SHEET_HEIGHT, PRINTED, VOLTS, VOLTS_EM, nameCell, voltsCell } from './labels';
import { BOARD_PRINT_SIZE, NUMBERS } from './models/board';
import { NAME_STRIP, holderSheet, mountingHoles } from './models/holder';

/** The widest an instrument's face is painted: it is large, and what is printed on it is too. */
const FACE_LIMIT = 2048;

/** Pixels to a world unit, where the texture's width allows it. */
const DETAIL = 4;
/** The widest a texture is made. */
export const TEXTURE_LIMIT = 4096;

/** How much larger the names by an Uno's pins are than on the flat board, for the same reason. */
const PIN_PRINT = 1.12;

/** A canvas over a rectangle of the table or of a symbol, and a painter in its units on it. */
export function sheet(over: Rect, limit = TEXTURE_LIMIT, detail = DETAIL): { canvas: HTMLCanvasElement; painter: Painter } {
	const scale = Math.min(detail, limit / over.w, limit / over.h);
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(over.w * scale);
	canvas.height = Math.round(over.h * scale);
	const viewport = new Viewport();
	viewport.scale = scale;
	viewport.x = -over.x * scale;
	viewport.y = -over.y * scale;
	const painter = new Painter(canvas.getContext('2d')!, viewport);
	painter.begin(1);
	return { canvas, painter };
}

/** The top of a board, print and plastic, over the whole of `BOARD_BODY`. */
export function boardPrintCanvas(limit = TEXTURE_LIMIT): HTMLCanvasElement {
	const { canvas, painter } = sheet(BOARD_BODY, limit);
	painter.rect(BOARD_BODY, { color: BOARD_COLOURS.plastic });
	paintBoardPrint(painter, { x: 0, y: 0 }, { size: BOARD_PRINT_SIZE, weight: '600', numbers: NUMBERS });
	return canvas;
}

/**
 * The top of a circuit board of a kind, over the box around its outline: the
 * art the flat view draws and what is printed by each socket, in the colour
 * of silkscreen on the board's own colour. Below it, a strip for each row of
 * sockets with its pins' names, for the outside of the headers. Lit: with its
 * keys in the colour of what a hand is on.
 */
export function holderPrintCanvas(kind: string, limit = moduleOf(kind)?.casing ? FACE_LIMIT : TEXTURE_LIMIT, lit = false): HTMLCanvasElement {
	const { top, rows, columns, height } = holderSheet(kind);
	const { canvas, painter } = sheet({ ...top, h: height }, limit);
	const module = moduleOf(kind);
	const board = circuitBoard(kind);
	painter.rect(top, { color: module?.colour ?? board?.colour ?? BOARD_COLOURS.pcb });
	if (!board) return canvas;
	for (const { path, colour } of module?.tints ?? []) painter.fillPath(new Path2D(path), { color: lit ? SOUND : colour });
	const ink = { color: lit ? INKS.black : (module?.ink ?? BOARD_COLOURS.silk) };
	const scale = painter.viewport.scale;
	// The middle of a ring of LEDs is a cut-out and no screw's: wider than one, and with no copper round it.
	for (const { x, y, radius } of mountingHoles(kind)) if (radius < PITCH) painter.circle({ x, y }, radius + 4, { color: INKS.gold });
	for (const stroke of board.art.strokes) painter.strokePath(new Path2D(stroke), { ...ink, width: 1.5 * scale });
	for (const fill of board.art.fills) painter.fillPath(new Path2D(fill), ink);
	const names = new Set(Object.values(board.silkscreen));
	for (const label of (module ? boardSymbol(module) : symbolGeometry(kind)).labels) {
		const size = (label.size ?? 11) * (names.has(label.text) ? PIN_PRINT : 1);
		painter.text(label.text, label, { size: size * scale, weight: '600', ...ink, ...labelPlacement(label.anchor, 0) });
	}

	const { ctx } = painter;
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	[...rows, ...columns].forEach((row, i) => {
		const y = (top.h + i * NAME_STRIP) * scale;
		ctx.fillStyle = BOARD_COLOURS.header;
		ctx.fillRect(0, y, canvas.width, NAME_STRIP * scale);
		ctx.fillStyle = BOARD_COLOURS.silk;
		ctx.textAlign = 'right';
		ctx.textBaseline = 'middle';
		ctx.font = `600 ${8.5 * scale}px ${DEFAULT_FAMILY}`;
		for (const { along, text } of row.names) {
			// Up the header's side, ending by its socket.
			ctx.save();
			ctx.translate(along * scale, y + 1.5 * scale);
			ctx.rotate(-Math.PI / 2);
			ctx.fillText(text, 0, 0);
			ctx.restore();
		}
	});
	return canvas;
}

/** The top of a carrier, from the name its print has. It is small, so it is painted finer than the rest. */
export function carrierPrintCanvas(print: string): HTMLCanvasElement {
	const part = JSON.parse(print) as Pick<Instance, 'kind' | 'params'>;
	const { board } = carrierOf(lookOf(part))!;
	const { canvas, painter } = sheet(board, TEXTURE_LIMIT, 2 * DETAIL);
	painter.rect(board, { color: BOARD_COLOURS.carrier });
	paintCarrierPrint(painter, part, { x: 0, y: 0 });
	return canvas;
}

/** A probe's flag: its name as large as it goes, and a band where the clip holds it. Small, so painted finer than the rest. */
export function probePrintCanvas(name: string): HTMLCanvasElement {
	const flag = { x: 0, y: 0, ...plateSize(name) };
	const { canvas, painter } = sheet(flag, TEXTURE_LIMIT, 2 * DETAIL);
	painter.rect(flag, { color: BOARD_COLOURS.chip });
	painter.rect({ ...flag, w: PLATE_BAND }, { color: BOARD_COLOURS.probe });
	painter.text(name, { x: (flag.w + PLATE_BAND) / 2, y: flag.h * 0.53 }, { size: PLATE_LETTERS * painter.viewport.scale, color: '#ffffff', align: 'center', baseline: 'middle', weight: '700' });
	return canvas;
}
/** How wide the band is, in the flag's units. */
const PLATE_BAND = 5;

/** Text as large as fits a box, up to a size, in the middle of it. */
function fitted(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, size: number, weight = 700): void {
	ctx.font = `${weight} ${size}px ${DEFAULT_FAMILY}`;
	const wide = ctx.measureText(text).width;
	if (wide > width) ctx.font = `${weight} ${(size * width) / wide}px ${DEFAULT_FAMILY}`;
	ctx.fillText(text, x, y);
}

/** The names of the chips, each in its cell, on nothing. */
export function chipNamesCanvas(): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = LABEL_SHEET;
	canvas.height = NAME_SHEET_HEIGHT;
	const ctx = canvas.getContext('2d')!;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.fillStyle = MARK_INK;
	PRINTED.forEach((name, i) => {
		const { x, y, w } = nameCell(i);
		fitted(ctx, name, x, y + 0.04 * NAME_EM, w, NAME_EM, 600);
	});
	return canvas;
}

/** Every label a part has, each at its place on one sheet, on nothing where there is no paint. */
export function labelCanvas(): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = LABEL_SHEET;
	const ctx = canvas.getContext('2d')!;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';

	// A battery's wrapper, and which end of it each snap is at, plus above minus as they stand. Its voltage is
	// the battery's own, and is set over this.
	for (const [box, full] of [
		[LABEL_BOX.batteryTop, true],
		[LABEL_BOX.batterySide, false]
	] as const) {
		const [x, y, w, h] = box;
		ctx.fillStyle = BOARD_COLOURS.battery;
		ctx.fillRect(x, y, w, h);
		const band = w * 0.3;
		ctx.fillStyle = BOARD_COLOURS.band;
		ctx.fillRect(x, y, band, h);
		ctx.fillStyle = INKS.insert;
		ctx.fillRect(x + band, y, w * 0.012, h);
		if (!full) continue;
		const middle = x + band + (w - band) / 2;
		ctx.fillStyle = BOARD_COLOURS.band;
		fitted(ctx, 'ALKALINE', middle, y + h * 0.78, w * 0.5, h * 0.1, 600);
		ctx.fillStyle = BOARD_COLOURS.battery;
		// Where the snaps are across the end: an even half inch about the middle.
		const apart = h * 0.27;
		fitted(ctx, '+', x + band * 0.36, y + h / 2 - apart, band, h * 0.3);
		fitted(ctx, '−', x + band * 0.36, y + h / 2 + apart, band, h * 0.3);
	}

	const [mx, my, mw, mh] = LABEL_BOX.marks;
	ctx.fillStyle = MARK_INK;
	MARKS.forEach((mark, i) => fitted(ctx, mark, mx + mw / 2, my + ((i + 0.55) * mh) / MARKS.length, mw * 0.96, mh / MARKS.length, 700));

	ctx.fillStyle = INKS.insert;
	VOLTS.forEach(([character, width], i) => {
		const { x, y } = voltsCell(i);
		fitted(ctx, character, x, y, width * VOLTS_EM, VOLTS_EM);
	});

	const [dx, dy, dw, dh] = LABEL_BOX.digits;
	ctx.fillStyle = BOARD_COLOURS.ink;
	ctx.font = `700 ${dh * 0.98}px ${DEFAULT_FAMILY}`;
	for (let digit = 0; digit < 10; digit++) ctx.fillText(String(digit), dx + (digit + 0.5) * (dw / 10), dy + dh * 0.53);

	const [cx, cy, cw, ch] = LABEL_BOX.chip;
	ctx.fillStyle = BOARD_COLOURS.chip;
	ctx.fillRect(cx, cy, cw, ch);
	ctx.fillStyle = INKS.black;
	ctx.beginPath();
	ctx.arc(cx, cy + ch / 2, ch * 0.28, -Math.PI / 2, Math.PI / 2);
	ctx.fill();
	// The first pin's dot: next to the notch, on the side that comes first going round to the left.
	ctx.beginPath();
	ctx.arc(cx + ch * 0.5, cy + ch * 0.84, ch * 0.08, 0, 2 * Math.PI);
	ctx.fill();
	ctx.fillStyle = '#a9aeb6';
	fitted(ctx, 'ATmega328P', cx + cw / 2, cy + ch * 0.54, cw * 0.6, ch * 0.62, 600);

	// The first pin's dot is at the corner that is at the left when the name is read.
	for (const [box, number, dotAt] of [
		[LABEL_BOX.squareChip, '328P', 0.88],
		[LABEL_BOX.largeChip, '2560', 0.12]
	] as const) {
		const [sx, sy, side] = box;
		ctx.fillStyle = BOARD_COLOURS.chip;
		ctx.fillRect(sx, sy, side, side);
		ctx.fillStyle = INKS.black;
		ctx.beginPath();
		ctx.arc(sx + side * 0.12, sy + side * dotAt, side * 0.05, 0, 2 * Math.PI);
		ctx.fill();
		ctx.fillStyle = '#a9aeb6';
		fitted(ctx, 'ATmega', sx + side / 2, sy + side * 0.4, side * 0.8, side * 0.2, 600);
		fitted(ctx, number, sx + side / 2, sy + side * 0.62, side * 0.8, side * 0.2, 600);
	}
	return canvas;
}
