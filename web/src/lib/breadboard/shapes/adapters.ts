/**
 * The shapes of the adapters beside a board: the I²C and SPI masters, the
 * pattern generator and the curve tracer.
 * They come with the parts' own code: see `schematic/families/`.
 */

import { box, boxOf, closed, MM, onFace, registerModule, roundRect, row, SHAPES, type Module, type Rectangle } from '../modules';
import { PITCH } from '../board';
import { I2C_MASTER_KIND, I2C_MASTER_LEGS, MASTER_LIGHT, SPI_MASTER_KIND, SPI_MASTER_LEGS } from '../../schematic/adapter';
import { PATTERN_KIND, PATTERN_LEGS, PATTERN_SCREEN, TRACER_KIND, TRACER_LEGS, TRACER_SCREEN } from '../../schematic/instruments';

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

/** Where a symbol's glass is on a case: in its middle, from `top` down. */
const glassAt = (screen: Rectangle, scale: number, top: number) => ({
	x: -(screen.x + screen.w / 2) * scale,
	y: top - screen.y * scale,
	scale
});

/** The pattern generator: the masters' adapter, wider by the header ten lines take, with a glass. */
export const PATTERN_CASE = {
	...MASTER_CASE,
	// Eleven pins, so it is not half a pitch over as the masters are.
	middle: 0,
	body: { x: -130, y: -152, w: 260, h: 304 },
	plate: { x: -116, y: -138, w: 232, h: 264 },
	screen: PATTERN_SCREEN,
	face: glassAt(PATTERN_SCREEN, 3.1, -88)
};

/** The curve tracer: the same case, its three leads on a header. */
export const TRACER_CASE = { ...PATTERN_CASE, screen: TRACER_SCREEN, face: glassAt(TRACER_SCREEN, 2.9, -84) };

/** The frame round the glass of one of these, `wide` past it. */
export const adapterBezel = ({ face, screen }: typeof PATTERN_CASE, wide = 6) => {
	const { x, y, w, h } = onFace(face, screen);
	return roundRect({ x: x - wide, y: y - wide, w: w + 2 * wide, h: h + 2 * wide }, wide);
};

const master = (name: string, legs: readonly string[], shape: typeof MASTER_CASE | typeof PATTERN_CASE = MASTER_CASE): Module => {
	const { middle, body, round, plate, header, height, usb } = shape;
	const glazed = 'face' in shape ? shape : null;
	return {
		pins: row(legs, header),
		lead: 0,
		silkscreen: Object.fromEntries(legs.map((leg) => [leg, leg])),
		inset: 20,
		// Small enough for MOSI beside MISO.
		printSize: 6,
		body,
		lights: shape === MASTER_CASE ? [{ name: MASTER_LIGHT, x: middle - 8, y: -46, colour: 'green' }] : [],
		out: usb.out,
		colour: '#262b33',
		...(glazed ? { face: glazed.face } : {}),
		tops: [{ rect: plate, height }],
		art: {
			paint: ['#d3d6da', '#262b33', '#aeb4bd', ...(glazed ? ['#101215'] : [])],
			strokes: [closed(roundRect(body, round)), boxOf(plate), box(middle - usb.w / 2, body.y - usb.out, usb.w, usb.out), ...(glazed ? [closed(adapterBezel(glazed))] : [])],
			fills: [],
			print: [
				...(glazed
					? [{ x: middle, y: body.y + 38, text: name, size: 20 }]
					: [
							{ x: middle, y: body.y + 30, text: 'USB', size: 11 },
							{ x: middle, y: 0, text: name, size: 22 }
						])
			]
		}
	};
};

registerModule(I2C_MASTER_KIND, master('I2C MASTER', I2C_MASTER_LEGS));
registerModule(SPI_MASTER_KIND, master('SPI MASTER', SPI_MASTER_LEGS));
registerModule(PATTERN_KIND, master('PATTERN', PATTERN_LEGS, PATTERN_CASE));

registerModule(TRACER_KIND, master('TRACER', TRACER_LEGS, TRACER_CASE));

Object.assign(SHAPES, { MASTER_CASE, PATTERN_CASE, TRACER_CASE, adapterBezel });
