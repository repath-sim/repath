// What the recorder asks of the app that no button gives: to open a circuit, and where a thing
// that is drawn on a canvas is. It is put in the page of the app, and shares its modules.
//
// Everything that has a name on the screen is found by that name, in `kit/app.mjs`, not here.
import { partBody } from '$lib/breadboard/draw';
import { parseHole, holeOffset } from '$lib/breadboard/board';
import { layTable } from '$lib/breadboard/table';
import { BOARD_TOP, toScene } from '$lib/breadboard/three/space';
import { loadBoards, loadEverything } from '$lib/schematic/board-loader';
import { definitionFor, pinPosition } from '$lib/schematic/model';
import { ensureEngine } from '$lib/engine';
import { layout } from '$lib/layout.svelte';
import { app } from '$lib/state.svelte';

const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
const point = (box, at) => ({ x: box.left + at.x, y: box.top + at.y, w: 0, h: 0 });

const named = (name) => {
	const instance = app.schematic.instances.find((each) => each.name === name);
	if (!instance) throw new Error(`No part named ${name}. There are: ${app.schematic.instances.map((each) => each.name).join(' ')}`);
	return instance;
};

/** A place on the sheet or on the table, in pixels of the page. */
function onScreen(world, height = BOARD_TOP) {
	const stage = document.querySelector('canvas[data-layer="three"]');
	if (stage) {
		const at = window.__editor3d.rig.project(toScene(world, height));
		return point(stage.getBoundingClientRect(), at);
	}
	return point(rect('#drawing canvas, [data-layer]'), window.__repath.editor.viewport.toScreen(world));
}

/** `{ pin: 'R1.a' }`, `{ part: 'R1' }`, `{ hole: 'c15' }` or `{ world: [x, y] }`. `up` is in units over the board, in 3D. */
function locate(spec) {
	if (spec.world) return onScreen({ x: spec.world[0], y: spec.world[1] }, spec.up);
	const onBoard = app.breadboard && app.boardView === 'board';
	if (spec.hole) {
		if (!parseHole(spec.hole)) throw new Error(`No hole ${spec.hole}`);
		const board = app.breadboard.boards[spec.board ?? 0];
		const offset = holeOffset(spec.hole);
		return onScreen({ x: board.x + offset.x, y: board.y + offset.y }, spec.up);
	}
	const [name, pinName] = (spec.pin ?? spec.part).split('.');
	const instance = named(name);
	if (onBoard) {
		const placement = app.breadboard.placements.find((each) => each.part === instance.id);
		const body = partBody(layTable(app.schematic, app.breadboard), placement, instance);
		if (!body) throw new Error(`${name} is not on the board`);
		const { x, y, w, h } = body.bounds;
		return onScreen({ x: x + w * (spec.fx ?? 0.5), y: y + h * (spec.fy ?? 0.5) }, spec.up ?? BOARD_TOP);
	}
	if (!spec.pin) return onScreen(instance);
	const pin = definitionFor(instance).pins.find((each) => each.name === pinName);
	if (!pin) throw new Error(`${name} has no pin ${pinName}. There are: ${definitionFor(instance).pins.map((each) => each.name).join(' ')}`);
	return onScreen(pinPosition(instance, pin));
}

window.__inside = {
	app,
	locate,
	ready: false,
	names: () => app.schematic.instances.map((each) => `${each.name}:${each.kind}`),
	async open({ example, circuit }) {
		if (example) {
			await import('$lib/examples');
			app.loadExample(example);
		} else {
			const text = JSON.stringify(circuit);
			await loadBoards(text);
			app.fromJSON(text);
		}
		app.selection = [];
	},
	/** Settings of the app that are somebody's own and not of the circuit: how big the panels are. */
	panels(sizes) {
		for (const [name, size] of Object.entries(sizes)) {
			if (name === 'scopeOpen') layout.scopeOpen = size;
			else layout.resize(name, size);
		}
	},
	set: (values) => Object.assign(app, values),
	/** The sheet, framed: `scale` pixels for a unit, with a point of it in the middle. */
	frame(scale, centre) {
		const box = rect('#drawing canvas');
		const { editor } = window.__repath;
		editor.viewport.scale = scale;
		editor.viewport.x = box.width / 2 - centre[0] * scale;
		editor.viewport.y = box.height / 2 - centre[1] * scale;
		editor.invalidateAll();
	},
	fit: (...args) => window.__repath.editor.fit(...args)
};

await Promise.all([ensureEngine(), loadEverything(), document.fonts.ready]);
window.__inside.ready = true;
