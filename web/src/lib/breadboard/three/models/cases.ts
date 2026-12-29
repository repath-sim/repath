/**
 * The parts with a case of their own, as pieces: each made in the case's own
 * frame, with its sizes from `cases.ts`, and set on the table over its legs.
 * What a run moves or lights has a role, as in every other part.
 */

import type { Vec2 } from '../../../canvas/geometry';
import type { Instance } from '../../../schematic/model';
import { BOARD_COLOURS } from '../../colours';
import { BRIDGE_PRINT, CAN_RIM, EI14_DOTS, EI14_NAMES, canScores, canStripe, kbpmMark, ldrTrack, radialPrint, wobMark } from '../../case-marks';
import { ACTIVE_BUZZER, BPW34_CASE, BUZZER, CAN, DIP_SWITCH, DRUM, EI14, FILM, FUSE, KBPM, LAMP, LDR, NTC, RECEIVER, SLIDE, SOT223, TILT, TO220, WOB, atRest, caseOf, casePlace, dipAt, dipLength, dipPositions, filmTurn, flattened, halfDisc, onCase, radialOf, slideAt, stadium, type CaseState, type Radial } from '../../cases';
import { caseKind, to220Print } from '../../footprints';
import { INKS } from '../inks';
import { MARK_INK, glyphsOf, nameLabel } from '../labels';
import { SKIN, moved, shadow, slab, turnTo, turned, upright, type Piece } from '../pieces';
import { MM, type Vec3 } from '../space';
import { INTO, leg, type LegPoint } from './legs';

/** A block between two corners of the frame, in millimetres. */
const block = (x: readonly [number, number], z: readonly [number, number], y: readonly [number, number], colour: string, bevel = 0): Piece =>
	slab(x[0] * MM, z[0] * MM, (x[1] - x[0]) * MM, (z[1] - z[0]) * MM, y[0] * MM, y[1] * MM, colour, bevel * MM);

const metal = (piece: Piece): Piece => ({ ...piece, material: 'metal' });
const gloss = (piece: Piece): Piece => ({ ...piece, material: 'gloss' });

/** A round thing about an upright axis, by its outside from the bottom up: how far out and how high, in millimetres. */
const round = (profile: ReadonlyArray<readonly [number, number]>, colour: string, at: Vec2 = { x: 0, y: 0 }, sides = 28): Piece => ({
	shape: 'lathe',
	geometry: { profile: profile.map(([x, y]) => ({ x: x * MM, y: y * MM })), sides },
	at: { position: [at.x * MM, 0, at.y * MM] },
	material: 'plastic',
	colour
});

/** An outline raised between two heights. */
const raised = (outline: readonly Vec2[], from: number, to: number, colour: string, bevel = 0): Piece => ({
	shape: 'extrude',
	geometry: { outline: outline.map(({ x, y }) => ({ x: x * MM, y: y * MM })), depth: (to - from) * MM, ...(bevel ? { bevel: bevel * MM } : {}) },
	at: { position: [0, from * MM, 0] },
	material: 'plastic',
	colour
});

/** A word in the print of the packages, its letters so high, or lower for a long one that has a width to fit. Nothing for one the sheet has not. */
function word(text: string, em: number, at: Vec3, face?: Vec2, width = Infinity): Piece[] {
	const name = nameLabel(text);
	if (!name) return [];
	const depth = Math.min(em * name.ems, width / name.aspect) * MM;
	return [
		{
			shape: 'quad',
			geometry: { width: depth * name.aspect, depth, texture: name.texture },
			at: { position: [at[0] * MM, at[1] * MM + (face ? 0 : SKIN / 2), at[2] * MM + (face ? 0.03 * MM : 0)], ...(face ? { quaternion: upright(face.x, face.y) } : {}) },
			material: 'print',
			colour: MARK_INK
		}
	];
}

/** A can about an upright axis, with a rounded edge at its top and a hole in the middle of that. */
const sounder = ({ radius, clear, height, hole }: typeof BUZZER): Piece[] => {
	const top = clear + height;
	return [
		round([[radius, clear], [radius, top - 0.5], [radius - 0.15, top - 0.15], [radius - 0.5, top], [0, top]], BOARD_COLOURS.chip, undefined, 36),
		round([[hole, top + 0.04], [0, top + 0.04]], '#08090a', undefined, 16)
	];
};

