/**
 * The parts that plug into a board, as pieces made from where their legs
 * are: a leg is in its hole by construction.
 *
 * Sizes are the real parts' sizes, in millimetres. Colours and values come
 * from where the flat view takes them: the bands from `resistorBands`, an
 * LED's colour from `lensInk`.
 */

import type { Vec2 } from '../../../canvas/geometry';
import type { Instance, Point } from '../../../schematic/model';
import { BAND_INK, resistorBands } from '../../bands';
import * as bodies from '../../bodies';
import { isCarried } from '../../carriers';
import { caseOf } from '../../cases';
import { flangeOutline } from '../../bodies';
import { BOARD_COLOURS, JUMPER_INK, lensColour, lensInk } from '../../colours';
import { diodeCase } from '../../diode';
import { dipOf } from '../../dip';
import { displayOf } from '../../displays';
import { caseKind, to92Lines } from '../../footprints';
import { PLATE_LEAN, probeName, probePlate, type Plate } from '../../flags';
import { BATTERY_BODY, batterySnaps } from '../../table';
import { INKS } from '../inks';
import { MARK_ASPECT, MARK_INK, capacitorCode, digitLabel, label, markLabel, probePrintName, voltageGlyphs } from '../labels';
import { SKIN, shadow, slab, turnTo, upright, wire, type Piece } from '../pieces';
import { MM, type Vec3 } from '../space';
import { family } from '../families';
import { SHADOW_MARGIN } from './board';
import { chipPieces } from './dip';
import { carrierPieces } from './carrier';
import { displayPieces } from './display';
import { pluggedPieces } from './holder';
import { leadPath, plugPieces, wireTube } from './jumper';
import { INTO, LEG, along, facing, leg, mid, type LegPoint } from './legs';

/** What a model needs besides its legs. */
export interface PartSite {
	/** Where a battery's block lies. */
	body?: Point;
	/** How high the surface is under a table point: what a battery's lead lies on. */
	ground?: (x: number, z: number) => number;
	/** Where jumpers are plugged in: a bare leg that passes over one is pushed to its side. */
	plugs?: readonly Point[];
	/** How far a case that stands on its legs is leaned from its place over them. */
	lean?: Point;
	/** How a probe's flag stands. */
	plate?: Plate;
}

/**
 * How near the middle of a hole a leg can pass before the sleeve in it is in
 * the way, how high that reaches, and how far along the leg the push lasts.
 */
const PLUG = { near: 1.5 * MM, top: 6 * MM, full: 1.4 * MM, gone: 2.6 * MM, end: 0.8 * MM, step: 0.4 * MM };
/** Sleeves this near each other along a leg, two holes, are passed in one bend. */
const PASS = 6 * MM;

/** A leg's path, bent round the jumpers in the holes it passes over, as a bare leg is pushed aside: a thick one further. Its ends stay. */
function giveWay(path: Vec3[], plugs: readonly Point[], radius: number): Vec3[] {
	const near = PLUG.near + radius - LEG.radius;
	// It has further to go in the same length, so it starts nearer its ends.
	const free = (PLUG.end * LEG.radius) / radius;
	const foot = Math.min(path[0][1], path[path.length - 1][1]);
	const points: Vec3[] = [path[0]];
	for (let i = 1; i < path.length; i++) {
		const [a, b] = [path[i - 1], path[i]];
		const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / PLUG.step));
		for (let k = 1; k <= steps; k++) points.push([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps, a[2] + ((b[2] - a[2]) * k) / steps]);
	}
	// How far along the leg each point is, seen from above.
	const along = [0];
	for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]));
	const total = along[along.length - 1];

	const pushes = plugs.flatMap((plug) => {
		let nearest: { at: number; by: number; x: number; z: number } | null = null;
		let least = near;
		for (let i = 1; i < points.length; i++) {
			const [a, b] = [points[i - 1], points[i]];
			const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
			const length = Math.hypot(dx, dz);
			if (length < 1e-9) continue;
			const t = Math.max(0, Math.min(1, ((plug.x - a[0]) * dx + (plug.y - a[2]) * dz) / (length * length)));
			const away = Math.hypot(plug.x - a[0] - t * dx, plug.y - a[2] - t * dz);
			const at = along[i - 1] + t * length;
			if (away >= least || at < free || at > total - free || a[1] - foot >= PLUG.top) continue;
			least = away;
			// To the side of the leg away from the hole: straight under it, to one.
			const side = (plug.x - a[0]) * dz - (plug.y - a[2]) * dx > 0 ? -1 : 1;
			nearest = { at, by: near - away, x: (side * dz) / length, z: (-side * dx) / length };
		}
		return nearest ? [nearest] : [];
	});
	if (pushes.length === 0) return path;
	// Between two that push the same way it stays out: back and out again is a saw's edge.
	pushes.sort((a, b) => a.at - b.at);
	const stays = pushes.slice(1).flatMap((next, i) => {
		const last = pushes[i];
		return next.at - last.at < PASS && next.x * last.x + next.z * last.z > 0.9 ? [{ from: last.at, to: next.at, by: Math.min(last.by, next.by), x: last.x, z: last.z }] : [];
	});

	return points.map((p, i): Vec3 => {
		const held = Math.min(1, along[i] / free, (total - along[i]) / free);
		let [x, z] = [0, 0];
		// The most that any one hole asks: two side by side push once.
		for (const push of pushes) {
			const share = Math.min(1, Math.max(0, (PLUG.gone - Math.abs(along[i] - push.at)) / (PLUG.gone - PLUG.full)));
			const by = push.by * share * Math.max(0, held);
			if (by > Math.hypot(x, z)) [x, z] = [push.x * by, push.z * by];
		}
		for (const stay of stays) {
			const by = stay.by * Math.max(0, held);
			if (along[i] > stay.from && along[i] < stay.to && by > Math.hypot(x, z)) [x, z] = [stay.x * by, stay.z * by];
		}
		return [p[0] + x, p[1], p[2] + z];
	});
}

