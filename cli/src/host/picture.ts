/** Pictures of circuits: PNG with a canvas, SVG without one. */

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Circuit } from '../core/circuit';
import { pictureOf } from '../core/drawing';
import { refuse } from '../core/faults';
import { SvgContext, SvgPath } from '../core/svg';

export interface Picture {
	png: Buffer;
	width: number;
	height: number;
}

/** The app's font, copied beside the program. Its name is the one the app asks for. */
const FONT = fileURLToPath(new URL('./geist-mono.woff2', import.meta.url));

/** Whether PNG can be had: the canvas is left out of some installs, as that of the plugin. */
export function canDraw(): boolean {
	try {
		createRequire(import.meta.url).resolve('@napi-rs/canvas');
		return true;
	} catch {
		return false;
	}
}

type Canvas = typeof import('@napi-rs/canvas');
let ready: Promise<Canvas> | undefined;

/**
 * The canvas is a program of its own, for each kind of computer: it is not in our
 * file, and it is loaded only by those who ask for a picture.
 */
async function loadCanvas(font: string): Promise<Canvas> {
	const canvas = await import('@napi-rs/canvas');
	canvas.GlobalFonts.registerFromPath(font, 'Geist Mono Variable');
	// The drawing code makes paths as a browser does.
	Object.assign(globalThis, { Path2D: canvas.Path2D });
	return canvas;
}

export async function draw(circuit: Circuit, size: { width: number; height: number }, font = FONT): Promise<Picture> {
	let canvas: Canvas;
	try {
		canvas = await (ready ??= loadCanvas(font));
	} catch {
		ready = undefined;
		return refuse({
			code: 'no_canvas',
			message: 'PNG pictures need the package @napi-rs/canvas, which is not installed here. Name a file that ends in .svg instead.'
		});
	}
	const page = pictureOf(circuit, size);
	const sheet = canvas.createCanvas(page.width, page.height);
	page.paint(sheet.getContext('2d') as unknown as CanvasRenderingContext2D);
	return { png: await sheet.encode('png'), width: page.width, height: page.height };
}

/**
 * The same picture as text. The drawing code keeps the paths it made, so a
 * program draws either this or PNG, not both.
 */
export function drawSvg(circuit: Circuit, size: { width: number; height: number }): string {
	Object.assign(globalThis, { Path2D: SvgPath });
	const page = pictureOf(circuit, size);
	const context = new SvgContext(page.width, page.height);
	page.paint(context as unknown as CanvasRenderingContext2D);
	return context.toString();
}
