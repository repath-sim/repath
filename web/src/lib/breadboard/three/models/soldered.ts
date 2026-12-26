/**
 * The things soldered on a circuit board, each made for the place and the
 * size one board has it: sockets, chips, a reset button, pins, and the small
 * parts between them. `uno.ts` and `nano.ts` say what is where.
 *
 * In the board's own frame: `x` and `z` from its centre, as its art has
 * them, and heights above its top. Heights are the real parts'.
 */

import type { Vec2 } from '../../../canvas/geometry';
import { BOARD_COLOURS } from '../../colours';
import { INKS } from '../inks';
import { label } from '../labels';
import { slab, turnTo, type Piece, type PieceMaterial, type Quat } from '../pieces';
import { MM } from '../space';

/**
 * A thing on a circuit board: its footprint from the board's centre, left,
 * top, right and bottom, the heights it is between, and what it is made of.
 */
export interface Standing {
	name: string;
	box: readonly [number, number, number, number];
	from: number;
	to: number;
	pieces: Piece[];
}

/** A block over a footprint, in one material. */
export function block(box: Standing['box'], from: number, to: number, colour: string, material: PieceMaterial, bevel?: number): Piece {
	const [left, top, right, bottom] = box;
	return { ...slab(left, top, right - left, bottom - top, from, to, colour, bevel), material };
}

export const standing = (name: string, box: Standing['box'], from: number, to: number, pieces: Piece[]): Standing => ({ name, box, from, to, pieces });

/** The turn of a shape that is raised to the left, out of the board's edge: its outline's `x` is then height, and its `y` still the depth. */
export const LEFTWARD = turnTo([-1, 0, 0]);
/** An eighth of a turn about the vertical. */
const EIGHTH: Quat = [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)];

/** A rectangle standing across the board, its upper corners cut: heights along `x`. */
export const portal = (from: number, to: number, half: number, cut: number): Vec2[] => [
	{ x: from, y: -half },
	{ x: to - cut, y: -half },
	{ x: to, y: -half + cut },
	{ x: to, y: half - cut },
	{ x: to - cut, y: half },
	{ x: from, y: half }
];

/** What makes one USB socket differ from another: lengths in scene units, heights above the board. */
export interface UsbSocket {
	box: Standing['box'];
	height: number;
	/** The shell's thickness: at the bottom of the mouth, and over the rest. */
	sill: number;
	wall: number;
	/** How much of a corner is cut, outside and in the mouth. */
	cut: number;
	/** Where the mouth ends. */
	back: number;
	/** What the plug goes over: how far it is in from the mouth, half its width, the heights it is between, its colour. */
	tongue: { inset: number; half: number; from: number; to: number; colour: string };
}

/** A USB socket: a folded steel shell open to the left, with the tongue the plug goes over. */
export function usbSocket({ box, height, sill, wall, cut, back, tongue }: UsbSocket): Standing {
	const [half, middle] = [(box[3] - box[1]) / 2, (box[1] + box[3]) / 2];
	return standing('usb', box, 0, height, [
		{
			shape: 'extrude',
			geometry: {
				outline: portal(0, height, half, cut),
				holes: [portal(sill, height - wall, half - wall, 1.6 * cut)],
				depth: box[2] - box[0]
			},
			at: { position: [box[2], 0, middle], quaternion: LEFTWARD },
			material: 'metal',
			colour: INKS.tin
		},
		block([back, box[1] + wall, box[2] - wall, box[3] - wall], wall, height - wall, INKS.black, 'plastic'),
		block([box[0] + tongue.inset, middle - tongue.half, back, middle + tongue.half], tongue.from, tongue.to, tongue.colour, 'plastic', 0.3 * MM)
	]);
}

