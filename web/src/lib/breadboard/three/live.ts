/**
 * The run on the 3D board, from the same `LiveBoard` the flat view draws:
 * each hole tinted with its net's voltage, an LED's lens glowing by its
 * current or burnt, the Uno's own lights, addressable LEDs in their colours,
 * what each display shows, a digit's segments, a push button's cap held down
 * and a switch's knob moved over, a blown fuse, and a buzzer's sound.
 *
 * Pure, as the scene is: what changes is given as pieces and plain numbers,
 * and the stage applies them to what it has drawn already, with no board made
 * again. Nothing here is computed that the flat view does not compute.
 */

import { voltageColour } from '../../schematic/animate';
import type { Rect } from '../../canvas/geometry';
import type { Painter } from '../../canvas/painter';
import { boltAcross } from '../../schematic/burnout';
import { SCREENS, SOUND, drawFace, pixelsAt, screenKey } from '../../schematic/dynamic';
import { FILAMENT, RGB_CHANNELS, RGB_KIND, lampLevel, ledColour, lightLevel, rgbLight } from '../../schematic/led';
import { HAND_KINDS } from '../../schematic/hands';
import { DIP_KIND, dipRest } from '../../schematic/dip-switch';
import { ELECTROLYTIC_KIND } from '../../schematic/electrolytic';
import { RELAY_LED_ON, RELAY_MODULE_KIND } from '../../schematic/relay-module';
import { LEDMATRIX_KIND } from '../../schematic/led-matrix';
import { TM1637_KIND, tm1637Shown } from '../../schematic/tm1637';
import { STEPPER_KIND, stepperDegrees } from '../../schematic/stepper-motor';
import { frameAt } from '../../schematic/lcd';
import { tm1637Level } from '../kits';
import { CONTACT_AT, comparatorSensor } from '../../schematic/comparator-sensors';
import { TOUCH_KIND, WATER_KIND } from '../../schematic/pad-sensors';
import { moduleOf } from '../modules';
import { BUZZER_KIND, toneAt } from '../../schematic/buzzer';
import { PATTERN_KIND, TRACER_KIND } from '../../schematic/instruments';
import { chipOf, type Instance, type Schematic } from '../../schematic/model';
import { PIXELS_KIND, pixelLight } from '../../schematic/ws2812';
import { WAVES, WAVE_SWEEP, facesOf, uprightOf, type BreadboardView, type LiveBoard } from '../draw';
import { SLIDES, TILT, atRest } from '../cases';
import { BICOLOUR_KIND, BOARD_COLOURS, lampInk, lensLight } from '../colours';
import { crackAcross, displayOf, type Lamp } from '../displays';
import type { Breadboard } from '../lower';
import { family } from './families';
import { LAMP_PROUD } from './models/display';
import { SKIN, moved, pieceTriangles, type Piece, type SceneItem } from './pieces';
import type { BoardScene } from './scene';
import { MM, PCB_TOP, surfaceHeight, type Vec3 } from './space';

/** How far a held push button's cap goes down. The real travel is 0.25 mm, which cannot be seen. */
export const CAP_TRAVEL = 0.6 * MM;

/** A soft round light. One that is not flat faces the camera. */
export interface Glow {
	at: Vec3;
	radius: number;
	/** Red, green and blue, 0 to 255. */
	rgb: readonly [number, number, number];
	alpha: number;
	/** Lying on what is under the light, so the light lands on something. */
	flat: boolean;
}

/** What a display shows, laid on its glass. It gives off its own light: the room's does not change it. */
export interface Screen {
	id: string;
	/** The middle of it, just off the glass, and how large it is. */
	at: Vec3;
	width: number;
	depth: number;
	/** The part of the symbol it is, which `paint` paints in the symbol's own units. */
	over: Rect;
	/** Another string whenever it is another picture. */
	key: string;
	paint(painter: Painter): void;
}

export interface LiveLook {
	/** The pieces that are not as the scene has them, by item, then by place in its pieces. */
	pieces: Map<string, Map<number, Piece>>;
	/** The colour of each tinted hole, by `holeKey`. */
	holes: Map<string, string>;
	glows: Glow[];
	screens: Screen[];
	/** Drawn besides, in their own colour whatever the light: the bolt through a burnt LED, and each LED of a display that is lit or burnt. */
	extras: Piece[];
	/** How lit each light is, 0 for one that is not: `D1`, or `U1.L` for a board's own. */
	lit: Map<string, number>;
}

