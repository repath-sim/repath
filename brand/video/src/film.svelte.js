// The state of the film: how far the score has come. Each part of the page asks `at(name)` and
// shows what that moment brings; the recorder moves it with `window.__beat(name)`.
import { ensureEngine } from '$lib/engine';
import { layout } from '$lib/layout.svelte';
import { definitionFor, pinPosition } from '$lib/schematic/model';
import { app } from '$lib/state.svelte';
import { cues } from '../score.mjs';

/** The beats of the score, in order. */
export const beats = cues.filter(([, [action]]) => action === 'beat').map(([, [, name]]) => name);

export const film = $state({ index: -1, dim: false });

function indexOf(name) {
	const index = beats.indexOf(name);
	if (index < 0) throw new Error(`No beat named ${name}`);
	return index;
}

/** The moment `name` has come. */
export const at = (name) => film.index >= indexOf(name);

/** From `from` until `until` comes. */
export const during = (from, until) => at(from) && !at(until);

/** The last of `names` that has come, or nothing. */
export const latest = (names) => names.findLast((name) => at(name));

// --- What the recorder asks of the page ---------------------------------------------------

const editor = () => window.__repath.editor;
const canvas = () => document.querySelector('#drawing canvas').getBoundingClientRect();

/** A place on the drawing, in pixels of the frame. */
function onScreen(world) {
	const box = canvas();
	const { x, y } = editor().viewport.toScreen(world);
	return [box.left + x, box.top + y];
}

const named = (name) => {
	const instance = app.schematic.instances.find((each) => each.name === name);
	if (!instance) throw new Error(`No part named ${name}`);
	return instance;
};

/** Where a thing on the canvas is: `{ pin: 'R1.a' }`, `{ part: 'R1' }` or `{ world: [x, y] }`. */
function locate(spec) {
	if (spec.world) return onScreen({ x: spec.world[0], y: spec.world[1] });
	if (spec.part) return onScreen(named(spec.part));
	const [name, pinName] = spec.pin.split('.');
	const instance = named(name);
	const pin = definitionFor(instance).pins.find((each) => each.name === pinName);
	if (!pin) throw new Error(`${name} has no pin ${pinName}`);
	return onScreen(pinPosition(instance, pin));
}

/** The drawing, framed: `scale` screen pixels per unit, with the world point `centre` in the middle. */
function frame(scale, centre) {
	const box = canvas();
	const view = editor().viewport;
	view.scale = scale;
	view.x = box.width / 2 - centre[0] * scale;
	view.y = box.height / 2 - centre[1] * scale;
	editor().invalidateAll();
}

// What the film asks of the app directly: the scene a chapter opens on. What a chapter then
// does is done with the pointer and the keys.
const call = {
	/** The first chapter opens on a source and its ground, and nothing else. */
	source() {
		app.clear();
		const source = app.place('vsource', 100, 200);
		for (const [key, value] of Object.entries({ waveform: 'pulse', value: 5, frequency: 500, duty: 0.5 }))
			app.setParam(source.id, key, value);
		app.place('ground', 100, 300);
		app.addWire(100, 230, 100, 290);
		app.setStopTime(5e-3);
		app.selection = [];
		frame(1.6, [200, 225]);
	},
	/**
	 * Another circuit in the window: one of the examples the app ships with. It is fitted to the
	 * canvas as the app fits it, or framed by hand where the film looks at a part of it.
	 */
	open(id, { fit = [56, 1.9], frame: framing, scope = true } = {}) {
		app.stop();
		app.loadExample(id);
		app.selection = [];
		layout.scopeOpen = scope;
		// The canvas takes its new size first, and tells the editor a frame later.
		const place = () => (framing ? frame(...framing) : editor().fit(...fit));
		setTimeout(place, 50);
		setTimeout(place, 120);
	},
	dim(on) {
		film.dim = on;
	},
	frame
};

if (typeof window !== 'undefined') {
	window.__beat = (name) => (film.index = Math.max(film.index, indexOf(name)));
	// In a browser, with no recorder: `?at=name` shows the page as it is at that beat.
	const start = new URLSearchParams(location.search).get('at');
	if (start) film.index = indexOf(start);

	const handle = (window.__film = { ready: false, locate, call });
	// The film begins when the app is up, its engine is loaded and its window is laid out.
	layout.resize('left', 200);
	layout.resize('right', 224);
	layout.resize('scope', 232);
	const up = () =>
		window.__repath ? Promise.resolve() : new Promise((resolve) => requestAnimationFrame(() => up().then(resolve)));
	Promise.all([ensureEngine(), document.fonts.ready, up()]).then(() => {
		call.source();
		handle.ready = true;
	});
}
