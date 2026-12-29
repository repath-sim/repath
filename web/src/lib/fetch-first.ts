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

/** Fetch each file into the browser's cache. */
async function fetchAll(files: readonly (string | URL)[], priority: RequestPriority): Promise<void> {
	await Promise.all(
		files.map(async (file) => {
			const answer = await fetch(new URL(file, import.meta.url), { priority });
			if (answer.status === 404) throw new NewVersion(t('repath has a new version. Reload the page.'));
			if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
			await answer.arrayBuffer();
		})
	);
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
