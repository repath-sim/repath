/**
 * LEDs: what colour one is, how brightly it lights, and when it lets the smoke out.
 *
 * The electrical part is an ordinary diode, so the engine needs no LED of its
 * own. What separates a red one from a blue one is the forward voltage, and that
 * falls out of the diode equation once the saturation current is chosen to put
 * the knee in the right place. The table below is therefore written the way a
 * datasheet is — a forward voltage at a rated current — and the model parameters
 * are derived from it rather than tuned until the waveform looked plausible.
 *
 * # Burning out
 *
 * Driven past its rating an LED dies, and forgetting the series resistor is the
 * most common way anyone kills one. That is modelled in the engine, inside the
 * transient loop, rather than read off the waveforms afterwards — so a part that
 * fails at 3 ms is open for the rest of the run and everything downstream of it
 * is the circuit that actually exists from then on, not the circuit that would
 * have been had it survived.
 *
 * All this file does with a failure is look up which drawn instance the engine
 * is talking about. The rule that decides it lives in `semiconductor.rs`.
 *
 * One thing still missing: reverse breakdown. Real LEDs break down a few volts
 * backwards and die of that too; here they simply block.
 */

import { LEDMATRIX_KIND } from './led-matrix';
import type { TransientRun } from '$lib/engine';
import { ELECTROLYTIC_KIND } from './electrolytic';
import { chipOf, type Instance, type Schematic } from './model';

export interface LedColour {
	value: string;
	label: string;
	/** Forward voltage at the rated current, as a datasheet quotes it. */
	vf: number;
	/** What it emits, as canvas rgb channels. */
	rgb: readonly [number, number, number];
}

/**
 * The current every forward voltage below is quoted at.
 *
 * 20 mA is what almost every indicator LED is specified at: the datasheet's
 * test current, the point the I-V curve is fitted through, and the current an
 * LED is drawn at full brightness.
 */
export const TEST_CURRENT = 0.02;

/**
 * The default rating: the continuous forward current a 5 mm indicator LED's
 * absolute maximum allows.
 *
 * Not the 20 mA it is tested at. A datasheet prints both, and the test current
 * is the comfortable one, not the limit: a red LED on 9 V through 330 Ω
 * carries 21 mA all its life on a bench, and with the test current standing in
 * for the limit it burnt out here in 43 ms.
 */
export const RATED = 0.03;

/** Bulk resistance, as every diode here has. */
const RS = 0.568;

/**
 * How fast the forward drop falls as the part warms, V/K, at a fixed current:
 * the −2 mV/K indicator LED datasheets print. Matches the engine's
 * `LED_TEMPCO`.
 */
const TEMPCO = -2e-3;

/** Temperature exponent of the saturation current, the engine's `XTI`. */
const XTI = 3;

/**
 * The eight LEDs in a seven-segment digit, in the order every datasheet lists.
 *
 * `a` is the top bar and the rest go clockwise from it, `g` is the middle and
 * `dp` is the point. The order is what the pin names, the drawing and the
 * netlist all agree on, so it lives here rather than being written out three
 * times.
 */
export const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;

export type Segment = (typeof SEGMENTS)[number];

/**
 * The bars of a bar graph, numbered from one the way its pins are.
 *
 * Numbers rather than letters, because a bar graph is read as a quantity: bar
 * seven is the seventh step up the scale, and the pin that lights it says so.
 */
export const BARS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export const LED_COLOURS: readonly LedColour[] = [
	{ value: 'red', label: 'Red', vf: 1.9, rgb: [255, 78, 62] },
	{ value: 'amber', label: 'Amber', vf: 2.05, rgb: [255, 168, 48] },
	{ value: 'green', label: 'Green', vf: 2.2, rgb: [88, 232, 116] },
	{ value: 'blue', label: 'Blue', vf: 3.0, rgb: [86, 152, 255] },
	{ value: 'white', label: 'White', vf: 3.1, rgb: [236, 242, 255] }
];

