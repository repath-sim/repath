/**
 * The sensor modules of an Arduino kit that are an LM393 on a board: one model
 * for all ten. What is sensed puts a voltage on one side of the comparator, a
 * trimmer puts another on the other, and its open collector pulls the output
 * low, against a pull-up of 10 kΩ. One LED shows the supply, one the output.
 *
 * What is sensed is a setting and not a physics of its own: from 0 to 1 it
 * takes the sensor's side from 95 % of the supply down to 5 %, which is the way
 * soil, rain and flame go (SunFounder and Joy-IT, their pages: AO falls). A
 * reed switch and an SW-420 are contacts. A 49E Hall sensor stands at half the
 * supply and goes a third of it either way with the pole in front of it
 * (SunFounder, Hall Sensor Module: 0.86 to 4.2 V on 5 V). An MQ-2's AO rises
 * with the gas (SunFounder, Gas Sensor Module), and its heater, 29 Ω by
 * Winsen's sheet, is across the supply all the time.
 *
 * Which way the output goes is the board's: the KY boards go high on what is
 * sensed, with the LED lit (Joy-IT, KY-025 and KY-026); the soil, rain, line
 * and obstacle boards go low, with the LED lit (SunFounder, Raindrop and IR
 * Obstacle Avoidance), and the MQ-2 board with them (SunFounder, Gas Sensor); an SW-420 goes high while it is shaken (SunFounder,
 * Vibration Sensor Module) and its LED is lit at rest.
 */

import type { SensorHead } from '../breadboard/sensors';

export interface ComparatorSensor {
	head: SensorHead | 'gas';
	/** Its pins from the left of the header. */
	legs: readonly string[];
	/** The pin of its digital output. */
	output: 'DO' | 'OUT';
	/** The parameter that says how much is sensed. */
	key: string;
	/** What stands against the trimmer. */
	input: 'level' | 'closes' | 'opens' | 'hall';
	/** The output is let go while the sensor's side is above the trimmer, or below it. */
	released: 'above' | 'below';
	/** The output's LED is lit while the output is at this level. */
	lit: 'low' | 'high';
	/** The sensor's side goes up with what it senses, and not down. */
	rises?: boolean;
	/** Ohms of a heater across the supply. */
	heater?: number;
}

const KY = ['AO', 'GND', 'VCC', 'DO'] as const;
const FC = ['VCC', 'GND', 'DO', 'AO'] as const;

export const COMPARATOR_SENSORS: Readonly<Record<string, ComparatorSensor>> = {
	gassensor: { head: 'gas', legs: FC, output: 'DO', key: 'gas', input: 'level', released: 'below', lit: 'low', rises: true, heater: 29 },
	soilsensor: { head: 'soil', legs: FC, output: 'DO', key: 'wetness', input: 'level', released: 'above', lit: 'low' },
	rainsensor: { head: 'rain', legs: FC, output: 'DO', key: 'wetness', input: 'level', released: 'above', lit: 'low' },
	flamesensor: { head: 'flame', legs: KY, output: 'DO', key: 'flame', input: 'level', released: 'below', lit: 'high' },
	soundsensor: { head: 'sound', legs: KY, output: 'DO', key: 'sound', input: 'level', released: 'below', lit: 'high' },
	hallsensor: { head: 'hall', legs: KY, output: 'DO', key: 'field', input: 'hall', released: 'above', lit: 'high' },
	reedsensor: { head: 'reed', legs: KY, output: 'DO', key: 'magnet', input: 'closes', released: 'below', lit: 'high' },
	linesensor: { head: 'line', legs: FC, output: 'DO', key: 'reflection', input: 'level', released: 'above', lit: 'low' },
	obstaclesensor: { head: 'obstacle', legs: ['VCC', 'GND', 'OUT'], output: 'OUT', key: 'nearness', input: 'level', released: 'above', lit: 'low' },
	vibrationsensor: { head: 'vibration', legs: ['VCC', 'GND', 'DO'], output: 'DO', key: 'shaking', input: 'opens', released: 'above', lit: 'low' }
};

export const comparatorSensor = (kind: string): ComparatorSensor | undefined => (Object.hasOwn(COMPARATOR_SENSORS, kind) ? COMPARATOR_SENSORS[kind] : undefined);

/** A contact is made or parted from this much of its setting on. */
export const CONTACT_AT = 0.5;

/** Where the trimmer starts: a Hall board's is above the half its sensor rests at. */
export const thresholdOf = (sensor: ComparatorSensor): number => (sensor.input === 'hall' ? 0.67 : 0.5);

export const COMPARATOR = {
	/** The resistor over the sensor, and the trimmer's whole track. */
	top: 10e3,
	pot: 10e3,
	/** The pull-up of the output. */
	pull: 10e3,
	/** The output transistor, on and off: about 0.2 V at 6 mA. */
	on: 30,
	off: 1e9,
	/** Volts between its inputs that turn it, either way. */
	hysteresis: 0.005,
	/** Each LED with its resistor, about 3 mA at 5 V. */
	led: 1600,
	/** A contact closed and open. */
	closed: 1,
	open: 1e9
};

/** The share of the supply the sensor's side of the comparator stands at, for a level or a field. */
export const sensedShare = (sensor: ComparatorSensor, value: number): number => {
	if (sensor.input === 'hall') return 0.5 + 0.34 * Math.min(Math.max(value, -1), 1);
	const level = 0.9 * Math.min(Math.max(value, 0), 1);
	return sensor.rises ? 0.05 + level : 0.95 - level;
};

/**
 * The currents of its pins: each leg is an element of the netlist, `-1` where
 * the pin is the element's `a` and `1` where it is its `b`.
 */
export function comparatorFlow({ output, lit, legs, heater }: ComparatorSensor): Array<[pin: string, sign: number, series?: string]> {
	const lamp: Array<[string, number, string]> =
		lit === 'low'
			? [['VCC', -1, ':DO'], [output, 1, ':DO']]
			: [['VCC', -1, ':lamp'], ['GND', 1, ':DO']];
	const analogue: Array<[string, number, string]> = legs.includes('AO') ? [['AO', 1, ':over'], ['AO', -1, ':under']] : [];
	return [
		// The first two are the way through it.
		['VCC', -1, ':PWR'],
		['GND', 1, ':PWR'],
		['VCC', -1, ':pull'],
		[output, 1, ':pull'],
		[output, -1, ':q'],
		['GND', 1, ':q'],
		['VCC', -1, ':over'],
		['GND', 1, ':under'],
		['VCC', -1, ':pot1'],
		['GND', 1, ':pot2'],
		...lamp,
		...analogue,
		...(heater ? ([['VCC', -1, ':heater'], ['GND', 1, ':heater']] as Array<[string, number, string]>) : [])
	];
}
