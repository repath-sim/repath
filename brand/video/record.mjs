// Renders the videos.
//
//   node record.mjs film                 -> out/film-wide.mp4, with its sound
//   node record.mjs all --shape both     each video, in each of its shapes
//   node record.mjs film --list          the scenes, and when each one starts
//
//   --shape wide|tall|both   1920x1080, 1080x1920
//   --workers 2              how many browsers draw at once, a scene each
//   --size 0.5 --fps 30      a draft
//   --scenes run,board       only those: the parts are kept in out/<video>-<shape>/
//   --join                   nothing is drawn: the parts that are there are joined, with the sound
//   --sound calm|quiet|pulse not the sound that kit/sound.mjs has set for every video
//   --over a.mp4 --to b.mp4  nothing is drawn: that video, with the sound made again
//
//   --matrix                 the work in lots, for .github/workflows/film.yml
//
// To look and not to render, in out/<video>-<shape>/stills/:
//   --at 1.5,22.75           those moments
//   --range 8,10,0.1         that span
//   --stills                 each scene, near its start, its middle and its end
//
// Needs `npm ci`, `npm run wasm` and `npm run avr` in web/, and ffmpeg on the PATH (or in FFMPEG).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FPS, SHAPES, plan } from './kit/score.mjs';

const here = (...parts) => join(fileURLToPath(new URL('.', import.meta.url)), ...parts);
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => (flag(name) ? args[args.indexOf(`--${name}`) + 1] : fallback);

const named = args[0];
const all = readdirSync(here('videos')).filter((name) => existsSync(here('videos', name, 'score.mjs')));
if (!named || named.startsWith('--') || (named !== 'all' && !all.includes(named))) {
	console.error(`Which one? all, ${all.join(', ')}`);
	process.exit(1);
}
const shapes = { both: ['wide', 'tall'] }[option('shape', 'wide')] ?? [option('shape', 'wide')];
const fps = Number(option('fps', FPS));
const size = Number(option('size', 1));
const workers = Number(option('workers', 1));
const only = option('scenes')?.split(',');
const range = option('range')?.split(',').map(Number);
const moments =
	option('at')?.split(',').map(Number) ??
	(range && Array.from({ length: Math.floor((range[1] - range[0]) / range[2] + 1e-6) + 1 }, (_, i) => range[0] + i * range[2]));
const looking = moments || flag('stills');

const run = (command, parts) =>
	new Promise((resolve, reject) => {
		const child = spawn(command, parts, { stdio: ['ignore', 'inherit', 'inherit'] });
		child.on('close', (code) => (code ? reject(new Error(`${command} ended with ${code}`)) : resolve()));
		child.on('error', reject);
	});

/** The picture as it is, with a sound. */
const mux = (picture, wav, file) =>
	// prettier-ignore
	run(ffmpeg, [
		'-y', '-loglevel', 'error', ...picture, '-i', wav,
		'-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', file
	]);

/** A part of the film, written as it is drawn: no frame is ever a file. */
function encoder(path) {
	const child = spawn(
		ffmpeg,
		// prettier-ignore
		[
			'-y', '-loglevel', 'error',
			'-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
			// The pictures are RGB. Without the matrix by name, ffmpeg uses the one of standard television.
			'-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
			'-c:v', 'libx264', '-preset', 'slow', '-crf', size < 1 ? '20' : '15', '-threads', size < 1 ? '2' : '0',
			'-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', path
		],
		{ stdio: ['pipe', 'inherit', 'inherit'] }
	);
	const closed = new Promise((resolve, reject) => child.on('close', (code) => (code ? reject(new Error(`ffmpeg ended with ${code}`)) : resolve())));
	return {
		write: (png) => child.stdin.write(png) || new Promise((resolve) => child.stdin.once('drain', resolve)),
		end: () => (child.stdin.end(), closed)
	};
}

const plans = [];
for (const name of named === 'all' ? all : [named]) {
	const { default: spec } = await import(pathToFileURL(here('videos', name, 'score.mjs')).href);
	for (const shape of shapes) {
		if (spec.shapes && !spec.shapes.includes(shape)) continue;
		const made = { ...plan(spec, shape), name, folder: here('out', `${name}-${shape}`) };
		// What was written and not what was asked for: a part is whole frames.
		let start = 0;
		for (const scene of made.scenes) {
			scene.frames = Math.round(scene.length * FPS);
			scene.length = scene.frames / FPS;
			scene.start = start;
			start += scene.length;
		}
		made.length = start;
		plans.push(made);
	}
}

if (flag('list')) {
	for (const { name, shape, length, scenes } of plans) {
		console.log(`${name} ${shape}: ${length.toFixed(2)} s`);
		for (const { index, name, start, length, say } of scenes)
			console.log(`  ${String(index).padStart(2)} ${start.toFixed(2).padStart(6)} ${length.toFixed(2).padStart(6)}  ${name.padEnd(14)} ${say?.[0]?.replace('\n', ' ') ?? ''}`);
	}
	process.exit(0);
}

