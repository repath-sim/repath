// Nearly silent: no music. A room, and the small things that are done in it, each as soft as it is when
// somebody is at a bench.
export function quiet(desk, { cues, duration, scenes }) {
	const near = (amount) => 1 + amount * desk.random();
	/** Something small is touched: a body that rings for an instant, and the skin of the touch. */
	function tap(at, { body = 300, gain = 0.1, pan = 0, ring = 0.018, skin = 0.5 } = {}) {
		const pitch = 69 + 12 * Math.log2((body * near(0.05)) / 440);
		desk.note(at, pitch, { gain, pan, attack: 0.002, tones: [[1, 1, ring], [2.7, 0.35, ring * 0.6], [4.3, 0.12, ring * 0.4]] }); // prettier-ignore
		desk.noise(at, 0.06, { gain: gain * skin * 2, pan, low: 500, high: 2200, attack: 0.001, ring: 0.008 });
	}
	// A part goes into the board: its legs, and then the board under it.
	function land(at, gain = 0.11, pan = 0) {
		tap(at, { body: 620, gain: gain * 0.4, pan, ring: 0.008 });
		tap(at + 0.028, { body: 190, gain, pan, ring: 0.035, skin: 0.3 });
	}
	// Air that comes up and goes, with a low fifth in it that is hardly a note.
	function rise(at, up, down, gain = 1) {
		desk.noise(at, up + down, { gain: 0.16 * gain, low: 120, high: 700, attack: up, release: down });
		for (const [midi, level] of [[50, 0.05], [57, 0.035], [62, 0.018]]) desk.held(at, midi, up, { gain: level * gain, attack: up, release: down, tones: [1, 0.3, 0.1] }); // prettier-ignore
	}

	const does = {
		// A switch: down, and up.
		press(at, pan) {
			tap(at, { body: 260, gain: 0.075, pan });
			tap(at + 0.09, { body: 390, gain: 0.035, pan, ring: 0.01 });
		},
		lift: (at, pan) => tap(at, { body: 480, gain: 0.03, pan, ring: 0.01 }),
		land: (at, pan) => land(at, 0.11, pan),
		key: (at) => tap(at, { body: 340 * near(0.15), gain: 0.03, ring: 0.01 }),
		tick: (at, pan) => tap(at, { body: 420, gain: 0.03, pan, ring: 0.01 }),
		// The parts land one after the other, and not in time.
		board(at) {
			[0.05, 0.17, 0.25, 0.4, 0.49, 0.66].forEach((late, i) => land(at + late, 0.1 - i * 0.008, -0.35 + i * 0.14));
		},
		// A relay: the contact, and its spring.
		good(at) {
			tap(at + 0.05, { body: 540, gain: 0.07, ring: 0.014, pan: 0.15 });
			tap(at + 0.073, { body: 330, gain: 0.05, ring: 0.022, pan: 0.15 });
		},
		// It goes out with a breath.
		burn(at) {
			tap(at, { body: 170, gain: 0.1, ring: 0.05 });
			desk.noise(at + 0.01, 1.3, { gain: 0.35, low: 250, high: 1100, attack: 0.02, ring: 0.3, pan: 0.1 });
		},
		// Two knocks, as on a table.
		bad(at) {
			tap(at, { body: 210, gain: 0.08, ring: 0.03 });
			tap(at + 0.17, { body: 210, gain: 0.06, ring: 0.03 });
		},
		// A knob that goes to its next place.
		word: (at) => tap(at, { body: 240, gain: 0.045, ring: 0.022, skin: 0.3 }),
		home: () => {}
	};
	cues.forEach(({ t, name }, i) => does[name]?.(t, (i % 2 ? 0.12 : -0.12) * (name !== 'key')));

	// The room itself.
	desk.noise(0, duration, { gain: 0.03, pan: -0.4, low: 60, high: 420, attack: 1.5, release: 1.5 });
	desk.noise(0, duration, { gain: 0.03, pan: 0.4, low: 60, high: 420, attack: 1.5, release: 1.5 });
	for (const { chapter, start, length } of scenes) {
		if (chapter === 'opening') rise(start, 1.25, 1.9);
		if (chapter === 'end') rise(Math.max(0, start - 0.5), 1.1, length - 0.7, 1.1);
	}

	desk.darken(3200);
	desk.room({ wet: 0.16, size: 0.25, damp: 0.5 });
	// About -30 LUFS: brought up to the level of the other two, it would be loud clicks and a hiss. A fixed
	// boost, so that a switch is as loud in a short video as in the film.
	desk.finish({ boost: 4, top: -6, fadeIn: 0.8, fadeOut: 1.4 });
}
