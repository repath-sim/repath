/**
 * What stands on an Uno's circuit board: the USB socket, the barrel jack,
 * the reset button, the chip, the ICSP pins, and the small parts between
 * them that an R3 has.
 *
 * In the board's own frame: `x` and `z` from its centre, as its art has
 * them, and heights above its top. Heights are the real parts'. Footprints
 * are the ones the flat view draws, a little smaller than the real ones, so
 * each thing stands on its own outline in the print.
 */

import type { Vec2 } from '../../../canvas/geometry';
import { BOARD_COLOURS } from '../../colours';
import { INKS } from '../inks';
import { label } from '../labels';
import { MM } from '../space';
import {
	LEFTWARD,
	block,
	can,
	chipPart,
	crystal,
	padChip,
	pinHeader,
	portal,
	regulator,
	resetButton,
	standing,
	usbSocket,
	type Standing
} from './soldered';

/** A USB-B socket, with a white tongue. */
const usb = (): Standing =>
	usbSocket({
		box: [-272, -160, -200, -100],
		height: 10.9 * MM,
		sill: 1 * MM,
		wall: 0.6 * MM,
		cut: 1 * MM,
		back: -238,
		tongue: { inset: 6, half: 2.4 * MM, from: 4 * MM, to: 7.2 * MM, colour: INKS.insert }
	});

/** A barrel jack: a square face with a round mouth, a pin in the middle of it, and a barrel behind. */
function jack(): Standing {
	const box = [-276, 90, -196, 150] as const;
	const height = 11 * MM;
	const face = -248;
	const [half, middle, axis] = [(box[3] - box[1]) / 2, (box[1] + box[3]) / 2, 6.4 * MM];
	const mouth = Array.from({ length: 20 }, (_, i): Vec2 => {
		const angle = (i / 20) * 2 * Math.PI;
		return { x: axis + 3.05 * MM * Math.cos(angle), y: 3.05 * MM * Math.sin(angle) };
	});
	return standing('jack', box, 0, height, [
		{
			shape: 'extrude',
			geometry: { outline: portal(0, height, half, 0.8 * MM), holes: [mouth], depth: face - box[0] },
			at: { position: [face, 0, middle], quaternion: LEFTWARD },
			material: 'plastic',
			colour: BOARD_COLOURS.chip
		},
		{
			shape: 'cylinder',
			geometry: { radius: 3.55 * MM, height: box[2] - face, sides: 22 },
			at: { position: [(face + box[2]) / 2, axis, middle], quaternion: LEFTWARD },
			material: 'plastic',
			colour: BOARD_COLOURS.chip
		},
		block([face, middle - 3.3 * MM, box[2], middle + 3.3 * MM], 0, 5.4 * MM, BOARD_COLOURS.chip, 'plastic', 0.3 * MM),
		{
			shape: 'cylinder',
			geometry: { radius: 0.95 * MM, height: face - box[0] - 5, sides: 10 },
			at: { position: [(face + box[0] + 5) / 2, axis, middle], quaternion: LEFTWARD },
			material: 'metal',
			colour: INKS.tin
		}
	]);
}

const CHIP = { left: -30, right: 190, top: 60, bottom: 112, legs: 14, first: -20, step: 16 };

/** The ATmega328P in its 28-pin package, its number on it, its notch to the left as the art has it. */
function chip(): Standing[] {
	const { left, right, top, bottom, legs, first, step } = CHIP;
	const height = 4 * MM;
	const box = [left, top, right, bottom] as const;
	const leg = (name: string, x: number, from: number, to: number): Standing => {
		const foot = [x - 2, from, x + 2, to] as const;
		return standing(name, foot, 0, 2.4 * MM, [block(foot, 0, 2.4 * MM, INKS.tin, 'metal')]);
	};
	return [
		standing('chip', box, 0.6 * MM, height, [
			block(box, 0.6 * MM, height, BOARD_COLOURS.chip, 'plastic', 0.4 * MM),
			{
				shape: 'quad',
				geometry: { width: right - left - 8, depth: (right - left - 8) / 8, texture: label('chip') },
				at: { position: [(left + right) / 2, height + 0.04 * MM, (top + bottom) / 2] },
				material: 'print',
				colour: BOARD_COLOURS.chip
			}
		]),
		...Array.from({ length: legs }, (_, i) => first + i * step).flatMap((x, i) => [
			leg(`leg-${i + 1}`, x, top - 6, top),
			leg(`leg-${2 * legs - i}`, x, bottom, bottom + 6)
		])
	];
}

/** Two capacitors by the jack, a crystal by the USB chip, and a few of the small parts round the chips. */
const smallParts = (): Standing[] => [
	can('can-1', -160, 48),
	can('can-2', -160, 104),
	regulator(-104, 92),
	padChip('usb-chip', -128, -66, 20),
	crystal(-62, -66, 30, 14),
	chipPart('small-1', -128, -32, INKS.ceramic),
	chipPart('small-2', -96, -32, INKS.black),
	chipPart('small-3', -62, -36, INKS.ceramic),
	chipPart('small-4', 6, 38, INKS.ceramic),
	chipPart('small-5', 60, 38, INKS.black),
	chipPart('small-6', 150, -62, INKS.black),
	chipPart('small-7', 176, -62, INKS.black)
];

export const UNO_STANDING: readonly Standing[] = [
	usb(),
	jack(),
	...resetButton([-196, -86, -172, -62], BOARD_COLOURS.plus),
	...chip(),
	...pinHeader('icsp', [212, -20, 240, 20], [220, 232], [-12, 0, 12]),
	...smallParts()
];
