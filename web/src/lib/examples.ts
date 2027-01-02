/**
 * Circuits that ship with the app.
 *
 * The first thing a simulator has to do is show you something working. An empty
 * canvas asks you to already know how to use it.
 */

import { shelve } from './example-shelf';
import type { Instance, Point, Rotation, Schematic } from './schematic/model';
import './schematic/every-board';
import { asDrawing } from './schematic/chip-family';
import { chipOf, defaultParams, definitionOf, DIODE_PRESETS, NMOS_KP, transistorPreset } from './schematic/model';
import { SEGMENTS } from './schematic/led';
import { intelHex } from './schematic/firmware';
import {
	BLINK_SKETCH,
	BUTTON_SKETCH,
	COUNT_SKETCH,
	CLIMATE_SKETCH,
	DIMMER_SKETCH,
	DISTANCE_SKETCH,
	RING_SKETCH,
	KNOB_SKETCH,
	MUX_SKETCH,
	MATRIX_SKETCH,
	MELODY_SKETCH,
	MOTOR_SKETCH,
	KEYPAD_SKETCH,
	KEYPAD_DISPLAY_SKETCH,
	STEPPER_SKETCH,
	NIGHT_LIGHT_SKETCH,
	POT_SKETCH,
	RECEIVER_SKETCH,
	REMOTE_SKETCH,
	ONE_WIRE_SKETCH,
	THERMOMETER_SKETCH,
	VOLTMETER_SKETCH
} from './example-sketches';
import type { Analysis } from './format';
import { PITCH, holeAtOffset, holeOffset } from './breadboard/board';
import { footprintOf } from './breadboard/footprints';
import type { Breadboard, JumperColour, LegEnd } from './breadboard/lower';

export interface Example {
	id: string;
	name: string;
	description: string;
	stopTime: number;
	/** Which analysis shows this circuit off. Defaults to transient. */
	analysis?: Analysis;
	/** Sweep range, for the ones meant to be looked at in the frequency domain. */
	frequencyRange?: { start: number; stop: number };
	/** The DC sweep, for the ones meant to be looked at as a curve against a source. */
	dcSweep?: { source?: string; start: number; stop: number; step: number; currents?: string[] };
	build: () => Schematic;
	/** Where the parts are plugged in, for a circuit built on a breadboard: given what `build` just made. */
	breadboard?: (schematic: Schematic) => Breadboard;
}

let counter = 0;
const nextId = () => `x${++counter}`;

interface Placed {
	kind: string;
	name: string;
	x: number;
	y: number;
	rotation?: 0 | 90 | 180 | 270;
	params?: Record<string, number | string>;
	/** Fields left off, so the part has what one saved without them has. */
	without?: string[];
	/** Labels moved off their usual place, where that place is taken. */
	labels?: Instance['labels'];
}

function build(parts: Placed[], wires: Array<[number, number, number, number]>): Schematic {
	return {
		instances: parts.map((p) => ({
			id: nextId(),
			kind: p.kind,
			name: p.name,
			x: p.x,
			y: p.y,
			rotation: p.rotation ?? 0,
			params: Object.fromEntries(
				Object.entries({ ...asDrawing(defaultParams(p.kind)), ...(p.params ?? {}) }).filter(([key]) => !p.without?.includes(key))
			),
			...(p.labels ? { labels: p.labels } : {})
		})),
		// Written as plain runs and stored as short polylines; connectivity joins
		// them where their ends meet, exactly as if they had been drawn that way.
		wires: wires.map(([x1, y1, x2, y2]) => ({
			id: nextId(),
			points: [
				{ x: x1, y: y1 },
				{ x: x2, y: y2 }
			]
		}))
	};
}

/** A PN2222A, which takes the current of a small motor or a relay: its published SPICE figures. */
const PN2222A = { is: 14.34e-15, bf: 255.9, vaf: 74.03, cjc: 7.306e-12, tf: 411e-12 };
/** A 1N4148, across the coil of a small relay. */
const SIGNAL_DIODE = { model: 'silicon', ...DIODE_PRESETS.silicon };
/** A 1N5819, across one that is switched hundreds of times a second: it has no charge to clear first. */
const SCHOTTKY = { model: 'schottky', ...DIODE_PRESETS.schottky };

/** The one board a breadboard example is built on. */
const BOARD = 'board';

const hole = (name: string): LegEnd => ({ on: BOARD, hole: name });

/**
 * Bends that take a jumper from an Uno header past the board's edge, along
 * it and into its hole, one lane each. The headers are level with the rails,
 * so a straight jumper from a socket runs over the sockets beside it. The Uno
 * is laid out with these sockets where the lanes start (`layTable`): D13 at
 * (-440, 2), D2 at (-200, 2), 5V at (-360, 358), GND at (-340, 358) and A0
 * at (-260, 358). The lanes of one example nest, so no two of them cross.
 */
const OVER_D13_TO_11: Point[] = [
	{ x: -440, y: -60 },
	{ x: 200, y: -60 }
];
const OVER_D2_TO_17: Point[] = [
	{ x: -200, y: -60 },
	{ x: 320, y: -60 }
];
/** The ground beside pin 13 past a jumper from pin 2, to the rail. */
const OVER_GND_TO_19: Point[] = [
	{ x: -460, y: -76 },
	{ x: 360, y: -76 }
];
const OVER_D13_TO_27: Point[] = [
	{ x: -440, y: -80 },
	{ x: 520, y: -80 }
];
const UNDER_A0: Point[] = [
	{ x: -260, y: 380 },
	{ x: 140, y: 380 }
];
const UNDER_GND: Point[] = [
	{ x: -340, y: 400 },
	{ x: 160, y: 400 }
];
const UNDER_5V: Point[] = [
	{ x: -360, y: 420 },
	{ x: 200, y: 420 }
];
/** Pins 9 to 2, from the left, to the eight wires of a keypad, which is over the board. */
const overToKey = (pin: number): Point[] => {
	const lane = -32 - 8 * (pin - 2);
	return [
		{ x: pin > 7 ? -180 - 20 * pin : -160 - 20 * pin, y: lane },
		{ x: 340 - 20 * pin, y: lane }
	];
};
/** Pins 9 and 10 to a distance sensor, which is over the board. */
const OVER_TO_TRIG: Point[] = [
	{ x: -360, y: -70 },
	{ x: 120, y: -70 }
];
const OVER_TO_ECHO: Point[] = [
	{ x: -380, y: -50 },
	{ x: 140, y: -50 }
];
/** Pin 6 to a ring of LEDs, which is over the board. */
const OVER_D6_TO_2: Point[] = [
	{ x: -280, y: -50 },
	{ x: 20, y: -50 }
];
/** Pin 7 to a DHT22, and the bus to an LCD past it, both over the board. */
const OVER_TO_DATA: Point[] = [
	{ x: -300, y: -40 },
	{ x: 40, y: -40 }
];
const OVER_TO_SDA: Point[] = [
	{ x: -500, y: -54 },
	{ x: 480, y: -54 }
];
const OVER_TO_SCL: Point[] = [
	{ x: -520, y: -68 },
	{ x: 500, y: -68 }
];
/** The bus to an OLED, which is over the board. */
const OVER_TO_OLED_SDA: Point[] = [
	{ x: -500, y: -54 },
	{ x: 100, y: -54 }
];
const OVER_TO_OLED_SCL: Point[] = [
	{ x: -520, y: -68 },
	{ x: 80, y: -68 }
];
/** Pin 9 and the ground beside pin 13 to a transistor under a motor. */
const OVER_D9_TO_3: Point[] = [
	{ x: -360, y: -50 },
	{ x: 40, y: -50 }
];
/** A Mega's pin 19 to the TX of a Nano. */
const OVER_TO_NANO_TX: Point[] = [
	{ x: -260, y: -64 },
	{ x: 720, y: -64 }
];
const OVER_GND_TO_4: Point[] = [
	{ x: -460, y: -70 },
	{ x: 60, y: -70 }
];
const OVER_D13_TO_10: Point[] = [
	{ x: -440, y: -60 },
	{ x: 180, y: -60 }
];
/** Pin 9 to the signal socket of a servo, which is over the board. */
const OVER_D9_TO_SERVO: Point[] = [
	{ x: -360, y: -60 },
	{ x: 120, y: -60 }
];

/** A 4511's segments a, b and c past the digit it drives, one lane inside the next. */
const OVER_TO_SEGMENT_A: Point[] = [
	{ x: 700, y: -72 },
	{ x: 1140, y: -72 }
];
const OVER_TO_SEGMENT_B: Point[] = [
	{ x: 720, y: -56 },
	{ x: 1120, y: -56 }
];
const OVER_TO_SEGMENT_C: Point[] = [
	{ x: 740, y: -40 },
	{ x: 1100, y: -40 }
];
/** The first bit of a count past the power of a 4511, to its A. */
const UNDER_TO_A: Point[] = [
	{ x: 480, y: 380 },
	{ x: 760, y: 380 }
];

/** The hole of every leg of a chip or a display, from the one of its first: its notch at the left. */
function seated(kind: string, first: string): Record<string, string> {
	const { legs, shape } = footprintOf(kind)!;
	const from = holeOffset(first)!;
	const at = shape.kind === 'rigid' ? shape.at : [];
	return Object.fromEntries(legs.map(({ name }, i) => [name, holeAtOffset({ x: from.x + at[i].col * PITCH, y: from.y + at[i].row * PITCH })!]));
}

/** The holes of a board that plugs in, from its two rows and its first column. */
function across(kind: string, top: string, bottom: string, column: number): Record<string, string> {
	const { layout } = chipOf(kind)!;
	const half = layout.length / 2;
	return Object.fromEntries(layout.map((pin, i) => [pin, i < half ? `${top}${column + i}` : `${bottom}${column + i - half}`]));
}

/**
 * A breadboard for parts `build` made, found by name: each part's legs by
 * hole name, and jumpers as two ends, a colour and any bends. A jumper end
 * is a hole, or a socket of an Uno as its name and the pin: `U1.D13`.
 */
function plugged(
	schematic: Schematic,
	legs: Record<string, Record<string, string>>,
	jumpers: Array<[from: string, to: string, colour: JumperColour, bends?: Point[]]>,
	turned: Record<string, Rotation> = {}
): Breadboard {
	const id = (name: string) => schematic.instances.find((i) => i.name === name)!.id;
	const end = (at: string): LegEnd => {
		const dot = at.indexOf('.');
		return dot < 0 ? hole(at) : { on: id(at.slice(0, dot)), hole: at.slice(dot + 1) };
	};
	return {
		boards: [{ id: BOARD, x: 0, y: 0, size: '830', rails: 'continuous' }],
		placements: Object.entries(legs).map(([name, ends]) => ({
			part: id(name),
			legs: Object.fromEntries(Object.entries(ends).map(([leg, at]) => [leg, hole(at)])),
			rotation: turned[name] ?? 0
		})),
		jumpers: jumpers.map(([from, to, colour, bends]) => ({
			id: nextId(),
			from: end(from),
			to: end(to),
			colour,
			...(bends ? { bends: bends.map((bend) => ({ ...bend })) } : {})
		}))
	};
}

/**
 * The program the microcontroller example runs, assembled by hand: each row is
 * an instruction as the AVR Instruction Set Manual encodes it, beside what it
 * is. Hand-written rather than compiled, so the example carries nothing of the
 * Arduino core with it; the file a toolchain would write is built from these
 * rows, so the source and the program cannot drift apart.
 *
 * D13 (PB5) toggles every 8 000 000 cycles, half a second at 16 MHz, so it
 * blinks once a second. Each time it comes on the program sends the next digit
 * of a count, and each time it goes off a newline, at 9600 baud. All the while
 * it copies D2 (PD2, read with its pull-up on) onto D12 (PB4), lit while the
 * button holds D2 low.
 *
 * The half period, counted from the manual's cycle times: 16 cycles from the
 * start of the toggle to the end of the byte's write, the same whichever way
 * the LED went; 3 of padding; 17 passes of the outer loop at 9 · 52 287 + 4
 * cycles each, the button copy taking 5 cycles whether it is pressed or not;
 * and 2 back to the top — 16 + 3 + 17 · 470 587 + 2 = 8 000 000. A press or a
 * release that lands between the copy's two reads of D2 makes that one pass a
 * cycle longer or shorter, which nobody watching an LED will notice.
 */
const BLINK_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe300], 'ldi  r16, 0x30        ; D13 and D12 are outputs'],
	[[0xb904], 'out  DDRB, r16'],
	[[0x9a5a], 'sbi  PORTD, 2         ; D2 an input, its pull-up on'],
	[[0xe607], 'ldi  r16, 103         ; 9600 baud at 16 MHz'],
	[[0x9300, 0x00c4], 'sts  UBRR0L, r16'],
	[[0xe008], 'ldi  r16, 0x08'],
	[[0x9300, 0x00c1], 'sts  UCSR0B, r16      ; transmitter on'],
	[[0xe330], "ldi  r19, '0'         ; the count's last digit"],
	[[0x9a1d], 'loop: sbi PINB, 5     ; toggle D13'],
	[[0xe00a], "ldi  r16, '\n'        ; going off: a newline"],
	[[0x992d], 'sbic PORTB, 5         ; coming on: the next digit'],
	[[0x9533], 'inc  r19'],
	[[0x333a], "cpi  r19, '9' + 1"],
	[[0xf409], 'brne digit'],
	[[0xe330], "ldi  r19, '0'"],
	[[0x992d], 'digit: sbic PORTB, 5'],
	[[0x2f03], 'mov  r16, r19'],
	[[0x9110, 0x00c0], 'send: lds r17, UCSR0A'],
	[[0xff15], 'sbrs r17, UDRE0       ; wait for room to send'],
	[[0xcffc], 'rjmp send'],
	[[0x9300, 0x00c6], 'sts  UDR0, r16'],
	[[0x0000, 0x0000, 0x0000], 'nop ×3                ; to make the half period exact'],
	[[0xe121], 'ldi  r18, 17'],
	[[0xe38f], 'outer: ldi r24, lo8(52287)'],
	[[0xec9c], 'ldi  r25, hi8(52287)'],
	[[0x994a], 'inner: sbic PIND, 2   ; D2 high: D12 off'],
	[[0x982c], 'cbi  PORTB, 4'],
	[[0x9b4a], 'sbis PIND, 2          ; D2 low: D12 on'],
	[[0x9a2c], 'sbi  PORTB, 4'],
	[[0x9701], 'sbiw r24, 1'],
	[[0xf7d1], 'brne inner'],
	[[0x952a], 'dec  r18'],
	[[0xf7b1], 'brne outer'],
	[[0xcfe2], 'rjmp loop']
];

/**
 * The LED matrix example's program, assembled by hand like the blink's: what
 * a sketch with SPI.h and LedControl's register writes does, with nothing of
 * the Arduino core in it. As a sketch:
 *
 *     void send(byte address, byte value) {
 *       digitalWrite(10, LOW);
 *       SPI.transfer(address);
 *       SPI.transfer(value);
 *       digitalWrite(10, HIGH);
 *     }
 *     void setup() {
 *       pinMode(10, OUTPUT);
 *       digitalWrite(10, HIGH);
 *       SPI.begin();
 *       SPI.beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE0));
 *       send(0x0F, 0); send(0x0B, 7); send(0x09, 0); send(0x0A, 8); send(0x0C, 1);
 *     }
 *     void loop() {
 *       for (byte row = 0; row < 8; row++) send(row + 1, SMILEY[row]);
 *       delay(500);
 *       for (byte row = 0; row < 8; row++) send(row + 1, HEART[row]);
 *       delay(500);
 *     }
 *
 * Each word is CS low, the register's address and its value through the SPI
 * at 8 MHz, and CS high, on whose rising edge the MAX7219 latches it. The
 * tables are address-value pairs in flash, read with `lpm`.
 */
const MATRIX_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe20c], 'ldi  r16, 0x2C         ; D10 (CS), D11 (MOSI) and D13 (SCK) are outputs'],
	[[0xb904], 'out  DDRB, r16'],
	[[0x9a2a], 'sbi  PORTB, 2          ; CS high: the module ignores the clock'],
	[[0xe500], 'ldi  r16, 0x50         ; SPE | MSTR: a master, mode 0, MSB first'],
	[[0xbd0c], 'out  SPCR, r16'],
	[[0xe001], 'ldi  r16, 1            ; SPI2X: fosc/2, as SPISettings(8000000) sets'],
	[[0xbd0d], 'out  SPSR, r16'],
	[[0xe5e6], "ldi  r30, lo8(SETUP)   ; LedControl's five set-up words"],
	[[0xe0f0], 'ldi  r31, hi8(SETUP)'],
	[[0xe045], 'ldi  r20, 5'],
	[[0xd011], 'rcall words'],
	[[0xe6e0], 'loop: ldi r30, lo8(SMILEY)'],
	[[0xe0f0], 'ldi  r31, hi8(SMILEY)'],
	[[0xd004], 'rcall picture'],
	[[0xe7e0], 'ldi  r30, lo8(HEART)'],
	[[0xe0f0], 'ldi  r31, hi8(HEART)'],
	[[0xd001], 'rcall picture'],
	[[0xcff9], 'rjmp loop'],
	[[0xe048], 'picture: ldi r20, 8    ; eight rows from Z, then half a second'],
	[[0xd008], 'rcall words'],
	[[0xe228], 'ldi  r18, 40'],
	[[0xe580], 'outer: ldi r24, lo8(50000)'],
	[[0xec93], 'ldi  r25, hi8(50000)'],
	[[0x9701], 'inner: sbiw r24, 1'],
	[[0xf7f1], 'brne inner             ; 4 cycles a pass: 40 × 50 000 × 4 = 8 000 000'],
	[[0x952a], 'dec  r18'],
	[[0xf7d1], 'brne outer'],
	[[0x9508], 'ret'],
	[[0x982a], 'words: cbi PORTB, 2    ; r20 address-value pairs from Z: CS low'],
	[[0x9105], 'lpm  r16, Z+'],
	[[0xd006], 'rcall transfer'],
	[[0x9105], 'lpm  r16, Z+'],
	[[0xd004], 'rcall transfer'],
	[[0x9a2a], 'sbi  PORTB, 2          ; CS high: the word is latched'],
	[[0x954a], 'dec  r20'],
	[[0xf7c1], 'brne words'],
	[[0x9508], 'ret'],
	[[0xbd0e], 'transfer: out SPDR, r16 ; SPI.transfer(r16)'],
	[[0xb51d], 'wait: in r17, SPSR'],
	[[0xff17], 'sbrs r17, SPIF         ; until the byte is out'],
	[[0xcffd], 'rjmp wait'],
	[[0xb51e], 'in   r17, SPDR         ; reading SPDR clears SPIF'],
	[[0x9508], 'ret'],
	[
		[0x000f, 0x070b, 0x0009, 0x080a, 0x010c],
		'SETUP: .db 0x0F, 0, 0x0B, 7, 9, 0, 0x0A, 8, 0x0C, 1 ; test off, 8 rows, no decode, intensity 8, on'
	],
	[
		[0x3c01, 0x4202, 0xa503, 0x8104, 0xa505, 0x9906, 0x4207, 0x3c08],
		'SMILEY: .db 1, 0x3C, 2, 0x42, 3, 0xA5, 4, 0x81, 5, 0xA5, 6, 0x99, 7, 0x42, 8, 0x3C'
	],
	[
		[0x0001, 0x6602, 0xff03, 0xff04, 0xff05, 0x7e06, 0x3c07, 0x1808],
		'HEART: .db 1, 0, 2, 0x66, 3, 0xFF, 4, 0xFF, 5, 0xFF, 6, 0x7E, 7, 0x3C, 8, 0x18'
	]
];

/**
 * The program the buzzer example runs, assembled by hand like the blink's.
 *
 * A hardware tone: Timer2 in CTC mode with OC2A — the Uno's pin 11 — set to
 * toggle on every compare match, so the pin is a square wave at 16 MHz / 64 /
 * 2 / (OCR2A + 1), 125 000 / (OCR2A + 1) Hz, with no interrupt in the way.
 * Each note writes its count to OCR2A, zeroes the timer and connects OC2A; at
 * its end OC2A is let go, which hands the pin back to PORTB3, low, for 50 ms
 * of silence before the next. A rest only waits. The wait is 39 998 turns of a
 * four-cycle loop and six cycles more, 10 ms less a quarter of a microsecond,
 * a unit.
 *
 * The tune is the first line of Twinkle, Twinkle, Little Star, in the fifth
 * octave, where the counts land within five cents of every note: C 238
 * (523.0 Hz), D 212 (586.9), E 189 (657.9), F 178 (698.3), G 158 (786.2), A
 * 141 (880.3). A beat is 250 ms of note and 50 of gap, a half note 550 and 50,
 * and the line ends on 700 ms of rest before it starts again.
 */
const MELODY_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'ldi  r16, 0x08        ; D11 (PB3) an output, low'],
	[[0xb904], 'out  DDRB, r16'],
	[[0xe004], 'ldi  r16, 0x04        ; Timer2 counts at 16 MHz / 64'],
	[[0x9300, 0x00b1], 'sts  TCCR2B, r16'],
	[[0x2733], 'clr  r19'],
	[[0xe4e6], 'restart: ldi r30, lo8(melody)'],
	[[0xe0f0], 'ldi  r31, hi8(melody)'],
	[[0x9115], "next: lpm r17, Z+     ; the note's count; 0 for a rest"],
	[[0x9125], 'lpm  r18, Z+          ; how long, in 10 ms; 0 to start over'],
	[[0x2322], 'tst  r18'],
	[[0xf3d1], 'breq restart'],
	[[0x2311], 'tst  r17'],
	[[0xf039], 'breq rest'],
	[[0x9310, 0x00b3], 'sts  OCR2A, r17'],
	[[0x9330, 0x00b2], 'sts  TCNT2, r19       ; from the bottom'],
	[[0xe402], 'ldi  r16, 0x42        ; CTC, OC2A toggling on each match'],
	[[0x9300, 0x00b0], 'sts  TCCR2A, r16'],
	[[0xd006], 'rest: rcall wait'],
	[[0xe002], 'ldi  r16, 0x02        ; CTC, OC2A let go: the pin low'],
	[[0x9300, 0x00b0], 'sts  TCCR2A, r16'],
	[[0xe025], 'ldi  r18, 5           ; 50 ms between notes'],
	[[0xd001], 'rcall wait'],
	[[0xcfec], 'rjmp next'],
	[[0xe38e], 'wait: ldi r24, lo8(39998)'],
	[[0xe99c], 'ldi  r25, hi8(39998)'],
	[[0x9701], 'tick: sbiw r24, 1'],
	[[0xf7f1], 'brne tick'],
	[[0x952a], 'dec  r18'],
	[[0xf7d1], 'brne wait'],
	[[0x9508], 'ret'],
	// The tune, a count and a length a note: the count in the low byte of
	// each word, which is the one `lpm` reads first.
	[[0x19ee, 0x19ee, 0x199e, 0x199e, 0x198d, 0x198d, 0x379e], 'melody: C C G G A A G-'],
	[[0x19b2, 0x19b2, 0x19bd, 0x19bd, 0x19d4, 0x19d4, 0x37ee], 'F F E E D D C-'],
	[[0x4600, 0x0000], 'rest 700 ms, then start over']
];

/**
 * The program the Uno counting example runs, assembled by hand the same way:
 * `shiftOut()` into a 74HC595 and a pulse on its latch, the next digit every
 * half second, 0 to 9 and round again.
 *
 * D8 (PB0) is the 595's SER, D12 (PB4) its SRCLK and D10 (PB2) its RCLK. A
 * pattern goes out top bit first, so bit 7 lands on QH and bit 0 on QA: bit 0
 * is segment a, bit 6 is g and bit 7, the point, is never set.
 *
 * Every path is the same length, so the half second is exact: 7 cycles to
 * fetch the pattern, 8 · 10 − 1 to shift it out, 4 to latch it, 88 passes of
 * the delay at 4 · 22 726 + 4 each and 6 to step to the next digit, wrapping
 * or not — 7 + 79 + 4 + 7 999 904 + 6 = 8 000 000.
 */
const COUNT_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe105], 'ldi  r16, 0x15        ; D8, D10 and D12 are outputs'],
	[[0xb904], 'out  DDRB, r16'],
	[[0xe030], 'ldi  r19, 0           ; the digit on show'],
	[[0xe4e0], 'next: ldi r30, lo8(table)'],
	[[0xe0f0], 'ldi  r31, hi8(table)  ; the table is inside one 256-byte page'],
	[[0x0fe3], 'add  r30, r19'],
	[[0x9144], 'lpm  r20, Z           ; that digit\'s segments'],
	[[0xe028], 'ldi  r18, 8'],
	[[0x2755], 'bit: clr r21'],
	[[0xfb47], 'bst  r20, 7           ; the top bit onto D8,'],
	[[0xf950], 'bld  r21, 0'],
	[[0xb955], 'out  PORTB, r21       ; with D10 and D12 low'],
	[[0x9a2c], 'sbi  PORTB, 4         ; D12 rises: the 595 takes it'],
	[[0x0f44], 'lsl  r20'],
	[[0x952a], 'dec  r18'],
	[[0xf7c1], 'brne bit'],
	[[0xe054], 'ldi  r21, 0x04'],
	[[0xb955], 'out  PORTB, r21       ; D10 rises: all eight reach the outputs'],
	[[0x2755], 'clr  r21'],
	[[0xb955], 'out  PORTB, r21'],
	[[0xe568], 'ldi  r22, 88'],
	[[0xec86], 'outer: ldi r24, lo8(22726)'],
	[[0xe598], 'ldi  r25, hi8(22726)'],
	[[0x9701], 'inner: sbiw r24, 1'],
	[[0xf7f1], 'brne inner'],
	[[0x956a], 'dec  r22'],
	[[0xf7d1], 'brne outer'],
	[[0x9533], 'inc  r19'],
	[[0x303a], 'cpi  r19, 10'],
	[[0xf409], 'brne same'],
	[[0xe030], 'ldi  r19, 0'],
	[[0xcfe3], 'same: rjmp next'],
	[
		[0x063f, 0x4f5b, 0x6d66, 0x077d, 0x6f7f, 0x0000],
		'table: 3F 06 5B 4F 66 6D 7D 07 7F 6F  ; 0 to 9, and two bytes of padding'
	]
];

/**
 * The program the servo example runs, assembled by hand the same way: what the
 * Servo library's Knob sketch does, without the library. It reads A0 over and
 * over and sends the servo on D9 a pulse of 544 to 2400 µs every 20 ms.
 *
 * Timer1 makes the pulses in hardware, in fast PWM with ICR1 as TOP (mode 14)
 * at 16 MHz / 8: a tick is 0.5 µs and 40 000 of them are 20 ms. OC1A, which is
 * D9, goes high at BOTTOM and low when the count reaches OCR1A. The pulse in
 * ticks is 1088 + ADC · 29 / 8, 1088 (544 µs) to 4796 (2398 µs): the
 * library's map() to 0–180° and back, within half a degree, and no division.
 * One conversion a period, started each time Timer1 reaches TOP: OCR1A takes
 * a new value only at BOTTOM, so a pulse is never cut short. The timer is
 * started once the first conversion has set the width; writing TCCR1B again
 * on every pass changes nothing.
 */
const KNOB_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe400], 'ldi  r16, 0x40        ; AVCC the reference, A0 the input'],
	[[0x9300, 0x007c], 'sts  ADMUX, r16'],
	[[0xe807], 'ldi  r16, 0x87        ; converter on, its clock 16 MHz / 128'],
	[[0x9300, 0x007a], 'sts  ADCSRA, r16'],
	[[0x9a21], 'sbi  DDRB, 1          ; D9 an output'],
	[[0xe90c], 'ldi  r16, hi8(39999)  ; TOP: 20 ms of 0.5 µs ticks'],
	[[0x9300, 0x0087], 'sts  ICR1H, r16'],
	[[0xe30f], 'ldi  r16, lo8(39999)'],
	[[0x9300, 0x0086], 'sts  ICR1L, r16'],
	[[0xe802], 'ldi  r16, 0x82        ; OC1A high at BOTTOM, low at OCR1A'],
	[[0x9300, 0x0080], 'sts  TCCR1A, r16'],
	[[0xe14d], 'ldi  r20, 29'],
	[[0xec07], 'loop: ldi r16, 0xC7   ; start a conversion'],
	[[0x9300, 0x007a], 'sts  ADCSRA, r16'],
	[[0x9100, 0x007a], 'wait: lds r16, ADCSRA'],
	[[0xfd06], 'sbrc r16, ADSC        ; until it is done'],
	[[0xcffc], 'rjmp wait'],
	[[0x9180, 0x0078], 'lds  r24, ADCL        ; low byte first'],
	[[0x9190, 0x0079], 'lds  r25, ADCH'],
	[[0x9f84], 'mul  r24, r20         ; ADC · 29'],
	[[0x01d0], 'movw r26, r0'],
	[[0x9f94], 'mul  r25, r20'],
	[[0x0db0], 'add  r27, r0'],
	[[0x95b6, 0x95a7, 0x95b6, 0x95a7, 0x95b6, 0x95a7], 'lsr r27 / ror r26 ×3 ; / 8'],
	[[0x5ca0], 'subi r26, lo8(-1088)  ; + 1088'],
	[[0x4fbb], 'sbci r27, hi8(-1088)'],
	[[0x93b0, 0x0089], 'sts  OCR1AH, r27      ; high byte first'],
	[[0x93a0, 0x0088], 'sts  OCR1AL, r26'],
	[[0xe10a], 'ldi  r16, 0x1A        ; mode 14, clock / 8: the timer runs'],
	[[0x9300, 0x0081], 'sts  TCCR1B, r16'],
	[[0x9bb0], 'period: sbis TIFR1, TOV1 ; wait for TOP, every 20 ms'],
	[[0xcffe], 'rjmp period'],
	[[0x9ab0], 'sbi  TIFR1, TOV1      ; a one clears it'],
	[[0xcfde], 'rjmp loop']
];