/** A tilt switch, upright or leaning about where its legs go in. */
export function tiltPieces(tilted: boolean): Piece[] {
	const { radius: r, clear, height, lean } = TILT;
	const half = tilted ? (lean * Math.PI) / 360 : 0;
	const can = round([[r - 0.3, 0], [r, 0.3], [r, height - 0.4], [r - 0.4, height], [0, height]], BOARD_COLOURS.chip);
	const seam = metal(round([[r - 0.1, 0.9], [r + 0.04, 0.9], [r + 0.04, 1.5], [r - 0.1, 1.5]], INKS.steel));
	return [can, seam].map((piece) => ({ ...piece, role: 'cap', at: { position: [0, clear * MM, 0], quaternion: [-Math.sin(half), 0, 0, Math.cos(half)] } }));
}

/** The sliders of a DIP switch, each where it is put. `travel` is to its other side. */
export function dipSliders(positions: number, on: readonly boolean[] = []): Piece[] {
	const { clear, height, slider, travel } = DIP_SWITCH;
	const top = clear + height;
	return Array.from({ length: positions }, (_, i): Piece => {
		const { x, y } = dipAt(positions, i, on[i]);
		return {
			...block([x - slider.width / 2, x + slider.width / 2], [y - slider.length / 2, y + slider.length / 2], [top - 0.6, top + slider.height], '#eef0f2', 0.15),
			role: 'cap',
			travel: [0, 0, (on[i] ? 1 : -1) * travel * MM]
		};
	});
}

