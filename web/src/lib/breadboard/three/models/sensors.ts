/**
 * What stands on the sensor modules, with the sizes of `sensors.ts`: from the
 * middle of each, and heights above the top of its circuit board. What a run
 * changes is made for a state, as in `kits.ts`.
 */

import { SHAPES } from '../../modules';
import type { Rect, Vec2 } from '../../../canvas/geometry';
import { BOARD_COLOURS } from '../../colours';
import type { Plated, SensorHead } from '../../sensors';
import { INKS } from '../inks';
import { SKIN, turnTo, type Piece, type PieceMaterial, type Quat } from '../pieces';
import { MM, PCB_TOP } from '../space';
import { block, cable, chipPart, legChip, standing, type Standing } from './soldered';

/** The table, from the top of a circuit board. */
const TABLE = -PCB_TOP;
const boxOf = ({ x, y, w, h }: Rect): Standing['box'] => [x, y, x + w, y + h];
const about = (x: number, y: number, w: number, h: number): Rect => ({ x: (x - w / 2) * MM, y: (y - h / 2) * MM, w: w * MM, h: h * MM });
const slabOf = (rect: Rect, from: number, to: number, colour: string, material: PieceMaterial = 'plastic', bevel?: number): Piece => block(boxOf(rect), from, to, colour, material, bevel);

/** A turned shape: radii and heights in millimetres, its axis up or as it is turned. */
const lathe = (at: readonly [number, number, number], profile: ReadonlyArray<readonly [number, number]>, colour: string, material: PieceMaterial, quaternion?: Quat, sides = 32): Piece => ({
	shape: 'lathe',
	geometry: { profile: profile.map(([r, h]) => ({ x: r * MM, y: h * MM })), sides },
	at: { position: [at[0] * MM, at[1] * MM, at[2] * MM], ...(quaternion && { quaternion }) },
	material,
	colour
});
/** A bent leg through places in millimetres: across, up, and down the screen. */
const leg = (...path: ReadonlyArray<readonly [number, number, number]>): Piece => ({
	shape: 'tube',
	geometry: { path: path.map(([x, y, z]) => [x * MM, y * MM, z * MM]), radius: 0.25 * MM, sides: 6, capped: true },
	at: { position: [0, 0, 0] },
	material: 'metal',
	colour: INKS.tin
});

/** Out over the end of the board, and across it to the right. */
const OUTWARD = turnTo([0, 0, -1]);
const ACROSS = turnTo([1, 0, 0]);

/** A trimmer's blue block, with its rotor and the slot across it. */
function trimmer(rect: Rect): Standing {
	const [x, y] = [(rect.x + rect.w / 2) / MM, (rect.y + rect.h / 2) / MM];
	const top = SHAPES.TRIMMER_HEIGHT;
	const slot = (w: number, h: number) => slabOf(about(x, y, w, h), top, top + 0.24 * MM, '#8d939c', 'plastic');
	return standing('trimmer', boxOf(rect), 0, top + 0.24 * MM, [
		slabOf(rect, 0, top, '#2f6fd0', 'plastic', 0.3 * MM),
		lathe([x, 0, y], [[2.2, top / MM - 0.1], [2.2, top / MM + 0.2], [0, top / MM + 0.2]], '#eceef1', 'plastic', undefined, 24),
		slot(3, 0.7),
		slot(0.7, 3)
	]);
}

/** The LM393. Its legs are towards the head and towards the pins. */
function comparator(rect: Rect): Standing {
	const { x, y, w, h } = rect;
	const deep = 1 * MM;
	return standing('chip', boxOf(rect), 0, SHAPES.SO8_HEIGHT, [
		slabOf({ x, y: y + deep, w, h: h - 2 * deep }, 0.1 * MM, SHAPES.SO8_HEIGHT, BOARD_COLOURS.chip, 'plastic', 0.2 * MM),
		...[0, 1, 2, 3].flatMap((i) => [y, y + h - deep - 1].map((from) => slabOf({ x: x + w / 2 + (i - 1.5) * 1.27 * MM - 0.2 * MM, y: from, w: 0.4 * MM, h: deep + 1 }, 0, 0.45 * MM, INKS.tin, 'metal')))
	]);
}