/**
 * The program the 4051 example runs, assembled by hand the same way: what its
 * sketch does. D2 to D4 name the channel, A0 reads it, and the eight readings
 * go out on one line.
 */
const MUX_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'ldi  r16, 0x08         ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  0x3E, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  0x3D, r16'],
	[[0xe10c], 'ldi  r16, 0x1C         ; D2, D3 and D4 drive the select inputs'],
	[[0xb90a], 'out  0x0A, r16'],
	[[0xe400], 'ldi  r16, 0x40         ; ADMUX: AVCC as reference, ADC0'],
	[[0x9300, 0x007c], 'sts  0x7C, r16'],
	[[0xe807], 'ldi  r16, 0x87         ; ADCSRA: on, ADC clock 16 MHz / 128'],
	[[0x9300, 0x007a], 'sts  0x7A, r16'],
	[[0xe607], 'ldi  r16, 103          ; UBRR0L: 9600 baud at 16 MHz'],
	[[0x9300, 0x00c4], 'sts  0xC4, r16'],
	[[0xe008], 'ldi  r16, 0x08         ; UCSR0B: transmitter on'],
	[[0x9300, 0x00c1], 'sts  0xC1, r16'],
	[[0x2733], 'loop: clr  r19         ; the channel'],
	[[0x2f03], 'next: mov  r16, r19    ; on PD2 to PD4'],
	[[0x0f00], 'lsl  r16'],
	[[0x0f00], 'lsl  r16'],
	[[0xb90b], 'out  0x0B, r16'],
	[[0xe325], 'ldi  r18, 53           ; 10 µs for the switch and the pin'],
	[[0x952a], 'settle: dec  r18'],
	[[0xf7f1], 'brne settle'],
	[[0xec07], 'ldi  r16, 0xC7         ; ADCSRA: start a conversion'],
	[[0x9300, 0x007a], 'sts  0x7A, r16'],
	[[0x9100, 0x007a], 'wait: lds  r16, 0x7A'],
	[[0xfd06], 'sbrc r16, 6            ; until ADSC clears'],
	[[0xcffc], 'rjmp wait'],
	[[0x9180, 0x0078], 'lds  r24, 0x78         ; ADCL first, then ADCH'],
	[[0x9190, 0x0079], 'lds  r25, 0x79'],
	[[0x2744], 'clr  r20               ; no digit sent yet'],
	[[0xee68], 'ldi  r22, 0xE8         ; 1000'],
	[[0xe073], 'ldi  r23, 0x03'],
	[[0xd01a], 'rcall digit'],
	[[0xe664], 'ldi  r22, 100'],
	[[0xe070], 'ldi  r23, 0'],
	[[0xd017], 'rcall digit'],
	[[0xe06a], 'ldi  r22, 10'],
	[[0xd015], 'rcall digit'],
	[[0xe041], 'ldi  r20, 1            ; the units, even a 0'],
	[[0xe061], 'ldi  r22, 1'],
	[[0xd012], 'rcall digit'],
	[[0x9533], 'inc  r19'],
	[[0x3038], 'cpi  r19, 8'],
	[[0xf019], 'breq line'],
	[[0xe200], 'ldi  r16, 0x20         ; a space'],
	[[0xd01b], 'rcall send'],
	[[0xcfdc], 'rjmp next'],
	[[0xe00d], 'line: ldi  r16, 0x0D   ; CR'],
	[[0xd018], 'rcall send'],
	[[0xe00a], 'ldi  r16, 0x0A         ; LF'],
	[[0xd016], 'rcall send'],
	[[0xe028], 'ldi  r18, 8'],
	[[0xe5a0], 'pause: ldi  r26, 0x50  ; 50000'],
	[[0xecb3], 'ldi  r27, 0xC3'],
	[[0x9711], 'tick: sbiw r26, 1'],
	[[0xf7f1], 'brne tick'],
	[[0x952a], 'dec  r18'],
	[[0xf7d1], 'brne pause'],
	[[0xcfcf], 'rjmp loop'],
	[[0xe300], 'digit: ldi  r16, 0x30'],
	[[0x1786], 'count: cp   r24, r22'],
	[[0x0797], 'cpc  r25, r23'],
	[[0xf020], 'brlo show'],
	[[0x1b86], 'sub  r24, r22'],
	[[0x0b97], 'sbc  r25, r23'],
	[[0x9503], 'inc  r16'],
	[[0xcff9], 'rjmp count'],
	[[0x3300], 'show: cpi  r16, 0x30   ; a leading zero is not sent'],
	[[0xf419], 'brne put'],
	[[0x2344], 'tst  r20'],
	[[0xf409], 'brne put'],
	[[0x9508], 'ret'],
	[[0xe041], 'put: ldi  r20, 1'],
	[[0x9110, 0x00c0], 'send: lds  r17, 0xC0   ; UCSR0A'],
	[[0xff15], 'sbrs r17, 5            ; until UDRE0: room to send'],
	[[0xcffc], 'rjmp send'],
	[[0x9300, 0x00c6], 'sts  0xC6, r16         ; UDR0'],
	[[0x9508], 'ret']
];

/**
 * The program the button example runs, assembled by hand the same way: what
 * the Arduino Button sketch does. D13 is on while D2 reads high, which the
 * button does by joining D2 to 5V; the pull-down holds D2 low when it is up.
 */
const BUTTON_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0x9a25], 'sbi  DDRB, 5          ; D13 an output'],
	[[0x994a], 'loop: sbic PIND, 2    ; D2 high: D13 on'],
	[[0x9a2d], 'sbi  PORTB, 5'],
	[[0x9b4a], 'sbis PIND, 2          ; D2 low: D13 off'],
	[[0x982d], 'cbi  PORTB, 5'],
	[[0xcffb], 'rjmp loop']
];

/**
 * The program the Nano example runs, assembled by hand the same way: what
 * `analogWrite(9, analogRead(A7) / 4)` does every 10 ms. Timer 1 makes the
 * 490 Hz PWM of the Arduino core on D9, and each reading is its next duty.
 */
const DIMMER_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0x9a21], 'sbi  DDRB, 1          ; D9 an output'],
	[[0xe801], 'ldi  r16, 0x81        ; D9 from timer 1, 8 bits phase correct'],
	[[0x9300, 0x0080], 'sts  TCCR1A, r16'],
	[[0xe003], 'ldi  r16, 0x03        ; its clock 16 MHz / 64'],
	[[0x9300, 0x0081], 'sts  TCCR1B, r16'],
	[[0xe607], 'ldi  r16, 0x67        ; AVCC the reference, A7 the input, the top 8 bits in ADCH'],
	[[0x9300, 0x007c], 'sts  ADMUX, r16'],
	[[0xec07], 'ldi  r16, 0xC7        ; converter on, its clock 16 MHz / 128'],
	[[0x2722], 'clr  r18'],
	[[0x9300, 0x007a], 'loop: sts ADCSRA, r16 ; start a conversion'],
	[[0x9110, 0x007a], 'wait: lds r17, ADCSRA'],
	[[0xfd16], 'sbrc r17, ADSC        ; until it is done'],
	[[0xcffc], 'rjmp wait'],
	[[0x9110, 0x0079], 'lds  r17, ADCH'],
	[[0x9320, 0x0089], 'sts  OCR1AH, r18      ; high byte first'],
	[[0x9310, 0x0088], 'sts  OCR1AL, r17'],
	[[0xe4a0], 'ldi  r26, lo8(40000)  ; 40 000 passes of 4 cycles, 10 ms'],
	[[0xe9bc], 'ldi  r27, hi8(40000)'],
	[[0x9711], 'pause: sbiw r26, 1'],
	[[0xf7f1], 'brne pause'],
	[[0xcfef], 'rjmp loop']
];

/**
 * The programs of the Mega example, assembled by hand the same way. The Nano
 * reads A7 and sends the top 8 bits on its TX, 40 times a second.
 */
const REMOTE_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe607], 'ldi  r16, 103         ; 9600 baud at 16 MHz'],
	[[0x9300, 0x00c4], 'sts  UBRR0L, r16'],
	[[0xe008], 'ldi  r16, 0x08'],
	[[0x9300, 0x00c1], 'sts  UCSR0B, r16      ; transmitter on'],
	[[0xe607], 'ldi  r16, 0x67        ; AVCC the reference, A7 the input, the top 8 bits in ADCH'],
	[[0x9300, 0x007c], 'sts  ADMUX, r16'],
	[[0xec07], 'ldi  r16, 0xC7        ; converter on, its clock 16 MHz / 128'],
	[[0x9300, 0x007a], 'loop: sts ADCSRA, r16 ; start a conversion'],
	[[0x9110, 0x007a], 'wait: lds r17, ADCSRA'],
	[[0xfd16], 'sbrc r17, ADSC        ; until it is done'],
	[[0xcffc], 'rjmp wait'],
	[[0x9110, 0x0079], 'lds  r17, ADCH'],
	[[0x9310, 0x00c6], 'sts  UDR0, r17        ; the line has been free since the last pause'],
	[[0xe022], 'ldi  r18, 2           ; 2 times 50 000 passes of 4 cycles, 25 ms'],
	[[0xe5a0], 'pause: ldi r26, lo8(50000)'],
	[[0xecb3], 'ldi  r27, hi8(50000)'],
	[[0x9711], 'tick: sbiw r26, 1'],
	[[0xf7f1], 'brne tick'],
	[[0x952a], 'dec  r18'],
	[[0xf7d1], 'brne pause'],
	[[0xcfee], 'rjmp loop']
];

/**
 * The Mega takes each byte on Serial1, sets the brightness of the LED on pin
 * 44 with it, by timer 5 at the 490 Hz of the Arduino core, and sends it on
 * Serial as decimal text and a CR LF.
 */
const RECEIVER_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe201], 'ldi  r16, hi8(RAMEND) ; the stack at the top of RAM'],
	[[0xbf0e], 'out  SPH, r16'],
	[[0xef0f], 'ldi  r16, lo8(RAMEND)'],
	[[0xbf0d], 'out  SPL, r16'],
	[[0xe200], 'ldi  r16, 0x20        ; pin 44, PL5, an output'],
	[[0x9300, 0x010a], 'sts  DDRL, r16'],
	[[0xe009], 'ldi  r16, 0x09        ; pin 44 from timer 5, 8 bits phase correct'],
	[[0x9300, 0x0120], 'sts  TCCR5A, r16'],
	[[0xe003], 'ldi  r16, 0x03        ; its clock 16 MHz / 64'],
	[[0x9300, 0x0121], 'sts  TCCR5B, r16'],
	[[0xe607], 'ldi  r16, 103         ; 9600 baud at 16 MHz, on Serial and on Serial1'],
	[[0x9300, 0x00c4], 'sts  UBRR0L, r16'],
	[[0x9300, 0x00cc], 'sts  UBRR1L, r16'],
	[[0xe008], 'ldi  r16, 0x08'],
	[[0x9300, 0x00c1], 'sts  UCSR0B, r16      ; Serial sends'],
	[[0xe100], 'ldi  r16, 0x10'],
	[[0x9300, 0x00c9], 'sts  UCSR1B, r16      ; Serial1 receives'],
	[[0x2722], 'clr  r18'],
	[[0x9100, 0x00c8], 'loop: lds r16, UCSR1A'],
	[[0xff07], 'sbrs r16, RXC1        ; until a byte comes from the Nano'],
	[[0xcffc], 'rjmp loop'],
	[[0x9180, 0x00ce], 'lds  r24, UDR1'],
	[[0x9320, 0x012d], 'sts  OCR5CH, r18      ; high byte first'],
	[[0x9380, 0x012c], 'sts  OCR5CL, r24'],
	[[0x2744], 'clr  r20              ; no digit sent yet'],
	[[0xe664], 'ldi  r22, 100'],
	[[0xd00a], 'rcall digit'],
	[[0xe06a], 'ldi  r22, 10'],
	[[0xd008], 'rcall digit'],
	[[0xe041], 'ldi  r20, 1           ; the units, even a 0'],
	[[0xe061], 'ldi  r22, 1'],
	[[0xd005], 'rcall digit'],
	[[0xe00d], "ldi  r16, '\\r'"],
	[[0xd00d], 'rcall send'],
	[[0xe00a], "ldi  r16, '\\n'"],
	[[0xd00b], 'rcall send'],
	[[0xcfe9], 'rjmp loop'],
	[[0xe300], "digit: ldi r16, '0'   ; how often r22 goes in r24"],
	[[0x1786], 'again: cp r24, r22'],
	[[0xf020], 'brlo done'],
	[[0x1b86], 'sub  r24, r22'],
	[[0x9503], 'inc  r16'],
	[[0xe041], 'ldi  r20, 1'],
	[[0xcffa], 'rjmp again'],
	[[0x2344], 'done: tst r20         ; a leading zero is not sent'],
	[[0xf409], 'brne send'],
	[[0x9508], 'ret'],
	[[0x9110, 0x00c0], 'send: lds r17, UCSR0A'],
	[[0xff15], 'sbrs r17, UDRE0       ; until the last byte is on its way'],
	[[0xcffc], 'rjmp send'],
	[[0x9300, 0x00c6], 'sts  UDR0, r16'],
	[[0x9508], 'ret']
];

/**
 * The program the potentiometer example runs, assembled by hand the same way:
 * what the Arduino AnalogReadSerial sketch does, with a longer pause. It reads
 * A0 and sends the reading, 0 to 1023, as decimal text and a CR LF at 9600
 * baud, about ten times a second.
 *
 * The digits come from subtracting 1000, 100, 10 and 1 as often as each goes
 * in, with no division; a leading zero is not sent, the units always are. The
 * pause is 8 passes of 50 000 · 4 cycles, 100 ms at 16 MHz, on top of the
 * conversion and the bytes.
 */
const POT_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'ldi  r16, hi8(RAMEND) ; the stack at the top of RAM'],
	[[0xbf0e], 'out  SPH, r16'],
	[[0xef0f], 'ldi  r16, lo8(RAMEND)'],
	[[0xbf0d], 'out  SPL, r16'],
	[[0xe400], 'ldi  r16, 0x40        ; AVCC the reference, A0 the input'],
	[[0x9300, 0x007c], 'sts  ADMUX, r16'],
	[[0xe807], 'ldi  r16, 0x87        ; converter on, its clock 16 MHz / 128'],
	[[0x9300, 0x007a], 'sts  ADCSRA, r16'],
	[[0xe607], 'ldi  r16, 103         ; 9600 baud at 16 MHz'],
	[[0x9300, 0x00c4], 'sts  UBRR0L, r16'],
	[[0xe008], 'ldi  r16, 0x08'],
	[[0x9300, 0x00c1], 'sts  UCSR0B, r16      ; transmitter on'],
	[[0xec07], 'loop: ldi r16, 0xC7   ; start a conversion'],
	[[0x9300, 0x007a], 'sts  ADCSRA, r16'],
	[[0x9100, 0x007a], 'wait: lds r16, ADCSRA'],
	[[0xfd06], 'sbrc r16, ADSC        ; until it is done'],
	[[0xcffc], 'rjmp wait'],
	[[0x9180, 0x0078], 'lds  r24, ADCL        ; low byte first'],
	[[0x9190, 0x0079], 'lds  r25, ADCH'],
	[[0x2744], 'clr  r20              ; no digit sent yet'],
	[[0xee68], 'ldi  r22, lo8(1000)'],
	[[0xe073], 'ldi  r23, hi8(1000)'],
	[[0xd014], 'rcall digit'],
	[[0xe664], 'ldi  r22, 100'],
	[[0xe070], 'ldi  r23, 0'],
	[[0xd011], 'rcall digit'],
	[[0xe06a], 'ldi  r22, 10'],
	[[0xd00f], 'rcall digit'],
	[[0xe041], 'ldi  r20, 1           ; the units, even a 0'],
	[[0xe061], 'ldi  r22, 1'],
	[[0xd00c], 'rcall digit'],
	[[0xe00d], "ldi  r16, '\\r'"],
	[[0xd018], 'rcall send'],
	[[0xe00a], "ldi  r16, '\\n'"],
	[[0xd016], 'rcall send'],
	[[0xe028], 'ldi  r18, 8'],
	[[0xe5a0], 'pause: ldi r26, lo8(50000)'],
	[[0xecb3], 'ldi  r27, hi8(50000)'],
	[[0x9711], 'tick: sbiw r26, 1'],
	[[0xf7f1], 'brne tick'],
	[[0x952a], 'dec  r18'],
	[[0xf7d1], 'brne pause'],
	[[0xcfdd], 'rjmp loop'],
	[[0xe300], "digit: ldi r16, '0'   ; r25:r24 less r23:r22, as often as it goes"],
	[[0x1786], 'count: cp r24, r22'],
	[[0x0797], 'cpc  r25, r23'],
	[[0xf020], 'brlo show'],
	[[0x1b86], 'sub  r24, r22'],
	[[0x0b97], 'sbc  r25, r23'],
	[[0x9503], 'inc  r16'],
	[[0xcff9], 'rjmp count'],
	[[0x3300], "show: cpi r16, '0'    ; a leading zero is not sent"],
	[[0xf419], 'brne put'],
	[[0x2344], 'tst  r20'],
	[[0xf409], 'brne put'],
	[[0x9508], 'ret'],
	[[0xe041], 'put: ldi r20, 1'],
	[[0x9110, 0x00c0], 'send: lds r17, UCSR0A'],
	[[0xff15], 'sbrs r17, UDRE0       ; wait for room to send'],
	[[0xcffc], 'rjmp send'],
	[[0x9300, 0x00c6], 'sts  UDR0, r16'],
	[[0x9508], 'ret']
];

/**
 * What the ATtiny85 fade example runs, assembled by hand like the Uno's and
 * checked against the GNU assembler
 * (`tests/fixtures/example/attiny85-fade.S`). There is no sketch beside it: the
 * point of it is what a few instructions do to the timer.
 */
const TINY_FADE_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0x9ab8], 'sbi  DDRB, 0          ; PB0 is an output'],
	[[0xe801], 'ldi  r16, 0x81        ; TCCR0A: OC0A clear on the way up, phase-correct'],
	[[0xbd0a], 'out  TCCR0A, r16'],
	[[0xe003], 'ldi  r16, 0x03        ; TCCR0B: clock / 64, 245 Hz at 8 MHz'],
	[[0xbf03], 'out  TCCR0B, r16'],
	[[0xe010], 'ldi  r17, 0           ; the duty'],
	[[0xe025], 'ldi  r18, 5           ; and its step'],
	[[0xbd19], 'loop: out OCR0A, r17'],
	[[0x0f12], 'add  r17, r18'],
	[[0xf011], 'breq turn             ; at 0'],
	[[0x3f1a], 'cpi  r17, 250         ; the top'],
	[[0xf409], 'brne wait'],
	[[0x9521], 'turn: neg r18         ; the other way from here'],
	[[0xe680], 'wait: ldi r24, 0x60   ; 60000 passes of 4 cycles: 30 ms'],
	[[0xee9a], 'ldi  r25, 0xEA'],
	[[0x9701], 'tick: sbiw r24, 1'],
	[[0xf7f1], 'brne tick'],
	[[0xcff5], 'rjmp loop']
];

/** What the ATtiny85 potentiometer example runs (`attiny85-threshold.S`). */
const TINY_THRESHOLD_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0x9ab9], 'sbi  DDRB, 1          ; PB1 is an output'],
	[[0xe201], 'ldi  r16, 0x21        ; ADMUX: ADC1 (PB2), VCC the reference, result in ADCH'],
	[[0xb907], 'out  ADMUX, r16'],
	[[0xe806], 'ldi  r16, 0x86        ; ADCSRA: converter on, clock / 64'],
	[[0xb906], 'out  ADCSRA, r16'],
	[[0x9a36], 'loop: sbi ADCSRA, 6   ; ADSC: start a conversion'],
	[[0x9936], 'busy: sbic ADCSRA, 6  ; 1 until it is done'],
	[[0xcffe], 'rjmp busy'],
	[[0xb105], 'in   r16, ADCH        ; 0 to 255 for 0 V to VCC'],
	[[0x3800], 'cpi  r16, 128         ; half of VCC'],
	[[0xf410], 'brsh high'],
	[[0x98c1], 'cbi  PORTB, 1'],
	[[0xcff8], 'rjmp loop'],
	[[0x9ac1], 'high: sbi PORTB, 1'],
	[[0xcff6], 'rjmp loop']
];

/**
 * What the motor example runs, assembled by hand like the others and checked
 * against the GNU assembler (`tests/fixtures/example/uno-motor.S`): the Fade
 * sketch on pin 9, its PWM set up as the Arduino core does it.
 */
const MOTOR_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0x9a21], 'start: sbi DDRB, 1    ; pin 9 is an output'],
	[[0xe801], 'ldi  r16, 0x81        ; TCCR1A: OC1A clear on the way up, 8-bit phase-correct'],
	[[0x9300, 0x0080], 'sts  TCCR1A, r16'],
	[[0xe003], 'ldi  r16, 0x03        ; TCCR1B: clock / 64'],
	[[0x9300, 0x0081], 'sts  TCCR1B, r16'],
	[[0xe010], 'ldi  r17, 0           ; the duty'],
	[[0xe025], 'ldi  r18, 5           ; and its step'],
	[[0x2700], 'clr  r16'],
	[[0x9300, 0x0089], 'loop: sts OCR1AH, r16 ; OCR1AH, then OCR1AL'],
	[[0x9310, 0x0088], 'sts  OCR1AL, r17'],
	[[0x0f12], 'add  r17, r18'],
	[[0xf011], 'breq turn             ; at 0'],
	[[0x3f1f], 'cpi  r17, 255'],
	[[0xf409], 'brne wait'],
	[[0x9521], 'turn: neg r18         ; the other way from here'],
	[[0xe033], 'wait: ldi r19, 3'],
	[[0xe4a0], 'pause: ldi r26, 0x40  ; 40000'],
	[[0xe9bc], 'ldi  r27, 0x9C'],
	[[0x9711], 'tick: sbiw r26, 1'],
	[[0xf7f1], 'brne tick'],
	[[0x953a], 'dec  r19'],
	[[0xf7d1], 'brne pause'],
	[[0xcfef], 'rjmp loop']
];

/**
 * What the distance example runs, assembled by hand like the others and checked
 * against the GNU assembler (`tests/fixtures/example/uno-distance.S`): 10 µs on
 * TRIG, ECHO timed by Timer1, and the centimetres on serial.
 */
const DISTANCE_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi r16, 0x08  ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  SPH, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  SPL, r16'],
	[[0x9a21], 'sbi  DDRB, 1          ; TRIG an output'],
	[[0xe002], 'ldi  r16, 0x02        ; 16 MHz / 8'],
	[[0x9300, 0x0081], 'sts  TCCR1B, r16'],
	[[0xe607], 'ldi  r16, 103         ; 9600 baud at 16 MHz'],
	[[0x9300, 0x00c4], 'sts  UBRR0L, r16'],
	[[0xe008], 'ldi  r16, 0x08        ; transmitter on'],
	[[0x9300, 0x00c1], 'sts  UCSR0B, r16'],
	[[0x9a29], 'loop: sbi PORTB, 1    ; TRIG high'],
	[[0xe306], 'ldi  r16, 54          ; 162 cycles, 10 µs'],
	[[0x950a], 'hold: dec r16'],
	[[0xf7f1], 'brne hold'],
	[[0x9829], 'cbi  PORTB, 1         ; and low: the burst goes out'],
	[[0xd031], 'rcall zero'],
	[[0x99b0], 'rise: sbic TIFR1, 0   ; TOV1, too long'],
	[[0xc01c], 'rjmp none'],
	[[0x9b1a], 'sbis PINB, 2          ; until ECHO is high'],
	[[0xcffc], 'rjmp rise'],
	[[0xd02c], 'rcall zero'],
	[[0x99b0], 'fall: sbic TIFR1, 0'],
	[[0xc017], 'rjmp none'],
	[[0x991a], 'sbic PINB, 2          ; until ECHO is low'],
	[[0xcffc], 'rjmp fall'],
	[[0x91a0, 0x0084], 'lds  r26, TCNT1L      ; TCNT1L first, then TCNT1H'],
	[[0x91b0, 0x0085], 'lds  r27, TCNT1H'],
	[[0x2788], 'clr  r24              ; r25:r24 = r27:r26 / 116'],
	[[0x2799], 'clr  r25'],
	[[0x57a4], 'divide: subi r26, 116'],
	[[0x40b0], 'sbci r27, 0'],
	[[0xf010], 'brcs divided'],
	[[0x9601], 'adiw r24, 1'],
	[[0xcffb], 'rjmp divide'],
	[[0x2744], 'divided: clr r20      ; no digit sent yet'],
	[[0xe664], 'ldi  r22, 100'],
	[[0xe070], 'ldi  r23, 0'],
	[[0xd020], 'rcall digit'],
	[[0xe06a], 'ldi  r22, 10'],
	[[0xd01e], 'rcall digit'],
	[[0xe300], 'ldi  r16, 0x30        ; the units, even a 0'],
	[[0x0f08], 'add  r16, r24'],
	[[0xd029], 'rcall send'],
	[[0xc007], 'rjmp line'],
	[[0xece2], 'none: ldi r30, lo8(text)'],
	[[0xe0f0], 'ldi  r31, hi8(text)'],
	[[0x9105], 'letter: lpm r16, Z+'],
	[[0x2300], 'tst  r16'],
	[[0xf011], 'breq line'],
	[[0xd022], 'rcall send'],
	[[0xcffb], 'rjmp letter'],
	[[0xe00d], 'line: ldi r16, 0x0D   ; CR'],
	[[0xd01f], 'rcall send'],
	[[0xe00a], 'ldi  r16, 0x0A        ; LF'],
	[[0xd01d], 'rcall send'],
	[[0xe028], 'ldi  r18, 8'],
	[[0xe5a0], 'pause: ldi r26, 0x50  ; 50000'],
	[[0xecb3], 'ldi  r27, 0xC3'],
	[[0x9711], 'tick: sbiw r26, 1'],
	[[0xf7f1], 'brne tick'],
	[[0x952a], 'dec  r18'],
	[[0xf7d1], 'brne pause'],
	[[0xcfc9], 'rjmp loop'],
	[[0x2700], 'zero: clr r16         ; Timer1 from 0, its overflow flag clear'],
	[[0x9300, 0x0085], 'sts  TCNT1H, r16      ; TCNT1H first, then TCNT1L'],
	[[0x9300, 0x0084], 'sts  TCNT1L, r16'],
	[[0x9ab0], 'sbi  TIFR1, 0'],
	[[0x9508], 'ret'],
	[[0xe300], 'digit: ldi r16, 0x30  ; r25:r24 less r23:r22 as often as it goes'],
	[[0x1786], 'count: cp r24, r22'],
	[[0x0797], 'cpc  r25, r23'],
	[[0xf020], 'brlo show'],
	[[0x1b86], 'sub  r24, r22'],
	[[0x0b97], 'sbc  r25, r23'],
	[[0x9503], 'inc  r16'],
	[[0xcff9], 'rjmp count'],
	[[0x3300], 'show: cpi r16, 0x30   ; a leading zero is not sent'],
	[[0xf419], 'brne put'],
	[[0x2344], 'tst  r20'],
	[[0xf409], 'brne put'],
	[[0x9508], 'ret'],
	[[0xe041], 'put: ldi r20, 1'],
	[[0x9110, 0x00c0], 'send: lds r17, UCSR0A'],
	[[0xff15], 'sbrs r17, 5           ; until UDRE0: room to send'],
	[[0xcffc], 'rjmp send'],
	[[0x9300, 0x00c6], 'sts  UDR0, r16'],
	[[0x9508], 'ret'],
	[[0x6f6e, 0x6520, 0x6863, 0x006f], 'text: .asciz "no echo"']
];

/**
 * The program the ring example runs, assembled by hand the same way: 12
 * WS2812B LEDs on D6 (PD6), three bytes each from 0x0100 on, in the order they
 * are sent. Each time round every byte is halved, the next LED gets a colour of
 * the wheel, and all of them are sent, then 80 ms go by.
 *
 * A bit is 20 cycles, 1.25 µs: high for 5 of them for a 0 and for 10 for a 1,
 * which are times the datasheet allows.
 */
