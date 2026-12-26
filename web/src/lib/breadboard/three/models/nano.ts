/**
 * What stands on a Nano's circuit board: the Mini-B socket, the chip turned
 * an eighth with its resonator, the reset button, the two LEDs that are not
 * simulated, the ICSP pins, and the ends of the pins it plugs in by, soldered.
 *
 * In the frame of `uno.ts`, each on its own outline in the art.
 */

import { BOARD_COLOURS } from '../../colours';
import { INKS } from '../inks';
import { MM } from '../space';
import { block, diagonalChip, diagonalResonator, pinHeader, resetButton, standing, usbSocket, type Standing } from './soldered';

const PLACES = Array.from({ length: 15 }, (_, i) => -140 + 20 * i);

/** The end of a pin over its pad: 0.64 mm square, in a little solder. */
function soldered(x: number, z: number): Standing {
	const half = 0.32 * MM;
	const pad = 5.5;
	return standing('pin', [x - pad, z - pad, x + pad, z + pad], 0, 1.3 * MM, [
		{
			shape: 'lathe',
			geometry: {
				profile: [
					{ x: pad, y: 0 },
					{ x: 3.4, y: 0.35 * MM },
					{ x: 0, y: 0.9 * MM }
				],
				sides: 8
			},
			at: { position: [x, 0, z] },
			material: 'metal',
			colour: INKS.steel
		},
		block([x - half, z - half, x + half, z + half], 0, 1.3 * MM, INKS.gold, 'metal')
	]);
}

/** An LED that nothing lights. */
const dark = (name: string, z: number): Standing =>
	standing(name, [53, z - 3.5, 65, z + 3.5], 0, 0.7 * MM, [block([53, z - 3.5, 65, z + 3.5], 0, 0.7 * MM, INKS.insert, 'plastic', 0.12 * MM)]);

export const NANO_STANDING: readonly Standing[] = [
	usbSocket({
		box: [-183, -30, -113, 30],
		height: 3.95 * MM,
		sill: 0.4 * MM,
		wall: 0.35 * MM,
		cut: 0.6 * MM,
		back: -140,
		tongue: { inset: 8, half: 1.7 * MM, from: 1.5 * MM, to: 2.3 * MM, colour: INKS.black }
	}),
	diagonalChip(-46, 0, 27.5, 35, 6.3),
	diagonalResonator(-19, -30, 20.5, 7.8),
	...resetButton([13, -17, 35, 17], BOARD_COLOURS.silk),
	dark('rx', -13),
	dark('tx', -37),
	...pinHeader('icsp', [130, -30, 170, 30], [140, 160], [-20, 0, 20]),
	...[-60, 60].flatMap((z) => PLACES.map((x) => soldered(x, z)))
];
