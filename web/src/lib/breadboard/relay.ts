/**
 * A part on the board that has other pins than it had: a gate with an input
 * more, a subcircuit imported again. Its carrier is another one, so it is
 * plugged in again as near as there is room, and what each pin was joined to
 * it stays joined to, by its name, with a jumper where it is not in the same
 * strip any more.
 */

import { later } from '../i18n';
import type { Instance, Point, Rotation, Schematic } from '../schematic/model';
import { HOLES, PITCH, STRIPS, holeAtOffset, holePoint, stripOf } from './board';
import { covers } from './bodies';
import { turnStep } from './edit';
import { NO_PIN, footprintFor, type Footprint, type LatticeStep } from './footprints';
import { holeKey, plugRefusal, type Breadboard, type Jumper, type LegEnd, type Placement } from './lower';
import { bodyAt, placeOf, roomRefusal } from './room';

type Plug = { on: string; hole: string };

/** How far a jumper counts, in pitches: a part goes this much further to save one. */
const JUMPER_COST = 6;

const HOLES_OF = new Map(STRIPS.map((strip) => [strip.name, strip.holes] as const));
const stripKeyOf = ({ on, hole }: Plug) => `${on}:${stripOf(hole)}`;

/** Whether a part is plugged in as this footprint goes: the same legs, and each where it is from the first. */
export function sitsAs(breadboard: Breadboard, { legs, rotation }: Placement, footprint: Footprint): boolean {
	const names = footprint.legs.map(({ name }) => name);
	if (names.length !== Object.keys(legs).length || !names.every((name) => name in legs)) return false;
	if (footprint.shape.kind !== 'rigid') return true;
	const steps = footprint.shape.at.map((step) => turnStep(step, rotation));
	const at = names.map((name) => placeOf(breadboard, legs[name]));
	const [first] = at;
	// A leg in the air has no place to compare.
	return at.every((p, i) => !p || !first || (Math.abs(p.x - first.x - (steps[i].col - steps[0].col) * PITCH) < 1 && Math.abs(p.y - first.y - (steps[i].row - steps[0].row) * PITCH) < 1));
}

/** Whether two footprints are the same pins, one each, with other legs on them: then a wire follows its pin. */
export function otherOrder(was: Footprint | undefined, now: Footprint): boolean {
	if (!was || was.legs.length !== now.legs.length) return false;
	const pins = (footprint: Footprint) => footprint.legs.map(({ pin }) => pin);
	const [before, after] = [pins(was), pins(now)];
	if (new Set(before).size !== before.length || before.includes(NO_PIN) || !before.every((pin) => after.includes(pin))) return false;
	return before.join() !== after.join();
}