const RING_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi r16, 0x08  ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  SPH, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  SPL, r16'],
	[[0x9a56], 'sbi  DDRD, 6          ; pin 6 an output, low'],
	[[0xe400], 'ldi  r16, 0x40        ; PORTD with pin 6 high'],
	[[0x2711], 'clr  r17              ; and low'],
	[[0x2755], 'clr  r21              ; the next LED\'s place in the bytes'],
	[[0x2766], 'clr  r22              ; its hue'],
	[[0xe0a0], 'ldi  r26, 0x00        ; X: the bytes'],
	[[0xe0b1], 'ldi  r27, 0x01'],
	[[0xe244], 'ldi  r20, 36'],
	[[0x931d], 'clear: st X+, r17'],
	[[0x954a], 'dec  r20'],
	[[0xf7e9], 'brne clear'],
	[[0xe0a0], 'loop: ldi r26, 0x00'],
	[[0xe244], 'ldi  r20, 36'],
	[[0x912c], 'fade: ld r18, X       ; each byte to half'],
	[[0x9526], 'lsr  r18'],
	[[0x932d], 'st   X+, r18'],
	[[0x954a], 'dec  r20'],
	[[0xf7d9], 'brne fade'],
	[[0x2fa5], 'mov  r26, r21'],
	[[0x2f26], 'mov  r18, r22         ; which third of the wheel'],
	[[0x3525], 'cpi  r18, 85'],
	[[0xf048], 'brlo red'],
	[[0x5525], 'subi r18, 85'],
	[[0x3525], 'cpi  r18, 85'],
	[[0xf058], 'brlo green'],
	[[0x5525], 'subi r18, 85'],
	[[0xd01c], 'rcall ramps           ; blue to red'],
	[[0x931d], 'st   X+, r17'],
	[[0x937d], 'st   X+, r23'],
	[[0x938c], 'st   X, r24'],
	[[0xc009], 'rjmp sent'],
	[[0xd017], 'red: rcall ramps      ; red to green'],
	[[0x937d], 'st   X+, r23'],
	[[0x938d], 'st   X+, r24'],
	[[0x931c], 'st   X, r17'],
	[[0xc004], 'rjmp sent'],
	[[0xd012], 'green: rcall ramps    ; green to blue'],
	[[0x938d], 'st   X+, r24'],
	[[0x931d], 'st   X+, r17'],
	[[0x937c], 'st   X, r23'],
	[[0xe0a0], 'sent: ldi r26, 0x00'],
	[[0xd013], 'rcall send'],
	[[0x5f5d], 'subi r21, -3          ; the next LED, and round'],
	[[0x3254], 'cpi  r21, 36'],
	[[0xf409], 'brne on'],
	[[0x2755], 'clr  r21'],
	[[0x5f6b], 'on: subi r22, -5      ; the next hue'],
	[[0xe045], 'ldi  r20, 5           ; 5 times 16 ms'],
	[[0xe080], 'wait: ldi r24, 0x00   ; 64000 times 4 cycles'],
	[[0xef9a], 'ldi  r25, 0xFA'],
	[[0x9701], 'tick: sbiw r24, 1'],
	[[0xf7f1], 'brne tick'],
	[[0x954a], 'dec  r20'],
	[[0xf7d1], 'brne wait'],
	[[0xcfd4], 'rjmp loop'],
	[[0x2f72], 'ramps: mov r23, r18   ; r23 = 3 p, r24 = 255 - 3 p'],
	[[0x0f77], 'lsl  r23'],
	[[0x0f72], 'add  r23, r18'],
	[[0x2f87], 'mov  r24, r23'],
	[[0x9580], 'com  r24'],
	[[0x9508], 'ret'],
	[[0xe244], 'send: ldi r20, 36'],
	[[0x912d], 'ld   r18, X+'],
	[[0xe038], 'ldi  r19, 8'],
	[[0xb90b], 'bit: out PORTD, r16   ; high'],
	[[0x0f22], 'lsl  r18'],
	[[0x0000], 'nop'],
	[[0x0000], 'nop'],
	[[0xf008], 'brcs one'],
	[[0xb91b], 'out  PORTD, r17       ; low after 5 cycles for a 0'],
	[[0xc000], 'one: rjmp .+0'],
	[[0xc000], 'rjmp .+0'],
	[[0xb91b], 'out  PORTD, r17       ; and after 10 for a 1'],
	[[0x953a], 'dec  r19'],
	[[0xf021], 'breq next'],
	[[0xc000], 'rjmp .+0'],
	[[0xc000], 'rjmp .+0'],
	[[0x0000], 'nop'],
	[[0xcff1], 'rjmp bit'],
	[[0x912d], 'next: ld r18, X+'],
	[[0xe038], 'ldi  r19, 8'],
	[[0x954a], 'dec  r20'],
	[[0xf769], 'brne bit'],
	[[0x9508], 'ret']
];

/**
 * The program the climate example runs, assembled by hand the same way: the
 * example's sketch in whole numbers. Every two seconds it asks the DHT22 on D7
 * (PD7), checks the sum of the five bytes that come, and writes the temperature
 * and the humidity on the LCD by the TWI at 100 kHz.
 *
 * A bit is told by looking at the pin 45 µs after it rises: the 26 µs of a 0 are
 * over by then, and the 70 µs of a 1 are not.
 */
const CLIMATE_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi r16, 0x08  ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  SPH, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  SPL, r16'],
	[[0xe408], 'ldi  r16, 72          ; TWBR: 100 kHz at 16 MHz'],
	[[0x9300, 0x00b8], 'sts  TWBR, r16'],
	[[0x9a5f], 'sbi  PORTD, 7         ; pin 7 an input with its pull-up'],
	[[0xe025], 'ldi  r18, 5           ; 50 ms for the LCD to start'],
	[[0xd06a], 'rcall pause'],
	[[0xe300], 'ldi  r16, 0x30        ; three times 8 bits, and then 4: the way to 4 from any state'],
	[[0xd09f], 'rcall nibble'],
	[[0xe021], 'ldi  r18, 1'],
	[[0xd066], 'rcall pause'],
	[[0xe300], 'ldi  r16, 0x30'],
	[[0xd09b], 'rcall nibble'],
	[[0xe300], 'ldi  r16, 0x30'],
	[[0xd099], 'rcall nibble'],
	[[0xe200], 'ldi  r16, 0x20'],
	[[0xd097], 'rcall nibble'],
	[[0xe208], 'ldi  r16, 0x28        ; two lines'],
	[[0xd08f], 'rcall command'],
	[[0xe00c], 'ldi  r16, 0x0C        ; on, with no cursor'],
	[[0xd08d], 'rcall command'],
	[[0xe006], 'ldi  r16, 0x06        ; left to right'],
	[[0xd08b], 'rcall command'],
	[[0xd086], 'rcall clear'],
	[[0xe8ec], 'ldi  r30, lo8(title)'],
	[[0xe0f1], 'ldi  r31, hi8(title)'],
	[[0xd07e], 'rcall text'],
	[[0xec28], 'loop: ldi r18, 200    ; 2 s'],
	[[0xd054], 'rcall pause'],
	[[0x985f], 'cbi  PORTD, 7         ; DATA low for 1.1 ms'],
	[[0x9a57], 'sbi  DDRD, 7'],
	[[0xe3a0], 'ldi  r26, 0x30        ; 4400 times 4 cycles'],
	[[0xe1b1], 'ldi  r27, 0x11'],
	[[0xd055], 'rcall spin'],
	[[0x9857], 'cbi  DDRD, 7          ; and let go'],
	[[0x9a5f], 'sbi  PORTD, 7'],
	[[0xd03e], 'rcall fallen          ; the answer: low, high, and low again'],
	[[0xd044], 'rcall risen'],
	[[0xd03c], 'rcall fallen'],
	[[0x2788], 'clr  r24              ; the sum of the bytes'],
	[[0xe0c0], 'ldi  r28, 0x00        ; Y: the bytes, from 0x0100'],
	[[0xe0d1], 'ldi  r29, 0x01'],
	[[0xe055], 'ldi  r21, 5'],
	[[0xe068], 'byte: ldi r22, 8'],
	[[0xd03d], 'bit: rcall risen'],
	[[0xeaaa], 'ldi  r26, 170         ; 45 us, with the calls'],
	[[0xe0b0], 'ldi  r27, 0'],
	[[0xd047], 'rcall spin'],
	[[0xb109], 'in   r16, PIND        ; pin 7 is the high bit of PIND'],
	[[0x0f00], 'lsl  r16'],
	[[0x1f77], 'rol  r23'],
	[[0xd02f], 'rcall fallen'],
	[[0x956a], 'dec  r22'],
	[[0xf7b1], 'brne bit'],
	[[0x9379], 'st   Y+, r23'],
	[[0x2f98], 'mov  r25, r24         ; the sum without the last byte, in the end'],
	[[0x0f87], 'add  r24, r23'],
	[[0x955a], 'dec  r21'],
	[[0xf781], 'brne byte'],
	[[0x1797], 'cp   r25, r23'],
	[[0xf509], 'brne none'],
	[[0xd060], 'rcall clear'],
	[[0xe9ec], 'ldi  r30, lo8(warm)'],
	[[0xe0f1], 'ldi  r31, hi8(warm)'],
	[[0xd058], 'rcall text'],
	[[0x9190, 0x0102], 'lds  r25, 0x0102'],
	[[0x9180, 0x0103], 'lds  r24, 0x0103'],
	[[0xff97], 'sbrs r25, 7           ; the high bit is the sign, and the rest is the size'],
	[[0xc003], 'rjmp above'],
	[[0x779f], 'andi r25, 0x7F'],
	[[0xe20d], 'ldi  r16, 0x2D'],
	[[0xd04d], 'rcall data'],
	[[0xd02f], 'above: rcall tenths'],
	[[0xed0f], 'ldi  r16, 0xDF        ; the LCD\'s degree sign'],
	[[0xd04a], 'rcall data'],
	[[0xe403], 'ldi  r16, 0x43'],
	[[0xd048], 'rcall data'],
	[[0xec00], 'ldi  r16, 0xC0        ; the second line'],
	[[0xd051], 'rcall command'],
	[[0xeae2], 'ldi  r30, lo8(damp)'],
	[[0xe0f1], 'ldi  r31, hi8(damp)'],
	[[0xd045], 'rcall text'],
	[[0x9190, 0x0100], 'lds  r25, 0x0100'],
	[[0x9180, 0x0101], 'lds  r24, 0x0101'],
	[[0xd021], 'rcall tenths'],
	[[0xe205], 'ldi  r16, 0x25'],
	[[0xd03c], 'rcall data'],
	[[0xcfbf], 'rjmp loop'],
	[[0x900f], 'lost: pop r0          ; not back to who was waiting'],
	[[0x900f], 'pop  r0'],
	[[0xd03f], 'none: rcall clear'],
	[[0xeaec], 'ldi  r30, lo8(nothing)'],
	[[0xe0f1], 'ldi  r31, hi8(nothing)'],
	[[0xd037], 'rcall text'],
	[[0xcfb8], 'rjmp loop'],
	[[0xe0a0], 'fallen: ldi r26, 0    ; until DATA is low, for 0.4 ms at most'],
	[[0xe0b4], 'ldi  r27, 4'],
	[[0x9b4f], 'fall: sbis PIND, 7'],
	[[0x9508], 'ret'],
	[[0x9711], 'sbiw r26, 1'],
	[[0xf7e1], 'brne fall'],
	[[0xcff2], 'rjmp lost'],
	[[0xe0a0], 'risen: ldi r26, 0     ; until it is high'],
	[[0xe0b4], 'ldi  r27, 4'],
	[[0x994f], 'rise: sbic PIND, 7'],
	[[0x9508], 'ret'],
	[[0x9711], 'sbiw r26, 1'],
	[[0xf7e1], 'brne rise'],
	[[0xcfeb], 'rjmp lost'],
	[[0xe4a0], 'pause: ldi r26, 0x40  ; 40000 times 4 cycles'],
	[[0xe9bc], 'ldi  r27, 0x9C'],
	[[0xd003], 'rcall spin'],
	[[0x952a], 'dec  r18'],
	[[0xf7d9], 'brne pause'],
	[[0x9508], 'ret'],
	[[0x9711], 'spin: sbiw r26, 1     ; r27:r26 times 4 cycles'],
	[[0xf7f1], 'brne spin'],
	[[0x9508], 'ret'],
	[[0x2744], 'tenths: clr r20       ; no digit yet'],
	[[0xee68], 'ldi  r22, 0xE8        ; 1000'],
	[[0xe073], 'ldi  r23, 0x03'],
	[[0xd00b], 'rcall digit'],
	[[0xe664], 'ldi  r22, 100'],
	[[0xe070], 'ldi  r23, 0'],
	[[0xd008], 'rcall digit'],
	[[0xe041], 'ldi  r20, 1           ; the units, even a 0'],
	[[0xe06a], 'ldi  r22, 10'],
	[[0xd005], 'rcall digit'],
	[[0xe20e], 'ldi  r16, 0x2E'],
	[[0xd011], 'rcall data'],
	[[0xe300], 'ldi  r16, 0x30'],
	[[0x0f08], 'add  r16, r24'],
	[[0xc00e], 'rjmp data'],
	[[0xe300], 'digit: ldi r16, 0x30  ; r25:r24 less r23:r22 as often as it goes'],
	[[0x1786], 'count: cp r24, r22'],
	[[0x0797], 'cpc  r25, r23'],
	[[0xf020], 'brlo show'],
	[[0x1b86], 'sub  r24, r22'],
	[[0x0b97], 'sbc  r25, r23'],
	[[0x9503], 'inc  r16'],
	[[0xcff9], 'rjmp count'],
	[[0x3300], 'show: cpi r16, 0x30   ; a leading zero is not shown'],
	[[0xf419], 'brne put'],
	[[0x2344], 'tst  r20'],
	[[0xf409], 'brne put'],
	[[0x9508], 'ret'],
	[[0xe041], 'put: ldi r20, 1'],
	[[0xe039], 'data: ldi r19, 0x09   ; r16 as a character'],
	[[0xc00a], 'rjmp send'],
	[[0x9105], 'text: lpm r16, Z+     ; characters from flash at Z, up to a 0'],
	[[0x2300], 'tst  r16'],
	[[0xf091], 'breq done'],
	[[0xdffa], 'rcall data'],
	[[0xcffb], 'rjmp text'],
	[[0xe001], 'clear: ldi r16, 0x01'],
	[[0xd002], 'rcall command'],
	[[0xe021], 'ldi  r18, 1           ; it takes 1.5 ms'],
	[[0xcfcf], 'rjmp pause'],
	[[0xe038], 'command: ldi r19, 0x08; r16 as an instruction'],
	[[0xd01b], 'send: rcall open'],
	[[0xd00a], 'rcall half'],
	[[0x9502], 'swap r16'],
	[[0xd008], 'rcall half'],
	[[0xc003], 'rjmp close'],
	[[0xe038], 'nibble: ldi r19, 0x08 ; the high half of r16 alone, as an instruction'],
	[[0xd015], 'rcall open'],
	[[0xd004], 'rcall half'],
	[[0xe914], 'close: ldi r17, 0x94  ; TWCR: a stop'],
	[[0x9310, 0x00bc], 'sts  TWCR, r17'],
	[[0x9508], 'done: ret'],
	[[0x2f10], 'half: mov r17, r16    ; the high half of r16, with E high and then low'],
	[[0x7f10], 'andi r17, 0xF0'],
	[[0x2b13], 'or   r17, r19'],
	[[0x6014], 'ori  r17, 0x04'],
	[[0xd001], 'rcall out'],
	[[0x7f1b], 'andi r17, 0xFB'],
	[[0x9310, 0x00bb], 'out: sts TWDR, r17    ; r17 on the bus'],
	[[0xe8a4], 'ldi  r26, 0x84'],
	[[0x93a0, 0x00bc], 'ready: sts TWCR, r26'],
	[[0x91a0, 0x00bc], 'busy: lds r26, TWCR'],
	[[0xffa7], 'sbrs r26, 7           ; until TWINT'],
	[[0xcffc], 'rjmp busy'],
	[[0x9508], 'ret'],
	[[0xeaa4], 'open: ldi r26, 0xA4   ; a start, and the LCD\'s address'],
	[[0xdff7], 'rcall ready'],
	[[0xe41e], 'ldi  r17, 0x4E'],
	[[0xcff2], 'rjmp out'],
	[[0x4844, 0x3254, 0x2032, 0x6e6f, 0x7020, 0x6e69, 0x3720, 0x0000], 'title: .asciz "DHT22 on pin 7"'],
	[[0x6554, 0x706d, 0x0020], 'warm: .asciz "Temp "'],
	[[0x7548, 0x696d, 0x6964, 0x7974, 0x0020], 'damp: .asciz "Humidity "'],
	[[0x6f4e, 0x6120, 0x736e, 0x6577, 0x0072], 'nothing: .asciz "No answer"']
];

/**
 * The program the voltmeter example runs, assembled by hand the same way: the
 * example's sketch in whole numbers. It measures A0, writes the volts on an
 * SSD1306 by the TWI at 400 kHz, and under them draws the last 128 measurements
 * as bars. The library keeps a picture in memory and sends it whole; here each
 * byte is worked out as it goes.
 */
const VOLTMETER_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi r16, 0x08  ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  SPH, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  SPL, r16'],
	[[0xe00c], 'ldi  r16, 12          ; TWBR: 400 kHz at 16 MHz'],
	[[0x9300, 0x00b8], 'sts  TWBR, r16'],
	[[0xe400], 'ldi  r16, 0x40        ; ADMUX: A0 against AVCC'],
	[[0x9300, 0x007c], 'sts  ADMUX, r16'],
	[[0xe0c0], 'ldi  r28, 0x00        ; Y: the bars, none yet'],
	[[0xe0d1], 'ldi  r29, 0x01'],
	[[0xe820], 'ldi  r18, 128'],
	[[0x2700], 'clr  r16'],
	[[0x9309], 'wipe: st Y+, r16'],
	[[0x952a], 'dec  r18'],
	[[0xf7e9], 'brne wipe'],
	[[0xe8e6], 'ldi  r30, lo8(begin)'],
	[[0xe0f1], 'ldi  r31, hi8(begin)'],
	[[0xe12a], 'ldi  r18, 26'],
	[[0xd08f], 'rcall commands'],
	[[0xec07], 'loop: ldi r16, 0xC7   ; ADCSRA: start, 125 kHz'],
	[[0x9300, 0x007a], 'sts  ADCSRA, r16'],
	[[0x9100, 0x007a], 'wait: lds r16, ADCSRA'],
	[[0xfd06], 'sbrc r16, 6           ; until ADSC is clear'],
	[[0xcffc], 'rjmp wait'],
	[[0x9180, 0x0078], 'lds  r24, ADCL'],
	[[0x9190, 0x0079], 'lds  r25, ADCH'],
	[[0xe045], 'ldi  r20, 5           ; how high its bar is: reading * 40 / 1024 + 1'],
	[[0x9f84], 'mul  r24, r20'],
	[[0x01b0], 'movw r22, r0'],
	[[0x9f94], 'mul  r25, r20'],
	[[0x0d70], 'add  r23, r0'],
	[[0x0f66], 'lsl  r22'],
	[[0x1f77], 'rol  r23'],
	[[0x9573], 'inc  r23'],
	[[0xe0c0], 'ldi  r28, 0x00        ; the bars, one to the left'],
	[[0xe0d1], 'ldi  r29, 0x01'],
	[[0xe72f], 'ldi  r18, 127'],
	[[0x8109], 'shift: ldd r16, Y+1'],
	[[0x9309], 'st   Y+, r16'],
	[[0x952a], 'dec  r18'],
	[[0xf7e1], 'brne shift'],
	[[0x8378], 'st   Y, r23'],
	[[0xe74d], 'ldi  r20, 125         ; hundredths of a volt: (reading * 125 + 128) / 256'],
	[[0x9f84], 'mul  r24, r20'],
	[[0x01b0], 'movw r22, r0'],
	[[0x9f94], 'mul  r25, r20'],
	[[0xe010], 'ldi  r17, 0'],
	[[0x0f66], 'lsl  r22              ; the half is in the carry'],
	[[0x1d70], 'adc  r23, r0'],
	[[0x1d11], 'adc  r17, r1'],
	[[0xe8a0], 'ldi  r26, 0x80        ; X: the characters, each as where it is in the font'],
	[[0xe0b1], 'ldi  r27, 0x01'],
	[[0xe000], 'ldi  r16, 0'],
	[[0x5674], 'hundreds: subi r23, 100'],
	[[0x4010], 'sbci r17, 0'],
	[[0xf010], 'brcs tenths'],
	[[0x5f0b], 'subi r16, -5'],
	[[0xcffb], 'rjmp hundreds'],
	[[0x597c], 'tenths: subi r23, -100; one too many: put it back'],
	[[0x930d], 'st   X+, r16'],
	[[0xe302], 'ldi  r16, 50          ; the point'],
	[[0x930d], 'st   X+, r16'],
	[[0xe000], 'ldi  r16, 0'],
	[[0x507a], 'tens: subi r23, 10'],
	[[0xf010], 'brcs ones'],
	[[0x5f0b], 'subi r16, -5'],
	[[0xcffc], 'rjmp tens'],
	[[0x5f76], 'ones: subi r23, -10'],
	[[0x930d], 'st   X+, r16'],
	[[0x2f07], 'mov  r16, r23'],
	[[0x0f00], 'lsl  r16'],
	[[0x0f00], 'lsl  r16'],
	[[0x0f07], 'add  r16, r23'],
	[[0x930d], 'st   X+, r16'],
	[[0xe307], 'ldi  r16, 55          ; a space'],
	[[0x930d], 'st   X+, r16'],
	[[0xe30c], 'ldi  r16, 60          ; and a V'],
	[[0x930c], 'st   X, r16'],
	[[0xeae0], 'ldi  r30, lo8(window)'],
	[[0xe0f1], 'ldi  r31, hi8(window)'],
	[[0xe026], 'ldi  r18, 6'],
	[[0xd04c], 'rcall commands'],
	[[0xd05a], 'rcall open'],
	[[0xe410], 'ldi  r17, 0x40        ; dots from here to the stop'],
	[[0xd05e], 'rcall send'],
	[[0xe030], 'ldi  r19, 0           ; the three pages of the characters'],
	[[0xe8a0], 'page: ldi r26, 0x80'],
	[[0xe0b1], 'ldi  r27, 0x01'],
	[[0xe046], 'ldi  r20, 6'],
	[[0x91ed], 'character: ld r30, X+'],
	[[0xe0f0], 'ldi  r31, 0'],
	[[0x55ea], 'subi r30, lo8(-(font))'],
	[[0x4ffe], 'sbci r31, hi8(-(font))'],
	[[0xe055], 'ldi  r21, 5'],
	[[0x9165], 'column: lpm r22, Z+'],
	[[0xd02d], 'rcall grow'],
	[[0xd050], 'rcall thrice'],
	[[0x955a], 'dec  r21'],
	[[0xf7d9], 'brne column'],
	[[0x2711], 'clr  r17              ; the gap to the next one'],
	[[0xd04c], 'rcall thrice'],
	[[0x954a], 'dec  r20'],
	[[0xf791], 'brne character'],
	[[0xe144], 'ldi  r20, 20          ; the rest of the page'],
	[[0xd04a], 'rest: rcall send'],
	[[0x954a], 'dec  r20'],
	[[0xf7e9], 'brne rest'],
	[[0x9533], 'inc  r19'],
	[[0x3033], 'cpi  r19, 3'],
	[[0xf741], 'brne page'],
	[[0xe230], 'ldi  r19, 32          ; how many rows are under the page'],
	[[0xe0c0], 'band: ldi r28, 0x00'],
	[[0xe0d1], 'ldi  r29, 0x01'],
	[[0xe840], 'ldi  r20, 128'],
	[[0x9159], 'bar: ld r21, Y+'],
	[[0x2711], 'clr  r17'],
	[[0x1b53], 'sub  r21, r19         ; how many rows of the page it fills, from the bottom'],
	[[0xf048], 'brcs drawn'],
	[[0x3058], 'cpi  r21, 8'],
	[[0xf008], 'brlo fill'],
	[[0xe058], 'ldi  r21, 8'],
	[[0x2355], 'fill: tst r21'],
	[[0xf021], 'breq drawn'],
	[[0x9408], 'sec'],
	[[0x9517], 'ror  r17'],
	[[0x955a], 'dec  r21'],
	[[0xcffa], 'rjmp fill'],
	[[0xd033], 'drawn: rcall send'],
	[[0x954a], 'dec  r20'],
	[[0xf781], 'brne bar'],
	[[0x5038], 'subi r19, 8'],
	[[0xf758], 'brcc band'],
	[[0xd020], 'rcall close'],
	[[0xe022], 'ldi  r18, 2           ; 20 ms'],
	[[0xe4a0], 'pause: ldi r26, 0x40  ; 40000 times 4 cycles'],
	[[0xe9bc], 'ldi  r27, 0x9C'],
	[[0x9711], 'spin: sbiw r26, 1'],
	[[0xf7f1], 'brne spin'],
	[[0x952a], 'dec  r18'],
	[[0xf7d1], 'brne pause'],
	[[0xcf82], 'rjmp loop'],
	[[0x2f06], 'grow: mov r16, r22    ; page r19 of r22 with each dot three rows tall, in r17'],
	[[0x2f83], 'mov  r24, r19         ; rows to go through: 8, 16 or 24'],
	[[0x9583], 'inc  r24'],
	[[0x0f88], 'lsl  r24'],
	[[0x0f88], 'lsl  r24'],
	[[0x0f88], 'lsl  r24'],
	[[0xe073], 'ldi  r23, 3'],
	[[0x9516], 'row: lsr r17          ; the last eight stay'],
	[[0xfd00], 'sbrc r16, 0'],
	[[0x6810], 'ori  r17, 0x80'],
	[[0x957a], 'dec  r23'],
	[[0xf411], 'brne same'],
	[[0xe073], 'ldi  r23, 3'],
	[[0x9506], 'lsr  r16'],
	[[0x958a], 'same: dec r24'],
	[[0xf7b9], 'brne row'],
	[[0x9508], 'ret'],
	[[0xd00e], 'commands: rcall open  ; r18 bytes from flash at Z, as commands'],
	[[0x2711], 'clr  r17'],
	[[0xd012], 'rcall send'],
	[[0x9115], 'next: lpm r17, Z+'],
	[[0xd010], 'rcall send'],
	[[0x952a], 'dec  r18'],
	[[0xf7e1], 'brne next'],
	[[0xe994], 'close: ldi r25, 0x94  ; TWCR: a stop'],
	[[0x9390, 0x00bc], 'sts  TWCR, r25'],
	[[0x9190, 0x00bc], 'stopping: lds r25, TWCR'],
	[[0xfd94], 'sbrc r25, 4           ; until TWSTO is clear'],
	[[0xcffc], 'rjmp stopping'],
	[[0x9508], 'ret'],
	[[0xea94], 'open: ldi r25, 0xA4   ; a start, and the display\'s address'],
	[[0xd007], 'rcall ready'],
	[[0xe718], 'ldi  r17, 0x78'],
	[[0xc002], 'rjmp send'],
	[[0xd001], 'thrice: rcall send'],
	[[0xd000], 'rcall send'],
	[[0x9310, 0x00bb], 'send: sts TWDR, r17   ; r17 on the bus'],
	[[0xe894], 'ldi  r25, 0x84'],
	[[0x9390, 0x00bc], 'ready: sts TWCR, r25'],
	[[0x9190, 0x00bc], 'busy: lds r25, TWCR'],
	[[0xff97], 'sbrs r25, 7           ; until TWINT'],
	[[0xcffc], 'rjmp busy'],
	[[0x9508], 'ret'],
	[
		[
			0xd5ae, 0xa880, 0xd33f, 0x4000, 0x148d, 0x0020, 0xc8a1, 0x12da, 0xcf81, 0xf1d9, 0x40db, 0xa6a4,
			0xaf2e
		],
		'begin: .byte     ; what Adafruit\'s begin() sends: 64 rows, the pump on, upright, on'
	],
	[[0x0022, 0x21ff, 0x7f00], 'window: .byte     ; every page, every column'],
	[
		[
			0x513e, 0x4549, 0x003e, 0x7f42, 0x0040, 0x4972, 0x4949, 0x2146, 0x4941, 0x334d, 0x1418, 0x7f12,
			0x2710, 0x4545, 0x3945, 0x4a3c, 0x4949, 0x4131, 0x1121, 0x0709, 0x4936, 0x4949, 0x4636, 0x4949,
			0x1e29, 0x0000, 0x6060, 0x0000, 0x0000, 0x0000, 0x201f, 0x2040, 0x001f
		],
		'font: .byte     ; 0 to 9, a point, a space and V: five columns each, the top row as bit 0'
	]
];

/**
 * The program the night light example runs, assembled by hand the same way: a
 * reading of A0 under 300 puts pin 9 high, one over 500 puts it low, and one
 * between them does nothing, so that it does not flicker at dusk.
 */
const NIGHT_LIGHT_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe400], 'start: ldi r16, 0x40  ; ADMUX: AVCC as reference, ADC0'],
	[[0x9300, 0x007c], 'sts  ADMUX, r16'],
	[[0x9a21], 'sbi  DDRB, 1          ; pin 9 an output'],
	[[0xe011], 'ldi  r17, 1           ; the high byte of both limits'],
	[[0xec07], 'loop: ldi r16, 0xC7   ; ADCSRA: on, start, ADC clock 16 MHz / 128'],
	[[0x9300, 0x007a], 'sts  ADCSRA, r16'],
	[[0x9100, 0x007a], 'wait: lds r16, ADCSRA'],
	[[0xfd06], 'sbrc r16, 6           ; until ADSC clears'],
	[[0xcffc], 'rjmp wait'],
	[[0x9180, 0x0078], 'lds  r24, ADCL        ; ADCL first, then ADCH'],
	[[0x9190, 0x0079], 'lds  r25, ADCH'],
	[[0x328c], 'cpi  r24, 0x2C        ; under 300, 0x012C: dark'],
	[[0x0791], 'cpc  r25, r17'],
	[[0xf408], 'brsh bright'],
	[[0x9a29], 'sbi  PORTB, 1'],
	[[0x3f85], 'bright: cpi r24, 0xF5 ; from 501, 0x01F5: light'],
	[[0x0791], 'cpc  r25, r17'],
	[[0xf370], 'brlo loop'],
	[[0x9829], 'cbi  PORTB, 1'],
	[[0xcfec], 'rjmp loop']
];

/**
 * The program the keypad example runs, assembled by hand the same way: about a
 * hundred times a second each row is held low in turn and the four columns are
 * read, and a key that was not down the time before is sent.
 */
