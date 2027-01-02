// Renders one scene, frame by frame. The clock of the page is taken over and moved by exactly
// one frame at a time, and each animation with it, so the result does not depend on how fast
// the machine is: the app runs its circuits against that clock, not the real one.
import { fromWeb, STAGE } from './serve.mjs';
import { SHAPES } from './score.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const INSIDE = `/@fs/${join(dirname(fileURLToPath(import.meta.url)), 'page', 'inside.js').replaceAll('\\', '/')}`;
const { chromium } = await fromWeb('playwright');

/** How big the panels of the app are, where a scene does not say: the drawing has the most of it. */
const PANELS = { left: 180, right: 224, scope: 190 };

// A hand is slow at both ends of its way.
const glide = (p) => p * p * p * (p * (p * 6 - 15) + 10);
const mix = (a, b, p) => a + (b - a) * p;

// Each animation and transition is paused when it is first seen, and moved by hand.
function step(ms) {
	// A screenshot waits for a new frame, and a still picture gives none. One corner pixel
	// changes by a step that the eye cannot see, thus each frame is a new one.
	const dot = (window.__dot ??= document.body.appendChild(document.createElement('i')));
	dot.style.cssText = `position:fixed;right:0;bottom:0;width:1px;height:1px;z-index:9999;background:rgb(128 128 128/${(window.__flip = !window.__flip) ? 0.004 : 0.008})`;
	const seen = (window.__seen ??= new WeakMap());
	const pages = [document, ...[...document.querySelectorAll('iframe')].map((frame) => frame.contentDocument)];
	for (const animation of pages.flatMap((page) => page?.getAnimations() ?? [])) {
		const at = seen.has(animation) ? seen.get(animation) + ms : 0;
		seen.set(animation, at);
		animation.pause();
		if (at >= animation.effect.getComputedTiming().endTime) animation.finish();
		else animation.currentTime = at;
	}
}