/** Emission coefficient. Sets the slope: about 120 mV per decade of current. */
const N = 2;
/** Room temperature, matching the rest of the device models. */
const TEMP = 300.15;
const VT = 8.617333262e-5 * TEMP;

export const RGB_KIND = 'rgbled';

/** One LED of an RGB one. */
export interface RgbChannel {
	/** The leg it has to itself, and what it is called. */
	key: 'red' | 'green' | 'blue';
	vf: number;
	rgb: readonly [number, number, number];
}

/**
 * The three LEDs in a 5 mm RGB one, as China Young Sun's YSL-R596CR3G4B5C-C10
 * has them: 2.0, 3.2 and 3.2 V at 20 mA. The green is not the one of a green
 * LED: it is of the blue one's stuff, purer and with a higher drop.
 */
export const RGB_CHANNELS: readonly RgbChannel[] = [
	{ key: 'red', vf: 2.0, rgb: [255, 48, 38] },
	{ key: 'green', vf: 3.2, rgb: [44, 255, 84] },
	{ key: 'blue', vf: 3.2, rgb: [48, 88, 255] }
];

/** What RS PRO's 0588791, another of the kind, takes in each colour without end. The first gives 20 mA as its most. */
export const RGB_RATED = 0.025;

/** How the eye has light: a channel of a colour is the light in it to this. */
const GAMMA = 2.2;

/**
 * What three lights are together in one lens, from how lit each is: a colour
 * at its full, and how much of it. Null in the dark. The light is what adds,
 * not the numbers of the colours: red and green as strong as each other are
 * yellow, and all three nearly white.
 */
export function mixedLight(levels: readonly number[]): { rgb: [number, number, number]; lit: number } | null {
	const lit = Math.max(...levels);
	if (!(lit > 0)) return null;
	const sum = [0, 1, 2].map((i) => RGB_CHANNELS.reduce((all, { rgb }, k) => all + levels[k] ** GAMMA * (rgb[i] / 255) ** GAMMA, 0));
	const full = Math.max(...sum);
	const [r, g, b] = sum.map((light) => Math.round(255 * (light / full) ** (1 / GAMMA)));
	return { rgb: [r, g, b], lit };
}

/** The name of an LED of an RGB one in the netlist: the first has the part's own, as a digit's does. */
export const rgbElement = (name: string, key: RgbChannel['key']): string => (key === RGB_CHANNELS[0].key ? name : `${name}:${key}`);

/** Whether a leg of an RGB LED with nothing on it is a colour that is not used, and not one that was forgotten: another is. */
export const spareColour = (pin: string, open: (pin: string) => boolean): boolean =>
	pin !== 'common' && RGB_CHANNELS.some(({ key }) => key !== pin && !open(key));

/** What an RGB LED gives at an instant, less the colours of it that have burnt. */
export function rgbLight(id: string, currents: ReadonlyMap<string, number>, burnt: (key: string) => boolean): ReturnType<typeof mixedLight> {
	return mixedLight(RGB_CHANNELS.map(({ key }) => (burnt(`${id}:${key}`) ? 0 : lightLevel(currents.get(`${id}:${key}`) ?? 0))));
}

/**
 * An infrared LED, Vishay's TSAL6200: 1.35 V at 100 mA, its continuous limit,
 * and about 1.2 V at 20 mA (vishay.com/docs/81010/tsal6200.pdf). Its light is
 * not seen: the colour is what a camera shows of it. Only the plain LED has
 * it, so it is not among `LED_COLOURS`.
 */
export const INFRARED_LED: LedColour = { value: 'infrared', label: 'Infrared', vf: 1.2, rgb: [122, 92, 200] };
export const INFRARED_RATED = 0.1;

const BY_VALUE = new Map([...LED_COLOURS, INFRARED_LED].map((c) => [c.value, c] as const));

