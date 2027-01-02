/**
 * The modules that lie beside a breadboard and join it by jumpers: a servo,
 * an LCD, a motor, a relay.
 *
 * Each has the shape a circuit board has (`BoardShape`), so both views draw
 * it and plug jumpers into it as they do an Uno. Sizes are the real ones, in
 * table units, where a pitch is 2.54 mm; the schematic's symbols are smaller,
 * and are put on the module at `face`. The sockets are on the edge nearest
 * the board, a pitch apart, whatever edge the real header is on.
 *
 * The shapes of the parts that come on demand are in `shapes/`.
 *
 * No import of the drawing: the compiler's code reads this too.
 */

import type { Vec2 } from '../canvas/geometry';
import type { Painter } from '../canvas/painter';
import type { BoardShape } from '../schematic/chips';
import { chipOf, numberedTransistor, type Instance } from '../schematic/model';
import { BRIDGE_KIND, FLAT_BRIDGE } from '../schematic/bridge';
import { BUZZER_KIND, isActiveBuzzer } from '../schematic/buzzer';
import { DHT_KIND } from '../schematic/dht22';
import { SUPPLY_KIND, supplyChannels } from '../schematic/instruments';
import { pixelCount, PIXELS_KIND, pixelShape, ringSpots, type PixelShape } from '../schematic/ws2812';
import { DIP_KIND, dipCount } from '../schematic/dip-switch';
import { PITCH } from './board';
import { gateLook } from './carriers';

export interface Module extends BoardShape {
	/** Where the symbol's origin is on the module, and how much larger the module is: what a run shows is drawn there. */
	face?: { x: number; y: number; scale: number };
	/** Where each of its addressable LEDs is, the first one first, and how far it is turned clockwise. */
	pixels?: ReadonlyArray<{ x: number; y: number; turn: number }>;
	/**
	 * It has a case of its own and 4 mm jacks, in place of a circuit board and a
	 * header: how high over the table its printed face is, and the mouths of its jacks.
	 */
	casing?: { face: number; sockets: number };
	/** Of a counter or a wattmeter: the outlines its case in 3D is raised from. */
	bench?: { case: ReturnType<typeof roundRect>; front: ReturnType<typeof roundRect>; bezel: ReturnType<typeof roundRect> };
	/** What a run shows on it of what it senses, the painter at its middle. */
	sensed?: (painter: Painter, params: Instance['params'], running: boolean, ink: string) => void;
	/** A dial that its settings turn: its middle, its grip as it is drawn pointing up, and how far it is turned, clockwise in degrees. */
	dial?: { x: number; y: number; grip: string; turn: (params: Instance['params']) => number };
	/** The same for each knob of an instrument with several. */
	knobs?: ReadonlyArray<NonNullable<Module['dial']>>;
	/** Keys that are lit or not by its settings. */
	keys?: ReadonlyArray<{ x: number; y: number; w: number; h: number; on: (params: Instance['params']) => boolean }>;
	/** Binding posts, each in its colour in both views. */
	posts?: ReadonlyArray<{ x: number; y: number; r: number; colour: string }>;
	/** What of the table it covers, when that is not the rectangle round it: its shadow is under these. */
	covers?: readonly Rectangle[];
	/** What is printed on it in a colour of its own, in 3D: under the rest of the print. */
	tints?: ReadonlyArray<{ path: string; colour: string }>;
	/** How far a socket stands out past the edge away from the board: its name is clear of it. */
	out?: number;
	/** The colour of its circuit board, of its plug, or of its face, in 3D. */
	colour: string;
	/** What is printed on it in 3D, where the white of silkscreen would not show. */
	ink?: string;
	/**
	 * The names of its pins are nearly as large as a pitch in the flat view, to be
	 * read at the zoom a whole breadboard is seen at: turned a quarter over a row.
	 */
	largeNames?: boolean;
	/** The smallest its print is drawn on the flat board, in pixels: 7 where it does not say. */
	leastPrint?: number;
	/** Pins in a screw terminal: no header is over these. */
	bare?: readonly string[];
	/** Where its print is on top of what stands on it, and how high that is over the circuit board. */
	tops?: ReadonlyArray<{ rect: Rectangle; height: number }>;
}

/** A millimetre on the table. */
export const MM = PITCH / 2.54;

/** Sockets in a row along the bottom, a pitch apart, about the middle and level with the board's columns. */
export const row = (names: readonly string[], y: number) =>
	Object.fromEntries(names.map((name, i) => [name, { x: (i - Math.floor(names.length / 2)) * PITCH, y }]));

export const box = (x: number, y: number, w: number, h: number) => `M${x} ${y} H${x + w} V${y + h} H${x} Z`;

/** A wire of a module's own as it is seen from above: where it starts, the two places it is pulled to, and where it ends. */
export type Cable = ReadonlyArray<readonly [number, number]>;

