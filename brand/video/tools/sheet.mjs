// A sheet of stills from the finished film, to look at the whole of it at once.
//
//   node tools/sheet.mjs                 -> out/sheet.png, a frame every 2 seconds
//   node tools/sheet.mjs --every 0.5 --from 5 --to 14 --columns 6

import { spawnSync } from 'node:child_process';
import { DURATION } from '../score.mjs';

const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const args = process.argv.slice(2);
const option = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i < 0 ? fallback : Number(args[i + 1]);
};
const every = option('every', 2);
const from = option('from', 0);
const to = option('to', DURATION);
const columns = option('columns', 5);
const rows = Math.ceil((to - from) / every / columns);

const result = spawnSync(
	ffmpeg,
	// prettier-ignore
	[
		'-y', '-loglevel', 'error', '-ss', String(from), '-t', String(to - from), '-i', 'out/repath.mp4',
		'-vf', `fps=1/${every},scale=640:-1,tile=${columns}x${rows}`,
		'-frames:v', '1', 'out/sheet.png'
	],
	{ stdio: 'inherit' }
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log('out/sheet.png');
