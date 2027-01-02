/**
 * The shapes of the instruments beside a board.
 * They come with the parts' own code: see `schematic/families/`.
 */

import { box, boxOf, circle, closed, grown, JACK, MM, onFace, registerLook, registerModule, roundRect, row, SHAPES, type Module, type Rectangle } from '../modules';
import { BOARD_COLOURS } from '../colours';
import type { Vec2 } from '../../canvas/geometry';
import type { Instance } from '../../schematic/model';
import {
	COUNTER_KIND,
	COUNTER_LEGS,
	COUNTER_SCREEN,
	GENERATOR_KIND,
	GENERATOR_SCREEN,
	METER_KIND,
	METER_LEGS,
	METER_MODES,
	METER_SCREEN,
	meterMode,
	POST_INK,
	SUPPLY_AMPS,
	SUPPLY_KIND,
	SUPPLY_LEGS,
	SUPPLY_SCREEN,
	SUPPLY_VOLTS,
	supplySettings,
	WATTMETER_KIND,
	WATTMETER_LEGS,
	WATTMETER_SCREEN,
	type MeterMode
} from '../../schematic/instruments';

/** The frame of a glass, and the print on a dark face. */
const DARK = '#101215';
const PRINT = ['#e9ecf0', 3] as const;

/**
 * A handheld multimeter lying face up, 70 mm by 126 mm, its jacks on the edge
 * nearest the board: a holster round a dark face. The jacks are 19 mm apart,
 * as they are on every meter.
 */
const METER_FACE = { x: 0, y: -110, scale: 6 };

const METER_BODY_AT = { x: -276, y: -496, w: 552, h: 992 };

export const METER_HOLSTER = roundRect(METER_BODY_AT, 72);

export const METER_FRONT = roundRect(grown(METER_BODY_AT, -36), 46);

export const METER_BEZEL = roundRect(grown(onFace(METER_FACE, METER_SCREEN), 14), 16);

const JACKS_AT = 400;

/** The dial, and the grip across it, which points up the face until it is turned. */
export const METER_DIAL = { x: 0, y: 80, r: 120 };

export const METER_GRIP: readonly Vec2[] = [
	{ x: -20, y: 106 },
	{ x: 20, y: 106 },
	{ x: 28, y: 92 },
	{ x: 28, y: -76 },
	{ x: 0, y: -112 },
	{ x: -28, y: -76 },
	{ x: -28, y: 92 }
];

/** How far the dial is turned for a function, clockwise in degrees: the six of them round its upper side. */
export const dialTurn = (mode: MeterMode) => -125 + 50 * METER_MODES.findIndex(({ value }) => value === mode);

/** A place so far from the dial's middle, where it points for a function. */
const byDial = (mode: MeterMode, r: number): Vec2 => {
	const angle = (dialTurn(mode) * Math.PI) / 180;
	return { x: Math.round(METER_DIAL.x + r * Math.sin(angle)), y: Math.round(METER_DIAL.y - r * Math.cos(angle)) };
};

/** What is by each function: a letter, a mark that is drawn as no font has them all, or both. */
const FUNCTIONS: Readonly<Record<MeterMode, { text?: string; mark?: 'dc' | 'ac' | 'sound' }>> = {
	vdc: { text: 'V', mark: 'dc' },
	vac: { text: 'V', mark: 'ac' },
	adc: { text: 'A', mark: 'dc' },
	aac: { text: 'A', mark: 'ac' },
	ohm: { text: 'Ω' },
	cont: { mark: 'sound' }
};

const MARKS = {
	dc: ({ x, y }: Vec2) => `M${x + 2} ${y - 5} h22 M${x + 2} ${y + 5} h5 m3.5 0 h5 m3.5 0 h5`,
	ac: ({ x, y }: Vec2) => `M${x + 2} ${y} c5.5 -14 5.5 -14 11 0 s5.5 14 11 0`,
	sound: ({ x, y }: Vec2) => `M${x - 13} ${y} h1 M${x - 6} ${y - 6} q6 6 0 12 M${x + 2} ${y - 10} q10 10 0 20 M${x + 10} ${y - 14} q14 14 0 28`
};