/**
 * A test clip standing on its hole: a steel tip in it, a nose, a ribbed grip
 * with a collar for two fingers, and the plunger that works its hook. As wide
 * as a jumper's sleeve, so that it stands in the hole next to one. Heights
 * from the hole.
 */
export const PROBE = { tip: 0.3 * MM, from: 1.8 * MM, to: 10 * MM, stem: 0.28 * MM, thick: 0.5 * MM };
const PROBE_SIDES = 14;
const NOSE_PROFILE = [
	{ x: 0.42 * MM, y: PROBE.from },
	{ x: 0.62 * MM, y: 2.2 * MM },
	{ x: 0.86 * MM, y: 3.6 * MM },
	{ x: 0.86 * MM, y: 3.9 * MM }
];
/** Three ribs between the nose and the collar. */
const GRIP_PROFILE = [
	{ x: 0, y: 3.8 * MM },
	{ x: 0.95 * MM, y: 3.8 * MM },
	...[4.4, 5.2, 6].flatMap((y) => [
		{ x: 1.02 * MM, y: y * MM },
		{ x: 0.84 * MM, y: (y + 0.2) * MM },
		{ x: 0.84 * MM, y: (y + 0.4) * MM },
		{ x: 1.02 * MM, y: (y + 0.6) * MM }
	]),
	{ x: 1.02 * MM, y: 7.1 * MM },
	{ x: 1.24 * MM, y: 7.25 * MM },
	{ x: 1.24 * MM, y: 7.6 * MM },
	{ x: 1.1 * MM, y: 7.75 * MM },
	{ x: 0, y: 7.75 * MM }
];
const PLUNGER_PROFILE = [
	{ x: 0.55 * MM, y: 7.7 * MM },
	{ x: 0.55 * MM, y: 8.8 * MM },
	{ x: 1 * MM, y: 8.9 * MM },
	{ x: 1 * MM, y: 9.5 * MM },
	{ x: 0.75 * MM, y: 9.8 * MM },
	{ x: 0, y: 9.9 * MM }
];

/**
 * A probe: its clip, in the probes' colour or pale where it only names, and a
 * flag with the name on a stem out of the plunger, over the plugs of the
 * jumpers round it. The flag leans back, to be read from the first camera as
 * from the top, and is printed on both sides.
 */
function probe(instance: Instance, { at }: LegPoint, plate: Plate = { row: 0, grow: 1 }): Piece[] {
	const [x, y, z] = at;
	const ink = instance.params.trace === 'off' ? BOARD_COLOURS.silk : BOARD_COLOURS.probe;
	const name = probeName(instance);
	const { x: left, y: far, w, h } = probePlate(name, { x, y: z }, plate);
	const [sin, cos] = [Math.sin(PLATE_LEAN), Math.cos(PLATE_LEAN)];
	const [half, whole] = [Math.sin(PLATE_LEAN / 2), Math.cos(PLATE_LEAN / 2)];
	const foot = y + PROBE.to + 1 * MM;
	// A point so far down the plate, and so far off its back, as it stands: at the height of its foot over its own hole.
	const stands = (across: number, down: number, off = 0): Vec3 => {
		const rise = z * cos - down;
		return [across, foot + rise * sin - off * cos, z - rise * cos - off * sin];
	};
	const turned = (profile: Vec2[], material: 'plastic' | 'gloss', colour: string): Piece => ({ shape: 'lathe', geometry: { profile, sides: PROBE_SIDES }, at: { position: at }, material, colour });
	const texture = { name: probePrintName(name), region: [0, 0, 1, 1] } as const;
	const back = PROBE.stem;
	return [
		wire(at, [x, y + PROBE.from + 0.5 * MM, z], PROBE.tip, 'metal', BOARD_COLOURS.leg),
		turned(NOSE_PROFILE, 'plastic', BOARD_COLOURS.sleeve),
		turned(GRIP_PROFILE, 'plastic', ink),
		turned(PLUNGER_PROFILE, 'plastic', BOARD_COLOURS.sleeve),
		// Up out of the plunger, then up the back of its own flag, behind those under it.
		{
			shape: 'tube',
			geometry: { path: [[x, y + 9.7 * MM, z], stands(x, z * cos, back), stands(x, far + 0.3 * h, back)], radius: PROBE.stem, sides: 6 },
			at: { position: [0, 0, 0] },
			material: 'metal',
			colour: BOARD_COLOURS.leg
		},
		{
			shape: 'extrude',
			geometry: {
				outline: [
					{ x: left, y: far },
					{ x: left + w, y: far },
					{ x: left + w, y: far + h },
					{ x: left, y: far + h }
				],
				depth: PROBE.thick,
				texture
			},
			at: { position: stands(0, 0), quaternion: [half, 0, 0, whole] },
			material: 'print',
			colour: ink
		},
		{
			shape: 'quad',
			geometry: { width: w, depth: h, texture },
			at: { position: stands(left + w / 2, far + h / 2, SKIN / 2), quaternion: [0, -half, whole, 0] },
			material: 'print',
			colour: ink
		}
	];
}

