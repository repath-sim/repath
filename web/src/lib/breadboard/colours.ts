/**
 * The physical colours of the board and the parts, and the size of a drawn
 * hole: what both drawings of a breadboard share, the flat one and the 3D one.
 *
 * Whatever the theme: a white board, red and blue rail lines, a jumper in the
 * colour it was given.
 */

import { PITCH } from './board';
import { ledColour, ledInk, lightLevel } from '../schematic/led';
import type { Instance } from '../schematic/model';
import type { JumperColour } from './lower';

/** The physical colours: what the board and the parts look like on a desk. */
export const BOARD_COLOURS = {
	plastic: '#e4e6ea',
	edge: '#b4bac4',
	channel: '#cdd1d8',
	hole: '#3b4048',
	print: '#6b717c',
	plus: '#d0393b',
	minus: '#2f62c8',
	leg: '#a3a9b2',
	/** A part's name, printed on the white board. */
	ink: '#2c3038',
	resistor: '#d8c39a',
	capacitor: '#d9902f',
	/** A glass diode, and the band at a diode's cathode: black on glass, silver on black. */
	glass: '#c9713a',
	bandOnGlass: '#17181b',
	bandOnBlack: '#d5d9df',
	battery: '#2d3138',
	button: '#2a2d33',
	cap: '#5a606a',
	trimmer: '#2f5fa8',
	knob: '#dfe3ea',
	/** An Uno's circuit board and the sockets on it; the flat view draws both as lines. */
	pcb: '#1d7a7e',
	header: '#1d1f23',
	/** The circuit board of a carrier: another colour than a board that is for sale. */
	carrier: '#3a4568',
	/** What is printed on an Uno's circuit board. */
	silk: '#e9f2f1',
	/** A probe's grip and flag. */
	probe: '#f59e0b',
	/** The plastic over the end of a jumper's wire. */
	sleeve: '#23262b',
	/** A battery's band, and the shell of an Uno's USB socket. */
	band: '#c9a43a',
	shell: '#c5c9cf',
	/** The lens of an LED that has burnt, whatever its colour was, and the bolt through it. */
	burnt: '#8d95a3',
	bolt: '#14171c',
	/** The same lens as a solid thing: deeper, as every lens is. */
	burntLens: '#4b4f57',
	/** The black plastic of a chip, a jack, a pin header's base. */
	chip: '#25272c',
	/** The grey of the print on it. */
	mark: '#a9aeb6',
	/** An LED of a display that is off, and one that has burnt, with the crack across it. */
	lamp: '#666a72',
	burntLamp: '#35271f',
	crack: '#9aa1ac',
	/** Clear glass, the wire in it, and the same glass sooted over when a fuse has blown. */
	bulb: '#cdd6dd',
	/** The same glass as a solid thing: deeper, as every lens is. */
	glassLens: '#5d6770',
	filament: '#7d838d',
	soot: '#4a4038',
	/** What an inductor is wound with, and on. */
	copper: '#b8703a',
	ferrite: '#43464e',
	/** A film trimmer: its case, the plates that stay, and its shaft. */
	film: '#2f6fb0',
	stator: '#7f8792',
	brass: '#cfa84c',
	/** A photoresistor: its ceramic, what it is under its lacquer, and the metal its wires are on. */
	ldr: '#e6dcc6',
	track: '#a8492a',
	/** The cover of a DIP switch, and the epoxy of an infrared receiver, which only infrared goes through. */
	cover: '#b3261e',
	receiver: '#17181c',
	/** Its lens, which is as black: lighter here, to be told from its body and from a black jumper beside it. And the light on it. */
	receiverLens: '#352c4d',
	receiverGlint: '#b9aede',
	/** An electrolytic capacitor: its sleeve, the stripe at its minus, and the aluminium of its top. */
	sleeveOfCan: '#232b40',
	stripe: '#d9dde3',
	aluminium: '#9fa6b0',
	/** The drop of epoxy a thermistor is in. */
	drop: '#2b2c30',
	/** The silicon of a photodiode or a phototransistor, seen in its clear case. */
	die: '#232a3f',
	/** The iron of a transformer, and the tape round its coil. */
	iron: '#8c9199',
	tape: '#d8b548',
	/** Water on a sensor. */
	water: '#5aa9e6',
	/** The same water as a solid thing, seen through. */
	waterLens: '#1c4560'
} as const;