const KEYPAD_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi r16, 0x08  ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  SPH, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  SPL, r16'],
	[[0xe607], 'ldi  r16, 103         ; UBRR0L: 9600 baud at 16 MHz'],
	[[0x9300, 0x00c4], 'sts  UBRR0L, r16'],
	[[0xe008], 'ldi  r16, 0x08        ; UCSR0B: transmitter on'],
	[[0x9300, 0x00c1], 'sts  UCSR0B, r16'],
	[[0xe30c], 'ldi  r16, 0x3C        ; pull-ups on pins 5 to 2, the columns'],
	[[0xb90b], 'out  PORTD, r16'],
	[[0x2744], 'clr  r20              ; no key was down'],
	[[0xe6e4], 'scan: ldi r30, lo8(keys); Z: the first row\'s keys'],
	[[0xe0f0], 'ldi  r31, hi8(keys)'],
	[[0x2755], 'clr  r21              ; no key found'],
	[[0x9a21], 'sbi  DDRB, 1          ; pin 9, the first row, low'],
	[[0xd016], 'rcall columns'],
	[[0x9821], 'cbi  DDRB, 1          ; and let go'],
	[[0x9a20], 'sbi  DDRB, 0          ; pin 8'],
	[[0xd013], 'rcall columns'],
	[[0x9820], 'cbi  DDRB, 0'],
	[[0x9a57], 'sbi  DDRD, 7          ; pin 7'],
	[[0xd010], 'rcall columns'],
	[[0x9857], 'cbi  DDRD, 7'],
	[[0x9a56], 'sbi  DDRD, 6          ; pin 6'],
	[[0xd00d], 'rcall columns'],
	[[0x9856], 'cbi  DDRD, 6'],
	[[0x1754], 'cp   r21, r20         ; the same as before?'],
	[[0xf029], 'breq rest'],
	[[0x2f45], 'mov  r20, r21'],
	[[0x2355], 'tst  r21              ; let go: nothing to send'],
	[[0xf011], 'breq rest'],
	[[0x9350, 0x00c6], 'sts  UDR0, r21'],
	[[0xe480], 'rest: ldi r24, 0x40   ; 40000 rounds of four clocks: 10 ms'],
	[[0xe99c], 'ldi  r25, 0x9C'],
	[[0x9701], 'round: sbiw r24, 1'],
	[[0xf7f1], 'brne round'],
	[[0xcfe5], 'rjmp scan'],
	[[0x0000], 'columns: nop          ; for the pins to settle'],
	[[0xb129], 'in   r18, PIND'],
	[[0xe034], 'ldi  r19, 4'],
	[[0x9115], 'column: lpm r17, Z+   ; the key where this row and this column cross'],
	[[0xff25], 'sbrs r18, 5           ; low: it is down'],
	[[0x2f51], 'mov  r21, r17'],
	[[0x0f22], 'lsl  r18              ; the next column, one pin down'],
	[[0x953a], 'dec  r19'],
	[[0xf7d1], 'brne column'],
	[[0x9508], 'ret'],
	[[0x3231, 0x4133, 0x3534, 0x4236, 0x3837, 0x4339, 0x302a, 0x4423], 'keys: .ascii "123A456B789C*0#D"']
];

/**
 * A number typed on the keypad, on the TM1637: what the sketch does with the
 * two libraries, assembled by hand with nothing of the Arduino core in it. The
 * source is `tests/fixtures/example/uno-keypad-display.S`.
 */
const KEYPAD_DISPLAY_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi  r16, 0x08          ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  0x3E, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  0x3D, r16'],
	[[0x2411], 'clr  r1'],
	[[0x9a29], 'sbi  0x05, 1            ; pull-ups on the four rows'],
	[[0x9a28], 'sbi  0x05, 0'],
	[[0x9a5f], 'sbi  0x0B, 7'],
	[[0x9a5e], 'sbi  0x0B, 6'],
	[[0x2488], 'clr  r8                 ; the four digits, dark'],
	[[0x2499], 'clr  r9'],
	[[0x24aa], 'clr  r10'],
	[[0x24bb], 'clr  r11'],
	[[0xef5f], 'ldi  r21, 0xFF          ; the key that was down'],
	[[0xd03a], 'rcall show'],
	[[0xd06e], 'loop: rcall pause             ; 10 ms between looks, past the bounce'],
	[[0xd019], 'rcall scan              ; r22: the key, 0 to 15, or 0xFF'],
	[[0x1765], 'cp   r22, r21'],
	[[0xf3e1], 'breq loop'],
	[[0x2f56], 'mov  r21, r22'],
	[[0x3f6f], 'cpi  r22, 0xFF'],
	[[0xf3c9], 'breq loop'],
	[[0xe0e6], 'ldi  r30, lo8(keys)'],
	[[0xe0f1], 'ldi  r31, hi8(keys)'],
	[[0x0fe6], 'add  r30, r22'],
	[[0x1df1], 'adc  r31, r1'],
	[[0x9164], 'lpm  r22, Z             ; its segments'],
	[[0x2366], 'tst  r22'],
	[[0xf391], 'breq loop               ; a letter or #'],
	[[0x3f6f], 'cpi  r22, 0xFF'],
	[[0xf429], 'brne digit'],
	[[0x2488], 'clr  r8                 ; *'],
	[[0x2499], 'clr  r9'],
	[[0x24aa], 'clr  r10'],
	[[0x24bb], 'clr  r11'],
	[[0xc004], 'rjmp draw'],
	[[0x2c89], 'digit: mov  r8, r9'],
	[[0x2c9a], 'mov  r9, r10'],
	[[0x2cab], 'mov  r10, r11'],
	[[0x2eb6], 'mov  r11, r22'],
	[[0xd020], 'draw: rcall show'],
	[[0xcfe5], 'rjmp loop'],
	[[0xef6f], 'scan: ldi  r22, 0xFF'],
	[[0xe040], 'ldi  r20, 0             ; column 0 low: D5'],
	[[0x9a55], 'sbi  0x0A, 5'],
	[[0xd00e], 'rcall rows'],
	[[0x9855], 'cbi  0x0A, 5'],
	[[0xe041], 'ldi  r20, 1             ; D4'],
	[[0x9a54], 'sbi  0x0A, 4'],
	[[0xd00a], 'rcall rows'],
	[[0x9854], 'cbi  0x0A, 4'],
	[[0xe042], 'ldi  r20, 2             ; D3'],
	[[0x9a53], 'sbi  0x0A, 3'],
	[[0xd006], 'rcall rows'],
	[[0x9853], 'cbi  0x0A, 3'],
	[[0xe043], 'ldi  r20, 3             ; D2'],
	[[0x9a52], 'sbi  0x0A, 2'],
	[[0xd002], 'rcall rows'],
	[[0x9852], 'cbi  0x0A, 2'],
	[[0x9508], 'ret'],
	[[0xd03d], 'rows: rcall tick              ; the lines settle'],
	[[0x9b19], 'sbis 0x03, 1            ; D9 low: the key in row 0'],
	[[0x2f64], 'mov  r22, r20'],
	[[0x5f4c], 'subi r20, -4'],
	[[0x9b18], 'sbis 0x03, 0            ; D8'],
	[[0x2f64], 'mov  r22, r20'],
	[[0x5f4c], 'subi r20, -4'],
	[[0x9b4f], 'sbis 0x09, 7            ; D7'],
	[[0x2f64], 'mov  r22, r20'],
	[[0x5f4c], 'subi r20, -4'],
	[[0x9b4e], 'sbis 0x09, 6            ; D6'],
	[[0x2f64], 'mov  r22, r20'],
	[[0x9508], 'ret'],
	[[0xd013], 'show: rcall begin'],
	[[0xe400], 'ldi  r16, 0x40          ; write the registers, one after another'],
	[[0xd019], 'rcall send'],
	[[0xd012], 'rcall end'],
	[[0xd00f], 'rcall begin'],
	[[0xec00], 'ldi  r16, 0xC0          ; from the first digit'],
	[[0xd015], 'rcall send'],
	[[0x2d08], 'mov  r16, r8'],
	[[0xd013], 'rcall send'],
	[[0x2d09], 'mov  r16, r9'],
	[[0xd011], 'rcall send'],
	[[0x2d0a], 'mov  r16, r10'],
	[[0xd00f], 'rcall send'],
	[[0x2d0b], 'mov  r16, r11'],
	[[0xd00d], 'rcall send'],
	[[0xd006], 'rcall end'],
	[[0xd003], 'rcall begin'],
	[[0xe80b], 'ldi  r16, 0x8B          ; on, at brightness 3'],
	[[0xd009], 'rcall send'],
	[[0xc002], 'rjmp end'],
	[[0x9a23], 'begin: sbi  0x04, 3            ; DIO falls while CLK is high'],
	[[0xc01b], 'rjmp tick'],
	[[0x9a23], 'end: sbi  0x04, 3'],
	[[0xd019], 'rcall tick'],
	[[0x9822], 'cbi  0x04, 2'],
	[[0xd017], 'rcall tick'],
	[[0x9823], 'cbi  0x04, 3            ; DIO rises while CLK is high'],
	[[0xc015], 'rjmp tick'],
	[[0xe038], 'send: ldi  r19, 8             ; the lowest bit first'],
	[[0x9a22], 'bit: sbi  0x04, 2            ; CLK low'],
	[[0xd012], 'rcall tick'],
	[[0xfd00], 'sbrc r16, 0'],
	[[0x9823], 'cbi  0x04, 3            ; a one: DIO let go'],
	[[0xff00], 'sbrs r16, 0'],
	[[0x9a23], 'sbi  0x04, 3            ; a zero: DIO low'],
	[[0xd00d], 'rcall tick'],
	[[0x9822], 'cbi  0x04, 2            ; CLK rises'],
	[[0xd00b], 'rcall tick'],
	[[0x9506], 'lsr  r16'],
	[[0x953a], 'dec  r19'],
	[[0xf7a1], 'brne bit'],
	[[0x9a22], 'sbi  0x04, 2            ; a ninth clock, for the chip\'s answer'],
	[[0xd006], 'rcall tick'],
	[[0x9823], 'cbi  0x04, 3'],
	[[0xd004], 'rcall tick'],
	[[0x9822], 'cbi  0x04, 2'],
	[[0xd002], 'rcall tick'],
	[[0x9a22], 'sbi  0x04, 2'],
	[[0xc000], 'rjmp tick'],
	[[0xe12a], 'tick: ldi  r18, 26            ; 5 us'],
	[[0x952a], 'tick1: dec  r18'],
	[[0xf7f1], 'brne tick1'],
	[[0x9508], 'ret'],
	[[0xe480], 'pause: ldi  r24, lo8(40000)    ; 10 ms'],
	[[0xe99c], 'ldi  r25, hi8(40000)'],
	[[0x9701], 'pause1: sbiw r24, 1'],
	[[0xf7f1], 'brne pause1'],
	[[0x9508], 'ret'],
	[[0x5b06, 0x004f], 'keys: .byte 0x06, 0x5B, 0x4F, 0x00'],
	[[0x6d66, 0x007d], '.byte 0x66, 0x6D, 0x7D, 0x00'],
	[[0x7f07, 0x006f], '.byte 0x07, 0x7F, 0x6F, 0x00'],
	[[0x3fff, 0x0000], '.byte 0xFF, 0x3F, 0x00, 0x00']
];

/** A quarter turn of the stepper and back: `tests/fixtures/example/uno-stepper.S`. */
const STEPPER_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi  r16, 0x08          ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  0x3E, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  0x3D, r16'],
	[[0xe00f], 'ldi  r16, 0x0F'],
	[[0xb904], 'out  0x04, r16          ; D8 to D11 outputs'],
	[[0xe013], 'ldi  r17, 0x03          ; IN1 and IN2'],
	[[0xe0a0], 'loop: ldi  r26, lo8(512)'],
	[[0xe0b2], 'ldi  r27, hi8(512)'],
	[[0xd018], 'forward: rcall wait              ; 2.93 ms a step'],
	[[0x0f11], 'lsl  r17                ; the two bits, one place up, around the four'],
	[[0xfd14], 'sbrc r17, 4'],
	[[0x6011], 'ori  r17, 0x01'],
	[[0x701f], 'andi r17, 0x0F'],
	[[0xb915], 'out  0x05, r17'],
	[[0x9711], 'sbiw r26, 1'],
	[[0xf7c1], 'brne forward'],
	[[0xd00b], 'rcall rest'],
	[[0xe0a0], 'ldi  r26, lo8(512)'],
	[[0xe0b2], 'ldi  r27, hi8(512)'],
	[[0xd00d], 'back: rcall wait'],
	[[0x9516], 'lsr  r17                ; one place down'],
	[[0xf408], 'brcc low'],
	[[0x6018], 'ori  r17, 0x08'],
	[[0xb915], 'low: out  0x05, r17'],
	[[0x9711], 'sbiw r26, 1'],
	[[0xf7c9], 'brne back'],
	[[0xd001], 'rcall rest'],
	[[0xcfea], 'rjmp loop'],
	[[0xea2a], 'rest: ldi  r18, 170           ; 170 waits are half a second'],
	[[0xd003], 'rest1: rcall wait'],
	[[0x952a], 'dec  r18'],
	[[0xf7e9], 'brne rest1'],
	[[0x9508], 'ret'],
	[[0xec83], 'wait: ldi  r24, lo8(11715)'],
	[[0xe29d], 'ldi  r25, hi8(11715)'],
	[[0x9701], 'wait1: sbiw r24, 1'],
	[[0xf7f1], 'brne wait1'],
	[[0x9508], 'ret']
];

/**
 * The program the digital thermometer example runs, assembled by hand the same
 * way: the example's sketch with no library. Pin 2 is held low or let go, never
 * driven high, at the times of the OneWire library. The temperature comes as
 * sixteenths of a degree and is sent with four decimals at 9600 baud. With no
 * sensor there it is -127, as the library says it.
 */
const ONE_WIRE_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi r16, 0x08  ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  0x3E, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  0x3D, r16'],
	[[0xe607], 'ldi  r16, 103         ; UBRR0L: 9600 baud at 16 MHz'],
	[[0x9300, 0x00c4], 'sts  0xC4, r16'],
	[[0xe008], 'ldi  r16, 0x08        ; UCSR0B: transmitter on'],
	[[0x9300, 0x00c1], 'sts  0xC1, r16'],
	[[0xd046], 'loop: rcall reset'],
	[[0xec0c], 'ldi  r16, 0xCC        ; SKIP ROM: whichever sensor is there'],
	[[0xd051], 'rcall write'],
	[[0xe404], 'ldi  r16, 0x44        ; CONVERT T'],
	[[0xd04f], 'rcall write'],
	[[0xe044], 'ldi  r20, 4           ; 750 ms, a measurement at 12 bits'],
	[[0xef5a], 'half: ldi r21, 250'],
	[[0xef1a], 'pause: ldi r17, 250'],
	[[0xd069], 'rcall wait'],
	[[0x955a], 'dec  r21'],
	[[0xf7e1], 'brne pause'],
	[[0x954a], 'dec  r20'],
	[[0xf7c9], 'brne half'],
	[[0xd039], 'rcall reset'],
	[[0xf04e], 'brts none'],
	[[0xec0c], 'ldi  r16, 0xCC'],
	[[0xd043], 'rcall write'],
	[[0xeb0e], 'ldi  r16, 0xBE        ; READ SCRATCHPAD'],
	[[0xd041], 'rcall write'],
	[[0xd046], 'rcall read            ; sixteenths of a degree in r25:r24'],
	[[0x2f80], 'mov  r24, r16'],
	[[0xd044], 'rcall read'],
	[[0x2f90], 'mov  r25, r16'],
	[[0xc002], 'rjmp print'],
	[[0xe180], 'none: ldi r24, 0x10   ; -127 degrees'],
	[[0xef98], 'ldi  r25, 0xF8'],
	[[0x2399], 'print: tst r25'],
	[[0xf42a], 'brpl above'],
	[[0x9591], 'neg  r25              ; below zero: its size, and a minus before it'],
	[[0x9581], 'neg  r24'],
	[[0x4090], 'sbci r25, 0'],
	[[0xe20d], 'ldi  r16, 0x2D'],
	[[0xd065], 'rcall send'],
	[[0x2f58], 'above: mov r21, r24   ; the sixteenths, for later'],
	[[0x705f], 'andi r21, 0x0F'],
	[[0x9582], 'swap r24              ; the degrees: the middle eight bits'],
	[[0x708f], 'andi r24, 0x0F'],
	[[0x9592], 'swap r25'],
	[[0x2b89], 'or   r24, r25'],
	[[0x2799], 'clr  r25'],
	[[0x2744], 'clr  r20              ; no digit sent yet'],
	[[0x2777], 'clr  r23'],
	[[0xe664], 'ldi  r22, 100'],
	[[0xd04c], 'rcall digit'],
	[[0xe06a], 'ldi  r22, 10'],
	[[0xd04a], 'rcall digit'],
	[[0xe041], 'ldi  r20, 1           ; the units, even a 0'],
	[[0xe061], 'ldi  r22, 1'],
	[[0xd047], 'rcall digit'],
	[[0xe20e], 'ldi  r16, 0x2E        ; the point'],
	[[0xd053], 'rcall send'],
	[[0xe721], 'ldi  r18, 0x71        ; r25:r24 = sixteenths * 625, by the bytes of 0x0271'],
	[[0x9f52], 'mul  r21, r18'],
	[[0x01c0], 'movw r24, r0'],
	[[0x0f55], 'lsl  r21'],
	[[0x0f95], 'add  r25, r21'],
	[[0xee68], 'ldi  r22, 0xE8        ; 1000'],
	[[0xe073], 'ldi  r23, 0x03'],
	[[0xd03d], 'rcall digit'],
	[[0x2777], 'clr  r23'],
	[[0xe664], 'ldi  r22, 100'],
	[[0xd03a], 'rcall digit'],
	[[0xe06a], 'ldi  r22, 10'],
	[[0xd038], 'rcall digit'],
	[[0xe061], 'ldi  r22, 1'],
	[[0xd036], 'rcall digit'],
	[[0xe00d], 'ldi  r16, 0x0D        ; CR'],
	[[0xd042], 'rcall send'],
	[[0xe00a], 'ldi  r16, 0x0A        ; LF'],
	[[0xd040], 'rcall send'],
	[[0xcfb9], 'rjmp loop'],
	[[0x9468], 'reset: set'],
	[[0x9b4a], 'sbis 0x09, 2          ; a wire that is low already has no pull-up'],
	[[0x9508], 'ret'],
	[[0x9a52], 'sbi  0x0A, 2'],
	[[0xea10], 'ldi  r17, 160         ; 480 us'],
	[[0xd025], 'rcall wait'],
	[[0x9852], 'cbi  0x0A, 2'],
	[[0xe117], 'ldi  r17, 23          ; 69 us'],
	[[0xd022], 'rcall wait'],
	[[0xb139], 'in   r19, 0x09'],
	[[0xfb32], 'bst  r19, 2'],
	[[0xe819], 'ldi  r17, 137         ; 411 us'],
	[[0xc01e], 'rjmp wait'],
	[[0xe068], 'write: ldi r22, 8'],
	[[0x9506], 'send1: lsr r16'],
	[[0xd00a], 'rcall slot'],
	[[0x956a], 'dec  r22'],
	[[0xf7e1], 'brne send1'],
	[[0x9508], 'ret'],
	[[0xe068], 'read: ldi r22, 8'],
	[[0x9408], 'read1: sec'],
	[[0xd004], 'rcall slot'],
	[[0x9507], 'ror  r16'],
	[[0x956a], 'dec  r22'],
	[[0xf7d9], 'brne read1'],
	[[0x9508], 'ret'],
	[[0x9a52], 'slot: sbi 0x0A, 2'],
	[[0xe011], 'ldi  r17, 1           ; 3 us'],
	[[0xd00e], 'rcall wait'],
	[[0xf408], 'brcc hold'],
	[[0x9852], 'cbi  0x0A, 2          ; let go for a 1, or to hear the sensor'],
	[[0xe013], 'hold: ldi r17, 3      ; 9 us'],
	[[0xd00a], 'rcall wait'],
	[[0xb139], 'in   r19, 0x09'],
	[[0xe111], 'ldi  r17, 17          ; 51 us'],
	[[0xd007], 'rcall wait'],
	[[0x9852], 'cbi  0x0A, 2'],
	[[0xe012], 'ldi  r17, 2           ; 6 us'],
	[[0xd004], 'rcall wait'],
	[[0x9536], 'lsr  r19              ; PD2 into C'],
	[[0x9536], 'lsr  r19'],
	[[0x9536], 'lsr  r19'],
	[[0x9508], 'ret'],
	[[0xe02f], 'wait: ldi r18, 15'],
	[[0x952a], 'tick: dec r18'],
	[[0xf7f1], 'brne tick'],
	[[0x951a], 'dec  r17'],
	[[0xf7d9], 'brne wait'],
	[[0x9508], 'ret'],
	[[0xe300], 'digit: ldi r16, 0x30'],
	[[0x1786], 'count: cp r24, r22'],
	[[0x0797], 'cpc  r25, r23'],
	[[0xf020], 'brlo show'],
	[[0x1b86], 'sub  r24, r22'],
	[[0x0b97], 'sbc  r25, r23'],
	[[0x9503], 'inc  r16'],
	[[0xcff9], 'rjmp count'],
	[[0x3300], 'show: cpi r16, 0x30   ; a leading zero is not sent'],
	[[0xf419], 'brne put'],
	[[0x2344], 'tst  r20'],
	[[0xf409], 'brne put'],
	[[0x9508], 'ret'],
	[[0xe041], 'put: ldi r20, 1'],
	[[0x9110, 0x00c0], 'send: lds r17, 0xC0   ; UCSR0A'],
	[[0xff15], 'sbrs r17, 5           ; until UDRE0: room to send'],
	[[0xcffc], 'rjmp send'],
	[[0x9300, 0x00c6], 'sts  0xC6, r16        ; UDR0'],
	[[0x9508], 'ret']
];

/**
 * The program the thermometer example runs, assembled by hand the same way:
 * the example's sketch in whole numbers. A reading of A0 is reading · 625 / 128
 * millivolts, to the nearest; less the 500 a TMP36 gives at 0 °C, that is the
 * temperature in tenths of a degree, sent with one decimal at 9600 baud, about
 * ten times a second.
 */
const THERMOMETER_PROGRAM: ReadonlyArray<readonly [words: readonly number[], source: string]> = [
	[[0xe008], 'start: ldi r16, 0x08  ; the stack at RAMEND, 0x08FF'],
	[[0xbf0e], 'out  SPH, r16'],
	[[0xef0f], 'ldi  r16, 0xFF'],
	[[0xbf0d], 'out  SPL, r16'],
	[[0xe400], 'ldi  r16, 0x40        ; ADMUX: AVCC as reference, ADC0'],
	[[0x9300, 0x007c], 'sts  ADMUX, r16'],
	[[0xe807], 'ldi  r16, 0x87        ; ADCSRA: on, ADC clock 16 MHz / 128'],
	[[0x9300, 0x007a], 'sts  ADCSRA, r16'],
	[[0xe607], 'ldi  r16, 103         ; UBRR0L: 9600 baud at 16 MHz'],
	[[0x9300, 0x00c4], 'sts  UBRR0L, r16'],
	[[0xe008], 'ldi  r16, 0x08        ; UCSR0B: transmitter on'],
	[[0x9300, 0x00c1], 'sts  UCSR0B, r16'],
	[[0xec07], 'loop: ldi r16, 0xC7   ; ADCSRA: start a conversion'],
	[[0x9300, 0x007a], 'sts  ADCSRA, r16'],
	[[0x9100, 0x007a], 'wait: lds r16, ADCSRA'],
	[[0xfd06], 'sbrc r16, ADSC        ; until ADSC clears'],
	[[0xcffc], 'rjmp wait'],
	[[0x9180, 0x0078], 'lds  r24, ADCL        ; ADCL first, then ADCH'],
	[[0x9190, 0x0079], 'lds  r25, ADCH'],
	[[0xe721], 'ldi  r18, 0x71        ; r21:r20:r19 = reading * 625, by the bytes of 0x0271'],
	[[0x9f82], 'mul  r24, r18'],
	[[0x2d30], 'mov  r19, r0'],
	[[0x2d41], 'mov  r20, r1'],
	[[0x2755], 'clr  r21'],
	[[0x9f92], 'mul  r25, r18'],
	[[0x0d40], 'add  r20, r0'],
	[[0x1d51], 'adc  r21, r1'],
	[[0xe022], 'ldi  r18, 0x02'],
	[[0x9f82], 'mul  r24, r18'],
	[[0x0d40], 'add  r20, r0'],
	[[0x1d51], 'adc  r21, r1'],
	[[0x9f92], 'mul  r25, r18'],
	[[0x0d50], 'add  r21, r0'],
	[[0x5c30], 'subi r19, 0xC0        ; + 64, half of 128: to the nearest'],
	[[0x4f4f], 'sbci r20, 0xFF'],
	[[0x4f5f], 'sbci r21, 0xFF'],
	[[0x0f33], 'lsl  r19              ; / 128: once up, and the top two bytes'],
	[[0x1f44], 'rol  r20'],
	[[0x1f55], 'rol  r21'],
	[[0x5f44], 'subi r20, 0xF4        ; less 500: tenths of a degree in r21:r20'],
	[[0x4051], 'sbci r21, 0x01'],
	[[0xf42a], 'brpl above'],
	[[0x9551], 'neg  r21              ; below zero: its size, and a minus before it'],
	[[0x9541], 'neg  r20'],
	[[0x4050], 'sbci r21, 0'],
	[[0xe20d], 'ldi  r16, 0x2D'],
	[[0xd02a], 'rcall send'],
	[[0x01ca], 'above: movw r24, r20'],
	[[0x2744], 'clr  r20              ; no digit sent yet'],
	[[0xee68], 'ldi  r22, 0xE8        ; 1000'],
	[[0xe073], 'ldi  r23, 0x03'],
	[[0xd017], 'rcall digit'],
	[[0xe664], 'ldi  r22, 100'],
	[[0xe070], 'ldi  r23, 0'],
	[[0xd014], 'rcall digit'],
	[[0xe041], 'ldi  r20, 1           ; the units, even a 0'],
	[[0xe06a], 'ldi  r22, 10'],
	[[0xd011], 'rcall digit'],
	[[0xe20e], 'ldi  r16, 0x2E        ; the point, and the tenth that is left'],
	[[0xd01d], 'rcall send'],
	[[0xe300], 'ldi  r16, 0x30'],
	[[0x0f08], 'add  r16, r24'],
	[[0xd01a], 'rcall send'],
	[[0xe00d], 'ldi  r16, 0x0D        ; CR'],
	[[0xd018], 'rcall send'],
	[[0xe00a], 'ldi  r16, 0x0A        ; LF'],
	[[0xd016], 'rcall send'],
	[[0xe028], 'ldi  r18, 8'],
	[[0xe5a0], 'pause: ldi r26, 0x50  ; 50000'],
	[[0xecb3], 'ldi  r27, 0xC3'],
	[[0x9711], 'tick: sbiw r26, 1'],
	[[0xf7f1], 'brne tick'],
	[[0x952a], 'dec  r18'],
	[[0xf7d1], 'brne pause'],
	[[0xcfbd], 'rjmp loop'],
	[[0xe300], 'digit: ldi r16, 0x30  ; r25:r24 less r23:r22 as often as it goes'],
	[[0x1786], 'count: cp r24, r22'],
	[[0x0797], 'cpc  r25, r23'],
	[[0xf020], 'brlo show'],
	[[0x1b86], 'sub  r24, r22'],
	[[0x0b97], 'sbc  r25, r23'],
	[[0x9503], 'inc  r16'],
	[[0xcff9], 'rjmp count'],
	[[0x3300], 'show: cpi r16, 0x30   ; a leading zero is not sent'],
	[[0xf419], 'brne put'],
	[[0x2344], 'tst  r20'],
	[[0xf409], 'brne put'],
	[[0x9508], 'ret'],
	[[0xe041], 'put: ldi r20, 1'],
	[[0x9110, 0x00c0], 'send: lds r17, UCSR0A ; UCSR0A'],
	[[0xff15], 'sbrs r17, UDRE0       ; until UDRE0: room to send'],
	[[0xcffc], 'rjmp send'],
	[[0x9300, 0x00c6], 'sts  UDR0, r16        ; UDR0'],
	[[0x9508], 'ret']
];

/**
 * The flash image of the Pico's example, in base64: 256 zero bytes where a boot
 * stage goes, then `web/static/examples/pico-blink.c` built as it says there.
 */
const PICO_BLINK =
	'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
	'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
	'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
	'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgBCBBAQAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
	'AAAAAAAAAAAAAAAAAAAAAN0BABAZSRpICGAaSQpo0kMCQvvRGEgFIQFgGEiBZwIhAWAXSRdKimAXSEMjQ2I0I4NicCPDYhVLA2MK' +
	'YBRJCmhTQlNBC2AAKgfRYiIBIRFLAmBaXEkcByn60Q9ID0lBYAAhgWAHIQFgML/95wDwAEAgAUAACMAAQMxAAUAEQAFAHAAA0ACA' +
	'AAIAQANAAQMAAAAAACAsAgAQEOAA4B+8vgANSAFoSRwBYAUpFNEAIQFgCkgLSQFgC0gBaEpCSkECYAApCNFiIQEgB0oISxFgGVxA' +
	'HAco+tFwRwQAACAcAADQAIAAAgAAACAAQANALAIAEGJsaW5rCgA=';

