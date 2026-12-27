import { defineConfig, devices } from '@playwright/test';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

/**
 * The browser checks: the built site, served the way it is deployed, driven by
 * a real Chromium.
 *
 * The specs live with the rest of the suite in the private `tests/` mount, at
 * `tests/e2e`. They are run against `build/`, not against the dev server: the
 * dev server compiles on demand and does not tree-shake, and the bugs these
 * checks exist for were in the shipped bundle.
 */

/**
 * A port of this checkout's own, taken from where it is, so that several
 * worktrees can run these at once. `E2E_PORT` names another, and tells the
 * specs which one it is.
 */
const PORT =
	Number(process.env.E2E_PORT) ||
	20_000 + (createHash('sha1').update(fileURLToPath(import.meta.url)).digest().readUInt16BE(0) % 10_000);
process.env.E2E_PORT = String(PORT);
const CI = !!process.env.CI;

export default defineConfig({
	testDir: '../tests/e2e',
	// Each spec gets a browser context of its own, so nothing — a draft in
	// IndexedDB, a folded shelf in localStorage — leaks from one to the next.
	fullyParallel: true,
	forbidOnly: CI,
	// None, deliberately. A check that passes on its second try is a check that
	// fails some of the time, and a retry would hide exactly that.
	retries: 0,
	// The engine solves on the main thread; four pages at once on a two-core
	// runner is a test of the runner.
	workers: CI ? 2 : 3,
	// Quiet in CI for the same reason as the unit suite: the log of a public
	// repository is public, and a verbose reporter names every check in a
	// private suite. A failure is still reported in full.
	reporter: CI ? 'dot' : 'list',
	timeout: 60_000,
	expect: { timeout: 15_000 },
	outputDir: 'test-results',
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		viewport: { width: 1440, height: 900 },
		// The checks find things by their English names, whatever the machine speaks.
		locale: 'en-US',
		// Kept only when something failed, and without the spec sources in it:
		// the trace is uploaded from a public repository, the specs are private.
		trace: { mode: 'retain-on-failure', sources: false },
		screenshot: 'only-on-failure'
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				viewport: { width: 1440, height: 900 },
				// The 3D board needs WebGL2, and a runner has no GPU. Headless Chromium
				// draws it in software by itself today, and Chrome is taking that
				// fallback away: asked for by name, an upgrade cannot remove it by surprise.
				launchOptions: { args: ['--enable-unsafe-swiftshader'] }
			}
		}
	],
	webServer: {
		// `vite preview` over `build/`, which is what `vite build` leaves and what
		// is deployed. Bound to 127.0.0.1 only, by the config it is given.
		command: `npx vite preview --config e2e.vite.config.ts --port ${PORT} --strictPort`,
		url: `http://127.0.0.1:${PORT}`,
		// Never a server that is already there: it may serve another build. A port
		// in use stops the run and says so.
		reuseExistingServer: false,
		timeout: 60_000
	}
});
