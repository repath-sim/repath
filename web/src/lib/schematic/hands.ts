/**
 * The modules a hand works during a run: a 4x4 keypad, a joystick, a rotary
 * encoder, a motion sensor and an infrared remote (`infrared.ts`).
 *
 * Each has one or more controls, and each control has a key: a keypad's `5`, a
 * joystick's `sw`. Working one is an instant of the run, kept as a switch's
 * operations are (`contacts.ts`), and what it does to the circuit is worked
 * out here from those instants alone. The netlist, the running engine and both
 * drawings read the same answer.
 *
 * Figures:
 * - Keypad: Parallax 27899 v1.2 (24 V, 30 mA, 5 ms of bounce, 100 MΩ apart).
 * - Encoder: Alps EC11 (20 detents and 20 pulses a turn), on a KY-040 board
 *   with 10 kΩ from CLK and DT to its supply.
 * - Joystick: KY-023, two 10 kΩ tracks and a switch to GND with no resistor.
 * - Motion sensor: HC-SR501 (4.5 to 20 V, 50 µA, 3.3 V out, 5 s to 300 s on,
 *   2.5 s blocked after).
 */

import type { Vec2 } from '$lib/canvas';
import { contactControl, isActuatedAt, keptOperations } from './contacts';
import { DIP_KIND, DIP_OFF, DIP_ON, dipCount, dipKeys, dipRest } from './dip-switch';
import { IR_REMOTE_KIND, remote, typedRemoteKeys } from './infrared';
import type { Instance } from './model';

export const KEYPAD_KIND = 'keypad';
export const JOYSTICK_KIND = 'joystick';
export const ENCODER_KIND = 'encoder';
export const MOTION_KIND = 'motion';

export const HAND_KINDS: ReadonlySet<string> = new Set([KEYPAD_KIND, JOYSTICK_KIND, ENCODER_KIND, MOTION_KIND, IR_REMOTE_KIND]);
/** Every kind with contacts a hand works: the modules, and a DIP switch. */
export const WORKED_KINDS: ReadonlySet<string> = new Set([...HAND_KINDS, DIP_KIND]);

/** The hand's operations of one control, soonest first. */
export type Worked = (key: string) => readonly number[];
const NOT_WORKED: Worked = () => NONE;
const NONE: readonly number[] = [];

/** How the operations of a control are kept: a switch's under the part's id, one of several under its own. */
export const controlId = (id: string, key: string): string => `${id}:${key}`;

/** A contact is where it rests as a run starts, so what is set to happen then happens just after. */
const SOONEST = 1e-6;

const num = ({ params }: Instance, key: string, fallback: number): number => {
	const value = Number(params[key]);
	return Number.isFinite(value) ? value : fallback;
};

// ---- keypad ----------------------------------------------------------------

/** The keys, a row at a time from the top. */
export const KEYPAD_ROWS: readonly string[] = ['123A', '456B', '789C', '*0#D'];
export const KEYPAD_KEYS: readonly string[] = KEYPAD_ROWS.flatMap((row) => [...row]);
/** The ribbon from the left, seen from the front: the rows from the top, then the columns from the left. */
export const KEYPAD_LEGS = ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'] as const;
export const KEYPAD_APART = 100e6;

/** The two legs a key joins. */
export function keyLegs(key: string): { row: string; column: string } {
	const at = KEYPAD_KEYS.indexOf(key);
	return { row: `R${Math.floor(at / 4) + 1}`, column: `C${(at % 4) + 1}` };
}

/** What a typed text comes to on a keypad: its keys, and nothing it does not have. */
export const typedKeys = (text: unknown): string[] => [...String(text ?? '').toUpperCase()].filter((key) => KEYPAD_KEYS.includes(key));

// ---- joystick --------------------------------------------------------------

export const JOYSTICK_LEGS = ['GND', 'VCC', 'VRX', 'VRY', 'SW'] as const;
export const JOYSTICK_TRACK = 10e3;

// ---- encoder ---------------------------------------------------------------

