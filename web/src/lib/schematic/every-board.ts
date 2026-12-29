/**
 * Imported by what needs every chip, board and part's code there is from the
 * start: the parts to place, the examples, the command line. An embed does not:
 * see `board-loader.ts`.
 */

import { CHIPS } from './chips';
import { ARDUINO_MEGA } from './board-mega';
import { ARDUINO_NANO } from './board-nano';
import { registerChip } from './model';
import './families/adapters';
import './families/kit';
import './families/sensors';

/** The ones that are not in `BOARDS`. */
export const MORE_BOARDS = [ARDUINO_NANO, ARDUINO_MEGA] as const;

for (const chip of [...CHIPS, ...MORE_BOARDS]) registerChip(chip);
