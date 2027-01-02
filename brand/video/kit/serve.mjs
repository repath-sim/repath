// The app and the stage, served for the recorder or for a browser.
//
//   node kit/serve.mjs    -> http://127.0.0.1:5199/__stage, the empty stage
//                            http://127.0.0.1:5199/, the app
//
// The app is served by its own Vite configuration, so what is filmed is the app and not a copy
// of it. The stage is one more page of that server. Vite, Svelte and the headless browser are
// the ones `npm ci` puts in `web/node_modules`, and this folder installs nothing of its own.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
export const WEB = join(ROOT, 'web');
export const PORT = Number(process.env.PORT ?? 5199);
export const STAGE = `http://127.0.0.1:${PORT}/__stage`;

/** A package of the app, by its name: this folder has no `node_modules` to find it in. */
export async function fromWeb(name) {
	const folder = join(WEB, 'node_modules', name);
	const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
	let entry = manifest.exports?.['.'] ?? manifest.exports;
	while (entry && typeof entry !== 'string') entry = entry.import ?? entry.default ?? entry.node;
	return import(pathToFileURL(join(folder, entry ?? manifest.module ?? manifest.main)).href);
}

const slashes = (path) => path.replaceAll('\\', '/');
const page = slashes(join(HERE, 'page'));

const stage = () => ({
	name: 'film-stage',
	// Before the app's own pages, one of which answers every address.
	enforce: 'pre',
	// Not built, the page of the embed meets an import cycle from the wrong side. It starts as the
	// page of the app does. The built app has no such order.
	transform(code, id) {
		if (slashes(id).endsWith('/routes/embed/+page.svelte')) return code.replace(/<script lang="ts">/, "$&\n\timport '$$lib/components/inspector/Inspector.svelte';");
	},
	configureServer(server) {
		server.middlewares.use(async (request, response, next) => {
			if (request.url.split('?')[0] !== '/__stage') return next();
			const source = readFileSync(join(HERE, 'page', 'index.html'), 'utf8').replace('%PAGE%', `/@fs/${page}`);
			response.setHeader('Content-Type', 'text/html');
			response.end(await server.transformIndexHtml(request.url, source));
		});
	}
});

export async function serve() {
	if (!existsSync(join(WEB, 'src/lib/wasm/repath_bg.wasm'))) throw new Error('No engine: run `npm run wasm` in web/.');
	// SvelteKit takes the folder it is started in for the app's.
	process.chdir(WEB);
	const { createServer } = await fromWeb('vite');
	const server = await createServer({
		configFile: join(WEB, 'vite.config.ts'),
		root: WEB,
		logLevel: 'error',
		cacheDir: join(WEB, 'node_modules', '.vite-film'),
		plugins: [stage()],
		// Found halfway through a scene, a package would make Vite load the page again.
		optimizeDeps: {
			include: ['three', 'svelte', '@human-kit/ui', 'tailwind-merge', 'tailwind-variants', '@lucide/svelte']
		},
		resolve: { dedupe: ['svelte', '@fontsource-variable/geist', '@fontsource-variable/geist-mono'] },
		// One address, on this machine only. Nothing is watched: a file saved during a render is for the next one.
		server: { host: '127.0.0.1', port: PORT, strictPort: true, hmr: false, watch: null, fs: { allow: [ROOT] } }
	});
	await server.listen();
	return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	await serve();
	console.log(STAGE);
}
