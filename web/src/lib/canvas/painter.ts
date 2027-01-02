/**
 * Drawing primitives on top of a 2D context.
 *
 * Two coordinate spaces, switched explicitly:
 *
 * - **World** — what the schematic is drawn in. The viewport transform is baked
 *   into the context, so a resistor is always drawn at the same coordinates
 *   whatever the zoom.
 * - **Screen** — CSS pixels. Used for anything that must not scale: text, the
 *   grid, selection handles.
 *
 * Stroke widths are always given in *screen* pixels and converted internally, so
 * a 2 px wire stays 2 px whether you are zoomed to 25% or 400%. Text is drawn in
 * screen space on purpose: scaling a rasterized glyph is what makes canvas text
 * look muddy, and going through screen space avoids it entirely.
 */

import type { Rect, Vec2 } from './geometry';
import type { Viewport } from './viewport';

export interface StrokeStyle {
	color: string;
	/** Screen pixels. */
	width?: number;
	/** Dash pattern in screen pixels. */
	dash?: readonly number[];
	cap?: CanvasLineCap;
	join?: CanvasLineJoin;
	alpha?: number;
}

export interface FillStyle {
	color: string;
	alpha?: number;
	/** In place of the colour, the light and the shade a body there has. */
	lit?: Light;
}

/** A body the light falls on: its middle, how far its edge is from there, and whether it is a rod along its own x. */
export interface Light {
	x: number;
	y: number;
	reach: number;
	rod?: boolean;
}

/** From the side the light is on to the other. A rod's brightest line is in from its edge. */
const SHEEN = [[0, '#ffffff42'], [0.5, '#ffffff00'], [0.5, '#00000000'], [1, '#00000040']] as const;
const ROD_SHEEN = [[0, '#ffffff1c'], [0.3, '#ffffff80'], [0.55, '#ffffff00'], [0.55, '#00000000'], [1, '#00000066']] as const;

export interface TextStyle {
	/** Screen pixels. */
	size: number;
	color: string;
	align?: CanvasTextAlign;
	baseline?: CanvasTextBaseline;
	family?: string;
	weight?: string;
	/** Below this rendered size the text is skipped rather than drawn as mush. */
	minSize?: number;
	/** A colour round the letters, which clears what they are printed over. */
	halo?: string;
	/** Turned a quarter, to read from the bottom to the top. */
	upwards?: boolean;
}

