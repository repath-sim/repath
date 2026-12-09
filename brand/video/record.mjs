// Renders the film frame by frame. The clock of the page is taken over and moved by exactly
// 1/FPS per frame, and each animation with it, so the result does not depend on how fast this
// machine is: the app in the film runs its circuits against that clock, not the real one.
//
//   node record.mjs                     -> out/repath.mp4
//   node record.mjs --stills            -> out/stills/<seconds>.png, two per beat, no video
//   node record.mjs --range 8,10,0.1    the frames of that span, as stills
//   node record.mjs --at 1.5,22.75      those moments, as stills
//
// Needs `npm ci` and `npm run wasm` in web/, and ffmpeg on the PATH (or its path in FFMPEG).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cues, DURATION as FULL, FPS, HEIGHT, SCALE, WIDTH } from './score.mjs';
import { fromWeb, serve } from './serve.mjs';

const { chromium } = await fromWeb('playwright');
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const stills = args.includes('--stills') || args.includes('--range') || args.includes('--at');
const DURATION = Number(process.env.DURATION ?? FULL);
const OUTPUT = 'out/repath.mp4';
const STILLS = 'out/stills';

// With `--stills`, one frame is kept shortly after each beat and none is encoded.
// With `--range from,to,step` (seconds) the frames of that span are kept instead.
// With `--at a,b,c` (seconds), those moments.
const range = option('--range')?.split(',').map(Number) ?? null;
const at = option('--at')?.split(',').map(Number) ?? null;
const stillTimes = new Set(
	at
		? at.map((t) => Math.round(t * FPS))
		: range
			? Array.from({ length: Math.floor((range[1] - range[0]) / range[2] + 1e-6) + 1 }, (_, i) =>
					Math.round((range[0] + i * range[2]) * FPS)
				)
			: cues
					.filter(([, [action]]) => action === 'beat')
					.flatMap(([t]) => [Math.round((t + 0.5) * FPS), Math.round((t + 1.6) * FPS)])
);
const lastFrame = at
	? Math.round(Math.max(...at) * FPS) + 1
	: range
		? Math.round(range[1] * FPS) + 1
		: Infinity;

const server = await serve();
// The browser itself runs at the scale of the film. If the scale were only emulated, each
// screenshot would change it for an instant, and the page would take that for the pointer
// leaving: whatever the app shows under the pointer would be gone from every frame.
const browser = await chromium.launch({
	args: ['--disable-lcd-text', `--force-device-scale-factor=${SCALE}`]
});
const context = await browser.newContext({
	viewport: { width: WIDTH, height: HEIGHT },
	deviceScaleFactor: SCALE,
	locale: 'en-US',
	timezoneId: 'UTC'
});
const page = await context.newPage();
page.on('pageerror', (error) => console.error('page error:', error.message));
await page.clock.install({ time: new Date('2026-12-07T09:00:00Z') });
await page.goto(server.resolvedUrls.local[0]);
// The engine, the fonts and the app are all there before the first frame, so none arrives in
// the middle of the film at a moment that depends on this machine.
await page.waitForFunction(() => window.__film?.ready, null, { timeout: 60_000 });
await page.evaluate(() => Promise.all([...document.fonts].map((face) => face.load())));
await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);

const cdp = await context.newCDPSession(page);

// Each animation and transition is paused when it is first seen, and moved by hand.
function step(ms) {
	// A screenshot waits for a new frame, and a still picture gives none. One corner pixel
	// changes by a step that the eye cannot see, thus each frame is a new one.
	const dot = (window.__dot ??= document.body.appendChild(document.createElement('i')));
	dot.style.cssText = `position:fixed;right:0;bottom:0;width:1px;height:1px;z-index:9999;background:rgb(128 128 128/${(window.__flip = !window.__flip) ? 0.004 : 0.008})`;
	const seen = (window.__seen ??= new WeakMap());
	for (const animation of document.getAnimations()) {
		const at = seen.has(animation) ? seen.get(animation) + ms : 0;
		seen.set(animation, at);
		animation.pause();
		if (at >= animation.effect.getComputedTiming().endTime) animation.finish();
		else animation.currentTime = at;
	}
}

