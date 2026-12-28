/**
 * How a knob turns: from a drag, a wheel and the keys to a value, and from a
 * value to an angle. Kept apart from the component, so the canvas turns a
 * part with the same arithmetic as the inspector.
 */

export interface KnobRange {
	min: number;
	max: number;
	/** One arrow key, or one notch of a wheel. */
	step: number;
	/** PageUp and PageDown. */
	largeStep: number;
	/**
	 * Each decade takes as much of the turn as the next: for what goes over
	 * many, such as light. A key is then a tenth of a decade and a page a whole
	 * one, whatever `step` says, and a drag lands on two figures.
	 */
	log?: boolean;
}

/** A position knob: 0 to 1, a hundredth a key, a tenth a page. */
export const UNIT_RANGE: KnobRange = { min: 0, max: 1, step: 0.01, largeStep: 0.1 };

/**
 * A knob over `min` to `max`, about a hundredth of it a key and a tenth a
 * page: the round number at or below, so -40 to 125 goes by ones.
 */
export function rangeOf(min = 0, max = 1, log = false): KnobRange {
	const hundredth = (max - min) / 100;
	// The nudge is for a hundredth that floats just under the decade it is.
	const decade = 10 ** Math.floor(Math.log10(hundredth) + 1e-9);
	const step = Number((decade * ([5, 2].find((n) => n * decade <= hundredth) ?? 1)).toPrecision(10));
	return { min, max, step, largeStep: Number((step * 10).toPrecision(10)), ...(log && min > 0 ? { log } : {}) };
}

/** The knob of a parameter that is turned by one. */
export const knobRange = (param: { min?: number; max?: number; log?: boolean }): KnobRange => rangeOf(param.min, param.max, param.log);

/** The arc the pointer travels, in degrees, centred on straight up. */
export const SWEEP = 270;

/** Pixels of vertical drag for the whole range. Shift makes a drag ten times finer. */
export const DRAG_PIXELS = 160;

/** Within range, and rounded clear of float noise: 0.1 + 0.2 lands on 0.3. */
export function settle(value: number, range: KnobRange): number {
	const clamped = Math.min(Math.max(value, range.min), range.max);
	return Number(clamped.toPrecision(10));
}

/** A value of a logarithmic knob so many decades on, to this many figures. */
const decadesOn = (value: number, decades: number, range: KnobRange, figures = 2): number =>
	settle(Number((settle(value, range) * 10 ** decades).toPrecision(figures)), range);

/** So many of `parts` to a decade on from where it is, or from the nearest: up and back down is where it was. */
function stepped(value: number, by: number, parts: number, range: KnobRange): number {
	const at = Math.round(Math.log10(settle(value, range)) * parts);
	return settle(Number((10 ** ((at + by) / parts)).toPrecision(parts > 10 ? 3 : 2)), range);
}

/** Where `value` sits in the range, from 0 to 1. */
export function fraction(value: number, range: KnobRange): number {
	if (range.log) return Math.log10(settle(value, range) / range.min) / Math.log10(range.max / range.min);
	const span = range.max - range.min;
	return span > 0 ? (settle(value, range) - range.min) / span : 0;
}

/** The pointer's angle for `value`, in degrees clockwise from straight up. */
export function angleOf(value: number, range: KnobRange): number {
	return -SWEEP / 2 + fraction(value, range) * SWEEP;
}

/**
 * The value a drag has turned to. `dy` is screen pixels since the press,
 * down positive, so dragging up turns the knob up — the way a hand reads a
 * knob whatever side it is on.
 */
export function dragTo(start: number, dy: number, range: KnobRange, fine = false): number {
	const span = range.max - range.min;
	if (range.log) {
		const decades = (-dy / DRAG_PIXELS) * Math.log10(range.max / range.min) * (fine ? 0.1 : 1);
		return dy === 0 ? settle(start, range) : decadesOn(start, decades, range, fine ? 3 : 2);
	}
	const by = (-dy / DRAG_PIXELS) * span * (fine ? 0.1 : 1);
	return settle(start + by, range);
}

