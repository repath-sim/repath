/**
 * Boards: a microcontroller with everything it needs already around it.
 *
 * A student with an Uno thinks in its headers — pin 13, 5V, GND — not in a
 * DIP-28 that wants a supply, a crystal and a reset pull-up before it does
 * anything. A board is a chip row like any other, so it is the same engine
 * `mcu` device, the same program parameter and the same inspector as the bare
 * ATmega328P; what it adds is the board's own copper: legs named as printed,
 * the rails it holds from USB, and the parts on it that change what a sketch
 * does — the L LED on pin 13 and the reset pull-up.
 */

import type { AnalogBlock, ChipBlock, ChipDef, OpAmpSpec } from './chips';
import { ARDUINO_NAMES } from './chips-mcu';

/**
 * The LMV358 that buffers the L LED on an Uno R3, typical values off the first
 * page of its datasheet. Rail-to-rail at the output, which is why the LED sees
 * nearly the whole 5 V.
 */
const LMV358: OpAmpSpec = {
	gain: 1e5,
	gbw: 1e6,
	slew: 1e6,
	rOut: 75,
	vOs: 1.7e-3,
	iBias: 15e-9,
	swing: [0.02, 0.05]
};

/**
 * An ATmega328P as a board has it: its ports by the header pins they reach,
 * its supply the 5V rail, and Optiboot in front of the program.
 */
const ON_BOARD_328P: ChipBlock = {
	kind: 'mcu',
	model: 'atmega328p',
	// It clears MCUSR and switches the watchdog off after every reset,
	// so a sketch that resets itself through the watchdog comes back once.
	bootloader: 'optiboot',
	ports: Object.keys(ARDUINO_NAMES),
	reset: 'RESET',
	legs: { ...ARDUINO_NAMES, AVCC: '5V', AGND: 'GND', AREF: 'AREF' },
	converter: {
		inputs: ['PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5'],
		aref: 'AREF',
		avcc: 'AVCC',
		agnd: 'AGND'
	},
	// VIN feeds the regulator a barrel jack would; on USB it does nothing.
	unmodelled: ['VIN']
};

/**
 * A board's reset pull-up in parallel with the chip's own, whose middle is
 * 45 kΩ. A button from RESET to ground works against both.
 */
const resetPullUp = (ohms: number) => 1 / (1 / ohms + 1 / 45e3);

/** Header pitch, a tenth of an inch, as a chip's legs are. */
const PITCH = 20;
/** Where the tips of the header pins are, above and below the board's centre. */
const EDGE = 210;

/**
 * The headers in the order the board has them, left to right with the USB
 * jack on the left: the digital row along the top, power and analog along the
 * bottom. An empty string is the gap between two headers; NC is the power
 * header's unconnected first pin, drawn and not wireable.
 *
 * The real gap between the two digital headers is 160 mil, the famous one
 * that is not a multiple of the pitch. Here it is one empty place: a pin off
 * the grid is a pin no wire can land on.
 */
const TOP: readonly string[] = [
	'SCL', 'SDA', 'AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', '',
	'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'
];
const BOTTOM: readonly string[] = [
	'NC', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', '',
	'A0', 'A1', 'A2', 'A3', 'A4', 'A5'
];
/** Where the first place of each row is. */
const TOP_START = -180;
const BOTTOM_START = -100;

const row = (names: readonly string[], start: number, y: number) =>
	names.flatMap((name, i) => (name === '' ? [] : [[name, { x: start + i * PITCH, y }] as const]));

const UNO_PINS: Readonly<Record<string, { x: number; y: number }>> = Object.fromEntries([
	...row(TOP, TOP_START, -EDGE),
	...row(BOTTOM, BOTTOM_START, EDGE)
]);

/** From a pin's tip to its hole in the header, which sits just inside the board's edge. */
const LEAD = 32;