// --- The pointer -------------------------------------------------------------------------
// A real one: the app answers it with its own hover, press and drag. The film draws an arrow
// where it is. It travels as a hand does, slow at both ends.

const pointer = { x: WIDTH / 2, y: HEIGHT + 40, from: null, to: null, start: 0, frames: 0 };
const glide = (p) => p * p * p * (p * (p * 6 - 15) + 10);

// Where a target is, in pixels of the frame: a place, a part of the page, or a thing on the
// canvas that only the film's own page can find.
async function locate(target) {
	if (Array.isArray(target)) return target;
	if (typeof target === 'string' || target.css) {
		const box = await page.locator(target.css ?? target).first().boundingBox();
		if (!box) throw new Error(`Nothing to point at: ${target.css ?? target}`);
		return [box.x + box.width / 2 + (target.dx ?? 0), box.y + box.height / 2 + (target.dy ?? 0)];
	}
	const found = await page.evaluate((spec) => window.__film.locate(spec), target);
	if (!found) throw new Error(`Nothing to point at: ${JSON.stringify(target)}`);
	return found;
}

const actions = {
	beat: (name) => page.evaluate((n) => window.__beat(n), name),
	call: (name, ...rest) => page.evaluate(([n, a]) => window.__film.call[n](...a), [name, rest]),
	key: (name) => page.keyboard.press(name),
	down: () => page.mouse.down(),
	up: () => page.mouse.up(),
	async move(target, seconds = 0, frame) {
		const [x, y] = await locate(target);
		Object.assign(pointer, {
			from: [pointer.x, pointer.y],
			to: [x, y],
			start: frame,
			frames: Math.max(1, Math.round(seconds * FPS))
		});
	}
};

async function movePointer(frame) {
	if (!pointer.to) return;
	const p = Math.min(1, (frame - pointer.start + 1) / pointer.frames);
	const e = glide(p);
	pointer.x = pointer.from[0] + (pointer.to[0] - pointer.from[0]) * e;
	pointer.y = pointer.from[1] + (pointer.to[1] - pointer.from[1]) * e;
	if (p >= 1) pointer.to = null;
	await page.mouse.move(pointer.x, pointer.y);
}

// --- The frames --------------------------------------------------------------------------

let encoder;
if (stills) {
	mkdirSync(STILLS, { recursive: true });
} else {
	mkdirSync('out', { recursive: true });
	encoder = spawn(
		ffmpeg,
		// prettier-ignore
		[
			'-y', '-loglevel', 'error',
			'-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
			// X re-encodes every upload: a high-quality H.264 source in yuv420p survives it best.
			'-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p',
			'-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
			'-movflags', '+faststart', OUTPUT
		],
		{ stdio: ['pipe', 'inherit', 'inherit'] }
	);
}

const total = DURATION * FPS;
let next = 0;

for (let frame = 0; frame < Math.min(total, lastFrame); frame++) {
	while (next < cues.length && Math.round(cues[next][0] * FPS) <= frame) {
		const [action, ...rest] = cues[next][1];
		await actions[action](...rest, frame);
		next++;
	}
	await movePointer(frame);
	// A frame is 16.67 ms. The clock of the page counts whole ones: 17, 17, 16, and again.
	const ms = frame % 3 === 2 ? 16 : 17;
	await page.clock.runFor(ms);
	await page.evaluate(step, ms);

	if (stills && !stillTimes.has(frame)) {
		// The page lays itself out when a frame is drawn, and what follows a change of size (the
		// canvas of the app, for one) waits for that. A frame that is not kept is drawn all the
		// same, one pixel of it, so a still shows what the film will.
		await cdp.send('Page.captureScreenshot', {
			format: 'png',
			clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 }
		});
		continue;
	}

	const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
	const png = Buffer.from(data, 'base64');
	if (stills) {
		writeFileSync(`${STILLS}/${(frame / FPS).toFixed(2).padStart(5, '0')}.png`, png);
	} else if (!encoder.stdin.write(png)) {
		await new Promise((resolve) => encoder.stdin.once('drain', resolve));
	}
	if (frame % 300 === 0) console.log(`${Math.round((frame / total) * 100)}%`);
}

if (encoder) {
	encoder.stdin.end();
	await new Promise((resolve) => encoder.on('close', resolve));
}
await browser.close();
await server.close();
console.log('done');
