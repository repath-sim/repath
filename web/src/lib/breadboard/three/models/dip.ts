/**
 * A chip in its package: black plastic in two halves about the frame its legs
 * are cut from, a notch and a dot by pin 1, its name on the top, and the legs,
 * wide down to their shoulders and thin from there into the holes.
 */

import type { Vec2 } from '../../../canvas/geometry';
import { chipOf, type Instance } from '../../../schematic/model';
import { DIP } from '../../bodies';
import { PITCH } from '../../board';
import { BOARD_COLOURS } from '../../colours';
import { dipOf } from '../../dip';
import { boardPlace } from '../../footprints';
import { INKS } from '../inks';
import { MARK_INK, chipNameLabel } from '../labels';
import { SKIN, moved, shadow, slab, turned, type Piece } from '../pieces';
import { MM } from '../space';
import type { LegPoint } from './legs';

/** A leg: how thick the metal is, how wide above the shoulder and below it, where that is, and how long it is from there. */
const PIN = { thick: 0.28 * MM, wide: 1.4 * MM, thin: 0.48 * MM, shoulder: 0.7 * MM, tip: 3.3 * MM };
/** Where the halves of the plastic meet, over the board: the legs come out there. */
const FRAME = DIP.clear + 0.5 * DIP.height;
/** How far the edge of the top is cut, and how many sides its notch has. */
const TOP = { bevel: 0.35 * MM, notch: 8 };
const DOT = { radius: 0.55 * MM, in: 1.35 * MM };
/** The size its name is set in, and how much of the top it can take. */
const NAME = { em: 2.4 * MM, ends: 1.6 * MM };

const metal = (x: number, z: number, w: number, d: number, bottom: number, top: number): Piece => ({
	...slab(x - w / 2, z - d / 2, w, d, bottom, top, INKS.tin),
	material: 'metal'
});

/** The top half's outline, the notch cut into its left end if it has one. */
function notched(length: number, width: number, cut: boolean): Vec2[] {
	const [x, y] = [length / 2, width / 2];
	if (!cut) return [{ x: -x, y: -y }, { x, y: -y }, { x, y }, { x: -x, y }];
	const notch = Array.from({ length: TOP.notch + 1 }, (_, i) => {
		const angle = Math.PI / 2 - (i * Math.PI) / TOP.notch;
		return { x: -x + DIP.notch * Math.cos(angle), y: DIP.notch * Math.sin(angle) };
	});
	return [{ x: -x, y: -y }, { x, y: -y }, { x, y }, { x: -x, y }, ...notch];
}

/** A chip on its legs, given in the order of its pins. */
export function chipPieces(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	const dip = dipOf(instance.kind);
	if (!dip || legs.length < 2) return [];
	const { at, rotation } = boardPlace(legs.map((leg) => ({ x: leg.at[0], y: leg.at[2] })));
	// It stands on the legs that are in holes; one off the end of the board hangs.
	const held = legs.filter((leg) => leg.plugged);
	const surface = Math.max(...(held.length > 0 ? held : legs).map((leg) => leg.at[1]));
	const [length, width] = [dip.length * MM, dip.width * MM];
	const side = legs.length / 2;
	const row = (dip.rows / 2) * PITCH;
	const top = DIP.clear + DIP.height;

	const pins = legs.flatMap((leg, i) => {
		const near = i < side ? 1 : -1;
		const x = ((i < side ? i : legs.length - 1 - i) - (side - 1) / 2) * PITCH;
		const out = row + PIN.thick / 2;
		const from = width / 2 - 0.2 * MM;
		// In a hole the rest of it is out of sight.
		const foot = leg.plugged ? leg.at[1] - surface : Math.max(leg.at[1] - surface, PIN.shoulder - PIN.tip);
		return [
			metal(x, (near * (from + out)) / 2, PIN.wide, out - from, FRAME - PIN.thick / 2, FRAME + PIN.thick / 2),
			metal(x, near * row, PIN.wide, PIN.thick, PIN.shoulder, FRAME - PIN.thick / 2),
			metal(x, near * row, PIN.thin, PIN.thick, foot, PIN.shoulder)
		];
	});

	const pieces: Piece[] = [
		shadow(-length / 2, -width / 2, length, width, 1.6 * MM),
		...pins,
		slab(-length / 2, -width / 2, length, width, DIP.clear, FRAME, BOARD_COLOURS.chip),
		{
			shape: 'extrude',
			geometry: { outline: notched(length, width, dip.notch), depth: top - FRAME, bevel: TOP.bevel },
			at: { position: [0, FRAME, 0] },
			material: 'plastic',
			colour: BOARD_COLOURS.chip
		},
		{
			shape: 'lathe',
			geometry: { profile: [{ x: DOT.radius, y: 0.04 * MM }, { x: 0, y: 0.04 * MM }], sides: 12 },
			at: { position: [-length / 2 + DOT.in, top, width / 2 - DOT.in] },
			material: 'plastic',
			colour: BOARD_COLOURS.cap
		}
	];
	const name = chipNameLabel(chipOf(instance.kind)!.id);
	if (name) {
		// Clear of the notch at one end, and as far from the other.
		const depth = Math.min(NAME.em * name.ems, (length - 2 * (dip.notch ? NAME.ends : TOP.bevel)) / name.aspect);
		pieces.push({
			shape: 'quad',
			geometry: { width: depth * name.aspect, depth, texture: name.texture },
			at: { position: [0, top + SKIN / 2, 0] },
			material: 'print',
			colour: MARK_INK
		});
	}
	return pieces.map((piece) => moved(turned(piece, rotation), [at.x, surface, at.y]));
}