/** A 5 mm LED on its side, out over the end of the board, its legs soldered on it. */
function lyingLed(name: string, x: number, top: number, colour: string, clear: boolean): Standing[] {
	const { rim, radius: r, length, axis } = SHAPES.HEADS.led;
	const base = top - 0.4;
	const dome = [0.4, 0.8, 1.2, 1.57].map((a) => [r * Math.cos(a), length - r + r * Math.sin(a)] as const);
	// The case hangs over the end of the board and its legs come down on it: two things, as only the first reaches under the board's top.
	return [
		standing(name, [(x - rim) * MM, (base - length) * MM, (x + rim) * MM, base * MM], (axis - rim) * MM, (axis + rim) * MM, [
			{ ...lathe([x, axis, base], [[0, 0], [rim, 0], [rim, 1], [r, 1], [r, length - r], ...dome.slice(0, -1), [0, length]], colour, clear ? 'lens' : 'gloss', OUTWARD), ...(clear && { role: 'lens', clear: true } as const) }
		]),
		standing(`${name}-legs`, [(x - rim) * MM, base * MM, (x + rim) * MM, (top + 3.2) * MM], 0, (axis + 0.25) * MM, [
			...[-1.27, 1.27].map((dx) => leg([x + dx, axis, base], [x + dx, axis, top + 1.6], [x + dx, axis * 0.6, top + 2.3], [x + dx, 0.25, top + 2.9]))
		])
	];
}

function heads(head: SensorHead, middle: number, top: number): Standing[] {
	if (head === 'flame') return lyingLed('receiver', middle, top, '#17181b', false);
	if (head === 'obstacle') {
		const half = SHAPES.HEADS.led.apart / 2;
		return [...lyingLed('receiver', middle - half, top, '#17181b', false), ...lyingLed('emitter', middle + half, top, '#8b96a3', true)];
	}
	if (head === 'sound') {
		const { radius: r, height, y } = SHAPES.HEADS.can;
		const at = [middle, 0, top + y] as const;
		return [
			standing('microphone', [(middle - r) * MM, (top + y - r) * MM, (middle + r) * MM, (top + y + r) * MM], 0, height * MM, [
				lathe(at, [[r, 0], [r, height - 0.3], [r - 0.3, height], [r - 0.9, height], [r - 0.9, height - 0.4]], INKS.steel, 'metal', undefined, 40),
				lathe(at, [[r - 0.8, height - 0.4], [r - 0.9, height - 0.15], [0, height - 0.15]], '#202125', 'plastic', undefined, 40)
			])
		];
	}
	if (head === 'hall') {
		const { w, h, thick, legs, out } = SHAPES.HEADS.hall;
		const [from, y] = [0.3, top - out - h];
		const box: Standing['box'] = [(middle - w / 2) * MM, y * MM, (middle + w / 2) * MM, (top + 2.8) * MM];
		return [
			standing('hall', box, 0, (from + thick) * MM, [
				block([box[0], box[1], box[2], (y + h) * MM], from * MM, (from + thick) * MM, BOARD_COLOURS.chip, 'plastic', 0.35 * MM),
				...[-1, 0, 1].map((i) => leg([middle + i * legs, 0.9, y + h - 0.3], [middle + i * legs, 0.9, top + 1.2], [middle + i * legs, 0.5, top + 1.9], [middle + i * legs, 0, top + 2.5]))
			])
		];
	}
	if (head === 'reed') {
		const { length, radius: r, axis, y } = SHAPES.HEADS.reed;
		const half = length / 2;
		const z = top + y;
		const bend = half + 0.2;
		return [
			standing('reed', [(middle - 6.9) * MM, (z - r) * MM, (middle + 6.9) * MM, (z + r) * MM], 0, (axis + r) * MM, [
				{ ...lathe([middle - half, axis, z], [[0, 0], [0.5, 0], [r, 0.8], [r, length - 0.8], [0.5, length], [0, length]], '#74857d', 'lens', ACROSS, 20), role: 'lens', clear: true },
				...[-1, 1].map((side) => leg([middle + side * (half - 0.3), axis, z], [middle + side * bend, axis, z], [middle + side * (bend + 0.1), axis - 0.3, z], [middle + side * (bend + 0.1), 0, z]))
			])
		];
	}
	if (head === 'line') {
		const { w, h, body, height, apart, dome, y } = SHAPES.HEADS.eye;
		const z = top + y;
		const box = boxOf(about(middle, z, w, h));
		return [
			standing('eye', box, 0, height * MM, [
				block(box, 0, body * MM, '#1c1d21', 'plastic', 0.6 * MM),
				// The wall between the two, so that one does not shine straight into the other.
				slabOf(about(middle, z, 0.5, h - 1.4), body * MM, height * MM, '#1c1d21'),
				...[-1, 1].map((side) =>
					lathe([middle + (side * apart) / 2, body, z], [[dome, 0], [dome, 0.5], [dome * 0.88, 1.2], [dome * 0.55, 1.75], [0, 2]], side > 0 ? '#7f8fe0' : '#2a2b30', 'gloss', undefined, 24)
				)
			])
		];
	}
	if (head === 'vibration') {
		const { length, radius: r, y } = SHAPES.HEADS.shaken;
		const [half, z] = [length / 2, top + y];
		return [
			standing('switch', [(middle - half) * MM, (z - r) * MM, (middle + half) * MM, (z + r) * MM], 0, 2 * r * MM, [
				lathe([middle - half, r, z], [[0, 0], [r - 0.4, 0], [r, 0.4], [r, 1.6], [r - 0.15, 1.8], [r - 0.15, length - 1.8], [r, length - 1.6], [r, length - 0.4], [r - 0.4, length], [0, length]], '#4a9be8', 'gloss', ACROSS)
			])
		];
	}
	return [];
}

