/**
 * What the bodies on a board leave room for: which holes they are over, and
 * whether one more fits where its legs would go.
 */

import { later } from '../i18n';
import type { Instance, Point, Schematic } from '../schematic/model';
import { holePoint } from './board';
import { bodyOn, clash, covers, type Body } from './bodies';
import { footprintFor } from './footprints';
import type { Breadboard, LegEnd, Placement } from './lower';

/** Where an end is on the table: its hole on a board, or its place in the air. Null in a socket or in no hole. */
export function placeOf(breadboard: Breadboard, end: LegEnd): Point | null {
	if (!('on' in end)) return end;
	const board = breadboard.boards.find((b) => b.id === end.on);
	return board ? holePoint(board, end.hole) : null;
}

/** The body of a part put there; null when it has none, or a leg of it is not on the table's boards. */
export function bodyAt(breadboard: Breadboard, part: Instance, placement: Placement): Body | null {
	const legs = footprintFor(part)?.legs.map((leg) => {
		const end = placement.legs[leg.name];
		return end ? placeOf(breadboard, end) : null;
	});
	return legs && legs.every((leg) => leg !== null) ? bodyOn(part, legs) : null;
}

/** Every body on the boards, with whose it is. */
export function bodiesOn(schematic: Schematic, breadboard: Breadboard): Array<{ part: Instance; body: Body }> {
	const instances = new Map(schematic.instances.map((i) => [i.id, i] as const));
	return breadboard.placements.flatMap((placement) => {
		const part = instances.get(placement.part);
		const body = part && bodyAt(breadboard, part, placement);
		return part && body ? [{ part, body }] : [];
	});
}

/** The part whose body is over a hole, or null. A socket is under nothing. */
export function partOver(schematic: Schematic, breadboard: Breadboard, end: LegEnd): Instance | null {
	const at = 'on' in end ? placeOf(breadboard, end) : null;
	return (at && bodiesOn(schematic, breadboard).find(({ body }) => covers(body, at))?.part) || null;
}

/**
 * Why a part's body cannot be where `placement` puts it, among `others`, the
 * board without that part; or null when it can.
 */
export function roomRefusal(schematic: Schematic, others: Breadboard, part: Instance, placement: Placement): string | null {
	const body = bodyAt(others, part, placement);
	if (!body) return null;
	const probes = new Set(schematic.instances.filter((i) => i.kind === 'probe').map((i) => i.id));
	const plugged = others.placements.filter((p) => !probes.has(p.part));
	const used = [...plugged.flatMap((p) => Object.values(p.legs)), ...others.jumpers.flatMap((j) => [j.from, j.to])];
	for (const end of used) {
		if (!('on' in end)) continue;
		const at = placeOf(others, end);
		if (at && covers(body, at)) return later('{part} would be over {hole}, which is in use.', { part: part.name, hole: end.hole });
	}
	const hit = bodiesOn(schematic, others).find((other) => clash(body, other.body));
	return hit ? later('{part} would hit {other}.', { part: part.name, other: hit.part.name }) : null;
}
