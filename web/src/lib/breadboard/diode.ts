/**
 * The cases a diode comes in, for both views of the board.
 *
 * Dimensions in millimetres, from the package outlines: DO-35 for the glass
 * signal diodes, DO-41 for the 1 A rectifiers and the 1 W zeners, DO-201AD for
 * the 3 A rectifier.
 */

import type { Instance } from '../schematic/model';
import { BOARD_COLOURS } from './colours';

export interface DiodeCase {
	length: number;
	radius: number;
	body: string;
	band: string;
	/** How thick its leads are, from the middle. */
	lead: number;
	/** How much wider its band is than a small one's. */
	wide: number;
}

const GLASS: DiodeCase = { length: 3.9, radius: 0.95, body: BOARD_COLOURS.glass, band: BOARD_COLOURS.bandOnGlass, lead: 0.3, wide: 1 };
const MOULDED: DiodeCase = { length: 5.2, radius: 1.35, body: BOARD_COLOURS.chip, band: BOARD_COLOURS.bandOnBlack, lead: 0.3, wide: 1 };
const POWER: DiodeCase = { ...MOULDED, length: 8.3, radius: 2.5, lead: 0.61, wide: 1.6 };

/** The case of a diode, by the part its preset is. */
export function diodeCase(instance: Pick<Instance, 'params'>): DiodeCase {
	const model = String(instance.params.model ?? 'silicon');
	if (model === '1N5408') return POWER;
	return ['silicon', 'germanium'].includes(model) ? GLASS : MOULDED;
}