/** A resistor's body, thick at its ends, where the caps are under the lacquer, and a little less between them. */
export const RESISTOR = { ...bodies.RESISTOR, waist: 0.98 * MM };
/** Half of it, as distances from its middle and how thick it is there: rounded off at the tip. */
const RESISTOR_HALF: ReadonlyArray<readonly [number, number]> = [
	[1.3 * MM, RESISTOR.waist],
	[1.75 * MM, 1.14 * MM],
	[2.35 * MM, RESISTOR.radius],
	[2.77 * MM, 1.08 * MM],
	[3.07 * MM, 0.7 * MM],
	[RESISTOR.length / 2, 0]
];
const RESISTOR_SIDES = 16;
/** A band: how wide, where the first is from the end, and from one to the next. */
const BAND = { width: 0.5 * MM, first: 1.25 * MM, step: 0.85 * MM, proud: 0.05 * MM };

/** A 5 mm LED, with its legs a tenth of an inch apart where they leave it, the cathode's the shorter. */
export const LED = { ...bodies.LED, legs: 1.27 * MM, shorter: 2 * MM };
/** As many round the lens as round the dome on it. */
const LENS_SIDES = 24;

const DISC = { ...bodies.DISC, sides: 24 };
/** One digit of its code. */
const DIGIT = { width: 0.86 * MM, height: 1.29 * MM };

export const BUTTON = bodies.BUTTON;
export const TRIMMER = { ...bodies.TRIMMER, slot: { length: 4.4 * MM, width: 0.8 * MM, height: 0.3 * MM } };
const TO92 = { ...bodies.TO92, legs: 1.27 * MM };

/** A 9 V block lying on the table is 17.5 mm high. */
export const BATTERY_HEIGHT = 17.5 * MM;
/** How round a battery's edges are, and how far its rolled rims stand off it. */
const CASE = { bevel: 1.5 * MM, rim: 0.7 * MM, proud: 0.12 * MM };
/** Its snaps, out of its end: the round stud is plus, the wide open one minus. */
export const SNAP = { length: 2.6 * MM, plus: 2.9 * MM, minus: 4 * MM };

export { flangeOutline };
export type { LegPoint };

/** How thick a resistor's body is at a distance from its middle. */
function resistorRadius(offset: number): number {
	const d = Math.abs(offset);
	let [from, thick] = [0, RESISTOR.waist];
	for (const [to, next] of RESISTOR_HALF) {
		if (d <= to) return thick + ((next - thick) * (d - from)) / (to - from);
		[from, thick] = [to, next];
	}
	return 0;
}

/** A resistor's body about a point, along a unit direction, and its bands from the first end. */
function resistorBody(instance: Instance, centre: Vec3, direction: Vec3): Piece[] {
	const { length } = RESISTOR;
	const at = { position: centre, quaternion: turnTo(direction) };
	const half = RESISTOR_HALF.map(([y, x]) => ({ x, y }));
	const pieces: Piece[] = [
		{
			shape: 'lathe',
			geometry: { profile: [...half.map(({ x, y }) => ({ x, y: -y })).reverse(), ...half], sides: RESISTOR_SIDES },
			at,
			material: 'gloss',
			colour: BOARD_COLOURS.resistor
		}
	];
	const bands = resistorBands(Number(instance.params.resistance), Number(instance.params.tolerance));
	if (!bands) return pieces;
	// A ring that follows the body where it is, painted on it. Where the body is straight it has no middle.
	const band = (colour: string, offset: number): Piece => {
		const [from, to] = [offset - BAND.width / 2, offset + BAND.width / 2];
		const straight = resistorRadius(from) === resistorRadius(to);
		return {
			shape: 'lathe',
			geometry: {
				profile: (straight ? [from, to] : [from, offset, to]).map((y) => ({ x: resistorRadius(y) + BAND.proud, y })),
				sides: RESISTOR_SIDES
			},
			at,
			material: 'gloss',
			colour
		};
	};
	bands.value.forEach((colour, i) => pieces.push(band(BAND_INK[colour], -length / 2 + BAND.first + i * BAND.step)));
	// The tolerance is set apart, by the other end.
	if (bands.tolerance) pieces.push(band(BAND_INK[bands.tolerance], length / 2 - BAND.first));
	return pieces;
}

/** A diode's body about a point, along a unit direction from its anode, and the band at its cathode. */
function diodeBody(instance: Instance, centre: Vec3, direction: Vec3): Piece[] {
	const { length, radius, body, band, wide } = diodeCase(instance);
	const [half, thick] = [(length / 2) * MM, radius * MM];
	const at = { position: centre, quaternion: turnTo(direction) };
	const turned = (profile: Vec2[], colour: string): Piece => ({ shape: 'lathe', geometry: { profile, sides: wide > 1 ? 2 * RESISTOR_SIDES : RESISTOR_SIDES }, at, material: 'gloss', colour });
	const bevel = 0.25 * wide * MM;
	const proud = thick + BAND.proud;
	return [
		turned([{ x: 0, y: -half }, { x: thick - bevel, y: -half }, { x: thick, y: bevel - half }, { x: thick, y: half - bevel }, { x: thick - bevel, y: half }, { x: 0, y: half }], body),
		turned([{ x: proud, y: half - 1.3 * wide * MM }, { x: proud, y: half - 0.6 * wide * MM }], band)
	];
}

function resistor(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	return axial(legs, RESISTOR, (centre, direction) => resistorBody(instance, centre, direction));
}

