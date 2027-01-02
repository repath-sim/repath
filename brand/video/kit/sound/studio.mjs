// What the styles are played with: a few voices, a room, and a level. A voice adds to the piece; none
// of them is a recording.
export const RATE = 48000;

export const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

export function studio(duration) {
	const length = Math.round(RATE * duration);
	const left = new Float32Array(length);
	const right = new Float32Array(length);
	// A fixed seed: the same video gives the same sound each time.
	let seed = 7;
	/** From -1 to 1. */
	const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;

	/** `voice(t)` for `seconds`, from `at`. */
	function play(at, seconds, pan, voice) {
		const start = Math.round(at * RATE);
		const end = Math.min(length, start + Math.round(seconds * RATE));
		for (let i = Math.max(0, start); i < end; i++) {
			const sample = voice((i - start) / RATE);
			left[i] += sample * (1 - pan);
			right[i] += sample * (1 + pan);
		}
	}

	/** A note that is struck and dies away. `tones` are [times the pitch, level, seconds to die]. */
	function note(at, midi, { gain = 0.2, pan = 0, attack = 0.02, tones = [[1, 1, 1]] } = {}) {
		const w = 2 * Math.PI * hz(midi);
		const seconds = Math.max(...tones.map(([, , ring]) => ring)) * 6;
		play(at, seconds, pan, (t) => {
			let sum = 0;
			for (const [times, level, ring] of tones) sum += Math.sin(w * times * t) * level * Math.exp(-t / ring);
			return sum * gain * ease(t / attack) * ease((seconds - t) / 0.1);
		});
	}

	/** A note that is held: it comes in slowly and goes slowly, and each overtone breathes by itself. */
	function held(at, midi, seconds, { gain = 0.05, pan = 0, attack = 2, release = 3, tones = [1] } = {}) {
		const w = 2 * Math.PI * hz(midi);
		// Their levels move and their pitch does not: notes that are out of tune beat, and that tires.
		const drift = tones.map(() => [0.05 + 0.04 * Math.abs(random()), Math.PI * random()]);
		play(at, seconds + release, pan, (t) => {
			let sum = 0;
			tones.forEach((level, k) => {
				const [rate, phase] = drift[k];
				sum += Math.sin(w * (k + 1) * t + phase) * level * (1 + 0.35 * Math.sin(2 * Math.PI * rate * t + phase));
			});
			return sum * gain * ease(t / attack) * ease((seconds + release - t) / release);
		});
	}

	/** A breath of noise between two frequencies. With no `ring` it is held, and goes at the end. */
	function noise(at, seconds, { gain = 0.1, pan = 0, low = 200, high = 1000, attack = 0.003, ring = 0, release = 0.05 } = {}) {
		let a = 0;
		let b = 0;
		let c = 0;
		const up = 1 - Math.exp((-2 * Math.PI * high) / RATE);
		const down = 1 - Math.exp((-2 * Math.PI * low) / RATE);
		play(at, seconds, pan, (t) => {
			a += up * (random() - a);
			b += up * (a - b);
			c += down * (b - c);
			return (b - c) * gain * ease(t / attack) * (ring ? Math.exp(-t / ring) : 1) * ease((seconds - t) / release);
		});
	}

	/** A soft, low knock that falls in pitch. */
	function thump(at, { from = 90, to = 50, fall = 0.04, ring = 0.15, gain = 0.3, attack = 0.006, pan = 0 } = {}) {
		let phase = 0;
		play(at, ring * 6, pan, (t) => {
			phase += (2 * Math.PI * (to + (from - to) * Math.exp(-t / fall))) / RATE;
			return Math.sin(phase) * gain * ease(t / attack) * Math.exp(-t / ring);
		});
	}

	/** Takes what is above `frequency` away, 12 dB for each octave. */
	function darken(frequency) {
		const w = (2 * Math.PI * frequency) / RATE;
		const alpha = Math.sin(w) / Math.SQRT2;
		const c = Math.cos(w);
		for (const channel of [left, right]) biquad(channel, [(1 - c) / 2, 1 - c, (1 - c) / 2], [1 + alpha, -2 * c, 1 - alpha]);
	}

	/** A room: eight lines that feed themselves, and four that blur them. `size` is from 0 to 1. */
	function room({ wet = 0.2, size = 0.7, damp = 0.5 } = {}) {
		for (const [side, channel] of [left, right].entries()) {
			const sum = new Float32Array(length);
			for (const samples of [1215, 1293, 1390, 1476, 1548, 1623, 1695, 1760]) {
				const line = new Float32Array(samples + side * 25);
				let soft = 0;
				for (let i = 0, k = 0; i < length; i++, k = (k + 1) % line.length) {
					const back = line[k];
					soft = back * (1 - damp) + soft * damp;
					line[k] = channel[i] * 0.06 + soft * (0.7 + 0.28 * size);
					sum[i] += back;
				}
			}
			for (const samples of [605, 480, 371, 245]) {
				const line = new Float32Array(samples + side * 25);
				for (let i = 0, k = 0; i < length; i++, k = (k + 1) % line.length) {
					const back = line[k];
					line[k] = sum[i] + back * 0.5;
					sum[i] = back - sum[i];
				}
			}
			for (let i = 0; i < length; i++) channel[i] += sum[i] * wet;
		}
	}

	/** In and out, and then to a level: `loudness` in LUFS, or a fixed `boost` in dB. No sample is above `top`, in dBFS. */
	function finish({ loudness, boost, top = -5, fadeIn = 0.4, fadeOut = 1.6 }) {
		for (const channel of [left, right]) {
			for (let i = 0; i < length; i++) channel[i] *= ease(i / RATE / fadeIn) * ease((duration - 0.05 - i / RATE) / fadeOut);
		}
		const gain = 10 ** ((boost ?? loudness - loudnessOf(left, right)) / 20);
		const limit = 10 ** (top / 20);
		// Below half of the limit nothing is changed: only the top of a loud moment is rounded.
		const round = (value) => {
			const size = Math.abs(value * gain);
			return Math.sign(value) * (size < limit / 2 ? size : limit / 2 + (limit / 2) * Math.tanh((size - limit / 2) / (limit / 2)));
		};
		for (const channel of [left, right]) for (let i = 0; i < length; i++) channel[i] = round(channel[i]);
	}

	return { left, right, random, note, held, noise, thump, darken, room, finish };
}

