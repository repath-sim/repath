/**
 * The bodies of the bench instruments: a handheld multimeter in its holster, a
 * compact signal generator and a power supply, with their 4 mm jacks. In a
 * module's frame, as in `modules.ts`: from its centre, and heights above the
 * top of a circuit board, though these have none and stand on the table.
 */

import type { Vec2 } from '../../../canvas/geometry';
import { GENERATOR_KIND, GENERATOR_SCREEN, METER_KIND, METER_SCREEN, SUPPLY_KIND, SUPPLY_SCREEN } from '../../../schematic/instruments';
import type { Instance } from '../../../schematic/model';
import { BOARD_COLOURS, KEY_DARK, KEY_LIT } from '../../colours';
import { JACK, grown, lookOf, moduleOf, onFace, SHAPES, type Module } from '../../modules';
import { INKS } from '../inks';
import { holderPrint } from '../labels';
import { SKIN, moved, slab, turnTo, turned, type Piece, type PieceMaterial } from '../pieces';
import { JACK_DEPTH, MM, PCB_TOP } from '../space';
import { standing, type Standing } from './soldered';

const YELLOW = '#e0a516';
const SHELL = '#d3d6da';
const RED = '#b3261e';
const BLACK = '#141519';
const KNOB = '#3c414a';
const KEY = '#8d949e';
const SUPPLY_SHELL = '#30353d';
/** How far a supply's knobs stand out of its face. */
const KNOB_TOP = 5.5 * MM;

/** How much wider a part is than its outline on the face, so the line printed there is under it. */
const COVER = 2;

/** A height over the table, in a module's frame. */
const over = (table: number) => table - PCB_TOP;

type Box = Standing['box'];
const boundsOf = (outline: readonly Vec2[]): Box => [
	Math.min(...outline.map((p) => p.x)),
	Math.min(...outline.map((p) => p.y)),
	Math.max(...outline.map((p) => p.x)),
	Math.max(...outline.map((p) => p.y))
];

/** An outline raised between two heights. */
function raised(outline: readonly Vec2[], from: number, to: number, colour: string, more: { holes?: Vec2[][]; bevel?: number; material?: PieceMaterial } = {}): Piece {
	const { material = 'plastic', ...shape } = more;
	return { shape: 'extrude', geometry: { outline: [...outline], depth: to - from, ...shape }, at: { position: [0, from, 0] }, material, colour };
}

/** A shape turned about an axis that is up unless it is said to go another way. */
function round(profile: ReadonlyArray<readonly [number, number]>, at: readonly [number, number, number], colour: string, more: { sides?: number; material?: PieceMaterial; way?: readonly [number, number, number]; faceted?: boolean } = {}): Piece {
	const { sides = 28, material = 'plastic', way, faceted } = more;
	return {
		shape: 'lathe',
		geometry: { profile: profile.map(([x, y]) => ({ x, y })), sides, ...(faceted ? { faceted } : {}) },
		at: { position: at, ...(way ? { quaternion: turnTo(way) } : {}) },
		material,
		colour
	};
}

const ringOf = (x: number, y: number, r: number, sides = 28): Vec2[] =>
	Array.from({ length: sides }, (_, i) => ({ x: x + r * Math.cos((i / sides) * 2 * Math.PI), y: y + r * Math.sin((i / sides) * 2 * Math.PI) }));

/** A 4 mm jack: a collar in its colour round a well, and the contact at the bottom of it. `down` is how much of the collar is seen under its mouth, and `foot` how wide a flange it has there. */
function jack(name: string, x: number, z: number, top: number, colour: string, down: number, foot = 0): Standing {
	const { well } = JACK;
	const neck = JACK.radius + COVER;
	const radius = Math.max(neck, foot);
	const edge = 0.4 * MM;
	return standing(name, [x - radius, z - radius, x + radius, z + radius], top - Math.max(down, JACK_DEPTH), top, [
		round(
			[
				...(foot
					? ([
							[neck, -down - JACK_DEPTH],
							[neck, -down],
							[foot, -down],
							[foot, 1.6 * MM - down],
							[foot - 0.6 * MM, 2.2 * MM - down],
							[neck, 2.2 * MM - down]
						] as const)
					: ([[neck, -down]] as const)),
				[neck, -edge],
				[neck - edge, 0],
				[well + edge, 0],
				[well, -edge],
				[well, -JACK_DEPTH],
				[0, -JACK_DEPTH]
			],
			[x, top, z],
			colour
		),
		round([[2.6 * MM, 0], [2.6 * MM, SKIN / 2], [0, SKIN / 2]], [x, top - JACK_DEPTH, z], INKS.tin, { sides: 20, material: 'metal' })
	]);
}