const functionPlaces = METER_MODES.map(({ value }) => ({ ...FUNCTIONS[value], at: byDial(value, 200), tick: [byDial(value, 128), byDial(value, 148)] }));

const METER_MODULE: Module = {
	pins: Object.fromEntries(METER_LEGS.map((leg, i) => [leg, { x: (i - 1) * 150, y: JACKS_AT }])),
	lead: 0,
	silkscreen: { A: 'A', COM: 'COM', V: 'V Ω' },
	// Up the face with a line to each, where a plug in the jack does not hide it.
	inset: JACKS_AT - 262,
	printSize: 32,
	body: METER_BODY_AT,
	lights: [],
	face: METER_FACE,
	casing: { face: 24.5 * MM, sockets: 25.5 * MM },
	dial: { ...METER_DIAL, grip: `${closed(METER_GRIP)} M0 -94 V-24`, turn: (params) => dialTurn(meterMode(params.mode)) },
	colour: '#2b2e35',
	art: {
		paint: [
			'#e0a516', '#2b2e35', DARK, '#1c1f25',
			...functionPlaces.map(() => PRINT), ...functionPlaces.flatMap(({ mark }) => (mark ? [PRINT] : [])), ...METER_LEGS.map(() => PRINT),
			...METER_LEGS.flatMap((leg) => [leg === 'COM' ? DARK : POST_INK.plus, '#07080a'])
		],
		strokes: [
			closed(METER_HOLSTER),
			closed(METER_FRONT),
			closed(METER_BEZEL),
			circle(METER_DIAL.x, METER_DIAL.y, METER_DIAL.r),
			...functionPlaces.map(({ tick: [a, b] }) => `M${a.x} ${a.y} L${b.x} ${b.y}`),
			...functionPlaces.flatMap(({ mark, at }) => (mark ? [MARKS[mark](at)] : [])),
			...METER_LEGS.map((_, i) => `M${(i - 1) * 150} 286 V350`),
			...METER_LEGS.flatMap((_, i) => [JACK.radius, JACK.well].map((r) => circle((i - 1) * 150, JACKS_AT, r)))
		],
		fills: [],
		print: [
			{ x: 0, y: -148, text: 'MULTIMETER', size: 24 },
			...functionPlaces.flatMap(({ text, mark, at }) => (text ? [{ x: at.x - (mark ? 12 : 0), y: at.y, text, size: 32 }] : []))
		]
	}
};

/**
 * A compact bench generator, 110 mm by 64 mm: a light case framed round a
 * dark front that looks up. Its BNC is on the side nearest the board, with an
 * adapter on it to two posts, 19 mm apart: the signal's red, 0 V's black.
 */
const GENERATOR_FACE = { x: -174, y: -75, scale: 6 };

const GENERATOR_CASE_AT = { x: -433, y: -252, w: 866, h: 504 };

export const GENERATOR_CASE = roundRect(GENERATOR_CASE_AT, 34);

export const GENERATOR_FRONT = roundRect(grown(GENERATOR_CASE_AT, -22), 18);

export const GENERATOR_BEZEL = roundRect(grown(onFace(GENERATOR_FACE, GENERATOR_SCREEN), 12), 10);

export const GENERATOR_KNOB = { x: 240, y: -70, r: 78 };

/** The BNC: across, and where its flange, the adapter's collar and the adapter's block each end. */
export const BNC = { x: 240, face: 252, flange: 262, barrel: 5.4 * MM, collar: { from: 282, to: 340, r: 7 * MM } };

export const ADAPTER = { x: BNC.x - 134, y: BNC.collar.to, w: 268, h: 96 };

const POST_APART = 75;

