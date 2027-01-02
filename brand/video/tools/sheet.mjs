// A sheet of stills, to look at the whole of a video at once.
//
//   node tools/sheet.mjs film-wide                 out/film-wide.mp4, a picture a second
//   node tools/sheet.mjs film-wide --every 0.5 --from 5 --to 14 --columns 6
//   node tools/sheet.mjs film-wide --stills        what is in out/film-wide/stills/
//
// -> out/<name>-sheet.jpg
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../out', import.meta.url));
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const args = process.argv.slice(2);
const name = args[0];
const option = (key, fallback) => (args.includes(`--${key}`) ? Number(args[args.indexOf(`--${key}`) + 1]) : fallback);
const tall = name.endsWith('tall');
const columns = option('columns', tall ? 8 : 4);
const width = option('width', tall ? 300 : 640);
const file = join(out, `${name}-sheet.jpg`);

let input;
let filter = `scale=${width}:-2`;
let rows = 1;
const folder = mkdtempSync(join(tmpdir(), 'sheet-'));
if (args.includes('--stills')) {
	const stills = readdirSync(join(out, name, 'stills')).sort();
	const list = join(folder, 'list.txt');
	writeFileSync(list, stills.map((still) => `file '${join(out, name, 'stills', still).replaceAll('\\', '/')}'\nduration 1`).join('\n'));
	input = ['-f', 'concat', '-safe', '0', '-i', list];
	rows = Math.ceil(stills.length / columns);
	console.log(stills.join('  '));
} else {
	const video = join(out, `${name}.mp4`);
	const probe = spawnSync(ffmpeg, ['-i', video], { encoding: 'utf8' }).stderr;
	const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe);
	const every = option('every', 1);
	const from = option('from', 0);
	const to = option('to', h * 3600 + m * 60 + Number(s));
	input = ['-ss', String(from), '-t', String(to - from), '-i', video];
	filter = `fps=1/${every},${filter}`;
	rows = Math.ceil((to - from) / every / columns);
}
const result = spawnSync(ffmpeg, ['-y', '-loglevel', 'error', ...input, '-vf', `${filter},tile=${columns}x${rows}:padding=6`, '-frames:v', '1', '-q:v', '3', file], {
	stdio: 'inherit'
});
rmSync(folder, { recursive: true, force: true });
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(file);
