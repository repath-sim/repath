/**
 * The plugin for Claude, as one folder: what `files/` holds, the command line built
 * from this checkout, and the licences of what is in it. `npm run plugin`.
 *
 * Built and never committed, so it cannot fall behind the command line. The
 * engine is built here too, for the same reason: with the Rust of CI, and
 * without the paths of this machine in it.
 */

import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { buildEngine } from '../../web/scripts/wasm.mjs';
import { leaks } from './private.mjs';

const here = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const out = resolve(process.argv[2] ?? here('../dist/plugin'));
const manifest = join(out, '.claude-plugin', 'plugin.json');

// It is emptied first, so it must be ours or new.
if (existsSync(out) && readdirSync(out).length > 0 && !existsSync(manifest)) {
	throw new Error(`${out} is not empty and holds no plugin. Name another folder.`);
}
buildEngine({ released: true });
rmSync(out, { recursive: true, force: true });
cpSync(here('./files'), out, { recursive: true });
cpSync(here('../../LICENSE'), join(out, 'LICENSE'));
cpSync(here('../../web/static/icon-512.png'), join(out, 'icon.png'));

const { version } = JSON.parse(readFileSync(here('../package.json'), 'utf8'));
writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"version": "0.0.0"', `"version": "${version}"`));

await build({
	root: here('..'),
	configFile: here('../vite.config.ts'),
	mode: 'plugin',
	logLevel: 'warn',
	build: { outDir: join(out, 'skills', 'repath', 'scripts') }
});
// Before anybody can copy it anywhere: a folder that says who built it is not left behind.
const said = leaks(out);
if (said.length > 0) {
	rmSync(out, { recursive: true, force: true });
	throw new Error(`The plugin says who built it, so it is not kept:\n${said.join('\n')}`);
}
console.log(`The plugin is in ${out}`);
