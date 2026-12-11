/**
 * A resistor's colour bands, worked out from its value and tolerance, so a
 * band changes when the value does. Reading them is half of what a beginner
 * has to learn.
 *
 * Four bands for 5 % and wider, two digits and a multiplier; five for 2 % and
 * closer, three digits, as precision resistors are printed.
 */

export type BandColour =
	| 'black'
	| 'brown'
	| 'red'
	| 'orange'
	| 'yellow'
	| 'green'
	| 'blue'
	| 'violet'
	| 'grey'
	| 'white'
	| 'gold'
	| 'silver';

const DIGITS: readonly BandColour[] = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'];

/** Each tolerance band, closest first, by the percent it promises. */
const TOLERANCES: ReadonlyArray<readonly [number, BandColour]> = [
	[0.05, 'grey'],
	[0.1, 'violet'],
	[0.25, 'blue'],
	[0.5, 'green'],
	[1, 'brown'],
	[2, 'red'],
	[5, 'gold'],
	[10, 'silver']
];

/** How each band is painted. */
export const BAND_INK: Readonly<Record<BandColour, string>> = {
	black: '#1c1c1c',
	brown: '#7b4a1e',
	red: '#c62828',
	orange: '#ef7d1a',
	yellow: '#f2d024',
	green: '#2e8b3e',
	blue: '#2a5bd7',
	violet: '#8040b8',
	grey: '#8a8a8a',
	white: '#f2f2f2',
	gold: '#c9a43a',
	silver: '#b8bcc2'
};

export interface Bands {
	/** The digits, then the multiplier, read from the left. */
	value: BandColour[];
	/** Set apart at the right end; none past 10 %, as on a 20 % part. */
	tolerance: BandColour | null;
}

/**
 * The bands for a resistance in ohms and a tolerance in percent; null for a
 * value no bands can print. A tolerance between two bands gets the wider one,
 * which is what it is held to.
 */
export function resistorBands(ohms: number, tolerance: number): Bands | null {
	if (!(ohms > 0) || !Number.isFinite(ohms)) return null;
	const band = TOLERANCES.find(([percent]) => tolerance <= percent + 1e-9)?.[1];
	const digits = tolerance <= 2 + 1e-9 ? 3 : 2;
	let exponent = Math.floor(Math.log10(ohms)) - (digits - 1);
	let significant = Math.round(ohms / 10 ** exponent);
	if (significant >= 10 ** digits) {
		significant = Math.round(significant / 10);
		exponent += 1;
	}
	// Silver is a hundredth and white a thousand million: nothing past either.
	if (exponent < -2 || exponent > 9) return null;
	const multiplier: BandColour = exponent === -1 ? 'gold' : exponent === -2 ? 'silver' : DIGITS[exponent];
	const shown = String(significant).padStart(digits, '0').split('').map((d) => DIGITS[Number(d)]);
	return { value: [...shown, multiplier], tolerance: band ?? null };
}
