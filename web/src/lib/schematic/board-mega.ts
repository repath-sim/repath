/**
 * The Arduino Mega 2560 R3, turned as the Uno is: USB on the left and the
 * digital pins along the top.
 *
 * In a module of its own, as each board but the Uno is: the editor and the
 * command line have it from the start (`editor-parts.ts`), an embed only for a
 * circuit that has one (`board-loader.ts`).
 *
 * Everything is where the pinout drawing has it, at a fifth of a unit to the
 * mil, so a pitch is 20 as on every other part.
 *
 * Pins: https://docs.arduino.cc/resources/pinouts/A000067-full-pinout.pdf
 * Sizes: https://docs.arduino.cc/resources/datasheets/A000067-datasheet.pdf
 * Circuit: https://docs.arduino.cc/resources/schematics/A000067-schematics.pdf, Rev3e
 */

import { BUFFERED_L, circle, headerBoxes, INK, PCB, powerLight, resetPullUp, row } from './boards';
import type { BoardShape, Paint } from './chip-kinds';
import type { BoardPin, ChipDef } from './chips';

/** Every port pin by the header pin it comes out on. */
const PORTS: Readonly<Record<string, string>> = Object.fromEntries([
	...[
		'PE0', 'PE1', 'PE4', 'PE5', 'PG5', 'PE3', 'PH3', 'PH4', 'PH5', 'PH6', 'PB4', 'PB5', 'PB6', 'PB7',
		'PJ1', 'PJ0', 'PH1', 'PH0', 'PD3', 'PD2', 'PD1', 'PD0',
		'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7',
		'PC7', 'PC6', 'PC5', 'PC4', 'PC3', 'PC2', 'PC1', 'PC0',
		'PD7', 'PG2', 'PG1', 'PG0', 'PL7', 'PL6', 'PL5', 'PL4', 'PL3', 'PL2', 'PL1', 'PL0', 'PB3', 'PB2', 'PB1', 'PB0'
	].map((port, i) => [port, `D${i}`]),
	...Array.from({ length: 16 }, (_, i) => [`P${i < 8 ? 'F' : 'K'}${i % 8}`, `A${i}`])
]);

const LEFT: readonly string[] = ['SCL', 'SDA', 'AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8'];
const RIGHT: readonly string[] = [
	'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0', '',
	'D14', 'D15', 'D16', 'D17', 'D18', 'D19', 'D20', 'D21'
];
const BOTTOM: readonly string[] = [
	'NC', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', '',
	'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '',
	'A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15'
];
/** The double header at the far end from USB, from the top: the even pins in the column nearer the chip. */
const EVENS: readonly string[] = ['5V2', ...Array.from({ length: 16 }, (_, i) => `D${22 + 2 * i}`), 'GND4'];
const ODDS: readonly string[] = ['5V3', ...Array.from({ length: 16 }, (_, i) => `D${23 + 2 * i}`), 'GND5'];

/** The rows' holes, and the tips past the edge, 210 from the middle. */
const ROW = 190;
const EDGE = 230;
/** The gap in the digital row is 160 mil, as on an Uno, so its left part is 8 off the pitch; its tips are the 2 back that a wire needs. */
const LEFT_HOLES = -252;
const LEFT_TIPS = -250;
const RIGHT_START = -40;
const BOTTOM_START = -180;

const EVEN_X = 340;
const ODD_X = 360;
/** The odd pins' tips, and the even pins' further out: a label on every pin of either column has room. */
const ODD_TIP = 420;
const EVEN_TIP = 490;

const doubleRow = (i: number) => -ROW + 20 * i;

/** The board is narrower beside the first five rows, where these are printed on nothing: they are for the drawing. */
const printX = (i: number) => (i < 5 ? 391 : 382);

const PINS: Readonly<Record<string, BoardPin>> = Object.fromEntries<BoardPin>([
	...row(LEFT, LEFT_TIPS, -EDGE).map(([name, tip]): [string, BoardPin] => {
		const hole = { x: tip.x + LEFT_HOLES - LEFT_TIPS, y: -ROW };
		// SCL and SDA have a programming header under their holes: their print is
		// in the gap before it, or past it for a name that runs along the pin.
		const print =
			name === 'SCL' || name === 'SDA' ? { x: hole.x, y: -179, size: 6, onSide: { x: hole.x, y: -126 } } : undefined;
		return [name, { ...tip, hole, ...(print && { print }) }];
	}),
	...row(RIGHT, RIGHT_START, -EDGE),
	...row(BOTTOM, BOTTOM_START, EDGE),
	// Out between the holes of the other column.
	...EVENS.map((name, i): [string, BoardPin] => {
		const y = doubleRow(i);
		return [
			name,
			{
				x: EVEN_TIP,
				y: y + 10,
				faces: 'x',
				hole: { x: EVEN_X, y },
				// Beside a screw hole, the first one's is over it.
				print: i === 0 ? { x: 327, y: y - 13 } : { x: name === 'GND4' ? 320 : 322, y },
				path: `M${EVEN_X} ${y} V${y + 10} H${EVEN_TIP}`
			}
		];
	}),
	// The print is in the way: the lead goes on after it.
	...ODDS.map((name, i): [string, BoardPin] => {
		const y = doubleRow(i);
		return [
			name,
			{
				x: ODD_TIP,
				y,
				faces: 'x',
				hole: { x: ODD_X, y },
				print: { x: printX(i), y },
				path: `M${printX(i) + 8} ${y} H${ODD_TIP}`
			}
		];
	})
]);