function diode(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	const { length, radius, lead } = diodeCase(instance);
	return axial(legs, { length: length * MM, radius: radius * MM, lead: lead * MM }, (centre, direction) => diodeBody(instance, centre, direction));
}

/** A body lying between its two legs, or standing on the first where they are too close. */
function axial(legs: readonly LegPoint[], { length, radius, lead }: { length: number; radius: number; lead?: number }, body: (centre: Vec3, direction: Vec3) => Piece[]): Piece[] {
	const [a, b] = [legs[0].at, legs[1].at];
	const way = along(a, b);
	const top = Math.max(a[1], b[1]);
	// Too close for it to lie between them, it stands on its first leg, the other bent over to it.
	if (bodies.stands(way.span, length)) {
		const foot = top + 1 * MM;
		const head = foot + length;
		const over = head + 1.5 * MM;
		return [
			leg([a, [a[0], foot + INTO, a[2]]], false, lead),
			...body([a[0], foot + length / 2, a[2]], [0, 1, 0]),
			leg([b, [b[0], over, b[2]], [a[0], over, a[2]], [a[0], head - INTO, a[2]]], false, lead),
			shadow(a[0] - radius, a[2] - radius, 2 * radius, 2 * radius, 1.2 * MM, top)
		];
	}
	const height = top + radius + 0.5 * MM;
	const centre: Vec3 = [(a[0] + b[0]) / 2, height, (a[2] + b[2]) / 2];
	const direction: Vec3 = [way.x, 0, way.z];
	const reach = length / 2 - INTO;
	const end = (side: number): Vec3 => [centre[0] + side * way.x * reach, height, centre[2] + side * way.z * reach];
	const over = (hole: Vec3): Vec3 => [hole[0], height, hole[2]];
	return [
		leg([a, over(a), end(-1)], false, lead),
		leg([b, over(b), end(1)], false, lead),
		...body(centre, direction),
		{ ...shadow(centre[0] - length / 2, centre[2] - radius, length, 2 * radius, 1.6 * MM, top), at: { position: [centre[0], top + SKIN / 2, centre[2]], quaternion: facing(way.x, way.z) } }
	];
}

/** What is inside a lens: the cathode's post is the wide one with the cup that holds the die, the anode's the thin one beside it. */
function ledFrame(centre: Vec3, base: number, way: { x: number; z: number }): Piece[] {
	const turn = facing(way.x, way.z);
	const post = (offset: number, w: number, height: number): Piece => ({
		shape: 'box',
		geometry: { size: [w, height, 0.5 * MM] },
		at: { position: [centre[0] + way.x * offset, base + height / 2, centre[2] + way.z * offset], quaternion: turn },
		material: 'metal',
		colour: INKS.tin
	});
	const cup = 0.45 * MM;
	return [
		post(-1.15 * MM, 0.6 * MM, 4.3 * MM),
		post(0.75 * MM, 1.5 * MM, 3.6 * MM),
		{
			shape: 'lathe',
			geometry: {
				profile: [
					{ x: 0.5 * MM, y: 0 },
					{ x: 0.95 * MM, y: 1 * MM },
					{ x: 0.35 * MM, y: 0.45 * MM },
					{ x: 0, y: 0.45 * MM }
				],
				sides: 10
			},
			at: { position: [centre[0] + way.x * cup, base + 3.6 * MM, centre[2] + way.z * cup] },
			material: 'metal',
			colour: INKS.tin
		}
	];
}

/** A place over the legs, and where a case that is leaned has it. */
const leaned = ([x, y, z]: Vec3, lean: Point = { x: 0, y: 0 }): Vec3 => [x + lean.x, y, z + lean.y];

function led(instance: Instance, legs: readonly LegPoint[], lean?: Point): Piece[] {
	const [anode, cathode] = legs;
	const way = along(anode.at, cathode.at);
	const plugged = legs.filter((l) => l.plugged);
	const stands = Math.max(...(plugged.length > 0 ? plugged : legs).map((l) => l.at[1]));
	const base = stands + LED.clear;
	const centre = leaned(mid(anode.at, cathode.at), lean);
	// Straight up out of its hole, then over to where it goes into the flange.
	const post = (end: Vec3, side: number, capped: boolean): Piece => {
		const [x, z] = [centre[0] + side * way.x * LED.legs, centre[2] + side * way.z * LED.legs];
		const foot = Math.max(stands + 1.1 * MM, end[1] + 0.6 * MM);
		return leg([end, [end[0], foot, end[2]], [x, base - 0.9 * MM, z], [x, base + INTO, z]], capped);
	};
	// In the air the cathode's leg is seen to be the shorter one: it stops short of the surface.
	const short: Vec3 = cathode.plugged
		? cathode.at
		: [cathode.at[0], Math.min(cathode.at[1] + LED.shorter, base - LED.shorter), cathode.at[2]];
	return [post(anode.at, -1, !anode.plugged), post(short, 1, !cathode.plugged), ...lensPieces(centre, base, way, lensInk(lensColour(instance)), stands, lensColour(instance) !== 'milky')];
}