export const ENCODER_LEGS = ['CLK', 'DT', 'SW', 'VCC', 'GND'] as const;
export const ENCODER_DETENTS = 20;
export const ENCODER_PULL_UP = 10e3;
/**
 * From one edge to the next. Four of them are a detent, so a fast turn is
 * 62 detents a second: 3 turns, about as fast as fingers go.
 */
export const ENCODER_EDGE = 4e-3;

/** Each detent the shaft goes over: when it starts, and which way. One turned faster than it can go waits for the one before. */
export function detents(instance: Instance, worked: Worked = NOT_WORKED): Array<{ at: number; way: 1 | -1 }> {
	const ordered = num(instance, 'detents', 0);
	const from = Math.max(num(instance, 'at', 0.1), SOONEST);
	const asked = [
		...Array.from({ length: Math.min(Math.abs(Math.round(ordered)), 1000) }, (_, i) => ({ at: from + i * 8 * ENCODER_EDGE, way: Math.sign(ordered) as 1 | -1 })),
		...worked('cw').map((at) => ({ at, way: 1 as const })),
		...worked('ccw').map((at) => ({ at, way: -1 as const }))
	].sort((a, b) => a.at - b.at);
	let free = 0;
	return asked.map(({ at, way }) => {
		const start = Math.max(at, free);
		free = start + 4 * ENCODER_EDGE;
		return { at: start, way };
	});
}

/** When each of its two contacts moves: CLK first clockwise, DT first the other way, and both open at a detent. */
function encoderMoves(instance: Instance, worked: Worked): { clk: number[]; dt: number[] } {
	const moves = { clk: [] as number[], dt: [] as number[] };
	for (const { at, way } of detents(instance, worked)) {
		const [first, second] = way > 0 ? [moves.clk, moves.dt] : [moves.dt, moves.clk];
		first.push(at, at + 2 * ENCODER_EDGE);
		second.push(at + ENCODER_EDGE, at + 3 * ENCODER_EDGE);
	}
	return moves;
}

// ---- motion sensor ---------------------------------------------------------

export const MOTION_LEGS = ['VCC', 'OUT', 'GND'] as const;
export const MOTION_SUPPLY: readonly [number, number] = [4.5, 20];
export const MOTION_QUIESCENT = 50e-6;
export const MOTION_HIGH = 3.3;
/** In series with the chip's output on the board. */
export const MOTION_SERIES = 1e3;
/** How long it sees nothing once its output has fallen. */
export const MOTION_BLOCKED = 2.5;

/** When its output is high: from motion for the time set, and with the jumper at H for that long after the last of it. */
export function motionOut(instance: Instance, worked: Worked = NOT_WORKED): Array<{ from: number; to: number }> {
	const hold = Math.max(num(instance, 'delay', 5), 1e-3);
	const repeats = instance.params.repeat !== 'L';
	const first = num(instance, 'at', 0);
	const seen = [...(first > 0 ? [first] : []), ...worked('motion')].sort((a, b) => a - b);
	const high: Array<{ from: number; to: number }> = [];
	for (const at of seen) {
		const last = high[high.length - 1];
		if (last && at <= last.to) {
			if (repeats) last.to = at + hold;
		} else if (!last || at >= last.to + MOTION_BLOCKED) high.push({ from: at, to: at + hold });
	}
	return high;
}

// ---- what a hand does to the circuit -----------------------------------------

/** The moments one contact of a part moves, the ones its settings ask for among them. */
function moves(instance: Instance, key: string, worked: Worked): readonly number[] {
	if (instance.kind === ENCODER_KIND && key !== 'sw') return encoderMoves(instance, worked)[key as 'clk' | 'dt'];
	if (instance.kind === MOTION_KIND) return motionOut(instance, worked).flatMap(({ from, to }) => [from, to]);
	const byHand = worked(key);
	if (instance.kind !== KEYPAD_KIND && instance.kind !== IR_REMOTE_KIND) return byHand;
	const typed = (instance.kind === KEYPAD_KIND ? typedKeys : typedRemoteKeys)(instance.params.typed);
	if (!typed.includes(key)) return byHand;
	const from = Math.max(num(instance, 'at', 0.1), SOONEST);
	const hold = Math.max(num(instance, 'hold', 0.1), 1e-3);
	return [...typed.flatMap((k, i) => (k === key ? [from + 2 * i * hold, from + (2 * i + 1) * hold] : [])), ...byHand].sort((a, b) => a - b);
}

