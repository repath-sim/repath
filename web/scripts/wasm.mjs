/**
 * The engine, built for the browser and for the command line: `npm run wasm`.
 *
 * Rust writes into a binary the path of each file a panic can come from, which
 * on the machine that builds it starts in somebody's home folder. Those
 * prefixes are rewritten, so that an engine we give away does not say who
 * built it, or where.
 *
 * `--pico` builds the second engine instead, the one with the Raspberry Pi Pico,
 * into `lib/wasm-pico`: a circuit without a Pico is not to download any of it.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** Only an engine with the Pico says this: it is in what the netlist answers to a wrong pin. */
const PICO_MARK = 'GP0 to GP29';

/** `released` builds with the Rust of CI, which is the one the site's engine comes from. */
export function buildEngine({ released = false, pico = false } = {}) {
	const env = { ...process.env };
	if (released) {
		const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
		env.RUSTUP_TOOLCHAIN = /^\s*RUST_VERSION:\s*([\d.]+)/m.exec(ci)[1];
	}
	const rustc = (...args) => execFileSync('rustc', args, { cwd: root, env, encoding: 'utf8' }).trim();
	const sysroot = rustc('--print', 'sysroot');
	const commit = /^commit-hash: (\w+)/m.exec(rustc('-vV'))[1];
	// Where two match, the later one is used: the broadest comes first.
	const rewritten = [
		[homedir(), '/build'],
		[root, '/repath'],
		[env.CARGO_HOME ?? join(homedir(), '.cargo'), '/cargo'],
		[sysroot, '/rust'],
		// The standard library's own sources, named as a compiler without them names them.
		[join(sysroot, 'lib', 'rustlib', 'src', 'rust'), `/rustc/${commit}`]
	];
	// Separated by a byte no path holds: a home folder may have a space in it.
	const given = env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ?? env.RUSTFLAGS?.split(' ').filter(Boolean) ?? [];
	env.CARGO_ENCODED_RUSTFLAGS = [...given, ...rewritten.map(([from, to]) => `--remap-path-prefix=${from}=${to}`)].join('\x1f');

	const folder = pico ? 'wasm-pico' : 'wasm';
	const build = `build crates/repath-wasm --release --target web --out-dir ../../web/src/lib/${folder} --out-name repath`;
	const features = pico ? ['--', '--features', 'rp2040'] : [];
	execFileSync('wasm-pack', [...build.split(' '), ...features], { cwd: root, env, stdio: 'inherit' });

	const engine = readFileSync(join(root, 'web', 'src', 'lib', folder, 'repath_bg.wasm'));
	if (engine.includes(PICO_MARK) !== pico) {
		throw new Error(pico ? 'the engine for the Pico was built without it' : 'the Pico got into the engine everybody downloads');
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	buildEngine({ pico: process.argv.includes('--pico') });
}