/** Four legs, of which the common one is the longest: each up out of its hole, then in to where it goes into the flange. */
function rgbLed(legs: readonly LegPoint[], lean?: Point): Piece[] {
	const [first, last] = [legs[0].at, legs[legs.length - 1].at];
	// Flat by its red leg.
	const way = along(last, first);
	const plugged = legs.filter((l) => l.plugged);
	const stands = Math.max(...(plugged.length > 0 ? plugged : legs).map((l) => l.at[1]));
	const base = stands + LED.clear;
	const centre = leaned(mid(first, last), lean);
	const posts = legs.map(({ at: [x, y, z], plugged }, i) => {
		const into = (from: number, to: number) => to + (from - to) * 0.4;
		const end: Vec3 = plugged ? [x, y, z] : [x, Math.min(y + LED.shorter * RGB_SHORT[i], base - LED.shorter), z];
		return leg([end, [x, Math.max(stands + 1.1 * MM, end[1] + 0.6 * MM), z], [into(x, centre[0]), base - 0.9 * MM, into(z, centre[2])], [into(x, centre[0]), base + INTO, into(z, centre[2])]], !plugged);
	});
	return [...posts, ...lensPieces(centre, base, way, lensInk('white'), stands)];
}

/** How much shorter than the common leg each of an RGB LED is, in turn. */
const RGB_SHORT = [1.5, 0, 1, 2];

/** A 5 mm lens on its flange, flat on the side of `way`, with what is in it and its shadow. Nothing in one that is not seen through. */
function lensPieces(centre: Vec3, base: number, way: { x: number; z: number }, colour: string, stands: number, clear = true): Piece[] {
	const { flange } = LED;
	const lens = { material: 'lens', colour, role: 'lens', clear } as const;
	return [
		...(clear ? ledFrame(centre, base + flange.height * 0.6, way) : []),
		{
			shape: 'extrude',
			geometry: { outline: flangeOutline(flange.radius, flange.flat, way), depth: flange.height },
			at: { position: [centre[0], base, centre[2]] },
			...lens
		},
		{
			shape: 'cylinder',
			geometry: { radius: LED.radius, height: LED.body, sides: LENS_SIDES, open: true },
			at: { position: [centre[0], base + flange.height + LED.body / 2, centre[2]] },
			...lens
		},
		{
			shape: 'sphere',
			geometry: { radius: LED.radius, dome: true },
			at: { position: [centre[0], base + flange.height + LED.body, centre[2]] },
			...lens
		},
		shadow(centre[0] - LED.radius, centre[2] - LED.radius, 2 * LED.radius, 2 * LED.radius, 2 * MM, stands)
	];
}

function capacitor(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	const [a, b] = [legs[0].at, legs[1].at];
	const way = along(a, b);
	const top = Math.max(a[1], b[1]);
	const centre = mid(a, b);
	const { radius, thick, sides } = DISC;
	const height = top + DISC.clear + radius;
	// Each leg goes into the disc's lower edge, no further apart than the disc is wide.
	const reach = Math.min(way.span / 2, radius * 0.5);
	const into = (side: number, y: number): Vec3 => [centre[0] + side * way.x * reach, y, centre[2] + side * way.z * reach];
	// Across the line of its legs: what its two faces look along.
	const across = { x: -way.z, z: way.x };
	const pieces: Piece[] = [
		...[a, b].map((end, i) => {
			const side = i === 0 ? -1 : 1;
			return leg([end, [end[0], top + 0.7 * MM, end[2]], into(side, height - radius * 0.95), into(side, height - radius * 0.5)]);
		}),
		{
			shape: 'lathe',
			geometry: {
				profile: [
					{ x: 0, y: -thick / 2 },
					{ x: radius * 0.6, y: -thick * 0.47 },
					{ x: radius * 0.88, y: -thick * 0.33 },
					{ x: radius, y: 0 },
					{ x: radius * 0.88, y: thick * 0.33 },
					{ x: radius * 0.6, y: thick * 0.47 },
					{ x: 0, y: thick / 2 }
				],
				sides
			},
			at: { position: [centre[0], height, centre[2]], quaternion: turnTo([across.x, 0, across.z]) },
			material: 'gloss',
			colour: BOARD_COLOURS.capacitor
		},
		// Where the epoxy ran a little way down each leg.
		...[-1, 1].map((side): Piece => ({
			shape: 'lathe',
			geometry: { profile: [{ x: LEG.radius, y: 0 }, { x: 0.5 * MM, y: 0.35 * MM }, { x: 0.62 * MM, y: 1.6 * MM }], sides: 10 },
			at: { position: into(side, height - radius * 1.02) },
			material: 'gloss',
			colour: BOARD_COLOURS.capacitor
		})),
		{ ...shadow(centre[0] - radius, centre[2] - thick / 2, 2 * radius, thick, 1.5 * MM, top), at: { position: [centre[0], top + SKIN / 2, centre[2]], quaternion: facing(way.x, way.z) } }
	];
	const code = capacitorCode(Number(instance.params.capacitance));
	if (!code) return pieces;
	for (const sign of [-1, 1]) {
		const face = { x: across.x * sign, z: across.z * sign };
		// To the right of someone who looks at that face.
		const right = { x: face.z, z: -face.x };
		[...code].forEach((digit, i) => {
			const offset = (i - (code.length - 1) / 2) * DIGIT.width;
			const out = thick / 2 + 0.03 * MM;
			pieces.push({
				shape: 'quad',
				geometry: { width: DIGIT.width, depth: DIGIT.height, texture: digitLabel(Number(digit)) },
				at: {
					position: [centre[0] + right.x * offset + face.x * out, height + 0.1 * MM, centre[2] + right.z * offset + face.z * out],
					quaternion: upright(face.x, face.z)
				},
				material: 'print',
				colour: BOARD_COLOURS.ink
			});
		});
	}
	return pieces;
}

