/**
 * The breadboard's tools: what a press, a drag and a key do on the board.
 *
 * One tool for everything but placing: a drag on a part's body moves it, on a
 * flexible part's leg end bends that leg, on a jumper's end moves that end,
 * and from a hole draws a jumper. During a run the same presses operate the
 * controls instead: a push button is held, a pot is turned. A second tool
 * drops a part picked from the palette, its legs snapped to the holes.
 *
 * As the schematic's tools do, they edit through the app and never touch the
 * DOM, so they can be driven with synthetic pointers. What they need of the
 * component, the table as it is laid out and a place to say a refusal, comes
 * in a source; without one they lay the table out from the app.
 */

import type { EditorPointer, EditorWheel, Painter, Tool, ToolContext } from '../canvas';
import { recentParts } from '../parts/recent.svelte';
import { app } from '../state.svelte';
import { dragTo, rangeOf, wheelTo } from '../ui/knob/knob';
import { currentTheme } from '../schematic/draw';
import { defaultParams, knobOf, nextName, type Instance, type Point, type Rotation } from '../schematic/model';
import { PITCH } from './board';
import { BOARD_COLOURS, HOLE_SIZE, JUMPER_INK, buttonAt, drawPart, markEnd, partBody, type BreadboardView } from './draw';
import {
	bendIndex,
	bentPlacement,
	dropLegs,
	endAt,
	jumperPath,
	latticePoint,
	movedPlacement,
	pickAt,
	sameEnd,
	type Drop,
	type Pick
} from './edit';
import { footprintOf } from './footprints';
import { createHoverTool, type Hovered } from './hover';
import { plugRefusal, type Breadboard, type LegEnd, type Placement } from './lower';
import { keptBreadboard } from './stored';
import { endPoint, holeAt, layTable, type Table } from './table';

export interface BoardSource {
	/** The table as it is drawn; laid out from the app when not given. */
	table?(): Table | null;
	/** The view the board is drawn with, for drawing what is being dragged. */
	view?(): BreadboardView | null;
	/** Say what the board refused, beside it. */
	say?(text: string): void;
	/** What is under the pointer, for the readout. */
	hover?(hovered: Hovered | null): void;
}

/** The board as the tools see it, or null with none shown. */
function current(source: BoardSource): { table: Table; breadboard: Breadboard } | null {
	const breadboard = app.breadboard;
	if (!breadboard || !app.onBoard) return null;
	const table = source.table ? source.table() : layTable(app.schematic, breadboard);
	return table ? { table, breadboard } : null;
}

const isTouch = (pointer: EditorPointer) => pointer.native?.pointerType === 'touch';

/** Screen pixels a press travels before it is a drag, as the editor counts them. */
const DRAG_PIXELS = 3;

/** The part with an id, and its placement. */
function placed(breadboard: Breadboard, id: string): { instance: Instance; placement: Placement } | null {
	const instance = app.schematic.instances.find((i) => i.id === id);
	const placement = breadboard.placements.find((p) => p.part === id);
	return instance && placement ? { instance, placement } : null;
}

/** Each end of `ends` that a hole would refuse, as the app would refuse it; `part` is the one being put there. */
function refusedEnds(breadboard: Breadboard, ends: readonly LegEnd[], part: string | null, jumper: string | null): Set<LegEnd> {
	const kept = keptBreadboard(app.schematic, breadboard);
	const others = {
		...kept,
		placements: kept.placements.filter((p) => p.part !== part),
		jumpers: kept.jumpers.filter((j) => j.id !== jumper)
	};
	const refused = new Set<LegEnd>();
	for (const end of ends) if ('on' in end && plugRefusal(app.schematic, others, end)) refused.add(end);
	return refused;
}

/** Strips lit for where ends would go, each in the accent, or the danger colour where it would be refused. */
function markEnds(painter: Painter, view: BreadboardView, ends: readonly LegEnd[], refused: ReadonlySet<LegEnd>): void {
	for (const end of ends) markEnd(painter, view, end, refused.has(end) ? view.theme.danger : view.theme.accent);
}

