/**
 * The carriers: small circuit boards that plug into a breadboard and hold a
 * part no maker sells in a package. A gate, an ideal op-amp, a source, a
 * clock, a logic toggle, an imported subcircuit. Each has the symbol of its
 * part printed on it, and a name by each pin.
 *
 * Two or three pins are one row along the near edge of the board, which lies
 * over the channel from it. More are two rows, one on each side of the channel:
 * the pins at the left of the symbol in the near row, those at its right in the
 * far one. So an input more puts one leg more at the end of its row.
 *
 * All sizes are in table units, about the middle of the legs. No import of the
 * drawing: the compiler's code reads this too.
 */

import type { Rect } from '../canvas/geometry';
import { later } from '../i18n';
import { definitionOf, gateInputCount, gatePins, isKnownKind, SUBCIRCUIT_PREFIX, type ComponentDef, type Instance, type PinDef } from '../schematic/model';
import { PITCH } from './board';

/** One leg of a carrier: where it is from the middle of them all, and what is printed by it. */
export interface CarrierPin {
	name: string;
	/** The catalog pin; none for the leg that only holds a board up. */
	pin: string;
	x: number;
	y: number;
	print: string;
}

export interface Carrier {
	kind: string;
	pins: CarrierPin[];
	/** The circuit board. */
	board: Rect;
	/** Where its symbol goes, clear of the pins' names. */
	room: Rect;
}

/** The gates, whose count of inputs is a part of how they look. */
const GATES = new Set(['and', 'nand', 'or', 'nor', 'xor', 'xnor']);
const FIXED = new Set(['opamp', 'vsource', 'isource', 'cccs', 'ccvs', 'clock', 'toggle', 'not', 'buffer', 'tristate', 'dff']);

const SOURCES = new Set(['vsource', 'isource', 'cccs', 'ccvs']);

/** The kinds of the catalog that are on a carrier. */
export const CARRIER_KINDS: readonly string[] = [...FIXED, ...GATES];

/** Whether a part of this kind is on a carrier: an ideal one, with no supply pins. */
export const isCarried = (kind: string): boolean => GATES.has(kind) || FIXED.has(kind) || (kind.startsWith(SUBCIRCUIT_PREFIX) && isKnownKind(kind));

/** What a gate looks like, as `lookOf` says it. */
export const gateLook = ({ kind, params }: Pick<Instance, 'kind' | 'params'>): string | null => (GATES.has(kind) ? `${kind}-${gateInputCount(params)}` : null);

/** What is said of a part on a carrier, which is not one that is for sale; null for a subcircuit, whose pins say it. */
export function idealNote(kind: string): string | null {
	if (!isCarried(kind) || kind.startsWith(SUBCIRCUIT_PREFIX)) return null;
	return SOURCES.has(kind) ? later('ideal') : later('ideal, no supply pins');
}

/** From a pin to the edge of the board it is by, and from the end pin of a row to the next hole, less what keeps that hole free. */
const EDGE = 9;
const FREE = 6;
/** The rows of a board with two, in pitches: from e to g, which leaves its symbol room. */
const ROWS = 4;
/** How far back over the channel a board with one row goes: it stops short of row g. */
const BACK = 70;
/** From a pin to the middle of its name, and past the name to what is printed inside. */
export const NAME_IN = 14;
const NAMES = 21;
/** The size the names are printed in, and how wide one can be before it meets the next. */
export const NAME_SIZE = 10;
const LETTER = 0.62;

/**
 * The slide switch on a logic toggle's carrier: a small one that lies on the
 * board. Its knob goes to the right for a 1.
 */
export const TOGGLE = {
	x: 0,
	y: -54,
	body: { w: 52, h: 21, height: 11 },
	knob: { w: 14, h: 11, height: 11 },
	travel: 20
};

/** Where the knob is from the middle of its slot. */
export const knobAt = (high: boolean): number => ((high ? 1 : -1) * TOGGLE.travel) / 2;

/** What is printed by the pins whose names in the catalog are words. */
const PRINT: Readonly<Record<string, string>> = { plus: '+', minus: '−', qn: 'Q̅' };