/** A reset button: a square body under a steel plate, and a round cap. */
export function resetButton(box: Standing['box'], capColour: string): Standing[] {
	const [x, z, radius] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, 7];
	const cap = [x - radius, z - radius, x + radius, z + radius] as const;
	return [
		standing('reset', box, 0, 2 * MM, [
			block(box, 0, 1.7 * MM, BOARD_COLOURS.button, 'plastic', 0.2 * MM),
			block([box[0] + 1, box[1] + 1, box[2] - 1, box[3] - 1], 1.6 * MM, 2 * MM, INKS.steel, 'metal', 0.12 * MM)
		]),
		standing('reset-cap', cap, 2 * MM, 3.2 * MM, [
			{
				shape: 'lathe',
				geometry: {
					profile: [
						{ x: radius, y: 0 },
						{ x: radius, y: 0.9 * MM },
						{ x: radius - 2, y: 1.2 * MM },
						{ x: 0, y: 1.2 * MM }
					],
					sides: 16
				},
				at: { position: [x, 2 * MM, z] },
				material: 'plastic',
				colour: capColour
			}
		])
	];
}

/** A block of pins that a programmer plugs on: its base, and a pin at each place. */
export function pinHeader(name: string, box: Standing['box'], xs: readonly number[], zs: readonly number[]): Standing[] {
	return [
		standing(name, box, 0, 2.5 * MM, [block(box, 0, 2.5 * MM, BOARD_COLOURS.chip, 'plastic', 0.35 * MM)]),
		...xs.flatMap((x) =>
			zs.map((z) => {
				const pin = [x - 2.5, z - 2.5, x + 2.5, z + 2.5] as const;
				return standing(`${name}-pin`, pin, 2.5 * MM, 8.5 * MM, [block(pin, 2.5 * MM, 8.5 * MM, INKS.gold, 'metal', 0.18 * MM)]);
			})
		)
	];
}

/** An electrolytic can: a square black foot and an aluminium barrel with a rolled edge. */
export function can(name: string, x: number, z: number): Standing {
	const radius = 23;
	const height = 5.4 * MM;
	return standing(name, [x - 25, z - 25, x + 25, z + 25], 0, height, [
		block([x - 25, z - 25, x + 25, z + 25], 0, 0.8 * MM, BOARD_COLOURS.chip, 'plastic', 0.2 * MM),
		{
			shape: 'lathe',
			geometry: {
				profile: [
					{ x: radius, y: 0.8 * MM },
					{ x: radius, y: 1.3 * MM },
					{ x: radius * 0.94, y: 1.6 * MM },
					{ x: radius, y: 1.9 * MM },
					{ x: radius, y: height - 0.4 * MM },
					{ x: radius - 0.4 * MM, y: height },
					{ x: 0, y: height }
				],
				sides: 22
			},
			at: { position: [x, 0, z] },
			material: 'metal',
			colour: INKS.tin
		}
	]);
}

/** A resistor or a small capacitor soldered flat: a body between two tinned ends. */
export function chipPart(name: string, x: number, z: number, colour: string, turned = false): Standing {
	const [long, wide, height] = [8, 5, 0.8 * MM];
	const [a, b] = turned ? [wide, long] : [long, wide];
	const core = turned ? ([x - a + 0.4, z - b * 0.55, x + a - 0.4, z + b * 0.55] as const) : ([x - a * 0.55, z - b + 0.4, x + a * 0.55, z + b - 0.4] as const);
	return standing(name, [x - a, z - b, x + a, z + b], 0, height + 0.06 * MM, [
		block([x - a, z - b, x + a, z + b], 0, height, INKS.tin, 'metal'),
		block(core, 0.02 * MM, height + 0.06 * MM, colour, 'plastic')
	]);
}

/** A package with a metal tab on one side and three legs on the other: a voltage regulator. */
export function regulator(x: number, z: number): Standing {
	const height = 1.7 * MM;
	const box = [x - 28, z - 26, x + 28, z + 26] as const;
	return standing('regulator', box, 0, height, [
		block([x - 25, z - 14, x + 25, z + 14], 0.1 * MM, height, BOARD_COLOURS.chip, 'plastic', 0.3 * MM),
		block([x - 12, z - 26, x + 12, z - 12], 0, 0.5 * MM, INKS.tin, 'metal'),
		...[-18, 0, 18].map((dx) => block([x + dx - 3, z + 12, x + dx + 3, z + 26], 0, 0.5 * MM, INKS.tin, 'metal'))
	]);
}

