// Compiles an Arduino sketch for an Uno or another board in the browser using
// repath-sim/avr-toolchain-wasm, served from static/avr by scripts/copy-avr.mjs.
// The page loads none of it: this worker starts on the first Compile and
// fetches what it needs then.
//
// The tools start each other synchronously, nested in their caller, which a
// browser allows only off the main thread: hence the worker.
//
// static/avr/manifest.json names the current build, whose files are under
// static/avr/<version>/: a tab opened before a deploy finds its version gone,
// rather than mixing old files with new ones, and starts again on the new one.

import type { CompileReply, CompileRequest } from './compile';
import { tooBig } from './messages';

interface Manifest {
	version: string;
	libraries: string[];
	/** The pins_arduino.h files of the boards the release has none for. */
	variants?: string[];
	/** The file name of each tool served under another, as `avr-gxx` for `avr-g++`: see copy-avr.mjs. */
	tools?: Record<string, string>;
}

interface Board {
	mcu: string;
	fCpu: string;
	board: string;
	variant: string;
}

interface BuildResult {
	ok: boolean;
	hex?: string;
	log: string;
	libraries: string[];
}

interface Toolchain {
	run(argv: string[], options: { files?: Map<string, Uint8Array> }): unknown;
}

/** What builds for one chip. */
interface ChipFiles {
	toolchain: Toolchain;
	arduino: Map<string, Uint8Array>;
}

interface ToolchainRuntime {
	/** The files for a chip, by the compiler's name for it: fetched on its first Compile where the release keeps them apart. */
	forChip: (mcu: string) => Promise<ChipFiles>;
	libraries: Map<string, Uint8Array>;
	uno: Board;
	buildSketch: (
		toolchain: Toolchain,
		options: {
			sketch: string;
			arduino: Map<string, Uint8Array>;
			libraries: Map<string, Uint8Array>;
			board: Board;
			cache: Map<string, Uint8Array>;
		}
	) => BuildResult;
	/** core.a by board and clock, kept between sketches for this release. */
	cache: Map<string, Uint8Array>;
}

const scope = self as unknown as {
	postMessage(message: CompileReply): void;
	onmessage: ((event: MessageEvent<CompileRequest>) => void) | null;
};

let base = '';
let manifest: Promise<Manifest> | undefined;
let runtime: Promise<ToolchainRuntime> | undefined;
/** The chips whose files have all arrived, so their next Compile skips the 'download' stage. */
const downloaded = new Set<string>();
/** How many times each module failed to import, for a fresh URL on the next try. */
const failedImports = new Map<string, number>();

/** A file of the version this worker holds is no longer there: the site was deployed since. */
class StaleVersion extends Error {}

/**
 * The response, if it is the file asked for. A host that answers a missing file
 * with its app's page (a single-page fallback) says 200 and sends HTML, which
 * would otherwise reach the compiler as a tar archive or a tool.
 */
function checked(response: Response, what: string, versioned: boolean): Response {
	const html = (response.headers.get('content-type') ?? '').includes('text/html');
	if (response.ok && !html) return response;
	if (versioned && (response.status === 404 || html)) throw new StaleVersion();
	throw new Error(
		`Could not load the compiler's ${what} (${html ? 'the site sent a page instead' : response.status}). ` +
			'Reload the page and compile again.'
	);
}

/**
 * `fetch`, with a failure of the network itself (offline, a host that does not allow
 * this page to read it) said in words: the browser's own is just "Failed to fetch".
 */
async function get(url: string, what: string, init?: RequestInit): Promise<Response> {
	try {
		return await fetch(url, init);
	} catch {
		throw new Error(`Could not download the compiler's ${what}. Check your connection, then compile again.`);
	}
}

async function fetchBytes(path: string, version: string): Promise<Uint8Array> {
	const response = await get(`${base}${version}/${path}`, path);
	return new Uint8Array(await checked(response, path, true).arrayBuffer());
}