/** The top of an electrolytic, scored where it has a vent: or bulged and open there, with the same pieces. */
export function canTop({ radius: r, clear, height, vent }: Radial, burnt = false): Piece[] {
	const top = clear + height - 0.15;
	const [edge, rise] = [r - CAN_RIM + 0.05, burnt ? 0.3 * r : 0.001];
	const over = (x: number) => top + rise * (1 - (x / edge) ** 2);
	const lid = round([[edge, top], [0.7 * edge, over(0.7 * edge)], [0.35 * edge, over(0.35 * edge)], [0, over(0)]], burnt ? BOARD_COLOURS.soot : BOARD_COLOURS.aluminium);
	const scores = vent ? canScores(r) : [];
	return [
		{ ...lid, material: burnt ? 'plastic' : 'gloss', role: 'cap' },
		...scores.map(
			([a, b]): Piece => ({
				...tube([0, 0.25, 0.5, 0.75, 1].map((t): [number, number, number] => {
					const [x, z] = [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
					return [x, over(Math.hypot(x, z)), z];
				}), burnt ? 0.3 : 0.09, burnt ? INKS.black : BOARD_COLOURS.filament),
				material: 'plastic',
				role: 'cap'
			})
		)
	];
}

/** An electrolytic: a sleeve crimped in over its rubber, a stripe with minuses down the side of its minus leg, and its value on the side to the reader. */
function radialPieces(instance: Instance, can: Radial, burnt = false): Piece[] {
	const { radius: r, clear, height } = can;
	const top = clear + height;
	const dash = Math.min(0.5, 0.12 * r);
	const line = (text: string, y: number, em: number): Piece[] =>
		(glyphsOf(text)?.glyphs ?? []).map(({ along, width, height: tall, texture }) => {
			const angle = (along * em) / r;
			const [x, z] = [Math.sin(angle), Math.cos(angle)];
			return {
				shape: 'quad',
				geometry: { width: width * em * MM, depth: tall * em * MM, texture },
				at: { position: [x * (r + 0.04) * MM, y * MM, z * (r + 0.04) * MM], quaternion: upright(x, z) },
				material: 'print',
				colour: BOARD_COLOURS.stripe
			};
		});
	const em = Math.min(2.6, 0.56 * r);
	const middle = clear + 0.56 * height;
	const [value, volts] = radialPrint(instance);
	return [
		gloss(round([[r - 0.4, clear], [r, clear + 0.4], [r, clear + 1.5], [r - 0.35, clear + 2], [r, clear + 2.5], [r, top - 0.35], [r - 0.35, top], [r - CAN_RIM, top], [r - CAN_RIM, top - 0.3]], BOARD_COLOURS.sleeveOfCan, undefined, 36)),
		raised(canStripe(r, CAN_RIM, 0.05), clear + 2.6, top + 0.03, BOARD_COLOURS.stripe),
		...[0.36, 0.58, 0.8].map((up) => block([r - 0.3, r + 0.1], [-2.2 * dash, 2.2 * dash], [clear + up * height - dash / 2, clear + up * height + dash / 2], BOARD_COLOURS.sleeveOfCan)),
		...line(value, middle + 0.65 * em, em),
		...line(volts, middle - 0.65 * em, em),
		...canTop(can, burnt)
	];
}

/** Each case in its own frame, standing on y = 0. */
function modelled(instance: Instance, state: CaseState = atRest(instance)): Piece[] {
	const kind = caseKind(instance);
	const can = radialOf(kind);
	if (can) return radialPieces(instance, can, state.burnt);
	switch (kind) {
		case 'wob': {
			const { radius: r, clear } = WOB;
			const top = clear + WOB.height;
			return [
				round([[r - 0.3, clear], [r, clear + 0.3], [r, top - 0.4], [r - 0.4, top], [0, top]], BOARD_COLOURS.chip, undefined, 36),
				...word(String(instance.params.part), 1.9, [0, top, 0], undefined, 5.6),
				...BRIDGE_PRINT.wob.flatMap((text, i) => word(text, 2.4, [wobMark(i).x, top, wobMark(i).y]))
			];
		}
		case 'kbpm': {
			const { width, depth, clear, corner } = KBPM;
			const [half, top] = [width / 2, clear + KBPM.height];
			const front = { x: 0, y: 1 };
			return [
				{
					shape: 'extrude',
					geometry: { outline: [[-half, clear], [half, clear], [half, top], [corner - half, top], [-half, top - corner]].map(([x, y]) => ({ x: x * MM, y: -y * MM })), depth: depth * MM, bevel: 0.35 * MM },
					at: { position: [0, 0, (-depth / 2) * MM], quaternion: upright(0, 1) },
					material: 'plastic',
					colour: BOARD_COLOURS.chip
				},
				...word(String(instance.params.part), 2.6, [0.6, clear + 6.4, depth / 2], front, width - 2),
				...BRIDGE_PRINT.kbpm.flatMap((text, i) => word(text, 2.4, [kbpmMark(i), clear + 1.9, depth / 2], front))
			];
		}
		case 'switch':
		case 'spdt': {
			const { length, width, clear, slot, knob } = SLIDE;
			const top = clear + SLIDE.height;
			const thrown = atRest(instance).thrown ?? false;
			const [x, half] = [slideAt(thrown), knob.side / 2];
			return [
				block([-length / 2, length / 2], [-width / 2, width / 2], [clear, clear + 0.6], BOARD_COLOURS.chip),
				metal(block([-length / 2, length / 2], [-width / 2, width / 2], [clear + 0.6, top], INKS.steel, 0.25)),
				block([-slot.length / 2, slot.length / 2], [-slot.width / 2, slot.width / 2], [top - 0.5, top + 0.03], INKS.black),
				// The other way is where a hand puts it.
				{ ...block([x - half, x + half], [-half, half], [top - 0.4, top + knob.height], BOARD_COLOURS.cap, 0.2), role: 'cap', travel: [-2 * x * MM, 0, 0] }
			];
		}
		case 'inductor': {
			const { radius, flange, clear } = DRUM;
			const top = clear + DRUM.height;
			return [
				round([[0, clear], [flange, clear], [flange, clear + 1.2]], BOARD_COLOURS.ferrite),
				gloss(round([[flange - 0.3, clear + 1.1], [radius - 0.2, clear + 1.5], [radius, clear + 3], [radius, top - 3], [radius - 0.2, top - 1.5], [flange - 0.3, top - 1.1]], BOARD_COLOURS.copper)),
				round([[flange, top - 1.2], [flange, top - 0.3], [flange - 0.3, top], [1, top], [0.8, top - 0.3], [0, top - 0.3]], BOARD_COLOURS.ferrite)
			];
		}
		case 'ldr': {
			const top = LDR.clear + LDR.thick;
			return [
				raised(flattened(LDR.radius, LDR.flat), LDR.clear, top, BOARD_COLOURS.ldr, 0.15),
				{ ...tube(ldrTrack().map(({ x, y }): [number, number, number] => [x, top, y]), 0.13, BOARD_COLOURS.track), material: 'plastic' }
			];
		}
		case 'thermistor': {
			const { radius: r, clear, height } = NTC;
			return [gloss(round([[0.5, clear], [0.75 * r, clear + 0.7], [r, clear + 1.7], [r, clear + 2.6], [0.8 * r, clear + 3.6], [0.4 * r, clear + 4.05], [0, clear + height]], BOARD_COLOURS.drop, undefined, 20))];
		}
		case 'photodiode': {
			const { along, across, clear, height, die } = BPW34_CASE;
			const [x, z, d] = [along / 2, across / 2, die / 2];
			const top = clear + height;
			return [
				gloss(block([-x, x], [-z, z], [clear, top], BOARD_COLOURS.bulb, 0.1)),
				// What is seen of the silicon through its clear face.
				gloss(block([-d, d], [-d, d], [top - 0.1, top + 0.02], BOARD_COLOURS.die))
			];
		}
		case 'crystal': {
			const { length, width, inner, clear } = CAN;
			const top = clear + CAN.height;
			return [
				gloss(raised(stadium(length, width), clear, clear + 0.9, INKS.steel)),
				// Drawn steel, dull: as bare metal its flat sides would be the dark of the room.
				gloss(raised(stadium(length - 2 * inner, width - 2 * inner), clear + 0.9, top, INKS.tin, 0.5))
			];
		}
		case 'buzzer': {
			const top = BUZZER.clear + BUZZER.height;
			const y = [top, top + 0.15] as const;
			return [
				...sounder(BUZZER),
				// The plus beside its leg.
				block([-5.2, -3.6], [-0.2, 0.2], y, BOARD_COLOURS.mark),
				block([-4.6, -4.2], [-0.8, 0.8], y, BOARD_COLOURS.mark)
			];
		}
		case 'tmb12a05': {
			const top = ACTIVE_BUZZER.clear + ACTIVE_BUZZER.height;
			const y = [top, top + 0.15] as const;
			return [...sounder(ACTIVE_BUZZER), block([-4.9, -3.3], [-0.2, 0.2], y, BOARD_COLOURS.mark), block([-4.3, -3.9], [-0.8, 0.8], y, BOARD_COLOURS.mark)];
		}
		case 'tilt':
			return tiltPieces(state.tilted ?? false);
		case 'irreceiver': {
			const { width, back, face, clear, height, lens } = RECEIVER;
			const axis = clear + lens.axis;
			return [
				gloss(block([-width / 2, width / 2], [back, face], [clear, clear + height], BOARD_COLOURS.receiver, 0.2)),
				gloss({ ...raised(halfDisc(lens.radius), clear, axis, BOARD_COLOURS.receiverLens), at: { position: [0, clear * MM, face * MM] } }),
				{ shape: 'sphere', geometry: { radius: lens.radius * MM, dome: true }, at: { position: [0, axis * MM, face * MM] }, material: 'gloss', colour: BOARD_COLOURS.receiverLens }
			];
		}
		case 'dip4':
		case 'dip8': {
			const positions = dipPositions(kind);
			const { width, height, clear, base, slot } = DIP_SWITCH;
			const [x, z, top] = [dipLength(positions) / 2, width / 2, clear + height];
			const holes = Array.from({ length: positions }, (_, i) => {
				const at = dipAt(positions, i).x;
				return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: (at + (i * slot.width) / 2) * MM, y: ((j * slot.length) / 2) * MM }));
			});
			const cover = raised([{ x: -x, y: -z }, { x, y: -z }, { x, y: z }, { x: -x, y: z }], top - 0.6, top, BOARD_COLOURS.cover);
			return [
				block([-x, x], [-z, z], [clear, base], BOARD_COLOURS.chip),
				block([-x, x], [-z, z], [base, top - 0.6], BOARD_COLOURS.cover),
				// The black of the case is seen through the slots in its cover.
				block([-x + 0.3, x - 0.3], [-slot.length / 2 - 0.2, slot.length / 2 + 0.2], [top - 0.7, top - 0.55], INKS.black),
				cover.shape === 'extrude' ? { ...cover, geometry: { ...cover.geometry, holes } } : cover,
				...dipSliders(positions, state.on),
				...holes.flatMap((_, i) => word(String(i + 1), 1.5, [dipAt(positions, i).x, top, 3.3])),
				...word('ON', 1.5, [dipAt(positions, 0).x + 0.4, top, -3.3])
			];
		}
		case 'lamp': {
			const { radius, clear, height } = LAMP;
			const straight = height - radius - 1.6;
			const glass = { material: 'lens', colour: BOARD_COLOURS.glassLens, role: 'lens', clear: true } as const;
			const wire = (path: Array<[number, number, number]>, thick: number): Piece => metal(tube(path, thick, BOARD_COLOURS.filament));
			const hot = clear + 7.5;
			return [
				round([[radius - 0.5, clear], [radius, clear + 0.4], [radius, clear + 1.6], [0, clear + 1.6]], BOARD_COLOURS.mark),
				wire([[-1.27, clear + 1.5, 0], [-1.6, hot, 0]], 0.18),
				wire([[1.27, clear + 1.5, 0], [1.6, hot, 0]], 0.18),
				wire([-1.6, -0.8, -0.4, 0, 0.4, 0.8, 1.6].map((x, i) => [x, hot + (i === 0 || i === 6 ? 0 : i % 2 ? 0.7 : 0.2), 0]), 0.12),
				{ shape: 'cylinder', geometry: { radius: radius * MM, height: straight * MM, sides: 24, open: true }, at: { position: [0, (clear + 1.6 + straight / 2) * MM, 0] }, ...glass },
				{ shape: 'sphere', geometry: { radius: radius * MM, dome: true }, at: { position: [0, (clear + 1.6 + straight) * MM, 0] }, ...glass }
			];
		}
		case 'fuse': {
			const { length, width, height, base, wall, clip, glass } = FUSE;
			const inner = glass.length / 2 - glass.cap;
			const lying = turnTo([1, 0, 0]);
			const sides = [-1, 1] as const;
			const between = (side: number, from: number, to: number) => (side < 0 ? ([-to, -from] as const) : ([from, to] as const));
			return [
				block([-length / 2, length / 2], [-width / 2, width / 2], [0.1, base], BOARD_COLOURS.chip, 0.3),
				...sides.flatMap((end) =>
					sides.flatMap((side) => [
						block(between(end, clip.from - 0.6, length / 2), between(side, width / 2 - wall, width / 2), [base - 0.3, height], BOARD_COLOURS.chip, 0.2),
						metal(block(between(end, clip.from, clip.to), between(side, glass.radius + 0.12, glass.radius + 0.5), [base - 0.2, glass.axis + 1.8], INKS.tin))
					])
				),
				...sides.map((end): Piece => metal({
					...round([[0, -glass.cap / 2], [glass.radius + 0.1, -glass.cap / 2], [glass.radius + 0.1, glass.cap / 2], [0, glass.cap / 2]], INKS.steel, undefined, 20),
					at: { position: [end * (inner + glass.cap / 2) * MM, glass.axis * MM, 0], quaternion: lying }
				})),
				// Its element: the middle of it goes when it blows, and the ends stay.
				...sides.map((end) => metal(tube([[end * inner, glass.axis, 0], [end * 2, glass.axis, 0], [end * 1.6, glass.axis - 0.3, 0]], 0.14, BOARD_COLOURS.filament))),
				{ ...metal(tubeAsRod(4, 0.14, BOARD_COLOURS.filament, [0, glass.axis, 0])), role: 'cap', travel: [0, -(glass.axis - base / 2) * MM, 0] },
				{
					shape: 'cylinder',
					geometry: { radius: glass.radius * MM, height: 2 * inner * MM, sides: 20, open: true },
					at: { position: [0, glass.axis * MM, 0], quaternion: lying },
					material: 'lens',
					colour: BOARD_COLOURS.glassLens,
					role: 'lens',
					clear: true
				}
			];
		}
		case 'varcap': {
			const { radius, off, clear, body, stack, plate, height, shaft, head, slot } = FILM;
			const at = { x: 0, y: off };
			const turn = filmTurn(instance.params.position);
			/** What turns with the shaft: made about it, and set on the axis. */
			const about = (piece: Piece): Piece => ({ ...moved(turned(piece, turn), [0, 0, off * MM]), role: 'shaft' });
			return [
				gloss(round([[radius - 0.2, clear], [radius, clear + 0.2], [radius, body - 0.3], [radius - 0.3, body], [0, body]], BOARD_COLOURS.film, at)),
				gloss(round([[plate + 0.4, body], [plate + 0.4, stack - 0.5], [0, stack - 0.5]], BOARD_COLOURS.stator, at)),
				about(metal(raised(halfDisc(plate), stack - 0.5, stack, INKS.steel))),
				{ ...metal(round([[shaft, stack - 0.1], [shaft, height - 2], [head, height - 2], [head, height - 0.15], [head - 0.15, height], [0, height]], BOARD_COLOURS.brass, at, 20)), role: 'shaft' },
				about(block([-slot.width / 2, slot.width / 2], [-head, head], [height - slot.depth, height + 0.03], INKS.black))
			];
		}
		case 'regulator': {
			const { width, front, back, tab, clear, plastic, hole } = TO220;
			const top = clear + TO220.height;
			const half = width / 2;
			const { name, legs: print } = to220Print(instance);
			const eye = Array.from({ length: 16 }, (_, i) => ({ x: hole * MM * Math.cos((i * Math.PI) / 8), y: (hole * Math.sin((i * Math.PI) / 8) - (top - 2.8)) * MM }));
			return [
				gloss({
					shape: 'extrude',
					geometry: { outline: [[-half, clear], [half, clear], [half, top], [-half, top]].map(([x, y]) => ({ x: x * MM, y: -y * MM })), depth: tab * MM, holes: [eye] },
					at: { position: [0, 0, back * MM], quaternion: upright(0, 1) },
					material: 'metal',
					colour: INKS.steel
				}),
				block([-half, half], [back + tab - 0.05, front], [clear, clear + plastic], BOARD_COLOURS.chip, 0.35),
				...word(name, 2.3, [0, clear + 5.6, front], { x: 0, y: 1 }, width - 0.5),
				// Its pins, over the legs: which is which is not the same from one number to the next.
				...print.flatMap((text, i) => word(text, 1.1, [(i - 1) * 2.54, clear + 1.3, front], { x: 0, y: 1 }))
			];
		}
		case 'sot223': {
			const { board, strip, body, lead, tab } = SOT223;
			const { name, volts, legs: print } = to220Print(instance);
			const front = { x: 0, y: 1 };
			// What lies on the board's face: from it, so far out.
			const on = (x: number, wide: number, y: readonly [number, number], out: number, colour: string) =>
				metal(block([x - wide / 2, x + wide / 2], [board.face - 0.05, board.face + out], y, colour));
			const row = [-1, 0, 1];
			return [
				block([-strip, strip], [-1.27, 1.27], [0, 2.5], BOARD_COLOURS.header, 0.3),
				block([-board.width / 2, board.width / 2], [board.back, board.face], [2.5, board.height], BOARD_COLOURS.carrier),
				...row.map((i) => on(i * 2.54, 1.6, [2.6, SOT223.pin + 0.3], 0.08, INKS.gold)),
				...row.map((i) => on(i * lead.apart, lead.wide, [lead.foot, body.from + 0.6], 0.3, INKS.tin)),
				on(0, tab.wide, [body.to - 0.6, tab.to], 0.3, INKS.tin),
				block([-body.width / 2, body.width / 2], [board.face + 0.05, body.front], [body.from, body.to], BOARD_COLOURS.chip, 0.25),
				...word(name, 1.2, [0, body.to - 1.15, body.front], front, body.width - 0.3),
				...word(volts ?? '', 1.2, [0, body.from + 1.05, body.front], front),
				...print.flatMap((text, i) => word(text, 1, [(i - 1) * 2.54, SOT223.pin + 0.95, board.face], front))
			];
		}
		case 'transformer': {
			const { iron, bobbin, coil, clear } = EI14;
			const rim = clear + bobbin.rim;
			return [
				block([-bobbin.length / 2, bobbin.length / 2], [-bobbin.depth / 2, bobbin.depth / 2], [clear, rim], BOARD_COLOURS.chip, 0.2),
				gloss(block([-coil.length / 2, coil.length / 2], [-coil.depth / 2, coil.depth / 2], [rim - 0.2, clear + coil.height], BOARD_COLOURS.tape, 0.8)),
				gloss(block([-iron.length / 2, iron.length / 2], [-iron.depth / 2, iron.depth / 2], [clear, clear + iron.height], BOARD_COLOURS.iron, 0.2)),
				...EI14_DOTS.map((dot) => round([[0.45, rim + 0.05], [0, rim + 0.05]], BOARD_COLOURS.silk, dot, 12)),
				...EI14_NAMES.flatMap(({ text, at }) => word(text, 1.9, [at.x, rim, at.y]))
			];
		}
	}
	return [];
}