export interface LiveSource {
	schematic: Schematic;
	breadboard: Breadboard;
	scene: BoardScene;
	holeNet: ReadonlyMap<string, number>;
}

/** How much of its colour a fully lit lens gives off: under 1, so the light on it still shapes it. */
export const LENS_GAIN = 0.75;

/**
 * What a lit lens gives off, each channel from 0: its colour by how lit it
 * is, going to white past three quarters, as the flat light's dot does.
 */
export function emissiveOf(rgb: readonly [number, number, number], lit: number): Vec3 {
	const level = Math.min(lit, 1) * LENS_GAIN;
	const hot = Math.max(lit - 0.75, 0) * 0.5;
	const channel = (value: number) => (value / 255 + (1 - value / 255) * hot) * level;
	return [channel(rgb[0]), channel(rgb[1]), channel(rgb[2])];
}

/** How far a light's glow reaches for how lit it is, and how strong it is. */
const haloAlpha = (lit: number) => Math.min(0.12 + lit * 0.26, 0.45);
/** In the air, so over the holes behind it too: any wider or stronger and an empty hole looks like one with a voltage. */
const LED_HALO = { from: 6 * MM, more: 7 * MM };
/** On the board and under its holes, which it leaves dark: this one can be strong. */
const FLOOR_HALO = { from: 9 * MM, more: 12 * MM, alpha: 0.42 };
/** A board's own light is a millimetre or two across: a halo the size of an LED's would cover the headers by it. */
const BOARD_HALO = { from: 2.5 * MM, more: 3.5 * MM };
/** Over the face of a display, by how much of a digit is lit: it must leave the bars that are off dark. */
const FACE_HALO = 0.34;
/** An addressable LED is brighter than either, and its neighbour is a few millimetres off. */
const PIXEL_HALO = { from: 3 * MM, more: 5 * MM };

/** How many straight steps each stretch of the bolt takes over the dome. */
const BOLT_STEPS = 4;

/**
 * The bolt over the top of a burnt lens, the symbol's own, across the way the
 * current went: a line a little off its surface, from above the same figure
 * the flat board has.
 */
function boltOver(dome: Vec3, radius: number, pieces: readonly Piece[]): Piece {
	const r = radius + 0.1 * MM;
	// Its two legs come first, and go into the lens on either side of its middle.
	const [from, to] = pieces.flatMap((piece) => (piece.shape === 'tube' ? [piece.geometry.path[piece.geometry.path.length - 1]] : []));
	const span = Math.hypot(to[0] - from[0], to[2] - from[2]) || 1;
	const [wx, wz] = [(to[0] - from[0]) / span, (to[2] - from[2]) / span];
	const points = boltAcross(radius);
	const path: Vec3[] = [];
	points.forEach((point, i) => {
		const next = points[i + 1];
		for (let step = 0; step < (next ? BOLT_STEPS : 1); step++) {
			const t = step / BOLT_STEPS;
			const x = next ? point.x + (next.x - point.x) * t : point.x;
			const y = next ? point.y + (next.y - point.y) * t : point.y;
			path.push([dome[0] + x * wx - y * wz, dome[1] + Math.sqrt(Math.max(r * r - x * x - y * y, 0)), dome[2] + x * wz + y * wx]);
		}
	});
	return {
		shape: 'tube',
		geometry: { path, radius: 0.3 * MM, sides: 4 },
		at: { position: [0, 0, 0] },
		material: 'mark',
		colour: BOARD_COLOURS.bolt
	};
}

/**
 * The top of an electrolytic that has failed, over the sound one: the run moves
 * a cap and does not change it. Bulged by a third of its radius and sooted,
 * with its scores opened.
 */
function openedTop(caps: readonly Piece[]): Piece[] {
	const lid = caps.find((piece) => piece.shape === 'lathe');
	if (lid?.shape !== 'lathe') return [];
	const edge = lid.geometry.profile[0].x;
	const bulge = (from: number) => 0.3 * edge * (1 - Math.min(from / edge, 1) ** 2) + 0.02 * MM;
	const [cx, cy, cz] = lid.at.position;
	return caps.flatMap((piece): Piece[] => {
		if (piece.shape === 'lathe') {
			const profile = piece.geometry.profile.map(({ x, y }) => ({ x, y: y + bulge(x) }));
			return [{ ...piece, role: undefined, geometry: { ...piece.geometry, profile }, at: { position: [cx, cy, cz] }, material: 'plastic', colour: BOARD_COLOURS.soot }];
		}
		if (piece.shape !== 'tube') return [];
		const path = piece.geometry.path.map(([x, y, z]): Vec3 => [x, y + bulge(Math.hypot(x - cx, z - cz)), z]);
		return [{ ...piece, role: undefined, geometry: { ...piece.geometry, path, radius: 3 * piece.geometry.radius }, colour: BOARD_COLOURS.bolt }];
	});
}