/** Holes drawn this many screen pixels apart in the inset. */
const INSET_PITCH = 14;
/** The inset's radius, and how far above the finger it sits, in screen pixels. */
const INSET_RADIUS = 46;
const INSET_RISE = 86;

/**
 * A magnified view of the holes under a finger, above it: a hole is too small
 * to see past the fingertip that is on it at most zooms.
 */
function drawInset(painter: Painter, table: Table, world: Point, screen: Point): void {
	const theme = currentTheme();
	const unit = painter.unit;
	const centre = painter.viewport.toWorld({ x: screen.x, y: screen.y - INSET_RISE });
	const radius = INSET_RADIUS * unit;
	const factor = (INSET_PITCH * unit) / PITCH;
	painter.circle(centre, radius, { color: BOARD_COLOURS.plastic }, { color: theme.accent, width: 1.5 });
	let nearest: { at: Point; d: number } | null = null;
	for (const at of table.holes.values()) {
		const d = Math.hypot(at.x - world.x, at.y - world.y);
		if (d * factor > radius - HOLE_SIZE * factor) continue;
		if (!nearest || d < nearest.d) nearest = { at, d };
		const side = HOLE_SIZE * factor;
		const x = centre.x + (at.x - world.x) * factor;
		const y = centre.y + (at.y - world.y) * factor;
		painter.rect({ x: x - side / 2, y: y - side / 2, w: side, h: side }, { color: BOARD_COLOURS.hole });
	}
	if (nearest && nearest.d <= PITCH / 2) {
		const side = HOLE_SIZE * factor * 1.8;
		const x = centre.x + (nearest.at.x - world.x) * factor;
		const y = centre.y + (nearest.at.y - world.y) * factor;
		painter.rect({ x: x - side / 2, y: y - side / 2, w: side, h: side }, undefined, { color: theme.accent, width: 2 });
	}
	painter.dot(centre, 2, { color: theme.accent });
}

/** A jumper being drawn or moved, as it will lie. */
function drawJumperPreview(painter: Painter, points: readonly Point[], colour: string): void {
	const scale = painter.viewport.scale;
	painter.polyline(points, { color: '#15181d', width: 6.5 * scale, alpha: 0.8 });
	painter.polyline(points, { color: colour, width: 4.5 * scale, alpha: 0.9 });
}

type Gesture =
	| { mode: 'idle' }
	| { mode: 'move'; part: string; from: Point; preview: Placement | null }
	| { mode: 'bend'; part: string; leg: string; preview: Placement | null }
	| { mode: 'rejumper'; jumper: string; end: 'from' | 'to'; preview: { from: LegEnd; to: LegEnd } | null }
	| { mode: 'bend-point'; jumper: string; index: number; at: Point | null }
	| { mode: 'jumper'; from: { on: string; hole: string }; to: Point | null }
	| { mode: 'turn'; part: string; key: string; from: number; y: number; min: number; max: number; first: boolean }
	| { mode: 'press' };

