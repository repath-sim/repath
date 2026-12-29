import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { version } from './package.json';

/** Served to this machine only. A dev server that others can reach has run their code before. */
const host = '127.0.0.1';

/**
 * The commit this build is made from, short. CI names it: a pull request's own
 * `GITHUB_SHA` is a merge commit nobody can look up, so the workflow passes the
 * branch's head as `BUILD_COMMIT`, and on a push to `main` that is `GITHUB_SHA`
 * itself, which is what production gets. Locally git answers. With neither, as
 * in a source archive, the build still works and says no commit.
 */
function commit(): string {
	const named = process.env.BUILD_COMMIT || process.env.GITHUB_SHA;
	if (named) return named.slice(0, 7);
	try {
		return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	} catch {
		return '';
	}
}

/**
 * Tells the page which files only the flat board needs, so that it can fetch
 * them before it imports them: see `flat-board.svelte.ts`. Written once the
 * files have their names.
 */
function flatBoardFiles(): Plugin {
	const NAME = '__FLAT_BOARD_FILES__';
	return {
		name: 'flat-board-files',
		apply: 'build',
		generateBundle: {
			order: 'post',
			handler(_, bundle) {
				if (this.environment.name !== 'client') return;
				const reached = (file: string, seen = new Set<string>()): Set<string> => {
					const chunk = bundle[file];
					if (chunk?.type !== 'chunk' || seen.has(file)) return seen;
					seen.add(file);
					for (const next of chunk.imports) reached(next, seen);
					return seen;
				};
				const chunks = Object.values(bundle).filter((item) => item.type === 'chunk');
				const board = chunks.find((chunk) => chunk.facadeModuleId?.endsWith('/components/Breadboard.svelte'));
				const asking = chunks.filter((chunk) => chunk.code.includes(NAME));
				if (!board || asking.length === 0) this.error('the flat board has no chunk of its own, or nothing asks for its files');
				for (const chunk of asking) {
					const had = reached(chunk.fileName);
					const files = [...reached(board.fileName)].filter((file) => !had.has(file));
					const styles = files.flatMap((file) => [...((bundle[file] as typeof chunk).viteMetadata?.importedCss ?? [])]);
					const from = posix.dirname(chunk.fileName);
					chunk.code = chunk.code.replaceAll(NAME, JSON.stringify([...files, ...new Set(styles)].map((file) => posix.relative(from, file))));
				}
			}
		}
	};
}

export default defineConfig({
	define: { __APP_VERSION__: JSON.stringify(version), __APP_COMMIT__: JSON.stringify(commit()) },
	server: { host },
	preview: { host },
	build: {
		rolldownOptions: {
			// `$lib/ui` is one door to all the components, and a page that took a button
			// got every one with it: the embed paid for menus it never opens.
			treeshake: {
				moduleSideEffects: [{ test: /[\\/]src[\\/]lib[\\/]ui[\\/][^?]*\.(svelte|ts)$/, sideEffects: false }]
			}
		}
	},
	plugins: [
		flatBoardFiles(),
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// repath is a fully static app: the simulation runs in the browser, so
			// there is no server to deploy and it can be hosted anywhere for free.
			adapter: adapter({ fallback: 'index.html' })
		})
	]
});