/** A flat square chip on a rim of pads: the second chip of an Uno, the one that speaks USB. */
export function padChip(name: string, x: number, z: number, half: number): Standing {
	const height = 0.95 * MM;
	const box = [x - half, z - half, x + half, z + half] as const;
	return standing(name, box, 0, height, [
		block(box, 0, 0.2 * MM, INKS.tin, 'metal'),
		block([x - half + 1.5, z - half + 1.5, x + half - 1.5, z + half - 1.5], 0.05 * MM, height, BOARD_COLOURS.chip, 'plastic', 0.18 * MM)
	]);
}

/** A crystal in its can, round at both ends. */
export function crystal(x: number, z: number, long: number, radius: number): Standing {
	const height = 3.4 * MM;
	const outline = [1, -1].flatMap((side) =>
		Array.from({ length: 7 }, (_, i): Vec2 => {
			const angle = ((i / 6) * Math.PI - Math.PI / 2) * 1 + (side < 0 ? Math.PI : 0);
			return { x: side * (long - radius) + radius * Math.cos(angle), y: radius * Math.sin(angle) };
		})
	);
	return standing('crystal', [x - long, z - radius, x + long, z + radius], 0, height, [
		{ shape: 'extrude', geometry: { outline, depth: height }, at: { position: [x, 0, z] }, material: 'metal', colour: INKS.tin }
	]);
}

/** A block turned an eighth about its own middle: its first length along the diagonal that goes up to the right as it is seen from above. */
function diagonal(x: number, z: number, w: number, d: number, from: number, to: number, colour: string, material: PieceMaterial, bevel?: number): Piece {
	const piece = block([x - w / 2, z - d / 2, x + w / 2, z + d / 2], from, to, colour, material, bevel);
	return { ...piece, at: { ...piece.at, quaternion: EIGHTH } };
}

/** The box around a square of this side turned an eighth. */
const diagonalBox = (x: number, z: number, long: number, wide: number): Standing['box'] => {
	const reach = ((long + wide) / 2) * Math.SQRT1_2;
	return [x - reach, z - reach, x + reach, z + reach];
};

/** A ceramic resonator, turned an eighth to lie along the side of a chip turned so, its two ends tinned. */
export function diagonalResonator(x: number, z: number, long: number, wide: number): Standing {
	const height = 0.8 * MM;
	return standing('resonator', diagonalBox(x, z, long, wide), 0, height, [
		diagonal(x, z, wide, long, 0, height - 0.06 * MM, INKS.tin, 'metal'),
		diagonal(x, z, wide + 0.2, long * 0.6, 0.02 * MM, height, INKS.ceramic, 'plastic')
	]);
}

/**
 * The ATmega328P in its square package, turned an eighth: 7 mm a side and
 * eight legs along each, `step` apart, out to `reach` from the middle.
 */
export function diagonalChip(x: number, z: number, half: number, reach: number, step: number): Standing {
	const height = 1.1 * MM;
	const legs = Array.from({ length: 8 }, (_, i) => (i - 3.5) * step).flatMap((along) =>
		[-1, 1].flatMap((side) => {
			// From the middle, along the side and out from it, turned the way the body is.
			const out = side * (half + reach) / 2;
			const place = (u: number, v: number) => [x + (u + v) * Math.SQRT1_2, z + (v - u) * Math.SQRT1_2] as const;
			const [length, wide] = [reach - half, 0.37 * MM];
			return [
				diagonal(...place(out, along), length, wide, 0, 0.35 * MM, INKS.tin, 'metal'),
				diagonal(...place(along, out), wide, length, 0, 0.35 * MM, INKS.tin, 'metal')
			];
		})
	);
	// Out to the corner legs, not to the corners of a square: there is no leg in those.
	const wide = (reach + 3.5 * step + 0.19 * MM) * Math.SQRT1_2;
	const across = Math.max(wide, half * Math.SQRT2);
	return standing('chip', [x - across, z - across, x + across, z + across], 0, height, [
		diagonal(x, z, 2 * half, 2 * half, 0.1 * MM, height, BOARD_COLOURS.chip, 'plastic', 0.2 * MM),
		{
			shape: 'quad',
			geometry: { width: 2 * half - 4, depth: 2 * half - 4, texture: label('squareChip') },
			at: { position: [x, height + 0.04 * MM, z], quaternion: EIGHTH },
			material: 'print',
			colour: BOARD_COLOURS.chip
		},
		...legs
	]);
}
