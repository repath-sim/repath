/**
 * What is printed on a carrier: the symbol of its part in the standard the
 * schematic is drawn in, a name by each pin, and what a source or a clock is
 * set to. A subcircuit has its own name in place of a symbol, for its symbol
 * is a box.
 *
 * One function for both views, as for the breadboard's own print: the flat one
 * paints it to the screen, the 3D one to the texture of the carrier's top.
 */

import type { Vec2 } from '../canvas/geometry';
import type { Painter } from '../canvas/painter';
import { labelPlacement, labelPosition, symbolPaths } from '../schematic/draw';
import { clippedName, definitionFor, definitionOf, SUBCIRCUIT_PREFIX, transformPoint, type Instance, type Rotation } from '../schematic/model';
import { symbolGeometry, symbolVariant } from '../schematic/symbols';
import { formatWithUnit } from '../units';
import { carrierOf, knobAt, NAME_IN, nameSize, TOGGLE, type Carrier } from './carriers';
import { BOARD_COLOURS } from './colours';
import { lookOf } from './modules';

type Printed = Pick<Instance, 'kind' | 'params'>;

/** A letter's width for its size, set bold. */
const LETTER = 0.62;
/** The size a value and a subcircuit's name are printed in, and the smallest that is read. */
const TEXT = { size: 12, least: 7, line: 13 };

export interface CarrierText extends Vec2 {
	text: string;
	size: number;
	/** How far under that point it is, whichever way the carrier is turned: a line of more than one. */
	down?: number;
}

export interface CarrierPrint {
	/** Where the middle of the symbol's own box is, and how much smaller the symbol is than on the schematic. */
	symbol: (Vec2 & { scale: number }) | null;
	texts: CarrierText[];
}

/** What a source or a clock is set to, a line for each thing it is. */
function valueLines({ kind, params: p }: Printed): string[] {
	const hertz = () => formatWithUnit(Number(p.frequency), 'Hz');
	switch (kind) {
		case 'vsource':
		case 'isource': {
			const unit = kind === 'vsource' ? 'V' : 'A';
			const [value, offset] = [Number(p.value), Number(p.offset ?? 0) || 0];
			const of = (n: number) => formatWithUnit(n, unit);
			if (p.waveform === 'sine') return offset === 0 ? [of(value), hertz()] : [of(offset), `± ${of(value)}`, hertz()];
			if (p.waveform === 'pulse') return offset === 0 ? [of(value), hertz()] : [`${of(offset)} –`, of(offset + value), hertz()];
			return [of(value)];
		}
		case 'cccs':
		case 'ccvs':
			return [kind === 'cccs' ? String(Number(p.gain)) : formatWithUnit(Number(p.transresistance), 'Ω'), `× I(${String(p.control ?? '') || '?'})`];
		case 'clock':
			return [hertz()];
	}
	return [];
}

/** A text in the middle of a width: smaller to fit it, and cut where it would be too small. */
function fitted(text: string, width: number, at: Vec2): CarrierText {
	const kept = clippedName(text, Math.floor(width / (LETTER * TEXT.least)));
	return { text: kept, size: Math.min(TEXT.size, width / (LETTER * kept.length)), ...at };
}