async function loadModule<T>(path: string, version: string): Promise<T> {
	const key = `${version}/${path}`;
	const at = `${base}${version}/${path}`;
	// A browser keeps a failed import for its URL: a retry asks for a new one.
	const attempt = failedImports.get(key) ?? 0;
	try {
		return (await import(/* @vite-ignore */ attempt ? `${at}?retry=${attempt}` : at)) as T;
	} catch {
		failedImports.set(key, attempt + 1);
		// An import that failed says little: ask the server what is there.
		checked(await get(at, path, { method: 'HEAD' }), path, true);
		throw new Error(`Could not load the compiler's ${path}. Reload the page and compile again.`);
	}
}

function loadManifest(): Promise<Manifest> {
	manifest ??= get(`${base}manifest.json`, 'manifest', { cache: 'no-cache' }).then(async (response) => {
		const found = (await checked(response, 'manifest', false).json()) as Manifest;
		// Names of a folder and files in the build, not paths out of it.
		const files = Object.values(found?.tools ?? {});
		if (!/^[0-9a-f]{12}$/.test(String(found?.version)) || !files.every((file) => /^[\w-]+$/.test(String(file)))) {
			throw new Error("The compiler's manifest is not one this page understands. Reload the page and compile again.");
		}
		return found;
	});
	const loading = manifest;
	loading.catch(() => manifest === loading && (manifest = undefined));
	return loading;
}

function loadRuntime(): Promise<ToolchainRuntime> {
	runtime ??= (async () => {
		const { version, libraries: libraryPaths = [], variants = [], tools: renamed = {} } = await loadManifest();
		const [toolchainMod, tarMod, arduinoMod] = await Promise.all([
			loadModule<{
				createToolchain: (options: { tools: Record<string, unknown>; install: Map<string, Uint8Array> }) => Toolchain;
				PREFIX: string;
				TOOLS: string[];
			}>('runtime/toolchain.mjs', version),
			loadModule<{ readTar: (bytes: Uint8Array, prefix: string) => Map<string, Uint8Array> }>('runtime/tar.mjs', version),
			loadModule<{
				buildSketch: ToolchainRuntime['buildSketch'];
				ARDUINO_ROOT: string;
				LIBRARIES_ROOT: string;
				UNO: Board;
			}>('runtime/arduino.mjs', version)
		]);

		const [toolEntries, installBytes, arduinoBytes, libraryEntries, variantEntries] = await Promise.all([
			Promise.all(
				toolchainMod.TOOLS.map(async (name) => {
					const file = Object.hasOwn(renamed, name) ? renamed[name] : name;
					const [factoryMod, module] = await Promise.all([
						loadModule<{ default: unknown }>(`tools/${file}.mjs`, version),
						get(`${base}${version}/tools/${file}.wasm`, `${file}.wasm`).then(async (response) => {
							checked(response, `${file}.wasm`, true);
							// Streaming needs the server to say application/wasm; not every host does.
							// Exactly that type: one with a parameter is refused too.
							return response.headers.get('content-type')?.trim().toLowerCase() === 'application/wasm'
								? WebAssembly.compileStreaming(response)
								: WebAssembly.compile(await response.arrayBuffer());
						})
					]);
					return [name, { factory: factoryMod.default, module }] as const;
				})
			),
			fetchBytes('install.tar', version),
			fetchBytes('arduino.tar', version),
			Promise.all(
				libraryPaths.map(
					async (path) => [`${arduinoMod.LIBRARIES_ROOT}/${path}`, await fetchBytes(`libraries/${path}`, version)] as const
				)
			),
			Promise.all(
				variants.map(async (path) => [`${arduinoMod.ARDUINO_ROOT}/variants/${path}`, await fetchBytes(`variants/${path}`, version)] as const)
			)
		]);

		const tools = Object.fromEntries(toolEntries);
		const install = tarMod.readTar(installBytes, toolchainMod.PREFIX);
		const arduino = tarMod.readTar(arduinoBytes, arduinoMod.ARDUINO_ROOT);
		for (const [path, bytes] of variantEntries) arduino.set(path, bytes);
		const libraries = new Map<string, Uint8Array>(libraryEntries);
		const chips = new Map([[arduinoMod.UNO.mcu, Promise.resolve({ toolchain: toolchainMod.createToolchain({ tools, install }), arduino })]]);
		// The release has two archives named for each chip but the Uno's: what it needs on top of the others.
		const load = async (mcu: string): Promise<ChipFiles> => {
			const [moreInstall, moreArduino] = await Promise.all([fetchBytes(`install-${mcu}.tar`, version), fetchBytes(`arduino-${mcu}.tar`, version)]);
			return {
				toolchain: toolchainMod.createToolchain({ tools, install: new Map([...install, ...tarMod.readTar(moreInstall, toolchainMod.PREFIX)]) }),
				arduino: new Map([...arduino, ...tarMod.readTar(moreArduino, arduinoMod.ARDUINO_ROOT)])
			};
		};
		return {
			forChip(mcu) {
				const files = chips.get(mcu) ?? load(mcu);
				chips.set(mcu, files);
				files.catch(() => chips.delete(mcu));
				return files;
			},
			libraries,
			uno: arduinoMod.UNO,
			buildSketch: arduinoMod.buildSketch,
			cache: new Map<string, Uint8Array>()
		};
	})();
	const loading = runtime;
	loading.catch(() => runtime === loading && (runtime = undefined));
	return loading;
}