/** The named colour, falling back to red rather than throwing on an old file. */
/**
 * Where each bar of the digit sits, in the symbol's own coordinates.
 *
 * Drawn as thick strokes rather than the tapered hexagons a real display has:
 * at the size a schematic symbol is read, the taper is a couple of pixels and
 * the shape is unmistakable without it. The point is a dot, and it is off to
 * the right of the digit where a real one is.
 */
export const SEGMENT_SHAPES: Readonly<Record<Segment, readonly [number, number, number, number]>> = {
	a: [-18, -35, 10, -35],
	b: [14, -31, 14, -4],
	c: [14, 4, 14, 31],
	d: [-18, 35, 10, 35],
	e: [-22, 4, -22, 31],
	f: [-22, -31, -22, -4],
	g: [-18, 0, 10, 0],
	// The decimal point, as a zero-length stroke: a round cap makes it a dot. Off
	// to the right of the digit, which is why the digit itself sits left of centre
	// rather than in the middle of the package.
	dp: [26, 35, 26, 35]
};

/**
 * The digits of a four-digit display, numbered from the left the way its
 * digit pins are.
 */
export const DIGITS = [1, 2, 3, 4] as const;

/** Each digit is the single one's, shrunk to this and set this far apart. */
const DIGIT_SCALE = 0.75;
const DIGIT_PITCH = 40;

/** One bar of one digit of the four-digit display, in the symbol's coordinates. */
export function digitSegment(
	digit: number,
	segment: Segment
): readonly [number, number, number, number] {
	const centre = (digit - (DIGITS.length + 1) / 2) * DIGIT_PITCH;
	const [x1, y1, x2, y2] = SEGMENT_SHAPES[segment];
	return [centre + x1 * DIGIT_SCALE, y1 * DIGIT_SCALE, centre + x2 * DIGIT_SCALE, y2 * DIGIT_SCALE];
}

export function ledColour(value: unknown): LedColour {
	return BY_VALUE.get(String(value ?? '')) ?? LED_COLOURS[0];
}

/**
 * Diode model parameters for a colour.
 *
 * Inverting `vf = n·Vt·ln(i/is)` for `is` is what makes the table above readable:
 * change the quoted forward voltage and the curve moves to match, with no second
 * number to keep in step by hand.
 */
export function ledDiodeModel(
	value: unknown,
	rated: number
): { is: number; n: number; bv: null; rs: number; temp: number; rated: number; eg: number } {
	return ledModelAt(ledColour(value).vf, rated);
}

/** The same for an LED that drops `vf` at the test current. */
export function ledModelAt(vf: number, rated: number): ReturnType<typeof ledDiodeModel> {
	// The curve is anchored at the fixed test current, never at `rated`. The
	// rating says how much abuse the part takes, and raising it to keep a circuit
	// alive must not quietly move the forward voltage and change how much current
	// that circuit draws in the first place. The bulk resistance's share of the
	// drop comes off first, so the quoted voltage is what the part drops at the
	// quoted current, terminals to terminals.
	const junction = vf - TEST_CURRENT * RS;
	return {
		is: TEST_CURRENT * Math.exp(-junction / (N * VT)),
		n: N,
		bv: null,
		rs: RS,
		temp: TEMP,
		rated,
		eg: activationEnergy(vf)
	};
}

/**
 * The activation energy that makes the drop fall by `TEMPCO` a kelvin.
 *
 * The saturation current's temperature law puts the slope of the drop, at a
 * fixed current, at `(vf − eg − XTI·Vt) / T`; this is that solved for `eg`.
 * Left at silicon's 1.11 eV, an LED whose drop sits above the gap would get
 * a higher drop as it warmed, the opposite of every real one.
 */
function activationEnergy(vf: number): number {
	return vf - XTI * VT - TEMPCO * TEMP;
}

/** What this LED is rated for, in amps. */
export function ledRating(instance: Instance): number {
	const rated = Number(instance.params.imax);
	return Number.isFinite(rated) && rated > 0 ? rated : RATED;
}

