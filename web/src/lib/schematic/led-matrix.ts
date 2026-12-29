/**
 * A bare 8x8 matrix of red LEDs, 1088AS, on a board that brings its eight rows
 * and eight columns to a header. No driver and no resistors: an LED lights
 * with its column over its row, anode to the column.
 *
 * Figures: 2.1 to 2.5 V at 20 mA, row cathode and column anode (OASIS 1088AS).
 * Its sheets rate an LED at 20 mA, and print no higher figure.
 */

export const LEDMATRIX_KIND = 'ledmatrix';

/** What each LED drops at 20 mA, and the current it is rated for. */
export const LEDMATRIX_VF = 2.2;
export const LEDMATRIX_RATED = 0.02;

const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8];

/** Its 64 LEDs, `11` to `88`: the row from the top, then the column from the left. */
export const MATRIX_LEDS = EIGHT.flatMap((r) => EIGHT.map((c) => ({ key: `${r}${c}`, row: `R${r}`, column: `C${c}` })));

/** The element of one LED in the engine: the first one goes by the part's own name. */
export const matrixElement = (name: string, key: string): string => (key === '11' ? name : `${name}:${key}`);
