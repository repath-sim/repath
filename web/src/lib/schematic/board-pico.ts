/**
 * The Raspberry Pi Pico, turned as the Uno is: USB on the left, so its pins 1
 * to 20 are along the bottom and 21 to 40 come back along the top.
 *
 * Pins and sizes: https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf,
 * figures 2 to 4. What figure 3 gives no number for is measured on it.
 */

import { circle, INK, PITCH, row } from './boards';
import type { BoardShape, Paint } from './chip-kinds';

/** Pins 1 to 20, from the USB end. */
const BOTTOM: readonly string[] = [
	'GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND2', 'GP6', 'GP7',
	'GP8', 'GP9', 'GND3', 'GP10', 'GP11', 'GP12', 'GP13', 'GND4', 'GP14', 'GP15'
];
/** Pins 40 down to 21, from the USB end. */
const TOP: readonly string[] = [
	'VBUS', 'VSYS', 'GND7', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26',
	'RUN', 'GP22', 'GND6', 'GP21', 'GP20', 'GP19', 'GP18', 'GND5', 'GP17', 'GP16'
];
/** Every pin in the order of its number. */
export const PICO_PINS: readonly string[] = [...BOTTOM, ...[...TOP].reverse()];

const START = -190;
/** The rows of pins are 17.78 mm apart, seven pitches: 70 either side of the middle. The tips are out past the board's edge. */
const ROW = 70;
const EDGE = 100;

/** By each pin. The board has these names on its underside, and only the numbers 1, 2 and 39 on top. */
const SILKSCREEN: Readonly<Record<string, string>> = {
	...Object.fromEntries(PICO_PINS.map((name) => [name, name.startsWith('GND') ? 'GND' : name])),
	ADC_VREF: 'VREF',
	'3V3_EN': 'EN'
};

/** From a hole in to the middle of its name: between the pads and the rings of the screw holes. */
const INSET = 10.5;

/**
 * Turned a quarter, these names would be on a ring or on the board's edge: where
 * the print of each goes instead.
 */
const ON_SIDE: Readonly<Record<string, { x: number; y: number }>> = {
	VBUS: { x: -196, y: -53.8 },
	GND7: { x: -150, y: -49 },
	'3V3': { x: -110, y: -49 },
	GP16: { x: 196, y: -53.8 },
	GP0: { x: -190, y: 59 },
	GND: { x: -150, y: 58.6 },
	GP15: { x: 196, y: 53.8 }
};

/** A header pin, with its own print where turned a quarter needs one. */
function header([name, tip]: readonly [string, { x: number; y: number }]) {
	const onSide = ON_SIDE[name];
	return [name, onSide ? { ...tip, print: { x: tip.x, y: Math.sign(tip.y) * (ROW - INSET), onSide } } : tip] as const;
}

const MM = PITCH / 2.54;
/** A box of figure 3, where USB is up: millimetres from the board's left edge and from its top. As left, top, right, bottom of the board turned. */
export const onPico = (left: number, top: number, right: number, bottom: number): [number, number, number, number] =>
	[(top - 25.5) * MM, (10.5 - right) * MM, (bottom - 25.5) * MM, (10.5 - left) * MM];

/** What is on the board, in the figure's own frame. */
export const PICO_PARTS = {
	usb: onPico(6.75, -1.3, 14.25, 4.6),
	bootsel: onPico(5.27, 9.8, 8.7, 14.2),
	/** The converter that makes 3.3 V, with its coil, its diode and two capacitors. */
	converter: onPico(12.1, 9.6, 14.65, 12.15),
	coil: onPico(15.5, 9.6, 17.5, 12.15),
	diode: onPico(15.5, 4.7, 17.5, 8.5),
	capacitors: [onPico(12.36, 7.8, 14.4, 9), onPico(12.36, 12.8, 14.4, 14)],
	flash: onPico(5.6, 17.6, 7.7, 20.6),
	chip: onPico(6.95, 22.5, 13.95, 29.5),
	crystal: onPico(6.55, 33.4, 9.8, 35.8)
} as const;

/** The three pads of the debug port, on the end away from USB. */
export const PICO_DEBUG = [7.9, 10.5, 13.1].map((x) => onPico(x - 0.8, 48.6, x + 0.8, 51));
/** The half hole and the pad of each pin, out to the board's edge. */
export const PICO_PADS = [-1, 1].flatMap((side) =>
	PICO_PINS.slice(0, 20).map((_, i) => ({ x: START + i * PITCH, from: side * 62.5, to: side * 10.5 * MM }))
);

const box = ([left, top, right, bottom]: readonly [number, number, number, number]) => {
	const at = (n: number) => +n.toFixed(1);
	return `M${at(left)} ${at(top)} H${at(right)} V${at(bottom)} H${at(left)} Z`;
};
const X = 25.5 * MM;
const Y = 10.5 * MM;

export const PICO_SHAPE: BoardShape = {
	pins: Object.fromEntries([...row(TOP, START, -EDGE), ...row(BOTTOM, START, EDGE)].map(header)),
	lead: EDGE - ROW,
	faces: 'y',
	plugs: true,
	// With a gap between two names of four letters.
	inset: INSET,
	printSize: 6,
	silkscreen: SILKSCREEN,
	colour: '#1d6b3f',
	art: {
		paint: [
			'#1d6b3f', INK.shell, INK.shell, INK.chip, '#4a4e57', INK.chip, INK.part, INK.part, INK.chip, INK.chip, INK.shell,
			...PICO_DEBUG.map(() => INK.gold), '#e8eaee',
			...Array<Paint>(40).fill(INK.gold), ...Array<Paint>(4).fill(INK.mouth)
		],
		strokes: [
			`M${-X} ${-Y} H${X} V${Y} H${-X} Z`,
			...[PICO_PARTS.usb, PICO_PARTS.bootsel, PICO_PARTS.converter, PICO_PARTS.coil, PICO_PARTS.diode, ...PICO_PARTS.capacitors].map(box),
			...[PICO_PARTS.flash, PICO_PARTS.chip, PICO_PARTS.crystal, ...PICO_DEBUG].map(box),
			circle((11.95 - 25.5) * MM, (10.5 - 6.98) * MM, 10.8),
			...[-ROW, ROW].flatMap((y) => PICO_PINS.slice(0, 20).map((_, i) => circle(START + i * PITCH, y, 4))),
			// Screw holes, 2.1 mm, 2 mm from each end and 11.4 mm apart.
			...[-23.5, 23.5].flatMap((x) => [-5.7, 5.7].map((y) => circle(x * MM, y * MM, 1.05 * MM)))
		],
		fills: [],
		print: [
			{ x: -186, y: 0, text: 'USB', size: 8 },
			{ x: -106, y: 5, text: 'BOOTSEL', size: 7, onSide: { x: -87.5, y: -1.5 } },
			{ x: 4, y: 0, text: 'RP2040', size: 9 },
			{ x: 122, y: 0, text: 'Pico', size: 16 },
			{ x: 164, y: 0, text: 'DEBUG', size: 7 }
		]
	},
	body: { x: PICO_PARTS.usb[0], y: -Y, w: X - PICO_PARTS.usb[0], h: 2 * Y },
	over: [
		{ x: -X, y: -Y, w: 2 * X, h: 2 * Y },
		{ x: PICO_PARTS.usb[0], y: PICO_PARTS.usb[1], w: PICO_PARTS.usb[2] - PICO_PARTS.usb[0], h: PICO_PARTS.usb[3] - PICO_PARTS.usb[1] }
	],
	lights: [{ name: 'LED', x: -163, y: 45, colour: 'green' }]
};
