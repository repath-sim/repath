/**
 * Imported by what needs every board there is from the start: the parts to
 * place, the examples. An embed does not: see `board-loader.ts`.
 */

import { ARDUINO_MEGA } from './board-mega';
import { ARDUINO_NANO } from './board-nano';
import { registerChip } from './model';

/** The ones that are not in `BOARDS`. */
export const MORE_BOARDS = [ARDUINO_NANO, ARDUINO_MEGA] as const;

for (const board of MORE_BOARDS) registerChip(board);