async function compile({ source, fCpu, target }: CompileRequest, progress: (stage: 'download' | 'compile') => void) {
	const chip = target?.mcu ?? '';
	if (!downloaded.has(chip)) progress('download');
	const loaded = await loadRuntime();
	const { name: _, ...build } = target ?? { name: '' };
	const board: Board = { ...loaded.uno, ...build, fCpu: `${fCpu}L` };
	const files = await loaded.forChip(board.mcu);
	downloaded.add(chip);
	progress('compile');
	// The build hands back the .hex alone. The last tool it runs makes that from the ELF
	// file, which also says what line of the sketch each instruction is from.
	let elf: Uint8Array | undefined;
	const toolchain: Toolchain = {
		run(argv, options) {
			if (argv[0] === 'avr-objcopy') elf = options.files?.get(argv.find((arg) => arg.endsWith('.elf')) ?? '');
			return files.toolchain.run(argv, options);
		}
	};
	const result = loaded.buildSketch(toolchain, {
		sketch: source,
		arduino: files.arduino,
		libraries: loaded.libraries,
		board,
		cache: loaded.cache
	});
	if (!result.ok || !result.hex) {
		throw new Error(tooBig(result.log, target) ?? (result.log.trim() || 'Compiling failed.'));
	}
	return { hex: result.hex, elf, diagnostics: result.log };
}

/** Forgets the version held, so the next Compile reads the manifest and fetches afresh. */
function forget() {
	manifest = undefined;
	runtime = undefined;
	downloaded.clear();
}

scope.onmessage = async ({ data }) => {
	base = data.base;
	const progress = (stage: 'download' | 'compile') => scope.postMessage({ id: data.id, stage });
	try {
		let result;
		try {
			result = await compile(data, progress);
		} catch (cause) {
			if (!(cause instanceof StaleVersion)) throw cause;
			// The site was deployed since this worker read the manifest: once more, on the new version.
			forget();
			result = await compile(data, progress).catch((again) => {
				throw again instanceof StaleVersion
					? new Error("Could not load the compiler's files. Reload the page and compile again.")
					: again;
			});
		}
		scope.postMessage({ id: data.id, ok: true, ...result });
	} catch (cause) {
		scope.postMessage({ id: data.id, ok: false, error: cause instanceof Error ? cause.message : String(cause) });
	}
};
