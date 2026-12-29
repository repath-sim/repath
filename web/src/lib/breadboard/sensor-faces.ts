/**
 * What a run shows on a sensor's board of what it senses, from above, with the
 * sizes of `sensors.ts`: water on a plate or on the traces, a reed's blades, a
 * touched pad. It comes with the sensors' own code, which puts it on their
 * modules. The origin of the painter is at the middle of the module.
 */

import type { Vec2 } from '../canvas/geometry';
import type { Painter } from '../canvas/painter';
import { CONTACT_AT, comparatorSensor } from '../schematic/comparator-sensors';
import { TOUCH_KIND, WATER_KIND } from '../schematic/pad-sensors';
import { PITCH } from './board';
import { BOARD_COLOURS } from './colours';
import type { Module } from './modules';
import { HEADS, TOUCH, reedBlades, sensorPlaces, wetOn, type Plated } from './sensors';

const MM = PITCH / 2.54;

/** The blades of a reed switch on a board with so many pins. */
export function paintReed(painter: Painter, closed: boolean, count: number, colour: string): void {
	const { middle, top } = sensorPlaces('reed', count);
	const at = ({ x, y }: Vec2): Vec2 => ({ x: (middle + x) * MM, y: (top + HEADS.reed.y + y) * MM });
	for (const { from, to } of reedBlades(closed)) painter.line(at(from), at(to), { color: colour, width: 0.35 * MM * painter.viewport.scale });
}

/** The water on a sensor, `amount` from 0 to 1. */
export function paintWet(painter: Painter, sensor: Plated | 'water', amount: number, count = 4): void {
	const fill = { color: BOARD_COLOURS.water, alpha: 0.45 };
	const { rects, drops } = wetOn(sensor, amount, count);
	for (const rect of rects) painter.rect(rect, fill);
	for (const { x, y, r } of drops) painter.circle({ x, y }, r, { ...fill, alpha: 0.7 });
}

/** A ring round a pad that is touched. */
export const paintTouch = (painter: Painter, colour: string): void =>
	painter.circle({ x: 0, y: TOUCH.pad.y * MM }, (TOUCH.pad.radius + 0.7) * MM, undefined, { color: colour, width: 0.8 * MM * painter.viewport.scale });

/** What a sensor's module shows of what it senses: see `Module.sensed`. */
export const sensedOn = (kind: string): NonNullable<Module['sensed']> => (painter, params, running, ring) => {
	const sensor = comparatorSensor(kind);
	// Nothing is sensed with no run.
	const value = (key: string) => (running ? Number(params[key] ?? 0) : 0);
	if (sensor?.head === 'soil' || sensor?.head === 'rain') paintWet(painter, sensor.head, value(sensor.key), sensor.legs.length);
	if (sensor?.head === 'reed') paintReed(painter, value(sensor.key) >= CONTACT_AT, sensor.legs.length, BOARD_COLOURS.silk);
	if (kind === WATER_KIND) paintWet(painter, 'water', value('wetness'));
	if (kind === TOUCH_KIND && value('touched') >= CONTACT_AT) paintTouch(painter, ring);
};