/** The face of a case, with its print: inside the frame round it, a little lower than that. */
function front(kind: string, outline: readonly Vec2[], from: number, to: number, holes?: Vec2[][]): Piece {
	const whole = boundsOf(moduleOf(kind)!.bench?.case ?? (kind === METER_KIND ? SHAPES.METER_HOLSTER : kind === GENERATOR_KIND ? SHAPES.GENERATOR_CASE : SHAPES.SUPPLY_CASE));
	const [left, top, right, bottom] = boundsOf(outline);
	const [w, h] = [whole[2] - whole[0], whole[3] - whole[1]];
	const made = raised(outline, from, to, moduleOf(kind)!.colour, { holes, material: 'print' });
	const texture = {
		name: holderPrint(kind),
		region: [(left - whole[0]) / w, (top - whole[1]) / h, (right - whole[0]) / w, (bottom - whole[1]) / h] as const
	};
	return { ...made, geometry: { ...made.geometry, texture } } as Piece;
}

/** The glass, which a run paints on, and the frame round it. */
export function display(module: Module, glass: Parameters<typeof onFace>[1], bezel: readonly Vec2[], on: number, colour: string): Standing[] {
	const { x, y, w, h } = onFace(module.face!, glass);
	const mouth = [
		{ x, y },
		{ x: x + w, y },
		{ x: x + w, y: y + h },
		{ x, y: y + h }
	];
	return [
		standing('bezel', boundsOf(bezel), on, on + 0.8 * MM, [raised(bezel, on, on + 0.8 * MM, BLACK, { holes: [mouth] })]),
		standing('glass', [x, y, x + w, y + h], on, on + 0.3 * MM, [{ ...slab(x, y, w, h, on, on + 0.3 * MM, colour), material: 'gloss', role: 'screen' }])
	];
}

/** The case stands higher round its face than the face is, which is what counts as its top. */
export function meter(): Standing[] {
	const module = moduleOf(METER_KIND)!;
	const face = over(module.casing!.face);
	const mouth = over(module.casing!.sockets);
	const jacks = Object.entries(module.pins);
	const { x, y } = SHAPES.METER_DIAL;
	const r = SHAPES.METER_DIAL.r + COVER;
	return [
		standing('case', boundsOf(SHAPES.METER_HOLSTER), over(0), face, [
			raised(SHAPES.METER_HOLSTER, over(0), over(27 * MM), YELLOW, { holes: [[...SHAPES.METER_FRONT]], bevel: 3 * MM }),
			front(METER_KIND, SHAPES.METER_FRONT, over(12 * MM), face, jacks.map(([, pin]) => ringOf(pin.x, pin.y, JACK.radius - 0.1 * MM)))
		]),
		...display(module, METER_SCREEN, SHAPES.METER_BEZEL, face, '#8f9b80'),
		standing('dial', [x - r, y - r, x + r, y + r], face, face + 2 * MM, [
			round([[r, 0], [r, 1.2 * MM], [r - 0.8 * MM, 2 * MM], [0, 2 * MM]], [x, face, y], KNOB, { sides: 48 })
		]),
		...jacks.map(([name, pin]) => jack(`jack-${name}`, pin.x, pin.y, mouth, name === 'COM' ? BLACK : RED, JACK_DEPTH))
	];
}

