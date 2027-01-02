/**
 * The part of a 2D context that the app draws with, writing SVG instead of pixels:
 * a picture with no canvas, which is a native program.
 *
 * Only what the drawing code calls is here. A method it starts to call and that is
 * missing fails at once, and so does the test that draws every part.
 */

type Matrix = [number, number, number, number, number, number];

const TEXT_ADVANCE = 0.6; // Of Geist Mono, and near enough of any monospace that stands in for it.
/** Where the letters sit below the anchor, in ems, for what a canvas calls each baseline. */
const BASELINES: Record<string, number> = { top: 0.8, hanging: 0.8, middle: 0.35, bottom: -0.2 };
const ANCHORS: Record<string, string> = { left: 'start', start: 'start', center: 'middle', right: 'end', end: 'end' };

const num = (value: number) => String(Math.round(value * 10_000) / 10_000);

/** Text from a circuit goes into the file as text and nothing else. */
const escape = (text: string) =>
	text
		.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');

export class SvgPath {
	private readonly steps: string[] = [];
	private open = false;

	constructor(data?: string) {
		if (data) this.add(data);
	}

	get data(): string {
		return this.steps.join(' ');
	}

	/** Path data of its own: a relative first move would hang from whatever came before it here. */
	private add(data: string): void {
		this.steps.push(
			data.replace(/^\s*m\s*(-?[\d.]+(?:e-?\d+)?)[\s,]*(-?[\d.]+(?:e-?\d+)?)\s*,?\s*(?=([-\d.])?)/, (_, x, y, more) =>
				more === undefined ? `M${x} ${y} ` : `M${x} ${y} l`
			)
		);
		this.open = true;
	}

	addPath(path: SvgPath): void {
		if (path.data) this.add(path.data);
	}

	moveTo(x: number, y: number): void {
		this.steps.push(`M${num(x)} ${num(y)}`);
		this.open = true;
	}

	lineTo(x: number, y: number): void {
		if (!this.open) return this.moveTo(x, y);
		this.steps.push(`L${num(x)} ${num(y)}`);
	}

	closePath(): void {
		if (this.open) this.steps.push('Z');
	}

	rect(x: number, y: number, w: number, h: number): void {
		this.steps.push(`M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}Z`);
		this.open = true;
	}

	arc(x: number, y: number, radius: number, start: number, end: number, anticlockwise = false): void {
		const turn = Math.PI * 2;
		const asked = anticlockwise ? start - end : end - start;
		const sweep = asked >= turn ? turn : ((asked % turn) + turn) % turn;
		const way = anticlockwise ? -1 : 1;
		const at = (angle: number) => `${num(x + radius * Math.cos(angle))} ${num(y + radius * Math.sin(angle))}`;
		this.steps.push(`${this.open ? 'L' : 'M'}${at(start)}`);
		this.open = true;
		// In two halves: one arc of a whole turn begins where it ends, and draws nothing.
		for (const half of [1, 2]) {
			this.steps.push(`A${num(radius)} ${num(radius)} 0 0 ${anticlockwise ? 0 : 1} ${at(start + (way * sweep * half) / 2)}`);
		}
	}
}

