/**
 * The display module on a TM1637: four digits and a colon. How it is drawn, and
 * what a run reports about it.
 *
 * The driver is the engine's (`tm1637` in repath-core): it reads CLK and DIO and
 * acknowledges each byte. The module adds 10 kΩ from each of the two wires to
 * VCC, as the sheet's circuit does.
 */

import type { Rect } from '$lib/canvas';
import type { Tm1637Shown } from '$lib/breadboard/kits';
import type { MatrixFrame } from './max7219';

export const TM1637_KIND = 'tm1637';
/** The header, as it is printed on the board. */
export const TM1637_LEGS = ['CLK', 'DIO', 'VCC', 'GND'] as const;
export const TM1637_PULL_UP = 10_000;
/** The engine's device for display `name`, beside its supply current under the name itself. */
export const tm1637Device = (name: string) => `${name}:driver`;
export const tm1637Part = (device: string) => device.replace(/:driver$/, '');

/** The symbol's board, the face of the display on it, and its legs along the bottom. */
export const TM1637_BOARD: Rect = { x: -90, y: -45, w: 180, h: 90 };
export const TM1637_FACE: Rect = { x: -85, y: -40, w: 170, h: 68 };
export const TM1637_LEG_Y = 60;
export const tm1637LegX = (index: number) => (index - 1.5) * 20;
/** How far above the symbol's middle the digits are. */
export const TM1637_RAISE = -6;

/** The pulse width of each brightness, in sixteenths, as the chip's sheet lists them. */
const PULSE = [1, 2, 4, 10, 11, 12, 13, 14];

/**
 * What the module shows of a frame: its four digits are the registers from C0H,
 * and the eighth bit of the second is the colon.
 */
export const tm1637Shown = ({ lit, duty }: MatrixFrame): Tm1637Shown => ({
	segments: lit.slice(0, 4),
	colon: (lit[1] & 0x80) !== 0,
	brightness: PULSE.indexOf(Math.round(duty * 16))
});
