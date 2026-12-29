/**
 * Code that comes after the page.
 *
 * A browser that could not fetch a module says so again at each `import()` of
 * it until the page is reloaded; Chromium and WebKit both do. So its files are
 * fetched first, as plain files, and imported when all of them are here: what
 * did not come can then be asked for again. The names of the files are written
 * into the build by `vite.config.ts`.
 */

import { t } from './i18n';

/** A file the server no longer has: its name was a newer version's to change, and only a reload learns the new one. */
export class NewVersion extends Error {}

/**
 * How long with no byte of any of them before they are given up on. A line that
 * is up and carries nothing fails no fetch, and whoever waits for one that was
 * asked for over it would wait with nothing said.
 */
export const STALL_MS = 30_000;

/** Fetch each file into the browser's cache. */
async function fetchAll(files: readonly (string | URL)[], priority: RequestPriority): Promise<void> {
	const stalled = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Of all of them: some wait their turn while others arrive.
	const moved = () => {
		clearTimeout(timer);
		timer = setTimeout(() => stalled.abort(new Error(t('No answer from the network.'))), STALL_MS);
	};
	moved();
	try {
		await Promise.all(
			files.map(async (file) => {
				const answer = await fetch(new URL(file, import.meta.url), { priority, signal: stalled.signal });
				if (answer.status === 404) throw new NewVersion(t('repath has a new version. Reload the page.'));
				if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
				moved();
				const reader = answer.body?.getReader();
				while (reader && !(await reader.read()).done) moved();
			})
		);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Ask for a module when it is wanted. It is fetched once; what failed, or is
 * about to, is asked for again by the next that wants it.
 */
export function fetchFirst<T>(
	files: () => readonly (string | URL)[],
	load: () => Promise<T>
): (priority?: RequestPriority) => Promise<T> {
	let loading: Promise<T> | null = null;
	const ask = (priority: RequestPriority) =>
		(loading ??= fetchAll(files(), priority)
			.then(load)
			.catch((cause) => {
				loading = null;
				throw cause;
			}));
	// What is on its way may be from before the connection was lost.
	return (priority = 'auto') => (loading ? loading.catch(() => ask(priority)) : ask(priority));
}
