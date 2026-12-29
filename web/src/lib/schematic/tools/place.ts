/**
 * Dropping components.
 *
 * The ghost under the cursor is the real symbol, not a box, so you can see
 * which way round a transistor is going before you commit. `R` turns it, and
 * the rotation carries over to the next one you place — laying out a row of
 * vertical resistors should not mean rotating each one afterwards. A net label
 * over a pin points away from its part by itself, until it is turned by hand.
 */

import { snapPoint, type Painter, type Tool, type ToolContext, type Vec2 } from '$lib/canvas';
import { recentParts } from '$lib/parts/recent.svelte';
import { app } from '$lib/state.svelte';
import { currentTheme, symbolPaths } from '../draw';
import { definitionFor, definitionOf, entryKey, labelAcross, MARKERS, narrowLabels, newParams, pinOutward, pinPosition, rotatePoint, type Instance, type Rotation } from '../model';

/**
 * Orientation carried between placements.
 *
 * Deliberately a plain module variable rather than reactive state: the tool is
 * constructed inside a reactive effect, and reading a rune there would make
 * rotating the ghost rebuild the tool — throwing away the very state being
 * rotated. Nothing in the UI needs to observe this, so nothing should.
 */
let stickyRotation: Rotation = 0;

/** The turn of a label that points this way. */
const POINTING = (x: number, y: number): Rotation => (x > 0 ? 0 : y > 0 ? 90 : x < 0 ? 180 : 270);

/** The turn of a label on a pin here, away from the pin's part; null with no pin, or with pins that point different ways. */
export function labelTurnAt(instances: readonly Instance[], at: Vec2): Rotation | null {
	const ways = new Set<Rotation>();
	for (const part of instances) {
		if (MARKERS.has(part.kind) || part.kind === 'ground' || part.kind === 'supply') continue;
		for (const pin of definitionFor(part).pins) {
			const p = pinPosition(part, pin);
			if (Math.abs(p.x - at.x) > 0.5 || Math.abs(p.y - at.y) > 0.5) continue;
			const out = pinOutward(part, pin);
			ways.add(POINTING(out.x, out.y));
		}
	}
	return ways.size === 1 ? [...ways][0] : null;
}

export function createPlaceTool(kind: string, part?: string): Tool {
	let at: Vec2 | null = null;
	let rotation: Rotation = stickyRotation;
	/** Turned by hand since it was picked up: it stays as it was turned. */
	let turned = false;
	const turn = () => {
		// On from what is on screen, which over a pin is not the turn carried over.
		rotation = ((shown() + 90) % 360) as Rotation;
		stickyRotation = rotation;
		turned = true;
	};
	/** The turn it would land with. */
	const shown = (): Rotation => (kind === 'label' && !turned && at ? (labelTurnAt(app.schematic.instances, at) ?? rotation) : rotation);

	return {
		name: `place:${entryKey({ kind, part })}`,
		cursor: 'crosshair',

		activate() {
			rotation = stickyRotation;
			turned = false;
		},

		deactivate(ctx) {
			at = null;
			ctx.invalidate('overlay');
		},

		pointerMove(pointer, ctx) {
			at = snapPoint(pointer.world, ctx.gridSize);
			ctx.invalidate('overlay');
		},

		pointerDown(pointer, ctx) {
			// The right button turns the part before it is dropped, as R does.
			if (pointer.button === 2) {
				turn();
				ctx.invalidate('overlay');
				return;
			}
			if (pointer.button !== 0) return;
			const where = snapPoint(pointer.world, ctx.gridSize);
			at = where;
			app.place(kind, where.x, where.y, shown(), part);
			recentParts.remember(entryKey({ kind, part }));
			// Back to the cursor, because one part is what was asked for. Staying
			// armed meant dismissing the tool after every single component, which is
			// a keystroke paid on the common case to save one on the rare one — and
			// the part that was just dropped is now selected and ready to be wired.
			// Shift keeps it loaded, for laying out a row of the same thing.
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

		drawOverlay(painter: Painter) {
			if (!at) return;
			const theme = currentTheme();
			const rotation = shown();
			const params = part === undefined ? {} : newParams(kind, part);
			// With its tag as it lands, which is of the labels beside it too.
			const ghost: Instance = { id: 'ghost', kind, name: '', x: at.x, y: at.y, rotation, params };
			const across = kind === 'label' && labelAcross(ghost, narrowLabels([...app.schematic.instances, ghost]));
			// A zener or a Schottky is drawn as one, in the hand as on the drawing.
			const paths = symbolPaths(kind, across ? { ...params, across } : params, rotation);

			painter.transformed(at, rotation, () => {
				painter.strokePath(paths.stroke, { color: theme.accent, width: 2, alpha: 0.75 });
				if (paths.hasFill) painter.fillPath(paths.fill, { color: theme.accent, alpha: 0.75 });
			});

			// Show where the pins will land, so it is obvious what will connect.
			for (const pin of definitionOf(kind).pins) {
				const offset = rotatePoint(pin.x, pin.y, rotation);
				painter.dot({ x: at.x + offset.x, y: at.y + offset.y }, 3, {
					color: theme.accent,
					alpha: 0.9
				});
			}
		}
	};
}
