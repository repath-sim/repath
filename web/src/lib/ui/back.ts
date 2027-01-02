/**
 * Back on Android closes what lies over the page, and does not leave the page.
 * Call it when that opens, and what it gives once it has closed. It does
 * nothing in a browser without `CloseWatcher`.
 */
export function onBack(close: () => void): () => void {
	const Watcher = (window as { CloseWatcher?: new () => { onclose: (() => void) | null; destroy(): void } }).CloseWatcher;
	if (!Watcher) return () => {};
	const watcher = new Watcher();
	watcher.onclose = close;
	return () => watcher.destroy();
}