export const JUMPER_INK: Readonly<Record<JumperColour, string>> = {
	red: '#d63b3b',
	black: '#26282c',
	blue: '#2f6fd6',
	green: '#2f9e4f',
	yellow: '#e2c12c',
	orange: '#e8862a',
	white: '#eeeeee'
};

/** An LED of two colours on two legs, its lens milky: red with the current one way, green with it the other. */
export const BICOLOUR_KIND = 'bicolour';

/**
 * The lenses that are not the colour of their light, as a solid thing and from
 * above: a two-colour LED's is white and not seen through, and an infrared
 * one's is blue-grey (vishay.com/docs/81010/tsal6200.pdf).
 */
const LENSES: Readonly<Record<string, { solid: string; flat: string }>> = {
	milky: { solid: '#f2f4f7', flat: '#c4ccd5' },
	infrared: { solid: '#525a6e', flat: '#66738f' }
};

/** The colour of the lens a part is in: its own, or none for one that is clear. */
export const lensColour = ({ kind, params }: Pick<Instance, 'kind' | 'params'>): unknown => (kind === 'led' ? params.colour : kind === BICOLOUR_KIND ? 'milky' : 'white');

const lensOf = (value: unknown) => (Object.hasOwn(LENSES, String(value)) ? LENSES[String(value)] : undefined);

/** A lens from above, with no light in it. */
export const flatLensInk = (value: unknown): string => lensOf(value)?.flat ?? ledInk(value);

/** How lit an LED is with a current through it, from its first leg to its second, in what colour, and whether it lights what is near. */
export function lensLight({ kind, params }: Pick<Instance, 'kind' | 'params'>, current: number): { rgb: readonly [number, number, number]; lit: number; halo: boolean } {
	if (kind === BICOLOUR_KIND) return { rgb: ledColour(current < 0 ? 'green' : 'red').rgb, lit: lightLevel(Math.abs(current)), halo: true };
	const lit = lightLevel(current);
	// Infrared lights nothing round it.
	return { rgb: ledColour(params.colour).rgb, lit, halo: params.colour !== 'infrared' };
}

/**
 * An LED's lens as a solid thing with no current through it: its colour,
 * deep, as tinted plastic is. Darker than the light it gives, so a lit lens
 * is seen to be lit.
 */
export function lensInk(value: unknown): string {
	const own = lensOf(value);
	if (own) return own.solid;
	const part = (channel: number) =>
		Math.round(channel * 0.55)
			.toString(16)
			.padStart(2, '0');
	const [r, g, b] = ledColour(value).rgb;
	return `#${part(r)}${part(g)}${part(b)}`;
}

/**
 * A display's LED with so much light in it, in both views: from its own grey
 * to its colour, and towards white past full. In steps the eye does not see,
 * so a run that hardly changes it changes nothing drawn.
 */
export function lampInk(rgb: readonly [number, number, number], lit: number): string {
	const level = Math.round(lit * 24) / 24;
	const share = Math.min(0.25 + 0.85 * level, 1);
	const hot = Math.max(level - 0.9, 0) * 0.5;
	const off = [1, 3, 5].map((i) => parseInt(BOARD_COLOURS.lamp.slice(i, i + 2), 16));
	const parts = rgb.map((c, i) => {
		const own = off[i] + (c - off[i]) * share;
		return Math.round(own + (255 - own) * hot)
			.toString(16)
			.padStart(2, '0');
	});
	return `#${parts.join('')}`;
}

/** Side of a drawn hole, in world units. */
export const HOLE_SIZE = 0.36 * PITCH;

/** An instrument's output key with its light on, and off. */
export const KEY_LIT = '#2fe07a';
export const KEY_DARK = '#5a626c';
