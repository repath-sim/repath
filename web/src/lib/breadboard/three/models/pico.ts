/**
 * What stands on a Raspberry Pi Pico: the Micro-B socket, the BOOTSEL button,
 * the converter that makes its 3.3 V, the flash, the RP2040 with its crystal,
 * the pads of the debug port, and the ends of the pins it plugs in by.
 *
 * In the frame of `uno.ts`, each on its own outline in the art, which is
 * measured on figure 3 of the datasheet named in `board-pico.ts`. That figure
 * gives no height of a part: these are what such packages have.
 */

import { PICO_DEBUG, PICO_PADS, PICO_PARTS } from '../../../schematic/board-pico';
import { BOARD_COLOURS } from '../../colours';
import { INKS } from '../inks';
import { MARK_INK, nameLabel } from '../labels';
import type { Piece } from '../pieces';
import { MM } from '../space';
import { soldered } from './nano';
import { block, endedPart, standing, usbSocket, type Standing } from './soldered';

/** Gold on the board: thinner than anything, and over its print. */
const PLATED = 0.04 * MM;

const gold = ([left, top, right, bottom]: Standing['box']): Piece => ({
	shape: 'quad',
	geometry: { width: right - left, depth: bottom - top },
	at: { position: [(left + right) / 2, PLATED, (top + bottom) / 2] },
	material: 'metal',
	colour: INKS.gold
});

/** A package with no legs, on a rim of pads. */
function flat(name: string, box: Standing['box'], height: number, print: Piece[] = []): Standing {
	const [left, top, right, bottom] = box;
	return standing(name, box, 0, height + 0.04 * MM, [
		block(box, 0, 0.15 * MM, INKS.tin, 'metal'),
		block([left + 1, top + 1, right - 1, bottom - 1], 0.05 * MM, height, BOARD_COLOURS.chip, 'plastic', 0.1 * MM),
		...print
	]);
}

/** The chip's name, as wide as fits with a margin. */
function chipName([left, top, right, bottom]: Standing['box'], height: number): Piece[] {
	const name = nameLabel('RP2040')!;
	const width = 0.8 * (right - left);
	return [
		{
			shape: 'quad',
			geometry: { width, depth: width / name.aspect, texture: name.texture },
			at: { position: [(left + right) / 2, height + 0.04 * MM, (top + bottom) / 2] },
			material: 'print',
			colour: MARK_INK
		}
	];
}

/** The button held down while the board is plugged in, to load a program: white, in a steel frame. */
function bootsel(box: Standing['box']): Standing {
	const [left, top, right, bottom] = box;
	const [x, z, radius] = [(left + right) / 2, (top + bottom) / 2, 1.37 * MM];
	return standing('bootsel', box, 0, 2 * MM, [
		block(box, 0, 1.3 * MM, INKS.tin, 'metal', 0.15 * MM),
		{
			shape: 'lathe',
			geometry: {
				profile: [
					{ x: radius, y: 1.3 * MM },
					{ x: radius, y: 1.8 * MM },
					{ x: radius - 0.2 * MM, y: 2 * MM },
					{ x: 0, y: 2 * MM }
				],
				sides: 16
			},
			at: { position: [x, 0, z] },
			material: 'plastic',
			colour: BOARD_COLOURS.silk
		}
	]);
}

const CHIP_HEIGHT = 0.85 * MM;
const { usb } = PICO_PARTS;

export const PICO_STANDING: readonly Standing[] = [
	usbSocket({
		box: usb,
		height: 2.6 * MM,
		sill: 0.3 * MM,
		wall: 0.3 * MM,
		cut: 0.7 * MM,
		back: usb[2] - 1.2 * MM,
		tongue: { inset: 0.8 * MM, half: 1.8 * MM, from: 1.3 * MM, to: 1.9 * MM, colour: INKS.black }
	}),
	bootsel(PICO_PARTS.bootsel),
	flat('converter', PICO_PARTS.converter, 0.75 * MM),
	standing('coil', PICO_PARTS.coil, 0, 1.2 * MM, [
		block(PICO_PARTS.coil, 0, 0.3 * MM, INKS.tin, 'metal'),
		block(PICO_PARTS.coil, 0.1 * MM, 1.2 * MM, BOARD_COLOURS.ferrite, 'plastic', 0.2 * MM)
	]),
	endedPart('diode', PICO_PARTS.diode, 1 * MM, BOARD_COLOURS.chip, true),
	...PICO_PARTS.capacitors.map((box) => endedPart('capacitor', box, 0.8 * MM, INKS.ceramic)),
	flat('flash', PICO_PARTS.flash, 0.55 * MM),
	flat('chip', PICO_PARTS.chip, CHIP_HEIGHT, chipName(PICO_PARTS.chip, CHIP_HEIGHT)),
	standing('crystal', PICO_PARTS.crystal, 0, 0.75 * MM, [block(PICO_PARTS.crystal, 0, 0.75 * MM, INKS.steel, 'metal', 0.15 * MM)]),
	...PICO_DEBUG.map((box) => standing('debug', box, 0, PLATED, [gold(box)])),
	...PICO_PADS.map(({ x, from, to }) => {
		const pin = soldered(x, Math.sign(to) * 70);
		const [left, right] = [x - 0.8 * MM, x + 0.8 * MM];
		const pad = [left, Math.min(from, to), right, Math.max(from, to)] as const;
		return standing('pin', pad, 0, pin.to, [gold(pad), ...pin.pieces]);
	})
];