export const DEFAULT_FAMILY =
	'"Geist Mono Variable", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export class Painter {
	readonly ctx: CanvasRenderingContext2D;
	readonly viewport: Viewport;
	private dpr = 1;
	/** Whether the context was left with a dash that the next solid stroke has to clear. */
	private dashed = false;

	constructor(ctx: CanvasRenderingContext2D, viewport: Viewport) {
		this.ctx = ctx;
		this.viewport = viewport;
	}

	/** Clear the whole layer and enter world space. */
	begin(dpr: number): void {
		this.dpr = dpr;
		const { ctx } = this;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
		this.world();
	}

	/** World coordinates: the viewport transform is applied. */
	world(): void {
		const { scale, x, y } = this.viewport;
		const s = this.dpr * scale;
		this.ctx.setTransform(s, 0, 0, s, this.dpr * x, this.dpr * y);
	}

	/** Screen coordinates in CSS pixels. */
	screen(): void {
		this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
	}

	/** World units per screen pixel. Useful for hit tolerances and margins. */
	get unit(): number {
		return 1 / this.viewport.scale;
	}

	private applyStroke(style: StrokeStyle): void {
		const { ctx } = this;
		ctx.strokeStyle = style.color;
		ctx.globalAlpha = style.alpha ?? 1;
		ctx.lineWidth = (style.width ?? 1) * this.unit;
		ctx.lineCap = style.cap ?? 'round';
		ctx.lineJoin = style.join ?? 'round';
		// Only touched when there is a dash to set or one to clear: the canvas
		// takes a new array on every call, and most strokes are solid.
		if (style.dash) {
			ctx.setLineDash(style.dash.map((d) => d * this.unit));
			this.dashed = true;
		} else if (this.dashed) {
			ctx.setLineDash([]);
			this.dashed = false;
		}
	}

	private applyFill(style: FillStyle): void {
		this.ctx.fillStyle = style.lit ? this.sheen(style.lit) : style.color;
		this.ctx.globalAlpha = style.alpha ?? 1;
	}

	/** The light is at the top left of the screen, however the frame a body is drawn in is turned. */
	private sheen({ x, y, reach, rod }: Light): CanvasGradient {
		const { a, b, c, d } = this.ctx.getTransform();
		const way = rod ? { x: 0, y: Math.sign(c + d) } : { x: a + b, y: c + d };
		const by = reach / (Math.hypot(way.x, way.y) || 1);
		const gradient = this.ctx.createLinearGradient(x - way.x * by, y - way.y * by, x + way.x * by, y + way.y * by);
		for (const [at, colour] of rod ? ROD_SHEEN : SHEEN) gradient.addColorStop(at, colour);
		return gradient;
	}

	private reset(): void {
		this.ctx.globalAlpha = 1;
		if (this.dashed) {
			this.ctx.setLineDash([]);
			this.dashed = false;
		}
	}

	strokePath(path: Path2D, style: StrokeStyle): void {
		this.applyStroke(style);
		this.ctx.stroke(path);
		this.reset();
	}

	fillPath(path: Path2D, style: FillStyle): void {
		this.applyFill(style);
		this.ctx.fill(path);
		this.reset();
	}

	line(a: Vec2, b: Vec2, style: StrokeStyle): void {
		const { ctx } = this;
		this.applyStroke(style);
		ctx.beginPath();
		ctx.moveTo(a.x, a.y);
		ctx.lineTo(b.x, b.y);
		ctx.stroke();
		this.reset();
	}

	polyline(points: readonly Vec2[], style: StrokeStyle): void {
		if (points.length < 2) return;
		const { ctx } = this;
		this.applyStroke(style);
		ctx.beginPath();
		ctx.moveTo(points[0].x, points[0].y);
		for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
		ctx.stroke();
		this.reset();
	}

	/** `radius` is in world units. */
	circle(centre: Vec2, radius: number, fill?: FillStyle, stroke?: StrokeStyle): void {
		const { ctx } = this;
		ctx.beginPath();
		ctx.arc(centre.x, centre.y, radius, 0, Math.PI * 2);
		if (fill) {
			this.applyFill(fill);
			ctx.fill();
			this.reset();
		}
		if (stroke) {
			this.applyStroke(stroke);
			ctx.stroke();
			this.reset();
		}
	}

	/**
	 * A soft radial glow, fading to nothing at `radius` world units.
	 *
	 * Added to what is already there rather than painted over it, so two lights
	 * close together brighten each other the way real ones do — and so the wire
	 * underneath shows through the halo instead of being wiped out by it.
	 *
	 * Alpha is carried in the gradient stops rather than in `globalAlpha`, which
	 * would flatten the falloff into a uniformly translucent disc.
	 */
	glow(centre: Vec2, radius: number, rgb: readonly [number, number, number], alpha: number): void {
		this.cloud(centre, radius, rgb, alpha, 'lighter');
	}

	/** The same soft round, over what is there instead of added to it: smoke, which dims what is behind it. */
	haze(centre: Vec2, radius: number, rgb: readonly [number, number, number], alpha: number): void {
		this.cloud(centre, radius, rgb, alpha, 'source-over');
	}

	private cloud(
		centre: Vec2,
		radius: number,
		rgb: readonly [number, number, number],
		alpha: number,
		how: GlobalCompositeOperation
	): void {
		if (!(radius > 0) || !(alpha > 0)) return;
		const { ctx } = this;
		const [r, g, b] = rgb;
		const gradient = ctx.createRadialGradient(centre.x, centre.y, 0, centre.x, centre.y, radius);
		gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha})`);
		gradient.addColorStop(0.4, `rgba(${r}, ${g}, ${b}, ${alpha * 0.34})`);
		gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

		const previous = ctx.globalCompositeOperation;
		ctx.globalCompositeOperation = how;
		ctx.globalAlpha = 1;
		ctx.fillStyle = gradient;
		ctx.beginPath();
		ctx.arc(centre.x, centre.y, radius, 0, Math.PI * 2);
		ctx.fill();
		ctx.globalCompositeOperation = previous;
	}

	/** A dot of a fixed screen size, whatever the zoom. */
	dot(centre: Vec2, screenRadius: number, fill: FillStyle, stroke?: StrokeStyle): void {
		this.circle(centre, screenRadius * this.unit, fill, stroke);
	}

	rect(r: Rect, fill?: FillStyle, stroke?: StrokeStyle): void {
		const { ctx } = this;
		if (fill) {
			this.applyFill(fill);
			ctx.fillRect(r.x, r.y, r.w, r.h);
			this.reset();
		}
		if (stroke) {
			this.applyStroke(stroke);
			ctx.strokeRect(r.x, r.y, r.w, r.h);
			this.reset();
		}
	}

	/**
	 * Draw text anchored at a world point but rendered at a fixed screen size.
	 *
	 * Returns false when the label was skipped for being too small — callers can
	 * use that to decide whether to bother computing more labels.
	 */
	text(content: string, at: Vec2, style: TextStyle): boolean {
		if (style.size < (style.minSize ?? 5)) return false;

		const { ctx } = this;
		const anchor = this.viewport.toScreen(at);
		this.screen();
		ctx.font = `${style.weight ? `${style.weight} ` : ''}${style.size}px ${style.family ?? DEFAULT_FAMILY}`;
		ctx.fillStyle = style.color;
		ctx.textAlign = style.align ?? 'center';
		ctx.textBaseline = style.baseline ?? 'alphabetic';
		if (style.halo) {
			ctx.strokeStyle = style.halo;
			ctx.lineWidth = style.size / 3;
			ctx.lineJoin = 'round';
			ctx.strokeText(content, anchor.x, anchor.y);
		}
		if (style.upwards) {
			ctx.translate(anchor.x, anchor.y);
			ctx.rotate(-Math.PI / 2);
			ctx.fillText(content, 0, 0);
		} else ctx.fillText(content, anchor.x, anchor.y);
		this.world();
		return true;
	}

	/**
	 * Text that is part of the drawing: its size is in world units, and it
	 * turns and grows with whatever frame it is printed in, as the digits on an
	 * instrument's glass do. Squeezed into `width` when longer than that.
	 */
	print(content: string, at: Vec2, style: TextStyle, width?: number): void {
		const { ctx } = this;
		ctx.font = `${style.weight ? `${style.weight} ` : ''}${style.size}px ${style.family ?? DEFAULT_FAMILY}`;
		ctx.fillStyle = style.color;
		ctx.textAlign = style.align ?? 'center';
		ctx.textBaseline = style.baseline ?? 'alphabetic';
		ctx.fillText(content, at.x, at.y, width);
		this.reset();
	}

	/**
	 * Run `draw` with an extra transform applied, then restore.
	 *
	 * `mirrored` flips the drawing left to right about its own origin, after the
	 * turn — the same order `transformPoint` uses, so a pin, a glyph and a label
	 * of one part cannot disagree about where the part is.
	 */
	transformed(translate: Vec2, rotationDegrees: number, draw: () => void, mirrored = false): void {
		const { ctx } = this;
		ctx.save();
		ctx.translate(translate.x, translate.y);
		if (rotationDegrees) ctx.rotate((rotationDegrees * Math.PI) / 180);
		if (mirrored) ctx.scale(-1, 1);
		draw();
		ctx.restore();
	}

	/** Run `draw` with nothing of it painted outside a rectangle. */
	within(rect: Rect, draw: () => void): void {
		const { ctx } = this;
		ctx.save();
		ctx.beginPath();
		ctx.rect(rect.x, rect.y, rect.w, rect.h);
		ctx.clip();
		draw();
		ctx.restore();
	}

	/** Run `draw` about `translate`, so many times larger. */
	enlarged(translate: Vec2, times: number, draw: () => void): void {
		const { ctx } = this;
		ctx.save();
		ctx.translate(translate.x, translate.y);
		ctx.scale(times, times);
		draw();
		ctx.restore();
	}

	/**
	 * Run `draw` in a part's own frame, wherever it is placed and however it is
	 * turned and flipped.
	 *
	 * Every layer that paints something on a part — its symbol, its light, its
	 * text — goes through here, so none of them can be the one that forgot the
	 * flip and drew a mirrored part's LED on the wrong side.
	 */
	placed(
		place: { x: number; y: number; rotation: number; mirrored?: boolean },
		draw: () => void
	): void {
		this.transformed(place, place.rotation, draw, place.mirrored === true);
	}

	save(): void {
		this.ctx.save();
	}

	restore(): void {
		this.ctx.restore();
	}
}
