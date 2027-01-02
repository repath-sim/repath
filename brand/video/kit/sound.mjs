// The sound of a video, made from its score: a thing is heard on the frame where it happens.
//
// The voice is soft and tonal: a felt piano for what arrives, a small mallet for what answers a
// press, and nothing that clicks. A film opens on a step response, and it is heard as one: a
// note that rises, overshoots, rings and settles, along the curve the mark is drawn with.
// The piece walks a slow progression in F, a chord for each scene, over a quiet pulse that the
// cuts fall on, and ends where it began. Nothing in it is a recording.
import { FPS } from './score.mjs';

const RATE = 48000;

// The level of the whole piece at its loudest point, in dBFS.
const PEAK_DB = -5;

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// F2 41 · A2 45 · Bb2 46 · C3 48 · D3 50 · F3 53 · A3 57 · C4 60 · E4 64 · F4 65 · G4 67 · A4 69 · C5 72
/** The bass of each chord, and the rest of it. */
const CHORDS = {
	F: [41, [53, 57, 60, 64, 69]],
	Dm: [38, [50, 53, 57, 60, 64]],
	Bb: [46, [53, 58, 62, 65, 69]],
	C: [48, [55, 60, 64, 67]],
	Am: [45, [52, 57, 60, 64, 67]],
	Gm: [43, [55, 58, 62, 65, 69]]
};
const WALK = ['F', 'Dm', 'Bb', 'C', 'Am', 'Bb', 'Gm', 'C'];


