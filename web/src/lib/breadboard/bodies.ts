/**
 * The room a part's body takes on a board: its outline seen from above, and
 * the heights it is between. A hole under a body takes no pin, and two bodies
 * are not in one place. The sizes are the real parts', the ones both views
 * draw.
 */

import type { Vec2 } from '../canvas/geometry';
import type { Instance, Point } from '../schematic/model';
import { PITCH } from './board';
import { TOGGLE, carrierOf } from './carriers';
import { caseOf, caseOutlines } from './cases';
import { diodeCase } from './diode';
import { packageOf } from './dip';
import { displayOf } from './displays';
import { boardPlace, caseKind } from './footprints';
import { circuitBoard, lookOf } from './modules';

/** One millimetre in table units: a pitch is a tenth of an inch. */
const MM = PITCH / 2.54;

/** A resistor's body: 6.3 mm long and 2.4 mm thick. */
export const RESISTOR = { length: 6.3 * MM, radius: 1.2 * MM };
/** A 5 mm LED: its lens, the flange under it, and how far it stands clear of the board. */
export const LED = {
	radius: 2.5 * MM,
	body: 5.1 * MM,
	flange: { radius: 2.9 * MM, height: 1 * MM, flat: 2.4 * MM },
	clear: 4 * MM
};
/** A ceramic disc, 5 mm across and 2 mm thick. */
export const DISC = { radius: 2.5 * MM, thick: 2 * MM, clear: 2 * MM };
/** A tactile push button: a 6 mm square body 3.5 mm high, a plate on it, a cap that travels. */
export const BUTTON = { side: 6 * MM, height: 3.5 * MM, clear: 0.3 * MM, plate: 0.3 * MM, cap: { radius: 1.75 * MM, height: 1.5 * MM } };
/** A trimmer: a 9.5 mm square body 5 mm high, a shaft with a slot. */
export const TRIMMER = { side: 9.5 * MM, height: 5 * MM, clear: 1 * MM, shaft: { radius: 3 * MM, height: 1.6 * MM } };
/**
 * A TO-92 case: 4.8 mm across, its front cut flat, standing on its three legs. A transistor's is 4.3 to 4.7 mm
 * across and high and 3.3 to 3.7 mm deep (mccsemi.com, TO-92 Package). A regulator's is 4.4 to 5.2 mm across,
 * 4.3 to 5.3 mm high and 3.2 to 4.2 mm deep (ti.com/lit/pdf/msot002).
 */
export const TO92 = { radius: 2.4 * MM, flat: 1.25 * MM, height: 4.6 * MM, clear: 3 * MM };
/** A chip's plastic: how far it stands clear of the board on its legs' shoulders, how thick it is, and the notch at the end pin 1 is at. */
export const DIP = { clear: 0.8 * MM, height: 3.3 * MM, notch: 1 * MM };
/** How far a display stands clear of the board: it sits down on it. */
export const DISPLAY_CLEAR = 0.2 * MM;

/**
 * Whether an axial part with its legs this far apart stands on one of them: the
 * body and a bend at each end do not fit between. A 6.3 mm resistor lies across
 * 0.3 in, as it is bent to.
 */
export const stands = (span: number, length: number): boolean => span < length + 1 * MM;

/** A pin is 0.64 mm thick: it still goes in when a body's edge is no further over the hole than half of that. */
const PIN = 0.32 * MM;
/** A body on legs gives way by this much to the one beside it. */
const GIVE = 1 * MM;

/** A body over the board: convex outlines on the table, and the heights it is between, over the board. */
export interface Body {
	outlines: Vec2[][];
	from: number;
	to: number;
}

/** As many as go round a circle's outline. */
const ROUND = 40;

/**
 * A circle with one side cut flat, as an LED's flange is by its cathode:
 * `flat` from the centre along a direction. The flat is one straight edge,
 * with no point along it.
 */
