/**
 * Where each of a circuit's drawings was last looked at from, for the way back
 * to it: going to the other drawing and coming back is not opening it again.
 * Another circuit that arrives is looked at afresh.
 */
const looks = new Map<string, { of: string; look: unknown }>();

/** `of` is the circuit it was of. A null look is one nobody chose. */
export function leaveLook(drawing: string, of: string, look: unknown): void {
	if (look === null) looks.delete(drawing);
	else looks.set(drawing, { of, look });
}

/** The look a drawing of the circuit was left with, or null for the first one at it. */
export function lastLook<T>(drawing: string, of: string): T | null {
	const last = looks.get(drawing);
	return last?.of === of ? (last.look as T) : null;
}