/** The instance a contact's control is worked out from: only its bounce is its own, and it rests open, but for a position of a DIP switch that is set closed. */
const contactOf = (instance: Instance, key: string): Instance => ({
	...instance,
	params: { bounce: instance.kind === MOTION_KIND ? 0 : (instance.params.bounce ?? 0), ...(instance.kind === DIP_KIND && dipRest(instance).has(key) && { start: 'closed' }) }
});

/** The contacts of a part by key, or the one output of a motion sensor. */
export function contactKeys(kind: string): readonly string[] {
	switch (kind) {
		case KEYPAD_KIND:
			return KEYPAD_KEYS;
		case JOYSTICK_KIND:
			return ['sw'];
		case ENCODER_KIND:
			return ['clk', 'dt', 'sw'];
		case MOTION_KIND:
			return ['out'];
		case DIP_KIND:
			return dipKeys();
		case IR_REMOTE_KIND:
			return remote.keys.map(([key]) => key);
		default:
			return [];
	}
}

/** What every receiver puts out for what the remotes of a circuit send. */
export function infraredPoints(instances: readonly Instance[], workedOn: (id: string) => Worked = () => NOT_WORKED): Array<[number, number]> {
	const presses = instances
		.filter((instance) => instance.kind === IR_REMOTE_KIND)
		.flatMap((sender) =>
			remote.keys.flatMap(([key, , command]) => {
				const times = moves(sender, key, workedOn(sender.id));
				return times.flatMap((from, i) => (i % 2 === 0 ? [{ from: Math.max(from, SOONEST), to: times[i + 1] ?? Infinity, command }] : []));
			})
		);
	return remote.points(presses);
}

/** The engine's element that a contact is. */
export const contactElement = (name: string, key: string): string => `${name}:${key}`;

/** How a contact goes over a run: 0 open and 1 closed, or a motion sensor's level. */
export const contactPoints = (instance: Instance, key: string, worked: Worked = NOT_WORKED): Array<[number, number]> =>
	contactControl(contactOf(instance, key), moves(instance, key, worked));

/** The contacts that working a control moves. */
export const movedBy = (kind: string, control: string): readonly string[] =>
	// A remote moves nothing of its own: see `infraredPoints`.
	kind === IR_REMOTE_KIND ? [] : kind === MOTION_KIND ? ['out'] : kind === ENCODER_KIND && control !== 'sw' ? ['clk', 'dt'] : [control];

/** The operations still worth keeping: all but those too old to have a say in what memory holds. */
export function keptWork(instance: Instance, control: string, times: readonly number[], earliest: number): number[] {
	// Whether motion is seen depends on what was before it, back to the first.
	if (instance.kind === MOTION_KIND) return [...times];
	// A detent is over at once, unless a long queue is before it.
	if (instance.kind === ENCODER_KIND && control !== 'sw') return times.filter((at) => at > earliest - 2);
	return keptOperations(contactOf(instance, control), times, earliest);
}

/** What a part shows of the hand on it. */
export interface HandState {
	/** The contacts that are held, and `motion` while a motion sensor's output is high. */
	down: ReadonlySet<string>;
	/** Which detent the shaft of an encoder is at, from where the run started. */
	detent: number;
	/** Another string whenever it is drawn another way. */
	look: string;
}

