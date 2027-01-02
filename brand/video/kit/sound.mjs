// The sound of a video, made from its score: a thing is heard on the frame where it happens.
import { FPS } from './score.mjs';
import { calm } from './sound/calm.mjs';
import { pulse } from './sound/pulse.mjs';
import { quiet } from './sound/quiet.mjs';
import { RATE, studio } from './sound/studio.mjs';

/** The sound of every video. `--sound` of `record.mjs` is for one that you want to compare. */
export const STYLE = 'calm';

export const STYLES = { calm, quiet, pulse };
const CUES = ['press', 'lift', 'land', 'key', 'tick', 'board', 'good', 'bad', 'burn', 'word', 'level', 'trace', 'home', 'high'];

// A chord that lasts longer than this is a drone.
const PHRASE = 10.5;

/** The scenes that belong together. A video that names none is one chapter, and its end. */
function chaptersOf(scenes) {
	const chapters = [];
	for (const { chapter, start, length } of scenes) {
		const last = chapters.at(-1);
		if (!last || chapter || last.chapter === 'opening') chapters.push({ chapter, start, length, cuts: [] });
		else {
			last.cuts.push(start);
			last.length = start + length - last.start;
		}
	}
	return chapters;
}

/** A long chapter in two or more, each of which starts on a cut if there is one near. */
function phrasesOf(chapters) {
	return chapters.flatMap(({ chapter, start, length, cuts }) => {
		const count = Math.ceil(length / PHRASE);
		const starts = Array.from({ length: count }, (_, i) => {
			const even = start + (length * i) / count;
			return i ? (cuts.find((cut) => Math.abs(cut - even) < 1.5) ?? even) : start;
		});
		return starts.map((from, i) => ({ chapter, start: from, length: (starts[i + 1] ?? start + length) - from }));
	});
}

/** The sound of a planned video, as a WAV file. */
export function soundOf({ name, scenes, length: duration }, style = STYLE) {
	if (!STYLES[style]) throw new Error(`No style named ${style}: ${Object.keys(STYLES).join(', ')}`);
	const cues = scenes.flatMap((scene) =>
		scene.cues
			.filter(([at, action]) => action === 'sound' && at >= scene.rolled)
			.map(([at, , name]) => {
				if (!CUES.includes(name)) throw new Error(`No sound named ${name}`);
				return { t: scene.start + Math.round((at - scene.rolled) * FPS) / FPS, name };
			})
	);
	const chapters = chaptersOf(scenes);
	const desk = studio(duration);
	STYLES[style](desk, { name, duration, scenes, cues, chapters, phrases: phrasesOf(chapters) });
	return wav(desk);
}

function wav({ left, right }) {
	const file = Buffer.alloc(44 + left.length * 4);
	file.write('RIFF', 0);
	file.writeUInt32LE(file.length - 8, 4);
	file.write('WAVEfmt ', 8);
	file.writeUInt32LE(16, 16);
	file.writeUInt16LE(1, 20);
	file.writeUInt16LE(2, 22);
	file.writeUInt32LE(RATE, 24);
	file.writeUInt32LE(RATE * 4, 28);
	file.writeUInt16LE(4, 32);
	file.writeUInt16LE(16, 34);
	file.write('data', 36);
	file.writeUInt32LE(left.length * 4, 40);
	for (let i = 0; i < left.length; i++) {
		file.writeInt16LE(Math.round(left[i] * 32767), 44 + i * 4);
		file.writeInt16LE(Math.round(right[i] * 32767), 46 + i * 4);
	}
	return file;
}