export const curve = ([a, b, c, d]: Cable) => `M${a} C${b} ${c} ${d}`;

export const circle = (x: number, y: number, r: number) => `M${x - r} ${y} A${r} ${r} 0 0 0 ${x + r} ${y} A${r} ${r} 0 0 0 ${x - r} ${y}`;

export type Rectangle = { x: number; y: number; w: number; h: number };

/** A rectangle of the symbol, where it is on the module. */
export function onFace(face: NonNullable<Module['face']>, r: Rectangle): Rectangle {
	return { x: face.x + r.x * face.scale, y: face.y + r.y * face.scale, w: r.w * face.scale, h: r.h * face.scale };
}

export const boxOf = (r: Rectangle) => box(r.x, r.y, r.w, r.h);

/**
 * A bare relay, 19 mm by 15.5 mm, with its five pins in a row: the real ones
 * are on no lattice a breadboard has, so it is wired up from beside it. The
 * coil's two are A1 and A2, as IEC 60947 names them.
 */
const RELAY: Module = {
	// The coil over the rails and a transistor, the contact that closes over what it feeds.
	pins: row(['no', 'nc', 'com', 'a', 'b'], 48),
	lead: 0,
	silkscreen: { a: 'A1', b: 'A2', com: 'COM', no: 'NO', nc: 'NC' },
	body: { x: -75, y: -104, w: 150, h: 165 },
	lights: [],
	colour: '#2459a8',
	art: { paint: ['#2459a8'], strokes: [box(-75, -104, 150, 165)], fills: [], print: [{ x: 0, y: -38, text: 'RELAY', size: 11 }] }
};

/** A WS2812B is 5 mm square, with a round window. */
export const PIXEL = { side: 39, window: 15 };

const PIXEL_COLOUR = '#17191d';
/** White plastic, as the case of a sensor or of an addressable LED. */
export const WHITE = '#e8eaee';

const PIXEL_PINS = ['VCC', 'DIN', 'GND', 'DOUT'];

const square = ({ x, y, turn }: { x: number; y: number; turn: number }, side: number) => {
	const [c, s] = [(Math.cos(turn) * side) / 2, (Math.sin(turn) * side) / 2];
	const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => `${(x + i * c - j * s).toFixed(1)} ${(y + i * s + j * c).toFixed(1)}`);
	return `M${corners.join(' L')} Z`;
};

/**
 * Addressable LEDs. A strip has them 6.35 mm apart, as an eight-LED stick does.
 * A ring has them 7.7 mm apart round it, as the usual rings of 12, 16 and 24
 * do, and a tab for the header, which those do not have.
 */
function pixelModule(shape: PixelShape, count: number): Module {
	const row4 = { from: -2.6 * PITCH, to: 1.6 * PITCH };
	const middle = -PITCH / 2;
	const common = {
		lead: 0,
		silkscreen: Object.fromEntries(PIXEL_PINS.map((leg) => [leg, leg])),
		lights: [],
		colour: PIXEL_COLOUR
	};
	if (shape === 'strip') {
		const pitch = 2.5 * PITCH;
		const w = Math.max(count * pitch + 10, row4.to - row4.from);
		const body = { x: middle - w / 2, y: -56, w, h: 120 };
		const pixels = Array.from({ length: count }, (_, i) => ({ x: middle + (i - (count - 1) / 2) * pitch, y: -24, turn: 0 }));
		return {
			...common,
			pins: row(PIXEL_PINS, 48),
			body,
			pixels,
			art: { paint: [PIXEL_COLOUR, ...pixels.map(() => WHITE)], strokes: [boxOf(body), ...pixels.map((p) => square(p, PIXEL.side))], fills: [], print: [] }
		};
	}
	const radius = Math.max((count * 60.6) / (2 * Math.PI), 48);
	const [outer, inner] = [radius + 30, radius - 30];
	const pixels = ringSpots(count, radius).map((spot) => ({ ...spot, x: spot.x + middle }));
	const bottom = outer + 1.6 * PITCH;
	// Round from one side of the tab to the other, in chords too short to see.
	const half = (row4.to - row4.from) / 2;
	const open = Math.asin(half / outer);
	const steps = Math.max(24, Math.round(outer / 3));
	const round = Array.from({ length: steps + 1 }, (_, i) => {
		const angle = Math.PI / 2 + open + (i / steps) * 2 * (Math.PI - open);
		return `${(middle + outer * Math.cos(angle)).toFixed(1)} ${(outer * Math.sin(angle)).toFixed(1)}`;
	});
	return {
		...common,
		pins: row(PIXEL_PINS, bottom - 0.8 * PITCH),
		body: { x: middle - outer, y: -outer, w: 2 * outer, h: outer + bottom },
		pixels,
		art: {
			paint: [PIXEL_COLOUR, ...(inner > 20 ? [null] : []), ...pixels.map(() => WHITE)],
			strokes: [
				`M${round.join(' L')} L${middle + half} ${bottom} L${middle - half} ${bottom} Z`,
				// A hole too small for the LEDs to stand round is left out.
				...(inner > 20 ? [circle(middle, 0, inner)] : []),
				...pixels.map((p) => square(p, PIXEL.side))
			],
			fills: [],
			print: []
		}
	};
}