/** The legs of the 100-pin package, 25 a side and half a millimetre apart, out to 8 mm from its middle. */
const CHIP = { x: 0, y: -13, half: 55, reach: 63, pitch: 3.937 };

const chipLegs = Array.from({ length: 25 }, (_, i) => (i - 12) * CHIP.pitch)
	.flatMap((along) =>
		[-1, 1].flatMap((side) => [
			`M${(CHIP.x + along).toFixed(1)} ${CHIP.y + side * CHIP.half} V${CHIP.y + side * CHIP.reach}`,
			`M${CHIP.x + side * CHIP.half} ${(CHIP.y + along).toFixed(1)} H${CHIP.x + side * CHIP.reach}`
		])
	)
	.join(' ');

const ART: BoardShape['art'] = {
	paint: [
		PCB,
		...[LEFT, RIGHT, BOTTOM].flatMap((names) => headerBoxes(names, 0, 0)).map(() => INK.header), INK.header,
		INK.shell, INK.mouth, INK.header, [INK.seam, 3], INK.shell, INK.reset,
		INK.chip, [INK.pin, 2], INK.chip, INK.header, INK.shell, INK.chip, INK.shell, INK.shell, INK.header, INK.part, INK.part,
		...Array<Paint>(6).fill(INK.mouth)
	],
	strokes: [
		'M-392 -210 H372 A8 8 0 0 1 380 -202 V-110 L400 -90 V180 L380 200 V202 A8 8 0 0 1 372 210 H-392 A8 8 0 0 1 -400 202 V-202 A8 8 0 0 1 -392 -210 Z',
		...headerBoxes(LEFT, LEFT_HOLES, -ROW),
		...headerBoxes(RIGHT, RIGHT_START, -ROW),
		...headerBoxes(BOTTOM, BOTTOM_START, ROW),
		'M332 -198 H368 V158 H332 Z',
		// USB-B, and the opening its plug goes into.
		'M-450 -136 H-326 V-44 H-450 Z',
		'M-450 -122 H-430 V-58 H-450',
		// The barrel jack.
		'M-431 113 H-319 V184 H-431 Z',
		'M-411 113 V184',
		// The reset button.
		'M-382 -203 H-334 V-156 H-382 Z',
		'M-351 -179.5 A7 7 0 0 0 -365 -179.5 A7 7 0 0 0 -351 -179.5',
		// The ATmega2560, its first corner cut.
		`M${CHIP.x - CHIP.half + 6} ${CHIP.y - CHIP.half} H${CHIP.x + CHIP.half} V${CHIP.y + CHIP.half} H${CHIP.x - CHIP.half} V${CHIP.y - CHIP.half + 6} Z`,
		chipLegs,
		// The chip that speaks USB, its programming header, and the crystal.
		'M-266 -84 H-226 V-44 H-266 Z',
		'M-286 -176 H-225 V-134 H-286 Z',
		'M-282 -13 H-228 A18 18 0 0 1 -228 23 H-282 A18 18 0 0 1 -282 -13 Z',
		// The regulator and the two capacitors.
		'M-351 39 H-315 V101 H-351 Z',
		circle(-255, 139, 23),
		circle(-199, 139, 23),
		// ICSP, three by two.
		'M92 -40 H132 V20 H92 Z',
		// TX and RX.
		'M-186 -81.5 h12 v7 h-12 Z',
		'M-186 -63.5 h12 v7 h-12 Z',
		// Mounting holes, 3.2 mm.
		...[
			[-290, 190],
			[-280, -190],
			[120, -70],
			[120, 150],
			[310, -190],
			[360, 190]
		].map(([x, y]) => circle(x, y, 12.6))
	],
	fills: [
		...[102, 122].flatMap((x) => [-30, -10, 10].map((y) => [x, y])),
		...[-276, -256, -236].flatMap((x) => [-165, -145].map((y) => [x, y]))
	].map(([x, y]) => `M${x - 2.5} ${y - 2.5} h5 v5 h-5 Z`),
	print: [
		{ x: 236, y: 69, text: 'MEGA 2560', size: 15 },
		{ x: 52, y: -140, text: 'PWM', size: 8 },
		{ x: 210, y: -140, text: 'COMMUNICATION', size: 8 },
		// What the serial and I²C pins are for, over their numbers.
		...['TX3', 'RX3', 'TX2', 'RX2', 'TX1', 'RX1', 'SDA', 'SCL'].map((text, i) => ({
			x: 140 + 20 * i,
			y: -164,
			text,
			size: 7,
			onSide: { x: 140 + 20 * i, y: -158 }
		})),
		{ x: 288, y: 95, text: 'DIGITAL', size: 8 },
		{ x: -60, y: 148, text: 'POWER', size: 8 },
		{ x: 60, y: 148, text: 'ANALOG IN', size: 8, onSide: { x: 60, y: 138 } },
		{ x: 0, y: -13, text: 'ATmega2560', size: 10 },
		{ x: -358, y: -147, text: 'RESET', size: 6, onSide: { x: -358, y: -146 } },
		{ x: -385, y: -90, text: 'USB', size: 8 },
		{ x: 112, y: 29, text: 'ICSP', size: 7 },
		{ x: -165, y: -78, text: 'TX', size: 7 },
		{ x: -165, y: -60, text: 'RX', size: 7 }
	]
};

