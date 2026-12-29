/**
 * The parts with a case of their own, one kind to a case: a slide switch, a
 * crystal's can, a fuse in its holder. How large each is and where its legs
 * leave it, in millimetres, in a frame of its own: x along its legs from the
 * first to the last, y across them towards whoever reads its print. What each
 * looks like from above is in `case-marks.ts`, which only a board on screen needs.
 *
 * The room it takes, the flat drawing and the solid one are all made from
 * this, so none of them can differ from another.
 */

import { DIP_KIND, dipCount, dipKeys, dipRest } from '../schematic/dip-switch';
import type { Vec2 } from '../canvas/geometry';
import { restingContact } from '../schematic/contacts';
import type { Instance, Point } from '../schematic/model';
import { PITCH } from './board';

const MM = PITCH / 2.54;

/** An SS-12D00 slide switch: a steel frame, and a knob that goes 2 mm along a slot in it. */
export const SLIDE = { length: 8.5, width: 3.5, height: 3.5, clear: 0.3, slot: { length: 3.6, width: 1.64 }, knob: { side: 1.5, height: 4 }, travel: 2 };
/** A radial inductor wound on a drum of ferrite, as Bourns' RLB0914. */
export const DRUM = { radius: 4.35, flange: 3.8, height: 12, clear: 1, legs: 5 };
/** A crystal's HC-49/U can, on the flange it is welded to. */
export const CAN = { length: 11.05, width: 4.65, inner: 0.45, height: 13.46, clear: 1, legs: 4.88 };
/** A piezo buzzer, as Murata's PKM13. */
export const BUZZER = { radius: 6.3, height: 6.9, clear: 0.3, hole: 1 };
/** A T1 3/4 filament lamp on wires. */
export const LAMP = { radius: 2.85, height: 13.2, clear: 3, legs: 1.27 };
/** A 5 x 20 mm fuse in an open holder, as Schurter's OGN: a base with two clips, each between two walls. */
export const FUSE = { length: 22.5, width: 9.6, height: 11.5, base: 3, wall: 0.8, clip: { from: 5.6, to: 9.4 }, glass: { radius: 2.5, length: 20, cap: 5, axis: 6.4 } };
/** A film trimmer capacitor, as Vishay's BFC2 808: its middle is off the line of its two rotor legs. */
export const FILM = { radius: 5, off: 2.5, clear: 0.5, body: 6, stack: 7.4, plate: 3.4, height: 11, shaft: 0.8, head: 1.25, slot: { width: 0.6, depth: 0.7 } };
/**
 * A TO-220 on its legs: its plastic in front of a steel tab, which is taller. By mccsemi.com, TO-220AB Package:
 * 9.65 to 10.9 mm wide, 3.56 to 5.1 mm deep, 14.2 to 15.9 mm high, 5.8 to 6.9 mm of it over the plastic,
 * the tab 1.14 to 1.39 mm thick with a hole of 3.3 to 4.3 mm.
 */
export const TO220 = { width: 10.16, front: 2, back: -2.5, tab: 1.3, clear: 3.6, plastic: 9.1, height: 15.2, hole: 1.8 };
/**
 * A SOT-223 on a circuit board that stands on three pins, its face to the front as a TO-220's is. The board
 * is behind the line of its pins, which are soldered up its face; the chip's own legs come down to them.
 * The chip, by vishay.com/docs/91363/sot223.pdf: 6.3 to 6.7 mm by 3.3 to 3.7 mm, 1.55 to 1.8 mm high, 6.7 to 7.3 mm
 * from its feet to the end of its tab. The board is 8.6 mm by 12.3 mm, as Abra's MOD-AMS1117-3.3V; others differ.
 */
export const SOT223 = { board: { width: 8.6, back: -1.52, face: -0.32, height: 14.8 }, strip: 3.81, pin: 4.6, body: { width: 6.5, front: 1.3, from: 8, to: 11.5 }, lead: { apart: 2.3, wide: 0.7, foot: 6.4 }, tab: { wide: 3, to: 13.4 } };
/** A photoresistor, as Senba's GL5528: a disc with two flat sides, on wires 3 mm apart. */
export const LDR = { radius: 2.55, flat: 2.15, clear: 3, thick: 2.1, legs: 3, track: { reach: 1.75, step: 0.5, half: 1.15 } };
/** A bead of epoxy on two wires, as an MF52. */
export const NTC = { radius: 1.6, clear: 2.5, height: 4.2, legs: 2 };
/** A clear square case with its legs down two sides, as Vishay's BPW34, and the silicon in it. */
export const BPW34_CASE = { along: 4.3, across: 4.65, height: 2, clear: 0.5, die: 3 };
/** An audio transformer on an EI-14 core, as Xicon's 42TL: the iron stands across the bobbin. */
export const EI14 = { iron: { length: 15, depth: 4, height: 12.7 }, bobbin: { length: 11, depth: 15, rim: 2.4 }, coil: { length: 10, depth: 11, height: 11.4 }, clear: 0.3 };