export const launch = ({ software = process.platform === 'linux' } = {}) =>
	chromium.launch({
		args: [
			'--disable-lcd-text',
			'--force-color-profile=srgb',
			'--font-render-hinting=none',
			...(software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu'])
		]
	});

/**
 * `frame(png, index)` is given each picture that `wanted(index)` asks for, in order.
 * `size` is a part of the full size: 0.5 for half of it.
 */
export async function renderScene(browser, scene, { shape, fps, size = 1, wanted = () => true, last = Infinity, frame, log = () => {} }) {
	const form = SHAPES[shape];
	const scale = form.scale * size;
	// Zoomed in, a canvas is seen larger than the app thinks it is, so it is drawn finer.
	const nearest = Math.max(1, ...scene.cues.filter(([, action]) => action === 'look').map(([, , , zoom]) => zoom));
	const screens = (scene.screens ?? (scene.open ? [{}] : [])).map((each, i) => ({
		id: 'app',
		url: '/',
		box: form.box,
		size: form.size,
		device: 'window',
		...(i === 0 ? scene.screen : {}),
		...each
	}));
	const widest = Math.max(1, ...screens.map((each) => each.box[2] / each.size[0]));

	const context = await browser.newContext({
		viewport: { width: form.width, height: form.height },
		deviceScaleFactor: scale,
		hasTouch: scene.touch,
		isMobile: scene.touch,
		locale: 'en-US',
		timezoneId: 'UTC',
		colorScheme: 'dark',
		// Without it, Share cannot copy and shows the address of this server.
		permissions: ['clipboard-read', 'clipboard-write']
	});
	await context.addInitScript(
		([ratio]) => {
			if (window === window.top) return;
			Object.defineProperty(window, 'devicePixelRatio', { get: () => ratio });
			// The app draws a 3D board coarse where no GPU is, and opens it flat. A film has the time.
			const give = HTMLCanvasElement.prototype.getContext;
			HTMLCanvasElement.prototype.getContext = function (kind, options) {
				return give.call(this, kind, options && { ...options, failIfMajorPerformanceCaveat: false });
			};
			const read = WebGL2RenderingContext.prototype.getParameter;
			WebGL2RenderingContext.prototype.getParameter = function (name) {
				const value = read.call(this, name);
				return name === 0x9246 || name === this.RENDERER ? 'Film' : value;
			};
		},
		[Math.min(4, scale * widest * nearest)]
	);
	const page = await context.newPage();
	page.on('pageerror', (error) => log(`page error: ${error.message}`));
	page.on('console', (message) => message.type() === 'error' && log(`console: ${message.text()}`));

	// What the page is still waiting for: a frame is not taken while something is on its way, or
	// it would come in the middle of the film at a moment that depends on the machine.
	const coming = new Set();
	page.on('request', (request) => coming.add(request));
	for (const event of ['requestfinished', 'requestfailed']) page.on(event, (request) => coming.delete(request));
	async function arrived() {
		const until = Date.now() + 30_000;
		while (coming.size > 0 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 15));
	}

	await page.clock.install({ time: new Date('2027-01-04T09:00:00Z') });
	await page.goto(STAGE);
	await page.waitForFunction(() => window.__stage);
	await page.evaluate((values) => window.__stage.set(values), {
		shape,
		width: form.width,
		height: form.height,
		foot: scene.foot === false ? 0 : form.foot,
		words: { box: scene.words ?? form.words, title: '', line: '', turn: 0 },
		screens,
		card: scene.card ?? null,
		pointer: { x: 0, y: 0, down: false, shown: false, kind: scene.touch ? 'finger' : 'arrow' }
	});
	if (scene.say) await page.evaluate((words) => window.__stage.say(...words), scene.say);

	for (const screen of screens) {
		screen.k = screen.box[2] / screen.size[0];
		screen.seen = { x: 0, y: 0, w: screen.size[0], h: screen.box[3] / screen.k };
		screen.page = await (await page.waitForSelector(`iframe[name="${screen.id}"]`)).contentFrame();
		await screen.page.waitForLoadState();
		if (!screen.plain) {
			await screen.page.locator('#drawing canvas').first().waitFor({ timeout: 120_000 });
			await screen.page.addScriptTag({ type: 'module', url: INSIDE });
			await screen.page.waitForFunction(() => window.__inside);
			await screen.page.waitForFunction(() => window.__inside.ready, null, { timeout: 120_000 });
			await screen.page.evaluate((sizes) => window.__inside.panels(sizes), { ...PANELS, ...scene.panels, ...screen.panels });
			const open = screen.open ?? (screen === screens[0] ? scene.open : null);
			if (open && open !== true) await screen.page.evaluate((what) => window.__inside.open(what), open);
		}
		await aim(screen);
	}
	await page.evaluate(() => Promise.all([...document.fonts].map((face) => face.load())));
	await page.waitForTimeout(400);
	if (scene.before) await scene.before(screens[0]?.page, page, screens);
	await page.waitForTimeout(300);
	await arrived();
	await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
	const cdp = await context.newCDPSession(page);

	// --- Places ------------------------------------------------------------------------------

	let active = screens[0];
	async function aim(screen) {
		const { seen, k, size } = screen;
		const s = (k * size[0]) / seen.w;
		await page.evaluate(([id, ...rest]) => window.__stage.look(id, ...rest), [screen.id, s, seen.x, seen.y]);
	}
	/** From a place in the window to one on the stage. */
	const onStage = ({ x, y }, screen = active) => {
		if (!screen) return { x, y };
		const s = screen.box[2] / screen.seen.w;
		return { x: screen.box[0] + (x - screen.seen.x) * s, y: screen.box[1] + (y - screen.seen.y) * s };
	};

	/** Where a target is, in pixels of its window: its middle, and its size. */
	async function locate(target) {
		if (target.of) {
			const found = await locate(target.of);
			return { ...found, x: found.x + target.dx, y: found.y + target.dy };
		}
		if (target.spot) return { x: target.spot[0] * active.size[0], y: target.spot[1] * (active.box[3] / active.k), w: 0, h: 0 };
		if (typeof target === 'function') {
			const found = target(active.page).first();
			return found.evaluate(
				(element) => {
					const { left, top, width, height } = element.getBoundingClientRect();
					return { x: left + width / 2, y: top + height / 2, w: width, h: height };
				},
				null,
				{ timeout: 8000 }
			);
		}
		return active.page.evaluate((spec) => window.__inside.locate(spec), target);
	}

	// --- The hand ----------------------------------------------------------------------------

	const pointer = { x: 0, y: 0, from: null, to: null, start: 0, frames: 0, down: false, shown: false };
	if (active) Object.assign(pointer, { x: active.size[0] * 0.55, y: (active.box[3] / active.k) * 1.05 });
	const show = () => {
		const { x, y } = onStage(pointer);
		return page.evaluate((values) => window.__stage.point(values), { x, y, down: pointer.down, shown: pointer.shown });
	};
	const touch = (type) => {
		const { x, y } = onStage(pointer);
		return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
	};
	async function carry() {
		const { x, y } = onStage(pointer);
		if (!scene.touch) await page.mouse.move(x, y);
		else if (pointer.down) await touch('touchMove');
	}

	const tweens = new Set();
	const tween = (seconds, now, each) => tweens.add({ start: now, frames: Math.max(1, Math.round(seconds * fps)), each });

	const actions = {
		say: (now, ...words) => page.evaluate((said) => window.__stage.say(...said), words),
		beat: (now, name) => page.evaluate((said) => void window.__stage.beat(said), name),
		sound: () => {},
		do: (now, play) => play(page, active?.page, screens),
		async until(now, target, timeout) {
			await target(active.page).first().waitFor({ timeout });
			await arrived();
		},
		at(now, id) {
			const held = onStage(pointer);
			active = screens.find((screen) => screen.id === id);
			const s = active.box[2] / active.seen.w;
			pointer.x = (held.x - active.box[0]) / s + active.seen.x;
			pointer.y = (held.y - active.box[1]) / s + active.seen.y;
		},
		pointer: async (now, shown) => {
			pointer.shown = shown;
			await show();
		},
		async move(now, target, seconds) {
			const to = await locate(target);
			const from = { x: pointer.x, y: pointer.y };
			pointer.shown = true;
			tween(seconds, now, async (p) => {
				pointer.x = mix(from.x, to.x, glide(p));
				pointer.y = mix(from.y, to.y, glide(p));
				await carry();
			});
		},
		async down(now, button = 'left') {
			// Nearer, a button can be out of the picture: the press would go to what is there instead.
			const { x, y } = onStage(pointer);
			const [left, top, width, height] = active?.box ?? [0, 0, form.width, form.height];
			if (x < left || y < top || x > left + width || y > top + height) throw new Error('what it presses is out of the picture');
			pointer.down = true;
			if (scene.touch) await touch('touchStart');
			else {
				// The window may have moved under a hand that did not.
				await carry();
				await page.mouse.down({ button });
			}
			await show();
		},
		async up(now, button = 'left') {
			pointer.down = false;
			if (scene.touch) await touch('touchEnd');
			else await page.mouse.up({ button });
			await show();
		},
		async fingers(now, about, { turn, spread, tilt, gap }, seconds) {
			const centre = await locate(about);
			const at = (p) => {
				const angle = (-60 + turn * p) * (Math.PI / 180);
				const far = (gap / 2) * (1 + (spread - 1) * p);
				return [1, -1].map((side) => onStage({ x: centre.x + side * far * Math.cos(angle), y: centre.y + tilt * p + side * far * Math.sin(angle) }));
			};
			const send = async (type, pair) => {
				await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : pair.map(({ x, y }, id) => ({ x, y, id: id + 1 })) });
				await page.evaluate((values) => window.__stage.point(values), { ...pair[0], other: pair[1], down: type !== 'touchEnd', shown: type !== 'touchEnd' });
			};
			pointer.shown = false;
			await send('touchStart', at(0));
			tween(seconds, now, async (p) => {
				await send('touchMove', at(glide(p)));
				if (p < 1) return;
				await send('touchEnd', at(1));
				await page.evaluate(() => window.__stage.point({ other: null }));
			});
		},
		key: (now, name) => page.keyboard.press(name),
		wheel(now, pixels, seconds) {
			let gone = 0;
			tween(seconds, now, async (p) => {
				const next = Math.round(pixels * glide(p));
				await page.mouse.wheel(0, next - gone);
				gone = next;
			});
		},
		async look(now, target, zoom, seconds) {
			const screen = active;
			const whole = { w: screen.size[0], h: screen.box[3] / screen.k };
			const w = whole.w / zoom;
			const h = whole.h / zoom;
			const centre = target ? await locate(target) : { x: whole.w / 2, y: whole.h / 2 };
			const inside = (at, part, all) => Math.min(Math.max(at - part / 2, 0), all - part);
			const to = { x: inside(centre.x, w, whole.w), y: inside(centre.y, h, whole.h), w, h };
			const from = screen.seen;
			tween(seconds, now, async (p) => {
				const e = glide(p);
				screen.seen = { x: mix(from.x, to.x, e), y: mix(from.y, to.y, e), w: mix(from.w, to.w, e), h: mix(from.h, to.h, e) };
				await aim(screen);
			});
		}
	};

	// --- The frames --------------------------------------------------------------------------

	const first = Math.round(scene.rolled * fps);
	const end = Math.min(first + Math.round(scene.length * fps), first + last + 1);
	let next = 0;
	for (let now = 0; now < end; now++) {
		while (next < scene.cues.length && Math.round(scene.cues[next][0] * fps) <= now) {
			const [at, action, ...rest] = scene.cues[next++];
			try {
				await actions[action](now, ...rest);
			} catch (cause) {
				throw new Error(`${scene.name} at ${at.toFixed(2)} s, ${action}: ${cause.message}`, { cause });
			}
		}
		for (const each of tweens) {
			const p = Math.min(1, (now - each.start + 1) / each.frames);
			await each.each(p);
			if (p >= 1) tweens.delete(each);
		}
		if (pointer.shown) await show();
		// The clock of the page counts whole milliseconds, and a frame is not one: none is lost.
		const ms = Math.round(((now + 1) * 1000) / fps) - Math.round((now * 1000) / fps);
		await page.clock.runFor(ms);
		if (coming.size > 0) await arrived();
		await page.evaluate(step, ms);

		const index = now - first;
		const kept = index >= 0 && wanted(index);
		// The page lays itself out when a frame is drawn, and what follows a change of size waits
		// for that. A frame that is not kept is drawn all the same, one pixel of it.
		const { data } = await cdp.send('Page.captureScreenshot', {
			format: 'png',
			optimizeForSpeed: true,
			...(kept ? {} : { clip: { x: 0, y: 0, width: 1, height: 1, scale: 1 } })
		});
		if (kept) await frame(Buffer.from(data, 'base64'), index);
	}
	await context.close();
}
