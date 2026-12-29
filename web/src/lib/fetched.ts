/**
 * Scripts that come after the page: fetched first, as plain files, and
 * imported when all of them are here.
 *
 * A browser that could not fetch a module says so again at each `import()` of
 * it until the page is reloaded; Chromium and WebKit both do. A plain file that
 * did not come can be asked for again.
 */

/**
 * Import with `load` what needs `files`, once each of them is in the browser's
 * cache. They are named from `base`, the script that asks: `vite.config.ts`
 * writes their names there in the build. There are none in development.
 */
export async function importFetched<T>(files: readonly string[], base: string, load: () => Promise<T>, priority: RequestPriority = 'auto'): Promise<T> {
	await Promise.all(
		files.map(async (file) => {
			const answer = await fetch(new URL(file, base), { priority });
			if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
			await answer.arrayBuffer();
		})
	);
	return load();
}
