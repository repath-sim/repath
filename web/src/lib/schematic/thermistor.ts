/**
 * NTC thermistors: a resistance that falls as they warm.
 *
 * An MF52 is sold by its resistance at 25 °C and its B, 3950 K from 25 °C to
 * 50 °C, and the equation of those two is all its datasheet gives. Vishay's
 * NTCLE100E3 (document 29049) comes with a curve, which is what it follows
 * here: a sketch that uses B on one is off as it is on the bench, by 0.8 °C
 * at 0 °C.
 *
 * It is at the temperature set by hand, or at the circuit's. The heat of its
 * own current is not in it: 2 mW for each degree in an MF52, so 0.3 °C in a
 * divider with 10 kΩ on 5 V.
 */

export const THERMISTOR_KIND = 'thermistor';

export interface Thermistor {
	/** Ohms at 25 °C. */
	r25: number;
	/** The B of the equation, in kelvin. */
	beta: number;
	/** ln(R / R25) = A + B/T + C/T² + D/T³, where the maker gives it. */
	curve?: readonly [number, number, number, number];
}

export const THERMISTORS: Readonly<Record<string, Thermistor>> = {
	MF52: { r25: 10e3, beta: 3950 },
	NTCLE100E3103: { r25: 10e3, beta: 3977, curve: [-14.6337, 4791.842, -115334, -3.730535e6] },
	NTCLE100E3104: { r25: 100e3, beta: 4190, curve: [-16.0349, 5459.339, -191141, -3.328322e6] }
};

const ZERO = 273.15;
const ROOM = ZERO + 25;

/** The range Vishay gives its curve for, which holds an MF52's too. */
export const THERMISTOR_COLDEST = -40;
export const THERMISTOR_HOTTEST = 125;

/** The thermistor a part is: one of the list, or the two figures typed for it. */
export function thermistorOf(params: Readonly<Record<string, unknown>>): Thermistor {
	const known = THERMISTORS[String(params.part ?? 'MF52')];
	if (known) return known;
	const [r25, beta] = [Number(params.r25), Number(params.beta)];
	return { r25: r25 > 0 ? r25 : THERMISTORS.MF52.r25, beta: beta > 0 ? beta : THERMISTORS.MF52.beta };
}

export function thermistorResistance({ r25, beta, curve }: Thermistor, celsius: number): number {
	const kelvin = Math.max(celsius + ZERO, 1);
	if (!curve) return r25 * Math.exp(beta * (1 / kelvin - 1 / ROOM));
	const [a, b, c, d] = curve;
	return r25 * Math.exp(a + b / kelvin + c / kelvin ** 2 + d / kelvin ** 3);
}

/** The temperature it is at, in °C: its own, or that of a circuit at `circuit`. */
export function thermistorCelsius(params: Readonly<Record<string, unknown>>, circuit: number): number {
	const own = Number(params.celsius ?? 25);
	return params.at === 'circuit' || !Number.isFinite(own) ? circuit : own;
}
