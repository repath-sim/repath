// Puts what the in-browser Arduino compiler fetches under static/avr/, from the
// pinned repath-sim/avr-toolchain-wasm release and any extra libraries in
// arduino/libraries. npm runs it before dev and build; the output is not committed.
//
// The files go in static/avr/<version>/, named by a hash of their bytes, and
// static/avr/manifest.json names that version: a page opened before a deploy
// then finds its version missing, instead of mixing its files with the new ones.
// The Arduino core and the libraries go there already built too (prebuild-avr.mjs).
//
// The release archive is cached in web/.cache/avr, which `npm ci` leaves alone. Offline
// with no cached archive, dev warns and keeps what is staged already; build stops.

import { createHash, randomUUID } from 'node:crypto';
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { loadEnv } from 'vite';
import { attinyInstall, WrongArchive } from './attiny.mjs';
import { prebuild, tarOf } from './prebuild-avr.mjs';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');

// A build that loads the compiler from another address (VITE_COMPILER_URL) has no use for
// a copy in the site: it would be published beside the page and never read.
// The mode is the first argument (development, production); Vite's own .env files
// are read as Vite would.
const mode = process.argv[2] ?? 'production';
const dev = mode === 'development';
const compilerUrl = process.env.VITE_COMPILER_URL ?? loadEnv(mode, web, 'VITE_').VITE_COMPILER_URL ?? '';
if (compilerUrl.trim()) {
	rmSync(join(web, 'static', 'avr'), { recursive: true, force: true });
	console.log('VITE_COMPILER_URL is set: not copying the compiler into the site.');
	process.exit(0);
}

const RELEASE_VERSION = '1.1.0';
const RELEASE_TAG = `v${RELEASE_VERSION}`;
const ARCHIVE_NAME = `avr-toolchain-wasm-${RELEASE_VERSION}.tar.gz`;
const RELEASE_URL = `https://github.com/repath-sim/avr-toolchain-wasm/releases/download/${RELEASE_TAG}/${ARCHIVE_NAME}`;
const ARCHIVE_SHA256 = 'f8112d1843977ec06b4e5eb59762cd61d703a3036a11684386e75afcbda4961a';

const cacheDir = join(web, '.cache', 'avr');
const cachedArchive = join(cacheDir, ARCHIVE_NAME);
const root = join(web, 'static', 'avr');
/**
 * Where the files are gathered before their version is known: one folder per run,
 * so a build and a test run at once do not take each other's files away.
 */
const out = join(root, `.staging-${process.pid}`);

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** Fetches `url`, trying again after a dropped connection or a server error: one of those failed a deploy. */
async function download(url, tries = 4) {
	for (let attempt = 1; ; attempt++) {
		let reason;
		let final = false;
		try {
			const response = await fetch(url);
			if (response.ok) return Buffer.from(await response.arrayBuffer());
			reason = `HTTP ${response.status} ${response.statusText}`;
			final = response.status < 500 && response.status !== 429;
		} catch (error) {
			reason = error?.cause?.message ?? String(error);
		}
		if (final || attempt >= tries) throw new Error(`Could not download ${url}: ${reason}`);
		console.log(`Download failed (${reason}). Trying again...`);
		await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
	}
}

/** Downloads the pinned release archive if not already cached, checking its SHA-256. */
async function loadArchive() {
	// A bad copy stays until a checked one replaces it: another run may be doing that now.
	try {
		const data = readFileSync(cachedArchive);
		if (sha256(data) === ARCHIVE_SHA256) return data;
	} catch (error) {
		if (error?.code !== 'ENOENT') throw error;
	}
	console.log(`Downloading ${ARCHIVE_NAME} from ${RELEASE_URL}...`);
	const data = await download(RELEASE_URL);
	const actual = sha256(data);
	if (actual !== ARCHIVE_SHA256) {
		throw new WrongArchive(`SHA-256 mismatch for ${ARCHIVE_NAME}: expected ${ARCHIVE_SHA256}, got ${actual}`);
	}
	mkdirSync(cacheDir, { recursive: true });
	const tmp = join(cacheDir, `.${ARCHIVE_NAME}.${process.pid}`);
	writeFileSync(tmp, data);
	renameSync(tmp, cachedArchive);
	return data;
}