/** An active buzzer, TMB12A05: 12 mm across and 9.5 mm high on legs 7.6 mm apart, its sound hole in the middle of its top (electrokit.com, 41037353). */
export const ACTIVE_BUZZER = { radius: 6, height: 9.5, clear: 0.5, hole: 1, legs: 7.62 };
/**
 * A SW-520D tilt switch: 5.2 mm across and 11.5 mm high on legs 2.4 mm apart (rcscomponents.kiev.ua, SW-520D). Its two
 * balls are off its contacts when it leans by more than 45 degrees: how far it is drawn to lean, away from the reader and so clear of its name.
 */
export const TILT = { radius: 2.6, height: 11.5, clear: 2, legs: 2.4, lean: 55 };
/**
 * An infrared receiver, as Vishay's TSOP382 (vishay.com/docs/82491/tsop382.pdf): a body 5 mm wide, 2.8 mm deep and 6.95 mm
 * high, with a lens of 2 mm radius out of its front, 4.8 mm deep with that. Its legs are 1.2 mm from its back.
 */
export const RECEIVER = { width: 5, back: -1.2, face: 1.6, height: 6.95, clear: 3, lens: { radius: 2, axis: 4.25 } };
/**
 * A DIP switch, as APEM's DS series (docs.rs-online.com/9265/0900766b80e04ded.pdf): 10.16 mm wide, 5.65 mm high and 1.25 mm
 * more with its sliders, which are 1.4 by 1.6 mm in slots of 3.6 mm and go 2 mm. Its length is by its positions.
 */
export const DIP_SWITCH = { over: 1.52, width: 10.16, height: 5.65, clear: 0.5, base: 3.4, slot: { width: 1.6, length: 3.6 }, slider: { width: 1.4, length: 1.6, height: 1.25 }, travel: 2, rows: 7.62 };

/** A round bridge rectifier, WOB: 8.6 to 9.1 mm across, 5 to 5.5 mm high, its leads 4.6 to 5.6 mm apart each way (Taiwan Semiconductor, W005M - W10M). */
export const WOB = { radius: 4.43, height: 5.3, clear: 3, legs: 5.1 };
/**
 * A flat one, KBPM: 14.22 to 15.24 mm wide, 10.67 to 11.68 mm high and 4.57 to 5.08 mm deep, its leads 3.6 to 4.1 mm
 * apart, with a corner cut by its plus (Vishay, 3KBP005M - 3KBP08M, page 3).
 */
export const KBPM = { width: 14.73, height: 11.2, depth: 4.83, clear: 3, corner: 3.2, legs: 3.85 };

/**
 * How large an electrolytic capacitor is, by its value and its voltage: Nichicon's UVR series, catalogue 8100H
 * (static.chipdip.ru/lib/298/DOC006298267.pdf, page 2). A letter for each voltage, and `-` for one that is not made.
 */
const CANS: Readonly<Record<string, readonly [across: number, height: number]>> = {
	A: [5, 11], B: [6.3, 11], C: [8, 11.5], D: [10, 12.5], E: [10, 16], F: [10, 20], G: [12.5, 20], H: [12.5, 25],
	I: [16, 25], J: [16, 31.5], K: [16, 35.5], L: [18, 35.5], P: [18, 40], M: [20, 40], N: [22, 50], O: [25, 50]
};
const CAN_VOLTS = [6.3, 10, 16, 25, 35, 50, 63, 100];
const CAN_VALUES: ReadonlyArray<readonly [microfarads: number, cans: string]> = [
	[4.7, 'AAAAAAAA'], [22, 'AAAAAAAB'], [33, 'AAAAAABC'], [47, 'AAAAABBD'], [100, 'AAABBCDF'], [220, 'ABBCDDEH'], [330, 'BBCDDEFH'], [470, 'BBCDEGGI'],
	[1000, 'CDEFGHIP'], [2200, 'FFGHIKLN'], [3300, 'FGHIKLMO'], [4700, 'GHIJLMN-'], [6800, 'HIKLMNO-'], [10000, 'IKLMNO--'], [15000, 'KLMNO---'], [22000, 'PMNO----'], [33000, 'NNO-----']
];
/** Its legs, by how wide it is (page 1 of the same, and the usual ones for the widest three). */
const canLegs = (across: number): number => (across <= 5 ? 2 : across <= 6.3 ? 2.5 : across <= 8 ? 3.5 : across <= 12.5 ? 5 : across <= 18 ? 7.5 : across <= 22 ? 10 : 12.5);

