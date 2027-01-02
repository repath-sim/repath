/**
 * The 3D board while no view shows it. A new one has to compile its shaders
 * again, which is most of what opening it takes, so going to the schematic and
 * back goes on with the one that was there.
 */

import type { Stage } from './stage';

/** How long it is kept: it holds memory of the graphics card. */
const KEPT_FOR = 5 * 60_000;

let kept: { stage: Stage; timer: ReturnType<typeof setTimeout> } | null = null;

/** Keep this one for the next view. */
export function keepStage(stage: Stage): void {
	dropStage();
	if (stage.lost) return stage.dispose();
	stage.rest();
	kept = { stage, timer: setTimeout(dropStage, KEPT_FOR) };
}

/** The one that was kept, or null for none or one whose context was taken away. */
export function takeStage(): Stage | null {
	if (kept?.stage.lost) dropStage();
	const stage = kept?.stage ?? null;
	clearTimeout(kept?.timer);
	kept = null;
	return stage;
}

function dropStage(): void {
	clearTimeout(kept?.timer);
	kept?.stage.dispose();
	kept = null;
}