/** The plug on each end of the wires, and the plate. */
function plated(head: Plated, count: number): Standing[] {
	const { middle, top } = SHAPES.sensorPlaces(head, count);
	const { outline, bounds, tracks, pins } = SHAPES.platePlaces(head, count);
	const { thick, bodyColour, track } = SHAPES.PLATES[head];
	const face = TABLE + thick * MM;
	const plug = (name: string, x: number, y: number, from: number) => {
		const rect = about(x, y, ...SHAPES.PLUG);
		return standing(name, boxOf(rect), from, from + 3 * MM, [slabOf(rect, from, from + 3 * MM, BOARD_COLOURS.header, 'plastic', 0.25 * MM)]);
	};
	return [
		standing('plate', boxOf(bounds), TABLE, face + 0.06 * MM, [
			{ shape: 'extrude', geometry: { outline: [...outline], depth: thick * MM }, at: { position: [0, TABLE, 0] }, material: 'plastic', colour: bodyColour },
			...tracks.map((rect) => slabOf(rect, face - SKIN, face + 0.06 * MM, track, 'gloss'))
		]),
		plug('plug', middle, top + 1.8, 0),
		plug('plate-plug', (pins[0].x + pins[1].x) / 2 / MM, pins[0].y / MM, face),
		...SHAPES.plateWires(head, count).map(({ way, colour }, i) => cable(`wire-${i}`, way, 1.6 * MM, face + 1.6 * MM, face + 1 * MM, 0.6 * MM, colour))
	];
}

/** What stands on a sensor with so many pins. The blades of a reed switch are `reedPieces`. */
export function sensorStanding(head: SensorHead, count: number): Standing[] {
	const { middle, top, trimmer: pot, chip, small } = SHAPES.sensorPlaces(head, count);
	return [
		trimmer(pot),
		comparator(chip),
		...small.map(({ x, y }, i) => chipPart(`small-${i}`, x, y, i % 3 === 1 ? INKS.ceramic : INKS.black, true)),
		...(head === 'soil' || head === 'rain' ? plated(head, count) : heads(head, middle, top))
	];
}

