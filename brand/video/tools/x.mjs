// The cut of the film for X. A feed shows the first frame of a video before it plays, and the
// film opens on an empty ground. Here the frame at `HOLD`, where the name and the line under it
// are whole, stands for the first moments and then gives way to the film, which by then has
// shown nothing yet. Nothing else changes: same length, same sound.
//
//   node tools/x.mjs            -> out/repath-x.mp4
//   node tools/x.mjs --hold 4   -> the frame at 4s stands instead of the one at 4.6s

import { spawnSync } from 'node:child_process';
import { FPS } from '../score.mjs';

const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';
const args = process.argv.slice(2);
const option = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i < 0 ? fallback : args[i + 1];
};
const HOLD = Number(option('hold', 4.6));
// The frame stands until the first beat of the film, and is gone before the second.
const STAND = 0.4;
const GIVE = 0.45;

const frame = Math.round(HOLD * FPS);
const length = Math.round((STAND + GIVE) * FPS);

// The frame is taken from the film itself, not painted again, so that the colour of the part
// that stands and of the part that plays cannot differ.
const filter = [
	`[0:v]trim=start_frame=${frame}:end_frame=${frame + 1},setpts=PTS-STARTPTS,loop=loop=${length - 1}:size=1:start=0,setpts=N/(${FPS}*TB),format=yuva420p,fade=t=out:st=${STAND}:d=${GIVE}:alpha=1[held]`,
	`[0:v][held]overlay=eof_action=pass:format=yuv420[picture]`
].join(';');

const result = spawnSync(
	ffmpeg,
	// prettier-ignore
	[
		'-y', '-loglevel', 'error',
		'-i', 'out/repath.mp4', '-i', 'out/repath-sound.mp4',
		'-filter_complex', filter,
		'-map', '[picture]', '-map', '1:a',
		'-r', String(FPS),
		'-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p',
		'-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
		'-c:a', 'copy', '-movflags', '+faststart', 'out/repath-x.mp4'
	],
	{ stdio: 'inherit' }
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log('out/repath-x.mp4');
