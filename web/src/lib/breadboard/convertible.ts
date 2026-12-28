/**
 * When "Make a breadboard" is offered. Apart from the conversion itself, since
 * every page asks this and only one who takes the offer loads the rest.
 */

import type { Instance, Schematic } from '../schematic/model';

/** Symbols that say how things are joined and are no part of their own. */
export const CONNECTIONS: ReadonlySet<string> = new Set(['ground', 'label', 'probe', 'port']);

/** The parts of a drawing: all but its connection symbols. */
export const partsOf = (schematic: Schematic): Instance[] => schematic.instances.filter((i) => !CONNECTIONS.has(i.kind));

/** Whether "Make a breadboard" is offered: a schematic with parts is open, to be edited. */
export function offersBreadboard(app: { schematic: Schematic; breadboard: unknown; depth: number; playerOnly: boolean }): boolean {
	return !app.playerOnly && app.breadboard === null && app.depth === 0 && partsOf(app.schematic).length > 0;
}