export function flangeOutline(radius: number, flat: number, toward: { x: number; z: number }): Vec2[] {
	const ring = Array.from({ length: ROUND }, (_, i) => {
		const angle = (i / ROUND) * 2 * Math.PI;
		const x = radius * Math.cos(angle);
		const y = radius * Math.sin(angle);
		const past = x * toward.x + y * toward.z - flat;
		return past > 0 ? { x: x - past * toward.x, y: y - past * toward.z, cut: true } : { x, y, cut: false };
	});
	// Of the points moved onto the flat, only its two ends are corners.
	const kept = ring.filter((point, i) => {
		if (!point.cut) return true;
		const before = ring[(i + ring.length - 1) % ring.length];
		const after = ring[(i + 1) % ring.length];
		return !before.cut || !after.cut;
	});
	return kept.map(({ x, y }) => ({ x, y }));
}

const about = (centre: Point, outline: readonly Vec2[]): Vec2[] => outline.map((p) => ({ x: centre.x + p.x, y: centre.y + p.y }));

const circle = (centre: Point, radius: number): Vec2[] => about(centre, flangeOutline(radius, radius, { x: 1, z: 0 }));

/** A rectangle about a point, its width along a unit direction. */
function rect(centre: Point, width: number, depth: number, way = { x: 1, y: 0 }): Vec2[] {
	return [
		[-1, -1],
		[1, -1],
		[1, 1],
		[-1, 1]
	].map(([a, b]) => ({
		x: centre.x + (a * way.x * width - b * way.y * depth) / 2,
		y: centre.y + (a * way.y * width + b * way.x * depth) / 2
	}));
}

const mean = (points: readonly Point[]): Point => ({
	x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
	y: points.reduce((sum, p) => sum + p.y, 0) / points.length
});

/** The way from one leg to another and how far; along x for two at one place. */
function span(a: Point, b: Point): { way: Point; length: number } {
	const length = Math.hypot(b.x - a.x, b.y - a.y);
	return { way: length > 1e-9 ? { x: (b.x - a.x) / length, y: (b.y - a.y) / length } : { x: 1, y: 0 }, length };
}

/** A body that lies between two legs, or stands on the first where they are too close. */
function axial(a: Point, b: Point, length: number, radius: number): Body {
	const between = span(a, b);
	if (stands(between.length, length)) return { outlines: [circle(a, radius)], from: 1 * MM, to: 1 * MM + length };
	return { outlines: [rect(mean([a, b]), length, 2 * radius, between.way)], from: 0.5 * MM, to: 0.5 * MM + 2 * radius };
}

/**
 * The body of a part whose legs are at these points, in its footprint's order.
 * Null for one with nothing over the board, as a battery beside it.
 */
