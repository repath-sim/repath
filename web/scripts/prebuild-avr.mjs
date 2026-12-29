// Builds ahead what every sketch for a board would build the same way: the Arduino core
// (core.a) and each library's objects. In the browser the core alone is some fifty
// tool runs, most of a first Compile. The compiler's own runtime does the building, so
// the commands are the ones the page would run, and the result is the same program.
//
// Only for the boards at the clock they come with: another clock builds in the page.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * As `SketchTarget` in `src/lib/schematic` has them, with the Uno, which is what a chip
 * with no target is built for, each at the clock its chip comes with. A suite check holds
 * the two to each other. `libraries: false` for a chip the libraries are not written for:
 * one a sketch includes is built in the page, or says why it cannot be.
 */
export const BOARDS = [
	{ mcu: 'atmega328p', fCpu: '16000000L', board: 'AVR_UNO', variant: 'standard' },
	{ mcu: 'atmega328p', fCpu: '16000000L', board: 'AVR_NANO', variant: 'eightanaloginputs' },
	{ mcu: 'atmega2560', fCpu: '16000000L', board: 'AVR_MEGA2560', variant: 'mega' },
	{ mcu: 'attiny85', fCpu: '8000000L', board: 'AVR_ATTINYX5', variant: 'tinyx5', libraries: false }
];

/** How a build is named in the manifest: everything about a board the core is compiled with. */
export const boardKey = ({ mcu, fCpu, board, variant }) => [mcu, fCpu, board, variant].join(':');

const OBJECTS = '/build/libraries/';
const HEADER = /\.(h|hpp)$/;
const CODE = /\.(c|cpp|h|hpp|S)$/;

/**
 * The libraries in `files` under `root`, as path → bytes, by name: each with the folder
 * its headers are in (`src/` where there is one, as the compiler's runtime reads it).
 */
function librariesIn(files, root) {
	const found = new Map();
	for (const [path, bytes] of files) {
		if (!path.startsWith(`${root}/`)) continue;
		const name = path.slice(root.length + 1).split('/')[0];
		if (!found.has(name)) found.set(name, new Map());
		found.get(name).set(path.slice(root.length + name.length + 2), bytes);
	}
	return new Map(
		[...found].map(([name, own]) => {
			const src = [...own.keys()].some((path) => path.startsWith('src/')) ? 'src/' : '';
			const code = [...own].filter(([path]) => path.startsWith(src) && CODE.test(path));
			const headers = code.map(([path]) => path.slice(src.length)).filter((path) => HEADER.test(path));
			const sources = code.some(([path]) => !HEADER.test(path));
			return [name, { headers, sources, code: code.map(([, bytes]) => new TextDecoder().decode(bytes)) }];
		})
	);
}

/**
 * For each library, the others whose headers it names, under `#if` or not: what has to
 * come along with it. It may name more than a board uses, never less.
 */