/** A round hole or pad. Its form is how the 3D view knows a screw hole: see `mountingHoles`. */
const circle = (x: number, y: number, r: number) => `M${x + r} ${y} A${r} ${r} 0 0 0 ${x - r} ${y} A${r} ${r} 0 0 0 ${x + r} ${y}`;

/** The outline of each header: one box around each run of places with no gap in it. */
function headerBoxes(names: readonly string[], start: number, y: number): string[] {
	const boxes: string[] = [];
	let from = -1;
	for (let i = 0; i <= names.length; i++) {
		const gap = i === names.length || names[i] === '';
		if (!gap && from < 0) from = i;
		if (gap && from >= 0) {
			const left = start + from * PITCH - PITCH / 2;
			const width = (i - from) * PITCH;
			boxes.push(`M${left} ${y - 8} h${width} v16 h${-width} Z`);
			from = -1;
		}
	}
	return boxes;
}

/**
 * The board as seen from above, USB on the left: the outline with the corner
 * the real one has cut off by the digital header, the USB and barrel jacks
 * standing out past the edge, the reset button by them, the DIP chip under
 * the analog header, the ICSP header on the right and the four mounting
 * holes. No logo: what makes it recognisable is where things are.
 */
const UNO_ART = {
	strokes: [
		'M-244 -190 H236 L250 -176 V176 L236 190 H-244 A6 6 0 0 1 -250 184 V-184 A6 6 0 0 1 -244 -190 Z',
		...headerBoxes(TOP, TOP_START, -EDGE + LEAD),
		...headerBoxes(BOTTOM, BOTTOM_START, EDGE - LEAD),
		// USB-B, and the opening its plug goes into.
		'M-272 -160 H-200 V-100 H-272 Z',
		'M-272 -150 H-252 V-110 H-272',
		// The barrel jack.
		'M-276 90 H-196 V150 H-276 Z',
		'M-262 90 V150',
		// The reset button.
		'M-196 -86 H-172 V-62 H-196 Z',
		'M-177 -74 A7 7 0 0 0 -191 -74 A7 7 0 0 0 -177 -74',
		// The ATmega328P, notch to the left, fourteen legs a side.
		'M-30 60 H190 V112 H-30 Z',
		'M-30 78 A8 8 0 0 1 -30 94',
		Array.from({ length: 14 }, (_, i) => `M${-20 + i * 16} 60 V54 M${-20 + i * 16} 112 V118`).join(' '),
		// ICSP, two by three.
		'M212 -20 H240 V20 H212 Z',
		// Mounting holes.
		...[
			[-215, -165],
			[-160, 168],
			[232, 130],
			[232, -110]
		].map(([x, y]) => circle(x, y, 6))
	],
	fills: [220, 232].flatMap((x) =>
		[-12, 0, 12].map((y) => `M${x - 2.5} ${y - 2.5} h5 v5 h-5 Z`)
	),
	print: [
		{ x: -120, y: 10, text: 'UNO', size: 15 },
		{ x: 110, y: -144, text: 'DIGITAL (PWM ~)', size: 8 },
		{ x: -30, y: 144, text: 'POWER', size: 8 },
		{ x: 130, y: 144, text: 'ANALOG IN', size: 8 },
		{ x: 80, y: 86, text: 'ATmega328P', size: 10 },
		{ x: -184, y: -50, text: 'RESET', size: 7 },
		{ x: -236, y: -130, text: 'USB', size: 8 },
		{ x: 226, y: 32, text: 'ICSP', size: 7 }
	]
};

