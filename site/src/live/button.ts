/** A hand on the 3D board's push-button: each press and release handed to the run as it comes. */

import { contactControlFrom, inRun, keptOperations } from '$lib/schematic/contacts';
import type { Instance } from '$lib/schematic/model';

interface Run {
	readonly time: number;
	readonly capture: { readonly earliest: number };
	setWaveform(source: string, waveform: unknown): unknown;
}

/** `least` is the shortest the button is held down, or left up, in seconds of the run. */
export function handOn(button: Instance, run: Run, least: number) {
	let flips: number[] = [];
	return {
		/** When the contacts have been moved, or are yet to be. */
		get flips(): readonly number[] {
			return flips;
		},
		move(down: boolean): void {
			if ((flips.length % 2 === 1) === down) return;
			// A click can be over inside one frame, which is one instant of the run.
			const at = inRun(Math.max(run.time, (flips[flips.length - 1] ?? -Infinity) + least));
			flips = keptOperations(button, [...flips, at], run.capture.earliest);
			run.setWaveform(`${button.name}__actuator`, { type: 'pwl', points: contactControlFrom(button, flips, run.time) });
		}
	};
}
