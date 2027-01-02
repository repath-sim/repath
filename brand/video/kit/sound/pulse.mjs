// Light pulse: a soft, slow beat and a string with a hand on it. Each chapter has a part of its own, and
// in some of them the beat is gone.

// A bar is 2.4 s, in eight steps of 0.3 s: a cut is always on one of them.
const STEP = 0.3;
// A minor, and what is near to it: the bass, and what the string plays.
const CHORDS = {
	Am: [45, [57, 60, 64, 67, 69]],
	F: [41, [57, 60, 64, 65, 69]],
	C: [48, [55, 60, 62, 64, 67]],
	G: [43, [55, 59, 62, 64, 67]],
	Dm: [50, [57, 60, 62, 65, 69]],
	Em: [40, [55, 59, 62, 64, 67]]
};
/**
 * A part for each chapter, in turn. A chord lasts a bar. `string` has a digit for the note of the chord,
 * or a dot for a rest: two bars of it, so that the ear does not meet the same one again at once.
 */
const PARTS = [
	{ chords: ['Am', 'F'], beat: '', bass: 'x.......', string: '0..2..1. ..3..2..' },
	{ chords: ['C', 'G'], beat: 'k...s...', bass: 'x....x..', string: '2...1... 3.2.....' },
	{ chords: ['Dm', 'Am'], beat: '', bass: 'x.......', string: '0.0.3... 0.0...2.' },
	{ chords: ['F', 'C'], beat: 'k...s.k.', bass: 'x.....x.', string: '....3.1. ..2.....' },
	// The faults: a low note, and it waits.
	{ chords: ['Em', 'Em'], beat: '', bass: 'x.......', string: '........ ........' },
	{ chords: ['F', 'G'], beat: 'k...k...', bass: 'x...x...', string: '1.3...2. 3...1.4.' },
	{ chords: ['Am', 'C'], beat: '....s...', bass: 'x.......', string: '4...3..2 ....1...' },
	{ chords: ['F', 'G'], beat: '', bass: 'x.......', string: '........ ........' }
]; // prettier-ignore

export function pulse(desk, { chapters, cues, name }) {
	// A string that is stopped with the hand: all of it is gone in a moment, the top of it first.
	const string = (at, midi, gain = 0.15, pan = 0) =>
		desk.note(at, midi, { gain, pan, attack: 0.007, tones: [[1, 1, 0.2], [2, 0.42, 0.11], [3, 0.2, 0.06], [4, 0.08, 0.035]] }); // prettier-ignore
	const open = (at, midi, gain = 0.12, pan = 0) => desk.note(at, midi, { gain, pan, attack: 0.012, tones: [[1, 1, 0.9], [2, 0.3, 0.4], [3, 0.1, 0.15]] }); // prettier-ignore
	const bass = (at, midi, gain) => desk.note(at, midi, { gain, attack: 0.03, tones: [[1, 1, 0.55], [2, 0.45, 0.4], [3, 0.12, 0.2]] }); // prettier-ignore
	const kick = (at) => desk.thump(at, { from: 105, to: 52, fall: 0.03, ring: 0.1, gain: 0.19 });
	// A brush, and not a snare.
	const brush = (at) => desk.noise(at, 0.3, { gain: 0.2, low: 500, high: 1900, attack: 0.018, ring: 0.055, pan: 0.15 });

	// A short video starts at a part of its own, so that they are not all the same piece.
	let turn = Number.parseInt(name) || 0;
	const playing = [];
	for (const { start, length, chapter } of chapters) {
		if (chapter === 'opening' || chapter === 'end') {
			playing.push([start, CHORDS.C]);
			continue;
		}
		// Only a video with faults in it stops for them.
		while (chapter !== 'faults' && chapter !== 'free' && !PARTS[turn % PARTS.length].string.match(/\d/)) turn++;
		const part = PARTS[turn++ % PARTS.length];
		const notes = part.string.replace(' ', '');
		for (let step = 0; step * STEP < length - 0.05; step++) {
			const at = start + step * STEP;
			const bar = Math.floor(step / 8);
			const [root, chord] = CHORDS[part.chords[bar % part.chords.length]];
			if (step % 8 === 0) playing.push([at, [root, chord]]);
			// The last step before a cut is left empty.
			const last = (step + 1) * STEP > length - 0.05;
			if (part.bass[step % 8] === 'x' && !last) bass(at, root, step % 8 ? 0.07 : 0.12);
			// Three bars with the beat and one without it, which is most often the one before a new chapter.
			const beat = bar % 4 < 3 ? part.beat[step % 8] : '.';
			if (beat === 'k') kick(at);
			if (beat === 's') brush(at);
			const which = notes[step % 16];
			if (which !== '.' && !last) string(at + 0.012 * Math.abs(desk.random()), chord[which], 0.18 * (1 + 0.2 * desk.random()), step % 2 ? 0.3 : -0.2);
		}
	}

	let count = 0;
	for (const { t, name } of cues) {
		const [root, chord] = playing.findLast(([start]) => start <= t + 0.01)[1];
		if (name === 'trace') [55, 60, 64].forEach((midi, i) => string(t + i * STEP, midi, 0.1 + i * 0.015, -0.2 + i * 0.2));
		if (name === 'home') {
			bass(t, 48, 0.12);
			[60, 64, 67].forEach((midi, i) => open(t + i * 0.07, midi, 0.1, -0.2 + i * 0.2));
		}
		if (name === 'high') open(t, 74, 0.05, 0.2);
		if (name === 'board') chord.forEach((midi, i) => string(t + 0.05 + i * 0.075, midi, 0.07, -0.3 + i * 0.15));
		// The words on a card come one at a time, and each has its note.
		if (name === 'word' && chapters.findLast(({ start }) => start <= t).chapter === 'free') open(t, chord[count++ % chord.length], 0.1, count % 2 ? 0.2 : -0.2);
		if (name === 'burn') bass(t, root - 5, 0.15);
	}

	desk.darken(2600);
	desk.room({ wet: 0.22, size: 0.45, damp: 0.5 });
	desk.finish({ loudness: -20, fadeIn: 0.3, fadeOut: 1.8 });
}