function needsOf(libraries) {
	const owners = new Map();
	for (const [name, { headers }] of libraries) for (const header of headers) owners.set(header, name);
	return Object.fromEntries(
		[...libraries].map(([name, { code }]) => {
			const needs = new Set();
			for (const text of code) {
				for (const [, header] of text.matchAll(/^[ \t]*#[ \t]*include[ \t]*[<"]([^>"\n]+)[>"]/gm)) {
					const owner = owners.get(header);
					if (owner && owner !== name) needs.add(owner);
				}
			}
			return [name, [...needs].sort()];
		})
	);
}

/** A ustar archive of `entries`, name → bytes, as the runtime's tar.mjs reads one. */
export function tarOf(entries) {
	const blocks = [];
	for (const [name, bytes] of entries) {
		if (Buffer.byteLength(name) > 100) throw new Error(`${name}: too long a name for the archive`);
		const header = Buffer.alloc(512);
		const put = (text, at) => header.write(text, at);
		const octal = (value, at, length) => put(value.toString(8).padStart(length - 1, '0'), at);
		put(name, 0);
		octal(0o644, 100, 8);
		octal(0, 108, 8);
		octal(0, 116, 8);
		octal(bytes.length, 124, 12);
		octal(0, 136, 12);
		put('        ', 148);
		put('0', 156);
		put('ustar\x0000', 257);
		octal(header.reduce((sum, byte) => sum + byte, 0), 148, 7);
		blocks.push(header, Buffer.from(bytes), Buffer.alloc((512 - (bytes.length % 512)) % 512));
	}
	blocks.push(Buffer.alloc(1024));
	return Buffer.concat(blocks);
}

/**
 * Writes `<out>/<board>/core.a` and `<out>/<board>/<library>.tar` from the compiler in
 * `dir`, and returns what the manifest says of them: `headers`, `needs` and `prebuilt`.
 */
export async function prebuild(dir, out, { tools: renamed, libraries: own, variants }) {
	const load = (path) => import(pathToFileURL(join(dir, path)).href);
	const [toolchain, tar, arduino] = await Promise.all(['toolchain', 'tar', 'arduino'].map((name) => load(`runtime/${name}.mjs`)));
	const bytes = (path) => new Uint8Array(readFileSync(join(dir, path)));
	const tools = Object.fromEntries(
		await Promise.all(
			toolchain.TOOLS.map(async (name) => {
				const file = renamed[name] ?? name;
				const [factory, module] = await Promise.all([load(`tools/${file}.mjs`), WebAssembly.compile(bytes(`tools/${file}.wasm`))]);
				return [name, { factory: factory.default, module }];
			})
		)
	);
	const install = tar.readTar(bytes('install.tar'), toolchain.PREFIX);
	const core = tar.readTar(bytes('arduino.tar'), arduino.ARDUINO_ROOT);
	for (const path of variants) core.set(`${arduino.ARDUINO_ROOT}/variants/${path}`, bytes(`variants/${path}`));
	const added = new Map(own.map((path) => [`${arduino.LIBRARIES_ROOT}/${path}`, bytes(`libraries/${path}`)]));

	const libraries = new Map([
		...librariesIn(core, `${arduino.ARDUINO_ROOT}/libraries`),
		...librariesIn(added, arduino.LIBRARIES_ROOT)
	]);
	const prebuilt = {};
	for (const board of BOARDS) {
		// A dev server may have been staged without a chip's files: see copy-avr.mjs.
		if (board.mcu !== arduino.UNO.mcu && !existsSync(join(dir, `install-${board.mcu}.tar`))) continue;
		const more = (name, root) => (board.mcu === arduino.UNO.mcu ? [] : tar.readTar(bytes(`${name}-${board.mcu}.tar`), root));
		const chain = toolchain.createToolchain({ tools, install: new Map([...install, ...more('install', toolchain.PREFIX)]) });
		const files = new Map([...core, ...more('arduino', arduino.ARDUINO_ROOT)]);
		/** Library objects by the path the build puts them at, less `OBJECTS`. */
		const objects = new Map();
		const watched = {
			run(argv, options) {
				const output = argv.at(-1);
				const compiles = argv.includes('-c') && output.startsWith(OBJECTS);
				// Built for an earlier library: handed over, not built again.
				const made = compiles && objects.get(output.slice(OBJECTS.length));
				if (made) return { status: 0, stdout: '', stderr: '', files: new Map([...options.files, [output, made]]) };
				const result = chain.run(argv, options);
				if (compiles && result.status === 0) objects.set(output.slice(OBJECTS.length), result.files.get(output));
				return result;
			}
		};
		const cache = new Map();
		const ahead = board.libraries === false ? [['The core', { headers: [] }]] : libraries;
		for (const [name, { headers, sources }] of ahead) {
			// Headers only: nothing to build, and they are not all meant to be included at once.
			if (sources === false) continue;
			const roots = headers.filter((header) => !header.includes('/'));
			const sketch = `#include <Arduino.h>\n${roots.map((header) => `#include <${header}>\n`).join('')}void setup() {}\nvoid loop() {}\n`;
			const result = arduino.buildSketch(watched, { sketch, arduino: files, libraries: added, board, cache });
			if (!result.ok) throw new Error(`${name} does not build for ${board.board}:\n${result.log}`);
		}
		const folder = `${board.mcu}-${board.board}-${parseInt(board.fCpu, 10)}`;
		mkdirSync(join(out, folder), { recursive: true });
		writeFileSync(join(out, folder, 'core.a'), cache.values().next().value);
		const built = new Map();
		for (const [path, object] of [...objects].sort(([a], [b]) => (a < b ? -1 : 1))) {
			const name = path.slice(0, path.indexOf('/'));
			if (!built.has(name)) built.set(name, []);
			built.get(name).push([path, object]);
		}
		// Headers only is built ahead too: without it, a sketch would fetch the C tools.
		if (board.libraries !== false) for (const [name, { sources }] of libraries) if (!sources) built.set(name, []);
		for (const [name, entries] of built) writeFileSync(join(out, folder, `${name}.tar`), tarOf(entries));
		prebuilt[boardKey(board)] = { folder, libraries: [...built.keys()] };
	}
	const headers = Object.fromEntries([...libraries].flatMap(([name, library]) => library.headers.map((header) => [header, name])));
	return { headers, needs: needsOf(libraries), prebuilt };
}
