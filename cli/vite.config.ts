import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/** Where wasm-pack leaves the engine: built once, for the app and for this. */
const ENGINE = path('../web/src/lib/wasm/repath_bg.wasm');
/** The one with the Raspberry Pi Pico, read only for a circuit with one. */
const PICO_ENGINE = path('../web/src/lib/wasm-pico/repath_bg.wasm');
/** What the app writes on a circuit with. */
const FONT = path('../web/node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2');

/**
 * The licences of the packages that end up in the program, which have to travel with it.
 * The Rust crates in the engine are not seen here: they are named by hand.
 */
function licences(modules: readonly string[]): string {
	const folders = new Set<string>();
	for (const id of modules) {
		const found = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(id);
		if (found) folders.add(found[1]);
	}
	const packages = [...folders].map((folder) => {
		const { name, version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
		// A package of a family may keep its licence a folder up, or nowhere.
		const at = [folder, dirname(folder)].find((where) => existsSync(where) && readdirSync(where).some((f) => /^licen[cs]e/i.test(f)));
		const text = at ? readFileSync(join(at, readdirSync(at).find((f) => /^licen[cs]e/i.test(f))!), 'utf8').trim() : '';
		return `${name} ${version} (${license})\n\n${text}`;
	});
	const crates = 'In repath_bg.wasm and repath_pico_bg.wasm, from Rust: serde, serde_json, wasm-bindgen, serde-wasm-bindgen and\nconsole_error_panic_hook, each under MIT or Apache-2.0, and the Rust standard library.';
	return `${[...packages.sort(), crates].join('\n\n---\n\n')}\n`;
}

/** `plugin` mode is the program of the plugin for Claude: see plugin/build.mjs. */
export default defineConfig(({ mode }) => ({
	publicDir: false,
	resolve: {
		alias: [
			{ find: '$lib', replacement: path('../web/src/lib') },
			{ find: '$cli', replacement: path('./src') },
			// For the suite, which is outside this folder and so finds no package by itself.
			...['', '/stdio', '/validators/ajv'].map((entry) => ({
				find: new RegExp(`^@modelcontextprotocol/client${entry}$`),
				replacement: path(`./node_modules/@modelcontextprotocol/client/dist${entry || '/index'}.mjs`)
			})),
			{ find: /^zod$/, replacement: path('./node_modules/zod/index.js') }
		]
	},
	// One file with everything in it, so that running it needs no install. The canvas cannot be: it is a native
	// program. Without it there are no pictures, and the rest works.
	ssr: { noExternal: true, external: ['@napi-rs/canvas'] },
	build: {
		ssr: path('./src/repath.ts'),
		// The plugin runs on whatever Node is there, and has no compiler, which is what asks for more.
		target: mode === 'plugin' ? 'node18' : 'node22',
		minify: false,
		// `codeSplitting`: what the editor loads on demand goes in the one file too.
		rolldownOptions: { output: { entryFileNames: 'repath.mjs', banner: '#!/usr/bin/env node', codeSplitting: false } }
	},
	plugins: [
		{
			name: 'copy-what-is-loaded',
			writeBundle: ({ dir }, bundle) => {
				copyFileSync(ENGINE, join(dir!, 'repath_bg.wasm'));
				copyFileSync(PICO_ENGINE, join(dir!, 'repath_pico_bg.wasm'));
				// The font is for PNG, which the plugin does not make.
				if (mode !== 'plugin') return void copyFileSync(FONT, join(dir!, 'geist-mono.woff2'));
				const modules = Object.values(bundle).flatMap((file) => (file.type === 'chunk' ? Object.keys(file.modules) : []));
				writeFileSync(join(dir!, '..', '..', '..', 'THIRD-PARTY-LICENSES.txt'), licences(modules));
			}
		}
	],
	test: {
		// The suite is private and mounted at `tests/`; see CONTRIBUTING.md.
		include: ['../tests/cli/**/*.test.ts'],
		environment: 'node',
		// The same reason as in web/vitest.config.ts: a hang, not a slow machine.
		testTimeout: 30_000,
		hookTimeout: 30_000
	}
}));