export const EXAMPLES: Example[] = [
	{
		id: 'rc-lowpass',
		name: 'RC low-pass',
		description: 'A square wave through a first-order RC filter. The capacitor charges exponentially.',
		stopTime: 5e-3,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'pulse', value: 5, offset: 0, frequency: 500, duty: 0.5 }
					},
					{ kind: 'resistor', name: 'R1', x: 200, y: 170 },
					{
						kind: 'capacitor',
						name: 'C1',
						x: 300,
						y: 230,
						rotation: 90,
						params: { capacitance: 1e-6 }
					},
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 170, 170],
					[230, 170, 300, 170],
					[300, 170, 300, 200],
					[300, 260, 300, 290],
					[100, 290, 300, 290],
					[100, 230, 100, 290]
				]
			)
	},
	{
		id: 'rectifier',
		name: 'Half-wave rectifier',
		description:
			'A diode and a smoothing capacitor turn AC into DC with ripple.',
		stopTime: 60e-3,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'sine', value: 10, offset: 0, frequency: 50 }
					},
					{ kind: 'diode', name: 'D1', x: 200, y: 170 },
					{
						kind: 'capacitor',
						name: 'C1',
						x: 300,
						y: 230,
						rotation: 90,
						params: { capacitance: 100e-6 }
					},
					{
						kind: 'resistor',
						name: 'R1',
						x: 390,
						y: 230,
						rotation: 90,
						params: { resistance: 1000 }
					},
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 170, 170],
					[230, 170, 390, 170],
					[300, 170, 300, 200],
					[390, 170, 390, 200],
					[300, 260, 300, 290],
					[390, 260, 390, 290],
					[100, 290, 390, 290],
					[100, 230, 100, 290]
				]
			)
	},
	{
		id: 'led-driver',
		name: 'LED driver',
		description:
			'Two LEDs on 5 V. The LED with 330 Ω stays lit. The LED with 33 Ω is brighter and burns out after about 0.5 ms.',
		stopTime: 2e-3,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'dc', value: 5 }
					},
					{ kind: 'resistor', name: 'R1', x: 260, y: 220, rotation: 90, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 260, y: 300, rotation: 90, params: { colour: 'red' } },
					{ kind: 'resistor', name: 'R2', x: 400, y: 220, rotation: 90, params: { resistance: 33 } },
					{ kind: 'led', name: 'D2', x: 400, y: 300, rotation: 90, params: { colour: 'green' } },
					{ kind: 'ground', name: 'GND1', x: 100, y: 340 }
				],
				[
					[100, 170, 260, 170],
					[260, 170, 400, 170],
					[260, 170, 260, 190],
					[400, 170, 400, 190],
					[260, 250, 260, 270],
					[400, 250, 400, 270],
					[260, 330, 400, 330],
					[100, 330, 260, 330],
					[100, 230, 100, 330]
				]
			)
	},
	{
		id: 'common-emitter',
		name: 'Common-emitter amplifier',
		description:
			'A BJT biased by RB amplifies and inverts a 10 mV signal coupled through C1.',
		stopTime: 5e-3,
		build: () =>
			build(
				[
					{ kind: 'vsource', name: 'V1', x: 60, y: 120, params: { waveform: 'dc', value: 12 } },
					{
						kind: 'vsource',
						name: 'V2',
						x: 120,
						y: 250,
						params: { waveform: 'sine', value: 0.01, offset: 0, frequency: 1000 }
					},
					{ kind: 'capacitor', name: 'C1', x: 220, y: 220, params: { capacitance: 1e-6 } },
					{
						kind: 'resistor',
						name: 'RB',
						// Sized so the collector rests near half the supply. At 470 k it
						// sat at 1.4 V, which leaves 1.4 V of room below and 10 V above:
						// the stage described here as amplifying a 10 mV signal wants
						// ±2 V, so it was clipping flat against ground on every negative
						// half cycle. An amplifier example that visibly distorts teaches
						// the wrong thing twice over.
						x: 340,
						y: 150,
						rotation: 90,
						params: { resistance: 820000 }
					},
					{
						kind: 'resistor',
						name: 'RC',
						x: 440,
						y: 150,
						rotation: 90,
						params: { resistance: 2200 }
					},
					{ kind: 'npn', name: 'Q1', x: 430, y: 250 },
					{ kind: 'ground', name: 'GND1', x: 120, y: 350 },
					{ kind: 'ground', name: 'GND2', x: 440, y: 350 }
				],
				[
					// Supply rail across the top.
					[60, 90, 440, 90],
					[340, 90, 340, 120],
					[440, 90, 440, 120],
					// Bias resistor down to the base.
					[340, 180, 340, 250],
					[340, 250, 400, 250],
					// Collector load.
					[440, 180, 440, 220],
					// Emitter to ground.
					[440, 280, 440, 340],
					// Signal in through the coupling capacitor.
					[120, 220, 190, 220],
					[250, 220, 300, 220],
					[300, 220, 300, 250],
					[300, 250, 340, 250],
					// Returns.
					[120, 280, 120, 340],
					[60, 150, 60, 340],
					[60, 340, 120, 340]
				]
			)
	},
	{
		id: 'mixed-signal',
		name: 'Analog into logic',
		description:
			'A sine drives a NOT gate into an RC load. The analog-digital bridges are automatic.',
		stopTime: 400e-6,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 90,
						y: 220,
						params: { waveform: 'sine', value: 2.4, offset: 2.5, frequency: 10000 }
					},
					{ kind: 'not', name: 'U1', x: 250, y: 190 },
					{
						kind: 'resistor',
						name: 'R1',
						x: 400,
						y: 250,
						rotation: 90,
						params: { resistance: 10000 }
					},
					{
						kind: 'capacitor',
						name: 'C1',
						x: 480,
						y: 250,
						rotation: 90,
						params: { capacitance: 1e-9 }
					},
					{ kind: 'ground', name: 'GND1', x: 90, y: 320 },
					{ kind: 'ground', name: 'GND2', x: 440, y: 330 }
				],
				[
					[90, 190, 220, 190],
					[280, 190, 480, 190],
					[400, 190, 400, 220],
					[480, 190, 480, 220],
					[400, 280, 400, 310],
					[480, 280, 480, 310],
					[400, 310, 480, 310],
					[440, 310, 440, 320],
					[90, 250, 90, 310]
				]
			)
	},
	{
		id: 'rlc-bandpass',
		name: 'RLC band-pass',
		description:
			'Series RLC, for the frequency analysis. OUT, across R1, peaks at resonance, 1.59 kHz. The node between L1 and C1 peaks at resonance and falls to zero above it.',
		stopTime: 2e-3,
		analysis: 'frequency',
		frequencyRange: { start: 10, stop: 1e6 },
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'sine', value: 1, offset: 0, frequency: 1590, ac: 1 }
					},
					{ kind: 'inductor', name: 'L1', x: 200, y: 170, params: { inductance: 10e-3 } },
					{ kind: 'capacitor', name: 'C1', x: 320, y: 170, params: { capacitance: 1e-6 } },
					{
						kind: 'resistor',
						name: 'R1',
						x: 420,
						y: 230,
						rotation: 90,
						params: { resistance: 50 }
					},
					{ kind: 'probe', name: 'OUT', x: 420, y: 170 },
					{ kind: 'probe', name: 'LC', x: 260, y: 170 },
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 170, 170],
					[230, 170, 290, 170],
					[350, 170, 420, 170],
					[420, 170, 420, 200],
					[420, 260, 420, 290],
					[100, 290, 420, 290],
					[100, 230, 100, 290]
				]
			)
	},
	{
		id: 'bcd-display',
		name: 'BCD to a digit',
		description:
			'Four switches set a BCD number. A 4511 decodes it to a seven-segment digit, which shows 5. Each segment needs its resistor: the 4511 does not limit current. LT, BI and LE are tied to their inactive levels.',
		stopTime: 20e-6,
		build: () => {
			/** Where the decoder sits; its sixteen legs are 20 apart down each side. */
			const DEC_X = 500;
			const DEC_Y = 300;
			/** And the digit, whose eight are 10 apart. */
			const DIGIT_X = 1100;
			const DIGIT_Y = 300;

			// Pin 16 is VDD and the seven segment outputs run down from pin 15.
			const OUT_Y: Record<string, number> = {
				f: DEC_Y - 50,
				g: DEC_Y - 30,
				a: DEC_Y - 10,
				b: DEC_Y + 10,
				c: DEC_Y + 30,
				d: DEC_Y + 50,
				e: DEC_Y + 70
			};
			// The digit takes them in alphabetical order, which is not the order they
			// leave the decoder in — so each run steps across in a column of its own.
			const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
			const inY = (seg: string) => DIGIT_Y + (SEGMENTS.indexOf(seg) - 3.5) * 10;

			const parts: Placed[] = [
				{ kind: 'ic:4511', name: 'U1', x: DEC_X, y: DEC_Y },
				{ kind: 'display7', name: 'DS1', x: DIGIT_X, y: DIGIT_Y, params: { colour: 'red' } },
				{ kind: 'supply', name: 'PWR1', x: 300, y: 150, params: { voltage: 5 } },
				{ kind: 'supply', name: 'PWR2', x: 700, y: 220, params: { voltage: 5 } },
				{ kind: 'ground', name: 'GND1', x: 400, y: 440 },
				{ kind: 'ground', name: 'GND2', x: DIGIT_X, y: 420 }
			];
			const wires: Array<[number, number, number, number]> = [
				// Lamp test and blanking are active low, so both sit high: nothing to
				// test and nothing to blank.
				[300, 160, 300, 290],
				[300, 270, 440, 270],
				[300, 290, 440, 290],
				// Latch enable is active high, and held down the latches stay open.
				[340, 310, 440, 310],
				[340, 310, 340, 430],
				[340, 430, 400, 430],
				// VSS, on the same ground.
				[400, 370, 440, 370],
				[400, 370, 400, 430],
				// VDD, above the segment outputs.
				[560, 230, 700, 230],
				// The digit's common pin is its cathode: this one lights on a high.
				[DIGIT_X, DIGIT_Y + 62, DIGIT_X, 410]
			];

			// The four data bits. 0101 is a 5, which uses six of the seven bars and
			// leaves one off — a digit where a wrong equation would show.
			//
			// The decoder's inputs are twenty apart and a switch is twenty-eight
			// tall, so the first of each pair sits thirty higher and steps down
			// to its leg: stacked on the legs, each switch covered half the next.
			const BITS: Array<[string, number, 'high' | 'low', number]> = [
				['B', DEC_Y - 70, 'low', -30],
				['C', DEC_Y - 50, 'high', 0],
				['D', DEC_Y + 30, 'low', -30],
				['A', DEC_Y + 50, 'high', 0]
			];
			for (const [pin, y, state, lift] of BITS) {
				parts.push({ kind: 'toggle', name: pin, x: 150, y: y + lift, params: { state } });
				if (lift === 0) {
					wires.push([180, y, 440, y]);
				} else {
					wires.push([180, y + lift, 220, y + lift], [220, y + lift, 220, y], [220, y, 440, y]);
				}
			}

			// One resistor per segment, then across to the digit. The decoder drives
			// the bars; nothing in it limits what they draw.
			for (const [i, seg] of SEGMENTS.entries()) {
				const from = OUT_Y[seg];
				const to = inY(seg);
				const column = 880 + i * 15;
				parts.push({
					kind: 'resistor',
					name: `R${i + 1}`,
					x: 800,
					y: from,
					params: { resistance: 330 }
				});
				wires.push(
					[560, from, 770, from],
					[830, from, column, from],
					[column, from, column, to],
					[column, to, DIGIT_X - 50, to]
				);
			}

			return build(parts, wires);
		}
	},

	{
		id: 'cd4027',
		name: 'CD4027 divider',
		description:
			'Half a CD4027 as a divide-by-two: J and K high, set and reset low. Q toggles on each rising clock edge. The unused flip-flop has its inputs tied to ground.',
		stopTime: 20e-6,
		build: () =>
			build(
				[
					{ kind: 'clock', name: 'CLK1', x: 300, y: 270, params: { frequency: 1e6, duty: 0.5 } },
					// J and K tied high is the toggle: the identity behind a JK reduces to
					// D = Q-bar, and a flip-flop told to become what it is not divides.
					{ kind: 'supply', name: 'PWR1', x: 400, y: 180, params: { voltage: 5 } },
					{ kind: 'ic:4027', name: 'U1', x: 600, y: 300 },
					{ kind: 'supply', name: 'PWR2', x: 760, y: 220, params: { voltage: 5 } },
					{ kind: 'ground', name: 'GND1', x: 470, y: 470 },
					// Q is an input of the flip-flop as well as its output, and a lamp on a
					// net inside a loop leaves the pair unable to settle. The buffer is what
					// a board would have anyway.
					{ kind: 'buffer', name: 'B1', x: 690, y: 120 },
					{ kind: 'resistor', name: 'R1', x: 890, y: 120, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 990, y: 120, params: { colour: 'green' } },
					{ kind: 'ground', name: 'GND2', x: 1060, y: 180 },
					{ kind: 'ground', name: 'GND3', x: 720, y: 510 }
				],
				[
					// The clock, into pin 3.
					[330, 270, 540, 270],
					// The supply rail down to J and K.
					[400, 190, 400, 330],
					[400, 310, 540, 310],
					[400, 330, 540, 330],
					// Set and reset held down, and VSS on the same ground.
					[470, 290, 540, 290],
					[470, 350, 540, 350],
					[470, 370, 540, 370],
					[470, 290, 470, 460],
					// VDD, on pin 16.
					[660, 230, 760, 230],
					// Q up and over to the lamp, through a buffer.
					[510, 230, 540, 230],
					[510, 120, 510, 230],
					[510, 120, 660, 120],
					[720, 120, 860, 120],
					[920, 120, 960, 120],
					[1020, 120, 1060, 120],
					[1060, 120, 1060, 170],
					// The half of the chip nobody is using: every input of it held down.
					// An unused CMOS input left floating sits between the rails, which
					// turns the stage into an amplifier that draws current and oscillates.
					[660, 290, 720, 290],
					[660, 310, 720, 310],
					[660, 330, 720, 330],
					[660, 350, 720, 350],
					[660, 370, 720, 370],
					[720, 290, 720, 500]
				]
			)
	},

	{
		id: 'ne555-blinker',
		name: '555 blinker',
		description:
			'A 555 astable blinks an LED about twice a second. f = 1.44 / ((R1 + 2·R2)·C), at any supply voltage. RESET is tied high. CONT has 10 nF to ground.',
		stopTime: 2,
		build: () =>
			build(
				[
					{ kind: 'ic:NE555', name: 'U1', x: 600, y: 300 },
					{ kind: 'supply', name: 'PWR1', x: 760, y: 130, params: { voltage: 9 } },
					{ kind: 'resistor', name: 'R1', x: 760, y: 190, rotation: 90, params: { resistance: 1000 } },
					{ kind: 'resistor', name: 'R2', x: 760, y: 270, rotation: 90, params: { resistance: 33000 } },
					{ kind: 'capacitor', name: 'C1', x: 760, y: 360, rotation: 90, params: { capacitance: 10e-6 } },
					{
						kind: 'capacitor',
						name: 'C2',
						x: 700,
						y: 380,
						rotation: 90,
						params: { capacitance: 10e-9 },
						// To its left: C1 is thirty to the right, and the value ran into it.
						labels: { name: { x: -64, y: 0 }, value: { x: -64, y: 0 } }
					},
					{ kind: 'resistor', name: 'R3', x: 370, y: 310, params: { resistance: 680 } },
					{ kind: 'led', name: 'D1', x: 280, y: 310, rotation: 180, params: { colour: 'red' } },
					{ kind: 'ground', name: 'GND1', x: 480, y: 290 },
					{ kind: 'ground', name: 'GND2', x: 760, y: 460 },
					{ kind: 'ground', name: 'GND3', x: 700, y: 440 },
					{ kind: 'ground', name: 'GND4', x: 250, y: 360 },
					{ kind: 'probe', name: 'OUT', x: 400, y: 310 },
					// On the loop that carries the timing capacitor back to pins 2 and
					// 6, pointing out to the side: above C1 it wore its name on R2.
					{ kind: 'probe', name: 'CAP', x: 820, y: 400, rotation: 90 }
				],
				[
					// The supply, down to VCC on pin 8 and through R1.
					[760, 140, 760, 160],
					[700, 150, 760, 150],
					[660, 270, 700, 270],
					[700, 150, 700, 270],
					// DIS, pin 7, between the two resistors.
					[760, 220, 760, 240],
					[660, 290, 720, 290],
					[720, 230, 720, 290],
					[720, 230, 760, 230],
					// THR, pin 6, on the capacitor.
					[760, 300, 760, 330],
					[660, 310, 760, 310],
					[760, 390, 760, 450],
					// TRIG, pin 2, round the bottom to the same capacitor.
					[540, 290, 515, 290],
					[515, 290, 515, 480],
					[515, 480, 820, 480],
					[820, 315, 820, 480],
					[760, 315, 820, 315],
					// CONT, pin 5, decoupled.
					[660, 330, 700, 330],
					[700, 330, 700, 350],
					[700, 410, 700, 430],
					// GND, pin 1.
					[480, 270, 540, 270],
					[480, 270, 480, 280],
					// RESET, pin 4, held high from the supply.
					[460, 330, 540, 330],
					[460, 150, 460, 330],
					[460, 150, 700, 150],
					// OUT, pin 3, through the resistor and the LED to ground.
					[400, 310, 540, 310],
					[310, 310, 340, 310],
					[250, 310, 250, 350]
				]
			)
	},

	{
		id: 'eeprom-display',
		name: 'EEPROM and a scanned display',
		description:
			'Four multiplexed digits. A 2-bit count selects the digit through a 74139 and addresses a 28C16. The EEPROM holds the segment patterns for 1 to 4: edit its contents in the inspector. Each digit is lit a quarter of the time.',
		stopTime: 20e-3,
		build: () => {
			const parts: Placed[] = [
				{
					kind: 'ic:28C16',
					name: 'U1',
					x: 500,
					y: 400,
					params: { contents: '; the segment patterns for 1, 2, 3 and 4\n06 5B 4F 66' }
				},
				{ kind: 'ic:74139', name: 'U2', x: 1000, y: 650 },
				{ kind: 'display7x4', name: 'DS1', x: 1000, y: 400, params: { colour: 'red' } },
				{ kind: 'clock', name: 'CLK2', x: 300, y: 350, params: { frequency: 1000 } },
				{ kind: 'clock', name: 'CLK1', x: 300, y: 470, params: { frequency: 2000 } },
				{ kind: 'supply', name: 'PWR1', x: 560, y: 280, params: { voltage: 5 } },
				{ kind: 'supply', name: 'PWR2', x: 1060, y: 570, params: { voltage: 5 } },
				{ kind: 'ground', name: 'GND1', x: 380, y: 300 },
				{ kind: 'ground', name: 'GND2', x: 440, y: 520 },
				{ kind: 'ground', name: 'GND3', x: 620, y: 320 },
				{ kind: 'ground', name: 'GND4', x: 870, y: 730 },
				{ kind: 'ground', name: 'GND5', x: 1160, y: 750 },
				// The spare half's outputs, on probes rather than on nothing.
				...[0, 1, 2, 3].map(
					(n): Placed => ({ kind: 'probe', name: `S${n}`, x: 1080, y: 660 + n * 20, rotation: 90 })
				)
			];
			const wires: Array<[number, number, number, number]> = [
				// A2 to A7 held low: only the bottom two address lines count.
				[420, 290, 440, 290],
				[420, 310, 440, 310],
				[420, 330, 440, 330],
				[420, 350, 440, 350],
				[420, 370, 440, 370],
				[420, 390, 440, 390],
				[420, 290, 420, 310],
				[420, 310, 420, 330],
				[420, 330, 420, 350],
				[420, 350, 420, 370],
				[420, 370, 420, 390],
				[380, 290, 420, 290],
				// A8 to A10, CE and OE low: selected and always driving.
				[560, 310, 600, 310],
				[560, 330, 600, 330],
				[560, 370, 600, 370],
				[560, 390, 600, 390],
				[560, 410, 600, 410],
				[600, 310, 600, 330],
				[600, 330, 600, 370],
				[600, 370, 600, 390],
				[600, 390, 600, 410],
				[600, 310, 620, 310],
				// WE high, so nothing is ever written.
				[560, 350, 580, 350],
				[580, 350, 580, 290],
				[580, 290, 560, 290],
				// The count: CLK1 is the low bit, CLK2 the high one, into the EEPROM's
				// address and the decoder's select alike.
				[330, 350, 340, 350],
				[340, 350, 340, 410],
				[340, 410, 440, 410],
				[330, 470, 350, 470],
				[350, 470, 350, 430],
				[350, 430, 440, 430],
				[350, 470, 350, 640],
				[350, 640, 860, 640],
				[860, 640, 860, 600],
				[860, 600, 940, 600],
				[340, 410, 340, 660],
				[340, 660, 850, 660],
				[850, 660, 850, 620],
				[850, 620, 940, 620],
				// I/O0 to I/O2 leave on the left and come round underneath.
				[440, 450, 400, 450],
				[400, 450, 400, 560],
				[400, 560, 670, 560],
				[440, 470, 390, 470],
				[390, 470, 390, 580],
				[390, 580, 670, 580],
				[440, 490, 380, 490],
				[380, 490, 380, 600],
				[380, 600, 670, 600],
				// I/O3 to I/O7 go straight across.
				[560, 430, 670, 430],
				[560, 450, 670, 450],
				[560, 470, 670, 470],
				[560, 490, 670, 490],
				[560, 510, 670, 510],
				// The decoder's other half, held off; its first half enabled.
				[1060, 600, 1080, 600],
				[1080, 600, 1080, 580],
				[1080, 580, 1060, 580],
				[1060, 620, 1160, 620],
				[1060, 640, 1160, 640],
				[1160, 620, 1160, 640],
				[1160, 640, 1160, 740],
				[940, 580, 870, 580],
				[870, 580, 870, 720],
				[940, 720, 870, 720],
				[1060, 660, 1080, 660],
				[1060, 680, 1080, 680],
				[1060, 700, 1080, 700],
				[1060, 720, 1080, 720],
				// Each of its outputs pulls one digit's common pin low.
				[940, 640, 910, 640],
				[910, 640, 910, 520],
				[910, 520, 940, 520],
				[940, 520, 940, 450],
				[940, 660, 900, 660],
				[900, 660, 900, 510],
				[900, 510, 980, 510],
				[980, 510, 980, 450],
				[940, 680, 890, 680],
				[890, 680, 890, 500],
				[890, 500, 1020, 500],
				[1020, 500, 1020, 450],
				[940, 700, 880, 700],
				[880, 700, 880, 490],
				[880, 490, 1060, 490],
				[1060, 490, 1060, 450]
			];
			// A resistor per segment line, I/O0 on segment a through I/O7 on the
			// point, each stepping across to its pin in a column of its own.
			const rows = [560, 580, 600, 510, 490, 470, 450, 430];
			for (let i = 0; i < SEGMENTS.length; i++) {
				const y = rows[i];
				const pin = 360 + i * 10;
				parts.push({
					kind: 'resistor',
					name: `R${i + 1}`,
					x: 700,
					y,
					params: { resistance: 330 }
				});
				if (y === pin) {
					wires.push([730, y, 900, y]);
				} else {
					const column = 750 + i * 10;
					wires.push([730, y, column, y], [column, y, column, pin], [column, pin, 900, pin]);
				}
			}
			return build(parts, wires);
		}
	},

	{
		id: 'atmega-blink',
		name: 'Microcontroller blink',
		description:
			'A bare ATmega328P. D13 blinks at 1 Hz. D12 lights while the D2 button is held; D2 uses the internal pull-up. Each D13 blink sends the next count digit on serial. The other button resets the chip.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ATmega328P',
						name: 'U1',
						x: 500,
						y: 300,
						params: { firmware: intelHex(BLINK_PROGRAM.flatMap(([words]) => words)), sketch: BLINK_SKETCH }
					},
					{ kind: 'supply', name: 'PWR1', x: 400, y: 270, params: { voltage: 5 } },
					{ kind: 'supply', name: 'PWR2', x: 660, y: 320, params: { voltage: 5 } },
					{ kind: 'ground', name: 'GND1', x: 400, y: 330 },
					{ kind: 'ground', name: 'GND2', x: 290, y: 260 },
					{ kind: 'ground', name: 'GND3', x: 620, y: 300 },
					{ kind: 'ground', name: 'GND4', x: 880, y: 370 },
					{ kind: 'ground', name: 'GND5', x: 880, y: 450 },
					{ kind: 'pushbutton', name: 'S1', x: 350, y: 170 },
					{ kind: 'pushbutton', name: 'S2', x: 350, y: 230 },
					{ kind: 'resistor', name: 'R1', x: 730, y: 350, params: { resistance: 330 } },
					{ kind: 'resistor', name: 'R2', x: 730, y: 430, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 820, y: 350, params: { colour: 'red' } },
					{ kind: 'led', name: 'D2', x: 820, y: 430, params: { colour: 'green' } },
					{ kind: 'probe', name: 'BUTTON', x: 410, y: 230 },
					{ kind: 'probe', name: 'D13', x: 690, y: 350 },
					{ kind: 'probe', name: 'D12', x: 620, y: 430 }
				],
				[
					// VCC and GND, pins 7 and 8; AVCC and AGND, pins 20 and 22, the same.
					[400, 280, 400, 290],
					[400, 290, 440, 290],
					[440, 310, 400, 310],
					[400, 310, 400, 320],
					[560, 290, 620, 290],
					[560, 330, 660, 330],
					// RESET, pin 1, and D2, pin 4, each to ground through a button.
					[380, 170, 440, 170],
					[380, 230, 410, 230],
					[410, 230, 440, 230],
					[320, 170, 290, 170],
					[290, 170, 290, 230],
					[320, 230, 290, 230],
					[290, 230, 290, 250],
					// D13, pin 19, through a resistor and an LED to ground.
					[560, 350, 690, 350],
					[690, 350, 700, 350],
					[760, 350, 790, 350],
					[850, 350, 880, 350],
					[880, 350, 880, 360],
					// D12, pin 18, the same, round below.
					[560, 370, 580, 370],
					[580, 370, 580, 430],
					[580, 430, 620, 430],
					[620, 430, 700, 430],
					[760, 430, 790, 430],
					[850, 430, 880, 430],
					[880, 430, 880, 440]
				]
			)
	},

	{
		id: 'pico-blink',
		name: 'Raspberry Pi Pico: blink',
		description:
			'A Raspberry Pi Pico blinks its own LED and one on GP15 once a second, and says blink on serial. C source: /examples/pico-blink.c',
		stopTime: 4,
		build: () =>
			build(
				[
					{ kind: 'ic:RaspberryPiPico', name: 'U1', x: 500, y: 320, params: { firmware: PICO_BLINK } },
					{ kind: 'resistor', name: 'R1', x: 790, y: 480, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 880, y: 480, params: { colour: 'red' } },
					{ kind: 'probe', name: 'GP15', x: 730, y: 480 }
				],
				[
					// GP15, pin 20, through a resistor and an LED to GND, pin 18.
					[690, 420, 690, 480],
					[690, 480, 730, 480],
					[730, 480, 760, 480],
					[820, 480, 850, 480],
					[910, 480, 940, 480],
					[940, 480, 940, 540],
					[940, 540, 650, 540],
					[650, 540, 650, 420]
				]
			)
	},

	{
		id: 'uno-blink',
		name: 'Arduino Uno blink',
		description:
			'The microcontroller blink program on an Uno board, on USB power. The L LED blinks on pin 13. The pin 12 LED lights while the pin 2 button is held. The other button resets the board.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 500,
						y: 400,
						params: { firmware: intelHex(BLINK_PROGRAM.flatMap(([words]) => words)), sketch: BLINK_SKETCH }
					},
					{ kind: 'resistor', name: 'R1', x: 450, y: 100, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 540, y: 100, params: { colour: 'red' } },
					{ kind: 'ground', name: 'GND1', x: 600, y: 110 },
					{ kind: 'pushbutton', name: 'S2', x: 670, y: 140 },
					{ kind: 'ground', name: 'GND2', x: 730, y: 150 },
					{ kind: 'pushbutton', name: 'S1', x: 470, y: 660 },
					{ kind: 'ground', name: 'GND3', x: 530, y: 670 },
					{ kind: 'probe', name: 'D13', x: 400, y: 170 },
					{ kind: 'probe', name: 'D12', x: 420, y: 150, rotation: 90 },
					{ kind: 'probe', name: 'BUTTON', x: 640, y: 160, rotation: 270 }
				],
				[
					// Pin 13 has the board's own LED, and a probe to watch it by.
					[400, 190, 400, 170],
					// Pin 12, up through a resistor and an LED to ground.
					[420, 190, 420, 100],
					[480, 100, 510, 100],
					[570, 100, 600, 100],
					// Pin 2, through a button to ground.
					[640, 190, 640, 140],
					[700, 140, 730, 140],
					// RESET, on the power header, through a button to ground.
					[440, 610, 440, 660],
					[500, 660, 530, 660]
				]
			)
	},

	{
		id: 'uno-led-matrix',
		name: 'Arduino Uno and an SPI LED matrix',
		description:
			'A MAX7219 8×8 matrix on the Uno SPI: DIN on 11 (MOSI), CLK on 13 (SCK), CS on 10. It shows a smiley and a heart, 0.5 s each. Probes are on the three SPI wires.',
		stopTime: 2,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 500,
						y: 400,
						params: { firmware: intelHex(MATRIX_PROGRAM.flatMap(([words]) => words)), sketch: MATRIX_SKETCH }
					},
					{ kind: 'max7219', name: 'MX1', x: 200, y: 0 },
					{ kind: 'supply', name: 'PWR1', x: 40, y: -30, params: { voltage: 5 } },
					{ kind: 'ground', name: 'GND1', x: 60, y: 0 },
					{ kind: 'probe', name: 'SCK', x: 400, y: 170, rotation: 270 },
					{ kind: 'probe', name: 'MOSI', x: 440, y: 140 },
					{ kind: 'probe', name: 'CS', x: 460, y: 170, rotation: 90 }
				],
				[
					// The module's own 5 V and ground.
					[120, -20, 40, -20],
					[120, -10, 60, -10],
					// Pin 13 (SCK) up, across and in to CLK.
					[400, 190, 400, 170],
					[400, 170, 400, 150],
					[400, 150, 100, 150],
					[100, 150, 100, 20],
					[100, 20, 120, 20],
					// Pin 10 to CS.
					[460, 190, 460, 170],
					[460, 170, 460, 90],
					[460, 90, 90, 90],
					[90, 90, 90, 10],
					[90, 10, 120, 10],
					// Pin 11 (MOSI) to DIN.
					[440, 190, 440, 170],
					[440, 170, 440, 140],
					[440, 140, 80, 140],
					[80, 140, 80, 0],
					[80, 0, 120, 0]
				]
			)
	},

	{
		id: 'uno-buzzer',
		name: 'Arduino Uno melody',
		description:
			'A piezo on pin 11 plays Twinkle, Twinkle, Little Star. Timer2 toggles the pin in hardware: C 523 Hz to A 880 Hz. Turn Sound on to hear it. A 4 s window at 1× is real time.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 500,
						y: 400,
						params: { firmware: intelHex(MELODY_PROGRAM.flatMap(([words]) => words)), sketch: MELODY_SKETCH }
					},
					{ kind: 'buzzer', name: 'BZ1', x: 450, y: 110 },
					{ kind: 'ground', name: 'GND1', x: 500, y: 150 },
					{ kind: 'probe', name: 'D11', x: 440, y: 170, rotation: 270 }
				],
				[
					// Pin 11 up to the buzzer's + leg, its other leg to ground.
					[440, 190, 440, 170],
					[440, 170, 440, 140],
					[460, 140, 500, 140]
				]
			)
	},

	{
		id: 'uno-servo-knob',
		name: 'Servo on a knob',
		description:
			'The Servo library Knob sketch. The Uno reads the potentiometer on A0 and sets the servo on pin 9: 0° at 0 V, 180° at 5 V. Pulses are 544–2400 µs every 20 ms. The servo starts at 90°.',
		stopTime: 2,
		build: () =>
			build(
				[
					{ kind: 'ic:ArduinoUno', name: 'U1', x: 500, y: 400, params: { firmware: intelHex(KNOB_PROGRAM.flatMap(([words]) => words)), sketch: KNOB_SKETCH } },
					{ kind: 'servo', name: 'SV1', x: 700, y: 80 },
					{ kind: 'potentiometer', name: 'RV1', x: 580, y: 700, params: { position: 0.25 } },
					{ kind: 'ground', name: 'GND1', x: 530, y: 710 },
					{ kind: 'probe', name: 'PIN9', x: 460, y: 130 }
				],
				[
					// Pin 9 to the servo's signal wire, with a probe on it to see the
					// pulses by, and the board's other GND to its ground wire.
					[480, 190, 480, 130],
					[480, 130, 480, 90],
					[480, 130, 460, 130],
					[480, 90, 640, 90],
					[380, 190, 380, 70],
					[380, 70, 640, 70],
					// The wiper to A0, the track across ground and 5V.
					[580, 610, 580, 670],
					[550, 700, 530, 700],
					[480, 610, 480, 760],
					[480, 760, 640, 760],
					[640, 760, 640, 700],
					[640, 700, 610, 700],
					// 5V on round to the servo's supply wire.
					[640, 760, 800, 760],
					[800, 760, 800, 30],
					[800, 30, 620, 30],
					[620, 30, 620, 80],
					[620, 80, 640, 80]
				]
			)
	},

	{
		id: 'uno-mux',
		name: 'Eight potentiometers through a 4051',
		description:
			'One analog pin reads eight potentiometers. D2, D3 and D4 of the Uno name a channel of the CD4051, and A0 reads the potentiometer that is on it. The serial monitor shows the eight readings on one line, about eight times a second.',
		stopTime: 0.5,
		build: () => {
			/** The multiplexer, its legs 60 to each side and 20 apart. */
			const CHIP_X = 620;
			const CHIP_Y = 400;
			const LEFT = CHIP_X - 60;
			const RIGHT = CHIP_X + 60;
			const leg = (fromTop: number) => CHIP_Y - 70 + fromTop * 20;
			/** The column of potentiometers, its ground rail and its 5 V rail. */
			const POT_X = 900;
			const row = (n: number) => 120 + 100 * n;
			const GROUND_RAIL = POT_X - 100;

			const named = (name: string, net: string, x: number, y: number, rotation: Rotation = 0): Placed => ({
				kind: 'label',
				name,
				x,
				y,
				rotation,
				params: { net }
			});
			const parts: Placed[] = [
				{ kind: 'ic:ArduinoUno', name: 'U1', x: 300, y: 800, params: { firmware: intelHex(MUX_PROGRAM.flatMap(([words]) => words)), sketch: MUX_SKETCH } },
				{ kind: 'ic:4051', name: 'U2', x: CHIP_X, y: CHIP_Y },
				{ kind: 'supply', name: 'PWR1', x: RIGHT + 20, y: leg(0) - 10, params: { voltage: 5 } },
				{ kind: 'supply', name: 'PWR2', x: POT_X + 50, y: 90, params: { voltage: 5 } },
				{ kind: 'ground', name: 'GND1', x: LEFT - 20, y: 500 },
				{ kind: 'ground', name: 'GND2', x: GROUND_RAIL, y: row(7) + 30 },
				{ kind: 'ground', name: 'GND3', x: 300, y: 1030 },
				named('NET1', 'MUX', LEFT - 20, leg(2), 180),
				named('NET2', 'MUX', 400, 1030)
			];
			const wires: Array<[number, number, number, number]> = [
				[RIGHT, leg(0), RIGHT + 20, leg(0)],
				// COM to A0, by name.
				[LEFT, leg(2), LEFT - 20, leg(2)],
				[380, 1010, 380, 1030],
				[380, 1030, 400, 1030],
				// The board's GND.
				[300, 1010, 300, 1020],
				// INH, VEE and VSS down to ground: always on, and no negative rail.
				...[5, 6, 7].flatMap((n): Array<[number, number, number, number]> => [
					[LEFT, leg(n), LEFT - 20, leg(n)],
					[LEFT - 20, leg(n), LEFT - 20, leg(n) + 20]
				]),
				// D2 to A, D3 to B and D4 to C, each in a column of its own.
				[440, 590, 440, 570],
				[440, 570, 720, 570],
				[720, 570, 720, leg(5)],
				[720, leg(5), RIGHT, leg(5)],
				[420, 590, 420, 555],
				[420, 555, 710, 555],
				[710, 555, 710, leg(6)],
				[710, leg(6), RIGHT, leg(6)],
				[400, 590, 400, 540],
				[400, 540, 700, 540],
				[700, 540, 700, leg(7)],
				[700, leg(7), RIGHT, leg(7)],
				// The rails, from their symbols down the column.
				[POT_X + 50, 100, POT_X + 50, row(0)],
				[GROUND_RAIL, row(7), GROUND_RAIL, row(7) + 20]
			];

			// Which leg of the chip each channel is on, and on which side.
			const channels: Array<[fromTop: number, side: number]> = [[4, RIGHT], [5, RIGHT], [6, RIGHT], [3, RIGHT], [0, LEFT], [4, LEFT], [1, LEFT], [3, LEFT]];
			for (const [n, [fromTop, side]] of channels.entries()) {
				const out = side === LEFT ? -20 : 20;
				const y = side === LEFT ? leg(fromTop) : leg(7 - fromTop);
				wires.push(
					[side, y, side + out, y],
					[POT_X - 30, row(n), GROUND_RAIL, row(n)],
					[POT_X + 30, row(n), POT_X + 50, row(n)],
					[POT_X, row(n) - 30, POT_X - 40, row(n) - 30]
				);
				if (n < 7) wires.push([GROUND_RAIL, row(n), GROUND_RAIL, row(n + 1)], [POT_X + 50, row(n), POT_X + 50, row(n + 1)]);
				parts.push(
					{ kind: 'potentiometer', name: `RV${n}`, x: POT_X, y: row(n), params: { position: (n + 1) / 10 } },
					named(`NET${3 + 2 * n}`, `CH${n}`, side + out, y, side === LEFT ? 180 : 0),
					named(`NET${4 + 2 * n}`, `CH${n}`, POT_X - 40, row(n) - 30, 180)
				);
			}

			return build(parts, wires);
		}
	},

	{
		id: 'seven-segment',
		name: 'Seven-segment digit',
		description:
			'A common-cathode digit with one switch and one resistor per segment. It shows 4 (b, c, f, g). One resistor on the common pin would make the digit dim as more segments light.',
		stopTime: 20e-6,
		build: () => {
			// b, c, f and g lit is a 4.
			const lit = new Set(['b', 'c', 'f', 'g']);
			/** Where the digit sits; its eight pins are 20 apart down the left of it. */
			const DIGIT_X = 900;
			const DIGIT_Y = 190;

			const parts: Placed[] = [
				{ kind: 'display7', name: 'DS1', x: DIGIT_X, y: DIGIT_Y, params: { colour: 'red' } },
				{ kind: 'ground', name: 'GND1', x: DIGIT_X, y: 340 }
			];
			const wires: Array<[number, number, number, number]> = [
				[DIGIT_X, DIGIT_Y + 62, DIGIT_X, 330]
			];

			for (const [i, segment] of SEGMENTS.entries()) {
				// The switches need room the digit's own pins do not, so each run steps
				// across in its own column on the way in. Crossing the others costs
				// nothing; landing on one would be another matter.
				const y = 100 + i * 60;
				const pin = DIGIT_Y + (i - 3.5) * 10;
				const column = 620 + i * 10;
				parts.push(
					{
						kind: 'toggle',
						name: segment.toUpperCase(),
						x: 120,
						y,
						params: { state: lit.has(segment) ? 'high' : 'low' }
					},
					// One per segment, and not shared.
					{ kind: 'resistor', name: `R${i + 1}`, x: 380, y, params: { resistance: 330 } }
				);
				wires.push(
					[150, y, 350, y],
					[410, y, column, y],
					[column, y, column, pin],
					[column, pin, DIGIT_X - 50, pin]
				);
			}

			return build(parts, wires);
		}
	},

	{
		id: 'uno-logic-level',
		name: 'Logic-level MOSFET',
		description:
			'Pin 13 gives 5 V to the gates of two MOSFETs. Each one switches a 12 V 55 W lamp. The IRLZ44N is logic level: its lamp comes fully on. The IRF520 is made for 10 V on its gate: at 5 V it passes about 2 A, its lamp stays dim, and most of the heat stays in the MOSFET.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 500,
						y: 400,
						params: { firmware: intelHex(BLINK_PROGRAM.flatMap(([words]) => words)), sketch: BLINK_SKETCH }
					},
					{ kind: 'supply', name: 'PWR1', x: 550, y: -80, params: { voltage: 12 } },
					{ kind: 'lamp', name: 'LP1', x: 550, y: -30, rotation: 90, params: { voltage: 12, power: 55 } },
					{ kind: 'nmos', name: 'M1', x: 540, y: 80, params: { part: 'IRF520', ...transistorPreset('nmos', 'IRF520') } },
					{ kind: 'ground', name: 'GND1', x: 550, y: 140 },
					{ kind: 'supply', name: 'PWR2', x: 730, y: -80, params: { voltage: 12 } },
					{ kind: 'lamp', name: 'LP2', x: 730, y: -30, rotation: 90, params: { voltage: 12, power: 55 } },
					{ kind: 'nmos', name: 'M2', x: 720, y: 80, params: { part: 'IRLZ44N', ...transistorPreset('nmos', 'IRLZ44N') } },
					{ kind: 'ground', name: 'GND2', x: 730, y: 140 },
					{ kind: 'probe', name: 'GATE', x: 400, y: 150 },
					{ kind: 'probe', name: 'IRF520', x: 600, y: 30 },
					{ kind: 'probe', name: 'IRLZ44N', x: 780, y: 30 }
				],
				[
					// Pin 13 to both gates.
					[400, 190, 400, 170],
					[400, 170, 400, 150],
					[400, 170, 490, 170],
					[490, 170, 660, 170],
					[490, 170, 490, 80],
					[490, 80, 510, 80],
					[660, 170, 660, 80],
					[660, 80, 690, 80],
					// Each lamp from 12 V down to a drain, and each source to ground.
					[550, -70, 550, -60],
					[550, 0, 550, 30],
					[550, 30, 550, 50],
					[550, 30, 600, 30],
					[550, 110, 550, 130],
					[730, -70, 730, -60],
					[730, 0, 730, 30],
					[730, 30, 730, 50],
					[730, 30, 780, 30],
					[730, 110, 730, 130]
				]
			)
	},

	{
		id: 'uno-count-digit',
		name: 'Uno counting on a digit',
		description:
			'An Uno counts 0 to 9 on a seven-segment digit through a 74HC595, one number every 0.5 s. The program shifts each pattern in on D8 and D12, then pulses D10 to latch it. Each segment has its own resistor. OE is low, SRCLR is high.',
		stopTime: 5.25,
		build: () => {
			/** The 595's legs: 20 apart, pin 1 at the top left, pin 16 at the top right. */
			const CHIP_X = 1000;
			const CHIP_Y = 400;
			const LEFT = CHIP_X - 60;
			const RIGHT = CHIP_X + 60;
			const leg = (fromTop: number) => CHIP_Y - 70 + fromTop * 20;
			/** The digit, whose eight segment pins are 10 apart down its left. */
			const DIGIT_X = 1450;
			const DIGIT_Y = 250;
			/** Where each segment's resistor sits, one row per output. */
			const RES_X = 1250;
			/** The Uno's top header: D12 at x 1120, D10 at 1160, D8 at 1200. */
			const HEADER = 620;

			const parts: Placed[] = [
				{
					kind: 'ic:ArduinoUno',
					name: 'U1',
					x: 1200,
					y: 830,
					params: { firmware: intelHex(COUNT_PROGRAM.flatMap(([words]) => words)), sketch: COUNT_SKETCH }
				},
				{ kind: 'ic:74595', name: 'U2', x: CHIP_X, y: CHIP_Y },
				{ kind: 'display7', name: 'DS1', x: DIGIT_X, y: DIGIT_Y, params: { colour: 'red' } },
				{ kind: 'supply', name: 'PWR1', x: RIGHT + 20, y: leg(0) - 10, params: { voltage: 5 } },
				{ kind: 'supply', name: 'PWR2', x: RIGHT + 40, y: 540, params: { voltage: 5 } },
				{ kind: 'ground', name: 'GND1', x: LEFT - 20, y: leg(7) + 10 },
				{ kind: 'ground', name: 'GND2', x: 1180, y: 510 },
				{ kind: 'ground', name: 'GND3', x: DIGIT_X, y: 340 }
			];
			const wires: Array<[number, number, number, number]> = [
				// VCC, pin 16, and GND, pin 8.
				[RIGHT, leg(0), RIGHT + 20, leg(0)],
				[LEFT, leg(7), LEFT - 20, leg(7)],
				// SER, pin 14, from D8.
				[1200, HEADER, 1200, leg(2)],
				[1200, leg(2), RIGHT, leg(2)],
				// OE, pin 13, is active low: held down, the outputs drive.
				[RIGHT, leg(3), 1180, leg(3)],
				[1180, leg(3), 1180, 500],
				// RCLK, pin 12, from D10, and SRCLK, pin 11, from D12.
				[1160, HEADER, 1160, leg(4)],
				[1160, leg(4), RIGHT, leg(4)],
				[1120, HEADER, 1120, leg(5)],
				[1120, leg(5), RIGHT, leg(5)],
				// SRCLR, pin 10, is active low too: held up, nothing clears the register.
				[RIGHT, leg(6), RIGHT + 20, leg(6)],
				[RIGHT + 20, leg(6), RIGHT + 20, 550],
				[RIGHT + 20, 550, RIGHT + 40, 550],
				// The digit's common pin is its cathode, so a high output lights a bar.
				[DIGIT_X, DIGIT_Y + 62, DIGIT_X, 330]
			];

			// QA is pin 15, on the right beside SER; QB to QH are pins 1 to 7 down the
			// left, so each of those goes out in a column of its own and over the top
			// of the chip, the highest leg innermost so that none of them cross.
			const rowOf = (k: number) => (k === 0 ? leg(1) : 290 - 20 * k);
			for (const k of SEGMENTS.keys()) {
				const row = rowOf(k);
				if (k === 0) {
					wires.push([RIGHT, row, RES_X - 30, row]);
				} else {
					const column = LEFT - 10 - 10 * k;
					const y = leg(k - 1);
					wires.push([LEFT, y, column, y], [column, y, column, row], [column, row, RES_X - 30, row]);
				}
				parts.push({
					kind: 'resistor',
					name: `R${k + 1}`,
					x: RES_X,
					y: row,
					params: { resistance: 330 }
				});
				// Then across to the digit's pin for that segment, in a column each.
				const pin = DIGIT_Y + (k - 3.5) * 10;
				const column = 1300 + 10 * k;
				wires.push(
					[RES_X + 30, row, column, row],
					[column, row, column, pin],
					[column, pin, DIGIT_X - 50, pin]
				);
			}

			return build(parts, wires);
		}
	},

	{
		id: 'd-latch',
		name: 'D latch, level-triggered',
		description:
			'A D latch from four NAND gates. While Enable is high, Q follows D. When Enable goes low, Q holds the last value of D.',
		stopTime: 20e-6,
		build: () =>
			build(
				[
					{ kind: 'toggle', name: 'D', x: 100, y: 120, params: { state: 'high' } },
					{ kind: 'toggle', name: 'EN', x: 100, y: 400, params: { state: 'high' } },
					// The input pair. With Enable low both of these sit high, which is the
					// combination the cross-coupled pair reads as "hold whatever you have".
					{ kind: 'nand', name: 'U1', x: 350, y: 170 },
					{ kind: 'nand', name: 'U2', x: 350, y: 310 },
					// And the pair that remembers.
					{ kind: 'nand', name: 'Q', x: 600, y: 150 },
					{ kind: 'nand', name: 'QN', x: 600, y: 330 },
					// The lamps hang off buffers rather than off the loop itself. A gate
					// output feeding a lamp is 8 mA out of something built to drive other
					// gates, and here it is worse than untidy: an LED on a net that is also
					// an input of the loop leaves the pair unable to settle at all.
					{ kind: 'buffer', name: 'B1', x: 760, y: 150 },
					{ kind: 'buffer', name: 'B2', x: 760, y: 330 },
					{ kind: 'resistor', name: 'R1', x: 900, y: 150, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 1000, y: 150, params: { colour: 'green' } },
					{ kind: 'resistor', name: 'R2', x: 900, y: 330, params: { resistance: 330 } },
					{ kind: 'led', name: 'D2', x: 1000, y: 330, params: { colour: 'red' } },
					{ kind: 'ground', name: 'GND1', x: 1070, y: 400 }
				],
				[
					// D reaches the first gate only.
					[130, 120, 200, 120],
					[200, 120, 200, 160],
					[200, 160, 320, 160],
					// Enable reaches both, which is what makes it the gate on the whole
					// thing rather than an input like any other.
					[130, 400, 230, 400],
					[230, 180, 230, 400],
					[230, 180, 320, 180],
					[230, 320, 320, 320],
					[380, 170, 420, 170],
					[420, 170, 420, 270],
					[420, 270, 300, 270],
					[300, 270, 300, 300],
					[300, 300, 320, 300],
					[420, 140, 570, 140],
					[420, 140, 420, 170],
					[380, 310, 450, 310],
					[450, 310, 450, 320],
					[450, 320, 570, 320],
					// The cross-coupling: each output is an input of the other, and that is
					// the entire mechanism.
					[630, 150, 680, 150],
					[680, 150, 680, 220],
					[500, 220, 680, 220],
					[500, 220, 500, 340],
					[500, 340, 570, 340],
					[630, 330, 710, 330],
					[710, 260, 710, 330],
					[540, 260, 710, 260],
					[540, 160, 540, 260],
					[540, 160, 570, 160],
					// Out through the buffers to the lamps.
					[680, 150, 730, 150],
					[790, 150, 870, 150],
					[930, 150, 970, 150],
					[1030, 150, 1070, 150],
					[710, 330, 730, 330],
					[790, 330, 870, 330],
					[930, 330, 970, 330],
					[1030, 330, 1070, 330],
					[1070, 150, 1070, 390]
				]
			)
	},

	{
		id: 'master-slave',
		name: 'D flip-flop, edge-triggered',
		description:
			'Two D latches on opposite clock phases. The first follows D while the clock is low. On the rising edge the second copies it. D never passes straight to the output.',
		stopTime: 20e-6,
		build: () => {
			// Both latches sit at the same height, so the cascade is one straight wire
			// and the two enable rails stay clear of everything else.
			const Y = 120;
			const MASTER = 360;
			const SLAVE = 1060;
			/** Where each latch takes its enable from, to the left of its own gates. */
			const MASTER_EN = 320;
			const SLAVE_EN = 1020;
			// The clock sits just under the latches, whose lowest wire is at Y + 220,
			// and its run to the slave just under that. Both were three hundred
			// units further down, a loop under nothing that made the drawing open
			// half empty.
			const CLOCK_Y = Y + 280;
			const RETURN_Y = CLOCK_Y + 40;

			const parts: Placed[] = [
				{ kind: 'toggle', name: 'D', x: 100, y: 120, params: { state: 'high' } },
				{ kind: 'clock', name: 'CLK1', x: 100, y: CLOCK_Y, params: { frequency: 1e6, duty: 0.5 } },
				// The master listens while the clock is low and the slave while it is
				// high. One inverter is the entire difference between this and two
				// latches wired in series, which would just be transparent twice over.
				{ kind: 'not', name: 'INV', x: 260, y: CLOCK_Y },
				{ kind: 'buffer', name: 'B1', x: 1740, y: Y + 30 },
				{ kind: 'buffer', name: 'B2', x: 1740, y: Y + 210 },
				{ kind: 'resistor', name: 'R1', x: 1880, y: Y + 30, params: { resistance: 330 } },
				{ kind: 'led', name: 'D1', x: 1980, y: Y + 30, params: { colour: 'green' } },
				{ kind: 'resistor', name: 'R2', x: 1880, y: Y + 210, params: { resistance: 330 } },
				{ kind: 'led', name: 'D2', x: 1980, y: Y + 210, params: { colour: 'red' } },
				{ kind: 'ground', name: 'GND1', x: 2050, y: Y + 300 }
			];
			const wires: Array<[number, number, number, number]> = [];

			/**
			 * One four-NAND latch, the same drawing as the level-triggered example.
			 *
			 * Returns the points its d input is reached at and its two outputs leave
			 * from, because the second latch is wired to the first.
			 */
			const latch = (tag: string, x: number, enable: number) => {
				parts.push(
					{ kind: 'nand', name: `${tag}1`, x: x + 250, y: Y + 50 },
					{ kind: 'nand', name: `${tag}2`, x: x + 250, y: Y + 190 },
					{ kind: 'nand', name: `${tag}Q`, x: x + 500, y: Y + 30 },
					{ kind: 'nand', name: `${tag}N`, x: x + 500, y: Y + 210 }
				);
				wires.push(
					// Enable to both input gates, which is what makes it the gate on the
					// whole latch rather than an input like any other.
					[enable, Y + 60, x + 220, Y + 60],
					[enable, Y + 200, x + 220, Y + 200],
					// The first gate feeds the second as well as the pair, so an enable of
					// low leaves both of them high and the pair holds what it has.
					[x + 280, Y + 50, x + 320, Y + 50],
					[x + 320, Y + 50, x + 320, Y + 150],
					[x + 200, Y + 150, x + 320, Y + 150],
					[x + 200, Y + 150, x + 200, Y + 180],
					[x + 200, Y + 180, x + 220, Y + 180],
					[x + 320, Y + 20, x + 320, Y + 50],
					[x + 320, Y + 20, x + 470, Y + 20],
					[x + 280, Y + 190, x + 350, Y + 190],
					[x + 350, Y + 190, x + 350, Y + 200],
					[x + 350, Y + 200, x + 470, Y + 200],
					// Cross-coupled, which is the part that remembers.
					[x + 530, Y + 30, x + 580, Y + 30],
					[x + 580, Y + 30, x + 580, Y + 100],
					[x + 400, Y + 100, x + 580, Y + 100],
					[x + 400, Y + 100, x + 400, Y + 220],
					[x + 400, Y + 220, x + 470, Y + 220],
					[x + 530, Y + 210, x + 610, Y + 210],
					[x + 610, Y + 140, x + 610, Y + 210],
					[x + 440, Y + 140, x + 610, Y + 140],
					[x + 440, Y + 40, x + 440, Y + 140],
					[x + 440, Y + 40, x + 470, Y + 40]
				);
				return { d: x + 220, q: x + 580, qn: x + 610 };
			};

			const master = latch('M', MASTER, MASTER_EN);
			const slave = latch('S', SLAVE, SLAVE_EN);

			wires.push(
				// D into the master, above the enable rail rather than across it.
				[130, 120, 200, 120],
				[200, 120, 200, Y + 40],
				[200, Y + 40, master.d, Y + 40],
				// The clock into the inverter, and on to the slave's rail the long way
				// round, under everything.
				[130, CLOCK_Y, 230, CLOCK_Y],
				[180, CLOCK_Y, 180, RETURN_Y],
				[180, RETURN_Y, SLAVE_EN, RETURN_Y],
				[SLAVE_EN, Y + 60, SLAVE_EN, RETURN_Y],
				// The inverted clock up to the master's rail.
				[290, CLOCK_Y, MASTER_EN, CLOCK_Y],
				[MASTER_EN, Y + 60, MASTER_EN, CLOCK_Y],
				// The cascade: the master's q is the slave's d, on one straight line.
				[master.q, Y + 30, 980, Y + 30],
				[980, Y + 30, 980, Y + 40],
				[980, Y + 40, slave.d, Y + 40],
				// And the slave's outputs are the flip-flop's, out through the buffers.
				[slave.q, Y + 30, 1710, Y + 30],
				[slave.qn, Y + 210, 1710, Y + 210],
				[1770, Y + 30, 1850, Y + 30],
				[1910, Y + 30, 1950, Y + 30],
				[2010, Y + 30, 2050, Y + 30],
				[1770, Y + 210, 1850, Y + 210],
				[1910, Y + 210, 1950, Y + 210],
				[2010, Y + 210, 2050, Y + 210],
				[2050, Y + 30, 2050, Y + 290]
			);

			return build(parts, wires);
		}
	},

	{
		id: 'flip-flop',
		name: 'D flip-flop',
		description:
			'Q changes only on the rising clock edge. Flip D during a run: nothing happens until the next edge. The two lamps show Q and Q̅.',
		stopTime: 20e-6,
		build: () =>
			build(
				[
					{ kind: 'toggle', name: 'IN', x: 100, y: 120, params: { state: 'high' } },
					{ kind: 'clock', name: 'CLK1', x: 100, y: 220, params: { frequency: 1e6, duty: 0.5 } },
					{ kind: 'dff', name: 'FF1', x: 330, y: 200 },
					{ kind: 'resistor', name: 'R1', x: 470, y: 120, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 570, y: 120, params: { colour: 'green' } },
					{ kind: 'resistor', name: 'R2', x: 470, y: 280, params: { resistance: 330 } },
					{ kind: 'led', name: 'D2', x: 570, y: 280, params: { colour: 'red' } },
					{ kind: 'ground', name: 'GND1', x: 640, y: 350 }
				],
				[
					// The level waiting at d, and the clock that decides when it is taken.
					[130, 120, 180, 120],
					[180, 120, 180, 180],
					[180, 180, 300, 180],
					[130, 220, 300, 220],
					// q up and qn down, far enough apart that their readings do not sit on
					// each other.
					[360, 180, 420, 180],
					[420, 120, 420, 180],
					[420, 120, 440, 120],
					[500, 120, 540, 120],
					[600, 120, 640, 120],
					[360, 220, 420, 220],
					[420, 220, 420, 280],
					[420, 280, 440, 280],
					[500, 280, 540, 280],
					[600, 280, 640, 280],
					[640, 120, 640, 340]
				]
			)
	},

	{
		id: 'divider',
		name: 'Clock divider',
		description:
			'A toggle flip-flop halves a clock. Digital only: it runs on the event queue, with no matrix.',
		stopTime: 20e-6,
		build: () =>
			build(
				[
					{ kind: 'clock', name: 'CLK1', x: 120, y: 220, params: { frequency: 1e6, duty: 0.5 } },
					{ kind: 'dff', name: 'FF1', x: 300, y: 200 }
				],
				[
					// Clock into the flip-flop.
					[150, 220, 270, 220],
					// qn wrapped back around to d, which is what makes it toggle.
					[330, 220, 380, 220],
					[380, 140, 380, 220],
					[240, 140, 380, 140],
					[240, 140, 240, 180],
					[240, 180, 270, 180]
				]
			)
	},

	{
		id: 'ripple-counter',
		name: '4-bit ripple counter',
		description:
			'Four toggle flip-flops, each clocked by the previous one, count 0 to 15 on the lamps. The count ripples: higher bits change a few gate delays later.',
		stopTime: 40e-6,
		build: () => {
			// Bit 0 on top, halving the clock; each one below halves again.
			const PITCH = 190;
			const parts: Placed[] = [
				{ kind: 'clock', name: 'CLK1', x: 100, y: 160, params: { frequency: 1e6, duty: 0.5 } },
				{ kind: 'ground', name: 'GND1', x: 900, y: 760 }
			];
			const wires: Array<[number, number, number, number]> = [
				// The clock, into the first stage only.
				[130, 160, 270, 160],
				// One return rail for all four lamps.
				[900, 120, 900, 750]
			];

			for (let k = 0; k < 4; k++) {
				const y = 140 + k * PITCH;
				parts.push(
					{ kind: 'dff', name: `FF${k}`, x: 300, y },
					{ kind: 'resistor', name: `R${k}`, x: 730, y: y - 20, params: { resistance: 330 } },
					{ kind: 'led', name: `D${k}`, x: 830, y: y - 20, params: { colour: 'red' } }
				);
				wires.push(
					// qn back around to d, which is what makes a D flip-flop toggle: it is
					// told to become whatever it is not.
					[330, y + 20, 380, y + 20],
					[380, y + 20, 380, y + 80],
					[250, y + 80, 380, y + 80],
					[250, y - 20, 250, y + 80],
					[250, y - 20, 270, y - 20],
					// q out to its lamp, clear of the rail carrying qn back.
					[330, y - 20, 700, y - 20],
					[760, y - 20, 800, y - 20],
					[860, y - 20, 900, y - 20]
				);
				if (k < 3) {
					// And qn on down to clock the next stage. Taken from qn rather than q
					// so the stage above ticks as this one falls, which is what counts up
					// rather than down.
					wires.push(
						[380, y + 80, 380, y + 130],
						[210, y + 130, 380, y + 130],
						[210, y + 130, 210, y + PITCH + 20],
						[210, y + PITCH + 20, 270, y + PITCH + 20]
					);
				}
			}

			return build(parts, wires);
		}
	},

	{
		id: 'switch-bounce',
		name: 'Switch and contact bounce',
		description:
			'A switch closes at 2 ms into an RC load. The contacts bounce for 1 ms. The 100 kΩ gives the capacitor a path to ground.',
		stopTime: 10e-3,
		build: () =>
			build(
				[
					{ kind: 'supply', name: 'PWR1', x: 200, y: 100, params: { voltage: 5 } },
					{
						kind: 'switch',
						name: 'S1',
						x: 200,
						y: 170,
						rotation: 90,
						params: { action: 'toggle', start: 'open', at: 2e-3, bounce: 1e-3 }
					},
					{ kind: 'resistor', name: 'R1', x: 200, y: 260, rotation: 90, params: { resistance: 1000 } },
					{
						kind: 'resistor',
						name: 'R2',
						x: 200,
						y: 350,
						rotation: 90,
						params: { resistance: 100000 }
					},
					{ kind: 'capacitor', name: 'C1', x: 320, y: 350, rotation: 90, params: { capacitance: 1e-6 } },
					{ kind: 'probe', name: 'P1', x: 400, y: 290, params: { label: 'out' } },
					{ kind: 'ground', name: 'GND1', x: 200, y: 440 }
				],
				[
					[200, 110, 200, 140],
					[200, 200, 200, 230],
					[200, 290, 200, 320],
					[200, 290, 320, 290],
					[320, 290, 320, 320],
					[320, 290, 400, 290],
					[200, 380, 200, 430],
					[200, 410, 320, 410],
					[320, 380, 320, 410]
				]
			)
	},

	{
		id: 'half-adder',
		name: 'Half adder',
		description:
			'XOR gives the sum, AND gives the carry. No carry input. Both switches start high: sum 0, carry 1. Click a switch to flip it.',
		stopTime: 20e-6,
		build: () =>
			build(
				[
					// Logic toggles, not switches. A switch is a contact: it joins a net to
					// something or leaves it joined to nothing, and nothing is not a logic
					// level, so feeding a gate from one needs a resistor holding the input
					// down while the contact is open. These drive the net in both positions.
					{ kind: 'toggle', name: 'A', x: 100, y: 140, params: { state: 'high' } },
					{ kind: 'toggle', name: 'B', x: 100, y: 300, params: { state: 'high' } },
					{ kind: 'xor', name: 'SUM', x: 330, y: 150 },
					{ kind: 'and', name: 'CARRY', x: 330, y: 250 },
					// Each answer ends on a lamp. A gate output has to drive something —
					// a wire trailing off into space is not a load, and the compiler says so
					// — and a lit LED is the reading, without going to the scope for it.
					{ kind: 'resistor', name: 'R1', x: 470, y: 150, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 570, y: 150, params: { colour: 'red' } },
					{ kind: 'resistor', name: 'R2', x: 470, y: 250, params: { resistance: 330 } },
					{ kind: 'led', name: 'D2', x: 570, y: 250, params: { colour: 'green' } },
					{ kind: 'ground', name: 'GND1', x: 640, y: 320 }
				],
				[
					// A down its own rail, tapped at both gates.
					[130, 140, 170, 140],
					[170, 140, 170, 240],
					[170, 140, 300, 140],
					[170, 240, 300, 240],
					// B likewise, one rail further right. Where the two cross, nothing
					// happens: wires only join where one of them has a corner on the other.
					[130, 300, 200, 300],
					[200, 160, 200, 300],
					[200, 160, 300, 160],
					[200, 260, 300, 260],
					// Sum, then carry, each through its own resistor and lamp.
					[360, 150, 440, 150],
					[500, 150, 540, 150],
					[600, 150, 640, 150],
					[360, 250, 440, 250],
					[500, 250, 540, 250],
					[600, 250, 640, 250],
					// One return rail down to the single ground symbol.
					[640, 150, 640, 310]
				]
			)
	},

	{
		id: 'full-adder',
		name: 'Full adder',
		description:
			'Sum is the 3-input XOR (parity). Carry is the majority. All three switches start high: sum 1, carry 1. Click a switch to try the other combinations.',
		stopTime: 20e-6,
		build: () =>
			build(
				[
					// A, B and the carry in, each one set by hand. Logic toggles rather than
					// switches: a switch is a contact, and an open contact leaves a gate input
					// on nothing at all, which is not a logic level and needs a resistor to
					// hold it. These drive the net in both positions.
					{ kind: 'toggle', name: 'A', x: 100, y: 100, params: { state: 'high' } },
					{ kind: 'toggle', name: 'B', x: 100, y: 180, params: { state: 'high' } },
					{ kind: 'toggle', name: 'CIN', x: 100, y: 260, params: { state: 'high' } },
					// Sum. Parity of three, which is one decision and one delay.
					{ kind: 'xor', name: 'U1', x: 330, y: 120, params: { inputs: 3 } },
					// Carry out: any two of the three.
					{ kind: 'and', name: 'U2', x: 330, y: 220 },
					{ kind: 'and', name: 'U3', x: 330, y: 290 },
					{ kind: 'and', name: 'U4', x: 330, y: 360 },
					{ kind: 'or', name: 'U5', x: 470, y: 290, params: { inputs: 3 } },
					// Sum and carry each end on a lamp. A gate output has to drive something:
					// a wire trailing off into space is not a load, and the compiler says so.
					{ kind: 'resistor', name: 'R1', x: 560, y: 120, params: { resistance: 330 } },
					{ kind: 'led', name: 'D1', x: 660, y: 120, params: { colour: 'red' } },
					{ kind: 'resistor', name: 'R2', x: 560, y: 290, params: { resistance: 330 } },
					{ kind: 'led', name: 'D2', x: 660, y: 290, params: { colour: 'green' } },
					{ kind: 'ground', name: 'GND1', x: 730, y: 360 }
				],
				[
					// Three vertical rails down the left, tapped where each gate needs
					// them, and each one stopping at its last tap. Crossing one costs
					// nothing: two wires only join where one of them has a corner on the
					// other.
					[130, 100, 170, 100],
					[170, 100, 170, 350],
					[130, 180, 190, 180],
					[190, 120, 190, 280],
					[130, 260, 210, 260],
					[210, 140, 210, 370],
					// A
					[170, 100, 300, 100],
					[170, 210, 300, 210],
					[170, 350, 300, 350],
					// B
					[190, 120, 300, 120],
					[190, 230, 300, 230],
					[190, 280, 300, 280],
					// Cin
					[210, 140, 300, 140],
					[210, 300, 300, 300],
					[210, 370, 300, 370],
					// The three partial carries into the OR.
					[360, 220, 400, 220],
					[400, 220, 400, 270],
					[400, 270, 440, 270],
					[360, 290, 440, 290],
					[360, 360, 410, 360],
					[410, 310, 410, 360],
					[410, 310, 440, 310],
					// Sum and carry, each through its own resistor and lamp.
					[360, 120, 530, 120],
					[590, 120, 630, 120],
					[690, 120, 730, 120],
					[500, 290, 530, 290],
					[590, 290, 630, 290],
					[690, 290, 730, 290],
					// One return rail down to the single ground symbol.
					[730, 120, 730, 350]
				]
			)
	},

	{
		id: 'adder-4bit',
		name: '4-bit adder',
		description:
			'Four adder columns with ripple carry. Column 0 is a half adder; the others are full adders built from propagate and generate. A = 7 and B = 3: the carry ripples through three stages.',
		stopTime: 20e-6,
		build: () => {
			// Bit 0 on top, so the carry runs downwards and every stage looks the same.
			const a = ['high', 'high', 'high', 'low'];
			const b = ['high', 'high', 'low', 'low'];
			/** Vertical distance between one bit and the next. */
			const PITCH = 190;

			const parts: Placed[] = [];
			const wires: Array<[number, number, number, number]> = [];

			/**
			 * One bit of the answer, on a lamp.
			 *
			 * A gate output has to drive something. A wire trailing off into space is
			 * not a load — the compiler says so, and rightly — and five lit or unlit
			 * lamps are the answer read straight off the drawing.
			 */
			const lamp = (bit: number, from: number, y: number) => {
				parts.push(
					{ kind: 'resistor', name: `R${bit}`, x: 730, y, params: { resistance: 330 } },
					{
						kind: 'led',
						name: `D${bit}`,
						x: 830,
						y,
						// The carry out is the fifth bit and a different kind of answer, so it
						// gets a different colour.
						params: { colour: bit === 4 ? 'green' : 'red' }
					}
				);
				wires.push([from, y, 700, y], [760, y, 800, y], [860, y, 900, y]);
			};

			for (let k = 0; k < 4; k++) {
				const y = 120 + k * PITCH;
				parts.push(
					{ kind: 'toggle', name: `A${k}`, x: 100, y: y - 10, params: { state: a[k] } },
					{ kind: 'toggle', name: `B${k}`, x: 100, y: y + 90, params: { state: b[k] } },
					// Propagate and generate: what this column knows on its own, before
					// anything arrives from the one above it.
					{ kind: 'xor', name: `P${k}`, x: 300, y },
					{ kind: 'and', name: `G${k}`, x: 300, y: y + 70 }
				);
				wires.push(
					// A down its own rail, tapped at both gates.
					[130, y - 10, 170, y - 10],
					[170, y - 10, 170, y + 60],
					[170, y - 10, 270, y - 10],
					[170, y + 60, 270, y + 60],
					// B likewise, one rail further right.
					[130, y + 90, 200, y + 90],
					[200, y + 10, 200, y + 90],
					[200, y + 10, 270, y + 10],
					[200, y + 80, 270, y + 80]
				);

				if (k === 0) {
					// Nothing carries into the first column, so P0 is already the sum and G0
					// is already the carry. That is a half adder, and this is the only column
					// where one is enough.
					lamp(0, 330, y);
					wires.push([330, y + 70, 395, y + 70], [395, y + 70, 395, y + PITCH - 10]);
					continue;
				}

				parts.push(
					{ kind: 'xor', name: `S${k}`, x: 450, y: y - 20 },
					{ kind: 'and', name: `PC${k}`, x: 450, y: y + 40 },
					{ kind: 'or', name: `CO${k}`, x: 600, y: y + 50 }
				);
				wires.push(
					// P reaches over the carry rail to the sum and under it to the AND, so
					// the two rails run side by side without ever crossing.
					[330, y, 370, y],
					[370, y - 30, 370, y + 50],
					[370, y - 30, 420, y - 30],
					[370, y + 50, 420, y + 50],
					// The carry that arrived from the bit above.
					[395, y - 10, 395, y + 30],
					[395, y - 10, 420, y - 10],
					[395, y + 30, 420, y + 30],
					// Carry out: either this column generated one, or it propagated the one
					// it was given.
					[480, y + 40, 570, y + 40],
					[330, y + 70, 540, y + 70],
					[540, y + 60, 540, y + 70],
					[540, y + 60, 570, y + 60]
				);
				// Every sum bit ends on the same column, so the answer reads down the
				// right-hand edge in the order it is written.
				lamp(k, 480, y - 20);

				if (k < 3) {
					// Down the right and back to the next bit's carry rail.
					wires.push(
						[630, y + 50, 660, y + 50],
						[660, y + 50, 660, y + 130],
						[395, y + 130, 660, y + 130],
						[395, y + 130, 395, y + PITCH - 10]
					);
				} else {
					// The carry out of the last column is the fifth bit of the answer,
					// dropped clear of the sum above it so the two readings do not overlap.
					wires.push([630, y + 50, 660, y + 50], [660, y + 50, 660, y + 120]);
					lamp(4, 660, y + 120);
				}
			}

			// One return rail for all five lamps, and one ground symbol on it.
			parts.push({ kind: 'ground', name: 'GND1', x: 900, y: 860 });
			wires.push([900, 120, 900, 850]);

			return build(parts, wires);
		}
	},

	{
		id: 'voltage-divider',
		name: 'Voltage divider',
		description:
			'12 V across 2 kΩ and 1 kΩ gives 4 V at the middle.',
		stopTime: 1e-3,
		build: () =>
			build(
				[
					{ kind: 'vsource', name: 'V1', x: 100, y: 200, params: { waveform: 'dc', value: 12 } },
					{ kind: 'resistor', name: 'R1', x: 250, y: 170, params: { resistance: 2000 } },
					{
						kind: 'resistor',
						name: 'R2',
						x: 350,
						y: 230,
						rotation: 90,
						params: { resistance: 1000 }
					},
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 220, 170],
					[280, 170, 350, 170],
					[350, 170, 350, 200],
					[350, 260, 350, 290],
					[100, 290, 350, 290],
					[100, 230, 100, 290]
				]
			)
	},

	{
		id: 'rc-highpass',
		name: 'RC high-pass',
		description:
			'A series capacitor blocks DC. The output jumps on each edge and decays with time constant RC.',
		stopTime: 5e-3,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'pulse', value: 5, offset: 0, frequency: 500, duty: 0.5 }
					},
					{ kind: 'capacitor', name: 'C1', x: 250, y: 170, params: { capacitance: 1e-6 } },
					{
						kind: 'resistor',
						name: 'R1',
						x: 350,
						y: 230,
						rotation: 90,
						params: { resistance: 1000 }
					},
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 220, 170],
					[280, 170, 350, 170],
					[350, 170, 350, 200],
					[350, 260, 350, 290],
					[100, 290, 350, 290],
					[100, 230, 100, 290]
				]
			)
	},

	{
		id: 'rl-step',
		name: 'RL step',
		description:
			'Inductor current rises to V/R with time constant L/R: 100 µs, against a 250 µs half-period.',
		stopTime: 1e-3,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'pulse', value: 5, offset: 0, frequency: 2000, duty: 0.5 }
					},
					{ kind: 'resistor', name: 'R1', x: 250, y: 170, params: { resistance: 100 } },
					{
						kind: 'inductor',
						name: 'L1',
						x: 350,
						y: 230,
						rotation: 90,
						params: { inductance: 10e-3 }
					},
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 220, 170],
					[280, 170, 350, 170],
					[350, 170, 350, 200],
					[350, 260, 350, 290],
					[100, 290, 350, 290],
					[100, 230, 100, 290]
				]
			)
	},

	{
		id: 'diode-clipper',
		name: 'Diode clipper',
		description:
			'Two anti-parallel diodes across the output clip a 5 V sine at about ±0.7 V.',
		stopTime: 3e-3,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'sine', value: 5, offset: 0, frequency: 1000 }
					},
					{ kind: 'resistor', name: 'R1', x: 250, y: 170, params: { resistance: 1000 } },
					{ kind: 'diode', name: 'D1', x: 350, y: 230, rotation: 90 },
					// Turned the other way, so the pair covers both halves of the swing.
					{ kind: 'diode', name: 'D2', x: 430, y: 230, rotation: 270 },
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 220, 170],
					[280, 170, 350, 170],
					[350, 170, 430, 170],
					[350, 170, 350, 200],
					[430, 170, 430, 200],
					[350, 260, 350, 290],
					[430, 260, 430, 290],
					[100, 290, 430, 290],
					[100, 230, 100, 290]
				]
			)
	},

	{
		id: 'diode-iv',
		name: 'Diode I-V curve',
		description:
			'DC sweep: V1 from 0 to 1.2 V in 10 mV steps. The lower plot is the D1 current. It rises exponentially above about 0.5 V, then the 10 Ω of R1 makes it linear. The upper plot, VD, stays near 0.7 V.',
		stopTime: 1e-3,
		analysis: 'dc',
		dcSweep: { source: 'V1', start: 0, stop: 1.2, step: 0.01, currents: ['D1'] },
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'dc', value: 1 }
					},
					{ kind: 'resistor', name: 'R1', x: 250, y: 170, params: { resistance: 10 } },
					{ kind: 'diode', name: 'D1', x: 350, y: 230, rotation: 90 },
					{ kind: 'probe', name: 'VD', x: 350, y: 170 },
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 220, 170],
					[280, 170, 350, 170],
					[350, 170, 350, 200],
					[350, 260, 350, 290],
					[100, 290, 350, 290],
					[100, 230, 100, 290]
				]
			)
	},

	{
		id: 'zener-shunt',
		name: 'Zener regulator',
		description:
			'A zener, cathode to the positive side, fed through a resistor. Above its breakdown voltage it holds the load voltage constant.',
		stopTime: 2e-3,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 200,
						params: { waveform: 'sine', value: 3, offset: 12, frequency: 1000 }
					},
					{ kind: 'resistor', name: 'R1', x: 250, y: 170, params: { resistance: 470 } },
					{
						kind: 'diode',
						name: 'D1',
						x: 350,
						y: 230,
						rotation: 270,
						params: { model: 'zener', breakdown: 5.1 }
					},
					{ kind: 'ground', name: 'GND1', x: 100, y: 300 }
				],
				[
					[100, 170, 220, 170],
					[280, 170, 350, 170],
					[350, 170, 350, 200],
					[350, 260, 350, 290],
					[100, 290, 350, 290],
					[100, 230, 100, 290]
				]
			)
	},

	{
		id: 'opamp-inverting',
		name: 'Inverting amplifier',
		description:
			'Gain = −Rf/Rin = −47 kΩ / 10 kΩ = −4.7.',
		stopTime: 3e-3,
		build: () =>
			build(
				[
					{
						kind: 'vsource',
						name: 'V1',
						x: 100,
						y: 240,
						params: { waveform: 'sine', value: 0.5, offset: 0, frequency: 1000 }
					},
					{ kind: 'resistor', name: 'RIN', x: 250, y: 210, params: { resistance: 10000 } },
					{ kind: 'resistor', name: 'RF', x: 400, y: 100, params: { resistance: 47000 } },
					{ kind: 'opamp', name: 'U1', x: 400, y: 200 },
					{ kind: 'ground', name: 'GND1', x: 100, y: 340 },
					{ kind: 'ground', name: 'GND2', x: 350, y: 250 }
				],
				[
					[100, 210, 220, 210],
					[280, 210, 330, 210],
					[330, 210, 370, 210],
					[330, 100, 330, 210],
					[330, 100, 370, 100],
					[430, 100, 470, 100],
					[470, 100, 470, 200],
					[430, 200, 470, 200],
					[350, 190, 370, 190],
					[350, 190, 350, 240],
					[100, 270, 100, 330]
				]
			)
	},

	{
		id: 'emitter-follower',
		name: 'Emitter follower',
		description:
			'No voltage gain: the emitter follows the base, one diode drop lower. It gives current gain to drive the load.',
		stopTime: 3e-3,
		build: () =>
			build(
				[
					{ kind: 'vsource', name: 'VCC', x: 120, y: 150, params: { waveform: 'dc', value: 10 } },
					{
						kind: 'vsource',
						name: 'V1',
						x: 200,
						y: 330,
						params: { waveform: 'sine', value: 2, offset: 5, frequency: 1000 }
					},
					{ kind: 'npn', name: 'Q1', x: 400, y: 250 },
					{
						kind: 'resistor',
						name: 'RE',
						x: 410,
						y: 340,
						rotation: 90,
						params: { resistance: 1000 }
					},
					{ kind: 'ground', name: 'GND1', x: 120, y: 410 }
				],
				[
					[120, 120, 410, 120],
					[410, 120, 410, 220],
					[200, 300, 370, 300],
					[370, 250, 370, 300],
					[410, 280, 410, 310],
					[410, 370, 410, 400],
					[120, 400, 410, 400],
					[120, 180, 120, 400],
					[200, 360, 200, 400]
				]
			)
	},

	{
		id: 'cmos-inverter',
		name: 'CMOS inverter',
		description:
			'An NMOS and a PMOS with common gates. The output swings rail to rail with no static current. The spike on each edge is gate-drain capacitance; the body diodes clamp it.',
		stopTime: 4e-4,
		build: () =>
			build(
				[
					{ kind: 'vsource', name: 'VDD', x: 120, y: 150, params: { waveform: 'dc', value: 5 } },
					{
						kind: 'vsource',
						name: 'V1',
						x: 200,
						y: 330,
						params: { waveform: 'pulse', value: 5, offset: 0, frequency: 10000, duty: 0.5 }
					},
					{ kind: 'pmos', name: 'M1', x: 400, y: 180 },
					// The square-law pair the inverter is about, not the 2N7000 a new NMOS is.
					{ kind: 'nmos', name: 'M2', x: 400, y: 320, params: { vto: 2, kp: NMOS_KP, lambda: 0.02 }, without: ['theta'] },
					{ kind: 'ground', name: 'GND1', x: 120, y: 410 }
				],
				[
					[120, 120, 410, 120],
					[410, 120, 410, 150],
					[410, 210, 410, 290],
					[410, 350, 410, 400],
					[120, 400, 410, 400],
					[120, 180, 120, 400],
					[200, 360, 200, 400],
					[200, 300, 300, 300],
					[300, 180, 300, 320],
					[300, 180, 370, 180],
					[300, 320, 370, 320]
				]
			)
	},
	{
		id: 'breadboard-led',
		name: 'LED on a breadboard',
		description:
			'A 9 V battery lights an LED through 470 Ω, on a breadboard. Hover a hole to see what it connects to.',
		stopTime: 1e-3,
		build: () =>
			build(
				[
					{ kind: 'battery', name: 'BT1', x: 0, y: 0 },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 470, tolerance: 5 } },
					{ kind: 'led', name: 'D1', x: 0, y: 0, params: { colour: 'red' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					BT1: { plus: 'bottom+1', minus: 'bottom-4' },
					R1: { a: 'b10', b: 'b14' },
					D1: { anode: 'c14', cathode: 'c16' }
				},
				[
					['bottom+7', 'a10', 'red'],
					['a16', 'bottom-12', 'black']
				]
			)
	},
	{
		id: 'breadboard-counter',
		name: 'Digit counter on a breadboard',
		description:
			'A 555 gives about two pulses a second. A 7490 counts them from 0 to 9, and a 4511 lights the segments of each digit. Each segment has its 330 Ω: the 4511 does not limit current. LT and BI are high and LE is low, so the 4511 shows what it reads.',
		stopTime: 4,
		build: () =>
			build(
				[
					{ kind: 'battery', name: 'BT1', x: 0, y: 0, params: { voltage: 5 } },
					{ kind: 'ic:NE555', name: 'U1', x: 0, y: 0 },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 10e3, tolerance: 5 } },
					{ kind: 'resistor', name: 'R2', x: 0, y: 0, params: { resistance: 330e3, tolerance: 5 } },
					{ kind: 'capacitor', name: 'C1', x: 0, y: 0, params: { capacitance: 1e-6 } },
					{ kind: 'capacitor', name: 'C2', x: 0, y: 0, params: { capacitance: 10e-9 } },
					{ kind: 'ic:7490', name: 'U2', x: 0, y: 0 },
					{ kind: 'ic:4511', name: 'U3', x: 0, y: 0 },
					...['R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9'].map((name) => ({ kind: 'resistor', name, x: 0, y: 0, params: { resistance: 330, tolerance: 5 } })),
					{ kind: 'display7', name: 'DS1', x: 0, y: 0 }
				],
				[]
			),
		// A strip takes a signal up or down and a jumper takes it along the board, in a row of its own: no two jumpers cross.
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					BT1: { plus: 'bottom+1', minus: 'bottom-2' },
					U1: seated('ic:NE555', 'e3'),
					R1: { a: 'top+2', b: 'i4' },
					R2: { a: 'h4', b: 'h9' },
					C1: { a: 'a9', b: 'bottom-6' },
					C2: { a: 'j6', b: 'top-4' },
					U2: seated('ic:7490', 'e17'),
					U3: seated('ic:4511', 'e33'),
					// a to g, in order.
					R3: { a: 'h58', b: 'h53' },
					R4: { a: 'i57', b: 'i54' },
					R5: { a: 'f56', b: 'e56' },
					R6: { a: 'f44', b: 'e44' },
					R7: { a: 'f42', b: 'e42' },
					R8: { a: 'i48', b: 'i51' },
					R9: { a: 'j46', b: 'j50' },
					DS1: seated('display7', 'c50')
				},
				[
					// The rails along the top get theirs from the ones along the bottom.
					['bottom+50', 'top+50', 'red'],
					['bottom-49', 'top-49', 'black'],
					// The 555.
					['j3', 'top+1', 'red'],
					['a3', 'bottom-1', 'black'],
					['a6', 'bottom+4', 'red'],
					['g5', 'g9', 'white'],
					['f9', 'e9', 'white'],
					['d4', 'd9', 'white'],
					// Its pulses to the counter.
					['b5', 'b12', 'orange'],
					['e12', 'f12', 'orange'],
					['g12', 'g17', 'orange'],
					// The counter: QA clocks its other half.
					['h19', 'h14', 'blue'],
					['f14', 'e14', 'blue'],
					['b14', 'b17', 'blue'],
					['a18', 'bottom-14', 'black'],
					['a19', 'bottom-15', 'black'],
					['a21', 'bottom+16', 'red'],
					['a22', 'bottom-17', 'black'],
					['a23', 'bottom-18', 'black'],
					['j21', 'top-16', 'black'],
					// What it has counted, to the 4511: A, B, C and D.
					['i19', 'i25', 'blue'],
					['f25', 'e25', 'blue'],
					['a25', 'a39', 'blue', UNDER_TO_A],
					['g22', 'g27', 'green'],
					['f27', 'e27', 'green'],
					['d27', 'd33', 'green'],
					['j23', 'j29', 'green'],
					['f29', 'e29', 'green'],
					['c29', 'c34', 'green'],
					['h20', 'h31', 'green'],
					['f31', 'e31', 'green'],
					['b31', 'b38', 'green'],
					// The 4511.
					['j33', 'top+26', 'red'],
					['a35', 'bottom+28', 'red'],
					['a36', 'bottom+29', 'red'],
					['a37', 'bottom-30', 'black'],
					['a40', 'bottom-32', 'black'],
					// Its outputs to the resistors: a to g, in order.
					['j36', 'j58', 'yellow', OVER_TO_SEGMENT_A],
					['j37', 'j57', 'yellow', OVER_TO_SEGMENT_B],
					['j38', 'j56', 'yellow', OVER_TO_SEGMENT_C],
					['g39', 'g44', 'yellow'],
					['j40', 'j42', 'yellow'],
					['h34', 'h48', 'yellow'],
					['i35', 'i46', 'yellow'],
					// What is left of the way to the digit.
					['a56', 'a53', 'yellow'],
					['a44', 'a51', 'yellow'],
					['b42', 'b50', 'yellow'],
					['a52', 'bottom-42', 'black']
				]
			)
	},
	{
		id: 'breadboard-uno-blink',
		name: 'Uno blink on a breadboard',
		description:
			'The Arduino Uno blink program on a breadboard. Pin 13 lights an LED through 330 Ω, and the L LED with it. It blinks once a second.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(BLINK_PROGRAM.flatMap(([words]) => words)), sketch: BLINK_SKETCH }
					},
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } },
					{ kind: 'led', name: 'D1', x: 0, y: 0, params: { colour: 'red' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					R1: { a: 'h11', b: 'h15' },
					D1: { anode: 'f15', cathode: 'e15' }
				},
				[
					['U1.D13', 'j11', 'yellow', OVER_D13_TO_11],
					['a15', 'bottom-11', 'black'],
					['U1.GND', 'bottom-6', 'black', UNDER_GND]
				]
			)
	},
	{
		id: 'breadboard-uno-button',
		name: 'Uno button on a breadboard',
		description:
			'The Arduino Button sketch on a breadboard. The button joins pin 2 to 5V, and 10 kΩ pulls pin 2 down when it is released. The pin 13 LED is on while the button is held.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(BUTTON_PROGRAM.flatMap(([words]) => words)), sketch: BUTTON_SKETCH }
					},
					{ kind: 'pushbutton', name: 'S1', x: 0, y: 0 },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 10e3, tolerance: 5 } },
					{ kind: 'resistor', name: 'R2', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } },
					{ kind: 'led', name: 'D1', x: 0, y: 0, params: { colour: 'red' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					S1: { '1': 'f15', '2': 'e15', '3': 'f17', '4': 'e17' },
					R1: { a: 'c17', b: 'c21' },
					R2: { a: 'h27', b: 'h31' },
					D1: { anode: 'f31', cathode: 'e31' }
				},
				[
					['U1.5V', 'bottom+8', 'red', UNDER_5V],
					['U1.GND', 'bottom-6', 'black', UNDER_GND],
					['bottom+11', 'a15', 'red'],
					['U1.D2', 'j17', 'green', OVER_D2_TO_17],
					['a21', 'bottom-16', 'black'],
					['U1.D13', 'j27', 'yellow', OVER_D13_TO_27],
					['a31', 'bottom-25', 'black']
				]
			)
	},
	{
		id: 'breadboard-uno-pot',
		name: 'Uno potentiometer on a breadboard',
		description:
			'The Arduino AnalogReadSerial sketch on a breadboard. The Uno reads the potentiometer on A0 and sends the reading, 0 to 1023, on serial about ten times a second. Turn the knob while it runs.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(POT_PROGRAM.flatMap(([words]) => words)), sketch: POT_SKETCH }
					},
					{ kind: 'potentiometer', name: 'RV1', x: 0, y: 0, params: { position: 0.3 } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					RV1: { a: 'd6', wiper: 'd8', b: 'd10' }
				},
				[
					['U1.5V', 'bottom+8', 'red', UNDER_5V],
					['U1.GND', 'bottom-6', 'black', UNDER_GND],
					['U1.A0', 'a8', 'yellow', UNDER_A0],
					['a6', 'bottom-4', 'black'],
					['bottom+7', 'a10', 'red']
				]
			)
	},
	{
		id: 'breadboard-uno-servo',
		name: 'Uno servo on a breadboard',
		description:
			'The Servo library Knob sketch on a breadboard. The potentiometer on A0 sets the servo on pin 9: 0° at 0 V, 180° at 5 V. The servo lies beside the board, with jumpers in its plug. Turn the knob while it runs.',
		stopTime: 2,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(KNOB_PROGRAM.flatMap(([words]) => words)), sketch: KNOB_SKETCH }
					},
					{ kind: 'servo', name: 'SV1', x: 0, y: 0 },
					{ kind: 'potentiometer', name: 'RV1', x: 0, y: 0, params: { position: 0.25 } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					RV1: { a: 'd6', wiper: 'd8', b: 'd10' }
				},
				[
					['U1.5V', 'bottom+8', 'red', UNDER_5V],
					['U1.GND', 'bottom-6', 'black', UNDER_GND],
					['U1.A0', 'a8', 'yellow', UNDER_A0],
					['a6', 'bottom-4', 'black'],
					['bottom+7', 'a10', 'red'],
					// The rails along the top get theirs from the ones along the bottom.
					['bottom+1', 'top+1', 'red'],
					['bottom-2', 'top-2', 'black'],
					['SV1.GND', 'top-3', 'black'],
					['SV1.VCC', 'top+4', 'red'],
					['U1.D9', 'SV1.SIG', 'orange', OVER_D9_TO_SERVO]
				]
			)
	},
	{
		id: 'breadboard-uno-motor',
		name: 'Uno motor on a breadboard',
		description:
			'The Fade sketch on a DC motor. Pin 9 switches an NPN through 270 Ω, 490 times a second, and the NPN switches the motor on a 6 V battery. The speed goes up and down with the duty. The fast diode takes the current of the winding when the NPN opens. Turn the load on the motor while it runs.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(MOTOR_PROGRAM.flatMap(([words]) => words)), sketch: MOTOR_SKETCH }
					},
					{ kind: 'motor', name: 'MT1', x: 0, y: 0 },
					{ kind: 'battery', name: 'BT1', x: 0, y: 0, params: { voltage: 6, r_int: 0.4 } },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 270, tolerance: 5 } },
					{ kind: 'npn', name: 'Q1', x: 0, y: 0, params: PN2222A },
					{ kind: 'diode', name: 'D1', x: 0, y: 0, params: SCHOTTKY }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					BT1: { plus: 'bottom+4', minus: 'bottom-9' },
					R1: { a: 'h3', b: 'h7' },
					Q1: { emitter: 'g6', base: 'g7', collector: 'g8' },
					D1: { anode: 'i8', cathode: 'i12' }
				},
				[
					['U1.D9', 'j3', 'orange', OVER_D9_TO_3],
					['U1.GND3', 'top-2', 'black', OVER_GND_TO_4],
					['j6', 'top-4', 'black'],
					['MT1.plus', 'top+5', 'red'],
					['MT1.minus', 'j8', 'blue'],
					['j12', 'top+9', 'red'],
					// The rails along the top get theirs from the ones along the bottom.
					['bottom+13', 'top+13', 'red'],
					['bottom-14', 'top-14', 'black']
				]
			)
	},
	{
		id: 'breadboard-uno-relay',
		name: 'Uno relay on a breadboard',
		description:
			'The blink program works a 5 V relay. Pin 13 gives 15 mA through 270 Ω to an NPN, and the NPN the 70 mA that the coil needs. The contact lights the LED once a second. The diode takes the current of the coil when the NPN opens: take it out to see the spike.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(BLINK_PROGRAM.flatMap(([words]) => words)), sketch: BLINK_SKETCH }
					},
					{ kind: 'relay', name: 'K1', x: 0, y: 0 },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 270, tolerance: 5 } },
					{ kind: 'npn', name: 'Q1', x: 0, y: 0, params: PN2222A },
					{ kind: 'diode', name: 'D1', x: 0, y: 0, params: SIGNAL_DIODE },
					{ kind: 'resistor', name: 'R2', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } },
					{ kind: 'led', name: 'D2', x: 0, y: 0, params: { colour: 'green' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					R1: { a: 'h10', b: 'h6' },
					Q1: { emitter: 'g7', base: 'g6', collector: 'g5' },
					D1: { anode: 'i5', cathode: 'i9' },
					R2: { a: 'f1', b: 'e1' },
					D2: { anode: 'c1', cathode: 'c4' }
				},
				[
					['U1.D13', 'j10', 'yellow', OVER_D13_TO_10],
					['U1.5V', 'bottom+8', 'red', UNDER_5V],
					['U1.GND', 'bottom-6', 'black', UNDER_GND],
					['K1.no', 'j1', 'green'],
					['K1.com', 'top+1', 'red'],
					['K1.a', 'top+2', 'red'],
					['K1.b', 'j5', 'blue'],
					['j7', 'top-5', 'black'],
					['j9', 'top+6', 'red'],
					['a4', 'bottom-2', 'black'],
					// The rails along the top get theirs from the ones along the bottom.
					['bottom+13', 'top+13', 'red'],
					['bottom-14', 'top-14', 'black']
				],
				{ Q1: 180 }
			)
	},
	{
		id: 'breadboard-uno-distance',
		name: 'Uno distance sensor on a breadboard',
		description:
			'An HC-SR04 with TRIG on 9 and ECHO on 10. The sketch sends a 10 µs pulse, times ECHO, and prints the distance in cm on serial about eight times a second. Turn the distance while it runs. Beyond 400 cm there is no echo.',
		stopTime: 2,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(DISTANCE_PROGRAM.flatMap(([words]) => words)), sketch: DISTANCE_SKETCH }
					},
					{ kind: 'ultrasonic', name: 'U2', x: 0, y: 0 }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(schematic, {}, [
				['U1.5V', 'bottom+8', 'red', UNDER_5V],
				['U1.GND', 'bottom-6', 'black', UNDER_GND],
				// The rails along the top get theirs from the ones along the bottom.
				['bottom+1', 'top+1', 'red'],
				['bottom-2', 'top-2', 'black'],
				['U2.VCC', 'top+4', 'red'],
				['U2.GND', 'top-6', 'black'],
				['U1.D9', 'U2.TRIG', 'orange', OVER_TO_TRIG],
				['U1.D10', 'U2.ECHO', 'green', OVER_TO_ECHO]
			])
	},
	{
		id: 'breadboard-uno-ring',
		name: 'Uno LED ring on a breadboard',
		description:
			'12 WS2812B colour LEDs in a ring, all on pin 6. A light goes round with a tail behind it, and its colour changes. The first LED takes 24 bits and passes the rest on. The bits are 1.25 µs each: put a probe on pin 6 and zoom in to see them.',
		stopTime: 2,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(RING_PROGRAM.flatMap(([words]) => words)), sketch: RING_SKETCH }
					},
					{ kind: 'ws2812', name: 'PX1', x: 0, y: 0, params: { count: 12, shape: 'ring' } },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(schematic, { R1: { a: 'h2', b: 'h6' } }, [
				['U1.5V', 'bottom+8', 'red', UNDER_5V],
				['U1.GND', 'bottom-6', 'black', UNDER_GND],
				// The rails along the top get theirs from the ones along the bottom.
				['bottom+13', 'top+13', 'red'],
				['bottom-14', 'top-14', 'black'],
				['U1.D6', 'j2', 'green', OVER_D6_TO_2],
				['j6', 'PX1.DIN', 'green'],
				['PX1.VCC', 'top+3', 'red'],
				['PX1.GND', 'top-8', 'black']
			])
	},
	{
		id: 'breadboard-uno-climate',
		name: 'Uno climate display on a breadboard',
		description:
			'A DHT22 on pin 7 and an LCD. Every two seconds the sketch holds the data wire low for 1.1 ms and lets go. The sensor answers with 40 bits: humidity, temperature and a checksum. Turn the temperature and the humidity while it runs: an answer gives the measurement made after the answer before, so a change can show one reading late.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(CLIMATE_PROGRAM.flatMap(([words]) => words)), sketch: CLIMATE_SKETCH }
					},
					{ kind: 'dht22', name: 'U2', x: 0, y: 0 },
					{ kind: 'lcd1602', name: 'LCD1', x: 0, y: 0 }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(schematic, {}, [
				['U1.5V', 'bottom+8', 'red', UNDER_5V],
				['U1.GND', 'bottom-6', 'black', UNDER_GND],
				// The rails along the top get theirs from the ones along the bottom.
				['bottom+49', 'top+49', 'red'],
				['bottom-50', 'top-50', 'black'],
				['U2.VCC', 'top+1', 'red'],
				['U2.GND', 'top-2', 'black'],
				['U1.D7', 'U2.DATA', 'green', OVER_TO_DATA],
				['LCD1.VCC', 'top+19', 'red'],
				['LCD1.GND', 'top-18', 'black'],
				['U1.SDA', 'LCD1.SDA', 'blue', OVER_TO_SDA],
				['U1.SCL', 'LCD1.SCL', 'yellow', OVER_TO_SCL]
			])
	},
	{
		id: 'breadboard-uno-oled',
		name: 'Uno OLED voltmeter on a breadboard',
		description:
			'A potentiometer on A0 and a 128×64 OLED on I²C. The sketch writes the voltage and draws the last 128 measurements under it. Turn the knob while it runs: the bars go left, one for each picture. The OLED draws more current when more dots are on.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(VOLTMETER_PROGRAM.flatMap(([words]) => words)), sketch: VOLTMETER_SKETCH }
					},
					{ kind: 'ssd1306', name: 'OLED1', x: 0, y: 0 },
					{ kind: 'potentiometer', name: 'RV1', x: 0, y: 0, params: { position: 0.65 } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					RV1: { a: 'd6', wiper: 'd8', b: 'd10' }
				},
				[
					['U1.5V', 'bottom+8', 'red', UNDER_5V],
					['U1.GND', 'bottom-6', 'black', UNDER_GND],
					['U1.A0', 'a8', 'yellow', UNDER_A0],
					['a6', 'bottom-4', 'black'],
					['bottom+7', 'a10', 'red'],
					// The rails along the top get theirs from the ones along the bottom.
					['bottom+49', 'top+49', 'red'],
					['bottom-50', 'top-50', 'black'],
					['OLED1.GND', 'top-1', 'black'],
					['OLED1.VCC', 'top+3', 'red'],
					['U1.SCL', 'OLED1.SCL', 'yellow', OVER_TO_OLED_SCL],
					['U1.SDA', 'OLED1.SDA', 'blue', OVER_TO_OLED_SDA]
				]
			)
	},
	{
		id: 'breadboard-uno-thermometer',
		name: 'Uno thermometer on a breadboard',
		description:
			'A TMP36 temperature sensor on A0. It gives 10 mV for each °C and 500 mV at 0 °C, and the sketch prints the temperature on serial about ten times a second. Turn the temperature while it runs. The readings go by steps of half a degree: one step of the converter is 4.9 mV.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: {
							firmware: intelHex(THERMOMETER_PROGRAM.flatMap(([words]) => words)),
							sketch: THERMOMETER_SKETCH
						}
					},
					{ kind: 'temperature', name: 'U2', x: 0, y: 0 }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					U2: { GND: 'c7', OUT: 'c8', VCC: 'c9' }
				},
				[
					['U1.5V', 'bottom+8', 'red', UNDER_5V],
					['U1.GND', 'bottom-6', 'black', UNDER_GND],
					['U1.A0', 'a8', 'yellow', UNDER_A0],
					['bottom+6', 'a9', 'red'],
					['a7', 'bottom-5', 'black']
				],
				{ U2: 180 }
			)
	},
	{
		id: 'breadboard-uno-one-wire',
		name: 'Uno digital thermometer on a breadboard',
		description:
			'A DS18B20 on pin 2, read with the OneWire and DallasTemperature libraries. The sensor sends its temperature as bits, on one wire that 4.7 kΩ holds high. The sketch prints it on serial about once a second: a measurement takes 750 ms at 12 bits. Turn the temperature while it runs. The readings go by steps of 0.0625 °C.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(ONE_WIRE_PROGRAM.flatMap(([words]) => words)), sketch: ONE_WIRE_SKETCH }
					},
					{ kind: 'ds18b20', name: 'U2', x: 0, y: 0 },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 4700, tolerance: 5 } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					U2: { GND: 'f16', DQ: 'f17', VDD: 'f18' },
					R1: { a: 'h17', b: 'h22' }
				},
				[
					['U1.D2', 'j17', 'yellow', OVER_D2_TO_17],
					['U1.GND3', 'top-15', 'black', OVER_GND_TO_19],
					['top-12', 'j16', 'black'],
					['U1.5V', 'bottom+8', 'red', UNDER_5V],
					['bottom+49', 'top+49', 'red'],
					['top+14', 'j18', 'red'],
					['top+17', 'j22', 'red']
				]
			)
	},
	{
		id: 'breadboard-uno-night-light',
		name: 'Uno night light on a breadboard',
		description:
			'A photoresistor and 10 kΩ divide 5 V on A0: the less light, the lower the voltage. The LED on pin 9 comes on under about 5 lx and goes off over about 20 lx. Turn the light while it runs.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(NIGHT_LIGHT_PROGRAM.flatMap(([words]) => words)), sketch: NIGHT_LIGHT_SKETCH }
					},
					{ kind: 'ldr', name: 'R1', x: 0, y: 0 },
					{ kind: 'resistor', name: 'R2', x: 0, y: 0, params: { resistance: 10e3, tolerance: 5 } },
					{ kind: 'resistor', name: 'R3', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } },
					{ kind: 'led', name: 'D1', x: 0, y: 0, params: { colour: 'amber' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					R1: { a: 'd10', b: 'd8' },
					R2: { a: 'b8', b: 'b4' },
					R3: { a: 'h3', b: 'h7' },
					D1: { anode: 'g7', cathode: 'g9' }
				},
				[
					['U1.5V', 'bottom+8', 'red', UNDER_5V],
					['U1.GND', 'bottom-6', 'black', UNDER_GND],
					['U1.A0', 'a8', 'yellow', UNDER_A0],
					['a4', 'bottom-3', 'black'],
					['bottom+9', 'a10', 'red'],
					['U1.D9', 'j3', 'orange', OVER_D9_TO_3],
					['U1.GND3', 'top-2', 'black', OVER_GND_TO_4],
					['top-8', 'j9', 'black']
				]
			)
	},
	{
		id: 'breadboard-uno-keypad',
		name: 'Uno keypad on a breadboard',
		description:
			'A 4×4 keypad on pins 9 to 2. The sketch holds each row low in turn and reads the columns, which have their pull-ups on. It prints each key on serial. Press a key while it runs, or type 0 to 9, A to D, * and # with the keypad selected.',
		stopTime: 2,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(KEYPAD_PROGRAM.flatMap(([words]) => words)), sketch: KEYPAD_SKETCH }
					},
					{ kind: 'keypad', name: 'KP1', x: 0, y: 0, params: { typed: '159D' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{},
				// Every other wire first: the ones between go over them, and no wire over more than that.
				[9, 7, 5, 3, 8, 6, 4, 2].map((pin) => [`U1.D${pin}`, `KP1.${pin > 5 ? `R${10 - pin}` : `C${6 - pin}`}`, pin > 5 ? 'yellow' : 'blue', overToKey(pin)])
			)
	},
	{
		id: 'breadboard-uno-keypad-display',
		name: 'Uno keypad and display on a breadboard',
		description:
			'A 4×4 keypad on pins 9 to 2 and a TM1637 four-digit display on pins 10 and 11. Each digit you type comes in from the right, and * clears the display. Press keys while it runs, or type them with the keypad selected. The sketch uses the Keypad and TM1637Display libraries.',
		stopTime: 2,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(KEYPAD_DISPLAY_PROGRAM.flatMap(([words]) => words)), sketch: KEYPAD_DISPLAY_SKETCH }
					},
					{ kind: 'keypad', name: 'KP1', x: 0, y: 0, params: { typed: '314159' } },
					{ kind: 'tm1637', name: 'DS1', x: 0, y: 0 }
				],
				[]
			),
		breadboard: (schematic) =>
			// The display's wires go by way of the board: one straight from the Uno would arch
			// across the keys and the digits.
			plugged(schematic, {}, [
				// Every other wire first: the ones between go over them, and no wire over more than that.
				...[9, 7, 5, 3, 8, 6, 4, 2].map(
					(pin): [string, string, JumperColour, Point[]] => [`U1.D${pin}`, `KP1.${pin > 5 ? `R${10 - pin}` : `C${6 - pin}`}`, pin > 5 ? 'yellow' : 'blue', overToKey(pin)]
				),
				// Power goes round to the far rail, which is by the display.
				['U1.5V', 'top+3', 'red', [{ x: -360, y: 420 }, { x: -60, y: 420 }, { x: -60, y: 20 }]],
				['U1.GND', 'top-4', 'black', [{ x: -340, y: 400 }, { x: -80, y: 400 }, { x: -80, y: 0 }]],
				// South first, then along the near half, where the arch of a long wire is over the board.
				['U1.D10', 'b36', 'green', [{ x: -380, y: 260 }]],
				['U1.D11', 'a37', 'white', [{ x: -400, y: 280 }]],
				['d36', 'DS1.CLK', 'green'],
				['d37', 'DS1.DIO', 'white'],
				['top+31', 'DS1.VCC', 'red'],
				['top-32', 'DS1.GND', 'black']
			])
	},
	{
		id: 'breadboard-uno-stepper',
		name: 'Uno stepper motor on a breadboard',
		description:
			'A 28BYJ-48 on its ULN2003 board, with IN1 to IN4 on pins 8 to 11. The sketch turns the shaft a quarter turn, waits, and turns it back, with the Stepper library. The four lamps of the board show which inputs are high.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoUno',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(STEPPER_PROGRAM.flatMap(([words]) => words)), sketch: STEPPER_SKETCH }
					},
					{ kind: 'stepper', name: 'M1', x: 0, y: 0 }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(schematic, {}, [
				['U1.5V', 'bottom+8', 'red', UNDER_5V],
				['U1.GND', 'bottom-6', 'black', UNDER_GND],
				['bottom+1', 'top+1', 'red'],
				['bottom-2', 'top-2', 'black'],
				['M1.VCC', 'top+19', 'red'],
				['M1.GND', 'top-18', 'black'],
				['U1.D8', 'M1.IN1', 'blue'],
				['U1.D9', 'M1.IN2', 'green'],
				['U1.D10', 'M1.IN3', 'yellow'],
				['U1.D11', 'M1.IN4', 'orange']
			])
	},
	{
		id: 'breadboard-nano-dimmer',
		name: 'Nano dimmer on a breadboard',
		description:
			'The Arduino Nano plugs into the breadboard, so the full circuit is on it and all the jumpers are short. The potentiometer is on A7, an analog input that an Uno does not have, and sets the brightness of the LED on pin 9. Turn the knob while it runs.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoNano',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(DIMMER_PROGRAM.flatMap(([words]) => words)), sketch: DIMMER_SKETCH }
					},
					{ kind: 'potentiometer', name: 'RV1', x: 0, y: 0, params: { position: 0.3 } },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } },
					{ kind: 'led', name: 'D1', x: 0, y: 0, params: { colour: 'red' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					U1: across('ic:ArduinoNano', 'h', 'd', 5),
					RV1: { a: 'e23', wiper: 'e25', b: 'e27' },
					R1: { a: 'h24', b: 'h28' },
					D1: { anode: 'f28', cathode: 'e28' }
				},
				[
					['a16', 'bottom+12', 'red'],
					['a18', 'bottom-14', 'black'],
					['j8', 'j24', 'yellow'],
					['b15', 'b25', 'green'],
					['a23', 'bottom-18', 'black'],
					['a27', 'bottom+21', 'red'],
					['a28', 'bottom-22', 'black']
				]
			)
	},
	{
		id: 'breadboard-mega-remote',
		name: 'Mega and Nano by serial',
		description:
			'A potentiometer on a Nano sets the brightness of an LED on a Mega. The Nano sends the knob as a byte; the Mega receives it on Serial1, which an Uno does not have, and prints it on Serial for the monitor. The LED is on pin 44, one of the PWM pins of the double header. Turn the knob while it runs.',
		stopTime: 4,
		build: () =>
			build(
				[
					{
						kind: 'ic:ArduinoMega',
						name: 'U1',
						x: 0,
						y: 0,
						params: { firmware: intelHex(RECEIVER_PROGRAM.flatMap(([words]) => words)), sketch: RECEIVER_SKETCH }
					},
					{
						kind: 'ic:ArduinoNano',
						name: 'U2',
						x: 0,
						y: 0,
						params: { firmware: intelHex(REMOTE_PROGRAM.flatMap(([words]) => words)), sketch: REMOTE_SKETCH }
					},
					{ kind: 'potentiometer', name: 'RV1', x: 0, y: 0, params: { position: 0.3 } },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } },
					{ kind: 'led', name: 'D1', x: 0, y: 0, params: { colour: 'red' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					U2: across('ic:ArduinoNano', 'h', 'd', 23),
					RV1: { a: 'e41', wiper: 'e43', b: 'e45' },
					R1: { a: 'h5', b: 'h9' },
					D1: { anode: 'f9', cathode: 'e9' }
				},
				[
					['U1.D44', 'j5', 'green'],
					['a9', 'bottom-6', 'black'],
					['U1.GND5', 'bottom-1', 'black'],
					['U1.D19', 'j37', 'yellow', OVER_TO_NANO_TX],
					['a34', 'bottom+27', 'red'],
					['a36', 'bottom-29', 'black'],
					['b33', 'b43', 'blue'],
					['a41', 'bottom-33', 'black'],
					['a45', 'bottom+36', 'red']
				]
			)
	},
	{
		id: 'breadboard-attiny-fade',
		name: 'ATtiny85 fade on a breadboard',
		description:
			'An 8-pin ATtiny85 on 5 V. Timer 0 makes 245 Hz PWM on PB0, and the program changes its duty: the LED gets brighter for 1.5 s and darker for 1.5 s.',
		stopTime: 4,
		build: () =>
			build(
				[
					{ kind: 'ic:ATtiny85', name: 'U1', x: 0, y: 0, params: { firmware: intelHex(TINY_FADE_PROGRAM.flatMap(([words]) => words)) } },
					{ kind: 'battery', name: 'BT1', x: 0, y: 0, params: { voltage: 5 } },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } },
					{ kind: 'led', name: 'D1', x: 0, y: 0, params: { colour: 'red' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					BT1: { plus: 'bottom+1', minus: 'bottom-2' },
					U1: seated('ic:ATtiny85', 'e20'),
					R1: { a: 'h23', b: 'h28' },
					D1: { anode: 'g28', cathode: 'g30' }
				},
				[
					// VCC, pin 8, and GND, pin 4.
					['j20', 'top+16', 'red'],
					['a23', 'bottom-18', 'black'],
					['j30', 'top-25', 'black'],
					// The rails along the top get theirs from the ones along the bottom.
					['bottom+30', 'top+30', 'red'],
					['bottom-31', 'top-31', 'black']
				]
			)
	},
	{
		id: 'breadboard-attiny-threshold',
		name: 'ATtiny85 potentiometer on a breadboard',
		description:
			'An ATtiny85 reads the potentiometer on PB2 with its converter. The LED on PB1 is on from half of the supply up. Turn the knob while it runs.',
		stopTime: 4,
		build: () =>
			build(
				[
					{ kind: 'ic:ATtiny85', name: 'U1', x: 0, y: 0, params: { firmware: intelHex(TINY_THRESHOLD_PROGRAM.flatMap(([words]) => words)) } },
					{ kind: 'battery', name: 'BT1', x: 0, y: 0, params: { voltage: 5 } },
					{ kind: 'potentiometer', name: 'RV1', x: 0, y: 0, params: { position: 0.7 } },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 330, tolerance: 5 } },
					{ kind: 'led', name: 'D1', x: 0, y: 0, params: { colour: 'green' } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					BT1: { plus: 'bottom+1', minus: 'bottom-2' },
					U1: seated('ic:ATtiny85', 'e20'),
					RV1: { a: 'f10', wiper: 'f12', b: 'f14' },
					R1: { a: 'i22', b: 'i27' },
					D1: { anode: 'h27', cathode: 'h29' }
				},
				[
					['j10', 'top-8', 'black'],
					['j14', 'top+11', 'red'],
					['i12', 'i21', 'yellow'],
					['j20', 'top+16', 'red'],
					['a23', 'bottom-18', 'black'],
					['j29', 'top-24', 'black'],
					['bottom+30', 'top+30', 'red'],
					['bottom-31', 'top-31', 'black']
				]
			)
	},
	{
		id: 'breadboard-bench-filter',
		name: 'A filter on the bench',
		description:
			'A signal generator and a multimeter on an RC low-pass at its corner: 151.5 Hz for 1 kΩ, the 50 Ω of the generator and 1 µF. The generator makes 5 V peak to peak, which is 1.768 V RMS, and the meter reads 1.250 V AC across the capacitor, 3 dB down. Frequency draws the Bode plot.',
		// One period on the screen: the step is then fine enough to hold the meter's last digit.
		stopTime: 6.6e-3,
		frequencyRange: { start: 1, stop: 10e3 },
		build: () =>
			build(
				[
					// Left to right as they stand over the board: the generator's posts beside the meter's jacks.
					{ kind: 'generator', name: 'GEN1', x: 0, y: 0, params: { frequency: 151.5 } },
					{ kind: 'multimeter', name: 'DMM1', x: 0, y: 0, params: { mode: 'vac' } },
					{ kind: 'resistor', name: 'R1', x: 0, y: 0, params: { resistance: 1000, tolerance: 1 } },
					{ kind: 'capacitor', name: 'C1', x: 0, y: 0, params: { capacitance: 1e-6 } }
				],
				[]
			),
		breadboard: (schematic) =>
			plugged(
				schematic,
				{
					R1: { a: 'h40', b: 'h46' },
					C1: { a: 'g46', b: 'g49' }
				},
				[
					['GEN1.OUT', 'j40', 'yellow'],
					['GEN1.GND', 'top-31', 'black'],
					['j49', 'top-43', 'black'],
					['DMM1.V', 'j46', 'red'],
					['DMM1.COM', 'top-47', 'black']
				]
			)
	}
];