/** The case of an electrolytic capacitor, `radial8x11.5`: the next one up that is made for a value or a voltage between two. */
export function electrolyticCase(farads: number, volts: number): string {
	const cans = CAN_VALUES.find(([microfarads]) => farads * 1e6 <= microfarads * 1.001)?.[1] ?? '';
	const column = CAN_VOLTS.findIndex((rated) => volts <= rated * 1.001);
	const can = CANS[cans[column < 0 ? CAN_VOLTS.length : column]] ?? CANS.O;
	return `radial${can.join('x')}`;
}

export interface Radial {
	radius: number;
	height: number;
	clear: number;
	legs: number;
	/** Its top is scored, to open there: one 6.3 mm across or more. */
	vent: boolean;
}
/** The size an electrolytic's case says; null for a case of another kind. */
export function radialOf(kind: string): Radial | null {
	const [, across, height] = /^radial([\d.]+)x([\d.]+)$/.exec(kind) ?? [];
	return across ? { radius: Number(across) / 2, height: Number(height), clear: 0.5, legs: canLegs(Number(across)), vent: Number(across) > 6 } : null;
}

/** The room a case takes: convex outlines in its frame, and the heights it is between. */
export interface Case {
	outlines: Vec2[][];
	from: number;
	to: number;
}

const SIDES = 32;
export const ring = (radius: number, at: Vec2 = { x: 0, y: 0 }): Vec2[] =>
	Array.from({ length: SIDES }, (_, i) => ({ x: at.x + radius * Math.cos((2 * Math.PI * i) / SIDES), y: at.y + radius * Math.sin((2 * Math.PI * i) / SIDES) }));

export const block = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
	{ x: x0, y: y0 },
	{ x: x1, y: y0 },
	{ x: x1, y: y1 },
	{ x: x0, y: y1 }
];
export const oblong = (length: number, width: number) => block(-length / 2, -width / 2, length / 2, width / 2);

/** A straight-sided outline with a half round at each end: a crystal's can. */
export function stadium(length: number, width: number): Vec2[] {
	const [r, x] = [width / 2, (length - width) / 2];
	/** Half a turn about one end, from its lower side to its upper on the right, and back on the left. */
	const end = (side: number) =>
		Array.from({ length: 9 }, (_, i) => {
			const angle = Math.PI * (i / 8 - 0.5);
			return { x: side * (x + r * Math.cos(angle)), y: side * r * Math.sin(angle) };
		});
	return [...end(1), ...end(-1)];
}

/** A round outline cut flat above and below. */
export const flattened = (radius: number, flat: number): Vec2[] => ring(radius).map(({ x, y }) => ({ x, y: Math.min(Math.max(y, -flat), flat) }));

/** The half of a disc that is a trimmer's rotor, its straight side through the shaft. */
export const halfDisc = (radius: number): Vec2[] =>
	Array.from({ length: 13 }, (_, i) => ({ x: radius * Math.cos((Math.PI * i) / 12), y: radius * Math.sin((Math.PI * i) / 12) }));

/** The half of a receiver's lens that is out of its face, from above. */
export const receiverLens = (): Vec2[] => halfDisc(RECEIVER.lens.radius).map(({ x, y }) => ({ x, y: y + RECEIVER.face }));

/** The light on it: a short arc inside its edge, to the left. */
export const receiverGlint = (): Vec2[] =>
	[0.55, 0.65, 0.75, 0.85].map((turn) => ({ x: 0.68 * RECEIVER.lens.radius * Math.cos(turn * Math.PI), y: RECEIVER.face + 0.68 * RECEIVER.lens.radius * Math.sin(turn * Math.PI) }));