const POSTS_AT = ADAPTER.y + ADAPTER.h / 2;

/** A key for each waveform under the screen, its shape printed under it. */
export const GENERATOR_KEYS: readonly Rectangle[] = [0, 1, 2, 3].map((i) => ({ x: -378 + i * 94, y: 74, w: 78, h: 42 }));

const WAVE_MARKS = ['c7 -26 13 -26 20 0 s13 26 20 0', 'm0 10 v-20 h20 v20 h20 v-20', 'm0 10 l20 -20 l20 20', 'm0 10 l20 -20 v20 l20 -20 v20'];

const GENERATOR_MODULE: Module = {
	pins: { OUT: { x: BNC.x - POST_APART, y: POSTS_AT }, GND: { x: BNC.x + POST_APART, y: POSTS_AT } },
	lead: 0,
	silkscreen: { OUT: 'OUT', GND: 'GND' },
	inset: POSTS_AT - 182,
	printSize: 32,
	body: { x: GENERATOR_CASE_AT.x, y: GENERATOR_CASE_AT.y, w: GENERATOR_CASE_AT.w, h: ADAPTER.y + ADAPTER.h + 4 - GENERATOR_CASE_AT.y },
	lights: [],
	face: GENERATOR_FACE,
	casing: { face: 28 * MM, sockets: 26 * MM },
	colour: '#262b33',
	art: {
		paint: [
			'#d3d6da', '#262b33', DARK, '#4a505b', [PRINT[0], 5],
			...GENERATOR_KEYS.map(() => '#5a626c'), ...GENERATOR_KEYS.map(() => PRINT),
			BOARD_COLOURS.shell, BOARD_COLOURS.shell, DARK,
			POST_INK.plus, '#07080a', POST_INK.minus, '#07080a'
		],
		strokes: [
			closed(GENERATOR_CASE),
			closed(GENERATOR_FRONT),
			closed(GENERATOR_BEZEL),
			circle(GENERATOR_KNOB.x, GENERATOR_KNOB.y, GENERATOR_KNOB.r),
			`M${GENERATOR_KNOB.x} ${GENERATOR_KNOB.y - 62} v30`,
			...GENERATOR_KEYS.map(boxOf),
			...GENERATOR_KEYS.map((key, i) => `M${key.x + 19} 142 ${WAVE_MARKS[i]}`),
			box(BNC.x - BNC.barrel, BNC.face, 2 * BNC.barrel, BNC.collar.from - BNC.face),
			box(BNC.x - BNC.collar.r, BNC.collar.from, 2 * BNC.collar.r, BNC.collar.to - BNC.collar.from),
			boxOf(ADAPTER),
			...[-1, 1].flatMap((side) => [JACK.radius, JACK.well].map((r) => circle(BNC.x + side * POST_APART, POSTS_AT, r)))
		],
		fills: [],
		print: [
			{ x: GENERATOR_FACE.x - 24, y: -208, text: 'SIGNAL GENERATOR', size: 24 },
			{ x: BNC.x, y: 132, text: '50 Ω', size: 24 }
		]
	}
};

/**
 * A bench supply lying face up, 112 mm by 95 mm: a dark case round a light
 * front, with the glass across it and under it, for each channel, a voltage
 * and a current knob, the output key and a red and a black post, 19 mm apart.
 */
const SUPPLY_FACE = { x: 0, y: -58, scale: 10.5 };

const SUPPLY_CASE_AT = { x: -440, y: -336, w: 880, h: 750 };

export const SUPPLY_CASE = roundRect(SUPPLY_CASE_AT, 30);

export const SUPPLY_FRONT = roundRect(grown(SUPPLY_CASE_AT, -20), 14);

export const SUPPLY_BEZEL = roundRect(grown(onFace(SUPPLY_FACE, SUPPLY_SCREEN), 12), 10);

/** As near the edge and as low as they go, for a lead not to pass in front of the knobs and the glass. */
const SUPPLY_POSTS_AT = 324;

