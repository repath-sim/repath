// Compiles an Arduino sketch for an Uno or another board in the browser using
// repath-sim/avr-toolchain-wasm, served from static/avr by scripts/copy-avr.mjs.
// The page loads none of it: this worker starts when somebody goes to edit a
// sketch, or presses Compile, and fetches what that sketch needs: of the
// libraries, the ones it includes. The core and the libraries come already built
// (scripts/prebuild-avr.mjs), so what is compiled here is mostly the sketch.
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
	/** The library each header is in, and the libraries that one names in turn. */
	headers?: Record<string, string>;
	needs?: Record<string, string[]>;
	/** What is built ahead, by the board and clock it was built for: see `boardKey`. */
	prebuilt?: Record<string, { folder: string; libraries: string[] }>;
	/** The bytes of each file, by its path in the version's folder. */
	sizes?: Record<string, number>;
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

interface RunResult {
	status: number;
	stdout: string;
	stderr: string;
	files: Map<string, Uint8Array>;
}

interface Toolchain {
	run(argv: string[], options: { files?: Map<string, Uint8Array> }): RunResult;
}

interface Tool {
	factory: unknown;
	module: WebAssembly.Module;
}

interface ToolchainMod {
	createToolchain: (options: { tools: Record<string, Tool>; install: Map<string, Uint8Array> }) => Toolchain;
	PREFIX: string;
	TOOLS: string[];
}

interface ArduinoMod {
	buildSketch: (
		toolchain: Toolchain,
		options: {
			sketch: string;
			arduino: Map<string, Uint8Array>;
			libraries: Map<string, Uint8Array>;
			board: Board;
			cache: { get(key: string): Uint8Array | undefined; set(key: string, core: Uint8Array): unknown };
		}
	) => BuildResult;
	ARDUINO_ROOT: string;
	LIBRARIES_ROOT: string;
	UNO: Board;
}

interface Runtime {
	manifest: Manifest;
	toolchain: ToolchainMod;
	tar: { readTar: (bytes: Uint8Array, prefix: string) => Map<string, Uint8Array> };
	arduino: ArduinoMod;
	/** Every chip's toolchain looks here when it starts a program, so one fetched later is found. */
	tools: Record<string, Tool>;
	/** Set when a build asked for a tool that has not been fetched. */
	missed: boolean;
	/** What was fetched or put together, so the next Compile does not do it again. */
	made: Map<string, Promise<unknown>>;
	/** core.a by board and clock, and library objects by board, clock and path, built here. */
	built: Map<string, Uint8Array>;
}

/**
 * The tools a sketch never runs on a core and libraries that come built: it is C++, so
 * nothing compiles C or makes an archive, and nothing reads a symbol table. Fetched when
 * something is not built ahead, or a build asks.
 */
const NOT_FOR_A_SKETCH = ['cc1', 'avr-gcc-ar', 'avr-ar', 'avr-nm'];

const scope = self as unknown as {
	postMessage(message: CompileReply): void;
	onmessage: ((event: MessageEvent<CompileRequest>) => void) | null;
};

let base = '';
let manifest: Promise<Manifest> | undefined;
let runtime: Promise<Runtime> | undefined;
/** Whether `runtime` has arrived. */
let ready = false;
/** How many times each module failed to import, for a fresh URL on the next try. */
const failedImports = new Map<string, number>();
/** The bytes on the way, and what hears of them. */
const download = { done: 0, total: 0, files: 0, heard: undefined as (() => void) | undefined };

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

/**
 * The file at `path`, its bytes counted against the size the manifest gives it, from
 * when it is asked for, so that how far a download has come does not go back.
 */
async function file(path: string, { version, sizes }: Manifest): Promise<Response> {
	const size = sizes?.[path] ?? 0;
	let came = 0;
	download.total += size;
	download.files++;
	const over = () => {
		// What did not come, or was not announced, is taken back out.
		download.total -= size - came;
		if (--download.files === 0) download.done = download.total = 0;
	};
	let response: Response;
	try {
		response = checked(await get(`${base}${version}/${path}`, path), path, true);
	} catch (cause) {
		over();
		throw cause;
	}
	const reader = response.body!.getReader();
	const body = new ReadableStream<Uint8Array>({
		async pull(out) {
			try {
				const { done, value } = await reader.read();
				if (done) {
					over();
					out.close();
					return;
				}
				came += value.length;
				download.done += value.length;
				download.heard?.();
				out.enqueue(value);
			} catch {
				over();
				out.error(new Error(`Could not download the compiler's ${path}. Check your connection, then compile again.`));
			}
		}
	});
	return new Response(body, { headers: response.headers });
}