/** A round wire through points of the frame, in millimetres: straight pieces, for one inside a glass. */
function tube(path: ReadonlyArray<readonly [number, number, number]>, thick: number, colour: string): Piece {
	return {
		shape: 'tube',
		geometry: { path: path.map(([x, y, z]): Vec3 => [x * MM, y * MM, z * MM]), radius: thick * MM, sides: 5 },
		at: { position: [0, 0, 0] },
		material: 'metal',
		colour
	};
}

/** A straight wire along x: one that can be moved. */
const tubeAsRod = (length: number, thick: number, colour: string, at: Vec3): Piece => ({
	shape: 'cylinder',
	geometry: { radius: thick * MM, height: length * MM, sides: 6, open: true },
	at: { position: [at[0] * MM, at[1] * MM, at[2] * MM], quaternion: turnTo([1, 0, 0]) },
	material: 'metal',
	colour
});

/** Where each leg goes into its case, across the frame, and how high, in millimetres. */
function entries(kind: string, count: number): { at: Vec2[]; high: number } {
	const pair = (apart: number, high: number) => ({ at: [-apart / 2, apart / 2].map((x) => ({ x, y: 0 })), high });
	const can = radialOf(kind);
	if (can) return pair(can.legs, can.clear);
	switch (kind) {
		case 'inductor':
			return pair(DRUM.legs, DRUM.clear);
		case 'ldr':
			return pair(LDR.legs, LDR.clear);
		case 'thermistor':
			return pair(NTC.legs, NTC.clear + 0.5);
		case 'crystal':
			return pair(CAN.legs, CAN.clear);
		case 'lamp':
			return pair(2 * LAMP.legs, LAMP.clear);
		case 'buzzer':
			return pair(5.08, BUZZER.clear);
		case 'tmb12a05':
			return pair(ACTIVE_BUZZER.legs, ACTIVE_BUZZER.clear);
		case 'tilt':
			return pair(TILT.legs, TILT.clear);
		case 'wob':
			return { at: [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => ({ x: (x * WOB.legs) / 2, y: (y * WOB.legs) / 2 })), high: WOB.clear };
		case 'kbpm':
			return { at: [0, 1, 2, 3].map((i) => ({ x: kbpmMark(i), y: 0 })), high: KBPM.clear };
		case 'varcap':
			return { at: [{ x: -2.54, y: 0 }, { x: 2.54, y: 0 }, { x: 0, y: FILM.off + FILM.radius - 0.8 }], high: FILM.clear + 0.6 };
		default:
			return { at: Array.from({ length: count }, (_, i) => ({ x: (i - (count - 1) / 2) * 2.54, y: 0 })), high: SLIDE.clear };
	}
}