/** What the silkscreen prints by each header pin; the datasheet's name is the hover's. */
const UNO_SILKSCREEN: Readonly<Record<string, string>> = {
	SCL: 'SCL', SDA: 'SDA', AREF: 'AREF', GND3: 'GND',
	D13: '13', D12: '12', D11: '~11', D10: '~10', D9: '~9', D8: '8',
	D7: '7', D6: '~6', D5: '~5', D4: '4', D3: '~3', D2: '2', D1: 'TX→1', D0: 'RX←0',
	IOREF: 'IOREF', RESET: 'RESET', '3V3': '3V3', '5V': '5V', GND: 'GND', GND2: 'GND', VIN: 'VIN',
	A0: 'A0', A1: 'A1', A2: 'A2', A3: 'A3', A4: 'A4', A5: 'A5'
};

/** A board's power LED, green, 1 kΩ from 5 V. */
function powerLight(name: string): AnalogBlock[] {
	return [
		{ kind: 'resistor', a: '5V', b: `${name}_anode`, ohms: 1e3 },
		{ kind: 'led', anode: `${name}_anode`, cathode: 'GND', colour: 'green', light: name }
	];
}

/**
 * The L LED, as an R3 wires it: pin 13 into one half of an LMV358 wired as a
 * follower, and the follower's output through 1 kΩ into the LED. The buffer is
 * the point of it: the LED takes its 3 mA from the op-amp, so pin 13 sees an
 * op-amp input and nothing else, and works as an input as well as on earlier
 * boards whose LED hung straight off the pin.
 */
const UNO_ANALOG: readonly AnalogBlock[] = [
	{ kind: 'opamp', plus: 'D13', minus: 'L_buffer', out: 'L_buffer', spec: LMV358 },
	// What holds the buffer's input when nothing does. On the board that is the
	// pin's leakage and its protection diodes; with neither modelled, the input's
	// bias current alone ran the node to kilovolts. 10 MΩ is chosen, not
	// measured: half a microamp at 5 V is nothing to any pull-up or drive, and a
	// pin 13 left as an input reads low with L dark.
	{ kind: 'resistor', a: 'D13', b: 'GND', ohms: 10e6 },
	{ kind: 'resistor', a: 'L_buffer', b: 'L_anode', ohms: 1e3 },
	{ kind: 'led', anode: 'L_anode', cathode: 'GND', colour: 'amber', light: 'L' },
	...powerLight('ON')
];

/** The numbered pins' other names: what the chip's datasheet calls them. */
const PORT_NAMES: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(ARDUINO_NAMES).map(([port, pin]) => [pin, port]));

/** Every header pin's. */
const DATASHEET_NAMES: Readonly<Record<string, string>> = {
	...PORT_NAMES,
	SDA: 'A4, PC4',
	SCL: 'A5, PC5',
	RESET: 'PC6'
};

export const ARDUINO_UNO: ChipDef = {
	id: 'ArduinoUno',
	name: 'Arduino Uno',
	role: 'microcontrollers',
	description: 'Whole board on USB power: printed headers, L LED and reset',
	aliases: ['arduino', 'uno', 'board', 'r3', 'genuino', 'dev board', 'sketch'],
	layout: [...TOP, ...BOTTOM].filter((name) => name !== ''),
	blocks: [ON_BOARD_328P],
	analog: UNO_ANALOG,
	pullUps: { RESET: resetPullUp(10e3) },
	// Nothing on a board has to be wired for it to run: it powers itself, and
	// a header pin left empty is the usual state of most of them.
	optional: [...TOP, ...BOTTOM].filter((name) => name !== '' && name !== 'NC'),
	boardNames: DATASHEET_NAMES,
	joined: [
		['GND', 'GND2', 'GND3'],
		['5V', 'IOREF'],
		['A4', 'SDA'],
		['A5', 'SCL']
	],
	power: { rails: { '5V': 5, '3V3': 3.3 }, supply: '5V', ground: 'GND', ohms: 0.5 },
	board: {
		pins: UNO_PINS,
		lead: LEAD,
		silkscreen: UNO_SILKSCREEN,
		staggered: ['IOREF'],
		art: UNO_ART,
		body: { x: -276, y: -190, w: 526, h: 380 },
		lights: [
			{ name: 'L', x: -100, y: -122, colour: 'amber' },
			{ name: 'ON', x: 206, y: -62, colour: 'green' }
		]
	},
	caveat:
		'Powered from USB: 5V and 3V3 are fixed, GND is circuit ground, VIN does nothing. Not modelled: the 500 mA USB fuse (a short across 5V is not stopped) and the TX and RX LEDs. The ATmega328P is the same as the ATmega328P part. The L LED follows pin 13. Serial monitor input goes to pin 0.'
};

