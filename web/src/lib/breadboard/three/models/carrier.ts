/**
 * A carrier: a small circuit board on its pins, with its part's symbol and
 * the names of the pins printed on it. A logic toggle's has a slide switch.
 */

import type { Instance } from '../../../schematic/model';
import { PITCH } from '../../board';
import { atRest } from '../../cases';
import { BOARD_COLOURS } from '../../colours';
import { boardPlace } from '../../footprints';
import { TOGGLE, carrierOf, knobAt } from '../../carriers';
import { printName } from '../../carrier-print';
import { lookOf } from '../../modules';
import { INKS } from '../inks';
import { carrierPrintName } from '../labels';
import { moved, shadow, slab, turned, type Piece } from '../pieces';
import { MM, PCB_TOP } from '../space';
import { PIN_STRIP } from './holder';
import type { LegPoint } from './legs';
import { soldered } from './nano';

export function carrierPieces(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	const carrier = carrierOf(lookOf(instance));
	if (!carrier || legs.length < 2) return [];
	const { at, rotation } = boardPlace(legs.map((leg) => ({ x: leg.at[0], y: leg.at[2] })));
	const surface = Math.max(...legs.map((leg) => leg.at[1]));
	const { board, pins } = carrier;
	const pieces: Piece[] = [shadow(board.x, board.y, board.w, board.h, 1.5 * MM)];
	for (const y of new Set(pins.map((pin) => pin.y))) {
		const xs = pins.filter((pin) => pin.y === y).map(({ x }) => x);
		const from = Math.min(...xs) - PITCH / 2;
		pieces.push(slab(from, y - PITCH / 2 + 1, Math.max(...xs) + PITCH / 2 - from, PITCH - 2, 0, PIN_STRIP, BOARD_COLOURS.header, 0.3 * MM));
	}
	const top = PIN_STRIP + PCB_TOP;
	const [x, y] = [board.x + board.w, board.y + board.h];
	pieces.push({
		shape: 'extrude',
		geometry: {
			outline: [
				{ x: board.x, y: board.y },
				{ x, y: board.y },
				{ x, y },
				{ x: board.x, y }
			],
			depth: PCB_TOP,
			texture: { name: carrierPrintName(printName(instance)), region: [0, 0, 1, 1] }
		},
		at: { position: [0, PIN_STRIP, 0] },
		material: 'print',
		colour: BOARD_COLOURS.carrier
	});
	for (const pin of pins) for (const piece of soldered(pin.x, pin.y).pieces) pieces.push(moved(piece, [0, top, 0]));
	if (instance.kind === 'toggle') {
		const { x, y, body, knob } = TOGGLE;
		const thrown = atRest(instance).thrown ?? false;
		const on = x + knobAt(thrown);
		pieces.push(
			{ ...slab(x - body.w / 2, y - body.h / 2, body.w, body.h, top, top + body.height, INKS.steel, 0.2 * MM), material: 'metal' },
			slab(x - body.w / 2 + 6, y - knob.h / 2 - 1, body.w - 12, knob.h + 2, top + body.height - 1, top + body.height + 0.3, INKS.black),
			// The other way is where a hand puts it.
			{
				...slab(on - knob.w / 2, y - knob.h / 2, knob.w, knob.h, top + body.height - 1, top + body.height + knob.height, BOARD_COLOURS.knob, 0.2 * MM),
				role: 'cap',
				travel: [2 * (x - on), 0, 0]
			}
		);
	}
	return pieces.map((piece) => moved(turned(piece, rotation), [at.x, surface, at.y]));
}