/** Far enough under the glass not to hide it from the first camera. */
export const SUPPLY_KNOB = { y: 90, r: 46 };

/** The collar under a post: wide, to be seen round a plug of any colour. */
export const SUPPLY_COLLAR = 64;

/** The middle of each channel, and from there its knobs and its key: one alone has room to spare. */
const SUPPLY_COLUMNS: Readonly<Record<1 | 2, readonly number[]>> = { 1: [0], 2: [-206, 206] };

const SUPPLY_CONTROLS = { 1: { knobs: [-250, -90], key: 126 }, 2: { knobs: [-138, -14], key: 84 } } as const;

/** All the way round but a quarter, from the lower left. */
const knobTurn = (share: number) => -135 + 270 * share;

function supplyModule(channels: 1 | 2): Module {
	const legs = SUPPLY_LEGS.slice(0, channels).flat();
	const columns = SUPPLY_COLUMNS[channels];
	const controls = SUPPLY_CONTROLS[channels];
	const posts = columns.flatMap((x) => [
		{ x: x - POST_APART, y: SUPPLY_POSTS_AT, r: SUPPLY_COLLAR, colour: POST_INK.plus },
		{ x: x + POST_APART, y: SUPPLY_POSTS_AT, r: SUPPLY_COLLAR, colour: POST_INK.minus }
	]);
	const knobs = columns.flatMap((x, i) =>
		controls.knobs.map((at, which) => ({
			x: x + at,
			y: SUPPLY_KNOB.y,
			grip: 'M0 -42 V-16',
			turn: (params: Instance['params']) => {
				const { voltage, limit } = supplySettings(params)[i];
				return knobTurn(which === 0 ? voltage / SUPPLY_VOLTS : limit / SUPPLY_AMPS);
			}
		}))
	);
	const keys = columns.map((x, i) => ({ x: x + controls.key, y: SUPPLY_KNOB.y - 32, w: 96, h: 64, on: (params: Instance['params']) => supplySettings(params)[i].on }));
	return {
		pins: Object.fromEntries(legs.map((leg, i) => [leg, { x: posts[i].x, y: posts[i].y }])),
		lead: 0,
		faces: 'y',
		silkscreen: Object.fromEntries(legs.map((leg, i) => [leg, `${channels === 2 ? Math.floor(i / 2) + 1 : ''}${i % 2 === 0 ? '+' : '−'}`])),
		inset: 90,
		printSize: channels === 2 ? 44 : 64,
		body: { ...SUPPLY_CASE_AT, h: SUPPLY_CASE_AT.h + 4 },
		lights: [],
		face: SUPPLY_FACE,
		casing: { face: 28 * MM, sockets: 30.5 * MM },
		knobs,
		keys,
		posts,
		colour: '#dfe2e6',
		ink: '#20242b',
		art: {
			paint: [
				'#3a3f48', '#dfe2e6', DARK,
				...knobs.map(() => '#2b2f37'), ...keys.map(() => '#5a626c'),
				...posts.flatMap(({ colour }) => [colour, '#07080a']),
				...(channels === 2 ? [['#aab0b9', 2] as const] : [])
			],
			strokes: [
				closed(SUPPLY_CASE),
				closed(SUPPLY_FRONT),
				closed(SUPPLY_BEZEL),
				...knobs.map((knob) => circle(knob.x, knob.y, SUPPLY_KNOB.r)),
				...keys.map(boxOf),
				...posts.flatMap(({ x, y, r }) => [r, JACK.well].map((radius) => circle(x, y, radius))),
				...(channels === 2 ? ['M0 30 V386'] : [])
			],
			fills: [],
			print: [
				{ x: 0, y: -296, text: 'BENCH SUPPLY', size: 24 },
				...columns.flatMap((x) => [
					{ x: x + controls.knobs[0], y: 157, text: 'V', size: 32 },
					{ x: x + controls.knobs[1], y: 157, text: 'A', size: 32 },
					{ x: x + controls.key + 48, y: 157, text: 'OUT', size: 32 }
				])
			]
		}
	};
}

