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

/** DO-35: up to 3.4 mm long, 1.5 to 1.75 mm across, leads up to 0.55 mm. vishay.com/docs/81857/1n4148.pdf, page 3. */
const GLASS: DiodeCase = { length: 3.4, radius: 0.85, body: BOARD_COLOURS.glass, band: BOARD_COLOURS.bandOnGlass, lead: 0.26, wide: 1 };
/** DO-41: 4.1 to 5.2 mm long, 2.0 to 2.7 mm across, leads 0.71 to 0.86 mm. vishay.com/docs/88503/1n4001.pdf, page 4. */
const MOULDED: DiodeCase = { length: 5.2, radius: 1.35, body: BOARD_COLOURS.chip, band: BOARD_COLOURS.bandOnBlack, lead: 0.39, wide: 1 };
/** DO-201AD: 7.2 to 9.5 mm long, 4.8 to 5.3 mm across, leads 1.22 to 1.32 mm. vishay.com/docs/88516/1n5400.pdf, page 4. */
const POWER: DiodeCase = { ...MOULDED, length: 8.3, radius: 2.5, lead: 0.61, wide: 1.6 };

/** The case of a diode, by the part its preset is. */
export function diodeCase(instance: Pick<Instance, 'params'>): DiodeCase {
	const model = String(instance.params.model ?? 'silicon');
	if (model === '1N5408') return POWER;
	return ['silicon', 'germanium'].includes(model) ? GLASS : MOULDED;
}
