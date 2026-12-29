/**
 * What the editor has from the start: the boards. The chips' table and the
 * families of parts come when wanted: see `board-loader.ts`.
 */

import { BOARDS } from './boards';
import { ARDUINO_MEGA } from './board-mega';
import { ARDUINO_NANO } from './board-nano';
import { registerChip } from './model';

/** The ones that are not in `BOARDS`. */
export const MORE_BOARDS = [ARDUINO_NANO, ARDUINO_MEGA] as const;

export const EDITOR_BOARDS = [...BOARDS, ...MORE_BOARDS];

for (const board of EDITOR_BOARDS) registerChip(board);