/** The middle of some scene points over the table, at the height of the highest. */
function middleOf(points: readonly Vec3[]): Vec3 {
	const n = points.length;
	return [
		points.reduce((sum, p) => sum + p[0], 0) / n,
		Math.max(...points.map((p) => p[1])),
		points.reduce((sum, p) => sum + p[2], 0) / n
	];
}

/**
 * A trimmer's leg, which comes out from under it: up from its hole, in below
 * the body and up into it, so a hole past the body's side still leads under it.
 */
function underLeg(end: Vec3, centre: Vec3, half: number, bottom: number): Piece {
	const inside = (value: number, about: number) => Math.min(Math.max(value, about - half + 1.5 * MM), about + half - 1.5 * MM);
	const [x, z] = [inside(end[0], centre[0]), inside(end[2], centre[2])];
	// Under the body already, it only goes up into it.
	if (Math.hypot(x - end[0], z - end[2]) < 1e-6) return leg([end, [end[0], bottom + INTO, end[2]]]);
	const knee = bottom - 0.45 * MM;
	return leg([end, [end[0], knee, end[2]], [x, knee, z], [x, bottom + INTO, z]]);
}

/** A leg of a body that sits flat: up from its hole, then in to the nearest point of the body's side. */
function tuckedLeg(end: Vec3, centre: Vec3, half: number, height: number): Piece {
	const clamp = (value: number, about: number) => Math.min(Math.max(value, about - half), about + half);
	const body: Vec3 = [clamp(end[0], centre[0]), height, clamp(end[2], centre[2])];
	const way = along(end, body);
	// Straight under the body it only goes up into it.
	if (way.span < 1e-6) return leg([end, [end[0], height, end[2]]]);
	return leg([end, [end[0], height, end[2]], [body[0] + way.x * INTO, height, body[2] + way.z * INTO]]);
}

function pushbutton(legs: readonly LegPoint[]): Piece[] {
	const ends = legs.map((l) => l.at);
	const centre = middleOf(ends);
	const { side, height, clear, plate, cap } = BUTTON;
	const bottom = centre[1] + clear;
	const top = bottom + height;
	const [x, z] = [centre[0], centre[2]];
	return [
		...ends.map((end) => tuckedLeg(end, centre, side / 2, bottom + 1 * MM)),
		slab(x - side / 2, z - side / 2, side, side, bottom, top, BOARD_COLOURS.button, 0.3 * MM),
		{
			shape: 'box',
			geometry: { size: [side * 0.96, plate, side * 0.96], bevel: 0.12 * MM },
			at: { position: [x, top + plate / 2, z] },
			material: 'metal',
			colour: INKS.steel
		},
		// The four studs that hold the plate down.
		...[-1, 1].flatMap((sx) =>
			[-1, 1].map((sz): Piece => ({
				shape: 'sphere',
				geometry: { radius: 0.5 * MM, dome: true, coarse: true, squash: [1, 0.5, 1] },
				at: { position: [x + sx * 2.2 * MM, top + plate, z + sz * 2.2 * MM] },
				material: 'plastic',
				colour: BOARD_COLOURS.button
			}))
		),
		{
			shape: 'lathe',
			geometry: {
				profile: [
					{ x: cap.radius, y: 0 },
					{ x: cap.radius, y: cap.height - 0.3 * MM },
					{ x: cap.radius - 0.1 * MM, y: cap.height - 0.1 * MM },
					{ x: cap.radius - 0.3 * MM, y: cap.height },
					{ x: 0, y: cap.height }
				],
				sides: 24
			},
			at: { position: [x, top + plate, z] },
			material: 'plastic',
			colour: BOARD_COLOURS.cap,
			role: 'cap'
		},
		shadow(x - side / 2, z - side / 2, side, side, 1.6 * MM, centre[1])
	];
}

/**
 * How far a trimmer's slot is turned over the table, for where its wiper
 * is: across its legs at the middle, a turn of 270° from one end of the
 * track to the other, as the flat view draws it.
 */
export function shaftAngle(position: number, axis: number): number {
	const at = Math.min(Math.max(Number.isFinite(position) ? position : 0.5, 0), 1);
	return axis - Math.PI / 2 + (at - 0.5) * 1.5 * Math.PI;
}

function potentiometer(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	const ends = legs.map((l) => l.at);
	const centre = middleOf(ends);
	const { side, height, clear, shaft, slot } = TRIMMER;
	const bottom = centre[1] + clear;
	const top = bottom + height;
	const first = ends[0];
	const last = ends[ends.length - 1];
	const angle = shaftAngle(Number(instance.params.position ?? 0.5), Math.atan2(last[2] - first[2], last[0] - first[0]));
	const way = { x: Math.cos(angle), z: Math.sin(angle) };
	const [x, z] = [centre[0], centre[2]];
	return [
		...ends.map((end) => underLeg(end, centre, side / 2, bottom)),
		slab(x - side / 2, z - side / 2, side, side, bottom, top, BOARD_COLOURS.trimmer, 0.45 * MM),
		// The well the shaft turns in: a dark ring round it.
		{
			shape: 'lathe',
			geometry: { profile: [{ x: shaft.radius + 0.55 * MM, y: 0.04 * MM }, { x: shaft.radius - 0.2 * MM, y: 0.04 * MM }], sides: 28 },
			at: { position: [x, top, z] },
			material: 'plastic',
			colour: INKS.black
		},
		{
			shape: 'lathe',
			geometry: {
				profile: [
					{ x: shaft.radius, y: 0 },
					{ x: shaft.radius, y: shaft.height - 0.35 * MM },
					{ x: shaft.radius - 0.12 * MM, y: shaft.height - 0.1 * MM },
					{ x: shaft.radius - 0.4 * MM, y: shaft.height },
					{ x: 0, y: shaft.height }
				],
				sides: 28
			},
			at: { position: [x, top, z] },
			material: 'plastic',
			colour: BOARD_COLOURS.knob,
			role: 'shaft'
		},
		// The slot reaches further the way the wiper is, as the flat view draws it.
		{
			shape: 'box',
			geometry: { size: [slot.length, slot.height, slot.width] },
			at: {
				position: [x + way.x * 0.5 * MM, top + shaft.height - slot.height / 2 + 0.04 * MM, z + way.z * 0.5 * MM],
				quaternion: facing(way.x, way.z)
			},
			material: 'plastic',
			colour: INKS.black,
			role: 'shaft'
		},
		shadow(x - side / 2, z - side / 2, side, side, 2 * MM, centre[1])
	];
}