/** From 0 to 1 with no corner: a level that starts or stops at once is heard as a click. */
export const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x));

function biquad(channel, [b0, b1, b2], [a0, a1, a2]) {
	let x1 = 0, x2 = 0, y1 = 0, y2 = 0; // prettier-ignore
	for (let i = 0; i < channel.length; i++) {
		const x = channel[i];
		const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
		[x2, x1, y2, y1] = [x1, x, y1, y];
		channel[i] = y;
	}
}

/** As ITU-R BS.1770 measures it, at 48 kHz: what is far below the rest does not count. */
function loudnessOf(...channels) {
	const weighted = channels.map((channel) => {
		const copy = Float64Array.from(channel);
		biquad(copy, [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]);
		biquad(copy, [1, -2, 1], [1, -1.99004745483398, 0.99007225036621]);
		return copy;
	});
	const block = 0.4 * RATE;
	const powers = [];
	for (let from = 0; from + block <= weighted[0].length; from += block / 4) {
		let sum = 0;
		for (const channel of weighted) for (let i = from; i < from + block; i++) sum += channel[i] ** 2;
		powers.push(sum / block);
	}
	const lufs = (power) => -0.691 + 10 * Math.log10(power);
	const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
	const heard = powers.filter((power) => lufs(power) > -70);
	const gate = lufs(mean(heard)) - 10;
	return lufs(mean(heard.filter((power) => lufs(power) > gate)));
}
