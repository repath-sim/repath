/**
 * The boards that are not in every page, loaded for the circuit that has one.
 *
 * The editor and the command line have them all from the start, by way of
 * `$lib/parts/library`; this is for an embed, which has no parts to offer.
 */

import { CHIP_PREFIX, isKnownKind, registerChip } from './model';

const LATER = {
	ArduinoNano: async () => (await import('./board-nano')).ARDUINO_NANO,
	ArduinoMega: async () => (await import('./board-mega')).ARDUINO_MEGA
};

/** Load what a circuit's text names, before it is read. */
export async function loadBoards(circuit: string): Promise<void> {
	for (const [id, load] of Object.entries(LATER)) {
		const kind = CHIP_PREFIX + id;
		if (circuit.includes(`"${kind}"`) && !isKnownKind(kind)) registerChip(await load());
	}
}