/** How many positions a DIP switch has, by its case: `dip4` or `dip8`. */
export const dipPositions = (kind: string): number => Number(/^dip(\d+)$/.exec(kind)?.[1] ?? 0);
export const dipLength = (positions: number): number => positions * 2.54 + DIP_SWITCH.over;
/** The middle of a position along the switch, and of its slider across it: on is away from whoever reads it. */
export const dipAt = (positions: number, index: number, on = false): Vec2 => ({ x: (index - (positions - 1) / 2) * 2.54, y: ((on ? -1 : 1) * DIP_SWITCH.travel) / 2 });
const dipCase = (positions: number): Case => ({ outlines: [oblong(dipLength(positions), DIP_SWITCH.width)], from: DIP_SWITCH.clear, to: DIP_SWITCH.clear + DIP_SWITCH.height + DIP_SWITCH.slider.height });

const slide: Case = { outlines: [oblong(SLIDE.length, SLIDE.width)], from: SLIDE.clear, to: SLIDE.clear + SLIDE.height + SLIDE.knob.height };
const CASES: Readonly<Record<string, Case>> = {
	switch: slide,
	spdt: slide,
	inductor: { outlines: [ring(DRUM.radius)], from: DRUM.clear, to: DRUM.clear + DRUM.height },
	ldr: { outlines: [flattened(LDR.radius, LDR.flat)], from: LDR.clear, to: LDR.clear + LDR.thick },
	thermistor: { outlines: [ring(NTC.radius)], from: NTC.clear, to: NTC.clear + NTC.height },
	photodiode: { outlines: [oblong(BPW34_CASE.along, BPW34_CASE.across)], from: BPW34_CASE.clear, to: BPW34_CASE.clear + BPW34_CASE.height },
	crystal: { outlines: [stadium(CAN.length, CAN.width)], from: CAN.clear, to: CAN.clear + CAN.height },
	buzzer: { outlines: [ring(BUZZER.radius)], from: BUZZER.clear, to: BUZZER.clear + BUZZER.height },
	tmb12a05: { outlines: [ring(ACTIVE_BUZZER.radius)], from: ACTIVE_BUZZER.clear, to: ACTIVE_BUZZER.clear + ACTIVE_BUZZER.height },
	tilt: { outlines: [ring(TILT.radius)], from: TILT.clear, to: TILT.clear + TILT.height },
	irreceiver: {
		outlines: [block(-RECEIVER.width / 2, RECEIVER.back, RECEIVER.width / 2, RECEIVER.face), receiverLens()],
		from: RECEIVER.clear,
		to: RECEIVER.clear + RECEIVER.height
	},
	dip4: dipCase(4),
	dip8: dipCase(8),
	lamp: { outlines: [ring(LAMP.radius)], from: LAMP.clear, to: LAMP.clear + LAMP.height },
	fuse: { outlines: [oblong(FUSE.length, FUSE.width)], from: 0, to: FUSE.height },
	varcap: { outlines: [ring(FILM.radius, { x: 0, y: FILM.off })], from: FILM.clear, to: FILM.height },
	regulator: { outlines: [block(-TO220.width / 2, TO220.back, TO220.width / 2, TO220.front)], from: TO220.clear, to: TO220.clear + TO220.height },
	wob: { outlines: [ring(WOB.radius)], from: WOB.clear, to: WOB.clear + WOB.height },
	kbpm: { outlines: [oblong(KBPM.width, KBPM.depth)], from: KBPM.clear, to: KBPM.clear + KBPM.height },
	sot223: {
		outlines: [block(-SOT223.board.width / 2, SOT223.board.back, SOT223.board.width / 2, SOT223.board.face), block(-SOT223.strip, SOT223.board.face, SOT223.strip, SOT223.body.front)],
		from: 0,
		to: SOT223.board.height
	},
	transformer: { outlines: [oblong(EI14.iron.length, EI14.iron.depth), oblong(EI14.bobbin.length, EI14.bobbin.depth)], from: EI14.clear, to: EI14.clear + EI14.iron.height }
};

/** The case of a kind, or null for one that has another kind of body. */
export function caseOf(kind: string): Case | null {
	if (Object.hasOwn(CASES, kind)) return CASES[kind];
	const known = cans.get(kind);
	if (known) return known;
	const can = radialOf(kind);
	if (!can) return null;
	const made = { outlines: [ring(can.radius)], from: can.clear, to: can.clear + can.height };
	cans.set(kind, made);
	return made;
}
const cans = new Map<string, Case>();