/**
 * How bright an LED looks carrying a given forward current.
 *
 * Light output is close to linear in current, but the eye's response is not:
 * a fifth of the current still reads as about half the brightness. The power law
 * is what keeps a dim LED visibly lit instead of looking switched off.
 *
 * `full` is the current drawn at full brightness: the test current for an LED,
 * since light is a matter of current and not of how much abuse the part is
 * rated for — raising a rating must not dim a lamp that carries the same.
 *
 * Allowed past 1 so an LED being overdriven blazes for the moment before it goes
 * — which is the warning the animation exists to give.
 */
export function brightness(current: number, full: number = TEST_CURRENT): number {
	if (!(current > 0) || !(full > 0)) return 0;
	return Math.min((current / full) ** 0.45, 1.6);
}

/** Below this an LED's brightness is a leakage current, not a light. */
export const LIGHT_FLOOR = 0.05;

/**
 * How lit an LED is shown for a current: its brightness, or 0 below the
 * floor. Drawing less would put a permanent smudge on every LED in the
 * circuit, lit or not. Every view of a light asks this.
 */
export function lightLevel(current: number): number {
	const lit = brightness(current);
	return lit < LIGHT_FLOOR ? 0 : lit;
}

/** Warm white, the colour of a filament rather than of a junction. */
export const FILAMENT: readonly [number, number, number] = [255, 204, 120];

/**
 * How lit a filament lamp is shown for a current, either way: measured against
 * the current it draws at its rating, so a bulb run at its rated voltage is
 * fully lit and one on half of it is visibly dim. The same curve as an LED's,
 * which is close enough for a glow, and the same floor.
 */
export function lampLevel(current: number, params: Readonly<Record<string, unknown>>): number {
	const lit = brightness(Math.abs(current), Number(params.power) / Number(params.voltage));
	return lit < LIGHT_FLOOR ? 0 : lit;
}

/**
 * Ink for an LED symbol that is not lit.
 *
 * A hint about which one it is, not the light itself: pulled most of the way to
 * grey and then lifted back to the lightness every other symbol is drawn at, so
 * a blue LED is no dimmer on the page than a white one and neither competes with
 * the glow that appears once current is actually flowing.
 *
 * Derived from the emitted colour rather than mixed against the theme, which
 * would mean parsing a CSS custom property to find out what grey to aim at.
 */
