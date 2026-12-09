// Adds the sound to the film. Every note is placed by the score that moves the picture
// (score.mjs), so a thing is heard on the frame where it starts to move.
//
//   node sound.mjs            out/repath.mp4 -> out/repath-sound.mp4
//   node sound.mjs --levels   also prints the level of the piece, two seconds at a time
//
// The voice is soft and tonal: a felt piano for what arrives, a small mallet for what answers a
// press, and nothing that clicks. The film opens on a step response, and it is heard as one: a
// note that rises, overshoots, rings and settles, along the same curve the mark is drawn with.
// The piece walks a slow progression in F, one chord per chapter, and ends where it began.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { cues, DURATION } from './score.mjs';

const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const RATE = 48000;
const LENGTH = RATE * DURATION;

// The level of the whole piece at its loudest point, in dBFS.
const PEAK_DB = -12;

const args = process.argv.slice(2);

// A fixed seed: the same film gives the same sound each time.
let seed = 7;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
const vary = (amount) => 1 + random() * amount;

const left = new Float32Array(LENGTH);
const right = new Float32Array(LENGTH);
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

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

// The mark, as `src/lib/Lockup.svelte` draws it: a line up, then five curves.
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
function response(at, from, { gain = 0.3, pan = 0, time = 1.5 } = {}) {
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

// --- The score ----------------------------------------------------------------------------

const beat = Object.fromEntries(
	cues.filter(([, [action]]) => action === 'beat').map(([at, [, name]]) => [name, at])
);
const within = (from, to) => (at) => at >= beat[from] && at < beat[to];
const downs = cues.filter(([, [action]]) => action === 'down').map(([at]) => at);
const ups = cues.filter(([, [action]]) => action === 'up').map(([at]) => at);
const keys = cues.filter(([, [action]]) => action === 'key').map(([at, [, name]]) => [at, name]);

// F2 41 · A2 45 · Bb2 46 · C3 48 · D3 50 · F3 53 · A3 57 · C4 60 · E4 64 · F4 65 · G4 67 · A4 69 · C5 72

// Open. The level is one low note. The trace is heard as it is drawn. The name is the chord of
// F, and the line under it one high note.
felt(beat.level, 41, { gain: 0.5, length: 6, decay: 2.6 });
pad(beat.level, [41, 53], beat.name - beat.level, 0.035);
response(beat.trace, 57, { gain: 0.24 });
chord(beat.name + 0.25, 41, [53, 57, 60, 64, 69]);
felt(beat.line, 76, { gain: 0.2, pan: 0.2, length: 3 });

// Draw. Each part is put down on a note of the chord, and each wire is two: where it leaves,
// and, a third higher, where it lands.
chord(beat.draw, 38, [50, 53, 57, 60, 64]);
pad(beat.draw, [38, 50, 57], beat.run - beat.draw, 0.05);
const drawing = within('draw', 'run');
const hands = downs.filter(drawing);
const lets = ups.filter(drawing);
// The first two presses put parts down; the next three start wires.
[65, 69].forEach((midi, i) => {
	mallet(hands[i], midi, { gain: 0.44, pan: -0.1 + i * 0.2 });
	felt(hands[i], midi - 24, { gain: 0.22, length: 2.5, decay: 0.9 });
});
[
	[62, 65],
	[64, 67],
	[65, 72]
].forEach(([from, to], i) => {
	mallet(hands[2 + i], from, { gain: 0.3, pan: -0.2 + i * 0.2 });
	mallet(lets[2 + i], to, { gain: 0.44, pan: -0.1 + i * 0.2 });
	felt(lets[2 + i], to - 24, { gain: 0.22, length: 2.5, decay: 0.9 });
});
// A typed letter is hardly heard: a short, low knock.
for (const [at, name] of keys) {
	if (name.length === 1) mallet(at, 45, { gain: 0.05, ring: 0.05, pan: 0.1 * random() });
}

// Run. One press, and the circuit is live: the chord opens, and stays.
const run = downs.find(within('run', 'change'));
mallet(run, 70, { gain: 0.24 });
chord(run + 0.1, 46, [53, 58, 62, 65, 69], { length: 7, decay: 2.6 });
pad(run + 0.1, [46, 53, 58, 62], beat.change - run, 0.045);
felt(run + 1.9, 74, { gain: 0.18, pan: 0.2, length: 3 });
felt(run + 3.3, 77, { gain: 0.14, pan: -0.2, length: 3 });

// Change. The part is picked, its value is typed, and Enter is where the run takes it.
chord(beat.change, 48, [55, 60, 64, 67]);
pad(beat.change, [48, 55, 60], beat.mixed - beat.change, 0.035);
const changing = downs.filter(within('change', 'mixed'));
mallet(changing[0], 67, { gain: 0.22, pan: 0.1 });
mallet(changing[1], 72, { gain: 0.2, pan: 0.3 });
const entered = keys.find(([at, name]) => name === 'Enter' && within('change', 'mixed')(at))[0];
mallet(entered, 76, { gain: 0.28, pan: 0.2 });
felt(entered, 48, { gain: 0.4 });
felt(entered + 0.05, 64, { gain: 0.24, pan: 0.1 });

// Mixed. Two domains, two voices: the low one for the sine, the high one for the gate.
chord(beat.mixed, 45, [52, 57, 60, 64, 67]);
pad(beat.mixed, [45, 52, 57], beat.frequency - beat.mixed, 0.035);
const mixing = downs.find(within('mixed', 'frequency'));
mallet(mixing, 69, { gain: 0.24 });
[0, 1, 2, 3].forEach((i) => {
	felt(mixing + 0.3 + i, 57 + [0, 3, 7, 3][i], { gain: 0.2, pan: -0.25, length: 3, decay: 1 });
	mallet(mixing + 0.8 + i, 76 + [0, 0, 3, 0][i], { gain: 0.14, pan: 0.25 });
});

// Frequency. The answer comes at once, and the pointer reads along it: a line of notes that
// rises to the resonance and comes down the other side.
chord(beat.frequency, 46, [53, 57, 62, 65]);
pad(beat.frequency, [46, 53, 57, 62], beat.firmware - beat.frequency, 0.04);
const sweeping = downs.find(within('frequency', 'firmware'));
mallet(sweeping, 70, { gain: 0.24 });
felt(sweeping + 0.12, 58, { gain: 0.34 });
[65, 69, 72, 77, 74, 72, 69].forEach((midi, i) =>
	mallet(sweeping + 1.3 + i * 0.4, midi, { gain: 0.16 - Math.abs(i - 3) * 0.015, pan: -0.3 + i * 0.1 })
);

// Firmware. The board runs at half of real time, and sends a new picture every half second of
// its own: one note for each, two notes in turn.
chord(beat.firmware, 48, [55, 58, 62, 65, 69]);
pad(beat.firmware, [48, 55, 62], beat.close - beat.firmware, 0.04);
const flashing = downs.find(within('firmware', 'close'));
mallet(flashing, 72, { gain: 0.24 });
for (let i = 0; flashing + 0.115 + i < beat.close - 0.3; i++) {
	mallet(flashing + 0.115 + i, i % 2 ? 72 : 77, { gain: 0.2, pan: i % 2 ? 0.2 : -0.2 });
	felt(flashing + 0.115 + i, i % 2 ? 48 : 53, { gain: 0.16, length: 2, decay: 0.7 });
}

// Close. Home: F, wide and low, left to ring, with three high notes after it.
felt(beat.end, 29, { gain: 0.24, length: 6, decay: 3 });
chord(beat.end, 41, [48, 53, 57, 60, 64, 69, 76], { gain: 0.34, length: 6, decay: 3.2 });
felt(beat.where, 81, { gain: 0.22, pan: 0.2, length: 4 });
felt(beat.where + 1.05, 84, { gain: 0.16, pan: -0.2, length: 3.5 });
felt(beat.where + 1.9, 88, { gain: 0.1, pan: 0.1, length: 3 });

// --- The room -----------------------------------------------------------------------------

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
	const t = i / RATE;
	const fade = Math.min(1, Math.max(0, (DURATION - 0.3 - t) / 2.5));
	left[i] *= fade;
	right[i] *= fade;
}