const PLACES = [...LEFT, ...RIGHT, ...BOTTOM, ...EVENS, ...ODDS].filter((name) => name !== '');

/** A pin's print: its number, or what it is with the number that tells it from its like taken off. */
const print = (name: string) => (name === 'D1' ? 'TX→1' : name === 'D0' ? 'RX←0' : name.replace(/^D(\d+)$/, '$1').replace(/^(GND|5V)\d$/, '$1'));

export const ARDUINO_MEGA: ChipDef = {
	id: 'ArduinoMega',
	name: 'Arduino Mega 2560',
	role: 'microcontrollers',
	description: 'Large board on USB power: 54 digital pins, 16 analog inputs, four serial ports',
	aliases: ['arduino', 'mega', 'mega2560', '2560', 'atmega2560', 'board', 'r3', 'dev board', 'sketch', 'serial1'],
	layout: PLACES,
	blocks: [
		{
			kind: 'mcu',
			model: 'atmega2560',
			bootloader: 'stk500v2',
			ports: Object.keys(PORTS),
			reset: 'RESET',
			legs: { ...PORTS, AVCC: '5V', AGND: 'GND', AREF: 'AREF' },
			converter: {
				inputs: ['PF', 'PK'].flatMap((port) => Array.from({ length: 8 }, (_, bit) => `${port}${bit}`)),
				aref: 'AREF',
				avcc: 'AVCC',
				agnd: 'AGND'
			},
			unmodelled: ['VIN'],
			target: { name: 'Mega', mcu: 'atmega2560', board: 'AVR_MEGA2560', variant: 'mega' }
		}
	],
	analog: [
		...BUFFERED_L,
		...powerLight('ON'),
		// On the board itself, so the two read high with nothing plugged in.
		{ kind: 'resistor', a: '5V', b: 'D20', ohms: 10e3 },
		{ kind: 'resistor', a: '5V', b: 'D21', ohms: 10e3 }
	],
	pullUps: { RESET: resetPullUp(10e3) },
	optional: PLACES.filter((name) => name !== 'NC'),
	boardNames: {
		...Object.fromEntries(Object.entries(PORTS).map(([port, pin]) => [pin, port])),
		SDA: 'D20, PD1',
		SCL: 'D21, PD0'
	},
	joined: [
		['GND', 'GND2', 'GND3', 'GND4', 'GND5'],
		['5V', 'IOREF', '5V2', '5V3'],
		['D20', 'SDA'],
		['D21', 'SCL']
	],
	power: { rails: { '5V': 5, '3V3': 3.3 }, supply: '5V', ground: 'GND', ohms: 0.5 },
	board: {
		pins: PINS,
		lead: EDGE - ROW,
		faces: 'y',
		silkscreen: Object.fromEntries(PLACES.filter((name) => name !== 'NC').map((name) => [name, print(name)])),
		staggered: ['IOREF'],
		art: ART,
		body: { x: -450, y: -210, w: 850, h: 420 },
		lights: [
			{ name: 'L', x: -180, y: -122, colour: 'amber' },
			{ name: 'ON', x: 200, y: -80, colour: 'green' }
		]
	},
	caveat:
		'Powered from USB: 5V and 3V3 are fixed, GND is circuit ground, VIN does nothing. Not modelled: the 500 mA USB fuse (a short across 5V is not stopped) and the TX and RX LEDs. SDA and SCL have 10 kΩ to 5V on the board. The L LED follows pin 13. The serial monitor shows one port at a time; its input goes to the RX pin of that port.'
};