/** Extracts regular files from a POSIX ustar buffer into `dest`, stripping the leading folder. */
function extractTar(tar, dest) {
	const prefix = `avr-toolchain-wasm-${RELEASE_VERSION}/`;
	const text = (start, length) =>
		tar
			.subarray(start, start + length)
			.toString('utf8')
			.replace(/\0.*$/, '');
	let count = 0;
	for (let at = 0; at + 512 <= tar.length; ) {
		const header = tar.subarray(at, at + 512);
		if (header.every((b) => b === 0)) break;
		const name = text(at, 100);
		const dirPrefix = text(at + 345, 155);
		const full = dirPrefix ? `${dirPrefix}/${name}` : name;
		const size = parseInt(text(at + 124, 12).trim() || '0', 8);
		const type = tar[at + 156];
		const dataStart = at + 512;
		at = dataStart + Math.ceil(size / 512) * 512;
		if (type !== 0 && type !== 48) continue; // Regular file only ('\0' or '0').
		if (!full.startsWith(prefix)) continue;
		const rel = full.slice(prefix.length);
		// Nothing outside `dest`: no absolute path, `..`, drive letter or backslash (a separator on Windows).
		if (!rel || rel.startsWith('/') || rel.includes('\\') || /^[A-Za-z]:/.test(rel) || rel.split('/').includes('..')) {
			throw new Error(`Refusing to extract unexpected path from archive: ${full}`);
		}
		const target = join(dest, ...rel.split('/'));
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, tar.subarray(dataStart, dataStart + size));
		count++;
	}
	return count;
}

/**
 * A served name for each tool whose file name sirv, the server behind `vite preview`, would refuse:
 * it takes `+.` for the start of a dotfile, so `avr-g++.wasm` is a 404 there. The manifest maps each
 * tool to its file; other hosts may refuse such names too. Any other unusual name stops the copy.
 */
function renameTools(dir) {
	const files = {};
	const tools = join(dir, 'tools');
	for (const file of readdirSync(tools)) {
		if (!file.includes('+')) continue;
		const tool = file.replace(/\.(mjs|wasm)$/, '');
		const served = tool.replaceAll('+', 'x');
		const renamed = file.replace(tool, served);
		if (existsSync(join(tools, renamed))) throw new Error(`Cannot rename tools/${file}: tools/${renamed} exists`);
		renameSync(join(tools, file), join(tools, renamed));
		files[tool] = served;
	}
	const walk = (at) => {
		for (const entry of readdirSync(at, { withFileTypes: true })) {
			const path = join(at, entry.name);
			if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(entry.name)) {
				throw new Error(`Cannot serve ${relative(dir, path)}: rename it in copy-avr.mjs`);
			}
			if (entry.isDirectory()) walk(path);
		}
	};
	walk(dir);
	return files;
}

/**
 * What prebuild-avr.mjs makes of the files in `dir`, kept in the cache under `version`,
 * which names everything it is made from: it takes a minute or more to make.
 */
async function prebuilt(dir, version, listing) {
	const all = join(cacheDir, 'prebuilt');
	const kept = join(all, version);
	if (!existsSync(kept)) {
		console.log('Building the Arduino core and libraries ahead...');
		const staging = join(all, `.${process.pid}`);
		rmSync(staging, { recursive: true, force: true });
		mkdirSync(staging, { recursive: true });
		const said = await prebuild(dir, join(staging, 'prebuilt'), listing);
		writeFileSync(join(staging, 'listing.json'), JSON.stringify(said));
		try {
			renameSync(staging, kept);
		} catch (error) {
			if (!existsSync(kept)) throw error;
			rmSync(staging, { recursive: true, force: true });
		}
		for (const entry of readdirSync(all)) {
			if (/^[0-9a-f]{12}$/.test(entry) && entry !== version) rmSync(join(all, entry), { recursive: true, force: true });
		}
	}
	cpSync(join(kept, 'prebuilt'), join(dir, 'prebuilt'), { recursive: true });
	return JSON.parse(readFileSync(join(kept, 'listing.json'), 'utf8'));
}

