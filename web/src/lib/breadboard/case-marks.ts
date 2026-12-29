/**
 * What each case of `cases.ts` looks like from above, as shapes in its frame,
 * and what is printed on it. The flat drawing is these; the solid one takes its
 * print from here. Nothing but a board on screen imports this: a visit that
 * opens a schematic does not fetch it.
 */

import type { Vec2 } from '../canvas/geometry';
import type { Instance } from '../schematic/model';
import { ACTIVE_BUZZER, BPW34_CASE, BUZZER, CAN, DIP_SWITCH, DRUM, EI14, FILM, FUSE, KBPM, LAMP, LDR, NTC, RECEIVER, SLIDE, SOT223, TILT, TO220, WOB, atRest, block, dipAt, dipLength, dipPositions, filmTurn, flattened, halfDisc, oblong, radialOf, receiverGlint, receiverLens, ring, slideAt, stadium, type CaseState, type Radial } from './cases';
import { BOARD_COLOURS } from './colours';
import { caseKind, to220Print } from './footprints';

/** One shape of a case from above, in its frame. */
export type Mark =
	| { shape: 'outline'; points: readonly Vec2[]; fill: string }
	| { shape: 'line'; points: readonly Vec2[]; colour: string; width: number }
	| { shape: 'text'; at: Vec2; text: string; size: number; colour: string };

const fill = (points: readonly Vec2[], colour: string): Mark => ({ shape: 'outline', points, fill: colour });
const line = (points: readonly Vec2[], colour: string, width: number): Mark => ({ shape: 'line', points, colour, width });

/** Where pin 1 and pin 4, the dotted ends of a transformer, are marked on its rim, and which winding is which. */
export const EI14_DOTS: readonly Vec2[] = [
	{ x: -4.3, y: 6.5 },
	{ x: 4.3, y: -6.5 }
];
export const EI14_NAMES: ReadonlyArray<{ text: string; at: Vec2 }> = [
	{ text: 'P', at: { x: 0, y: 6.5 } },
	{ text: 'S', at: { x: 0, y: -6.5 } }
];

/** What each lead of a bridge is, in the order of its legs: a round one's go round it, and the alternating ones are across from each other. */
export const BRIDGE_PRINT = { wob: ['+', '~', '−', '~'], kbpm: ['+', '~', '~', '−'] } as const;
/** Where that is printed on a round one's top, from its middle, and on a flat one's along its face. */
export const wobMark = (index: number): Vec2 => ({ x: index === 1 || index === 2 ? 2.2 : -2.2, y: index < 2 ? 2.2 : -2.2 });
export const kbpmMark = (index: number): number => (index - 1.5) * KBPM.legs;

/** The line of what answers to light across the face of a photoresistor, to and fro. */
export const ldrTrack = (): Vec2[] => {
	const { reach, step, half } = LDR.track;
	return Array.from({ length: Math.round((2 * reach) / step) + 1 }, (_, i) => {
		const x = -reach + i * step;
		return [-1, 1].map((side) => ({ x, y: (i % 2 ? -side : side) * half * Math.sqrt(1 - (x / 2.6) ** 2) }));
	}).flat();
};

/** The stripe down a can's side at its minus, from above: so far in from its edge. */
export function canStripe(radius: number, deep: number, out = 0): Vec2[] {
	const arc = (r: number) => Array.from({ length: 7 }, (_, i) => ({ x: r * Math.cos((i / 6 - 0.5) * CAN_STRIPE), y: r * Math.sin((i / 6 - 0.5) * CAN_STRIPE) }));
	return [...arc(radius + out), ...arc(radius - deep).reverse()];
}
/** How much of the way round it goes. */
const CAN_STRIPE = 1.05;
/** How far a can's sleeve comes over its top. */
export const CAN_RIM = 0.6;

/** What is printed on an electrolytic: its value, in microfarads however large, and its voltage. */
export const radialPrint = ({ params }: Pick<Instance, 'params'>): string[] => [`${Number((Number(params.capacitance) * 1e6).toPrecision(4))}µF`, `${Number(params.rated_voltage)}V`];

