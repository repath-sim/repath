/** A hand on the 3D board's push-button: each press and release handed to the run as it comes. */

import { contactControlFrom, keptOperations } from '$lib/schematic/contacts';
import type { Instance } from '$lib/schematic/model';

interface Run {
	readonly time: number;
	readonly capture: { readonly earliest: number };
	setWaveform(source: string, waveform: unknown): unknown;
}

export function handOn(button: Instance, run: Run) {
	let flips: number[] = [];
	return {
		/** When the contacts have been moved, or are yet to be. */
		get flips(): readonly number[] {
			return flips;
		},
		move(down: boolean): void {
			if ((flips.length % 2 === 1) === down) return;
			flips = keptOperations(button, [...flips, run.time], run.capture.earliest);
			run.setWaveform(`${button.name}__actuator`, { type: 'pwl', points: contactControlFrom(button, flips, run.time) });
		}
	};
}