/** The blades in a reed switch: together when it is closed. */
export function reedPieces(closed: boolean, count: number): Piece[] {
	const { middle, top } = SHAPES.sensorPlaces('reed', count);
	const { axis, y } = SHAPES.HEADS.reed;
	return SHAPES.reedBlades(closed).map(({ from, to }): Piece => {
		const [dx, dz] = [to.x - from.x, to.y - from.y];
		const half = -Math.atan2(dz, dx) / 2;
		return {
			shape: 'box',
			geometry: { size: [Math.hypot(dx, dz) * MM, 0.3 * MM, 0.3 * MM] },
			at: { position: [(middle + (from.x + to.x) / 2) * MM, axis * MM, (top + y + (from.y + to.y) / 2) * MM], quaternion: [0, Math.sin(half), 0, Math.cos(half)] },
			material: 'plastic',
			role: 'cap',
			// Light, to be seen through the glass.
			colour: '#f4f6f9'
		};
	});
}

/** The can of an MQ-2, with a fold for each wire of its mesh. */
export function gasStanding(count: number): Standing[] {
	const { radius: r, rim, step, mesh, height, y } = SHAPES.GAS;
	const middle = count % 2 ? 0 : -1.27;
	const at = [middle, 0, y] as const;
	const folds = Array.from({ length: 27 }, (_, i) => {
		const t = i / 26;
		return [mesh[0] + (mesh[1] - mesh[0]) * t - (i % 2 ? 0.14 : 0), step[1] + (height - 0.5 - step[1]) * t] as const;
	});
	const top = Array.from({ length: 21 }, (_, i) => [(mesh[1] - 0.5) * (1 - i / 20), height - (i % 2 ? 0.1 : 0)] as const);
	return [
		standing('sensor', [(middle - r) * MM, (y - r) * MM, (middle + r) * MM, (y + r) * MM], 0, height * MM, [
			lathe(at, [[r - 0.3, 0], [r, 0.3], [r, rim - 0.5], [r - 0.5, rim], [step[0] + 0.3, rim], [step[0], rim + 0.3], [step[0], step[1]], [mesh[0] - 0.4, step[1]]], INKS.steel, 'metal', undefined, 48),
			lathe(at, [...folds, ...top], '#868b94', 'plastic', undefined, 40)
		])
	];
}

export function waterStanding(): Standing[] {
	const chip = about(-5.5, 18, 2.6, 2.9);
	return [
		...SHAPES.waterTracks().map((rect, i) => standing(`track-${i}`, boxOf(rect), 0, 0.06 * MM, [slabOf(rect, -SKIN, 0.06 * MM, '#d3d7dc', 'gloss')])),
		legChip('transistor', boxOf(chip), 2),
		chipPart('small-0', 0, 17 * MM, INKS.black),
		chipPart('small-1', 0, 19.6 * MM, INKS.black)
	];
}

export function touchStanding(): Standing[] {
	return [legChip('chip', boxOf(SHAPES.TOUCH.chip), 3), chipPart('small-0', -6 * MM, 9 * MM, INKS.ceramic), chipPart('small-1', 6 * MM, 9 * MM, INKS.black)];
}

/** A ring round a pad that is touched, as a held key has. */
export function touchMarks(touched: boolean, colour: string): Piece[] {
	const { y, radius: r } = SHAPES.TOUCH.pad;
	return touched ? [lathe([0, 0, y], [[r + 0.3, 0.02], [r + 1.1, 0.02], [r + 1.1, 0.3], [r + 0.3, 0.3], [r + 0.3, 0.02]], colour, 'mark', undefined, 40)] : [];
}

/** The water on a sensor: a clear film as far as it has come up, or drops. */
export function wetPieces(sensor: Plated | 'water', amount: number, count = 4): Piece[] {
	const { rects, drops } = SHAPES.wetOn(sensor, amount, count);
	const face = sensor === 'water' ? 0 : TABLE + SHAPES.PLATES[sensor].thick * MM;
	const colour = BOARD_COLOURS.waterLens;
	const drop = ({ x, y, r }: Vec2 & { r: number }): Piece => ({
		shape: 'sphere',
		geometry: { radius: r, dome: true, squash: [1, 0.5, 1], coarse: true },
		at: { position: [x, face + 0.06 * MM, y] },
		material: 'lens',
		role: 'lens',
		clear: true,
		colour
	});
	return [...rects.map((rect): Piece => ({ ...slabOf(rect, face + 0.08 * MM, face + 0.7 * MM, colour, 'lens', 0.2 * MM), role: 'lens', clear: true })), ...drops.map(drop)];
}