/** What a part's settings turn or light: a meter's grip, with the line on it at the function, and a supply's knobs and output keys. */
export function dialPieces(instance: Instance): Piece[] {
	const { dial, knobs = [], keys = [], casing } = moduleOf(lookOf(instance)) ?? {};
	if (!casing) return [];
	const face = over(casing.face);
	const pieces: Piece[] = [];
	if (dial) {
		const on = face + 2 * MM;
		const top = on + 8 * MM;
		const degrees = dial.turn(instance.params);
		pieces.push(
			...[raised(SHAPES.METER_GRIP, on, top, BLACK, { bevel: 1.4 * MM }), slab(-3.5, -94, 7, 70, top - 0.2 * MM, top + 0.15 * MM, '#f1f3f5')].map((piece) =>
				moved(turned(piece, degrees), [dial.x, 0, dial.y])
			)
		);
	}
	for (const knob of knobs) {
		const line = slab(-4, -SHAPES.SUPPLY_KNOB.r + 5, 8, 30, face + KNOB_TOP - 0.2 * MM, face + KNOB_TOP + 0.15 * MM, '#f8f9fa');
		pieces.push(moved(turned(line, knob.turn(instance.params)), [knob.x, 0, knob.y]));
	}
	for (const { x, y, w, h, on } of keys) {
		pieces.push({
			...slab(x - COVER, y - COVER, w + 2 * COVER, h + 2 * COVER, face, face + 2.4 * MM, on(instance.params) ? KEY_LIT : KEY_DARK, 0.6 * MM),
			material: 'gloss'
		});
	}
	return pieces;
}

/**
 * A bench supply in a dark case round a light front: the glass across it, two
 * knobs a channel, and binding posts on wide collars in their own colour, so
 * that a plug of another does not hide which is which.
 */
export function supply(channels: 1 | 2): Standing[] {
	const kind = channels === 2 ? `${SUPPLY_KIND}-2` : SUPPLY_KIND;
	const module = moduleOf(kind)!;
	const face = over(module.casing!.face);
	const mouth = over(module.casing!.sockets);
	const [left, back, right, near] = boundsOf(SHAPES.SUPPLY_CASE);
	const foot = over(2.5 * MM);
	const feet = [left + 40, right - 104].flatMap((x) => [back + 40, near - 104].map((z) => slab(x, z, 64, 64, over(0), foot, BLACK, 0.4 * MM)));
	const r = SHAPES.SUPPLY_KNOB.r + COVER;
	return [
		standing('case', [left, back, right, near], over(0), face, [
			raised(SHAPES.SUPPLY_CASE, foot, over(30 * MM), SUPPLY_SHELL, { holes: [[...SHAPES.SUPPLY_FRONT]], bevel: 2 * MM }),
			front(kind, SHAPES.SUPPLY_FRONT, over(16 * MM), face, module.posts!.map(({ x, y }) => ringOf(x, y, JACK.radius - 0.1 * MM))),
			...feet
		]),
		...display(module, SUPPLY_SCREEN, SHAPES.SUPPLY_BEZEL, face, '#070a0d'),
		...module.knobs!.map(({ x, y }, i) =>
			standing(`knob-${i}`, [x - r, y - r, x + r, y + r], face, face + KNOB_TOP, [
				round([[r, 0], [r, 1.5 * MM], [r - 1 * MM, 2.2 * MM], [r - 1.3 * MM, KNOB_TOP - 1 * MM], [r - 2.2 * MM, KNOB_TOP], [0, KNOB_TOP]], [x, face, y], KNOB, { sides: 32 })
			])
		),
		...Object.keys(module.pins).map((name, i) => {
			const { x, y, r, colour } = module.posts![i];
			return jack(`post-${name}`, x, y, mouth, colour, mouth - face, r + COVER);
		})
	];
}

/** A counter or a wattmeter: a case as the supply's, its glass over its posts and nothing to turn. */
export function bench(kind: string, glass: Parameters<typeof onFace>[1]): Standing[] {
	const module = moduleOf(kind)!;
	const outlines = module.bench!;
	const face = over(module.casing!.face);
	const mouth = over(module.casing!.sockets);
	const [left, back, right, near] = boundsOf(outlines.case);
	const foot = over(2.5 * MM);
	const feet = [left + 40, right - 104].flatMap((x) => [back + 40, near - 104].map((z) => slab(x, z, 64, 64, over(0), foot, BLACK, 0.4 * MM)));
	return [
		standing('case', [left, back, right, near], over(0), face, [
			raised(outlines.case, foot, over(30 * MM), SUPPLY_SHELL, { holes: [[...outlines.front]], bevel: 2 * MM }),
			front(kind, outlines.front, over(16 * MM), face, module.posts!.map(({ x, y }) => ringOf(x, y, JACK.radius - 0.1 * MM))),
			...feet
		]),
		...display(module, glass, outlines.bezel, face, '#08140f'),
		...Object.keys(module.pins).map((name, i) => {
			const { x, y, r, colour } = module.posts![i];
			return jack(`post-${name}`, x, y, mouth, colour, mouth - face, r + COVER);
		})
	];
}

