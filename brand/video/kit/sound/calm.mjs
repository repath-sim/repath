// Calm: a warm chord that lasts a whole chapter, and now and then a few notes of a felt piano. Of what
// the hand does, almost nothing is heard.

// D major, and each chord keeps notes of the one before. D3 is 50, and A4 is 69.
/** What is held, and the notes that the piano has to choose from. */
const CHORDS = [
	[[38, 57, 62, 64, 66], [66, 69, 74, 64]],
	[[35, 54, 57, 62, 66], [66, 62, 69, 74]],
	[[43, 50, 59, 62, 66], [71, 69, 66, 62]],
	[[42, 50, 57, 62, 69], [69, 74, 66, 64]],
	[[40, 52, 59, 62, 67], [67, 71, 66, 62]],
	[[35, 54, 59, 62, 64], [66, 64]],
	[[43, 50, 57, 59, 66], [69, 66, 71, 62]],
	[[45, 52, 57, 62, 64], [64, 69, 62, 71]]
]; // prettier-ignore
/** When the piano plays in a chapter, in seconds: never the same twice running, and never to its end. */
const PHRASES = [[1.2, 3, 5.4], [1.8, 4.2, 4.8], [0.6, 2.4, 6], [2.4, 3.6, 6.6]]; // prettier-ignore

// More of the overtones than a sine has, so that a phone has something to play, and none of them bright.
const WARM = [1, 0.34, 0.13, 0.03];
const FELT = [[1, 1, 1.5], [2, 0.22, 0.6], [3, 0.05, 0.25]]; // prettier-ignore

export function calm(desk, { phrases, cues, duration }) {
	const felt = (at, midi, gain = 0.1, pan = 0) => desk.note(at, midi, { gain, pan, attack: 0.045, tones: FELT });
	const chord = (at, notes, seconds, { gain = 0.04, attack = 2.2, release = 3.2 } = {}) =>
		notes.forEach((midi, i) => desk.held(at, midi, seconds, { gain: gain * (i ? 1 : 1.3), pan: (i % 2 ? 0.25 : -0.25) * (i > 1), attack, release, tones: WARM }));

	let turn = 0;
	let now = CHORDS[0];
	const chordAt = [];
	for (const { start, length, chapter } of phrases) {
		if (chapter === 'opening') {
			// The chord is there before the name is, and grows under it.
			chord(start, now[0], length, { attack: 2.4 });
		} else if (chapter === 'end') {
			now = CHORDS[0];
			chord(start, [38, 50, 57, 62, 66], length, { attack: 0.9 });
		} else {
			turn++;
			now = CHORDS[turn % CHORDS.length];
			// It starts a little late and ends before the next: that is where the piece breathes.
			chord(start + 0.1, now[0], Math.max(1, length - 1.6));
			// The faults are left without a tune.
			if (chapter !== 'faults') {
				PHRASES[turn % PHRASES.length].filter((t) => t < length - 1.5).forEach((t, i) => felt(start + t, now[1][i % now[1].length], i ? 0.14 : 0.17, i % 2 ? 0.2 : -0.15));
			}
		}
		chordAt.push([start, now]);
	}

	for (const { t, name } of cues) {
		const [, notes] = chordAt.findLast(([start]) => start <= t + 0.01)[1];
		if (name === 'home') {
			felt(t, 62, 0.17, -0.1);
			felt(t + 0.3, 69, 0.13, 0.15);
		}
		if (name === 'high' && t < duration - 2) felt(t + 0.1, 74, 0.08, 0.1);
		// A drawing becomes a breadboard: the one thing the hand does that is answered.
		if (name === 'board') felt(t + 0.1, notes[0] - 12, 0.13);
		if (name === 'burn') desk.held(t, 35, 0.5, { gain: 0.08, attack: 0.15, release: 1.8, tones: [1, 0.4, 0.15] });
	}

	desk.darken(1700);
	desk.room({ wet: 0.5, size: 0.8, damp: 0.6 });
	desk.finish({ loudness: -20, fadeIn: 1, fadeOut: 2.2 });
}
