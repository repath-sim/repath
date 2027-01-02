// The state of the stage. The recorder writes it through `window.__stage`, and each piece of
// the page shows what it says. Nothing here knows a score.

export const stage = $state({
	shape: 'wide',
	width: 1280,
	height: 720,
	/** Where the words go, and the strip under the windows on a tall film. */
	words: { box: [0, 0, 0, 0], title: '', line: '', turn: 0 },
	foot: 0,
	/** Each window: `{ id, url, size: [w, h], box: [x, y, w, h], device }`. */
	screens: [],
	/** What stands in place of the windows, or beside them: `{ name, props }`. */
	card: null,
	/** The moments of the card that have come. */
	beats: [],
	pointer: { x: 0, y: 0, down: false, shown: false, kind: 'arrow', other: null },
	fade: 0
});

export const at = (name) => stage.beats.includes(name);

if (typeof window !== 'undefined') {
	window.__stage = {
		stage,
		set: (values) => Object.assign(stage, values),
		say(title, line = '') {
			stage.words = { ...stage.words, title, line, turn: stage.words.turn + 1 };
		},
		beat: (name) => at(name) || stage.beats.push(name),
		/** The part of a window that is seen: its scale, and the corner of it that is at the corner of its box. */
		look(id, scale, x, y) {
			document.querySelector(`[data-screen="${id}"] iframe`).style.transform = `scale(${scale}) translate(${-x}px, ${-y}px)`;
		},
		screen: (id, values) => Object.assign(stage.screens.find((each) => each.id === id), values),
		point: (values) => Object.assign(stage.pointer, values)
	};
}