/** What is printed on a part's carrier, about the middle of its legs. */
export function carrierPrint(part: Printed, carrier: Carrier): CarrierPrint {
	const { room, pins } = carrier;
	const texts: CarrierText[] = pins.filter(({ print }) => print).map(({ x, y, print }) => ({ text: print, x, y: y + (y < 0 ? NAME_IN : -NAME_IN), size: nameSize(print) }));
	const middle = { x: room.x + room.w / 2, y: room.y + room.h / 2 };
	if (part.kind.startsWith(SUBCIRCUIT_PREFIX)) return { symbol: null, texts: [...texts, fitted(definitionOf(part.kind).label, room.w, middle)] };
	if (part.kind === 'toggle') {
		// At each end of its slot, on the side of its pin, and as far from it as the slide hides when it is turned.
		const y = TOGGLE.y + TOGGLE.body.h / 2 + 14;
		return { symbol: null, texts: [...texts, ...[false, true].map((high) => ({ text: high ? '1' : '0', size: 11, x: TOGGLE.x + knobAt(high), y }))] };
	}
	const { box } = definitionFor(part as Instance);
	const lines = valueLines(part);
	// By a symbol that is tall, and under one that is wide.
	const beside = lines.length > 0 && box.h > box.w;
	const under = lines.length > 0 && !beside ? TEXT.line + 4 : 0;
	const scale = Math.min(1, (room.h - under) / box.h, room.w / box.w);
	const symbol = { x: beside ? room.x + (box.w * scale) / 2 : middle.x, y: middle.y - under / 2, scale };
	const free = beside ? room.w - box.w * scale - 2 : room.w;
	const place = beside ? { x: room.x + room.w - free / 2, y: middle.y } : { x: middle.x, y: room.y + room.h - TEXT.line / 2 };
	return {
		symbol,
		texts: [...texts, ...lines.map((text, i) => ({ ...fitted(text, free, place), down: (i - (lines.length - 1) / 2) * TEXT.line }))]
	};
}

/** What of a part's values is on its carrier. */
const SHOWN = ['inputs', 'waveform', 'value', 'offset', 'frequency', 'gain', 'transresistance', 'control'];

/** A name for the print of a part, the same for two that have the same one: with the part in it, to paint it from. */
export function printName({ kind, params }: Printed): string {
	const shown = Object.fromEntries(SHOWN.flatMap((key) => (params[key] === undefined ? [] : [[key, params[key]]])));
	return JSON.stringify({ kind, params: shown, variant: symbolVariant(kind, params) });
}

/** The print of a part's carrier on whatever is under it, the text upright however the carrier is turned. */
export function paintCarrierPrint(painter: Painter, part: Printed, at: Vec2, rotation: Rotation = 0, maxSize = Infinity): void {
	const carrier = carrierOf(lookOf(part));
	if (!carrier) return;
	const { symbol, texts } = carrierPrint(part, carrier);
	const { scale } = painter.viewport;
	const ink = { color: BOARD_COLOURS.silk, minSize: 4.5, weight: '600' };
	const on = (p: Vec2): Vec2 => {
		const turned = transformPoint(p.x, p.y, rotation);
		return { x: at.x + turned.x, y: at.y + turned.y };
	};
	if (symbol) {
		const { box } = definitionFor(part as Instance);
		const origin = { x: symbol.x - (box.x + box.w / 2) * symbol.scale, y: symbol.y - (box.y + box.h / 2) * symbol.scale };
		const paths = symbolPaths(part.kind, part.params, rotation);
		painter.transformed(at, rotation, () =>
			painter.enlarged(origin, symbol.scale, () => {
				painter.strokePath(paths.stroke, { color: BOARD_COLOURS.silk, width: Math.max(1.7 * scale, 1) });
				if (paths.hasFill) painter.fillPath(paths.fill, { color: BOARD_COLOURS.silk });
			})
		);
		for (const label of symbolGeometry(part.kind, part.params).labels) {
			// The pins have their names already.
			if (label.fine) continue;
			const place = labelPosition(label, 0);
			painter.text(label.text, on({ x: origin.x + place.x * symbol.scale, y: origin.y + place.y * symbol.scale }), {
				...ink,
				...labelPlacement(label.anchor, rotation),
				size: Math.min((label.size ?? 11) * symbol.scale * scale, maxSize)
			});
		}
	}
	for (const { text, x, y, size, down = 0 } of texts) {
		const place = on({ x, y });
		painter.text(text, { x: place.x, y: place.y + down }, { ...ink, size: Math.min(size * scale, maxSize), baseline: 'middle' });
	}
}
