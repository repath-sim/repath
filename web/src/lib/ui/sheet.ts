/**
 * A sheet at the foot of a phone, moved by its top edge: down to put it away,
 * up for more of it. It stays under the finger, and is let go of where it was
 * heading rather than where the finger left it.
 */

import { SIDEWAYS_QUERY } from '$lib/drawers';

export type Detent = 'closed' | 'half' | 'tall';

/** Where a sheet goes when let go: `moved` is down in pixels, `speed` in pixels a millisecond. */
export function restAt(from: 'half' | 'tall', moved: number, speed: number, height: number): Detent {
	const heading = moved + speed * 150;
	if (from === 'half') return heading > height * 0.35 ? 'closed' : heading < -60 ? 'tall' : 'half';
	return heading > height * 0.6 ? 'closed' : heading > 60 ? 'half' : 'tall';
}

/** Attach to the sheet's top edge. The sheet is what it is in. */
export function sheetHandle(at: () => 'half' | 'tall', go: (to: Detent) => void) {
	return (handle: HTMLElement): (() => void) => {
		const sheet = handle.parentElement!;
		let held: { id: number; y: number; height: number; last: number; time: number; speed: number } | null = null;

		const down = (event: PointerEvent) => {
			if (held || !event.isPrimary || (event.target as Element).closest('button')) return;
			// Beside the drawing it has all the height there is.
			if (window.matchMedia(SIDEWAYS_QUERY).matches) return;
			held = { id: event.pointerId, y: event.clientY, height: sheet.offsetHeight, last: event.clientY, time: event.timeStamp, speed: 0 };
			handle.setPointerCapture(event.pointerId);
			sheet.style.transition = 'none';
		};
		const move = (event: PointerEvent) => {
			if (event.pointerId !== held?.id) return;
			const moved = event.clientY - held.y;
			const elapsed = event.timeStamp - held.time;
			if (elapsed > 0) held.speed = (event.clientY - held.last) / elapsed;
			held.last = event.clientY;
			held.time = event.timeStamp;
			sheet.style.transform = moved > 0 ? `translateY(${moved}px)` : '';
			// Past the top it gives a little and no more.
			const up = at() === 'tall' ? Math.min(0, moved) / 6 : Math.min(0, moved);
			sheet.style.height = up < 0 ? `${held.height - up}px` : '';
		};
		const release = () => {
			sheet.style.transition = sheet.style.transform = sheet.style.height = '';
			held = null;
		};
		const up = (event: PointerEvent) => {
			if (event.pointerId !== held?.id) return;
			const moved = event.clientY - held.y;
			// A finger that rested before it let go was not throwing.
			const speed = event.timeStamp - held.time > 80 ? 0 : held.speed;
			const to = Math.abs(moved) < 4 ? (at() === 'tall' ? 'half' : 'tall') : restAt(at(), moved, speed, held.height);
			release();
			go(to);
		};
		const cancel = (event: PointerEvent) => {
			if (event.pointerId === held?.id) release();
		};

		handle.addEventListener('pointerdown', down);
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', up);
		handle.addEventListener('pointercancel', cancel);
		return () => {
			handle.removeEventListener('pointerdown', down);
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', up);
			handle.removeEventListener('pointercancel', cancel);
		};
	};
}