export function bodyOn(part: Instance, legs: readonly Point[]): Body | null {
	if (legs.length < 2) return null;
	const [first, last] = [legs[0], legs[legs.length - 1]];
	const centre = mean(legs);
	const cased = caseKind(part);
	switch (cased) {
		case 'battery':
			return null;
		case 'resistor':
			return axial(first, last, RESISTOR.length, RESISTOR.radius);
		case 'diode': {
			const { length, radius } = diodeCase(part);
			return axial(first, last, length * MM, radius * MM);
		}
		case 'led':
		case 'bicolour':
		case 'phototransistor':
		case 'rgbled': {
			// The flange, the widest of it, flat on the side of the last leg, or of an RGB one's first.
			const { way } = part.kind === 'rgbled' ? span(last, first) : span(first, last);
			const outline = about(centre, flangeOutline(LED.flange.radius, LED.flange.flat, { x: way.x, z: way.y }));
			return { outlines: [outline], from: LED.clear, to: LED.clear + LED.flange.height + LED.body + LED.radius };
		}
		case 'capacitor':
			return { outlines: [rect(centre, 2 * DISC.radius, DISC.thick, span(first, last).way)], from: DISC.clear, to: DISC.clear + 2 * DISC.radius };
		case 'pushbutton':
			return { outlines: [rect(centre, BUTTON.side, BUTTON.side)], from: BUTTON.clear, to: BUTTON.clear + BUTTON.height + BUTTON.plate + BUTTON.cap.height };
		case 'potentiometer':
			return { outlines: [rect(centre, TRIMMER.side, TRIMMER.side)], from: TRIMMER.clear, to: TRIMMER.clear + TRIMMER.height + TRIMMER.shaft.height };
		case 'to92': {
			const { way } = span(first, last);
			return {
				outlines: [about(centre, flangeOutline(TO92.radius, TO92.flat, { x: -way.y, z: way.x }))],
				from: TO92.clear,
				to: TO92.clear + TO92.height
			};
		}
	}
	const own = caseOf(cased);
	if (own) return { outlines: caseOutlines(cased, legs), from: own.from * MM, to: own.to * MM };
	const pack = packageOf(part.kind);
	if (pack) {
		const { at, rotation } = boardPlace(legs);
		const way = rotation % 180 === 0 ? { x: 1, y: 0 } : { x: 0, y: 1 };
		const display = displayOf(part.kind);
		const stand = display ? { from: DISPLAY_CLEAR, to: display.height * MM } : { from: DIP.clear, to: DIP.clear + DIP.height };
		return { outlines: [rect(at, pack.length * MM, pack.width * MM, way)], ...stand };
	}
	const carrier = carrierOf(lookOf(part));
	if (carrier) {
		const { at, rotation } = boardPlace(legs);
		const { x, y, w, h } = carrier.board;
		const turn = rotation === 180 ? -1 : 1;
		// From the breadboard up: a diode would go in under it, and not be seen.
		const high = part.kind === 'toggle' ? TOGGLE.body.height + TOGGLE.knob.height : 1.3 * MM;
		return { outlines: [rect({ x: at.x + turn * (x + w / 2), y: at.y + turn * (y + h / 2) }, w, h)], from: 0, to: 4.1 * MM + high };
	}
	const over = circuitBoard(part.kind)?.over;
	if (!over) return null;
	// A circuit board on its two strips of pins, as a Nano is.
	const { at, rotation } = boardPlace(legs);
	const turn = rotation === 180 ? -1 : 1;
	const outlines = over.map(({ x, y, w, h }) => rect({ x: at.x + turn * (x + w / 2), y: at.y + turn * (y + h / 2) }, w, h));
	return { outlines, from: 2.5 * MM, to: 8 * MM };
}

/** Whether two outlines are further apart than by, along x or y: a quick no. */
function apart(a: readonly Vec2[], b: readonly Vec2[], by: number): boolean {
	return (['x', 'y'] as const).some((axis) => {
		const [p, q] = [a, b].map((outline) => outline.map((v) => v[axis]));
		return Math.min(Math.max(...p), Math.max(...q)) - Math.max(Math.min(...p), Math.min(...q)) < by;
	});
}

/** An outline's edges, each as its unit normal out of the outline and how far along that the edge is. */
export function edges(outline: readonly Vec2[]): Array<{ x: number; y: number; at: number }> {
	const inside = mean(outline);
	return outline.map((a, i) => {
		const b = outline[(i + 1) % outline.length];
		const length = Math.hypot(b.x - a.x, b.y - a.y);
		let [x, y] = [(b.y - a.y) / length, (a.x - b.x) / length];
		if ((inside.x - a.x) * x + (inside.y - a.y) * y > 0) [x, y] = [-x, -y];
		return { x, y, at: a.x * x + a.y * y };
	});
}

/** Whether a body is over a hole so far that nothing can be put in it. */
export function covers(body: Body, hole: Point): boolean {
	return body.outlines.some(
		(outline) => !apart(outline, [hole], -PIN) && edges(outline).every((edge) => edge.at - (hole.x * edge.x + hole.y * edge.y) > PIN)
	);
}

/** Whether two bodies are in the same place, past what their legs give, or with a `give` of 0 at all. */
export function clash(a: Body, b: Body, give = GIVE): boolean {
	if (Math.min(a.to, b.to) - Math.max(a.from, b.from) <= GIVE) return false;
	return a.outlines.some((one) => b.outlines.some((other) => !apart(one, other, give) && crossing(one, other, give)));
}

/** Whether two outlines go into each other past what legs give, along every side of both. */
function crossing(a: readonly Vec2[], b: readonly Vec2[], give: number): boolean {
	return [...edges(a), ...edges(b)].every(({ x, y }) => {
		const [p, q] = [a, b].map((outline) => outline.map((v) => v.x * x + v.y * y));
		return Math.min(Math.max(...p), Math.max(...q)) - Math.max(Math.min(...p), Math.min(...q)) > give;
	});
}
