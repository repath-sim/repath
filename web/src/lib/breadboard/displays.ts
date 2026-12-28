/**
 * The packages of the LED displays: where their legs are, how large they are,
 * and the shape of each LED on their faces.
 *
 * The usual ones, as their data sheets draw them: a 0.56 in digit on ten legs,
 * four of them side by side on twelve, and a bar graph the size of a 20-pin
 * chip. Common cathode and common anode are one package with one pinout.
 */

import type { Vec2 } from '../canvas/geometry';
import { BARS, DIGITS, SEGMENTS, type Segment } from '../schematic/led';

/** One LED as it is seen on the face: its key in a run's currents, and its outline in millimetres from the middle, y down. */
export interface Lamp {
	key: string;
	outline: readonly Vec2[];
	/** What it glows with as one: its digit, or for a bar itself. */
	group: string;
}

export interface Display {
	/** Each leg from pin 1, and the catalog pin it is. */
	legs: ReadonlyArray<{ name: string; pin: string }>;
	/** Between its two rows, in pitches: 3 or 6. */
	rows: 3 | 6;
	/** Its plastic, in millimetres: along its rows, across them, and up. */
	length: number;
	width: number;
	height: number;
	/** Its corner by pin 1 is cut this far, in millimetres. */
	corner?: number;
	/** How far the glow of a digit or a bar reaches over the face, in millimetres. */
	halo: number;
	lamps: readonly Lamp[];
}

/** A 0.56 in digit, in millimetres: from the middle of a bar to the middle of the one across, half of it, how wide a bar is, and how far apart two are at a corner. */
const DIGIT = { across: 3.2, up: 6.25, bar: 1.7, gap: 0.2 };
/** It leans to the right by this much of its height: 8 degrees. */
const LEAN = 0.14;
const POINT = { x: 4.7, y: 6.35, radius: 0.85 };

const lean = ({ x, y }: Vec2): Vec2 => ({ x: x - y * LEAN, y });

/** A bar between two corners of a digit, pointed at both ends where it meets the next. */
function bar(from: Vec2, to: Vec2): Vec2[] {
	const length = Math.hypot(to.x - from.x, to.y - from.y);
	const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
	const half = DIGIT.bar / 2;
	const at = (along: number, off: number): Vec2 => ({ x: from.x + ux * along - uy * off, y: from.y + uy * along + ux * off });
	const { gap } = DIGIT;
	return [at(gap, 0), at(gap + half, -half), at(length - gap - half, -half), at(length - gap, 0), at(length - gap - half, half), at(gap + half, half)];
}

const [X, Y] = [DIGIT.across, DIGIT.up];
const CORNERS: Readonly<Record<Exclude<Segment, 'dp'>, readonly [Vec2, Vec2]>> = {
	a: [{ x: -X, y: -Y }, { x: X, y: -Y }],
	b: [{ x: X, y: -Y }, { x: X, y: 0 }],
	c: [{ x: X, y: 0 }, { x: X, y: Y }],
	d: [{ x: -X, y: Y }, { x: X, y: Y }],
	e: [{ x: -X, y: 0 }, { x: -X, y: Y }],
	f: [{ x: -X, y: -Y }, { x: -X, y: 0 }],
	g: [{ x: -X, y: 0 }, { x: X, y: 0 }]
};

/** The eight LEDs of a digit whose middle is this far along the face. */
export const digit = (middle: number, group = ''): Lamp[] =>
	SEGMENTS.map((segment) => {
		const outline =
			segment === 'dp'
				? Array.from({ length: 12 }, (_, i) => ({
						x: POINT.x + POINT.radius * Math.cos((i * Math.PI) / 6),
						y: POINT.y + POINT.radius * Math.sin((i * Math.PI) / 6)
					}))
				: bar(...CORNERS[segment]).map(lean);
		return { key: `${group}${segment}`, group, outline: outline.map(({ x, y }) => ({ x: x + middle, y })) };
	});

/** One leg a name, in order. A name said again is the same pin on a second leg: `common`, then `common2`. */
function legs(...pins: string[]): Display['legs'] {
	const seen = new Map<string, number>();
	return pins.map((pin) => {
		const count = (seen.get(pin) ?? 0) + 1;
		seen.set(pin, count);
		return { name: count === 1 ? pin : `${pin}${count}`, pin };
	});
}

/** From one digit to the next in a row of them, and one bar of a bar graph. */
const NEXT_DIGIT = 12.7;
const BAR = { width: 1.52, height: 5.08, step: 2.54 };

const DISPLAYS: Readonly<Record<string, Display>> = {
	display7: {
		legs: legs('e', 'd', 'common', 'c', 'dp', 'b', 'a', 'common', 'f', 'g'),
		rows: 6,
		length: 12.6,
		width: 19,
		height: 8,
		halo: 8,
		lamps: digit(0)
	},
	display7x4: {
		legs: legs('e', 'd', 'dp', 'c', 'g', 'd4', 'b', 'd3', 'd2', 'f', 'a', 'd1'),
		rows: 6,
		length: 50.3,
		width: 19,
		height: 8,
		halo: 8,
		lamps: DIGITS.flatMap((n) => digit((n - (DIGITS.length + 1) / 2) * NEXT_DIGIT, String(n)))
	},
	bargraph: {
		legs: legs(...BARS.map((n) => `a${n}`), ...BARS.map((n) => `k${n}`).reverse()),
		rows: 3,
		length: 25.4,
		width: 10.16,
		height: 6.1,
		corner: 1.2,
		halo: 3.5,
		lamps: BARS.map((n) => {
			const middle = (n - (BARS.length + 1) / 2) * BAR.step;
			const [x, y] = [BAR.width / 2, BAR.height / 2];
			return {
				key: String(n),
				group: String(n),
				outline: [{ x: middle - x, y: -y }, { x: middle + x, y: -y }, { x: middle + x, y }, { x: middle - x, y }]
			};
		})
	}
};

/** The kinds that are displays with legs of their own. */
export const DISPLAY_KINDS: readonly string[] = Object.keys(DISPLAYS);

/** The package of a display, or null for a part that is not one. */
export const displayOf = (kind: string): Display | null => (Object.hasOwn(DISPLAYS, kind) ? DISPLAYS[kind] : null);

/**
 * The crack across a burnt LED of a display, in millimetres: a short zigzag
 * over its middle, from one edge of it to the other.
 */
export function crackAcross({ outline }: Lamp): Vec2[] {
	const middle = outline.reduce((sum, p) => ({ x: sum.x + p.x / outline.length, y: sum.y + p.y / outline.length }), { x: 0, y: 0 });
	return [
		{ x: -0.75, y: -0.6 },
		{ x: 0.15, y: -0.25 },
		{ x: -0.15, y: 0.25 },
		{ x: 0.75, y: 0.6 }
	].map((p) => ({ x: middle.x + p.x, y: middle.y + p.y }));
}

/** A display's outline from above, in millimetres from its middle, y down. */
export function displayOutline({ length, width, corner = 0 }: Display): Vec2[] {
	const [x, y] = [length / 2, width / 2];
	return [{ x: -x, y: -y }, { x, y: -y }, { x, y }, ...(corner ? [{ x: corner - x, y }, { x: -x, y: y - corner }] : [{ x: -x, y }])];
}