/** Legs stamped out of sheet: flat, wide by the case and thin from a shoulder down. In the frame. */
function stamped(kind: string, plugged: (i: number) => boolean): Piece[] | null {
	// Out of the hole it is in, one in the air is seen to its tip.
	const foot = (i: number) => (plugged(i) ? 0 : -1);
	const strap = (x: number, z: number, wide: number, thick: number, from: number, to: number) => metal(block([x - wide / 2, x + wide / 2], [z - thick / 2, z + thick / 2], [from, to], INKS.tin));
	const positions = dipPositions(kind);
	if (positions) {
		return Array.from({ length: 2 * positions }, (_, i) => {
			// Numbered as a chip is: along the near side, and back along the far one.
			const near = i < positions;
			return strap(dipAt(positions, near ? i : 2 * positions - 1 - i).x, ((near ? 1 : -1) * DIP_SWITCH.rows) / 2, 0.6, 0.3, foot(i), DIP_SWITCH.clear + 0.3);
		});
	}
	switch (kind) {
		case 'irreceiver':
			return [-1, 0, 1].map((i) => strap(i * 2.54, 0, 0.6, 0.45, foot(i + 1), RECEIVER.clear + 0.3));
		case 'regulator':
			return [-1, 0, 1].flatMap((i) => [strap(i * 2.54, 0, 1.3, 0.5, 1.8, TO220.clear + 0.3), strap(i * 2.54, 0, 0.8, 0.5, foot(i + 1), 1.8)]);
		case 'sot223':
			return [-1, 0, 1].map((i) => strap(i * 2.54, 0, 0.64, 0.64, foot(i + 1), SOT223.pin));
		case 'transformer':
			return [0, 1, 2, 3, 4, 5].map((i) => strap(((i < 3 ? i : 5 - i) - 1) * 2.54, i < 3 ? 6.35 : -6.35, 0.6, 0.6, foot(i), EI14.clear + 0.2));
		case 'photodiode': {
			// Out of its two sides and down, the cathode's with a tab on it.
			const x = BPW34_CASE.along / 2;
			const y = [BPW34_CASE.clear + 0.6, BPW34_CASE.clear + 0.8] as const;
			return [-1, 1].flatMap((side, i) => [
				metal(block(side < 0 ? [-2.69, -x + 0.2] : [x - 0.2, 2.69], [-0.3 - 0.45 * i, 0.3 + 0.45 * i], y, INKS.tin)),
				strap(side * 2.54, 0, 0.3, 0.6, foot(i), y[1])
			]);
		}
		case 'fuse':
			return [-1, 1].map((side, i) => strap(side * 11.43, 0, 0.4, 1.4, foot(i), FUSE.base * 0.8));
	}
	return null;
}