/** Whether a shape on a display is turned end for end: about the upright axis is the only way one is. */
const facesBack = (shape: Piece): boolean => Math.abs(shape.at.quaternion?.[3] ?? 1) < 0.5;

/** The crack across a burnt LED of a display, on the shape it was. */
function crackOver(lamp: Lamp, shape: Piece): Piece {
	const [x, y, z] = shape.at.position;
	const way = facesBack(shape) ? -1 : 1;
	return {
		shape: 'tube',
		geometry: { path: crackAcross(lamp).map((p): Vec3 => [x + way * p.x * MM, y + 2 * LAMP_PROUD, z + way * p.y * MM]), radius: 0.09 * MM, sides: 4 },
		at: { position: [0, 0, 0] },
		material: 'mark',
		colour: BOARD_COLOURS.crack
	};
}

/** Moves each cap of a part as far as it goes. */
function move(item: SceneItem, change: (item: string, index: number, piece: Piece) => void): void {
	item.pieces.forEach((piece, i) => {
		if (piece.role === 'cap' && piece.travel) change(item.id, i, { ...moved(piece, piece.travel), travel: piece.travel });
	});
}

/** A tilt switch put over or stood up again: its can turns about where its legs go in. */
function tip(item: SceneItem, change: (item: string, index: number, piece: Piece) => void, tilted: boolean): void {
	const half = (TILT.lean * Math.PI) / 360;
	const [lx, lw] = [tilted ? -Math.sin(half) : Math.sin(half), Math.cos(half)];
	item.pieces.forEach((piece, i) => {
		if (piece.role !== 'cap' || piece.shape === 'tube') return;
		const [x, y, z, w] = piece.at.quaternion ?? [0, 0, 0, 1];
		const quaternion = [w * lx + x * lw, y * lw + z * lx, z * lw - y * lx, w * lw - x * lx] as const;
		change(item.id, i, { ...piece, at: { ...piece.at, quaternion } });
	});
}

/** The waves off both sides of a buzzer that sounds, the symbol's own, level with its top. */
function soundWaves(pieces: readonly Piece[]): Piece[] {
	const can = pieces.find((piece) => piece.shape === 'lathe');
	if (can?.shape !== 'lathe') return [];
	const [x, y, z] = can.at.position;
	const top = y + Math.max(...can.geometry.profile.map((p) => p.y));
	return WAVES.flatMap((radius) =>
		[0, Math.PI].map((side): Piece => ({
			shape: 'tube',
			geometry: {
				path: Array.from({ length: 9 }, (_, i): Vec3 => {
					const angle = side + (i / 8 - 0.5) * WAVE_SWEEP;
					return [x + radius * Math.cos(angle), top, z + radius * Math.sin(angle)];
				}),
				radius: 0.25 * MM,
				sides: 5
			},
			at: { position: [0, 0, 0] },
			material: 'mark',
			colour: SOUND
		}))
	);
}

/** What is painted on the glass of a display or an instrument, or null with nothing to show. */
function screenOn(item: SceneItem, instance: Instance, faces: ReturnType<typeof facesOf>): Screen | null {
	const key = screenKey(faces, instance);
	const glass = item.pieces.find((piece) => piece.role === 'screen');
	if (key === null || glass?.shape !== 'box') return null;
	const [width, height, depth] = glass.geometry.size;
	const [x, y, z] = glass.at.position;
	return {
		id: instance.id,
		at: [x, y + height / 2 + SKIN, z],
		width,
		depth,
		over: SCREENS[instance.kind],
		key: `${key}/${instance.params.colour ?? ''}`,
		paint: (painter) => drawFace(painter, faces, uprightOf(instance))
	};
}

/** The instruments whose glass is worth reading with no run: a pattern as it is edited, and curves, which take none. */
const READ_AT_REST: ReadonlySet<string> = new Set([PATTERN_KIND, TRACER_KIND]);