/** Names cut to the room between two pins: to their ends where two would be the same by their starts, as those of a numbered port are. */
function cut(names: readonly string[]): Map<string, string> {
	const most = Math.floor((PITCH - 1) / (0.8 * LETTER * NAME_SIZE));
	const start = (name: string) => (name.length > most ? `${name.slice(0, most - 1)}…` : name);
	const same = (name: string) => names.some((other) => other !== name && start(other) === start(name));
	return new Map(names.map((name) => [name, name.length > most && same(name) ? `…${name.slice(1 - most)}` : start(name)]));
}

/** The size a name is set in: smaller for one that would only just touch its neighbour. */
export const nameSize = (print: string): number => Math.min(NAME_SIZE, (PITCH - 1) / (LETTER * print.length));

function build(kind: string, pins: readonly PinDef[]): Carrier {
	const own = kind.startsWith(SUBCIRCUIT_PREFIX);
	const short = own ? cut(pins.map(({ name }) => name)) : null;
	const print = (name: string) => (short ? short.get(name)! : (PRINT[name] ?? name.toUpperCase()));
	const leg = ({ name }: PinDef, x: number, y: number): CarrierPin => ({ name, pin: name, x: x * PITCH, y: y * PITCH, print: print(name) });
	if (pins.length <= 3) {
		// Two legs are two holes apart: under the ends of the board, with a strip between them.
		const apart = pins.length === 3 ? 1 : 2;
		const row =
			pins.length > 1
				? pins.map((pin, i) => leg(pin, (i - (pins.length - 1) / 2) * apart, 0))
				: // One leg would not hold a board, nor say which way it lies. The other is joined to nothing.
					[{ name: pins[0].name === 'NC' ? 'NC2' : 'NC', pin: '', x: -PITCH, y: 0, print: '' }, leg(pins[0], 1, 0)];
		const half = 2 * PITCH - FREE;
		return {
			kind,
			pins: row,
			board: { x: -half, y: -BACK, w: 2 * half, h: BACK + EDGE },
			room: { x: 3 - half, y: 3 - BACK, w: 2 * half - 6, h: BACK - 3 - NAMES }
		};
	}
	const near = pins.filter((pin) => pin.x < 0);
	const far = pins.filter((pin) => pin.x >= 0);
	// Two on a side are two holes apart, as two in one row are: a board no wider than two holes has no room for a symbol.
	const columns = Math.max(near.length, far.length);
	const apart = columns === 2 ? 2 : 1;
	const side = (row: readonly PinDef[], y: number) => row.map((pin, i) => leg(pin, (i - (columns - 1) / 2) * apart, y));
	const half = (((columns - 1) * apart) / 2 + 1) * PITCH - FREE;
	const deep = (ROWS / 2) * PITCH;
	return {
		kind,
		pins: [...side(near, ROWS / 2), ...side(far, -ROWS / 2)],
		board: { x: -half, y: -deep - EDGE, w: 2 * half, h: 2 * (deep + EDGE) },
		room: { x: 3 - half, y: NAMES - deep, w: 2 * half - 6, h: 2 * (deep - NAMES) }
	};
}

const built = new WeakMap<ComponentDef, Map<string, Carrier>>();

/** The carrier of a part of this look, or null for one that is not on one. A gate's kind alone has two inputs, as a new one has. */
export function carrierOf(look: string): Carrier | null {
	const [, gate, count] = /^([a-z]+)(?:-([2-8]))?$/.exec(look) ?? [];
	const kind = gate && GATES.has(gate) ? gate : look;
	if (!isCarried(kind)) return null;
	const wide = GATES.has(kind) ? Number(count ?? 2) : 0;
	// By the definition and not by the look: one imported again under its name has other pins.
	const def = definitionOf(kind);
	let known = built.get(def);
	if (!known) built.set(def, (known = new Map()));
	const key = String(wide);
	let carrier = known.get(key);
	if (!carrier) known.set(key, (carrier = build(kind, wide ? gatePins(wide) : def.pins)));
	return carrier;
}