/** How a part is at an instant. `gone` is how many detents each way are no longer kept. */
export function handAt(instance: Instance, time: number, worked: Worked = NOT_WORKED, gone: (key: string) => number = () => 0): HandState {
	const down = new Set<string>();
	let detent = 0;
	const held = (key: string) => isActuatedAt(contactOf(instance, key), time, moves(instance, key, worked));
	if (instance.kind === ENCODER_KIND) {
		detent = gone('cw') - gone('ccw');
		for (const { at, way } of detents(instance, worked)) if (at <= time) detent += way;
		if (held('sw')) down.add('sw');
	} else if (instance.kind === MOTION_KIND) {
		if (held('out')) down.add('motion');
	} else for (const key of contactKeys(instance.kind)) if (held(key)) down.add(key);
	const { x, y } = instance.kind === JOYSTICK_KIND ? stickAt(instance) : { x: 0, y: 0 };
	return { down, detent, look: `${[...down].join()}/${detent}/${x},${y}` };
}

/** The pairs of legs that conduct inside: always, one way only, or while a contact is closed. */
export function insideOf(kind: string): Array<{ from: string; to: string; via?: string; oneWay?: boolean }> {
	switch (kind) {
		case KEYPAD_KIND:
			return KEYPAD_KEYS.map((key) => ({ from: keyLegs(key).column, to: keyLegs(key).row, via: key }));
		case JOYSTICK_KIND:
			return [
				{ from: 'VCC', to: 'VRX' },
				{ from: 'VRX', to: 'GND' },
				{ from: 'VCC', to: 'VRY' },
				{ from: 'VRY', to: 'GND' },
				{ from: 'SW', to: 'GND', via: 'sw' }
			];
		case ENCODER_KIND:
			return [
				{ from: 'VCC', to: 'CLK' },
				{ from: 'VCC', to: 'DT' },
				...['CLK', 'DT', 'SW'].map((leg) => ({ from: leg, to: 'GND', via: leg.toLowerCase() }))
			];
		case MOTION_KIND:
			return [{ from: 'VCC', to: 'OUT', oneWay: true }];
		case DIP_KIND:
			return dipKeys().map((key) => ({ from: `A${key}`, to: `B${key}`, via: key }));
		default:
			return [];
	}
}

/** The current of each leg, as `flow.ts` has it: the leg, which way, and the element it is read off. */
export const HAND_FLOW: Readonly<Record<string, Array<[pin: string, sign: number, series?: string]>>> = {
	[DIP_KIND]: dipKeys().flatMap((key): Array<[string, number, string]> => [
		[`A${key}`, -1, `:${key}`],
		[`B${key}`, 1, `:${key}`]
	]),
	[KEYPAD_KIND]: KEYPAD_KEYS.flatMap((key): Array<[string, number, string]> => [
		[keyLegs(key).column, -1, `:${key}`],
		[keyLegs(key).row, 1, `:${key}`]
	]),
	[JOYSTICK_KIND]: [
		['VCC', -1],
		['VRX', 1],
		['VRX', -1, ':xb'],
		['GND', 1, ':xb'],
		['VCC', -1, ':y'],
		['VRY', 1, ':y'],
		['VRY', -1, ':yb'],
		['GND', 1, ':yb'],
		['SW', -1, ':sw'],
		['GND', 1, ':sw']
	],
	[ENCODER_KIND]: [
		['VCC', -1],
		['CLK', 1],
		['VCC', -1, ':dt-up'],
		['DT', 1, ':dt-up'],
		...['CLK', 'DT', 'SW'].flatMap((leg): Array<[string, number, string]> => [
			[leg, -1, `:${leg.toLowerCase()}`],
			['GND', 1, `:${leg.toLowerCase()}`]
		])
	],
	[MOTION_KIND]: [
		['VCC', -1],
		['GND', 1],
		['VCC', -1, ':series'],
		['OUT', 1, ':series']
	]
};

const dc = (value: number) => ({ type: 'dc', value });