/** Where a case's frame is on the table, and how it is turned, in degrees: by its legs, in its footprint's order. */
export function casePlace(kind: string, legs: readonly Point[]): { at: Point; angle: number } {
	const positions = dipPositions(kind);
	// The third leg of a trimmer and the far row of a transformer or of a DIP switch are across the line of the first.
	// So is the far pair of a round bridge.
	const [first, last] = positions ? [legs[0], legs[positions - 1]] : kind === 'varcap' || kind === 'wob' ? [legs[0], legs[1]] : kind === 'transformer' ? [legs[0], legs[2]] : [legs[0], legs[legs.length - 1]];
	const over = kind === 'transformer' || kind === 'wob' || positions ? legs : [first, last];
	return {
		at: { x: over.reduce((sum, p) => sum + p.x, 0) / over.length, y: over.reduce((sum, p) => sum + p.y, 0) / over.length },
		angle: (Math.atan2(last.y - first.y, last.x - first.x) * 180) / Math.PI
	};
}

/** The position of a DIP switch that a point of the table is on, or null. Its legs are not: they are left to be taken hold of. */
export function dipControlOn(kind: string, legs: readonly Point[], p: Point): string | null {
	const positions = dipPositions(kind);
	const { at, angle } = casePlace(kind, legs);
	const [sin, cos] = [Math.sin((angle * Math.PI) / 180), Math.cos((angle * Math.PI) / 180)];
	const [dx, dy] = [(p.x - at.x) / MM, (p.y - at.y) / MM];
	const [along, across] = [dx * cos + dy * sin, dy * cos - dx * sin];
	const index = Math.round(along / 2.54 + (positions - 1) / 2);
	return index >= 0 && index < positions && Math.abs(across) <= DIP_SWITCH.slot.length / 2 + 0.8 ? String(index + 1) : null;
}

/** A point of a case's frame, in millimetres, on the table. */
export function onCase({ at, angle }: { at: Point; angle: number }, { x, y }: Vec2): Point {
	const [sin, cos] = [Math.sin((angle * Math.PI) / 180), Math.cos((angle * Math.PI) / 180)];
	return { x: at.x + (x * cos - y * sin) * MM, y: at.y + (x * sin + y * cos) * MM };
}

/** A case's outlines on the table, over its legs. */
export function caseOutlines(kind: string, legs: readonly Point[]): Vec2[][] {
	const place = casePlace(kind, legs);
	return (caseOf(kind)?.outlines ?? []).map((outline) => outline.map((p) => onCase(place, p)));
}

/** What a run changes in how a case looks: the slider moved over, the fuse blown. */
export interface CaseState {
	thrown?: boolean;
	/** A fuse has blown, or an electrolytic has opened at its top. */
	burnt?: boolean;
	/** A tilt switch leans so far that it is open. */
	tilted?: boolean;
	/** Which positions of a DIP switch are on. */
	on?: readonly boolean[];
}

/** How a part is with no run. */
export const atRest = (instance: Instance): CaseState =>
	instance.kind === DIP_KIND ? dipState(instance, dipRest(instance)) : caseThrown(instance, instance.kind === 'toggle' ? instance.params.state === 'high' : restingContact(instance) === 1);

/** A DIP switch's case with these positions closed. */
export const dipState = (instance: Instance, closed: ReadonlySet<string>): CaseState => ({ on: dipKeys(dipCount(instance)).map((key) => closed.has(key)) });

/** A part thrown or not: a tilt switch is closed while it stands, and open once it leans. */
export const caseThrown = (instance: Instance, thrown: boolean): CaseState => (instance.kind === 'tilt' ? { thrown, tilted: !thrown } : { thrown });

/** The parts a click puts over: each has a knob that slides, or tips. */
export const SLIDES: ReadonlySet<string> = new Set(['switch', 'spdt', 'toggle', 'tilt']);

/** Where the slider is along its slot: by leg 1 when it is thrown, where it joins that leg to the middle one. */
export const slideAt = (thrown: boolean): number => ((thrown ? -1 : 1) * SLIDE.travel) / 2;

/** How far a trimmer's plates are turned, in degrees: half a turn from one end to the other. */
export function filmTurn(position: unknown): number {
	const at = Number(position ?? 0.5);
	return (Math.min(Math.max(Number.isFinite(at) ? at : 0.5, 0), 1) - 0.5) * 180;
}
