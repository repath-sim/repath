/**
 * What the bodies on a board leave room for: which holes they are over, and
 * whether one more fits where its legs would go.
 */

import { later } from '../i18n';
import type { Instance, Point, Schematic } from '../schematic/model';
import { holePoint, PITCH } from './board';
import { bodyOn, clash, clearance, covers, type Body } from './bodies';
import { footprintOf } from './footprints';
import { holeKey, type Breadboard, type LegEnd, type Placement } from './lower';

/** Where an end is on the table: its hole on a board, or its place in the air. Null in a socket or in no hole. */
export function placeOf(breadboard: Breadboard, end: LegEnd): Point | null {
	if (!('on' in end)) return end;
	const board = breadboard.boards.find((b) => b.id === end.on);
	return board ? holePoint(board, end.hole) : null;
}

/** The body of a part put there; null when it has none, or a leg of it is not on the table's boards. */
export function bodyAt(breadboard: Breadboard, part: Instance, placement: Placement): Body | null {
	const legs = footprintOf(part.kind)?.legs.map((leg) => {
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

/** A jumper's sleeve, 2.4 mm thick from 1 mm over its hole to 6 mm over it. */
const MM = PITCH / 2.54;
const SLEEVE = { radius: 1.2 * MM, top: 6 * MM, give: 1.2 * MM };

/**
 * How far to one side of its hole each jumper's sleeve stands, by `holeKey`:
 * a hole beside a body takes a pin but not the sleeve over it, which leans
 * away, and pushes the sleeve beside it if it must. Those that stand straight
 * are left out.
 */
export function sleeveLeans(schematic: Schematic, breadboard: Breadboard): Map<string, Point> {
	const plugs = breadboard.jumpers
		.flatMap((jumper) => [jumper.from, jumper.to])
		.flatMap((end) => {
			const hole = 'on' in end ? placeOf(breadboard, end) : null;
			return hole && 'on' in end ? [{ key: holeKey(end.on, end.hole), hole, x: 0, y: 0 }] : [];
		});
	const bodies = bodiesOn(schematic, breadboard).filter(({ body }) => body.from < SLEEVE.top);
	const push = (plug: (typeof plugs)[number], x: number, y: number) => {
		const lean = Math.hypot(plug.x + x, plug.y + y);
		const scale = Math.min(1, SLEEVE.give / (lean || 1));
		[plug.x, plug.y] = [(plug.x + x) * scale, (plug.y + y) * scale];
	};
	// A few times round: one that moved can come up against another.
	for (let round = 0; round < 3; round++) {
		for (const plug of plugs) {
			const at = () => ({ x: plug.hole.x + plug.x, y: plug.hole.y + plug.y });
			for (const { body } of bodies) {
				for (const outline of body.outlines) {
					const near = clearance(outline, at());
					if (near.by < SLEEVE.radius) push(plug, near.x * (SLEEVE.radius - near.by), near.y * (SLEEVE.radius - near.by));
				}
			}
			for (const other of plugs) {
				const [x, y] = [plug.hole.x + plug.x - other.hole.x - other.x, plug.hole.y + plug.y - other.hole.y - other.y];
				const apart = Math.hypot(x, y);
				// The one that has not moved gives way.
				const gives = Math.hypot(plug.x, plug.y) <= Math.hypot(other.x, other.y);
				if (other !== plug && gives && apart > 0 && apart < 2 * SLEEVE.radius) {
					push(plug, (x / apart) * (2 * SLEEVE.radius - apart), (y / apart) * (2 * SLEEVE.radius - apart));
				}
			}
		}
	}
	return new Map(plugs.filter((p) => Math.hypot(p.x, p.y) > 0.05 * MM).map(({ key, x, y }) => [key, { x, y }]));
}

/**
 * Why a part's body cannot be where `placement` puts it, among `others`, the
 * board without that part; or null when it can.
 */
export function roomRefusal(schematic: Schematic, others: Breadboard, part: Instance, placement: Placement): string | null {
	const body = bodyAt(others, part, placement);
	if (!body) return null;
	const used = [...others.placements.flatMap((p) => Object.values(p.legs)), ...others.jumpers.flatMap((j) => [j.from, j.to])];
	for (const end of used) {
		if (!('on' in end)) continue;
		const at = placeOf(others, end);
		if (at && covers(body, at)) return later('{part} would be over {hole}, which is in use.', { part: part.name, hole: end.hole });
	}
	const hit = bodiesOn(schematic, others).find((other) => clash(body, other.body));
	return hit ? later('{part} would hit {other}.', { part: part.name, other: hit.part.name }) : null;
}
