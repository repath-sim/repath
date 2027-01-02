/**
 * Attach to what is dragged by finger with no scrolling of the browser's own.
 *
 * `touch-action: none` stops the scroll and not the fling: Chrome still sees
 * one in a quick drag, and takes the next tap, on whatever it lands, as the one
 * that stops it. The press arrives and its click does not.
 */
export function noFling(node: HTMLElement): () => void {
	const mine = (event: TouchEvent) => {
		// What is pressed or typed in, over the drawing, keeps what the browser does for it.
		if (event.cancelable && !(event.target as Element).closest('button, input')) event.preventDefault();
	};
	node.addEventListener('touchmove', mine, { passive: false });
	return () => node.removeEventListener('touchmove', mine);
}