/** A part in a case of its own on its legs, given in its footprint's order. Empty for a kind that has none. */
export function casePieces(instance: Instance, legs: readonly LegPoint[]): Piece[] {
	const cased = caseKind(instance);
	const own = caseOf(cased);
	if (!own || legs.length < 2) return [];
	const place = casePlace(cased, legs.map((l) => ({ x: l.at[0], y: l.at[2] })));
	const held = legs.filter((l) => l.plugged);
	const surface = Math.max(...(held.length > 0 ? held : legs).map((l) => l.at[1]));
	const set = (piece: Piece): Piece => {
		const by: Vec3 = [place.at.x, surface, place.at.y];
		if (piece.shape !== 'tube') return moved(turned(piece, place.angle), by);
		const path = piece.geometry.path.map(([x, y, z]): Vec3 => {
			const on = onCase(place, { x: x / MM, y: z / MM });
			return [on.x, surface + y, on.y];
		});
		return { ...piece, geometry: { ...piece.geometry, path } };
	};

	const wires = (): Piece[] => {
		const { at, high } = entries(cased, legs.length);
		return legs.map((l, i) => {
			const { x, y: z } = onCase(place, at[i]);
			const top = surface + high * MM + INTO;
			const [hx, hy, hz] = l.at;
			if (Math.hypot(x - hx, z - hz) < 0.3 * MM) return leg([l.at, [hx, top, hz]], !l.plugged);
			// Up out of its hole, then over to where it goes in.
			const knee = surface + Math.max(high * 0.45, 0.4) * MM;
			return leg([[hx, hy, hz], [hx, knee, hz], [x, Math.max(knee, surface + (high - 0.8) * MM), z], [x, top, z]], !l.plugged);
		});
	};
	const stamps = stamped(cased, (i) => legs[i].plugged)?.map(set);

	return [
		...(stamps ?? wires()),
		...modelled(instance).map(set),
		...own.outlines.map((outline): Piece => {
			const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
			const [x, y] = [Math.min(...xs), Math.min(...ys)];
			return set(shadow(x * MM, y * MM, (Math.max(...xs) - x) * MM, (Math.max(...ys) - y) * MM, 1.6 * MM));
		})
	];
}