/** What the engine has for one of these, with its legs on the nodes `node` gives. */
export function handComponents(instance: Instance, node: (leg: string) => string): Array<Record<string, unknown>> {
	const { name, kind } = instance;
	const wave = (key: string, high = 1) => {
		const points = contactPoints(instance, key).map(([t, v]): [number, number] => [t, v * high]);
		return points.length > 1 ? { type: 'pwl', points } : dc(points[0][1]);
	};
	const contact = (key: string, a: string, b: string, r_on: number, r_off: number) => ({
		type: 'contact',
		name: contactElement(name, key),
		a: node(a),
		b: node(b),
		waveform: wave(key),
		r_on,
		r_off
	});
	const resistor = (series: string, a: string, b: string, resistance: number) => ({ type: 'resistor', name: `${name}${series}`, a: node(a), b: node(b), resistance });
	switch (kind) {
		case DIP_KIND:
			return dipKeys(dipCount(instance)).map((key) => contact(key, `A${key}`, `B${key}`, DIP_ON, DIP_OFF));
		case KEYPAD_KIND: {
			const r_on = Math.max(num(instance, 'r_on', 100), 1e-3);
			return KEYPAD_KEYS.map((key) => contact(key, keyLegs(key).column, keyLegs(key).row, r_on, KEYPAD_APART));
		}
		case JOYSTICK_KIND: {
			// The end of a track is a contact too, never quite nothing.
			const side = (part: number) => Math.max(JOYSTICK_TRACK * part, 1);
			const at = (key: string) => Math.min(Math.max(num(instance, key, 0.5), 0), 1);
			return [
				resistor('', 'VCC', 'VRX', side(1 - at('x'))),
				resistor(':xb', 'VRX', 'GND', side(at('x'))),
				resistor(':y', 'VCC', 'VRY', side(1 - at('y'))),
				resistor(':yb', 'VRY', 'GND', side(at('y'))),
				contact('sw', 'SW', 'GND', 0.1, 1e9)
			];
		}
		case ENCODER_KIND:
			return [
				resistor('', 'VCC', 'CLK', ENCODER_PULL_UP),
				resistor(':dt-up', 'VCC', 'DT', ENCODER_PULL_UP),
				...(['CLK', 'DT', 'SW'] as const).map((leg) => contact(leg.toLowerCase(), leg, 'GND', 0.1, 1e9))
			];
		case MOTION_KIND: {
			const [level, inside, vcc, gnd] = [`${name}__level`, `${name}__pre`, node('VCC'), node('GND')];
			return [
				{ type: 'supply_current', name, plus: vcc, minus: gnd, current: MOTION_QUIESCENT },
				{ type: 'voltage_source', name: contactElement(name, 'out'), plus: level, minus: gnd, waveform: wave('out', MOTION_HIGH), ac_magnitude: 0, ac_phase: 0 },
				// The chip's output follows the level as far as its supply lets it.
				{
					type: 'op_amp',
					name: `${name}:amp`,
					output: inside,
					input_plus: level,
					input_minus: inside,
					gain: 1e4,
					v_max: MOTION_HIGH,
					v_min: 0,
					gbw: 1e6,
					slew: 1e6,
					r_out: 50,
					v_os: 0,
					i_bias: 0,
					v_noise: 0,
					supply_plus: vcc,
					supply_minus: gnd,
					headroom_high: 0.3,
					headroom_low: -0.05
				},
				{ type: 'resistor', name: `${name}:series`, a: inside, b: node('OUT'), resistance: MOTION_SERIES }
			];
		}
		default:
			return [];
	}
}

/** A contact's points as the engine takes them: a motion sensor's in volts. */
export const engineLevel = (kind: string): number => (kind === MOTION_KIND ? MOTION_HIGH : 1);

// ---- geometry --------------------------------------------------------------

export interface HandShape {
	/** The outline of the module. */
	body: { x: number; y: number; w: number; h: number };
	legs: readonly string[];
	legY: number;
}

const legRow = (index: number, count: number) => (index - Math.floor(count / 2)) * 20 + (count % 2 ? 0 : 10);

