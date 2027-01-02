/**
 * What of a drawing is a part, for a breadboard. Apart from the conversion
 * itself, which a page loads only when it is wanted.
 */

import type { Instance, Schematic } from '../schematic/model';

/** Symbols that say how things are joined and are no part of their own. */
export const CONNECTIONS: ReadonlySet<string> = new Set(['ground', 'label', 'probe', 'port']);

/** The parts of a drawing: all but its connection symbols. */
export const partsOf = (schematic: Schematic): Instance[] => schematic.instances.filter((i) => !CONNECTIONS.has(i.kind));
