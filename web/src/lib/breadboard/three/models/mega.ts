/**
 * What stands on a Mega's circuit board, each thing where the board's own
 * drawing has it (see `board-mega.ts`) and at its real size.
 *
 * In the frame of `uno.ts`.
 */

import { BOARD_COLOURS } from '../../colours';
import { INKS } from '../inks';
import { MM } from '../space';
import {
	barrelJack,
	can,
	chipPart,
	crystal,
	darkLight,
	endedPart,
	largeChip,
	legChip,
	padChip,
	pinHeader,
	regulator,
	resetButton,
	usbSocket,
	type Standing
} from './soldered';

/** The resistors and capacitors a 0603 long, by where their middle is: across the board, then along its depth. */
const ACROSS: ReadonlyArray<readonly [x: number, z: number]> = [
	[-305, -123], [-305, -60], [-305, -21], [-255, -21], [-205, -21],
	[-230, 75], [-180, -140], [-180, 40], [-96, 154], [-85, -29], [85, -98]
];
const ALONG: ReadonlyArray<readonly [x: number, z: number]> = [[-287, 71], [-136, 95], [-81, 95], [-73, -91], [-60, -86]];
/** Every third one is a resistor, which is black. */
const ink = (i: number) => (i % 3 === 1 ? INKS.black : INKS.ceramic);

export const MEGA_STANDING: readonly Standing[] = [
	usbSocket({
		box: [-450, -136, -326, -44],
		height: 10.9 * MM,
		sill: 1 * MM,
		wall: 0.6 * MM,
		cut: 1.6 * MM,
		back: -388,
		tongue: { inset: 8, half: 2.8 * MM, from: 4 * MM, to: 7.2 * MM, colour: INKS.insert }
	}),
	barrelJack([-431, 113, -319, 184], -403),
	...resetButton([-382, -203, -334, -156], BOARD_COLOURS.silk),
	largeChip(0, -13, 55, 63, 3.937),
	...pinHeader('icsp', [92, -40, 132, 20], [102, 122], [-30, -10, 10]),
	...pinHeader('icsp-usb', [-286, -176, -225, -134], [-276, -256, -236], [-165, -145]),
	padChip('usb-chip', -246, -64, 20),
	crystal(-255, 5, 45, 18),
	regulator(-333, 70, true),
	can('can-1', -255, 139),
	can('can-2', -199, 139),
	endedPart('fuse', [-379, -29, -352, 26], 0.8 * MM, '#b98a3c'),
	endedPart('diode', [-252, 179, -208, 197], 2.2 * MM, BOARD_COLOURS.chip, true),
	endedPart('tantalum', [-104, 82, -92, 108], 1.2 * MM, BOARD_COLOURS.chip),
	legChip('op-amp', [-279, 30, -231, 56], 4, 1 * MM),
	legChip('regulator-3v3', [-191, 2, -169, 20], 3, 1.1 * MM),
	legChip('switch', [-128, 80, -112, 110], 4),
	legChip('transistor', [-337, -3, -320, 14], 2, 1 * MM),
	legChip('pack-1', [-310, -95, -300, -69], 4, 0.6 * MM),
	legChip('pack-2', [-260, 67, -250, 93], 4, 0.6 * MM),
	legChip('pack-3', [-185, -113, -175, -87], 4, 0.6 * MM),
	legChip('pack-4', [-185, -48, -175, -22], 4, 0.6 * MM),
	legChip('pack-5', [230, -93, 240, -67], 4, 0.6 * MM),
	darkLight('tx', -180, -78),
	darkLight('rx', -180, -60),
	...ACROSS.map(([x, z], i) => chipPart(`small-${i + 1}`, x, z, ink(i))),
	...ALONG.map(([x, z], i) => chipPart(`small-${ACROSS.length + i + 1}`, x, z, ink(i), true))
];