/** The sound of a planned video, as a WAV file. */
export function soundOf({ scenes, length: DURATION, tempo }) {
	const LENGTH = Math.round(RATE * DURATION);
	// A fixed seed: the same film gives the same sound each time.
	let seed = 7;
	const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
	const vary = (amount) => 1 + random() * amount;

	const left = new Float32Array(LENGTH);
	const right = new Float32Array(LENGTH);
	function add(index, sample, pan) {
		if (index < 0 || index >= LENGTH) return;
		left[index] += sample * (1 - pan);
		right[index] += sample * (1 + pan);
	}

	// --- The voices ---------------------------------------------------------------------------

	// A felt piano: two sines a hair apart, a little of the octave and the twelfth that are gone
	// soon, and a slow start, as a hammer with felt on it has.
	function felt(at, midi, { gain = 0.5, pan = 0, length = 5, decay = 1.7 } = {}) {
		const frequency = hz(midi);
		const start = Math.round(at * RATE);
		const samples = Math.round(length * RATE);
		// A low note rings longer and a high one is softer, as on the instrument.
		const ring = decay * (1 + (60 - midi) / 60);
		const soft = Math.min(1, 1.25 - (midi - 60) / 60);
		for (let i = 0; i < samples; i++) {
			const t = i / RATE;
			const w = 2 * Math.PI * frequency * t;
			const voice =
				(Math.sin(w * 1.0007) + Math.sin(w * 0.9993)) * 0.5 +
				Math.sin(w * 2) * 0.2 * Math.exp(-t / 0.45) +
				Math.sin(w * 3) * 0.05 * Math.exp(-t / 0.2);
			const envelope = Math.min(1, t / 0.014) * Math.exp(-t / ring) * Math.min(1, (length - t) / 0.4);
			add(start + i, voice * envelope * gain * soft, pan);
		}
	}

	// A small mallet on wood: the note, and a hollow overtone that is gone in a few hundredths.
	function mallet(at, midi, { gain = 0.3, pan = 0, ring = 0.42 } = {}) {
		const frequency = hz(midi);
		const start = Math.round(at * RATE);
		const length = 1.8;
		for (let i = 0; i < length * RATE; i++) {
			const t = i / RATE;
			const w = 2 * Math.PI * frequency * t;
			const voice =
				Math.sin(w) * Math.exp(-t / ring) +
				Math.sin(w * 4) * 0.16 * Math.exp(-t / 0.05) +
				Math.sin(w * 2) * 0.1 * Math.exp(-t / 0.2);
			const envelope = Math.min(1, t / 0.004) * Math.min(1, (length - t) / 0.2);
			add(start + i, voice * envelope * gain, pan);
		}
	}

	// A held chord that comes in under the rest and lets go: warmth, never a line of its own.
	function pad(at, notes, length, gain = 0.06) {
		const start = Math.round(at * RATE);
		const release = 1.6;
		const samples = Math.round((length + release) * RATE);
		notes.forEach((midi, k) => {
			const frequency = hz(midi);
			for (let i = 0; i < samples; i++) {
				const t = i / RATE;
				const w = 2 * Math.PI * frequency * t;
				const envelope = t < length ? Math.min(1, t / 1.2) : Math.exp(-(t - length) / (release / 3));
				const voice = (Math.sin(w * 1.002) + Math.sin(w * 0.998)) * 0.5;
				add(start + i, voice * envelope * gain, (k - (notes.length - 1) / 2) * 0.15);
			}
		});
	}

	// A chord of the felt piano: the bass, and the rest rolled up from the bottom.
	function chord(at, bass, notes, { gain = 0.42, length = 6, decay = 2 } = {}) {
		felt(at, bass, { gain: gain * 1.6, length, decay });
		notes.forEach((midi, i) =>
			felt(at + (i + 1) * 0.06 * vary(0.2), midi, {
				gain,
				pan: (i - (notes.length - 1) / 2) * 0.12,
				length,
				decay
			})
		);
	}

	// --- The step response -------------------------------------------------------------------

	// The mark, as `page/Lockup.svelte` draws it: a line up, then five curves.
	const MARK = [
		[[36, 102], [36, 90], [36, 78], [36, 66]],
		[[36, 66], [36, 40], [42, 26], [50, 26]],
		[[50, 26], [58, 26], [59, 56], [67, 56]],
		[[67, 56], [75, 56], [75, 38], [82, 38]],
		[[82, 38], [89, 38], [89, 47], [96, 47]],
		[[96, 47], [103, 47], [101, 43], [108, 43]]
	]; // prettier-ignore
	const BASE = 102;
	const LEVEL = 43;

	// How high the trace is at each part of its length: 0 at the foot, 1 where it settles.
	const trace = (() => {
		const points = [];
		for (const [a, b, c, d] of MARK) {
			for (let k = 0; k <= 200; k++) {
				const u = k / 200;
				const v = 1 - u;
				const at = (i) => v ** 3 * a[i] + 3 * v * v * u * b[i] + 3 * v * u * u * c[i] + u ** 3 * d[i];
				points.push([at(0), at(1)]);
			}
		}
		let run = 0;
		const along = points.map(([x, y], i) => {
			if (i) run += Math.hypot(x - points[i - 1][0], y - points[i - 1][1]);
			return [run, (BASE - y) / (BASE - LEVEL)];
		});
		return (part) => {
			const target = Math.min(1, Math.max(0, part)) * run;
			const next = along.findIndex(([length]) => length >= target);
			return along[Math.max(0, next)][1];
		};
	})();

	// The curve the stroke is drawn on: `cubic-bezier(0.3, 0, 0.35, 1)`, solved for its time.
	function drawn(x) {
		const bezier = (u, p1, p2) => 3 * (1 - u) ** 2 * u * p1 + 3 * (1 - u) * u * u * p2 + u ** 3;
		let low = 0;
		let high = 1;
		for (let i = 0; i < 30; i++) {
			const middle = (low + high) / 2;
			if (bezier(middle, 0.3, 0.35) < x) low = middle;
			else high = middle;
		}
		return bezier((low + high) / 2, 0, 1);
	}

	// One note that follows the trace: an octave from its foot to the level it settles at.
	function response(at, from, { gain = 0.3, pan = 0, time = 1.1 } = {}) {
		const start = Math.round(at * RATE);
		const length = 4;
		let phase = 0;
		for (let i = 0; i < length * RATE; i++) {
			const t = i / RATE;
			const midi = from + 12 * trace(drawn(Math.min(1, t / time)));
			phase += (2 * Math.PI * hz(midi)) / RATE;
			const voice = Math.sin(phase) + Math.sin(phase * 2) * 0.1;
			const envelope =
				Math.min(1, t / 0.08) * Math.exp(-Math.max(0, t - time) / 0.9) * Math.min(1, (length - t) / 0.3);
			add(start + i, voice * envelope * gain, pan);
		}
	}

	// --- What each thing sounds like ---------------------------------------------------------

	let chordNow = CHORDS.F;
	let count = 0;
	/** The notes of the chord, going up and coming down as they are asked for. */
	const next = (above = 12) => {
		const [, notes] = chordNow;
		const way = [...notes, ...notes.slice(1, -1).reverse()];
		return way[count++ % way.length] + above;
	};
	const voicesOf = {
		press: (at) => mallet(at, next(), { gain: 0.3, pan: 0.1 * random() }),
		lift: (at) => mallet(at, next(), { gain: 0.24, pan: -0.15 }),
		land(at) {
			const note = next();
			mallet(at, note, { gain: 0.4, pan: 0.15 });
			felt(at, note - 24, { gain: 0.2, length: 2.5, decay: 0.9 });
		},
		// A typed letter is hardly heard: a short, low knock.
		key: (at) => mallet(at, 45, { gain: 0.05, ring: 0.05, pan: 0.1 * random() }),
		tick: (at) => mallet(at, next(12), { gain: 0.13, pan: 0.3 * random() }),
		// Something becomes another thing: the chord, rolled up two octaves.
		board(at) {
			mallet(at, next(), { gain: 0.3 });
			const [bass, notes] = chordNow;
			felt(at + 0.05, bass, { gain: 0.5, length: 5 });
			[...notes, ...notes.map((note) => note + 12)].forEach((note, i) => mallet(at + 0.1 + i * 0.045, note, { gain: 0.13 + i * 0.006, pan: -0.3 + i * 0.06 }));
		},
		// The answer: two high notes.
		good(at) {
			const [, notes] = chordNow;
			felt(at, notes.at(-1) + 12, { gain: 0.26, pan: 0.2, length: 3 });
			felt(at + 0.14, notes.at(-3) + 24, { gain: 0.2, pan: -0.1, length: 3 });
		},
		// Something breaks: a low note and the one beside it, which do not agree.
		bad(at) {
			felt(at, 36, { gain: 0.75, length: 3, decay: 1 });
			felt(at, 37, { gain: 0.5, length: 3, decay: 0.8 });
			mallet(at, 54, { gain: 0.3, ring: 0.12 });
		},
		word(at) {
			felt(at, chordNow[0] + 12, { gain: 0.36, length: 3 });
			mallet(at, next(), { gain: 0.24 });
		},
		level: (at) => felt(at, 41, { gain: 0.5, length: 6, decay: 2.6 }),
		trace: (at) => response(at, 57, { gain: 0.26 }),
		home(at) {
			felt(at, 29, { gain: 0.24, length: 6, decay: 3 });
			chord(at, 41, [48, 53, 57, 60, 64, 69, 76], { gain: 0.34, length: 6, decay: 3.2 });
		},
		high: (at, note = 81) => felt(at, note, { gain: 0.2, pan: 0.2, length: 4 })
	};

	// --- The piece -------------------------------------------------------------------------

	const beat = 60 / tempo;
	let pulse = 0;
	scenes.forEach((scene, i) => {
		chordNow = CHORDS[scene.chord ?? WALK[i % WALK.length]];
		count = 0;
		const [bass, notes] = chordNow;
		if (!scene.quiet) {
			chord(scene.start, bass, notes, { gain: 0.3, length: 5 });
			pad(scene.start, [bass, ...notes.slice(0, 3)], Math.max(0.5, scene.length - 0.4), 0.04);
			// The pulse: the chord, a note at a time, twice a beat.
			for (let t = 0; t < scene.length - 0.05; t += beat / 2, pulse++) {
				const note = notes[[0, 2, 1, 3, 2, 1, 3, 2][pulse % 8] % notes.length];
				felt(scene.start + t, note + (pulse % 4 === 3 ? 12 : 0), { gain: pulse % 2 ? 0.07 : 0.11, pan: pulse % 2 ? 0.35 : -0.35, length: 1.2, decay: 0.4 });
			}
		}
		for (const [at, action, name, ...rest] of scene.cues) {
			const t = at - scene.rolled;
			if (action !== 'sound' || t < 0) continue;
			if (!voicesOf[name]) throw new Error(`No sound named ${name}`);
			voicesOf[name](scene.start + Math.round(t * FPS) / FPS, ...rest);
		}
	});

	// --- The room --------------------------------------------------------------------------

	for (const [index, channel] of [left, right].entries()) {
		// A low-pass filter takes the edge off every note.
		let low = 0;
		const k = 1 - Math.exp((-2 * Math.PI * 2200) / RATE);
		for (let i = 0; i < LENGTH; i++) {
			low += k * (channel[i] - low);
			channel[i] = low;
		}
		// A small room: four combs and two all-pass filters, a little wider on one side than on the
		// other. Mixed low, it joins the notes; it never washes them.
		const wide = index ? 1.031 : 1;
		const wet = new Float32Array(LENGTH);
		for (const [time, feedback] of [[0.0297, 0.8], [0.0371, 0.78], [0.0411, 0.76], [0.0437, 0.74]]) {
			const delay = Math.round(time * wide * RATE);
			const line = new Float32Array(LENGTH);
			let damp = 0;
			for (let i = 0; i < LENGTH; i++) {
				const back = i >= delay ? line[i - delay] : 0;
				damp += 0.35 * (back - damp);
				line[i] = channel[i] + damp * feedback;
				wet[i] += back * 0.25;
			}
		}
		for (const time of [0.005, 0.0017]) {
			const delay = Math.round(time * wide * RATE);
			const through = new Float32Array(LENGTH);
			for (let i = 0; i < LENGTH; i++) {
				const back = i >= delay ? through[i - delay] : 0;
				through[i] = wet[i] + back * 0.5;
				wet[i] = back - through[i] * 0.5;
			}
		}
		// One late echo, and a slow, small change of level, like an old tape.
		const echo = Math.round(0.68 * RATE);
		for (let i = 0; i < LENGTH; i++) channel[i] += wet[i] * 0.3;
		for (let i = LENGTH - 1; i >= echo; i--) channel[i] += channel[i - echo] * 0.2;
		for (let i = 0; i < LENGTH; i++) channel[i] *= 1 + 0.03 * Math.sin((2 * Math.PI * 0.3 * i) / RATE);
	}

	// The piece goes out with the last scene.
	for (let i = 0; i < LENGTH; i++) {
		const fade = Math.min(1, Math.max(0, (DURATION - 0.15 - i / RATE) / 1.4));
		left[i] *= fade;
		right[i] *= fade;
	}
	let peak = 0;
	for (let i = 0; i < LENGTH; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
	// A few notes at once are far louder than the rest. They are held back, and the rest comes up.
	const gain = (1.6 * 10 ** (PEAK_DB / 20)) / peak;
	const top = 10 ** (PEAK_DB / 20);
	const level = (value) => top * Math.tanh((value * gain) / top);

	const wav = Buffer.alloc(44 + LENGTH * 4);
	wav.write('RIFF', 0);
	wav.writeUInt32LE(wav.length - 8, 4);
	wav.write('WAVEfmt ', 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(2, 22);
	wav.writeUInt32LE(RATE, 24);
	wav.writeUInt32LE(RATE * 4, 28);
	wav.writeUInt16LE(4, 32);
	wav.writeUInt16LE(16, 34);
	wav.write('data', 36);
	wav.writeUInt32LE(LENGTH * 4, 40);
	for (let i = 0; i < LENGTH; i++) {
		wav.writeInt16LE(Math.round(level(left[i]) * 32767), 44 + i * 4);
		wav.writeInt16LE(Math.round(level(right[i]) * 32767), 46 + i * 4);
	}
	return wav;
}
