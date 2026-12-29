// What compiling for an ATtiny85 needs and the pinned toolchain release has not: the
// chip's libraries, its device specs and headers, and the pins of its board. The
// compiled files come out of the avr-gcc Arduino publishes, the same
// 7.3.0-atmel3.6.1-arduino7 the release's compiler is built from.
//
// The archive is fetched once, checked against the SHA-256 Arduino's package index
// gives, and only the files below are kept, in web/.cache/avr. REPATH_AVR_GCC names a
// copy of that avr-gcc already installed (the Arduino IDE's, say), to take them from
// there instead.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tarOf } from './prebuild-avr.mjs';

const NAME = 'avr-gcc-7.3.0-atmel3.6.1-arduino7-x86_64-pc-linux-gnu.tar.bz2';
export const ARCHIVE = {
	name: NAME,
	url: `https://downloads.arduino.cc/tools/${NAME}`,
	sha256: 'bd8c37f6952a2130ac9ee32c53f6a660feb79bee8353c8e289eb60fdcefed91e'
};

/** From the top of the avr-gcc installation. */
export const FILES = [
	...['iotn85.h', 'iotnx5.h'].map((file) => `avr/include/avr/${file}`),
	...[
		'crtattiny85.o', 'libattiny85.a', 'libc.a', 'libm.a',
		'libprintf_flt.a', 'libprintf_min.a', 'libscanf_flt.a', 'libscanf_min.a'
	].map((file) => `avr/lib/avr25/${file}`),
	...['x', 'xbn', 'xn', 'xr', 'xu'].map((kind) => `avr/lib/ldscripts/avr25.${kind}`),
	...['libgcc.a', 'libgcov.a'].map((file) => `lib/gcc/avr/7.3.0/avr25/${file}`),
	...['specs-attiny85', 'specs-avr25'].map((file) => `lib/gcc/avr/7.3.0/device-specs/${file}`)
];

/** An archive that is not the pinned one: never something to go on without. */
export class WrongArchive extends Error {}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
/** Names what was taken: a longer list is not served from a shorter one's copy. */
const KEPT = `install-attiny85-${sha256(JSON.stringify([ARCHIVE.sha256, FILES])).slice(0, 12)}.tar`;

/** The files under `dir` as the archive the compiler reads, or a word of which one is missing. */
export function installFrom(dir) {
	return tarOf(
		FILES.map((path) => {
			const at = join(dir, ...path.split('/'));
			if (!existsSync(at)) throw new Error(`${dir} has no ${path}: it is not the avr-gcc of ${NAME}`);
			return [path, readFileSync(at)];
		})
	);
}

/** The folder in `dir` that is the top of an avr-gcc installation: `dir`, or one inside it. */
function topOf(dir) {
	const found = [dir, ...readdirSync(dir).map((name) => join(dir, name))].find((at) => existsSync(join(at, 'lib', 'gcc', 'avr')));
	if (!found) throw new Error(`No avr-gcc in ${NAME}`);
	return found;
}

/** `install.tar` for the ATtiny85. `download` fetches a URL's bytes. */
export async function attinyInstall(cacheDir, download) {
	const own = process.env.REPATH_AVR_GCC?.trim();
	if (own) return installFrom(own);
	const kept = join(cacheDir, KEPT);
	if (existsSync(kept)) return readFileSync(kept);

	console.log(`Downloading ${NAME} from ${ARCHIVE.url}...`);
	const data = await download(ARCHIVE.url);
	const actual = sha256(data);
	if (actual !== ARCHIVE.sha256) throw new WrongArchive(`SHA-256 mismatch for ${NAME}: expected ${ARCHIVE.sha256}, got ${actual}`);
	// Unpacked away from the repository, in a folder of its own.
	const work = mkdtempSync(join(tmpdir(), 'repath-avr-gcc-'));
	try {
		writeFileSync(join(work, NAME), data);
		mkdirSync(join(work, 'out'));
		const unpacked = spawnSync('tar', ['-xjf', NAME, '-C', 'out'], { cwd: work, stdio: 'inherit' });
		if (unpacked.status !== 0) throw new Error(`tar could not unpack ${NAME}`);
		const tar = installFrom(topOf(join(work, 'out')));
		mkdirSync(cacheDir, { recursive: true });
		writeFileSync(`${kept}.${process.pid}`, tar);
		renameSync(`${kept}.${process.pid}`, kept);
		return tar;
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}
