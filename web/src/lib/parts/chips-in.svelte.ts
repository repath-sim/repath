/** Whether the chips' table is in, for what has to be worked out again once it is. */

import { loadChips } from '$lib/schematic/board-loader';

let loaded = $state(false);

export const chipsIn = (): boolean => loaded;

export async function needChips(priority?: RequestPriority): Promise<void> {
	await loadChips(priority);
	loaded = true;
}