/** The placement and the jumpers of the part `now` in place of what it was, or why there are none. */
export function relaid(
	schematic: Schematic,
	breadboard: Breadboard,
	now: Instance,
	freshId: () => string
): { placement: Placement; jumpers: Jumper[] } | string {
	const full = later('{part}: no room for its new pins. Move it first.', { part: now.name });
	const before = breadboard.placements.find((p) => p.part === now.id);
	const footprint = footprintFor(now);
	if (!before || footprint?.shape.kind !== 'rigid') return full;
	const others: Breadboard = { ...breadboard, placements: breadboard.placements.filter((p) => p !== before) };
	const instances = schematic.instances.map((i) => (i.id === now.id ? now : i));
	const circuit: Schematic = { ...schematic, instances };

	const used = new Set<string>();
	const busy = new Map<string, Jumper | null>();
	const occupy = (end: LegEnd, jumper: Jumper | null) => {
		if (!('on' in end)) return;
		used.add(holeKey(end.on, end.hole));
		busy.set(stripKeyOf(end), jumper ?? busy.get(stripKeyOf(end)) ?? null);
	};
	// A probe takes no hole: it is clipped on what goes in.
	const probes = new Set(schematic.instances.filter((i) => i.kind === 'probe').map((i) => i.id));
	for (const { part, legs } of others.placements) if (!probes.has(part)) for (const end of Object.values(legs)) occupy(end, null);
	for (const jumper of others.jumpers) for (const end of [jumper.from, jumper.to]) occupy(end, jumper);

	// With the same pins in another order a wire stays on its pin, and otherwise on its leg.
	const old = schematic.instances.find((i) => i.id === now.id);
	const then = old && footprintFor(old);
	const reordered = otherOrder(then, footprint);
	const keyOf = ({ name, pin }: Footprint['legs'][number]) => (reordered ? pin : name);
	/** Where each leg was, if it was joined to anything there. */
	const was = new Map<string, Plug>();
	for (const [leg, end] of Object.entries(before.legs)) {
		const key = reordered ? then!.legs.find(({ name }) => name === leg)?.pin : leg;
		if (key !== undefined && 'on' in end) was.set(key, end);
	}

	// Turned end for end where it stands, a part whose pins are reversed needs no jumper.
	const turns = reordered ? [before.rotation, ((before.rotation + 180) % 360) as Rotation] : [before.rotation];
	const stepsOf = new Map(turns.map((rotation) => [rotation, (footprint.shape as { at: readonly LatticeStep[] }).at.map((step) => turnStep(step, rotation))]));
	const start = Object.values(before.legs)
		.map((end) => placeOf(breadboard, end))
		.find((at) => at !== null);
	if (!start) return full;

	const places = breadboard.boards
		.flatMap((board) => HOLES.map((hole) => ({ board, at: holePoint(board, hole)! })))
		.map((place) => ({ ...place, away: Math.hypot(place.at.x - start.x, place.at.y - start.y) / PITCH }))
		.sort((a, b) => a.away - b.away);

	let best: { cost: number; placement: Placement; jumpers: Jumper[] } | null = null;
	const tries = places.flatMap((place) => turns.map((rotation) => ({ ...place, rotation })));
	for (const { board, at, away, rotation } of tries) {
		if (best && away >= best.cost) break;
		const steps = stepsOf.get(rotation)!;
		const legs: Record<string, LegEnd> = {};
		const strips = new Set<string>();
		const fits = footprint.legs.every((leg, i) => {
			const { name, pin } = leg;
			const hole = holeAtOffset({ x: at.x + steps[i].col * PITCH - board.x, y: at.y + steps[i].row * PITCH - board.y });
			if (!hole) return false;
			const end = { on: board.id, hole };
			const strip = stripKeyOf(end);
			// A strip of its own for each pin, with nothing in it but what that pin was joined to.
			const own = was.get(keyOf(leg));
			if (strips.has(strip) || used.has(holeKey(end.on, hole))) return false;
			if (pin !== NO_PIN && busy.has(strip) && !(own && stripKeyOf(own) === strip)) return false;
			strips.add(strip);
			legs[name] = end;
			return true;
		});
		if (!fits) continue;
		const placement: Placement = { part: now.id, legs, rotation };
		if (Object.values(legs).some((end) => plugRefusal(circuit, others, end as Plug)) || roomRefusal(circuit, others, now, placement)) continue;
		const jumpers = joined(placement);
		if (!jumpers) continue;
		const cost = away + JUMPER_COST * jumpers.length;
		if (!best || cost < best.cost) best = { cost, placement, jumpers };
	}
	return best ? { placement: best.placement, jumpers: best.jumpers.map((jumper) => ({ ...jumper, id: freshId() })) } : full;

	/** A jumper from each pin's new strip to the one it was in, if that joined it to something; null with no hole for one. */
	function joined(placement: Placement): Jumper[] | null {
		const body = bodyAt(others, now, placement);
		const taken = new Set([...used, ...Object.values(placement.legs).flatMap((end) => ('on' in end ? [holeKey(end.on, end.hole)] : []))]);
		const free = (end: Plug): Array<Plug & { at: Point }> =>
			(HOLES_OF.get(stripOf(end.hole)!) ?? []).flatMap((hole) => {
				const at = placeOf(others, { on: end.on, hole })!;
				const open = !taken.has(holeKey(end.on, hole)) && !(body && covers(body, at)) && !plugRefusal(circuit, others, { on: end.on, hole });
				return open ? [{ on: end.on, hole, at }] : [];
			});
		const jumpers: Jumper[] = [];
		for (const leg of footprint!.legs) {
			const { name, pin } = leg;
			const from = was.get(keyOf(leg));
			const to = placement.legs[name] as Plug;
			if (!from || pin === NO_PIN || stripKeyOf(from) === stripKeyOf(to) || !busy.has(stripKeyOf(from))) continue;
			const ends = free(from)
				.flatMap((a) => free(to).map((b) => ({ a, b, length: Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) })))
				.sort((p, q) => p.length - q.length)[0];
			if (!ends) return null;
			taken.add(holeKey(ends.a.on, ends.a.hole)).add(holeKey(ends.b.on, ends.b.hole));
			jumpers.push({
				id: '',
				from: { on: ends.a.on, hole: ends.a.hole },
				to: { on: ends.b.on, hole: ends.b.hole },
				colour: busy.get(stripKeyOf(from))?.colour ?? 'green'
			});
		}
		return jumpers;
	}
}