let peak = 0;
for (let i = 0; i < LENGTH; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
const scale = 10 ** (PEAK_DB / 20) / peak;
for (let i = 0; i < LENGTH; i++) {
	left[i] *= scale;
	right[i] *= scale;
}

// --- The file -----------------------------------------------------------------------------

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
const pcm = (value) => Math.round(Math.max(-1, Math.min(1, value)) * 32767);
for (let i = 0; i < LENGTH; i++) {
	wav.writeInt16LE(pcm(left[i]), 44 + i * 4);
	wav.writeInt16LE(pcm(right[i]), 46 + i * 4);
}
writeFileSync('out/sound.wav', wav);

// With `--levels`, the level of the piece each two seconds, to check its shape.
if (args.includes('--levels')) {
	for (let t = 0; t < DURATION; t += 2) {
		let sum = 0;
		let top = 0;
		for (let i = t * RATE; i < Math.min(LENGTH, (t + 2) * RATE); i++) {
			sum += left[i] ** 2;
			top = Math.max(top, Math.abs(left[i]), Math.abs(right[i]));
		}
		const db = (value) => (20 * Math.log10(value || 1e-9)).toFixed(1).padStart(6);
		console.log(String(t).padStart(2), 'rms', db(Math.sqrt(sum / (2 * RATE))), 'peak', db(top));
	}
}

// The picture is copied as it is. Only the sound is encoded.
const result = spawnSync(
	ffmpeg,
	// prettier-ignore
	[
		'-y', '-loglevel', 'error',
		'-i', 'out/repath.mp4', '-i', 'out/sound.wav',
		'-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
		'-shortest', '-movflags', '+faststart', 'out/repath-sound.mp4'
	],
	{ stdio: 'inherit' }
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log('out/repath-sound.mp4');