/** What a board shows while nothing runs, or null with nothing to show. */
export function restLook({ schematic, scene }: Pick<LiveSource, 'schematic' | 'scene'>, curves?: BreadboardView['curves']): LiveLook | null {
	const kinds = new Map(schematic.instances.filter(({ kind }) => READ_AT_REST.has(kind)).map((i) => [i.id, i] as const));
	if (kinds.size === 0) return null;
	const faces = facesOf(null, '', curves);
	const screens = scene.items.flatMap((item) => {
		const instance = item.kind === 'holder' ? kinds.get(item.id) : undefined;
		return (instance && screenOn(item, instance, faces)) ?? [];
	});
	return { pieces: new Map(), holes: new Map(), glows: [], screens, extras: [], lit: new Map() };
}

/** The run at one instant, as what the 3D board changes to show it. */
export function liveLook({ schematic, breadboard, scene, holeNet }: LiveSource, live: LiveBoard): LiveLook {
	const look: LiveLook = { pieces: new Map(), holes: new Map(), glows: [], screens: [], extras: [], lit: new Map() };

	if (live.showVoltage) {
		const boards = new Set(breadboard.boards.map((board) => board.id));
		for (const set of scene.holes) {
			// A board's holes, as on the flat board: a socket is not tinted.
			if (!boards.has(set.holder)) continue;
			for (const key of set.keys) {
				const net = holeNet.get(key);
				if (net === undefined || live.floating.has(net)) continue;
				const volts = live.netVoltage.get(net);
				if (volts !== undefined) look.holes.set(key, voltageColour(volts, live.voltageRange));
			}
		}
	}

	const instances = new Map(schematic.instances.map((i) => [i.id, i] as const));
	const change = (item: string, index: number, piece: Piece) => {
		let changed = look.pieces.get(item);
		if (!changed) look.pieces.set(item, (changed = new Map()));
		changed.set(index, piece);
	};

	for (const item of scene.items) {
		const instance = instances.get(item.id);
		if (!instance) continue;

		if (item.kind === 'part' && SLIDES.has(instance.kind)) {
			// The board has the knob where a run starts: it is moved where a hand has put it since.
			if (live.pressed.has(instance.id) === atRest(instance).thrown) continue;
			if (instance.kind === 'tilt') tip(item, change, !live.pressed.has(instance.id));
			else move(item, change);
			continue;
		}

		if (item.kind === 'part' && instance.kind === DIP_KIND) {
			const closed = live.hands?.get(instance.id)?.down;
			if (!closed) continue;
			const rest = dipRest(instance);
			// A cap a position, in their order.
			let position = 0;
			item.pieces.forEach((piece, i) => {
				if (piece.role !== 'cap' || !piece.travel) return;
				const key = String(++position);
				if (closed.has(key) !== rest.has(key)) change(item.id, i, { ...moved(piece, piece.travel), travel: piece.travel });
			});
			continue;
		}

		if (item.kind === 'part' && instance.kind === ELECTROLYTIC_KIND) {
			const burn = live.burnouts.get(instance.id);
			if (burn && live.time >= burn.time) look.extras.push(...openedTop(item.pieces.filter((piece) => piece.role === 'cap')));
			continue;
		}

		if (item.kind === 'part' && instance.kind === 'fuse') {
			const burn = live.burnouts.get(instance.id);
			if (!burn || live.time < burn.time) continue;
			// Its element is gone, and what it left on the glass is not a lighting effect either.
			move(item, change);
			item.pieces.forEach((piece, i) => {
				if (piece.role === 'lens') change(item.id, i, { ...piece, colour: BOARD_COLOURS.soot });
			});
			look.lit.set(instance.name, 0);
			continue;
		}

		if (item.kind === 'part' && instance.kind === BUZZER_KIND) {
			// Shown as on the flat board, and heard as on the schematic.
			if (!toneAt(live.buzzers?.get(instance.name), live.time)) continue;
			look.lit.set(`${instance.name}.sound`, 1);
			look.extras.push(...soundWaves(item.pieces));
			continue;
		}

		const modules = family('modules');
		if (modules && item.kind === 'holder' && HAND_KINDS.has(instance.kind)) {
			const state = live.hands?.get(instance.id);
			const { x, y: z } = item.at!;
			const caps = modules.capPieces(instance, state);
			item.pieces.forEach((piece, i) => {
				const cap = piece.role === 'cap' && caps.shift();
				if (cap) change(item.id, i, moved(cap, [x, PCB_TOP, z]));
			});
			for (const key of state?.down ?? []) look.lit.set(`${instance.name}.${key}`, 1);
			look.extras.push(...modules.handMarks(instance, state, SOUND).map((piece) => moved(piece, [x, PCB_TOP, z])));
			// A sensor that is set by hand has lights too.
			if (!moduleOf(instance.kind)?.lights.length) continue;
		}

		if (item.kind === 'part' && instance.kind === 'pushbutton') {
			if (!live.pressed.has(instance.id)) continue;
			item.pieces.forEach((piece, i) => {
				if (piece.role !== 'cap') return;
				const [x, y, z] = piece.at.position;
				change(item.id, i, { ...piece, at: { ...piece.at, position: [x, y - CAP_TRAVEL, z] } });
			});
			continue;
		}

		if (item.kind === 'part' && (instance.kind === 'led' || instance.kind === BICOLOUR_KIND || instance.kind === RGB_KIND || instance.kind === 'lamp')) {
			const dome = item.pieces.find((piece) => piece.role === 'lens' && piece.shape === 'sphere');
			const gone = (key: string) => live.time >= (live.burnouts.get(key)?.time ?? Infinity);
			const three = instance.kind === RGB_KIND;
			if (three ? RGB_CHANNELS.every(({ key }) => gone(`${instance.id}:${key}`)) : gone(instance.id)) {
				// The failure is a fact about the circuit, not a lighting effect: shown whatever the light toggle says.
				item.pieces.forEach((piece, i) => {
					if (piece.role === 'lens') change(item.id, i, { ...piece, colour: BOARD_COLOURS.burntLens });
				});
				if (dome?.shape === 'sphere') look.extras.push(boltOver(dome.at.position, dome.geometry.radius, item.pieces));
				look.lit.set(instance.name, 0);
				continue;
			}
			const current = live.instanceCurrent.get(instance.id) ?? 0;
			const filament = instance.kind === 'lamp';
			const mixed = three && live.showLight ? rgbLight(instance.id, live.segmentCurrent, gone) : null;
			const led = lensLight(instance, current);
			const lit = three ? (mixed?.lit ?? 0) : live.showLight ? (filament ? lampLevel(current, instance.params) : led.lit) : 0;
			look.lit.set(instance.name, lit);
			if (lit === 0) continue;
			const rgb = mixed ? mixed.rgb : filament ? FILAMENT : led.rgb;
			const emissive = emissiveOf(rgb, lit);
			item.pieces.forEach((piece, i) => {
				if (piece.role === 'lens') change(item.id, i, { ...piece, emissive });
			});
			if (!dome || !led.halo) continue;
			const [x, y, z] = dome.at.position;
			const level = Math.min(lit, 1);
			look.glows.push({ at: [x, y, z], radius: LED_HALO.from + LED_HALO.more * level, rgb, alpha: haloAlpha(lit), flat: false });
			look.glows.push({
				at: [x, surfaceHeight(breadboard, { x, y: z }) + 2 * SKIN, z],
				radius: FLOOR_HALO.from + FLOOR_HALO.more * level,
				rgb,
				alpha: FLOOR_HALO.alpha * level,
				flat: true
			});
			continue;
		}

		const display = item.kind === 'part' ? displayOf(instance.kind) : null;
		if (display) {
			const { rgb } = ledColour(instance.params.colour);
			/** Each digit's or bar's light: how much, of how many, and the middle of it. */
			const groups = new Map<string, { lit: number; of: number; x: number; y: number; z: number }>();
			for (const lamp of display.lamps) {
				const shape = item.pieces.find((piece) => piece.light === lamp.key);
				if (shape?.shape !== 'extrude') continue;
				const key = `${instance.id}:${lamp.key}`;
				const burn = live.burnouts.get(key);
				const burnt = burn !== undefined && live.time >= burn.time;
				const lit = !burnt && live.showLight ? lightLevel(live.segmentCurrent.get(key) ?? 0) : 0;
				look.lit.set(`${instance.name}.${lamp.key}`, lit);
				const group = groups.get(lamp.group) ?? { lit: 0, of: 0, x: 0, y: 0, z: 0 };
				groups.set(lamp.group, group);
				const { outline } = shape.geometry;
				const way = facesBack(shape) ? -1 : 1;
				group.lit += lit;
				group.of++;
				group.x += shape.at.position[0] + (way * outline.reduce((sum, p) => sum + p.x, 0)) / outline.length;
				group.y = shape.at.position[1];
				group.z += shape.at.position[2] + (way * outline.reduce((sum, p) => sum + p.y, 0)) / outline.length;
				if (!burnt && lit === 0) continue;
				// Over the shape that is there, which is part of the board and is not made again.
				look.extras.push({
					...shape,
					geometry: { ...shape.geometry, depth: 2 * LAMP_PROUD },
					material: 'mark',
					colour: burnt ? BOARD_COLOURS.burntLamp : lampInk(rgb, lit)
				});
				if (burnt) look.extras.push(crackOver(lamp, shape));
			}
			for (const { lit, of, x, y, z } of groups.values()) {
				if (lit === 0) continue;
				look.glows.push({
					at: [x / of, y + 3 * LAMP_PROUD, z / of],
					radius: display.halo * MM,
					rgb,
					alpha: FACE_HALO * Math.min(Math.sqrt(lit / of), 1),
					flat: true
				});
			}
			continue;
		}

		if (item.kind === 'holder' && instance.kind === LEDMATRIX_KIND) {
			const { rgb } = ledColour('red');
			for (const piece of item.pieces) {
				if (piece.light === undefined || piece.shape !== 'extrude') continue;
				const key = `${instance.id}:${piece.light}`;
				const burnt = live.time >= (live.burnouts.get(key)?.time ?? Infinity);
				const lit = !burnt && live.showLight ? lightLevel(live.segmentCurrent.get(key) ?? 0) : 0;
				look.lit.set(`${instance.name}.${piece.light}`, lit);
				// As a display's bars: over the shape that is there, which is part of the board and is not made again.
				if (burnt || lit > 0) {
					look.extras.push({ ...piece, geometry: { ...piece.geometry, depth: 2 * piece.geometry.depth }, material: 'mark', colour: burnt ? BOARD_COLOURS.burntLamp : lampInk(rgb, lit) });
				}
			}
			continue;
		}

		// Its shaft turns, and it has no glass either.
		if (modules && item.kind === 'holder' && instance.kind === STEPPER_KIND) {
			const frame = frameAt(live.matrices?.get(instance.name) ?? [], live.time);
			const { x, y: z } = item.at!;
			const shaft = modules.stepperTurned(frame ? stepperDegrees(frame) : 0);
			item.pieces.forEach((piece, i) => {
				const turn = piece.role === 'cap' && shaft.shift();
				if (turn) change(item.id, i, moved(turn, [x, PCB_TOP, z]));
			});
			// Its board's lights are lit further down, with every module's.
		}

		// Before the screens: it has no glass, but a light for each segment.
		if (item.kind === 'holder' && instance.kind === TM1637_KIND) {
			const { rgb } = ledColour('red');
			const frame = frameAt(live.matrices?.get(instance.name) ?? [], live.time);
			for (const piece of item.pieces) {
				if (piece.light === undefined || piece.shape !== 'extrude') continue;
				const lit = frame ? tm1637Level(tm1637Shown(frame), piece.light) : 0;
				look.lit.set(`${instance.name}.${piece.light}`, lit);
				// Over the shape that is there: only a lens or a cap can be changed where it is.
				if (lit > 0) look.extras.push({ ...piece, geometry: { ...piece.geometry, depth: 2 * piece.geometry.depth }, material: 'mark', colour: lampInk(rgb, lit) });
			}
			continue;
		}

		if (item.kind === 'holder' && instance.kind === PIXELS_KIND) {
			// Not gated on `showLight`, as on the flat board: they are the circuit's output.
			const colours = pixelsAt(live, instance.name);
			if (!colours) continue;
			item.pieces.forEach((piece, i) => {
				if (piece.role !== 'lens' || piece.light === undefined) return;
				const { rgb, lit } = pixelLight(colours[Number(piece.light)] ?? 0);
				look.lit.set(`${instance.name}.${piece.light}`, lit);
				if (lit === 0) return;
				// Its own colour gives way to the light's: a white window lit red is red.
				const colour = `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
				change(item.id, i, { ...piece, colour, emissive: emissiveOf(rgb, lit) });
				const [x, y, z] = piece.at.position;
				look.glows.push({
					at: [x, y + 0.3 * MM, z],
					radius: PIXEL_HALO.from + PIXEL_HALO.more * lit,
					rgb,
					alpha: haloAlpha(lit),
					flat: false
				});
			});
			continue;
		}

		if (item.kind === 'holder' && Object.hasOwn(SCREENS, instance.kind)) {
			// Not gated on `showLight` either.
			const screen = screenOn(item, instance, facesOf(live, ''));
			if (screen) look.screens.push(screen);
			continue;
		}

		const sensed = comparatorSensor(instance.kind);
		if (modules && item.kind === 'holder' && (instance.kind === WATER_KIND || instance.kind === TOUCH_KIND)) {
			const { x, y: z } = item.at!;
			const pieces =
				instance.kind === WATER_KIND
					? modules.wetPieces('water', Number(instance.params.wetness ?? 0))
					: modules.touchMarks(Number(instance.params.touched ?? 0) >= CONTACT_AT, BOARD_COLOURS.silk);
			look.extras.push(...pieces.map((piece) => moved(piece, [x, PCB_TOP, z])));
		}

		if (modules && sensed && item.kind === 'holder') {
			const value = Number(instance.params[sensed.key] ?? 0);
			const { x, y: z } = item.at!;
			const placed = (piece: Piece) => moved(piece, [x, PCB_TOP, z]);
			if (sensed.head === 'soil' || sensed.head === 'rain') look.extras.push(...modules.wetPieces(sensed.head, value, sensed.legs.length).map(placed));
			if (sensed.head === 'reed' && value >= CONTACT_AT) {
				const blades = modules.reedPieces(true, sensed.legs.length).map(placed);
				const colour = blades[0].colour;
				item.pieces.forEach((piece, i) => {
					const blade = piece.role === 'cap' && piece.colour === colour && blades.shift();
					if (blade) change(item.id, i, blade);
				});
			}
		}

		if (modules && item.kind === 'holder' && instance.kind === RELAY_MODULE_KIND && (live.segmentCurrent.get(`${instance.id}:IN`) ?? 0) > RELAY_LED_ON) {
			const [open, closed] = [modules.relayArm(false), modules.relayArm(true)];
			item.pieces.forEach((piece, i) => {
				if (piece.role !== 'cap' || piece.shape !== 'box') return;
				const [x, y, z] = piece.at.position;
				const [ox, oy, oz] = open.at.position;
				change(item.id, i, moved(closed, [x - ox, y - oy, z - oz]));
			});
		}

		const own = moduleOf(instance.kind)?.lights;
		const lights = chipOf(instance.kind)?.board?.lights ?? own;
		if (!lights) continue;
		item.pieces.forEach((piece, i) => {
			if (piece.role !== 'lens' || !piece.light) return;
			const light = lights.find((l) => l.name === piece.light);
			if (!light) return;
			const level = live.sending?.has(instance.id) ? 1 : lightLevel(live.segmentCurrent.get(`${instance.id}:${light.name}`) ?? 0);
			const lit = live.showLight ? level : 0;
			look.lit.set(`${instance.name}.${light.name}`, lit);
			if (lit === 0) return;
			const { rgb } = ledColour(light.colour);
			change(item.id, i, { ...piece, emissive: emissiveOf(rgb, lit) });
			const [x, y, z] = piece.at.position;
			const up = piece.shape === 'box' ? piece.geometry.size[1] / 2 : 0;
			look.glows.push({
				at: [x, y + up, z],
				radius: BOARD_HALO.from + BOARD_HALO.more * Math.min(lit, 1),
				rgb,
				alpha: haloAlpha(lit),
				// Upright, half of it would be under the plate of a case.
				flat: lights === own
			});
		});
	}
	return look;
}

/** An item's pieces as the run has them: what a check reads. */
export function livePieces(look: LiveLook, item: { id: string; pieces: readonly Piece[] }): Piece[] {
	const changed = look.pieces.get(item.id);
	return changed ? item.pieces.map((piece, i) => changed.get(i) ?? piece) : [...item.pieces];
}

/** How many triangles the run adds to a frame: two a glow and two a display, the bolts, the LEDs of the displays, and each lit lens a second time, for its light. */
export function liveTriangles(look: LiveLook): number {
	let count = 2 * (look.glows.length + look.screens.length);
	for (const piece of look.extras) count += pieceTriangles(piece);
	for (const changed of look.pieces.values()) for (const piece of changed.values()) if (piece.emissive) count += pieceTriangles(piece);
	return count;
}
