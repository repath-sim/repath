/**
 * An LED display in its package: a black block sitting on the board, each
 * LED a flat grey shape on its face, and pins straight down out of its
 * underside. The run draws over the shapes that are lit or burnt.
 */

import type { Instance } from '../../../schematic/model';
import { DISPLAY_CLEAR } from '../../bodies';
import { PITCH } from '../../board';
import { BOARD_COLOURS } from '../../colours';
import { displayOf, displayOutline } from '../../displays';
import { boardPlace } from '../../footprints';
import { INKS } from '../inks';
import { SKIN, moved, shadow, slab, turned, type Piece } from '../pieces';
import { MM } from '../space';
import type { LegPoint } from './parts';

/** A pin: how thick it is, and how long out of the underside. */
const PIN = { side: 0.5 * MM, length: 4 * MM };
const BEVEL = 0.3 * MM;
/** How far an LED stands off the face: enough not to flicker with it. */
export const LAMP_PROUD = 2 * SKIN;

/** A display on its legs, given in the order of its pins. */
export function displayPieces(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	const display = displayOf(instance.kind);
	if (!display || legs.length < 2) return [];
	const { at, rotation } = boardPlace(legs.map((leg) => ({ x: leg.at[0], y: leg.at[2] })));
	// It stands on the legs that are in holes; one off the end of the board hangs.
	const held = legs.filter((leg) => leg.plugged);
	const surface = Math.max(...(held.length > 0 ? held : legs).map((leg) => leg.at[1]));
	const [length, width, height] = [display.length * MM, display.width * MM, display.height * MM];
	const side = legs.length / 2;
	const row = (display.rows / 2) * PITCH;
	const inUnits = (outline: ReadonlyArray<{ x: number; y: number }>) => outline.map(({ x, y }) => ({ x: x * MM, y: y * MM }));

	const pieces: Piece[] = [
		shadow(-length / 2, -width / 2, length, width, 1.6 * MM),
		...legs.map((leg, i): Piece => {
			const x = ((i < side ? i : legs.length - 1 - i) - (side - 1) / 2) * PITCH;
			const z = i < side ? row : -row;
			// In a hole the rest of it is out of sight.
			const foot = leg.plugged ? leg.at[1] - surface : Math.max(leg.at[1] - surface, DISPLAY_CLEAR - PIN.length);
			return { ...slab(x - PIN.side / 2, z - PIN.side / 2, PIN.side, PIN.side, foot, DISPLAY_CLEAR + 0.1 * MM, INKS.tin), material: 'metal' };
		}),
		{
			shape: 'extrude',
			geometry: { outline: inUnits(displayOutline(display)), depth: height - DISPLAY_CLEAR, bevel: BEVEL },
			at: { position: [0, DISPLAY_CLEAR, 0] },
			material: 'plastic',
			colour: BOARD_COLOURS.chip
		},
		...display.lamps.map(
			(lamp): Piece => ({
				shape: 'extrude',
				geometry: { outline: inUnits(lamp.outline), depth: LAMP_PROUD },
				at: { position: [0, height, 0] },
				material: 'plastic',
				colour: BOARD_COLOURS.lamp,
				light: lamp.key
			})
		)
	];
	return pieces.map((piece) => moved(turned(piece, rotation), [at.x, surface, at.y]));
}
