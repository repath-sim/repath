/**
 * The shapes of the adapters beside a board: the I²C and SPI masters, the
 * pattern generator and the curve tracer.
 * They come with the parts' own code: see `schematic/families/`.
 */

import { box, boxOf, closed, MM, registerModule, roundRect, row, SHAPES, type Module } from '../modules';
import { PITCH } from '../board';
import { I2C_MASTER_KIND, I2C_MASTER_LEGS, MASTER_LIGHT, SPI_MASTER_KIND, SPI_MASTER_LEGS } from '../../schematic/adapter';
import { PATTERN_KIND, PATTERN_LEGS, TRACER_KIND, TRACER_LEGS } from '../../schematic/instruments';

/**
 * The I²C and SPI masters: a closed USB adapter, 25 mm by 39 mm, no maker's
 * design. A light case round a dark plate, as the signal generator, with a USB-C
 * socket at the end away from the reader and the header sunk in the other. It is
 * half a pitch to the left, as its header is.
 */
export const MASTER_CASE = {
	middle: -PITCH / 2,
	body: { x: -100 - PITCH / 2, y: -152, w: 200, h: 304 },
	round: 14,
	plate: { x: -86 - PITCH / 2, y: -138, w: 172, h: 264 },
	/** The header's row. The case is as high as it is. */
	header: 140,
	height: 8.5 * MM,
	/** How far the socket is out of the case; a USB-C one is 8.94 mm by 3.2 mm. */
	usb: { w: 8.94 * MM, h: 3.2 * MM, out: 1.4 * MM, from: 2.4 * MM }
};

/** The pattern generator: the masters' adapter, wider by the header ten lines take. */
export const PATTERN_CASE = {
	...MASTER_CASE,
	// Eleven pins, so it is not half a pitch over as the masters are.
	middle: 0,
	body: { x: -130, y: -152, w: 260, h: 304 },
	plate: { x: -116, y: -138, w: 232, h: 264 }
};

/** The curve tracer: the same adapter, its three leads on a header. */
export const TRACER_CASE = {
	...MASTER_CASE,
	// Three pins, so it is not half a pitch over either.
	middle: 0,
	body: { x: -100, y: -152, w: 200, h: 304 },
	plate: { x: -86, y: -138, w: 172, h: 264 }
};

const master = (name: string, legs: readonly string[], shape = MASTER_CASE): Module => {
	const { middle, body, round, plate, header, height, usb } = shape;
	return {
		pins: row(legs, header),
		lead: 0,
		silkscreen: Object.fromEntries(legs.map((leg) => [leg, leg])),
		inset: 20,
		// Small enough for MOSI beside MISO.
		printSize: 6,
		body,
		lights: shape === MASTER_CASE ? [{ name: MASTER_LIGHT, x: middle - 8, y: -46, colour: 'green' }] : [],
		colour: '#262b33',
		tops: [{ rect: plate, height }],
		art: {
			strokes: [closed(roundRect(body, round)), boxOf(plate), box(middle - usb.w / 2, body.y - usb.out, usb.w, usb.out)],
			fills: [],
			print: [
				{ x: middle, y: body.y + 30, text: 'USB', size: 11 },
				{ x: middle, y: 0, text: name, size: 22 }
			]
		}
	};
};

registerModule(I2C_MASTER_KIND, master('I2C MASTER', I2C_MASTER_LEGS));
registerModule(SPI_MASTER_KIND, master('SPI MASTER', SPI_MASTER_LEGS));
registerModule(PATTERN_KIND, master('PATTERN', PATTERN_LEGS, PATTERN_CASE));

registerModule(TRACER_KIND, master('TRACER', TRACER_LEGS, TRACER_CASE));

Object.assign(SHAPES, { MASTER_CASE, PATTERN_CASE, TRACER_CASE });