/** A rectangle with round corners, as its corners' points. */
export function roundRect({ x, y, w, h }: Rectangle, r: number): Vec2[] {
	const STEPS = 6;
	return [
		[x + r, y + r, 180],
		[x + w - r, y + r, 270],
		[x + w - r, y + h - r, 0],
		[x + r, y + h - r, 90]
	].flatMap(([cx, cy, from]) =>
		Array.from({ length: STEPS + 1 }, (_, i) => {
			const angle = ((from + (i * 90) / STEPS) * Math.PI) / 180;
			return { x: Math.round((cx + r * Math.cos(angle)) * 10) / 10, y: Math.round((cy + r * Math.sin(angle)) * 10) / 10 };
		})
	);
}

export const closed = (points: readonly Vec2[]) => `M${points.map((p) => `${p.x} ${p.y}`).join(' L')} Z`;

/** A rectangle with every side so far out. */
export const grown = ({ x, y, w, h }: Rectangle, by: number): Rectangle => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });

/** A 4 mm jack in its collar, from the middle of it. */
export const JACK = { radius: 5.2 * MM, well: 3.9 * MM };

const MODULES: Record<string, Module> = {
	relay: RELAY,
	[PIXELS_KIND]: pixelModule('strip', 8)
};

const kinds = Object.keys(MODULES);

/** The kinds of module that go beside a breadboard: with those whose code has come. */
export const MODULE_KINDS: readonly string[] = kinds;

/** A module that comes with its part's own code, so that an embed fetches it for a circuit that has one: see `../schematic/part-code.ts`. */
export function registerModule(kind: string, module: Module): void {
	if (!(kind in MODULES)) kinds.push(kind);
	MODULES[kind] = module;
}

/**
 * The sizes a shape's file shares with its model in 3D, which must not import
 * it: the models are one download, and would bring every shape with them. A
 * file adds its own as it comes, so read them only for a part that is in.
 */
export const SHAPES = {} as typeof import('./sensors') &
	typeof import('./shapes/adapters') &
	typeof import('./shapes/instruments') &
	typeof import('./shapes/kit') &
	typeof import('./shapes/screens');

/** Looks that are no kind of their own, as a DHT11 or a supply with two channels, and the pixel shapes made so far. */
const looks = new Map<string, Module>();

/** Another look of a part, as `lookOf` names it, which comes with the part's own code. */
export function registerLook(look: string, module: Module): void {
	looks.set(look, module);
}

/**
 * What a part looks like, as `footprintOf`, `moduleOf` and `holderShape` take it: its kind,
 * and with it what else decides its shape, for a part that has more than one.
 */
export function lookOf({ kind, params }: Pick<Instance, 'kind' | 'params'>): string {
	if (kind === 'regulator' || numberedTransistor({ kind, params })) return `${kind}-${params.part}`;
	if (kind === BRIDGE_KIND && params.part === FLAT_BRIDGE) return `${kind}-${params.part}`;
	if (kind === SUPPLY_KIND && supplyChannels(params) === 2) return `${kind}-2`;
	if (kind === DHT_KIND && params.part === 'DHT11') return `${kind}-DHT11`;
	if (kind === DIP_KIND && dipCount({ params }) === 4) return `${kind}-4`;
	if (kind === BUZZER_KIND && isActiveBuzzer(params)) return `${kind}-${params.part}`;
	return kind === PIXELS_KIND ? `${kind}-${pixelShape(params)}-${pixelCount(params)}` : (gateLook({ kind, params }) ?? kind);
}

/** How a module of this look is, beside a breadboard, or undefined for a part that is not one. A kind alone is as it is new. */
export function moduleOf(kind: string): Module | undefined {
	const known = looks.get(kind);
	if (known) return known;
	const [, shape, count] = /^ws2812-(strip|ring)-(\d+)$/.exec(kind) ?? [];
	if (shape) {
		const made = pixelModule(shape as PixelShape, Number(count));
		looks.set(kind, made);
		return made;
	}
	return Object.hasOwn(MODULES, kind) ? MODULES[kind] : undefined;
}

/** The shape of a part that is a circuit board: an Uno's, a Nano's, or a module's. */
export function circuitBoard(kind: string): BoardShape | undefined {
	return chipOf(kind)?.board ?? moduleOf(kind);
}

/** The shape of one that lies beside the board and holds sockets: any but one that plugs in, as a Nano does. */
export function holderShape(kind: string): BoardShape | undefined {
	const shape = circuitBoard(kind);
	return shape?.plugs ? undefined : shape;
}
