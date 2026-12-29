/**
 * A breadboard as the 3D view draws it: every board, every part that holds
 * sockets, every placed part and every jumper as pieces, and the holes of
 * each holder.
 *
 * A pure function of the document and the table the flat view lays out, so a
 * hole is at the same table point in both views and a test reads the scene
 * without a GPU.
 */

import type { Rect } from '../../canvas/geometry';
import type { Instance, Schematic } from '../../schematic/model';
import { probeName } from '../flags';
import { footprintFor } from '../footprints';
import { holeKey, type Breadboard, type LegEnd } from '../lower';
import type { Point } from '../../schematic/model';
import { endPoint, type Table } from '../table';
import { boardHoles, boardPieces } from './models/board';
import { holderHoles, holderPieces } from './models/holder';
import { heightAt, jumperPieces, NO_RISE, wireFoot, wireSamples } from './models/jumper';
import { partPieces, probeFlag, type LegPoint } from './models/parts';
import { pieceTriangles, type HoleSet, type Piece, type SceneItem } from './pieces';
import { standPlates, standing, type Flagged } from './plates';
import { Obstacles, leansOn, obstaclesOf, overBodies, remembered, routeWires, type Route, type Wire } from './route';
import { MM, endScenePoint, inJack, surfaceHeight, wireEndPoint, type Vec3 } from './space';
import { tipOf } from './tips';

export interface BoardScene {
	items: SceneItem[];
	holes: HoleSet[];
	/** What it all stands on: a flat face, lit in its middle and gone at its edge. Null with nothing on it. */
	table: Piece | null;
	/** What a fit takes in: the table's bounds. */
	bounds: Rect | null;
	/** Places along the jumpers, at their height. */
	tops: readonly Vec3[];
	/** The jumpers that are drawn, between where their sleeves stand, and the way each goes. */
	wires: readonly Wire[];
	routes: ReadonlyMap<string, Route>;
	/** All that stands on the table, for a wire held over it. */
	obstacles: Obstacles;
}

export interface BoardSceneSource {
	schematic: Schematic;
	breadboard: Breadboard;
	table: Table;
}

/** A part's bare leg, or a length of one: a thin round piece of metal. A battery's leads are in their plastic. */
const isLeg = (piece: Piece) => piece.material === 'metal' && (piece.shape === 'tube' || (piece.shape === 'cylinder' && piece.geometry.radius < 0.4 * MM));

/** How far the light on the table reaches past what is on it. */
const TABLE_MARGIN = 160 * MM;

function tablePiece(bounds: Rect): Piece {
	const size = Math.max(bounds.w, bounds.h * 1.25) + 2 * TABLE_MARGIN;
	return {
		shape: 'quad',
		geometry: { width: size, depth: size },
		at: { position: [bounds.x + bounds.w / 2, 0, bounds.y + bounds.h / 2] },
		material: 'table',
		colour: '#2b323d'
	};
}

