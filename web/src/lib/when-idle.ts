/**
 * Run it once the page is loaded and idle, for what is fetched ahead of its use.
 * Not on a connection that asks to save data. Gives what cancels it.
 */
export function whenIdle(start: () => void): () => void {
	if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return () => {};
	let cancel = () => {};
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