/** How long to wait for another run's publish lock before giving up (ms). */
const LOCK_WAIT_MS = 30_000;
/** Delay between lock retries: short enough not to slow a queued run, gentle on the filesystem. */
const LOCK_POLL_MS = 50;

/**
 * Serializes publishing a version folder, updating manifest.json and pruning old
 * folders so two concurrent runs with different outputs cannot delete each other's
 * published version while manifest.json still names it. A lock a killed run left
 * behind is never taken over: a run that only seems dead (paused, or slow) may still be
 * publishing, so the waiting run gives up and says to remove it.
 */
function withPublishLock(fn) {
	const lock = join(root, '.publish.lock');
	// Who holds it: named in the timeout message, and a run removes the lock only while it is its own.
	const owner = join(lock, 'owner');
	const token = `${process.pid}-${randomUUID()}`;
	const deadline = Date.now() + LOCK_WAIT_MS;
	const wait = new Int32Array(new SharedArrayBuffer(4));
	while (true) {
		try {
			mkdirSync(lock);
			try {
				writeFileSync(owner, token);
			} catch (error) {
				rmSync(lock, { recursive: true, force: true });
				throw error;
			}
			break;
		} catch (error) {
			if (error?.code !== 'EEXIST') throw error;
			if (Date.now() >= deadline) {
				let holder = 'another run';
				try {
					const pid = readFileSync(owner, 'utf8').split('-')[0];
					if (pid) holder = `process ${pid}`;
				} catch {
					// Released, or not yet named: the generic wording will do.
				}
				throw new Error(`Timed out waiting for ${lock}, held by ${holder}. Remove it if no copy-avr run is active.`);
			}
			Atomics.wait(wait, 0, 0, LOCK_POLL_MS);
		}
	}
	try {
		return fn();
	} finally {
		let held = false;
		try {
			held = readFileSync(owner, 'utf8') === token;
		} catch {
			// Gone already: nothing of this run's to remove.
		}
		if (held) rmSync(lock, { recursive: true, force: true });
	}
}