/** A colour for an attribute, and how much it covers: a reader of SVG need not know `#rrggbbaa`. */
function inked(name: 'fill' | 'stroke' | 'stop', colour: string, alpha = 1): string {
	const [, solid, part] = /^(#[\da-f]{6})([\da-f]{2})$/i.exec(colour) ?? [, colour, 'ff'];
	const covers = alpha * (parseInt(part!, 16) / 255);
	return `${name}${name === 'stop' ? '-color' : ''}="${escape(solid!)}"${covers < 1 ? ` ${name}-opacity="${num(covers)}"` : ''}`;
}

/** Its coordinates are in the frame of what is painted with it, as a canvas has them. */
class Gradient {
	private readonly stops: string[] = [];

	constructor(
		private readonly kind: 'linearGradient' | 'radialGradient',
		private readonly shape: string
	) {}

	addColorStop(offset: number, colour: string): void {
		this.stops.push(`<stop offset="${num(offset)}" ${inked('stop', colour)}/>`);
	}

	as(id: string): string {
		return `<${this.kind} id="${id}" gradientUnits="userSpaceOnUse" ${this.shape}>${this.stops.join('')}</${this.kind}>`;
	}
}

interface State {
	transform: Matrix;
	fillStyle: string | Gradient;
	strokeStyle: string;
	lineWidth: number;
	lineCap: string;
	lineJoin: string;
	dash: number[];
	globalAlpha: number;
	font: string;
	textAlign: string;
	textBaseline: string;
	/** The clips around what is drawn, outermost first. */
	clips: string[];
}

const INITIAL: State = {
	transform: [1, 0, 0, 1, 0, 0],
	fillStyle: '#000000',
	strokeStyle: '#000000',
	lineWidth: 1,
	lineCap: 'butt',
	lineJoin: 'miter',
	dash: [],
	globalAlpha: 1,
	font: '10px sans-serif',
	textAlign: 'start',
	textBaseline: 'alphabetic',
	clips: []
};

export class SvgContext {
	/** Set as on a canvas; read when something is drawn. */
	fillStyle!: State['fillStyle'];
	strokeStyle!: string;
	lineWidth!: number;
	lineCap!: string;
	lineJoin!: string;
	globalAlpha!: number;
	font!: string;
	textAlign!: string;
	textBaseline!: string;
	/** Light added to light, which a still picture has none of. */
	globalCompositeOperation = 'source-over';
	readonly canvas: { width: number; height: number };

	private transform!: Matrix;
	private dash!: number[];
	private clips!: string[];
	private path = new SvgPath();
	private readonly saved: State[] = [];
	private readonly defs: string[] = [];
	/** The gradients in the file, by what they are: bodies of one size share theirs. */
	private readonly gradients = new Map<string, string>();
	private readonly body: string[] = [];
	private made = 0;

	constructor(width: number, height: number) {
		this.canvas = { width, height };
		Object.assign(this, structuredClone(INITIAL));
	}

	/** The picture so far, as a file. */
	toString(): string {
		const { width, height } = this.canvas;
		const defs = this.defs.length > 0 ? `<defs>${this.defs.join('')}</defs>\n` : '';
		return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${defs}${this.body.join('\n')}\n</svg>\n`;
	}

	save(): void {
		const { transform, fillStyle, strokeStyle, lineWidth, lineCap, lineJoin, dash, globalAlpha, font, textAlign, textBaseline, clips } = this;
		this.saved.push({ transform: [...transform], fillStyle, strokeStyle, lineWidth, lineCap, lineJoin, dash: [...dash], globalAlpha, font, textAlign, textBaseline, clips: [...clips] });
	}

	restore(): void {
		const state = this.saved.pop();
		if (state) Object.assign(this, state);
	}

	setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
		this.transform = [a, b, c, d, e, f];
	}

	getTransform(): { a: number; b: number; c: number; d: number; e: number; f: number } {
		const [a, b, c, d, e, f] = this.transform;
		return { a, b, c, d, e, f };
	}

	translate(x: number, y: number): void {
		this.multiply([1, 0, 0, 1, x, y]);
	}

	rotate(angle: number): void {
		const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
		this.multiply([cos, sin, -sin, cos, 0, 0]);
	}

	scale(x: number, y: number): void {
		this.multiply([x, 0, 0, y, 0, 0]);
	}

	private multiply([a, b, c, d, e, f]: Matrix): void {
		const [m, n, o, p, q, r] = this.transform;
		this.transform = [m * a + o * b, n * a + p * b, m * c + o * d, n * c + p * d, m * e + o * f + q, n * e + p * f + r];
	}

	beginPath(): void {
		this.path = new SvgPath();
	}

	moveTo(x: number, y: number): void {
		this.path.moveTo(x, y);
	}

	lineTo(x: number, y: number): void {
		this.path.lineTo(x, y);
	}

	closePath(): void {
		this.path.closePath();
	}

	rect(x: number, y: number, w: number, h: number): void {
		this.path.rect(x, y, w, h);
	}

	arc(x: number, y: number, radius: number, start: number, end: number, anticlockwise?: boolean): void {
		this.path.arc(x, y, radius, start, end, anticlockwise);
	}

	setLineDash(dash: number[]): void {
		this.dash = [...dash];
	}

	fill(path: SvgPath | string = this.path): void {
		// `fill('evenodd')` is a rule for the path at hand.
		const [shape, rule] = typeof path === 'string' ? [this.path, path] : [path, undefined];
		if (shape.data) this.element('path', `d="${escape(shape.data)}" ${this.painted()}${rule === 'evenodd' ? ' fill-rule="evenodd"' : ''}`);
	}

	stroke(path: SvgPath = this.path): void {
		if (path.data) this.element('path', `d="${escape(path.data)}" ${this.lined()}`);
	}

	fillRect(x: number, y: number, w: number, h: number): void {
		this.element('rect', `x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" ${this.painted()}`);
	}

	strokeRect(x: number, y: number, w: number, h: number): void {
		this.element('rect', `x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" ${this.lined()}`);
	}

	/** A picture begins empty. */
	clearRect(): void {}

	clip(): void {
		const id = `c${++this.made}`;
		this.defs.push(`<clipPath id="${id}"><path d="${escape(this.path.data)}"${this.placed()}/></clipPath>`);
		this.clips = [...this.clips, id];
	}

	createRadialGradient(_x0: number, _y0: number, _r0: number, x: number, y: number, radius: number): Gradient {
		return new Gradient('radialGradient', `cx="${num(x)}" cy="${num(y)}" r="${num(radius)}"`);
	}

	createLinearGradient(x0: number, y0: number, x1: number, y1: number): Gradient {
		return new Gradient('linearGradient', `x1="${num(x0)}" y1="${num(y0)}" x2="${num(x1)}" y2="${num(y1)}"`);
	}

	measureText(text: string): { width: number } {
		return { width: [...text].length * this.size() * TEXT_ADVANCE };
	}

	fillText(text: string, x: number, y: number, maxWidth?: number): void {
		this.write(text, x, y, this.painted(), maxWidth);
	}

	strokeText(text: string, x: number, y: number, maxWidth?: number): void {
		this.write(text, x, y, this.lined(), maxWidth);
	}

	private write(text: string, x: number, y: number, ink: string, maxWidth?: number): void {
		const size = this.size();
		const weight = /^\s*(bold|[1-9]00)\b/.exec(this.font)?.[1];
		const family = this.font.slice(this.font.indexOf('px') + 2).trim();
		const squeezed = maxWidth !== undefined && this.measureText(text).width > maxWidth;
		const attributes = [
			`x="${num(x)}" y="${num(y + size * (BASELINES[this.textBaseline] ?? 0))}"`,
			`font-family="${escape(family)}" font-size="${num(size)}"`,
			weight ? `font-weight="${weight}"` : '',
			`text-anchor="${ANCHORS[this.textAlign] ?? 'start'}"`,
			squeezed ? `textLength="${num(maxWidth)}" lengthAdjust="spacingAndGlyphs"` : '',
			ink
		];
		this.element('text', attributes.filter(Boolean).join(' '), `${escape(text)}`);
	}

	private size(): number {
		return Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 10);
	}

	private placed(): string {
		const matrix = this.transform.map(num).join(' ');
		return matrix === '1 0 0 1 0 0' ? '' : ` transform="matrix(${matrix})"`;
	}

	private painted(): string {
		const paint = this.fillStyle;
		if (!(paint instanceof Gradient)) return inked('fill', paint, this.globalAlpha);
		const what = paint.as('');
		let id = this.gradients.get(what);
		if (!id) {
			id = `g${++this.made}`;
			this.gradients.set(what, id);
			this.defs.push(paint.as(id));
		}
		return `fill="url(#${id})"${this.globalAlpha < 1 ? ` fill-opacity="${num(this.globalAlpha)}"` : ''}`;
	}

	private lined(): string {
		const attributes = [
			`fill="none" ${inked('stroke', this.strokeStyle, this.globalAlpha)} stroke-width="${num(this.lineWidth)}"`,
			this.lineCap === 'butt' ? '' : `stroke-linecap="${this.lineCap}"`,
			this.lineJoin === 'miter' ? '' : `stroke-linejoin="${this.lineJoin}"`,
			this.dash.length > 0 ? `stroke-dasharray="${this.dash.map(num).join(' ')}"` : ''
		];
		return attributes.filter(Boolean).join(' ');
	}

	private element(name: string, attributes: string, content?: string): void {
		const end = content === undefined ? '/>' : `>${content}</${name}>`;
		let element = `<${name} ${attributes}${this.placed()}${end}`;
		// The clip is on a group of its own: on the element it would turn and move with it.
		for (const id of [...this.clips].reverse()) element = `<g clip-path="url(#${id})">${element}</g>`;
		this.body.push(element);
	}
}