/**
 * The Nano, turned as the Uno is: USB on the left and the digital pins along
 * the top. The order is the official pinout's, for the V3 board, whose analog
 * row starts beside AREF; on the first boards it ran the other way.
 *
 * Pins: https://docs.arduino.cc/resources/pinouts/A000005-full-pinout.pdf
 * Sizes: https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf, section 6
 * Circuit: https://docs.arduino.cc/resources/schematics/A000005-schematics.pdf, V3.3
 */
const NANO_TOP: readonly string[] = [
	'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'RESET', 'D0', 'D1'
];
const NANO_BOTTOM: readonly string[] = [
	'D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RESET2', 'GND2', 'VIN'
];
const NANO_START = -140;
/** The rows of pins are 15.24 mm apart, six pitches: 60 either side of the middle. The tips are out past the board's edge. */
const NANO_ROW = 60;
const NANO_EDGE = 100;

/** What the silkscreen has by each pin. */
const NANO_SILKSCREEN: Readonly<Record<string, string>> = {
	...Object.fromEntries([...NANO_TOP, ...NANO_BOTTOM].map((name) => [name, name])),
	RESET: 'RST', RESET2: 'RST', GND2: 'GND', AREF: 'REF', D0: 'RX0', D1: 'TX1'
};

/** The four LEDs in a column by the ICSP header, from the analog side. RX and TX are drawn only. */
const NANO_LIGHTS = [
	{ name: 'L', x: 59, y: 35, colour: 'amber' },
	{ name: 'PWR', x: 59, y: 11, colour: 'green' }
];

/**
 * 43.2 mm by 18 mm: the Mini-B socket out over the left edge, the chip turned
 * an eighth, its resonator, the reset button, the LEDs, the ICSP header.
 */
const NANO_ART = {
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
			...NANO_TOP.map((_, i) => circle(NANO_START + i * PITCH, side * NANO_ROW, 6)),
			// Screw holes, 1.8 mm.
			...[-160, 160].map((x) => circle(x, side * NANO_ROW, 7))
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
	layout: [...NANO_TOP, ...NANO_BOTTOM],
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
	optional: [...NANO_TOP, ...NANO_BOTTOM],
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
		pins: Object.fromEntries([...row(NANO_TOP, NANO_START, -NANO_EDGE), ...row(NANO_BOTTOM, NANO_START, NANO_EDGE)]),
		lead: NANO_EDGE - NANO_ROW,
		faces: 'y',
		plugs: true,
		inset: 14,
		silkscreen: NANO_SILKSCREEN,
		art: NANO_ART,
		body: { x: -183, y: -71, w: 353, h: 142 },
		// The circuit board, and its USB socket past one end.
		over: [
			{ x: -170, y: -71, w: 340, h: 142 },
			{ x: -183, y: -30, w: 70, h: 60 }
		],
		lights: NANO_LIGHTS
	},
	caveat:
		'Powered from USB: 5V and 3V3 are fixed, GND is circuit ground, VIN does nothing. Not modelled: the diode and the fuse between USB and 5V, the 50 mA limit of 3V3, and the TX and RX LEDs. A6 and A7 are analog inputs only. The L LED is on pin 13 through 1 kΩ, so pin 13 with its pull-up on reads low. Serial monitor input goes to pin 0.'
};

export const BOARDS: readonly ChipDef[] = [ARDUINO_UNO, ARDUINO_NANO];
