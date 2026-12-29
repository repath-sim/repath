/**
 * The shapes of the clock modules beside a board. They come with the parts' own
 * code: see `schematic/families/`.
 */

import { boxOf, circle, MM, registerModule, row, type Module } from '../modules';
import { CLOCKS, DS1307_KIND, DS3231_KIND, type ClockKind } from '../../schematic/rtc';

/**
 * A board with its header at the bottom and the chip over it, the DS1307's with
 * its coin cell, which the DS3231's has on its back. The sizes are estimates:
 * 26 mm by 24 mm, and 22 mm by 38 mm.
 */
function clockModule(kind: ClockKind, width: number, height: number): Module {
	const { legs } = CLOCKS[kind];
	const body = { x: (-width / 2) * MM, y: (-height / 2) * MM, w: width * MM, h: height * MM };
	const cell = kind === DS1307_KIND;
	const chip = cell ? { x: -4.5 * MM, y: body.y + 15 * MM, w: 9 * MM, h: 5 * MM } : { x: -4 * MM, y: body.y + 12 * MM, w: 8 * MM, h: 10 * MM };
	return {
		pins: row(legs, body.y + body.h - 2.5 * MM),
		lead: 0,
		silkscreen: Object.fromEntries(legs.map((leg) => [leg, leg])),
		body,
		lights: [],
		colour: '#1f4f9a',
		art: {
			strokes: [boxOf(body), boxOf(chip), ...(cell ? [circle(0, body.y + 8 * MM, 6 * MM)] : [])],
			fills: [],
			print: [{ x: 0, y: chip.y + chip.h / 2, text: kind.toUpperCase(), size: 9 }]
		}
	};
}

registerModule(DS1307_KIND, clockModule(DS1307_KIND, 26, 24));
registerModule(DS3231_KIND, clockModule(DS3231_KIND, 22, 38));
