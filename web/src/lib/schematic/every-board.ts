/**
 * Imported by what needs every chip, board and part there is from the start:
 * the examples, the command line. The editor and an embed fetch them as they
 * are wanted: see `board-loader.ts`.
 */

import { CHIPS } from './chips';
import { registerChip } from './model';
import './editor-parts';
import './families/adapters';
import './families/analyzers';
import './families/bench';
import './families/clocks';
import './families/breakouts';
import './families/kit';
import './families/patterns';
import './families/pico';
import './families/sensors';
import './families/tracer';

export { MORE_BOARDS } from './editor-parts';

for (const chip of CHIPS) registerChip(chip);