/** Red for the signal and black for 0 V, on a BNC. */
export function generator(): Standing[] {
	const module = moduleOf(GENERATOR_KIND)!;
	const face = over(module.casing!.face);
	const mouth = over(module.casing!.sockets);
	const foot = over(2.5 * MM);
	const [left, back, right, near] = boundsOf(SHAPES.GENERATOR_CASE);
	const axis = over(11 * MM);
	const block = { from: over(4 * MM), to: over(18 * MM) };
	const towards = [0, 0, 1] as const;
	const { flange, barrel, collar } = SHAPES.BNC;
	const feet = [left + 60, right - 124].flatMap((x) => [back + 40, near - 104].map((z) => slab(x, z, 64, 64, over(0), foot, BLACK, 0.4 * MM)));
	const vents = Array.from({ length: 9 }, (_, i) => slab(-160 + i * 40, back - 0.1 * MM, 16, 1 * MM, over(9 * MM), over(21 * MM), BLACK));
	const { x, y } = SHAPES.GENERATOR_KNOB;
	const r = SHAPES.GENERATOR_KNOB.r + COVER;
	return [
		standing('case', [left, back - 0.1 * MM, right, near], over(0), face, [
			raised(SHAPES.GENERATOR_CASE, foot, over(30 * MM), SHELL, { holes: [[...SHAPES.GENERATOR_FRONT]], bevel: 2 * MM }),
			front(GENERATOR_KIND, SHAPES.GENERATOR_FRONT, over(16 * MM), face),
			...feet,
			...vents
		]),
		...display(module, GENERATOR_SCREEN, SHAPES.GENERATOR_BEZEL, face, '#0b1712'),
		standing('knob', [x - r, y - r, x + r, y + r], face, face + 12 * MM, [
			round([[r, 0], [r, 1.5 * MM], [r - 1.5 * MM, 2.2 * MM], [r - 2 * MM, 11 * MM], [r - 3 * MM, 12 * MM], [0, 12 * MM]], [x, face, y], KNOB, { sides: 40 }),
			slab(x - 3.5, y - 54, 7, 34, face + 11.8 * MM, face + 12.15 * MM, '#f1f3f5')
		]),
		...SHAPES.GENERATOR_KEYS.map((key) => grown(key, COVER)).map((key, i) =>
			standing(`key-${i}`, [key.x, key.y, key.x + key.w, key.y + key.h], face, face + 2.2 * MM, [slab(key.x, key.y, key.w, key.h, face, face + 2.2 * MM, KEY, 0.6 * MM)])
		),
		standing('bnc', [SHAPES.BNC.x - collar.r, near, SHAPES.BNC.x + collar.r, collar.to], axis - collar.r, axis + collar.r, [
			round([[6.5 * MM, 0], [6.5 * MM, flange - near], [0, flange - near]], [SHAPES.BNC.x, axis, near], INKS.tin, { sides: 6, material: 'metal', way: towards, faceted: true }),
			round([[barrel, 0], [barrel, collar.from - flange + 2]], [SHAPES.BNC.x, axis, flange], INKS.tin, { sides: 24, material: 'metal', way: towards }),
			round([[0, 0], [collar.r - 0.6 * MM, 0], [collar.r, 0.6 * MM], [collar.r, collar.to - collar.from]], [SHAPES.BNC.x, axis, collar.from], INKS.steel, { sides: 24, material: 'metal', way: towards, faceted: true })
		]),
		standing('adapter', [SHAPES.ADAPTER.x, SHAPES.ADAPTER.y, SHAPES.ADAPTER.x + SHAPES.ADAPTER.w, SHAPES.ADAPTER.y + SHAPES.ADAPTER.h], block.from, block.to, [
			slab(SHAPES.ADAPTER.x, SHAPES.ADAPTER.y, SHAPES.ADAPTER.w, SHAPES.ADAPTER.h, block.from, block.to, BOARD_COLOURS.chip, 1 * MM)
		]),
		...Object.entries(module.pins).map(([name, pin]) => jack(`post-${name}`, pin.x, pin.y, mouth, name === 'OUT' ? RED : BLACK, mouth - block.to))
	];
}
