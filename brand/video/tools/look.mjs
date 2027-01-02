// Says in numbers what a still looks like: the mean colour of each cell of a grid. To see from a
// log whether another machine draws the same picture, with its own fonts and no GPU.
//
//   node tools/look.mjs film-wide              the stills of that video, a line of numbers each
//   node tools/look.mjs film-wide there.txt    the same, against lines written on another machine
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [name, other] = process.argv.slice(2);
const folder = fileURLToPath(new URL(`../out/${name}/stills`, import.meta.url));
const grid = name.endsWith('tall') ? '9:16' : '16:9';
const there = new Map(other ? readFileSync(other, 'utf8').split('\n').flatMap((line) => [...line.matchAll(/LOOK (\S+) ([0-9a-f]+)/g)].map((found) => [found[1], found[2]])) : []);

for (const still of readdirSync(folder).sort()) {
	const { stdout } = spawnSync(process.env.FFMPEG ?? 'ffmpeg', ['-loglevel', 'error', '-i', join(folder, still), '-vf', `scale=${grid}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1e7 });
	const key = `${name}/${still}`;
	if (!other) {
		console.log(`LOOK ${key} ${stdout.toString('hex')}`);
		continue;
	}
	const theirs = there.get(key);
	if (!theirs) continue;
	const far = [...Buffer.from(theirs, 'hex')].map((value, i) => Math.abs(value - stdout[i]));
	console.log(`${key}: mean ${(far.reduce((sum, value) => sum + value, 0) / far.length).toFixed(2)}, most ${Math.max(...far)} of 255`);
}