async function main() {
	let archive, attiny;
	try {
		archive = await loadArchive();
		// The ATtiny85's files come out of a 37.6 MB archive: a dev server does not fetch it.
		attiny = await attinyInstall(cacheDir, dev ? null : download);
	} catch (error) {
		if (!dev || error instanceof WrongArchive) throw error;
		// Offline, say: the dev server can start without the compiler, and keeps one staged before.
		const next = existsSync(join(root, 'manifest.json'))
			? 'Using the compiler already in static/avr.'
			: 'Compile will not work until this succeeds.';
		console.warn(`Could not get the compiler: ${error.message}\n${next}`);
		return;
	}
	rmSync(out, { recursive: true, force: true });
	mkdirSync(out, { recursive: true });
	const extracted = extractTar(gunzipSync(archive), out);
	const tools = renameTools(out);

	// Extra libraries compiled from source in the browser, each under libraries/<name>/.
	const libraries = [];
	const libraryNames = [];
	const sources = join(web, 'arduino', 'libraries');
	if (existsSync(sources)) {
		for (const name of readdirSync(sources).sort()) {
			const dir = join(sources, name);
			// OneWire keeps headers of its own in a folder inside it.
			const files = readdirSync(dir, { recursive: true })
				.map((f) => f.replaceAll('\\', '/'))
				.filter((f) => /\.(h|hpp|cpp|c)$/.test(f))
				.sort();
			if (files.length === 0) continue;
			libraryNames.push(name);
			// A library's licence is served beside it, and is nothing the compiler has to fetch.
			for (const f of readdirSync(dir).filter((f) => /^(COPYING|LICEN[CS]E)/i.test(f))) cpSync(join(dir, f), join(out, 'libraries', name, f));
			for (const f of files) {
				cpSync(join(dir, f), join(out, 'libraries', name, f));
				libraries.push(`${name}/${f}`);
			}
		}
	}

	// The ATtiny85's own files, fetched only to compile for it: see attiny.mjs.
	if (attiny) {
		writeFileSync(join(out, 'install-attiny85.tar'), attiny);
		// The second is repath's own: the pins, and a tone() in place of the core's.
		const own = ['variants/tinyx5/pins_arduino.h', 'cores/arduino/Tone.cpp'];
		writeFileSync(join(out, 'arduino-attiny85.tar'), tarOf(own.map((path) => [path, readFileSync(join(web, 'arduino', 'attiny85', ...path.split('/')))])));
	}

	// The pins_arduino.h of each board whose variant the release leaves out, under variants/<name>/.
	const variants = readdirSync(join(web, 'arduino', 'variants'))
		.sort()
		.map((name) => `${name}/pins_arduino.h`);
	for (const file of variants) cpSync(join(web, 'arduino', 'variants', file), join(out, 'variants', file));

	// What the release's notice cannot say: whose those libraries are.
	appendFileSync(join(out, 'NOTICE.md'), `\n${readFileSync(join(web, 'arduino', 'NOTICE.md'), 'utf8')}`);

	const listing = {
		release: `repath-sim/avr-toolchain-wasm@${RELEASE_TAG}`,
		libraries,
		variants,
		tools
	};

	// The bytes of everything served, so an edited library or a new release
	// reaches browsers that cached the old files under the same names. What is
	// built ahead is named by what it is built from: the compiler does not make
	// the same bytes twice.
	const hash = createHash('sha256').update(JSON.stringify(listing));
	hash.update(readFileSync(join(web, 'scripts', 'prebuild-avr.mjs'), 'utf8').replaceAll('\r\n', '\n'));
	const walk = (dir) =>
		readdirSync(dir, { withFileTypes: true })
			.sort((a, b) => (a.name < b.name ? -1 : 1))
			.forEach((entry) => {
				const path = join(dir, entry.name);
				// The same hash on every system: paths with forward slashes.
				if (entry.isDirectory()) walk(path);
				else hash.update(relative(out, path).split(sep).join('/')).update(readFileSync(path));
			});
	walk(out);
	listing.version = hash.digest('hex').slice(0, 12);
	Object.assign(listing, await prebuilt(out, listing.version, listing));
	// The size of each file, so the page can say how far a download has come.
	const sizes = {};
	const measure = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) measure(path);
			else sizes[relative(out, path).split(sep).join('/')] = statSync(path).size;
		}
	};
	measure(out);
	listing.sizes = sizes;

	withPublishLock(() => {
		// Publish: the version's folder first, then the manifest that names it, replaced in one step.
		// Another run that made the same files has published them already.
		const published = join(root, listing.version);
		try {
			renameSync(out, published);
		} catch (error) {
			if (!existsSync(published)) throw error;
			rmSync(out, { recursive: true, force: true });
		}
		// The notice stays beside the manifest too, where someone looking for it starts.
		cpSync(join(published, 'NOTICE.md'), join(root, 'NOTICE.md'));
		writeFileSync(join(root, `.manifest-${process.pid}.json`), JSON.stringify(listing));
		renameSync(join(root, `.manifest-${process.pid}.json`), join(root, 'manifest.json'));
		// Older versions go: a page still on one finds it missing and starts again on this one.
		for (const entry of readdirSync(root)) {
			if (/^[0-9a-f]{12}$/.test(entry) && entry !== listing.version) {
				rmSync(join(root, entry), { recursive: true, force: true });
			}
		}
	});
	console.log(
		`static/avr: ${listing.release} (${extracted} files)${libraryNames.length ? `, libraries: ${libraryNames.join(', ')}` : ''}`
	);
	if (!attiny) {
		console.warn(
			'Compile will not work for an ATtiny85 in this copy. To get its files, run `npm run avr` (a 37.6 MB download, once), ' +
				'or set REPATH_AVR_GCC to an avr-gcc 7.3.0-atmel3.6.1-arduino7, such as the one the Arduino IDE installs.'
		);
	}
}

main().catch((error) => {
	rmSync(out, { recursive: true, force: true });
	console.error(error);
	process.exit(1);
});
