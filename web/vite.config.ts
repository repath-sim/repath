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

/** What the page fetches as plain files before it imports it, by the name the asking code has for its list. */
const FETCHED_FIRST = {
	__FLAT_BOARD_FILES__: '/components/Breadboard.svelte',
	__MCU_PANEL_FILES__: '/components/inspector/McuPanel.svelte',
	__PLOT_FILES__: '/components/scope/analysis-plots.ts',
	__PLACER_FILES__: '/breadboard/pair.ts',
	__PATTERN_PANEL_FILES__: '/components/inspector/PatternPanel.svelte',
	__TRACER_PANEL_FILES__: '/components/inspector/TracerPanel.svelte',
	__SERIAL_PLOT_FILES__: '/components/inspector/SerialPlot.svelte',
	__MCU_LISTING_FILES__: '/components/inspector/McuListing.svelte',
	__MCU_DEBUG_FILES__: '/components/inspector/McuDebug.svelte',
	__XY_PLOT_FILES__: '/components/scope/XyPlot.svelte',
	__DECODER_PANEL_FILES__: '/components/scope/DecoderPanel.svelte',
	__MATH_PANEL_FILES__: '/components/scope/MathPanel.svelte',
	__CURSOR_PANEL_FILES__: '/components/scope/CursorPanel.svelte',
	__RUN_SETUP_FILES__: '/components/RunSetup.svelte',
	__SHOW_PANEL_FILES__: '/components/ShowPanel.svelte',
	__SETTINGS_FILES__: '/components/Settings.svelte',
	__WORST_CASE_FILES__: '/components/WorstCase.svelte',
	__SCOPE_FILES__: '/components/Scope.svelte',
	__CHIP_FILES__: '/schematic/chips.ts',
	__SENSOR_FILES__: '/schematic/families/sensors.ts',
	__KIT_FILES__: '/schematic/families/kit.ts',
	__BREAKOUT_FILES__: '/schematic/families/breakouts.ts',
	__PICO_FILES__: '/schematic/families/pico.ts',
	__PICO_ENGINE_FILES__: '/lib/wasm-pico/repath.js',
	__ADAPTER_FILES__: '/schematic/families/adapters.ts',
	__ANALYZER_FILES__: '/schematic/families/analyzers.ts',
	__BENCH_FILES__: '/schematic/families/bench.ts',
	__PATTERN_FILES__: '/schematic/families/patterns.ts',
	__TRACER_FILES__: '/schematic/families/tracer.ts',
	__BOARD_3D_FILES__: '/components/Breadboard3D.svelte',
	__CASES_FILES__: '/three/models/cases.ts',
	__MODULES_FILES__: '/three/models/modules.ts'
};

/**
 * Tells the page which files each of those needs that it does not have yet, so
 * that it can fetch them before it imports them: see `fetch-first.ts`. Written
 * once the files have their names.
 */
function fetchedFirstFiles(): Plugin {
	return {
		name: 'fetched-first-files',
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
				for (const [name, module] of Object.entries(FETCHED_FIRST)) {
					const wanted = chunks.find((chunk) => chunk.moduleIds.some((id) => id.endsWith(module)));
					const asking = chunks.filter((chunk) => chunk.code.includes(name));
					if (!wanted || asking.length === 0) this.error(`${module} has no chunk, or nothing asks for its files`);
					for (const chunk of asking) {
						const had = reached(chunk.fileName);
						const files = [...reached(wanted.fileName)].filter((file) => !had.has(file));
						const styles = files.flatMap((file) => [...((bundle[file] as typeof chunk).viteMetadata?.importedCss ?? [])]);
						const from = posix.dirname(chunk.fileName);
						chunk.code = chunk.code.replaceAll(name, JSON.stringify([...files, ...new Set(styles)].map((file) => posix.relative(from, file))));
					}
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
		fetchedFirstFiles(),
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
