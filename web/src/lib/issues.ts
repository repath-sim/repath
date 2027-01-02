/**
 * What is wrong with the circuit, apart from how it is listed: the details
 * panel lists it, and where that panel is put away a count stands for it.
 */

import type { App } from './state.svelte';

/** Microcontrollers whose CPU stopped during the run. */
export const stoppedChips = (app: App) =>
	Object.entries(app.mcuLogs).flatMap(([name, log]) => (log.fault ? [{ name, ...log.fault }] : []));

/** What the programs met that a real board would let pass in silence, or that is not simulated. */
export const chipNotices = (app: App) =>
	Object.entries(app.mcuLogs).flatMap(([name, log]) => log.notices.map((notice) => ({ name, peripheral: notice.peripheral })));

/** Whether a frequency sweep or a noise analysis was taken with some of the logic unread. */
export const logicUnread = (app: App): boolean =>
	app.analysis === 'frequency'
		? !!app.acResult?.logicUnread
		: app.analysis === 'noise' && !!app.noiseResult?.traces.some((trace) => trace.run.logicUnread);

/** How many things there are to look at, and whether one of them stopped or broke something. */
export function problems(app: App): { count: number; severe: boolean } {
	const broken = (app.failure ? 1 : 0) + stoppedChips(app).length + app.burnouts.length;
	const doubtful =
		app.boardMistakes.length + app.warnings.length + chipNotices(app).length + (logicUnread(app) ? 1 : 0) + (app.sweepShort ? 1 : 0);
	return { count: broken + doubtful, severe: broken > 0 };
}
