// The page of the film, served for the recorder or for a browser.
//
//   node serve.mjs    -> http://127.0.0.1:5199, to look at the film while it is written
//
// The film is made of the app itself: its page, its engine and its parts, read from `web/`.
// So are the tools. Vite, Svelte, Tailwind and the headless browser are the ones `npm ci` puts
// in `web/node_modules`, and this folder installs nothing of its own.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
export const WEB = join(ROOT, 'web');
export const PORT = 5199;

/** A package of the app, by its name: this folder has no `node_modules` to find it in. */
export async function fromWeb(name) {
	const folder = join(WEB, 'node_modules', name);
	const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
	let entry = manifest.exports?.['.'] ?? manifest.exports;
	while (entry && typeof entry !== 'string') entry = entry.import ?? entry.default ?? entry.node;
	return import(pathToFileURL(join(folder, entry ?? manifest.module ?? manifest.main)).href);
}

const slashes = (path) => path.replaceAll('\\', '/');

// The film has one page. It is not in `web/`, which is the root, so it is handed out here.
const page = () => ({
	name: 'film-page',
	configureServer(server) {
		server.middlewares.use(async (request, response, next) => {
			if (request.url.split('?')[0] !== '/') return next();
			const source = readFileSync(join(HERE, 'index.html'), 'utf8').replace(
				'%FILM%',
				`/@fs/${slashes(join(HERE, 'src'))}`
			);
			response.setHeader('Content-Type', 'text/html');
			response.end(await server.transformIndexHtml(request.url, source));
		});
	}
});

export async function serve() {
	const { createServer } = await fromWeb('vite');
	const { svelte } = await fromWeb('@sveltejs/vite-plugin-svelte');
	const { default: tailwindcss } = await fromWeb('@tailwindcss/vite');

	const server = await createServer({
		configFile: false,
		root: WEB,
		logLevel: 'error',
		plugins: [
			tailwindcss(),
			svelte({
				configFile: false,
				// As the app compiles itself: runes in its own files, and each library as it asks.
				compilerOptions: {
					runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
				}
			}),
			page()
		],
		resolve: {
			alias: {
				$lib: slashes(join(WEB, 'src', 'lib')),
				$web: slashes(join(WEB, 'src'))
			},
			// The files of the film are outside the root: what they import is found in the app.
			dedupe: ['svelte', '@fontsource-variable/geist', '@fontsource-variable/geist-mono']
		},
		// One address, on this machine only.
		server: { host: '127.0.0.1', port: PORT, strictPort: true, fs: { allow: [ROOT] } }
	});
	await server.listen();
	return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	await serve();
	console.log(`http://127.0.0.1:${PORT}`);
}