export function exampleById(id: string): Example {
	return EXAMPLES.find((e) => e.id === id) ?? EXAMPLES[0];
}

shelve(exampleById);

export type ExampleDomain = 'Analog' | 'Logic' | 'Mixed signal';

/** Parts that join a circuit without making it analog or digital. */
const NEUTRAL = new Set(['ground', 'supply', 'probe', 'port']);
/**
 * What a logic circuit shows its state with. An adder lighting LEDs through
 * resistors is a logic example, not a mixed-signal one.
 */
const INDICATORS = new Set(['led', 'display7', 'display7x4', 'resistor']);

const domains = new Map<string, ExampleDomain>();

/**
 * Which shelf an example goes on, read off the parts it is built from.
 *
 * Read rather than written on each example, so a new one cannot be filed on
 * the wrong shelf: a part with a digital pin is logic, anything else that is
 * not a rail, a marker or an indicator is analog, and a circuit with both is the thing
 * repath is for.
 */
export function exampleDomain(example: Example): ExampleDomain {
	let domain = domains.get(example.id);
	if (domain) return domain;
	let digital = false;
	let analog = false;
	for (const instance of example.build().instances) {
		if (NEUTRAL.has(instance.kind)) continue;
		// A block or an imported part is not in the catalog; its insides decide.
		if (instance.kind.includes(':') && !instance.kind.startsWith('ic:')) continue;
		if (definitionOf(instance.kind).pins.some((pin) => pin.domain === 'digital')) digital = true;
		else if (!INDICATORS.has(instance.kind)) analog = true;
	}
	domain = !digital ? 'Analog' : analog ? 'Mixed signal' : 'Logic';
	domains.set(example.id, domain);
	return domain;
}
