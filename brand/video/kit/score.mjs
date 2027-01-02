// How a score is written. A video is a list of scenes, and each scene is a circuit, a few words
// and a hand. Every scene starts from nothing, so they are rendered in any order, side by side.
//
//   export default video({ title, scenes: [
//     scene('run', { open: { example: 'rc-lowpass' }, say: ['Run it.'] }, (s) => {
//       s.press(on.run);
//       s.wait(3);
//     })
//   ] });
//
// What a scene does goes on a clock of its own: each step starts where the one before it ended.

/** The two shapes. Sizes are in units of the stage; `scale` makes pixels of them. */
export const SHAPES = {
	wide: { width: 1280, height: 720, scale: 1.5, words: [0, 0, 1280, 112], foot: 0, box: [0, 112, 1280, 608], size: [1280, 608] },
	tall: { width: 540, height: 960, scale: 2, words: [0, 0, 540, 204], foot: 62, box: [0, 204, 540, 694], size: [412, 530] }
};
export const FPS = 60;

export const video = (spec) => ({ tempo: 100, ...spec });
export const scene = (name, setup, play) => ({ name, setup, play });

class Take {
	t = 0;
	rolled = 0;
	cues = [];

	constructor(shape, touch) {
		this.shape = shape;
		this.tall = shape === 'tall';
		this.touch = touch;
	}

	cue(action, ...rest) {
		this.cues.push([this.t, action, ...rest]);
		return this;
	}

	/** The film starts here: what comes before is done, and not recorded. */
	roll() {
		this.rolled = this.t;
	}
	wait(seconds) {
		this.t += seconds;
	}
	/** Something that goes on at the same time: the clock is where it was when it is done. */
	also(play) {
		const t = this.t;
		play(this);
		this.t = t;
	}
	say(title, line) {
		this.cue('say', title, line);
	}
	/** A moment of a card; and a sound, if it has one: see `kit/sound.mjs`. */
	beat(name, sound) {
		this.cue('beat', name);
		if (sound) this.cue('sound', sound);
	}
	sound(name, ...rest) {
		this.cue('sound', name, ...rest);
	}
	/** Something asked of the app or of the stage: `(page, app) => …`. */
	do(play) {
		this.cue('do', play);
	}
	/** The film stands still, however long it takes this machine, until the target is there. */
	until(target, timeout = 300_000) {
		this.cue('until', target, timeout);
	}

	move(target, seconds = 0.6) {
		this.cue('move', target, seconds);
		this.t += seconds + 0.03;
	}
	/** Go there and press. With no target, press where the pointer is. */
	press(target, { travel = 0.55, hold = 0.09, cue = 'press' } = {}) {
		if (target) this.move(target, travel);
		this.cue('down');
		this.cue('sound', cue);
		this.t += hold;
		this.cue('up');
		this.t += 0.05;
	}
	drag(from, to, { reach = 0.4, travel = 0.5, button = 'left', quiet = false } = {}) {
		if (from) this.move(from, reach);
		this.cue('down', button);
		if (!quiet) this.cue('sound', 'lift');
		this.t += 0.05;
		this.move(to, travel);
		this.t += 0.06;
		this.cue('up', button);
		if (!quiet) this.cue('sound', 'land');
	}
	key(name) {
		this.cue('key', name);
		if (name.length === 1) this.cue('sound', 'key');
		else if (name === 'Enter') this.cue('sound', 'press');
		this.t += 0.03;
	}
	type(text, gap = 0.055) {
		for (const letter of text) {
			this.cue('key', letter === '\n' ? 'Enter' : letter);
			this.cue('sound', 'key');
			this.t += gap;
		}
	}
	wheel(pixels, seconds) {
		this.cue('wheel', pixels, seconds);
		this.t += seconds;
	}
	/** Two fingers on the glass, about a target: `turn` degrees around it, and `spread` times as far apart. */
	fingers(about, { turn = 0, spread = 1, tilt = 0, seconds = 1.5, gap = 110 } = {}) {
		this.cue('fingers', about, { turn, spread, tilt, gap }, seconds);
		this.t += seconds + 0.1;
	}
	/** The camera goes nearer: `zoom` times as near, with the target in the middle. With no target, the whole window. */
	look(target, zoom = 1, seconds = 0.9) {
		this.cue('look', target, zoom, seconds);
		this.t += seconds;
	}
	/** The next steps are in another window of the stage. */
	at(screen) {
		this.cue('at', screen);
	}
	hidePointer() {
		this.cue('pointer', false);
	}
}

/** A video in one shape, with each scene on its own clock and its place in the whole. */
export function plan(spec, shape) {
	let start = 0;
	const scenes = spec.scenes
		.filter(({ setup }) => !setup.only || setup.only === shape)
		.map(({ name, setup, play }, index) => {
			const given = { ...setup, ...setup[shape] };
			const touch = given.touch ?? shape === 'tall';
			const take = new Take(shape, touch);
			play(take);
			// A cut falls on the pulse of the sound, so a scene lasts a whole number of half beats.
			const half = 30 / spec.tempo;
			const length = Math.ceil((take.t - take.rolled) / half - 1e-6) * half;
			const planned = { index, name, ...given, touch, cues: take.cues.sort((a, b) => a[0] - b[0]), rolled: take.rolled, length, start };
			start += length;
			return planned;
		});
	return { ...spec, shape, scenes, length: start };
}