/** How each is drawn, seen from the front with its header at the bottom. */
export const HAND_SHAPES: Readonly<Record<string, HandShape>> = {
	[KEYPAD_KIND]: { body: { x: -80, y: -110, w: 160, h: 170 }, legs: KEYPAD_LEGS, legY: 80 },
	[JOYSTICK_KIND]: { body: { x: -50, y: -70, w: 100, h: 120 }, legs: JOYSTICK_LEGS, legY: 70 },
	[ENCODER_KIND]: { body: { x: -50, y: -70, w: 100, h: 120 }, legs: ENCODER_LEGS, legY: 70 },
	[MOTION_KIND]: { body: { x: -50, y: -60, w: 100, h: 90 }, legs: MOTION_LEGS, legY: 50 },
	// The kit's code has the remote's, which may not be in yet.
	[IR_REMOTE_KIND]: { get body() { return remote.body; }, legs: [], legY: 0 }
};

export const handLegX = (kind: string, index: number): number => legRow(index, HAND_SHAPES[kind].legs.length);

/** A keypad's keys on its symbol. */
export const KEY_SIDE = 28;
export const KEY_PITCH = 35;
export const keyMiddle = (key: string): Vec2 => {
	const at = KEYPAD_KEYS.indexOf(key);
	return { x: ((at % 4) - 1.5) * KEY_PITCH, y: -36 + (Math.floor(at / 4) - 1.5) * KEY_PITCH };
};

/** A joystick's well, the cap of its stick, and how far that goes to each side. */
export const STICK = { x: 0, y: -22, well: 36, cap: 22, travel: 14 };
export const stickAt = ({ params }: Pick<Instance, 'params'>): Vec2 => {
	const part = (key: string) => {
		const value = Number(params[key] ?? 0.5);
		return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0.5;
	};
	return { x: STICK.x + (part('x') - 0.5) * 2 * STICK.travel, y: STICK.y + (part('y') - 0.5) * 2 * STICK.travel };
};

/** The contacts that are closed at an instant, as `insideOf` names them once their part's id is before them. */
export function closedByHand(hands: ReadonlyMap<string, HandState>): string[] {
	return [...hands].flatMap(([id, { down }]) => [...down].map((key) => controlId(id, key)));
}

/** The modules whose moving part is drawn by the live layer while there is a run, and so not by the symbol. */
export const LIVE_HANDS: ReadonlySet<string> = new Set([JOYSTICK_KIND, ENCODER_KIND, DIP_KIND]);

/** An encoder's knob. */
export const TURN_KNOB = { x: 0, y: -24, r: 32 };
/** A motion sensor's lens. */
export const MOTION_LENS = { x: 0, y: -23, r: 32 };

/** The control a point of the symbol is on, or null. */
export function controlAt(kind: string, p: Vec2, reach = 0): string | null {
	// A little over its edge, which is what the side of a knob is in 3D.
	const within = (c: Vec2, r: number) => Math.hypot(p.x - c.x, p.y - c.y) <= r + 2 + reach;
	switch (kind) {
		case KEYPAD_KIND: {
			const half = KEY_PITCH / 2;
			return KEYPAD_KEYS.find((key) => Math.abs(p.x - keyMiddle(key).x) <= half && Math.abs(p.y - keyMiddle(key).y) <= half) ?? null;
		}
		case IR_REMOTE_KIND:
			return remote.keys.find((_, i) => within(remote.keyAt(i), remote.keyRadius))?.[0] ?? null;
		case JOYSTICK_KIND:
			return within(STICK, STICK.well) ? 'stick' : null;
		case ENCODER_KIND:
			return within(TURN_KNOB, TURN_KNOB.r) ? 'knob' : null;
		case MOTION_KIND: {
			// All of its board: it has one thing to do, and in 3D the lens is seen from its side.
			const { x, y, w, h } = HAND_SHAPES[MOTION_KIND].body;
			return p.x >= x - reach && p.x <= x + w + reach && p.y >= y - reach && p.y <= y + h + reach ? 'motion' : null;
		}
		default:
			return null;
	}
}
