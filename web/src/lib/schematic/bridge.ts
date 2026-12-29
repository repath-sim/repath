/**
 * A bridge rectifier: four silicon diodes in one case, AC on two legs and DC
 * out of the other two. Each diode is the catalog's 1N4007, whose volt at an
 * amp is within a W04M's 1.0 V at 1 A and a KBP206's 1.1 V at 2 A.
 */

export const BRIDGE_KIND = 'bridge';

/** The flat one, whose legs are in a row: the round one is what a bare bridge is. */
export const FLAT_BRIDGE = 'KBP206';

/** Its four diodes: what each element is named, and the pins of its anode and cathode. */
export const BRIDGE_DIODES: ReadonlyArray<readonly [element: string, anode: string, cathode: string]> = [
	['a', 'ac1', 'plus'],
	['b', 'ac2', 'plus'],
	['c', 'minus', 'ac1'],
	['d', 'minus', 'ac2']
];
