// Where things are in the app, and how a hand does them. THE ONE FILE TO CHANGE when the app
// looks different: a score says `on.run` or `toBreadboard(s)`, never a place or a class.
//
// A target is a function of the page of the app that gives a Playwright locator, by role and
// label; or a thing on the canvas, by its name: `{ pin: 'R1.a' }`, `{ part: 'R1' }`,
// `{ hole: 'c15' }`, `{ world: [x, y] }`. `near(target, dx, dy)` is a place beside one.

const button = (name) => (app) => app.getByRole('button', { name, exact: typeof name === 'string' });
const inGroup = (group, name) => (app) => app.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true });

export const near = (target, dx, dy) => ({ of: target, dx, dy });
/** A part of the window: `[0.5, 0.5]` is its middle. */
export const spot = (fx, fy) => ({ spot: [fx, fy] });

export const on = {
	// --- The run
	run: (app) => app.getByTitle(/^(Run from the start|Stop and hold the screen)/),
	window: (app) => app.getByRole('textbox', { name: 'Timebase' }),
	reset: button('Reset'),
	speed: (name) => inGroup('Sweep speed', name),

	// --- The parts
	parts: (app) => app.getByRole('navigation', { name: 'Phone controls' }).getByRole('button', { name: 'Parts', exact: true }),
	details: (app) => app.getByRole('navigation', { name: 'Phone controls' }).getByRole('button', { name: 'Details', exact: true }),
	closePanel: button('Close the panel'),
	find: (app) => app.getByRole('searchbox', { name: 'Find a part' }),
	palette: (app) => app.getByRole('tabpanel'),
	examples: (app) => app.getByRole('tab', { name: 'Examples' }),
	field: (label) => (app) => app.getByRole('textbox', { name: label, exact: true }),

	// --- The views
	breadboard: (app) => app.getByRole('button', { name: 'Make a breadboard', exact: true }).or(app.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name: 'Board', exact: true })),
	schematic: inGroup('View', 'Schematic'),
	in3d: inGroup('Board drawing', '3D'),
	flat: inGroup('Board drawing', 'Flat'),
	camera: (name) => inGroup('Camera', name),
	drawing: (app) => app.locator('#drawing'),

	// --- The sketch and its debugger
	sketch: (app) => app.getByRole('textbox', { name: 'Arduino sketch' }),
	compile: button('Compile'),
	compiled: (app) => app.getByRole('status').filter({ hasText: /^Compiled [\d,]+ bytes in/ }),
	debug: button('Debug'),
	debugger: (app) => app.locator('[data-debugger]'),
	stopAt: (line) => button(`Stop at line ${line}`),
	goOn: (app) => app.locator('[data-debugger]').getByRole('button', { name: /^(Run|Continue)$/ }),
	over: (app) => app.locator('[data-debugger]').getByRole('button', { name: 'Over', exact: true }),
	into: (app) => app.locator('[data-debugger]').getByRole('button', { name: 'Into', exact: true }),
	line: (app) => app.locator('[data-debugger] [aria-current="step"]'),
	variable: (name) => (app) => app.locator('[data-debugger]').getByText(name, { exact: true }).last(),

	// --- The scope
	plot: (app) => app.getByLabel('Scope traces', { exact: true }),
	tool: (name) => (app) => app.locator('.bottom').getByRole('button', { name, exact: true }),
	decoder: (app) => app.getByRole('region', { name: 'Decoder' }),
	bus: (name) => (app) => app.getByRole('region', { name: 'Decoder' }).getByRole('button', { name }),
	bytes: (app) => app.getByRole('list', { name: 'Decoded bytes' }),
	byte: (nth) => (app) => app.getByRole('list', { name: 'Decoded bytes' }).getByRole('button').nth(nth),
	cursors: (app) => app.getByRole('region', { name: 'Cursors' }),
	xy: (app) => app.getByRole('region', { name: 'XY display' }),
	xyPlot: (app) => app.getByLabel('XY plot'),

	// --- The instruments
	pattern: (app) => app.getByRole('group', { name: 'Pattern', exact: true }),
	step: (line, nth) => button(`${line}, step ${nth}`),
	curves: (app) => app.getByTestId('tracer-plot'),
	gain: (app) => app.getByTestId('tracer-gain'),

	// --- What it says
	checks: (app) => app.getByText(/Check the (wiring|board)/),
	share: (app) => app.getByRole('button', { name: /^Share/ }),
	text: (text) => (app) => app.getByText(text).first()
};