export function ledInk(value: unknown): string {
	const [r, g, b] = ledColour(value).rgb;
	const luminance = (c: readonly number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
	const grey = luminance([r, g, b]);
	const muted = [r, g, b].map((c) => c + (grey - c) * 0.55);
	const lift = 205 / Math.max(luminance(muted), 1);
	const out = muted.map((c) => Math.round(Math.min(c * lift, 255)));
	return `rgb(${out[0]}, ${out[1]}, ${out[2]})`;
}

export interface Burnout {
	instanceId: string;
	/** What to call it: the part's name, and which of its LEDs for a package of several. */
	name: string;
	/**
	 * Which LED of a display or bar graph went, as the drawing keys its bars:
	 * `b`, `3g`, `7`. Absent for a part that is one LED, or a fuse.
	 */
	segment?: string;
	/** The die that went, of a part with two of different colours. */
	colour?: string;
	/** An LED burns out; a fuse blows, and was meant to; an electrolytic opens at its top. */
	kind: 'led' | 'fuse' | 'capacitor';
	/** What ruined a capacitor: it was the wrong way round, or over its rating. */
	cause?: 'reverse' | 'surge';
	/** Simulated time at which the overcurrent finished it off. */
	time: number;
	/** Largest forward current reached up to that moment. */
	peak: number;
	rated: number;
}

/**
 * The parts that are several LEDs in one package, each with the name of the
 * LED the netlist gives the plain instance name to and how to say which one a
 * suffix is. A failure is reported per diode, so `DS1:b` is segment b of DS1
 * and plain `DS1` its segment a.
 */
const PACKAGES: Readonly<Record<string, { first: string; describe: (key: string) => string }>> = {
	[RGB_KIND]: { first: RGB_CHANNELS[0].key, describe: (key) => key },
	display7: { first: SEGMENTS[0], describe: (key) => `segment ${key}` },
	display7x4: {
		first: `${DIGITS[0]}${SEGMENTS[0]}`,
		describe: (key) => `digit ${key[0]}, segment ${key.slice(1)}`
	},
	bargraph: { first: String(BARS[0]), describe: (key) => `bar ${key}` },
	[LEDMATRIX_KIND]: { first: '11', describe: (key) => `row ${key[0]}, column ${key[1]}` }
};

/**
 * Which drawn parts the engine destroyed, soonest first.
 *
 * The deciding is already done — it happened inside the transient loop, where
 * the part went open and the rest of the run carried on without it. This only
 * matches the names the engine reports back to the instances on the canvas, so
 * the drawing can char the right symbol.
 *
 * A display or a bar graph is a package of LEDs, and each of them burns on its
 * own: a segment driven with no resistor goes, and its neighbours with one do
 * not. Those are reported one LED at a time, with the bar that went.
 *
 * A failure the schematic no longer has a part for is dropped rather than
 * reported against nothing: results outlive edits, so a run can be describing a
 * component that has since been deleted or renamed.
 */
/** A chip with an LED inside that lights a transistor: it burns as an LED does. */
const coupled = (kind: string): boolean => !!chipOf(kind)?.analog?.some((block) => block.kind === 'coupler');

export function findBurnouts(schematic: Schematic, run: TransientRun): Burnout[] {
	const byName = new Map(
		schematic.instances
			.filter((i) => i.kind === 'led' || i.kind === 'bicolour' || i.kind === 'fuse' || i.kind === ELECTROLYTIC_KIND || i.kind in PACKAGES || coupled(i.kind))
			.map((i) => [i.name, i] as const)
	);

	const out: Burnout[] = [];
	for (const failure of run.failures) {
		const colon = failure.name.lastIndexOf(':');
		const whole = byName.get(failure.name);
		const instance = whole ?? (colon > 0 ? byName.get(failure.name.slice(0, colon)) : undefined);
		if (!instance) continue;
		const pack = PACKAGES[instance.kind];
		const burnout: Burnout = {
			instanceId: instance.id,
			name: failure.name,
			kind: instance.kind === 'fuse' ? 'fuse' : 'led',
			time: failure.time,
			peak: failure.peak,
			rated: failure.rated
		};
		if (pack) {
			const segment = whole ? pack.first : failure.name.slice(colon + 1);
			burnout.segment = segment;
			burnout.name = `${instance.name} ${pack.describe(segment)}`;
		}
		// One lens: whichever of its two goes first is the part gone.
		if (instance.kind === 'bicolour') {
			if (out.some((other) => other.instanceId === instance.id)) continue;
			burnout.name = instance.name;
			burnout.colour = failure.name.endsWith(':green') ? 'green' : 'red';
		}
		// The LED inside a chip goes by the chip's name, not by the name of its device.
		if (coupled(instance.kind)) burnout.name = instance.name;
		if (instance.kind === ELECTROLYTIC_KIND) {
			// Once: a supply that swings can do it both ways.
			if (out.some((other) => other.instanceId === instance.id)) continue;
			burnout.kind = 'capacitor';
			burnout.name = instance.name;
			burnout.cause = failure.name.endsWith(':reverse') ? 'reverse' : 'surge';
		}
		out.push(burnout);
	}
	return out;
}

/**
 * The burnouts by what the drawing looks them up by: a whole part by its
 * instance id, one LED of a package by the id and its bar, `id:b`, which is
 * the key its current is under in a frame.
 */
export function burnoutsById(list: readonly Burnout[]): Map<string, Burnout> {
	return new Map(list.map((b) => [burnoutKey(b), b] as const));
}

/** Where a burnout is filed: unique per LED, so two segments of one digit are two. */
export function burnoutKey(burnout: Burnout): string {
	return burnout.segment === undefined ? burnout.instanceId : `${burnout.instanceId}:${burnout.segment}`;
}