/** The board's own tool: see the top of this file. */
export function createBoardTool(source: BoardSource = {}): Tool {
	let gesture: Gesture = { mode: 'idle' };
	/** Where the pointer is, in the world and on screen, and whether it is a finger: for the inset. */
	let pointerAt: { world: Point; screen: Point; touch: boolean } | null = null;
	/** Where the press was on screen: a drag is a move past a few pixels from it, however slow. */
	let pressed: Point | null = null;
	/** The board the gesture started on: an undo in the middle of one replaces it, and the gesture is dropped. */
	let startedOn: Breadboard | null = null;
	const dragged = (pointer: EditorPointer) =>
		pointer.dragging ||
		(pressed !== null && Math.hypot(pointer.screen.x - pressed.x, pointer.screen.y - pressed.y) > DRAG_PIXELS);

	const hover = createHoverTool({
		board: () => {
			const board = current(source);
			const compiled = app.compiledBreadboard;
			return board && compiled ? { ...board, holeNet: compiled.holeNet } : null;
		},
		hover: (hovered) => source.hover?.(hovered)
	});

	const say = (text: string | null) => {
		if (text) source.say?.(text);
	};

	function pick(board: { table: Table; breadboard: Breadboard }, point: Point, ctx: ToolContext): Pick | null {
		const placements = new Map(board.breadboard.placements.map((p) => [p.part, p] as const));
		return pickAt(board.table, board.breadboard, app.schematic, point, ctx.tolerance, (instance) =>
			partBody(board.table, placements.get(instance.id), instance)
		);
	}

	/** The part with a knob whose body is under a point: during a run the knob is what is reached for, not a leg under it. */
	function knobAt(board: { table: Table; breadboard: Breadboard }, point: Point, ctx: ToolContext): Instance | null {
		const placements = new Map(board.breadboard.placements.map((p) => [p.part, p] as const));
		for (const instance of [...app.schematic.instances].reverse()) {
			if (!knobOf(instance)) continue;
			const body = partBody(board.table, placements.get(instance.id), instance);
			if (body?.hit(point, ctx.tolerance)) return instance;
		}
		return null;
	}

	function reset(ctx: ToolContext) {
		gesture = { mode: 'idle' };
		ctx.invalidate('overlay');
	}

	/** During a run a press operates: a push button is held, a pot is turned. */
	function operate(pointer: EditorPointer, ctx: ToolContext, board: { table: Table; breadboard: Breadboard }) {
		const button = buttonAt(board.table, board.breadboard, app.schematic, pointer.world);
		if (button) {
			app.pressButton(button);
			gesture = { mode: 'press' };
			return;
		}
		const part = knobAt(board, pointer.world, ctx);
		const knob = part && knobOf(part);
		if (!part || !knob) {
			// Anything else is picked to be read, as on the schematic: the Uno for its serial output.
			const under = pick(board, pointer.world, ctx);
			if (under?.kind === 'part' || under?.kind === 'leg') app.selection = [under.part];
			else if (under?.kind === 'jumper' || under?.kind === 'jumper-end' || under?.kind === 'bend') {
				app.selection = [under.jumper];
			} else app.selection = [];
			return;
		}
		app.selection = [part.id];
		gesture = {
			mode: 'turn',
			part: part.id,
			key: knob.key,
			from: Number(part.params[knob.key]),
			y: pointer.screen.y,
			min: knob.min ?? 0,
			max: knob.max ?? 1,
			first: true
		};
	}

	return {
		name: 'board',
		cursor: 'default',

		pointerDown(pointer, ctx) {
			const board = current(source);
			if (!board) return;
			pointerAt = { world: pointer.world, screen: pointer.screen, touch: isTouch(pointer) };
			pressed = pointer.screen;
			startedOn = board.breadboard;
			// The primary button or a finger; a right-click turns what it is on.
			if (pointer.button === 2) {
				const under = !app.locked && pick(board, pointer.world, ctx);
				if (under && under.kind === 'part') {
					app.selection = [under.part];
					app.rotateSelection();
				}
				return;
			}
			if (pointer.button !== 0) return;
			if (app.locked) return operate(pointer, ctx, board);

			// With the jumper tool in hand, a hole is where a jumper starts, whatever is beside it.
			const hole = app.tool.mode === 'wire' ? holeAt(board.table, board.breadboard, pointer.world) : null;
			const under: Pick | null = hole ? { kind: 'hole', end: hole } : pick(board, pointer.world, ctx);
			if (!under) {
				app.selection = [];
				return reset(ctx);
			}
			switch (under.kind) {
				case 'leg': {
					app.selection = [under.part];
					const part = placed(board.breadboard, under.part);
					const flexible = part && footprintOf(part.instance.kind)?.shape.kind === 'flexible';
					gesture = flexible
						? { mode: 'bend', part: under.part, leg: under.leg, preview: null }
						: { mode: 'move', part: under.part, from: pointer.world, preview: null };
					break;
				}
				case 'part':
					app.selection = [under.part];
					if (placed(board.breadboard, under.part)) {
						gesture = { mode: 'move', part: under.part, from: pointer.world, preview: null };
					}
					break;
				case 'jumper-end':
					app.selection = [under.jumper];
					gesture = { mode: 'rejumper', jumper: under.jumper, end: under.end, preview: null };
					break;
				case 'bend': {
					app.selection = [under.jumper];
					const jumper = board.breadboard.jumpers.find((j) => j.id === under.jumper)!;
					if (pointer.detail >= 2) {
						// A double-click on a bend takes it out.
						app.setJumperBends(jumper.id, (jumper.bends ?? []).filter((_, i) => i !== under.index));
						break;
					}
					gesture = { mode: 'bend-point', jumper: under.jumper, index: under.index, at: null };
					break;
				}
				case 'jumper': {
					app.selection = [under.jumper];
					const jumper = board.breadboard.jumpers.find((j) => j.id === under.jumper)!;
					const path = jumperPath(board.table, jumper);
					if (pointer.detail >= 2 && path) {
						// A double-click on the wire puts a bend in it there.
						const bends = [...(jumper.bends ?? [])];
						bends.splice(bendIndex(path, pointer.world), 0, latticePoint(board.breadboard, pointer.world));
						app.setJumperBends(jumper.id, bends);
					}
					break;
				}
				case 'hole':
					app.selection = [];
					gesture = { mode: 'jumper', from: under.end, to: null };
					break;
			}
			ctx.invalidate('overlay');
		},

		pointerMove(pointer, ctx) {
			hover.pointerMove?.(pointer, ctx);
			pointerAt = { world: pointer.world, screen: pointer.screen, touch: isTouch(pointer) };
			const board = current(source);
			if (!board || gesture.mode === 'idle' || gesture.mode === 'press') return;
			if (gesture.mode !== 'turn' && board.breadboard !== startedOn) return reset(ctx);
			if (gesture.mode === 'turn') {
				const range = rangeOf(gesture.min, gesture.max);
				const value = dragTo(gesture.from, pointer.screen.y - gesture.y, range, pointer.shift);
				const id = gesture.part;
				const now = app.schematic.instances.find((i) => i.id === id)?.params[gesture.key];
				// Only a change is a step: the first one is the one undo goes back to.
				if (now === value) return;
				if (app.turn(gesture.part, gesture.key, value, gesture.first) === null) gesture.first = false;
				return;
			}
			if (!dragged(pointer)) return;
			const { table, breadboard } = board;
			switch (gesture.mode) {
				case 'move': {
					const part = placed(breadboard, gesture.part);
					const by = {
						col: Math.round((pointer.world.x - gesture.from.x) / PITCH),
						row: Math.round((pointer.world.y - gesture.from.y) / PITCH)
					};
					const still = by.col === 0 && by.row === 0;
					gesture.preview = part && !still ? movedPlacement(table, breadboard, part.placement, by) : null;
					ctx.setCursor('grabbing');
					break;
				}
				case 'bend': {
					const part = placed(breadboard, gesture.part);
					gesture.preview =
						part && bentPlacement(table, breadboard, part.placement, part.instance, gesture.leg, pointer.world);
					break;
				}
				case 'rejumper': {
					const id = gesture.jumper;
					const jumper = breadboard.jumpers.find((j) => j.id === id);
					if (!jumper) break;
					const end = endAt(table, breadboard, pointer.world);
					gesture.preview = { from: jumper.from, to: jumper.to, [gesture.end]: end };
					break;
				}
				case 'bend-point':
					gesture.at = latticePoint(breadboard, pointer.world);
					break;
				case 'jumper':
					gesture.to = pointer.world;
					break;
			}
			ctx.invalidate('overlay');
		},

		pointerUp(pointer, ctx) {
			const done = gesture;
			const moved = dragged(pointer);
			gesture = { mode: 'idle' };
			pressed = null;
			ctx.invalidate('overlay');
			const board = current(source);
			if (done.mode === 'press') return app.releaseButton();
			// A cancelled pointer drops nothing, and nothing is dropped on a board an undo has replaced.
			if (!board || pointer.native?.type === 'pointercancel' || board.breadboard !== startedOn) return;
			switch (done.mode) {
				case 'move':
				case 'bend':
					if (done.preview) say(app.plug(done.preview));
					break;
				case 'rejumper':
					if (done.preview) say(app.moveJumper(done.jumper, done.preview.from, done.preview.to));
					break;
				case 'bend-point': {
					const jumper = board.breadboard.jumpers.find((j) => j.id === done.jumper);
					if (!jumper || !done.at) break;
					const bends = [...(jumper.bends ?? [])];
					bends[done.index] = done.at;
					app.setJumperBends(jumper.id, bends);
					break;
				}
				case 'jumper': {
					if (!moved) break;
					const to = holeAt(board.table, board.breadboard, pointer.world);
					if (!to) say('A jumper ends in a hole.');
					else if (to.on !== done.from.on || to.hole !== done.from.hole) say(app.addJumper(done.from, to));
					break;
				}
			}
		},

		cancel(ctx) {
			if (gesture.mode === 'press') app.releaseButton();
			reset(ctx);
		},

		pointerLeave(ctx) {
			hover.pointerLeave?.(ctx);
			pointerAt = null;
		},

		deactivate(ctx) {
			if (gesture.mode === 'press') app.releaseButton();
			hover.deactivate?.(ctx);
			pointerAt = null;
			reset(ctx);
		},

		keyDown(event, ctx) {
			if (event.key !== 'Escape' || gesture.mode === 'idle') return false;
			if (gesture.mode === 'press') app.releaseButton();
			reset(ctx);
			return true;
		},

		wheel(wheel: EditorWheel, ctx: ToolContext) {
			// A pot under the pointer during a run turns, a notch a step.
			if (!app.locked || wheel.ctrl || gesture.mode !== 'idle') return false;
			const board = current(source);
			const part = board && knobAt(board, wheel.world, ctx);
			const knob = part && knobOf(part);
			if (!part || !knob) return false;
			const value = wheelTo(Number(part.params[knob.key]), wheel.deltaY, rangeOf(knob.min, knob.max), wheel.shift);
			app.turn(part.id, knob.key, value, true);
			return true;
		},

		drawOverlay(painter) {
			const view = source.view?.();
			const board = current(source);
			if (!view || !board) return;
			const { breadboard, table } = board;
			let end: Point | null = null;
			switch (gesture.mode) {
				case 'move':
				case 'bend': {
					const part = placed(breadboard, gesture.part);
					if (!part || !gesture.preview) break;
					drawPart(painter, view, gesture.preview, part.instance);
					const ends = Object.values(gesture.preview.legs);
					markEnds(painter, view, ends, refusedEnds(breadboard, ends, gesture.part, null));
					if (gesture.mode === 'bend') end = endPoint(table, gesture.preview.legs[gesture.leg]);
					break;
				}
				case 'rejumper': {
					const id = gesture.jumper;
					const jumper = breadboard.jumpers.find((j) => j.id === id);
					const preview = gesture.preview;
					if (!jumper || !preview) break;
					const path = jumperPath(table, { ...jumper, ...preview });
					if (path) drawJumperPreview(painter, path, JUMPER_INK[jumper.colour]);
					const moved = preview[gesture.end];
					const refused = refusedEnds(breadboard, [moved], null, jumper.id);
					// Both ends in one hole is refused on release too.
					if (sameEnd(moved, preview[gesture.end === 'from' ? 'to' : 'from'])) refused.add(moved);
					markEnds(painter, view, [moved], refused);
					end = endPoint(table, moved);
					break;
				}
				case 'bend-point': {
					const id = gesture.jumper;
					const jumper = breadboard.jumpers.find((j) => j.id === id);
					if (!jumper || !gesture.at) break;
					const bends = [...(jumper.bends ?? [])];
					bends[gesture.index] = gesture.at;
					const path = jumperPath(table, { ...jumper, bends });
					if (path) drawJumperPreview(painter, path, JUMPER_INK[jumper.colour]);
					break;
				}
				case 'jumper': {
					const from = endPoint(table, gesture.from);
					if (!from || !gesture.to) break;
					const to = holeAt(table, breadboard, gesture.to);
					const tip = (to && endPoint(table, to)) ?? gesture.to;
					drawJumperPreview(painter, [from, tip], JUMPER_INK[app.jumperColour]);
					const ends: LegEnd[] = to ? [gesture.from, to] : [gesture.from];
					markEnds(painter, view, ends, refusedEnds(breadboard, ends, null, null));
					end = tip;
					break;
				}
			}
			if (end && pointerAt?.touch) drawInset(painter, table, end, pointerAt.screen);
		}
	};
}