/** One notch of a wheel: a step, up for a wheel rolled away. */
export function wheelTo(value: number, deltaY: number, range: KnobRange, fine = false): number {
	if (deltaY === 0) return settle(value, range);
	if (range.log) return stepped(value, deltaY < 0 ? 1 : -1, fine ? 100 : 10, range);
	const step = fine ? range.step / 10 : range.step;
	return settle(value + (deltaY < 0 ? step : -step), range);
}

/** What a key turns the knob to, or null for a key that does not turn it. */
export function keyTo(value: number, key: string, range: KnobRange, shift = false): number | null {
	const go = (way: 1 | -1, large: boolean) =>
		range.log ? stepped(value, way * (large ? 10 : 1), 10, range) : settle(value + way * (large ? range.largeStep : range.step), range);
	switch (key) {
		case 'ArrowUp':
		case 'ArrowRight':
			return go(1, shift);
		case 'ArrowDown':
		case 'ArrowLeft':
			return go(-1, shift);
		case 'PageUp':
			return go(1, true);
		case 'PageDown':
			return go(-1, true);
		case 'Home':
			return range.min;
		case 'End':
			return range.max;
		default:
			return null;
	}
}

/** A fraction as a percentage, to a tenth where a tenth is there: 35 %, 12.5 %. */
export function percent(value: number, range: KnobRange): string {
	const p = Math.round(fraction(value, range) * 1000) / 10;
	return `${p} %`;
}

/**
 * Read a typed percentage: `35`, `35 %`, `12.5%`. Null for anything else.
 * Clamped to the range, as a turn would be.
 */
export function readPercent(text: string, range: KnobRange): number | null {
	const match = /^\s*(-?\d+(?:[.,]\d+)?)\s*%?\s*$/.exec(text);
	if (!match) return null;
	const p = Number(match[1].replace(',', '.'));
	if (!Number.isFinite(p)) return null;
	return settle(range.min + (p / 100) * (range.max - range.min), range);
}

/**
 * A value in its own unit, to a tenth where a tenth is there: 25 °C, 24.5 °C.
 * One that goes over decades is to three figures, in thousands past a
 * thousand: 0.02 lx, 200 lx, 10 klx.
 */
export function reading(value: number, unit: string, log = false): string {
	if (log) {
		const thousands = value >= 1000;
		return `${Number((thousands ? value / 1000 : value).toPrecision(3))} ${thousands ? 'k' : ''}${unit}`;
	}
	return `${Math.round(value * 10) / 10} ${unit}`;
}

/** Read a typed value: `25`, `-3,5`, `25 °C`, and `10k` or `10 klx` for one over decades. Null for anything else. Clamped to the range. */
export function readReading(text: string, unit: string, range: KnobRange): number | null {
	const trimmed = text.trim();
	const plain = (trimmed.endsWith(unit) ? trimmed.slice(0, -unit.length) : trimmed).trim();
	const thousands = !!range.log && plain.endsWith('k');
	const number = thousands ? plain.slice(0, -1).trim() : plain;
	if (!/^-?\d+(?:[.,]\d+)?$/.test(number)) return null;
	return settle(Number(number.replace(',', '.')) * (thousands ? 1000 : 1), range);
}

/** An SVG arc around (`cx`, `cy`) from angle `from` to `to`, in the knob's degrees. */
export function arcPath(cx: number, cy: number, r: number, from: number, to: number): string {
	const point = (degrees: number) => {
		const radians = (degrees * Math.PI) / 180;
		return `${(cx + r * Math.sin(radians)).toFixed(2)} ${(cy - r * Math.cos(radians)).toFixed(2)}`;
	};
	const large = Math.abs(to - from) > 180 ? 1 : 0;
	const sweep = to >= from ? 1 : 0;
	return `M${point(from)} A${r} ${r} 0 ${large} ${sweep} ${point(to)}`;
}