export function boardScene({ schematic, breadboard, table }: BoardSceneSource): BoardScene {
	const items: SceneItem[] = [];
	const holes: HoleSet[] = [];
	const instances = new Map(schematic.instances.map((i) => [i.id, i] as const));
	const ground = (x: number, z: number) => surfaceHeight(breadboard, { x, y: z });

	for (const board of breadboard.boards) {
		items.push({ id: board.id, kind: 'board', pieces: boardPieces(board) });
		holes.push(boardHoles(board));
	}
	for (const [id, at] of table.holders) {
		const instance = instances.get(id);
		if (!instance) continue;
		items.push({ id, kind: 'holder', at, pieces: holderPieces(instance, at) });
		holes.push(holderHoles(instance, at));
	}
	// The holes on the boards with a jumper in them.
	const plugs = breadboard.jumpers
		.flatMap((jumper) => [jumper.from, jumper.to])
		.flatMap((end) => ('on' in end && breadboard.boards.some((b) => b.id === end.on) ? (endPoint(table, end) ?? []) : []));
	const { cases, sleeves } = leansOn(schematic, breadboard);
	const probes: Array<Flagged & { instance: Instance; part: SceneItem }> = [];
	const parts: SceneItem[] = [];
	for (const placement of breadboard.placements) {
		const instance = instances.get(placement.part);
		const footprint = instance && footprintFor(instance);
		if (!instance || !footprint) continue;
		const legs: LegPoint[] = [];
		for (const leg of footprint.legs) {
			const end = placement.legs[leg.name];
			const at = end && endScenePoint(table, breadboard, end);
			if (at) legs.push({ name: leg.name, at, plugged: 'on' in end });
		}
		// A leg in a hole that is not on the table: the part is not drawn, as on the flat board.
		if (legs.length !== footprint.legs.length) continue;
		const pieces = partPieces(instance, legs, { body: table.batteries.get(instance.id), ground, plugs, lean: cases.get(instance.id) });
		if (pieces.length === 0) continue;
		const part: SceneItem = { id: instance.id, kind: 'part', pieces };
		parts.push(part);
		if (instance.kind === 'probe') probes.push({ id: instance.id, name: probeName(instance), at: legs[0].at, instance, part });
	}

	// A bare leg goes over the bodies of the other parts it crosses.
	const bodies = new Obstacles();
	for (const part of parts) bodies.add(obstaclesOf(part.id, part.pieces.filter((piece) => !isLeg(piece))));
	const solids = items.flatMap((item) => (item.kind === 'holder' ? obstaclesOf(item.id, item.pieces) : []));
	for (const part of parts) {
		// Only a leg that is bent to where it goes: those of a part of one shape come down beside their own holes.
		if (footprintFor(instances.get(part.id)!)!.shape.kind === 'flexible') {
			part.pieces = part.pieces.map((piece) =>
				piece.shape === 'tube' && isLeg(piece) ? { ...piece, geometry: { ...piece.geometry, path: overBodies(piece.geometry.path, piece.geometry.radius, bodies, part.id) } } : piece
			);
		}
		solids.push(...obstaclesOf(part.id, part.pieces));
	}

	// Then the jumpers, over all that and over one another, and the flags of the probes clear of them all.
	const lean = (end: LegEnd) => ('on' in end ? sleeves.get(holeKey(end.on, end.hole)) : undefined);
	const beside = (at: Vec3, by: Point = { x: 0, y: 0 }): Vec3 => [at[0] + by.x, at[1], at[2] + by.y];
	const tip = (end: LegEnd, at: Vec3, far: Vec3) => tipOf(table, instances, end, at, far);
	const jumpers = breadboard.jumpers.flatMap((jumper) => {
		const from = wireEndPoint(table, breadboard, jumper.from);
		const to = wireEndPoint(table, breadboard, jumper.to);
		if (!from || !to) return [];
		return [{ jumper, from, to, leans: { from: lean(jumper.from), to: lean(jumper.to) }, tips: { from: tip(jumper.from, from, to), to: tip(jumper.to, to, from) } }];
	});
	const wires = jumpers.map(({ jumper, from, to, leans, tips }) => ({
		id: jumper.id,
		from: wireFoot(beside(from, leans.from), tips.from),
		to: wireFoot(beside(to, leans.to), tips.to),
		bends: jumper.bends ?? [],
		tips
	}));
	const flags = probes.map(({ id, name, at }) => ({ id, name, at }));
	const { routes, plates, obstacles } = remembered(wires, solids, flags, () => {
		const obstacles = new Obstacles();
		obstacles.add(solids.map((solid) => ({ ...solid })));
		const routes = routeWires(wires, obstacles);
		const plates = standPlates(flags, obstacles);
		return { wires, routes, plates, obstacles };
	});
	for (const { id, at, instance, part } of probes) part.pieces.push(...probeFlag(instance, at, plates.get(id)!));
	for (const { jumper, from, to, leans, tips } of jumpers) {
		items.push({ id: jumper.id, kind: 'jumper', pieces: jumperPieces(jumper, from, to, { leans, tips, jacks: { from: inJack(table, jumper.from), to: inJack(table, jumper.to) }, ...routes.get(jumper.id) }) });
	}
	items.push(...parts);
	// The top of each arch and of each flag, for a fit to take in: they stand well over any part.
	const tops = wires.flatMap((wire) => {
		const rise = routes.get(wire.id)?.rise ?? NO_RISE;
		const samples = wireSamples(wire.from, wire.to, routes.get(wire.id)?.bends ?? wire.bends, Infinity);
		return samples.map(({ x, z, t }): Vec3 => [x, heightAt(wire.from, wire.to, rise, t), z]);
	});
	for (const { id, name, at } of flags) {
		const { face, place } = standing(name, at, plates.get(id)!);
		tops.push(place(face.x, face.y), place(face.x + face.w, face.y));
	}
	return { items, holes, table: table.bounds && tablePiece(table.bounds), bounds: table.bounds, tops, wires, routes, obstacles };
}

/** How many triangles the scene is drawn with: its pieces, the table, and two for each hole. */
export function sceneTriangles(scene: BoardScene): number {
	let count = scene.table ? pieceTriangles(scene.table) : 0;
	for (const item of scene.items) for (const piece of item.pieces) count += pieceTriangles(piece);
	for (const set of scene.holes) count += 2 * set.points.length;
	return count;
}