/**
 * Drop a part picked from the palette. Its legs follow the pointer, snapped
 * to the holes, with the strip each one would join lit, so where it connects
 * is seen before it is dropped. `R` or the right button turns it first. An
 * Uno has no legs: it is put beside the board.
 */
export function createBoardPlaceTool(kind: string, source: BoardSource = {}): Tool {
	let at: Point | null = null;
	let touch = false;
	let rotation: Rotation = 0;
	let swapped = false;
	const rigid = footprintOf(kind)?.shape.kind === 'rigid';

	const turn = () => {
		if (rigid) rotation = ((rotation + 90) % 360) as Rotation;
		else swapped = !swapped;
	};

	const drop = (board: { table: Table; breadboard: Breadboard }, point: Point, fromCentre: boolean): Drop | null =>
		dropLegs(board.table, board.breadboard, kind, point, { rotation, swapped, fromCentre });

	return {
		name: `board-place:${kind}`,
		cursor: 'crosshair',

		deactivate(ctx) {
			at = null;
			ctx.invalidate('overlay');
		},

		pointerMove(pointer, ctx) {
			at = pointer.world;
			touch = isTouch(pointer);
			ctx.invalidate('overlay');
		},

		pointerDown(pointer, ctx) {
			if (pointer.button === 2) {
				turn();
				ctx.invalidate('overlay');
				return;
			}
			if (pointer.button !== 0) return;
			const board = current(source);
			if (!board) return;
			const legs = footprintOf(kind) ? drop(board, pointer.world, isTouch(pointer))?.legs : {};
			if (!legs) return;
			const refused = app.addToBoard(kind, legs, rigid ? rotation : 0);
			if (refused) {
				source.say?.(refused);
				return;
			}
			recentParts.remember(kind);
			// One part is what was asked for; Shift keeps it in the hand, as on the schematic.
			if (!pointer.shift) app.tool = { mode: 'select' };
			ctx.invalidate();
		},

		pointerLeave(ctx) {
			at = null;
			ctx.invalidate('overlay');
		},

		keyDown(event, ctx) {
			if (event.key === 'Escape') {
				app.tool = { mode: 'select' };
				return true;
			}
			if (event.key === 'r' || event.key === 'R') {
				turn();
				ctx.invalidate('overlay');
				return true;
			}
			return false;
		},

		drawOverlay(painter) {
			const view = source.view?.();
			const board = current(source);
			if (!view || !board || !at || !footprintOf(kind)) return;
			const dropped = drop(board, at, touch);
			if (!dropped) return;
			const ghost: Instance = {
				id: 'board/ghost',
				kind,
				name: nextName(app.schematic.instances, kind),
				x: 0,
				y: 0,
				rotation: 0,
				params: defaultParams(kind)
			};
			const placement: Placement = { part: ghost.id, legs: dropped.legs, rotation };
			// A battery's body sits beside the board, where the table lays it out.
			const table =
				kind === 'battery'
					? layTable(
							{ ...app.schematic, instances: [...app.schematic.instances, ghost] },
							{ ...board.breadboard, placements: [...board.breadboard.placements, placement] }
						)
					: view.table;
			drawPart(painter, { ...view, table }, placement, ghost);
			const ends = Object.values(dropped.legs);
			markEnds(painter, view, ends, refusedEnds(board.breadboard, ends, null, null));
		}
	};
}
