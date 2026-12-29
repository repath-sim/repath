/**
 * What stands on the modules that a hand works, in each one's own frame: a
 * joystick's housing and stick, an encoder and its knob, a motion sensor's
 * lens. A keypad is flat, so its keys are print. What moves has the role `cap`.
 */

import { IR_REMOTE_KIND, remote } from '../../../schematic/infrared';
import { remoteKeys, remoteMarks } from './kits';
import { MOTION_SWEEP, MOTION_WAVES } from '../../../schematic/hand-face';
import { ENCODER_DETENTS, ENCODER_KIND, JOYSTICK_KIND, KEY_SIDE, KEYPAD_KIND, keyMiddle, MOTION_KIND, MOTION_LENS, STICK, stickAt, TURN_KNOB, type HandState } from '../../../schematic/hands';
import type { Rect } from '../../../canvas/geometry';
import type { Instance } from '../../../schematic/model';
import { BOARD_COLOURS } from '../../colours';
import { moduleOf, SHAPES } from '../../modules';
import { moved, slab, turned, type Piece, type PieceMaterial } from '../pieces';
import { MM, type Vec3 } from '../space';
import type { Standing } from './soldered';

const BLACK = '#22252b';

/** Where a point of the symbol is on the module. */
function onModule(kind: string, { x, y }: { x: number; y: number }): { x: number; y: number; scale: number } {
	const face = moduleOf(kind)!.face!;
	return { x: face.x + x * face.scale, y: face.y + y * face.scale, scale: face.scale };
}

const lathe = (x: number, y: number, profile: Array<[number, number]>, colour: string, material: PieceMaterial = 'plastic', sides = 32): Piece => ({
	shape: 'lathe',
	geometry: { profile: profile.map(([r, height]) => ({ x: r, y: height })), sides },
	at: { position: [x, 0, y] },
	material,
	colour
});

const block = ({ x, y, w, h }: Rect, from: number, to: number, colour: string, material: PieceMaterial = 'plastic'): Piece => ({
	...slab(x, y, w, h, from, to, colour, 0.4 * MM),
	material
});

const standing = (name: string, x: number, y: number, half: number, to: number, pieces: Piece[]): Standing => ({ name, box: [x - half, y - half, x + half, y + half], from: 0, to, pieces });

/** How high a joystick's housing is, and the top of its cap. */
const HOUSING = 11 * MM;
const STICK_TOP = 25 * MM;
const PIVOT = 7 * MM;
/** The metal body of an encoder, and its knob from the bottom of the skirt to the top. */
const CAN = 6.5 * MM;
const KNOB = { from: 9 * MM, to: 23 * MM };
/** How far a switch under a cap goes down. */
const PRESS = 0.8 * MM;

function joystick(): Standing[] {
	const { x, y } = onModule(JOYSTICK_KIND, STICK);
	return [
		standing('housing', x, y, 11 * MM, HOUSING + 4 * MM, [
			block(SHAPES.JOYSTICK_CASE, 0, HOUSING, BLACK),
			...SHAPES.JOYSTICK_TRACKS.map((track) => block(track, 0, 9 * MM, '#3c6b4a')),
			lathe(x, y, [[7.8 * MM, HOUSING], [7.4 * MM, HOUSING + 1.6 * MM], [5.5 * MM, HOUSING + 3.2 * MM], [0, HOUSING + 4 * MM]], '#2c3037')
		])
	];
}

function encoder(): Standing[] {
	const { x, y } = onModule(ENCODER_KIND, TURN_KNOB);
	return [
		standing('encoder', x, y, 7 * MM, KNOB.from, [
			block(SHAPES.ENCODER_CAN, 0, CAN, BOARD_COLOURS.shell, 'metal'),
			lathe(x, y, [[3.5 * MM, CAN], [3.5 * MM, KNOB.from + 1 * MM], [0, KNOB.from + 1 * MM]], BOARD_COLOURS.shell, 'metal', 20)
		])
	];
}

function motion(): Standing[] {
	const { x, y, scale } = onModule(MOTION_KIND, MOTION_LENS);
	const r = MOTION_LENS.r * scale;
	const white = '#eef0ea';
	const rise = 2.5 * MM;
	// Round as a ball is, but lower, with the edges between the rings of its facets.
	const rings = Array.from({ length: 7 }, (_, i) => {
		const angle = (i / 6) * (Math.PI / 2);
		return { x: i === 6 ? 0 : r * 0.97 * Math.cos(angle), y: rise + 12.5 * MM * Math.sin(angle) };
	});
	return [
		standing('lens', x, y, r, rise + 12.5 * MM, [
			block({ x: x - r, y: y - r, w: 2 * r, h: 2 * r }, 0, rise, white),
			{ shape: 'lathe', geometry: { profile: rings, sides: 24, faceted: true }, at: { position: [x, 0, y] }, material: 'plastic', colour: white }
		])
	];
}

