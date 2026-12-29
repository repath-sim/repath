/**
 * A part of the screen which is not in the first download: it is fetched when
 * it is to be shown, or before that once the page has nothing to do.
 */

import { fetchFirst } from './fetch-first';
import { whenIdle } from './when-idle';

export class DeferredView<View> {
	/** The view, once it has arrived. */
	view = $state.raw<View | null>(null);
	/** It was asked for, to be shown, and did not come. */
	failed = $state(false);
	/** Why it did not. */
	cause = $state.raw<unknown>(null);
	private readonly ask: (priority: RequestPriority) => Promise<{ default: unknown }>;

	constructor(files: () => readonly (string | URL)[], load: () => Promise<{ default: unknown }>) {
		this.ask = fetchFirst(files, load);
	}

	private async fetch(priority: RequestPriority): Promise<void> {
		this.view = (await this.ask(priority)).default as View;
	}

	/** It is to be shown now. What failed before is asked for again. */
	async open(): Promise<void> {
		this.failed = false;
		if (this.view) return;
		try {
			await this.fetch('auto');
		} catch (cause) {
			this.cause = cause;
			this.failed = true;
		}
	}

	/**
	 * Fetch it once the page is loaded and idle, so that it opens at once,
	 * and opens in a tab that has gone offline or that is older than what is now
	 * served. Not on a connection that asks to save data. Gives what cancels it.
	 */
	prepare(): () => void {
		return whenIdle(() => {
			if (!this.view) this.fetch('low').catch(() => {});
		});
	}
}
