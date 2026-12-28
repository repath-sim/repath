/**
 * The parts that answer to light: a photoresistor, a phototransistor and a
 * photodiode. Each has a light of its own, in lux, set by hand as a pot's
 * wiper is: an LED beside one does not shine on it.
 *
 * Figures from the makers' datasheets: Senba GL55 series (GL5528), Vishay
 * 84768 (TEPT5600) and Vishay 81521 (BPW34). All give them for light of
 * illuminant A, an incandescent lamp at 2856 K.
 */

export const LDR_KIND = 'ldr';
export const PHOTOTRANSISTOR_KIND = 'phototransistor';
export const PHOTODIODE_KIND = 'photodiode';

/** What the light can be set to, in lux: from a night with no moon to direct sun. */
export const DIMMEST = 0.01;
export const BRIGHTEST = 100e3;
/** A lit room. */
export const ROOM_LUX = 200;

/** A GL5528: the middle of its 10 to 20 kΩ at 10 lx, its slope from there to 100 lx, and what it reaches in the dark. */
export const GL5528 = { r10: 15e3, gamma: 0.6, dark: 1e6 } as const;

/** The light set, kept to what the parts are given for. */
export function luxOf(value: unknown): number {
	const lux = Number(value ?? ROOM_LUX);
	return Number.isFinite(lux) ? Math.min(Math.max(lux, DIMMEST), BRIGHTEST) : ROOM_LUX;
}

/**
 * A photoresistor's resistance: a straight line on log paper through its
 * resistance at 10 lx, γ decades down for each decade of light, and never
 * over its dark resistance.
 */
export function ldrResistance(lux: number, { r10, gamma, dark }: { r10: number; gamma: number; dark: number } = GL5528): number {
	return Math.min(r10 * (lux / 10) ** -gamma, dark);
}

/**
 * A TEPT5600 as an NPN whose base is fed by light: 350 µA at 100 lx and 5 V,
 * in proportion to the light, and 3 nA in the dark. The Early voltage is the
 * slope of its curves: at 100 lx they go from 272 µA at 0.3 V to 350 µA at 5 V.
 * Two junctions of 32 pF in series are the 16 pF from collector to emitter.
 */
export const TEPT5600 = { perLux: 3.5e-6, dark: 3e-9, at: 5, beta: 200, early: 17, is: 6.73e-15, junction: 32e-12 } as const;
/** Its base-emitter voltage at 350 µA. */
const TEPT5600_VBE = 0.64;

/** The base current that light gives a TEPT5600, in amps. */
export function phototransistorBase(lux: number): number {
	const { perLux, dark, at, beta, early } = TEPT5600;
	const gain = 1 + beta * (1 + (at - TEPT5600_VBE) / early);
	return (perLux * lux + dark) / gain;
}

/**
 * A BPW34. Shorted it gives 70 µA at 1 klx, and 75 µA with 5 V across it
 * backwards: the difference is a leak that goes with the light. In the dark
 * it leaks 2 nA at 10 V. `is` puts its open voltage at 350 mV when the light
 * is worth 47 µA, and the junction goes from 70 pF at 0 V to 25 pF at 3 V.
 */
export const BPW34 = {
	perLux: 70e-9,
	leakPerLux: 1e-9,
	leakDark: 0.2e-9,
	is: 6.2e-11,
	cj0: 70e-12,
	vj: 0.439,
	m: 0.5,
	bv: 60,
	/** Bulk resistance, as every diode here has. */
	rs: 0.568
} as const;

/** A BPW34 in this light: the current it gives, and the resistance it leaks through. */
export function photodiodeIn(lux: number): { current: number; leak: number } {
	return { current: BPW34.perLux * lux, leak: 1 / (BPW34.leakDark + BPW34.leakPerLux * lux) };
}