// For the workflow: the work in lots that a machine draws in some minutes each. A board in 3D takes
// several times as long as the rest where no GPU is.
if (flag('matrix')) {
	const LOT = Number(option('lot', 14));
	const lots = [];
	for (const { name, shape, scenes } of plans) {
		let lot = null;
		for (const { index, length, heavy } of scenes) {
			const cost = length * (heavy ? 3 : 1);
			if (!lot || lot.cost + cost > LOT) lots.push((lot = { name, shape, scenes: [], cost: 0, lot: lots.filter((each) => each.name === name && each.shape === shape).length }));
			lot.scenes.push(index);
			lot.cost += cost;
		}
	}
	console.log(`parts=${JSON.stringify(lots.map(({ cost, scenes, ...rest }) => ({ ...rest, scenes: scenes.join(',') })))}`);
	console.log(`videos=${JSON.stringify(plans.map(({ name, shape }) => ({ name, shape })))}`);
	process.exit(0);
}

if (flag('over')) {
	const { soundOf } = await import('./kit/sound.mjs');
	if (plans.length !== 1) throw new Error('--over takes one video, in one shape');
	const [made] = plans;
	mkdirSync(made.folder, { recursive: true });
	const wav = join(made.folder, 'sound.wav');
	writeFileSync(wav, soundOf(made, option('sound')));
	await mux(['-i', option('over')], wav, option('to'));
	console.log(`${option('to')}: ${made.length.toFixed(1)} s`);
	process.exit(0);
}

const part = (made, scene) => join(made.folder, `${String(scene.index).padStart(2, '0')}-${scene.name}.mp4`);

if (!flag('join')) {
	const { serve } = await import('./kit/serve.mjs');
	const { launch, renderScene } = await import('./kit/scene.mjs');
	const jobs = [];
	for (const made of plans) {
		mkdirSync(join(made.folder, 'stills'), { recursive: true });
		for (const scene of made.scenes) {
			if (only && !only.includes(scene.name) && !only.includes(String(scene.index))) continue;
			const times = moments?.filter((t) => t >= scene.start && t < scene.start + scene.length).map((t) => t - scene.start) ?? [0.35, scene.length / 2, scene.length - 0.1];
			if (looking && times.length === 0) continue;
			jobs.push({ made, scene, times });
		}
	}
	// The longest first, so that no browser is left with one at the end.
	jobs.sort((a, b) => b.scene.length - a.scene.length);
	const server = await serve();
	const failed = [];
	const work = async () => {
		let browser = await launch();
		for (let job; (job = jobs.shift()); ) {
			const { made, scene, times } = job;
			const began = Date.now();
			const label = `${made.name}-${made.shape} ${scene.name}`;
			const options = { shape: made.shape, fps, size, log: (text) => console.log(`${label}: ${text}`) };
			try {
				if (looking) {
					const frames = new Set(times.map((t) => Math.round(t * fps)));
					await renderScene(browser, scene, {
						...options,
						wanted: (index) => frames.has(index),
						last: Math.max(...frames),
						frame: (png, index) => writeFileSync(join(made.folder, 'stills', `${(scene.start + index / fps).toFixed(2).padStart(5, '0')}-${scene.name}.png`), png)
					});
				} else {
					const file = encoder(part(made, scene));
					await renderScene(browser, scene, { ...options, frame: (png) => file.write(png) });
					await file.end();
				}
				const took = (Date.now() - began) / 1000;
				console.log(`${label}: ${took.toFixed(0)} s, ${(took / scene.length).toFixed(1)} for each second of film`);
			} catch (cause) {
				console.error(`${label}: ${cause.stack}`);
				// Once more: a page that is taken down by the machine is not a fault of the score.
				if (job.again || looking) failed.push(label);
				else jobs.push({ ...job, again: true });
				if (!browser.isConnected()) browser = await launch();
				for (const context of browser.contexts()) await context.close();
			}
		}
		await browser.close();
	};
	await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, work));
	await server.close();
	if (failed.length > 0) {
		console.error(`Not rendered: ${failed.join(', ')}`);
		process.exit(1);
	}
}

if (!looking && !only) {
	const { soundOf } = await import('./kit/sound.mjs');
	for (const made of plans) {
		const list = join(made.folder, 'parts.txt');
		writeFileSync(list, made.scenes.map((scene) => `file '${part(made, scene).replaceAll('\\', '/')}'`).join('\n'));
		const wav = join(made.folder, 'sound.wav');
		writeFileSync(wav, soundOf(made, option('sound')));
		const file = here('out', `${made.name}-${made.shape}.mp4`);
		await mux(['-f', 'concat', '-safe', '0', '-i', list], wav, file);
		console.log(`${file}: ${made.length.toFixed(1)} s`);
	}
}
process.exit(0);