/**
 * A counter or a wattmeter lying face up, in a case like the supply's: the
 * glass across it, over a row of binding posts.
 */
const BENCH_SCALE = 10.5;

function benchModule(title: string, screen: Rectangle, posts: ReadonlyArray<{ leg: string; x: number; colour: string; mark: string }>): Module {
	const h = screen.h * BENCH_SCALE + 330;
	const at = { x: -440, y: -Math.round(h / 2), w: 880, h: Math.round(h) };
	const face = { x: 0, y: at.y + 90 - screen.y * BENCH_SCALE, scale: BENCH_SCALE };
	const row = at.y + at.h - 100;
	const placed = posts.map(({ x, colour }) => ({ x, y: row, r: SUPPLY_COLLAR, colour }));
	const outline = roundRect(at, 30);
	const front = roundRect(grown(at, -20), 14);
	const bezel = roundRect(grown(onFace(face, screen), 12), 10);
	return {
		pins: Object.fromEntries(posts.map(({ leg, x }) => [leg, { x, y: row }])),
		lead: 0,
		faces: 'y',
		silkscreen: Object.fromEntries(posts.map(({ leg, mark }) => [leg, mark])),
		inset: 90,
		printSize: 52,
		body: { ...at, h: at.h + 4 },
		lights: [],
		face,
		casing: { face: 28 * MM, sockets: 30.5 * MM },
		posts: placed,
		bench: { case: outline, front, bezel },
		colour: '#dfe2e6',
		ink: '#20242b',
		art: {
			paint: ['#3a3f48', '#dfe2e6', DARK, ...placed.flatMap(({ colour }) => [colour, '#07080a'])],
			strokes: [closed(outline), closed(front), closed(bezel), ...placed.flatMap(({ x, y, r }) => [r, JACK.well].map((radius) => circle(x, y, radius)))],
			fills: [],
			print: [{ x: 0, y: at.y + 50, text: title, size: 24 }]
		}
	};
}

const COUNTER_MODULE = benchModule(
	'FREQUENCY COUNTER',
	COUNTER_SCREEN,
	COUNTER_LEGS.map((leg, i) => ({ leg, x: i === 0 ? -POST_APART : POST_APART, colour: i === 0 ? POST_INK.plus : POST_INK.minus, mark: ['IN', 'GND'][i] }))
);

const WATTMETER_MODULE = benchModule(
	'POWER METER',
	WATTMETER_SCREEN,
	WATTMETER_LEGS.map((leg, i) => ({ leg, x: (i < 2 ? -250 : 250) + (i % 2 === 0 ? -POST_APART : POST_APART), colour: i % 2 === 0 ? POST_INK.plus : POST_INK.minus, mark: ['V+', 'V−', 'A+', 'A−'][i] }))
);

registerModule(METER_KIND, METER_MODULE);
registerModule(GENERATOR_KIND, GENERATOR_MODULE);
registerModule(SUPPLY_KIND, supplyModule(1));
registerModule(COUNTER_KIND, COUNTER_MODULE);
registerModule(WATTMETER_KIND, WATTMETER_MODULE);
registerLook(`${SUPPLY_KIND}-2`, supplyModule(2));

Object.assign(SHAPES, {
	ADAPTER,
	BNC,
	GENERATOR_BEZEL,
	GENERATOR_CASE,
	GENERATOR_FRONT,
	GENERATOR_KEYS,
	GENERATOR_KNOB,
	METER_BEZEL,
	METER_DIAL,
	METER_FRONT,
	METER_GRIP,
	METER_HOLSTER,
	SUPPLY_BEZEL,
	SUPPLY_CASE,
	SUPPLY_FRONT,
	SUPPLY_KNOB
});