// --- Gestures: what takes more than one press. `s` is the scene being written. --------------

/** A part found by its name and put down. */
export function place(s, name, where, { turn = false, gap = 0.055, travel = 0.5 } = {}) {
	if (s.touch) {
		s.press(on.parts, { travel: 0.35 });
		s.wait(0.25);
		s.press(on.find, { travel: 0.3 });
	} else s.key('/');
	s.wait(0.12);
	s.type(name, gap);
	s.wait(0.2);
	s.key('Enter');
	s.wait(0.08);
	s.move(where, travel);
	if (turn) s.key('r');
	s.wait(0.08);
	s.press();
}

/** A wire, from pin to pin. */
export function wire(s, from, to, { reach = 0.35, travel = 0.45 } = {}) {
	s.drag(from, to, { reach, travel });
}

/** In the sketch box, which has the focus: pick a word, to type another over it. `after` is what stands before it. */
export const pickWord = (s, after, word) =>
	s.do((page, app) =>
		on.sketch(app).evaluate(
			(box, [after, word]) => {
				const at = box.value.indexOf(after + word) + after.length;
				box.setSelectionRange(at, at + word.length);
				box.scrollTop = 0;
			},
			[after, word]
		)
	);

/** From the drawing to the breadboard, and back: one press each way. */
export const toBreadboard = (s, options) => s.press(on.breadboard, { cue: 'board', ...options });
export const toSchematic = (s, options) => s.press(on.schematic, { cue: 'board', ...options });

/** Go and read what the app says is wrong. On a phone it is behind a button. */
export function readChecks(s, zoom) {
	if (s.touch) {
		s.look(null, 1, 0.4);
		s.press(on.details, { travel: 0.4 });
		s.hidePointer();
		s.wait(0.4);
	}
	s.look(on.checks, s.touch ? 1.25 : zoom, 1);
}

// --- Before a scene: what is set up with nobody watching. `app` is the page of the app. -----

/** Compile what is in the sketch box of the part that is picked. */
export async function compiled(app, sketch) {
	if (sketch !== undefined) await on.sketch(app).fill(sketch);
	await on.compile(app).click();
	await on.compiled(app).waitFor({ timeout: 300_000 });
}

/** The debugger open on a sketch, which it compiles first. */
export async function debugging(app, name, sketch) {
	await pick(app, name);
	await compiled(app, sketch);
	await on.debug(app).click();
	await on.debugger(app).waitFor();
}

/** The logic analyzer, reading the bus whose line is named. `window` is a shorter one for the scope, to see its bits. */
export async function decoding(app, bus, window) {
	if (window) await on.window(app).fill(window).then(() => on.window(app).press('Enter'));
	await on.tool('decode')(app).click();
	await on.bus(bus)(app).click();
}

/** Show a breadboard as `3d` or `flat`, and wait until it is drawn. */
export async function shown(app, render) {
	await app.evaluate((value) => window.__inside.app.setBoardRender(value), render);
	await app.locator(render === '3d' ? 'canvas[data-layer="three"][data-frames]' : 'canvas[data-layer="board"]').waitFor({ timeout: 60_000 });
}

/** The camera of the 3D view nearer, from where it stands: `times` as near. */
export const nearer = (app, times) =>
	app.evaluate((factor) => {
		window.__editor3d.rig.dolly(1 / factor);
	}, times);

/** Pick a part, with nobody seen to press it. */
export const pick = (app, name) =>
	app.evaluate((wanted) => {
		const { app } = window.__inside;
		app.selection = [app.schematic.instances.find((each) => each.name === wanted).id];
	}, name);
