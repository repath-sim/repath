/**
 * The Nano, turned as the Uno is: USB on the left and the digital pins along
 * the top. The order is the official pinout's, for the V3 board, whose analog
 * row starts beside AREF; on the first boards it ran the other way.
 *
 * Pins: https://docs.arduino.cc/resources/pinouts/A000005-full-pinout.pdf
 * Sizes: https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf, section 6
 * Circuit: https://docs.arduino.cc/resources/schematics/A000005-schematics.pdf, V3.3
 */

import { circle, INK, ON_BOARD_328P, PCB, PITCH, PORT_NAMES, powerLight, resetPullUp, row } from './boards';
import type { BoardShape } from './chip-kinds';
import type { ChipDef } from './chips';

const TOP: readonly string[] = [
	'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'RESET', 'D0', 'D1'
];
const BOTTOM: readonly string[] = [
	'D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RESET2', 'GND2', 'VIN'
];
const START = -140;
/** The rows of pins are 15.24 mm apart, six pitches: 60 either side of the middle. The tips are out past the board's edge. */
const ROW = 60;
const EDGE = 100;

/** What the silkscreen has by each pin. */
const SILKSCREEN: Readonly<Record<string, string>> = {
	...Object.fromEntries([...TOP, ...BOTTOM].map((name) => [name, name])),
	RESET: 'RST', RESET2: 'RST', GND2: 'GND', AREF: 'REF', D0: 'RX0', D1: 'TX1'
};

/** The four LEDs in a column by the ICSP header, from the analog side. RX and TX are drawn only. */
const LIGHTS = [
	{ name: 'L', x: 59, y: 35, colour: 'amber' },
	{ name: 'PWR', x: 59, y: 11, colour: 'green' }
];

/**
 * 43.2 mm by 18 mm: the Mini-B socket out over the left edge, the chip turned
 * an eighth, its resonator, the reset button, the LEDs, the ICSP header.
 */
const ART: BoardShape['art'] = {
	paint: [
		PCB, INK.shell, INK.mouth, INK.chip, [INK.pin, 2.4], INK.shell, INK.shell, INK.reset, INK.part, INK.part, INK.header,
		...[-1, 1].flatMap(() => [...TOP.map(() => INK.gold), INK.mouth, INK.mouth])
	],
	strokes: [
		'M-170 -71 H170 V71 H-170 Z',
		// USB Mini-B, and its mouth.
		'M-183 -30 H-113 V30 H-183 Z',
		'M-183 -20 H-168 V20 H-183',
		// The ATmega328P: 7 mm square, on its eight legs a side.
		'M-46 -39 L-7 0 L-46 39 L-85 0 Z',
		quadLegs(-46, 0, 27.5, 35, 6.3),
		// The resonator.
		'M-9 -25.5 L-14.5 -20 L-29 -34.5 L-23.5 -40 Z',
		// The reset button.
		'M13 -17 H35 V17 H13 Z',
		circle(24, 0, 7),
		// RX and TX.
		'M53 -16.5 h12 v7 h-12 Z',
		'M53 -40.5 h12 v7 h-12 Z',
		// ICSP, two by three.
		'M130 -30 H170 V30 H130 Z',
		...[-1, 1].flatMap((side) => [
			...TOP.map((_, i) => circle(START + i * PITCH, side * ROW, 6)),
			// Screw holes, 1.8 mm.
			...[-160, 160].map((x) => circle(x, side * ROW, 7))
		])
	],
	fills: [140, 160].flatMap((x) => [-20, 0, 20].map((y) => `M${x - 2.5} ${y - 2.5} h5 v5 h-5 Z`)),
	print: [
		{ x: 104, y: 0, text: 'NANO', size: 11 },
		{ x: -46, y: 0, text: 'ATmega328P', size: 7 },
		{ x: -142, y: 0, text: 'USB', size: 8 },
		{ x: 74, y: -13, text: 'RX', size: 7 },
		{ x: 74, y: -37, text: 'TX', size: 7 }
	]
};

/** The legs of a square package turned an eighth: eight a side, from one distance from its middle to another. */
function quadLegs(x: number, y: number, from: number, to: number, step: number): string {
	const at = (along: number, out: number) => {
		const [u, v] = [(along + out) * Math.SQRT1_2, (along - out) * Math.SQRT1_2];
		return `${(x + u).toFixed(1)} ${(y + v).toFixed(1)}`;
	};
	const places = Array.from({ length: 8 }, (_, i) => (i - 3.5) * step);
	return places
		.flatMap((p) => [
			`M${at(p, from)} L${at(p, to)}`,
			`M${at(p, -from)} L${at(p, -to)}`,
			`M${at(from, p)} L${at(to, p)}`,
			`M${at(-from, p)} L${at(-to, p)}`
		])
		.join(' ');
}

export const ARDUINO_NANO: ChipDef = {
	id: 'ArduinoNano',
	name: 'Arduino Nano',
	role: 'microcontrollers',
	description: 'Small board on USB power that plugs into a breadboard; eight analog inputs',
	aliases: ['arduino', 'nano', 'board', 'v3', 'dev board', 'sketch', 'a6', 'a7'],
	layout: [...TOP, ...BOTTOM],
	blocks: [
		{
			...ON_BOARD_328P,
			// The surface-mount chip has two more inputs of the converter than the
			// DIP. They are on no port: nothing digital reads or drives them.
			legs: { ...ON_BOARD_328P.legs, ADC6: 'A6', ADC7: 'A7' },
			converter: { ...ON_BOARD_328P.converter!, inputs: [...ON_BOARD_328P.converter!.inputs, 'ADC6', 'ADC7'] },
			target: { name: 'Nano', mcu: 'atmega328p', board: 'AVR_NANO', variant: 'eightanaloginputs' }
		}
	],
	analog: [
		// L is straight on pin 13, with no buffer as an R3 has: it loads the pin.
		{ kind: 'resistor', a: 'D13', b: 'L_anode', ohms: 1e3 },
		{ kind: 'led', anode: 'L_anode', cathode: 'GND', colour: 'amber', light: 'L' },
		...powerLight('PWR')
	],
	pullUps: { RESET: resetPullUp(1e3) },
	optional: [...TOP, ...BOTTOM],
	boardNames: {
		...PORT_NAMES,
		A6: 'ADC6',
		A7: 'ADC7',
		RESET: 'PC6',
		RESET2: 'PC6'
	},
	joined: [
		['GND', 'GND2'],
		['RESET', 'RESET2']
	],
	power: { rails: { '5V': 5, '3V3': 3.3 }, supply: '5V', ground: 'GND', ohms: 0.5 },
	board: {
		pins: Object.fromEntries([...row(TOP, START, -EDGE), ...row(BOTTOM, START, EDGE)]),
		lead: EDGE - ROW,
		faces: 'y',
		plugs: true,
		inset: 14,
		silkscreen: SILKSCREEN,
		art: ART,
		body: { x: -183, y: -71, w: 353, h: 142 },
		// The circuit board, and its USB socket past one end.
		over: [
			{ x: -170, y: -71, w: 340, h: 142 },
			{ x: -183, y: -30, w: 70, h: 60 }
		],
		lights: LIGHTS
	},
	caveat:
		'Powered from USB: 5V and 3V3 are fixed, GND is circuit ground, VIN does nothing. Not modelled: the diode and the fuse between USB and 5V, the 50 mA limit of 3V3, and the TX and RX LEDs. A6 and A7 are analog inputs only. The L LED is on pin 13 through 1 kΩ, so pin 13 with its pull-up on reads low. Serial monitor input goes to pin 0.'
};