async function fetchBytes(path: string, manifest: Manifest): Promise<Uint8Array> {
	return new Uint8Array(await (await file(path, manifest)).arrayBuffer());
}

/** Compiled as it arrives. */
async function fetchWasm(path: string, manifest: Manifest): Promise<WebAssembly.Module> {
	const response = await file(path, manifest);
	// Streaming needs the server to say application/wasm; not every host does.
	// Exactly that type: one with a parameter is refused too.
	const streams = response.headers.get('content-type')?.trim().toLowerCase() === 'application/wasm';
	return streams ? WebAssembly.compileStreaming(response) : WebAssembly.compile(await response.arrayBuffer());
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

/** `make`'s answer for `key`, asked for once; a failure is forgotten, to be tried again. */
function once<T>(made: Map<string, Promise<unknown>>, key: string, make: () => Promise<T>): Promise<T> {
	let found = made.get(key) as Promise<T> | undefined;
	if (!found) {
		found = make();
		made.set(key, found);
		const asked = found;
		asked.catch(() => made.get(key) === asked && made.delete(key));
	}
	return found;
}

function loadRuntime(): Promise<Runtime> {
	runtime ??= (async () => {
		const manifest = await loadManifest();
		const [toolchain, tar, arduino] = await Promise.all([
			loadModule<ToolchainMod>('runtime/toolchain.mjs', manifest.version),
			loadModule<Runtime['tar']>('runtime/tar.mjs', manifest.version),
			loadModule<ArduinoMod>('runtime/arduino.mjs', manifest.version)
		]);
		const found: Runtime = { manifest, toolchain, tar, arduino, tools: {}, missed: false, made: new Map(), built: new Map() };
		for (const name of NOT_FOR_A_SKETCH) {
			Object.defineProperty(found.tools, name, {
				configurable: true,
				get: () => void (found.missed = true)
			});
		}
		return found;
	})();
	const loading = runtime;
	loading.catch(() => runtime === loading && (runtime = undefined));
	return loading;
}

function loadTool(held: Runtime, name: string): Promise<void> {
	return once(held.made, `tool ${name}`, async () => {
		const { manifest } = held;
		const renamed = manifest.tools ?? {};
		const file = Object.hasOwn(renamed, name) ? renamed[name] : name;
		const [factory, module] = await Promise.all([
			loadModule<{ default: unknown }>(`tools/${file}.mjs`, manifest.version),
			fetchWasm(`tools/${file}.wasm`, manifest)
		]);
		Object.defineProperty(held.tools, name, { configurable: true, enumerable: true, value: { factory: factory.default, module } });
	});
}

function bytesOf(held: Runtime, path: string): Promise<Uint8Array> {
	return once(held.made, path, () => fetchBytes(path, held.manifest));
}

/** A fetched archive's files, under `root`. */
function archive(held: Runtime, path: string, root: string): Promise<Map<string, Uint8Array>> {
	return once(held.made, `files of ${path}`, async () => held.tar.readTar(await bytesOf(held, path), root));
}

/** The libraries the headers `includes` names bring with them; all of them, where there is no telling. */
function librariesFor({ headers, needs = {}, libraries }: Manifest, includes: string[] | null): string[] {
	if (!includes || !headers) return [...new Set([...Object.keys(needs), ...libraries.map((path) => path.split('/')[0])])];
	const found = new Set<string>();
	const take = (name: string) => {
		if (found.has(name)) return;
		found.add(name);
		needs[name]?.forEach(take);
	};
	for (const header of includes) if (Object.hasOwn(headers, header)) take(headers[header]);
	return [...found];
}

/** Everything about a board its core is compiled with: as prebuild-avr.mjs names it. */
const boardKey = ({ mcu, fCpu, board, variant }: Board) => [mcu, fCpu, board, variant].join(':');

function boardFor(held: Runtime, { fCpu, target }: CompileRequest): Board {
	const { name: _, ...build } = target ?? { name: '' };
	return { ...held.arduino.UNO, ...build, fCpu: `${fCpu}L` };
}

/** Fetches what a build of these libraries for this board needs. Every request starts at once. */
async function gather(held: Runtime, board: Board, names: string[]) {
	const { manifest, toolchain, arduino } = held;
	const ahead = manifest.prebuilt?.[boardKey(board)];
	const whole = ahead !== undefined && names.every((name) => ahead.libraries.includes(name));
	const uno = board.mcu === arduino.UNO.mcu;
	// A dev server may have been staged without a chip's files: see copy-avr.mjs.
	if (!uno && manifest.sizes && !(`install-${board.mcu}.tar` in manifest.sizes)) {
		throw new Error(`This copy of the compiler has no files for the ${board.mcu}. Run \`npm run avr\` in web/, then reload the page.`);
	}
	const more = (name: string, root: string) => (uno ? Promise.resolve(new Map<string, Uint8Array>()) : archive(held, `${name}-${board.mcu}.tar`, root));
	const [install, core, chipInstall, chipCore, variants, libraries, coreA, objects] = await Promise.all([
		archive(held, 'install.tar', toolchain.PREFIX),
		archive(held, 'arduino.tar', arduino.ARDUINO_ROOT),
		more('install', toolchain.PREFIX),
		more('arduino', arduino.ARDUINO_ROOT),
		Promise.all(
			(manifest.variants ?? []).map(async (path) => [`${arduino.ARDUINO_ROOT}/variants/${path}`, await bytesOf(held, `variants/${path}`)] as const)
		),
		Promise.all(
			manifest.libraries
				.filter((path) => names.includes(path.split('/')[0]))
				.map(async (path) => [`${arduino.LIBRARIES_ROOT}/${path}`, await bytesOf(held, `libraries/${path}`)] as const)
		),
		ahead && bytesOf(held, `prebuilt/${ahead.folder}/core.a`),
		Promise.all(
			(ahead?.libraries ?? [])
				.filter((name) => names.includes(name))
				.map((name) => archive(held, `prebuilt/${ahead!.folder}/${name}.tar`, '/build/libraries'))
		),
		Promise.all(toolchain.TOOLS.filter((name) => !whole || !NOT_FOR_A_SKETCH.includes(name)).map((name) => loadTool(held, name)))
	]);
	const chain = await once(held.made, `chip ${board.mcu}`, async () =>
		toolchain.createToolchain({ tools: held.tools, install: new Map([...install, ...chipInstall]) })
	);
	return {
		chain,
		core: new Map([...core, ...variants, ...chipCore]),
		libraries: new Map(libraries),
		coreA,
		objects: new Map(objects.flatMap((files) => [...files]))
	};
}

/** A library's name and its source's path in it, from where the build has it. */
const LIBRARY = /^\/(?:arduino\/)?libraries\/([^/]+)\/(?:src\/)?(.+)$/;

/**
 * The toolchain, with what is already built handed over in place of being built again,
 * and the ELF file kept. The build hands back the .hex alone: the last tool it runs
 * makes that from the ELF file, which also says what line of the sketch each
 * instruction is from.
 */
function shortened(held: Runtime, board: Board, parts: Awaited<ReturnType<typeof gather>>, progress: (done: number, total: number) => void) {
	const { needs = {} } = held.manifest;
	const { ARDUINO_ROOT, LIBRARIES_ROOT } = held.arduino;
	const kept: { elf?: Uint8Array } = {};
	const cores = [...parts.core.keys()].filter((path) => path.startsWith(`${ARDUINO_ROOT}/cores/`) && /\.(c|cpp|S)$/.test(path));
	let step = 0;
	const toolchain: Toolchain = {
		run(argv, options) {
			if (argv[0] === 'avr-objcopy') kept.elf = options.files?.get(argv.find((arg) => arg.endsWith('.elf')) ?? '');
			// Each file of the core is compiled and then put into the archive.
			if (argv.at(-1)!.startsWith('/build/core/')) progress(++step, cores.length * 2);
			const source = LIBRARY.exec(argv.at(-3) ?? '');
			if (!source) return parts.chain.run(argv, options);
			const [, name, path] = source;
			const object = `/build/libraries/${name}/${path}.o`;
			const own = `${boardKey(board)} ${object}`;
			const made = parts.objects.get(object) ?? held.built.get(own);
			// Built before, with everything it names: nothing to look for, nothing to build.
			const complete = (needs[name] ?? []).every(
				(need) => argv.includes(`-I${LIBRARIES_ROOT}/${need}`) || argv.includes(`-I${ARDUINO_ROOT}/libraries/${need}/src`)
			);
			const files = options.files ?? new Map<string, Uint8Array>();
			if (made && complete) {
				if (argv.includes('-E')) return { status: 0, stdout: '', stderr: '', files };
				return { status: 0, stdout: '', stderr: '', files: new Map([...files, [object, made]]) };
			}
			const result = parts.chain.run(argv, options);
			if (argv.includes('-c') && result.status === 0) held.built.set(own, result.files.get(object)!);
			return result;
		}
	};
	return { toolchain, kept };
}

/** Fetches ahead what compiling this would, so that Compile has little left to wait for. */
async function prepare(request: CompileRequest) {
	const held = await loadRuntime();
	ready = true;
	await gather(held, boardFor(held, request), librariesFor(held.manifest, request.includes));
}

async function compile(request: CompileRequest, say: (reply: CompileReply) => void) {
	const { id, source, target } = request;
	let percent = -1;
	const downloading = () => {
		const now = download.total ? Math.floor((100 * download.done) / download.total) : 0;
		if (now === percent) return;
		percent = now;
		say({ id, stage: 'download', percent });
	};
	let held: Runtime;
	let board: Board;
	let names: string[];
	let parts: Awaited<ReturnType<typeof gather>>;
	try {
		if (!ready) downloading();
		download.heard = downloading;
		held = await loadRuntime();
		ready = true;
		board = boardFor(held, request);
		names = librariesFor(held.manifest, request.includes);
		const coming = gather(held, board, names);
		// Some of it may be on its way still, asked for before Compile was pressed.
		if (download.files > 0) downloading();
		parts = await coming;
	} finally {
		download.heard = undefined;
	}
	say({ id, stage: 'compile' });
	const core = (done: number, total: number) => say({ id, stage: 'compile', percent: Math.floor((100 * done) / total) });
	for (let again = false; ; again = true) {
		held.missed = false;
		const { toolchain, kept } = shortened(held, board, parts, core);
		const key = boardKey(board);
		const result = held.arduino.buildSketch(toolchain, {
			sketch: source,
			arduino: parts.core,
			libraries: parts.libraries,
			board,
			cache: { get: () => parts.coreA ?? held.built.get(key), set: (_, built) => held.built.set(key, built) }
		});
		if (result.ok && result.hex) return { hex: result.hex, elf: kept.elf, diagnostics: result.log };
		// Something was left behind that this sketch turns out to need, a header named by
		// a macro say: once more, with everything.
		const short = held.missed || (request.includes !== null && /fatal error: [^\n]+: No such file or directory/.test(result.log));
		if (again || !short) throw new Error(tooBig(result.log, target) ?? (result.log.trim() || 'Compiling failed.'));
		names = librariesFor(held.manifest, null);
		await Promise.all(held.toolchain.TOOLS.map((name) => loadTool(held, name)));
		parts = await gather(held, board, names);
	}
}

/** Forgets the version held, so the next Compile reads the manifest and fetches afresh. */
function forget() {
	manifest = undefined;
	runtime = undefined;
	ready = false;
}

/** `work`, and once more on the new version if the site was deployed since this worker read the manifest. */
async function current<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (cause) {
		if (!(cause instanceof StaleVersion)) throw cause;
		forget();
		return work().catch((again) => {
			throw again instanceof StaleVersion
				? new Error("Could not load the compiler's files. Reload the page and compile again.")
				: again;
		});
	}
}

scope.onmessage = async ({ data }) => {
	base = data.base;
	try {
		if (data.ahead) {
			await current(() => prepare(data));
			scope.postMessage({ id: data.id, stage: 'ready' });
			return;
		}
		const result = await current(() => compile(data, (reply) => scope.postMessage(reply)));
		scope.postMessage({ id: data.id, ok: true, ...result });
	} catch (cause) {
		scope.postMessage({ id: data.id, ok: false, error: cause instanceof Error ? cause.message : String(cause) });
	}
};
