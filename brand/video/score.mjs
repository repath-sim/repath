// The score of the film: what happens, and when. The picture (record.mjs) and the sound
// (sound.mjs) both read it, so a sound is always heard on the frame where its move starts.
//
// [seconds, [action, ...arguments]]
//   beat   a named moment: the page shows all that the beats so far have brought
//   call   something asked of the app directly, where the film sets a scene and no hand does
//   move   the pointer travels to a target, over so many seconds
//   down, up, key   a real button and a real key: the app answers them as it answers a person

// The film is authored at 1280 x 720 and captured at 1.5x, to 1920 x 1080: the app is seen as
// on a small laptop, from closer.
export const WIDTH = 1280;
export const HEIGHT = 720;
export const SCALE = 1.5;
export const FPS = 60;

/** The words over each chapter. `beat` is the moment they come in. */
export const CHAPTERS = [
	{
		beat: 'draw',
		title: 'Draw the circuit.',
		line: 'Find a part and put it down. Drag from pin to pin. The wire finds its route.'
	},
	{
		beat: 'run',
		title: 'Run it.',
		line: 'Wires show voltage. Dots show current. The scope draws while the circuit runs.'
	},
	{
		beat: 'change',
		title: 'Change it while it runs.',
		line: 'The new value goes in at the instant the run has reached.'
	},
	{
		beat: 'mixed',
		title: 'Analog and digital in one schematic.',
		line: 'A sine wave into a logic gate. The converters between the two are automatic.'
	},
	{
		beat: 'frequency',
		title: 'Sweep the frequency.',
		line: 'AC analysis around the operating point. Magnitude and phase, from 10 Hz to 1 MHz.'
	},
	{
		beat: 'firmware',
		title: 'Run your firmware.',
		line: 'An Arduino Uno that runs the .hex file you load. This one sends two pictures to an LED matrix on SPI.'
	}
];

// --- Gestures, written once ---------------------------------------------------------------

/** A press where the pointer is. */
const click = (t) => [
	[t, ['down']],
	[t + 0.09, ['up']]
];

/** Text, a key at a time. */
const type = (t, text, gap = 0.07) => [...text].map((letter, i) => [t + i * gap, ['key', letter]]);

/** A part found by name and put down: `/`, its name, Enter, then a click on the canvas. */
const part = (t, name, where, { turn = false } = {}) => [
	[t, ['key', '/']],
	...type(t + 0.2, name),
	[t + 0.2 + name.length * 0.07 + 0.25, ['key', 'Enter']],
	[t + 0.2 + name.length * 0.07 + 0.3, ['move', where, 0.55]],
	...(turn ? [[t + 0.2 + name.length * 0.07 + 0.6, ['key', 'r']]] : []),
	...click(t + 0.2 + name.length * 0.07 + 0.95)
];

/** A wire: press on a pin, travel to another, let go. */
const wire = (t, from, to, { reach = 0.35, travel = 0.5 } = {}) => [
	[t, ['move', from, reach]],
	[t + reach + 0.05, ['down']],
	[t + reach + 0.12, ['move', to, travel]],
	[t + reach + 0.12 + travel + 0.1, ['up']]
];

/** The button that starts and stops a run. */
const RUN = '.bottom button >> nth=0';

/**
 * A new scene: the window dims, another circuit is in it when it comes back, and the words
 * over it change.
 */
const scene = (t, beat, example, options) => [
	[t, ['call', 'dim', true]],
	[t + 0.28, ['call', 'open', example, options]],
	[t + 0.3, ['beat', beat]],
	[t + 0.55, ['call', 'dim', false]]
];

export const cues = [
	// --- Open: a step response, which is the r of the mark; then the name, and what it is.
	[0.4, ['beat', 'level']],
	[0.9, ['beat', 'trace']],
	[2.7, ['beat', 'name']],
	[3.5, ['beat', 'line']],

	// --- Draw: a source is there. A resistor, a capacitor, and three wires.
	[5.3, ['beat', 'app']],
	[5.3, ['beat', 'draw']],
	...part(6.3, 'res', { world: [200, 170] }),
	...part(8.0, 'cap', { world: [300, 230] }, { turn: true }),
	...wire(9.9, { pin: 'V1.plus' }, { pin: 'R1.a' }),
	...wire(11.1, { pin: 'R1.b' }, { pin: 'C1.a' }),
	...wire(12.3, { pin: 'C1.b' }, { pin: 'GND1.g' }, { travel: 0.65 }),
	[13.75, ['key', 'Escape']],

	// --- Run: one press.
	[14.0, ['beat', 'run']],
	[14.0, ['move', RUN, 0.7]],
	...click(14.8),
	[15.3, ['move', [700, 420], 0.8]],

	// --- Change: the resistor is picked, and a new value is typed while the circuit runs.
	[19.2, ['beat', 'change']],
	[19.3, ['move', { part: 'R1' }, 0.6]],
	...click(20.0),
	[20.3, ['move', 'input[aria-label="Resistance"]', 0.6]],
	...click(21.0),
	[21.3, ['key', 'Control+a']],
	...type(21.6, '0.2', 0.16),
	[22.3, ['key', 'Enter']],
	[22.6, ['move', [700, 420], 0.8]],

	// --- Mixed: a sine wave, a logic gate, and what the gate drives.
	...scene(24.6, 'mixed', 'mixed-signal', { fit: [56, 1.9] }),
	[25.4, ['move', RUN, 0.7]],
	...click(26.2),
	[26.6, ['move', [700, 420], 0.8]],

	// --- Frequency: the answer is drawn at once, and the pointer reads along it.
	...scene(30.9, 'frequency', 'rlc-bandpass', { fit: [56, 1.9] }),
	[31.7, ['move', RUN, 0.7]],
	...click(32.5),
	[32.9, ['move', [150, 600], 0.7]],
	[33.7, ['move', [1010, 600], 2.8]],

	// --- Firmware: the board runs its program, and the matrix shows what it is sent.
	...scene(37.0, 'firmware', 'uno-led-matrix', { frame: [1.15, [384, 160]], scope: false }),
	[37.8, ['move', RUN, 0.7]],
	...click(38.6),
	[39.0, ['move', { world: [610, 70] }, 0.8]],

	// --- Close: the window goes, and the mark comes back with the name and the address.
	[44.2, ['beat', 'close']],
	[44.9, ['beat', 'end']],
	[45.9, ['beat', 'where']]
].sort((a, b) => a[0] - b[0]);

export const DURATION = 50;
