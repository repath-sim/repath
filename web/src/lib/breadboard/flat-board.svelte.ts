/**
 * The flat board, which is not in the first download: it is fetched when a
 * board is opened, or before that once the page has nothing to do.
 *
 * A browser that could not fetch a module says so again at each `import()` of
 * it until the page is reloaded; Chromium and WebKit both do. So the files are
 * fetched first, as plain files, and imported when all of them are here: what
 * did not come can then be asked for again.
 */

import type { Component } from 'svelte';

export type FlatBoardView = Component<Record<string, never>, { fitToContent(): void; viewCentre(): { x: number; y: number } | undefined }>;

/** The scripts and the styles that only the flat board needs, from where this one is: `vite.config.ts` writes them in the build. */
declare const __FLAT_BOARD_FILES__: readonly string[];

/** Fetch each file into the browser's cache. */
async function fetchAll(files: readonly string[], priority: RequestPriority): Promise<void> {
	await Promise.all(
		files.map(async (file) => {
			const answer = await fetch(new URL(file, import.meta.url), { priority });
			if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
			await answer.arrayBuffer();
		})
	);
}

export class FlatBoard {
	/** The view, once it has arrived. */
	view = $state.raw<FlatBoardView | null>(null);
	/** It was asked for, to be shown, and did not come. */
	failed = $state(false);
	private loading: Promise<void> | null = null;

	constructor(
		private readonly files: () => readonly string[],
		private readonly load: () => Promise<{ default: unknown }>
	) {}

	private fetch(priority: RequestPriority): Promise<void> {
		this.loading ??= fetchAll(this.files(), priority)
			.then(this.load)
			.then((module) => {
				this.view = module.default as FlatBoardView;
			})
			.finally(() => (this.loading = null));
		return this.loading;
	}

	/** A board is to be shown now. What failed before is asked for again. */
	async open(): Promise<void> {
		this.failed = false;
		// What is on its way may be from before the connection was lost.
		await this.loading?.catch(() => {});
		if (this.view) return;
		try {
			await this.fetch('auto');
		} catch {
			this.failed = true;
		}
	}

	/**
	 * Fetch it once the page is loaded and idle, so that a board opens at once,
	 * and opens in a tab that has gone offline or that is older than what is now
	 * served. Not on a connection that asks to save data. Gives what cancels it.
	 */
	prepare(): () => void {
		if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return () => {};
		let cancel = () => {};
		const start = () => {
			if (!this.view) this.fetch('low').catch(() => {});
		};
		const wait = () => {
			// Safari has no idle callback.
			if (typeof requestIdleCallback === 'function') {
				const id = requestIdleCallback(start);
				cancel = () => cancelIdleCallback(id);
			} else {
				const id = setTimeout(start, 2000);
				cancel = () => clearTimeout(id);
			}
		};
		if (document.readyState === 'complete') wait();
		else {
			window.addEventListener('load', wait, { once: true });
			cancel = () => window.removeEventListener('load', wait);
		}
		return () => cancel();
	}
}

export const flatBoard = new FlatBoard(
	() => (import.meta.env.PROD ? __FLAT_BOARD_FILES__ : []),
	() => import('../components/Breadboard.svelte')
);