export const HAND_STANDING: Readonly<Record<string, () => readonly Standing[]>> = {
	[JOYSTICK_KIND]: joystick,
	[ENCODER_KIND]: encoder,
	[MOTION_KIND]: motion
};

/** What moves on one, where its settings and the hand on it have it: over the top of its circuit board. */
export function capPieces(instance: Instance, state?: HandState): Piece[] {
	const low = state?.down.has('sw') ? -PRESS : 0;
	const cap = (pieces: Piece[]) => pieces.map((piece): Piece => ({ ...moved(piece, [0, low, 0]), role: 'cap' }));
	if (instance.kind === JOYSTICK_KIND) {
		// It leans about a point in its housing: how far, from how far its cap goes.
		const middle = onModule(JOYSTICK_KIND, STICK);
		const to = onModule(JOYSTICK_KIND, stickAt(instance));
		const [dx, dz] = [to.x - middle.x, to.y - middle.y];
		const far = Math.hypot(dx, dz);
		const half = Math.asin(Math.min(far / (STICK_TOP - PIVOT), 1)) / 2;
		const quaternion = far > 0 ? ([(dz / far) * Math.sin(half), 0, (-dx / far) * Math.sin(half), Math.cos(half)] as const) : undefined;
		const [r, top] = [STICK.cap * middle.scale, STICK_TOP - PIVOT];
		const stick = lathe(middle.x, middle.y, [[2.5 * MM, 4 * MM], [2.5 * MM, top - 5 * MM], [r * 0.7, top - 5 * MM], [r, top - 3 * MM], [r, top - 1 * MM], [r * 0.93, top], [r * 0.75, top], [r * 0.4, top - 0.9 * MM], [0, top - 1.2 * MM]], BLACK);
		return cap([{ ...stick, at: { position: [middle.x, PIVOT, middle.y], ...(quaternion && { quaternion }) } }]);
	}
	if (instance.kind === ENCODER_KIND) {
		const { x, y, scale } = onModule(ENCODER_KIND, TURN_KNOB);
		const r = TURN_KNOB.r * scale;
		const degrees = ((state?.detent ?? 0) * 360) / ENCODER_DETENTS;
		return cap(
			[
				lathe(0, 0, [[r, KNOB.from], [r, KNOB.from + 3 * MM], [r * 0.88, KNOB.from + 4 * MM], [r * 0.84, KNOB.to - 1 * MM], [r * 0.76, KNOB.to], [0, KNOB.to]], BLACK),
				slab(-0.6 * MM, -r * 0.76, 1.2 * MM, r * 0.45, KNOB.to - 0.1 * MM, KNOB.to + 0.15 * MM, '#f1f3f5')
			].map((piece) => moved(turned(piece, degrees), [x, 0, y]))
		);
	}
	if (instance.kind === IR_REMOTE_KIND) return remoteKeys(remote.keys.length, heldKeys(state));
	return [];
}

/** Which keys of a remote are held. */
const heldKeys = (state?: HandState): number[] => remote.keys.flatMap(([key], i) => (state?.down.has(key) ? [i] : []));

/** What a run draws besides on one: a frame round each key held, and the waves off a motion sensor that has seen motion. */
export function handMarks(instance: Instance, state: HandState | undefined, colour: string): Piece[] {
	if (instance.kind === KEYPAD_KIND) {
		return [...(state?.down ?? [])].flatMap((key) => {
			const { x, y, scale } = onModule(KEYPAD_KIND, keyMiddle(key));
			const [half, wide] = [(KEY_SIDE * scale) / 2, 0.8 * MM];
			return [
				[x - half, y - half, 2 * half, wide],
				[x - half, y + half - wide, 2 * half, wide],
				[x - half, y - half, wide, 2 * half],
				[x + half - wide, y - half, wide, 2 * half]
			].map(([left, top, w, d]) => ({ ...slab(left, top, w, d, 0, 0.3 * MM, colour), material: 'mark' as const }));
		});
	}
	if (instance.kind === IR_REMOTE_KIND) return remoteMarks(heldKeys(state), colour);
	if (instance.kind !== MOTION_KIND || !state?.down.has('motion')) return [];
	const { x, y, scale } = onModule(MOTION_KIND, MOTION_LENS);
	return MOTION_WAVES.flatMap((radius) =>
		[0, Math.PI].map((side): Piece => ({
			shape: 'tube',
			geometry: {
				path: Array.from({ length: 9 }, (_, i): Vec3 => {
					const angle = side + (i / 8 - 0.5) * MOTION_SWEEP;
					return [x + radius * scale * Math.cos(angle), 6 * MM, y + radius * scale * Math.sin(angle)];
				}),
				radius: 0.4 * MM,
				sides: 5
			},
			at: { position: [0, 0, 0] },
			material: 'mark',
			colour
		}))
	);
}