/** The two scores across the top of a can, from its middle. */
export const canScores = (radius: number): Vec2[][] => {
	const r = 0.5 * radius;
	return [
		[{ x: -r, y: -r }, { x: r, y: r }],
		[{ x: -r, y: r }, { x: r, y: -r }]
	];
};

/** An electrolytic from above. */
function radialMarks({ radius, vent }: Radial, burnt = false): Mark[] {
	return [
		fill(ring(radius), BOARD_COLOURS.sleeveOfCan),
		fill(ring(radius - CAN_RIM), BOARD_COLOURS.aluminium),
		fill(canStripe(radius, 1.1), BOARD_COLOURS.stripe),
		fill(block(radius - 0.9, -0.15, radius - 0.2, 0.15), BOARD_COLOURS.sleeveOfCan),
		...(burnt ? [fill(ring(0.62 * radius), BOARD_COLOURS.soot)] : []),
		...(vent ? canScores(radius).map((score) => line(score, burnt ? BOARD_COLOURS.bolt : BOARD_COLOURS.filament, burnt ? 0.7 : 0.25)) : [])
	];
}

/** A part's case from above, bottom first. */
export function caseMarks(instance: Instance, state: CaseState = atRest(instance)): Mark[] {
	const { params } = instance;
	const kind = caseKind(instance);
	const can = radialOf(kind);
	if (can) return radialMarks(can, state.burnt);
	switch (kind) {
		case 'wob':
			return [
				fill(ring(WOB.radius), BOARD_COLOURS.chip),
				{ shape: 'text', at: { x: 0, y: 0 }, text: String(params.part), size: 1.7, colour: BOARD_COLOURS.silk },
				...BRIDGE_PRINT.wob.map((text, i): Mark => ({ shape: 'text', at: wobMark(i), text, size: 2, colour: BOARD_COLOURS.silk }))
			];
		case 'kbpm': {
			const { width, depth, corner } = KBPM;
			return [
				fill(oblong(width, depth), BOARD_COLOURS.chip),
				// Lower where its corner is cut.
				fill(block(-width / 2, -depth / 2, corner - width / 2, depth / 2), BOARD_COLOURS.ferrite),
				{ shape: 'text', at: { x: 0, y: -1 }, text: String(params.part), size: 1.7, colour: BOARD_COLOURS.silk },
				...BRIDGE_PRINT.kbpm.map((text, i): Mark => ({ shape: 'text', at: { x: kbpmMark(i), y: 1.1 }, text, size: 1.7, colour: BOARD_COLOURS.silk }))
			];
		}
		case 'switch':
		case 'spdt': {
			const x = slideAt(state.thrown ?? false);
			const half = SLIDE.knob.side / 2;
			return [
				fill(oblong(SLIDE.length, SLIDE.width), BOARD_COLOURS.shell),
				fill(oblong(SLIDE.slot.length, SLIDE.slot.width), BOARD_COLOURS.chip),
				fill(block(x - half, -half, x + half, half), BOARD_COLOURS.mark)
			];
		}
		case 'inductor':
			return [fill(ring(DRUM.radius), BOARD_COLOURS.copper), fill(ring(DRUM.flange), BOARD_COLOURS.ferrite), fill(ring(1), BOARD_COLOURS.chip)];
		case 'ldr':
			return [fill(flattened(LDR.radius, LDR.flat), BOARD_COLOURS.ldr), line(ldrTrack(), BOARD_COLOURS.track, 0.28)];
		case 'thermistor':
			return [fill(ring(NTC.radius), BOARD_COLOURS.drop), fill(ring(0.45, { x: -0.5, y: -0.55 }), BOARD_COLOURS.cap)];
		case 'photodiode': {
			const { along, across, die } = BPW34_CASE;
			// The tab is on the cathode's leg.
			return [
				fill(block(along / 2, -0.75, along / 2 + 0.5, 0.75), BOARD_COLOURS.leg),
				fill(oblong(along, across), BOARD_COLOURS.bulb),
				fill(oblong(die, die), BOARD_COLOURS.die)
			];
		}
		case 'crystal':
			return [fill(stadium(CAN.length, CAN.width), BOARD_COLOURS.mark), fill(stadium(CAN.length - 2 * CAN.inner, CAN.width - 2 * CAN.inner), BOARD_COLOURS.shell)];
		case 'buzzer':
			return [
				fill(ring(BUZZER.radius), BOARD_COLOURS.chip),
				fill(ring(BUZZER.hole), BOARD_COLOURS.bolt),
				line([{ x: -5.2, y: 0 }, { x: -3.6, y: 0 }], BOARD_COLOURS.mark, 0.4),
				line([{ x: -4.4, y: -0.8 }, { x: -4.4, y: 0.8 }], BOARD_COLOURS.mark, 0.4)
			];
		case 'tmb12a05':
			return [
				fill(ring(ACTIVE_BUZZER.radius), BOARD_COLOURS.chip),
				fill(ring(ACTIVE_BUZZER.hole), BOARD_COLOURS.bolt),
				line([{ x: -4.9, y: 0 }, { x: -3.3, y: 0 }], BOARD_COLOURS.mark, 0.4),
				line([{ x: -4.1, y: -0.8 }, { x: -4.1, y: 0.8 }], BOARD_COLOURS.mark, 0.4)
			];
		case 'tilt': {
			const out = state.tilted ? -6 : 0;
			return [
				...(out ? [fill([...halfDisc(TILT.radius), ...halfDisc(-TILT.radius).map(({ x, y }) => ({ x, y: y + out }))], BOARD_COLOURS.cap)] : []),
				fill(ring(TILT.radius, { x: 0, y: out }), BOARD_COLOURS.chip),
				fill(ring(TILT.radius - 0.7, { x: 0, y: out }), BOARD_COLOURS.header)
			];
		}
		case 'irreceiver':
			return [
				fill(receiverLens(), BOARD_COLOURS.receiverLens),
				line(receiverGlint(), BOARD_COLOURS.receiverGlint, 0.35),
				fill(block(-RECEIVER.width / 2, RECEIVER.back, RECEIVER.width / 2, RECEIVER.face), BOARD_COLOURS.receiver)
			];
		case 'dip4':
		case 'dip8': {
			const positions = dipPositions(kind);
			const { width, slot, slider } = DIP_SWITCH;
			const over = ({ x, y }: Vec2, w: number, h: number) => block(x - w / 2, y - h / 2, x + w / 2, y + h / 2);
			const text = (at: Vec2, print: string): Mark => ({ shape: 'text', at, text: print, size: 1.3, colour: BOARD_COLOURS.silk });
			return [
				fill(oblong(dipLength(positions), width), BOARD_COLOURS.cover),
				...Array.from({ length: positions }, (_, i) => [
					fill(over({ x: dipAt(positions, i).x, y: 0 }, slot.width, slot.length), BOARD_COLOURS.chip),
					fill(over(dipAt(positions, i, state.on?.[i]), slider.width, slider.length), BOARD_COLOURS.silk),
					text({ x: dipAt(positions, i).x, y: 3.2 }, String(i + 1))
				]).flat(),
				text({ x: dipAt(positions, 0).x + 0.3, y: -3.2 }, 'ON')
			];
		}
		case 'lamp':
			return [
				fill(ring(LAMP.radius), BOARD_COLOURS.bulb),
				line([-1.27, -0.6, -0.2, 0.2, 0.6, 1.27].map((x, i) => ({ x, y: i === 0 || i === 5 ? 0 : i % 2 ? 0.5 : -0.5 })), BOARD_COLOURS.filament, 0.25)
			];
		case 'fuse': {
			const { glass, clip } = FUSE;
			const inner = glass.length / 2 - glass.cap;
			const ends = (from: number, to: number, half: number, colour: string) => [-1, 1].map((side) => fill(block(side * from, -half, side * to, half), colour));
			return [
				fill(oblong(FUSE.length, FUSE.width), BOARD_COLOURS.chip),
				...ends(clip.from, clip.to, glass.radius + 0.7, BOARD_COLOURS.leg),
				...ends(inner, glass.length / 2, glass.radius, BOARD_COLOURS.shell),
				fill(oblong(2 * inner, 2 * glass.radius), state.burnt ? BOARD_COLOURS.soot : BOARD_COLOURS.bulb),
				...(state.burnt
					? [-1, 1].map((side) => line([{ x: side * inner, y: 0 }, { x: side * 2.4, y: 0 }, { x: side * 1.6, y: side * 0.7 }], BOARD_COLOURS.crack, 0.3))
					: [line([{ x: -inner, y: 0 }, { x: inner, y: 0 }], BOARD_COLOURS.filament, 0.3)])
			];
		}
		case 'varcap': {
			const turn = (filmTurn(params.position) * Math.PI) / 180;
			const about = ({ x, y }: Vec2): Vec2 => ({ x: x * Math.cos(turn) - y * Math.sin(turn), y: FILM.off + x * Math.sin(turn) + y * Math.cos(turn) });
			const middle = { x: 0, y: FILM.off };
			const reach = FILM.head * 0.9;
			return [
				fill(ring(FILM.radius, middle), BOARD_COLOURS.film),
				fill(ring(FILM.plate + 0.4, middle), BOARD_COLOURS.stator),
				fill(halfDisc(FILM.plate).map(about), BOARD_COLOURS.shell),
				fill(ring(FILM.head, middle), BOARD_COLOURS.brass),
				line([{ x: 0, y: -reach }, { x: 0, y: reach }].map(about), BOARD_COLOURS.bolt, FILM.slot.width)
			];
		}
		case 'regulator': {
			const half = TO220.width / 2;
			const front = TO220.back + TO220.tab;
			const { name, legs } = to220Print(instance);
			return [
				fill(block(-half, TO220.back, half, front), BOARD_COLOURS.shell),
				fill(block(-half, front, half, TO220.front), BOARD_COLOURS.chip),
				{ shape: 'text', at: { x: 0, y: -0.45 }, text: name, size: 1.2, colour: BOARD_COLOURS.silk },
				...legs.map((text, i): Mark => ({ shape: 'text', at: { x: (i - 1) * 2.54, y: 1.2 }, text, size: 0.9, colour: BOARD_COLOURS.silk }))
			];
		}
		case 'sot223': {
			const { board, strip, body } = SOT223;
			const half = board.width / 2;
			const { name, legs } = to220Print(instance);
			return [
				fill(block(-half, board.back, half, board.face), BOARD_COLOURS.carrier),
				fill(block(-strip, board.face, strip, body.front), BOARD_COLOURS.chip),
				{ shape: 'text', at: { x: 0, y: -0.9 }, text: name, size: 1.1, colour: BOARD_COLOURS.silk },
				...legs.map((text, i): Mark => ({ shape: 'text', at: { x: (i - 1) * 2.54, y: 0.5 }, text, size: 0.8, colour: BOARD_COLOURS.silk }))
			];
		}
		case 'transformer':
			return [
				fill(oblong(EI14.bobbin.length, EI14.bobbin.depth), BOARD_COLOURS.chip),
				fill(oblong(EI14.coil.length, EI14.coil.depth), BOARD_COLOURS.tape),
				fill(oblong(EI14.iron.length, EI14.iron.depth), BOARD_COLOURS.iron),
				...EI14_DOTS.map((dot) => fill(ring(0.45, dot), BOARD_COLOURS.silk)),
				...EI14_NAMES.map(({ text, at }): Mark => ({ shape: 'text', at, text, size: 1.3, colour: BOARD_COLOURS.silk }))
			];
	}
	return [];
}