/** A stud with a lip a snap closes over, and a wide one open like a flower: profiles from the battery's end outward. */
const STUD = [
	{ x: SNAP.plus + 0.6 * MM, y: 0 },
	{ x: SNAP.plus + 0.6 * MM, y: 0.4 * MM },
	{ x: SNAP.plus - 0.25 * MM, y: 0.6 * MM },
	{ x: SNAP.plus - 0.25 * MM, y: 1.5 * MM },
	{ x: SNAP.plus, y: 2 * MM },
	{ x: SNAP.plus - 0.5 * MM, y: SNAP.length },
	{ x: 0, y: SNAP.length }
];
const SOCKET = [
	{ x: SNAP.minus - 0.3 * MM, y: 0 },
	{ x: SNAP.minus, y: SNAP.length },
	{ x: SNAP.minus - 0.5 * MM, y: SNAP.length },
	{ x: SNAP.minus - 0.8 * MM, y: 0.5 * MM },
	{ x: 0, y: 0.5 * MM }
];

function battery(instance: Instance, legs: readonly LegPoint[], site: PartSite): Piece[] {
	const { body } = site;
	if (!body) return [];
	const ground = site.ground ?? (() => 0);
	const { w, h } = BATTERY_BODY;
	const left = body.x - w / 2;
	const near = body.y - h / 2;
	const { bevel, rim, proud } = CASE;
	const steel = (x: number): Piece => ({
		shape: 'box',
		geometry: { size: [rim, BATTERY_HEIGHT - 0.6 * MM, h - 0.6 * MM], bevel: 0.3 * MM },
		at: { position: [x, BATTERY_HEIGHT / 2, body.y] },
		material: 'metal',
		colour: INKS.steel
	});
	const printed = { w: w - 2 * bevel - 2 * rim, d: h - 2 * bevel, h: BATTERY_HEIGHT - 2 * bevel };
	const pieces: Piece[] = [
		shadow(left, near, w, h, SHADOW_MARGIN),
		slab(left + rim * 0.6, near, w - rim * 1.2, h, 0, BATTERY_HEIGHT, BOARD_COLOURS.battery, bevel),
		steel(left + rim / 2),
		steel(left + w - rim / 2),
		{
			shape: 'quad',
			geometry: { width: printed.w, depth: printed.d, texture: label('batteryTop') },
			at: { position: [body.x, BATTERY_HEIGHT + proud / 4, body.y] },
			material: 'print',
			colour: BOARD_COLOURS.battery
		},
		...[-1, 1].map((side): Piece => ({
			shape: 'quad',
			geometry: { width: printed.w, depth: printed.h, texture: label('batterySide') },
			at: { position: [body.x, BATTERY_HEIGHT / 2, body.y + side * (h / 2 + proud / 4)], quaternion: upright(0, side) },
			material: 'print',
			colour: BOARD_COLOURS.battery
		}))
	];
	// Its voltage, on the dark part of each of those faces, as large as fits.
	const line = voltageGlyphs(Number(instance.params.voltage));
	const middle = body.x + 0.15 * printed.w;
	for (const { along, width, height, texture } of line?.glyphs ?? []) {
		const print = (face: number, at: (x: number) => Piece['at']): void => {
			const em = Math.min(face, (0.5 * printed.w) / line!.width);
			pieces.push({
				shape: 'quad',
				geometry: { width: width * em, depth: height * em, texture },
				at: at(along * em),
				material: 'print',
				colour: BOARD_COLOURS.battery
			});
		};
		print(0.5 * printed.d, (x) => ({ position: [middle + x, BATTERY_HEIGHT + proud / 2, body.y - 0.06 * printed.d] }));
		for (const side of [-1, 1]) {
			print(0.62 * printed.h, (x) => ({
				// The far side is read from behind, where the block's left is on the right.
				position: [middle + side * x, BATTERY_HEIGHT / 2, body.y + side * (h / 2 + proud / 2)],
				quaternion: upright(0, side)
			}));
		}
	}
	const snaps = batterySnaps(body);
	const leads = [
		[legs[0], snaps.plus, STUD, JUMPER_INK.red],
		[legs[1], snaps.minus, SOCKET, JUMPER_INK.black]
	] as const;
	const outward = turnTo([-1, 0, 0]);
	for (const [end, snap, profile, colour] of leads) {
		const round = profile === STUD;
		pieces.push({
			shape: 'lathe',
			geometry: round ? { profile: [...profile], sides: 24 } : { profile: [...profile], sides: 8, faceted: true },
			at: { position: [snap.x, BATTERY_HEIGHT / 2, snap.y], quaternion: outward },
			material: 'metal',
			colour: INKS.tin
		});
		// The lead is soldered to the middle of the snap.
		const joint: Vec3 = [snap.x - (round ? SNAP.length : 0.5 * MM), BATTERY_HEIGHT / 2, snap.y];
		pieces.push({
			shape: 'sphere',
			geometry: { radius: 1.1 * MM, dome: true, coarse: true },
			at: { position: joint, quaternion: outward },
			material: 'metal',
			colour: INKS.steel
		});
		const out = round ? 1.6 * MM : SNAP.length + 1.6 * MM;
		// An end past the block's own end is reached round its corner, the lead from further along outside the other.
		const ahead = end.at[2] < body.y;
		const clear = (round === ahead ? 5 : 8.5) * MM;
		// One that goes up on a board does not sag first: it is on its way up at the corner.
		const height = end.at[1] > 5 * MM ? BATTERY_HEIGHT / 2 + 2.5 * MM : 5 * MM;
		const corner: Vec3 = [left - clear, height, ahead ? near - 2 * MM : near + h + 2 * MM];
		const path = leadPath(joint, [-out, 0, 0], end.at, ground, end.at[0] > left - clear ? corner : undefined);
		pieces.push(wireTube(path, colour, { from: false, to: true }));
		pieces.push(...plugPieces(end.at));
	}
	return pieces;
}

