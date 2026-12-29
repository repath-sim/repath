/**
 * Imported by what needs every chip, board and part's code there is from the
 * start: the examples, the command line. The editor fetches the chips and some
 * modules' netlists as they are wanted, and an embed the rest too: see
 * `board-loader.ts`.
 */

import { CHIPS } from './chips';
import { registerChip } from './model';
import './editor-parts';
import './families/breakouts';
import './families/pico';

export { MORE_BOARDS } from './editor-parts';

for (const chip of CHIPS) registerChip(chip);