/** A mark on a flat face, 4.1 mm across: a row of the sheet, inside it. */
const MARK = { width: 3.9 * MM, height: 3.9 * MM * MARK_ASPECT };

/** A small transistor's case. Seen from its flat side, its legs are 1, 2 and 3 from the left. */
function to92(legs: readonly LegPoint[], marks: readonly string[], lean?: Point): Piece[] {
	const [first, last] = [legs[0].at, legs[legs.length - 1].at];
	const way = along(first, last);
	const stands = Math.max(...legs.map((l) => l.at[1]));
	const base = stands + TO92.clear;
	const centre = leaned(mid(first, last), lean);
	const { radius, height } = TO92;
	// The flat face looks this way.
	const face = { x: -way.z, z: way.x };
	const printed = marks.flatMap((mark, i): Piece[] => {
		const texture = markLabel(mark);
		if (!texture) return [];
		const high = base + height * 0.55 + ((marks.length - 1) / 2 - i) * 0.85 * MARK.height;
		return [
			{
				shape: 'quad',
				geometry: { width: MARK.width, depth: MARK.height, texture },
				at: { position: [centre[0] + face.x * (TO92.flat + 0.03 * MM), high, centre[2] + face.z * (TO92.flat + 0.03 * MM)], quaternion: upright(face.x, face.z) },
				material: 'print',
				colour: MARK_INK
			}
		];
	});
	return [
		...legs.map((l, i) => {
			const side = (i - (legs.length - 1) / 2) * TO92.legs;
			const [x, z] = [centre[0] + side * way.x, centre[2] + side * way.z];
			return leg([l.at, [l.at[0], stands + 1 * MM, l.at[2]], [x, base - 0.8 * MM, z], [x, base + INTO, z]], !l.plugged);
		}),
		{
			shape: 'extrude',
			geometry: { outline: flangeOutline(radius, TO92.flat, face), depth: height },
			at: { position: [centre[0], base, centre[2]] },
			material: 'plastic',
			colour: BOARD_COLOURS.chip
		},
		...printed,
		shadow(centre[0] - radius, centre[2] - radius, 2 * radius, 2 * radius, 1.5 * MM, stands)
	];
}

/**
 * A placed part as pieces, from its legs in its footprint's order. Empty for
 * a kind with no model.
 */
export function partPieces(instance: Instance, legs: readonly LegPoint[], site: PartSite = {}): Piece[] {
	const pieces = modelled(instance, legs, site);
	const { plugs = [] } = site;
	if (plugs.length === 0 || instance.kind === 'battery') return pieces;
	return pieces.map((piece) =>
		piece.shape === 'tube' && piece.material === 'metal' ? { ...piece, geometry: { ...piece.geometry, path: giveWay(piece.geometry.path, plugs, piece.geometry.radius) } } : piece
	);
}

function modelled(instance: Instance, legs: readonly LegPoint[], site: PartSite): Piece[] {
	const cased = caseKind(instance);
	switch (cased) {
		case 'probe':
			return probe(instance, legs[0], site.plate);
		case 'resistor':
			return resistor(instance, legs);
		case 'diode':
			return diode(instance, legs);
		case 'led':
		case 'bicolour':
		case 'phototransistor':
			return led(instance, legs, site.lean);
		case 'rgbled':
			return rgbLed(legs, site.lean);
		case 'capacitor':
			return capacitor(instance, legs);
		case 'pushbutton':
			return pushbutton(legs);
		case 'potentiometer':
			return potentiometer(instance, legs);
		case 'to92':
			return to92(legs, to92Lines(instance), site.lean);
		case 'battery':
			return battery(instance, legs, site);
	}
	if (caseOf(cased)) return family('cases')?.casePieces(instance, legs) ?? [];
	if (displayOf(instance.kind)) return displayPieces(instance, legs);
	if (isCarried(instance.kind)) return carrierPieces(instance, legs);
	return dipOf(instance.kind) ? chipPieces(instance, legs) : pluggedPieces(instance, legs);
}
