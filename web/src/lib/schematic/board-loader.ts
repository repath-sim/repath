/**
 * The chips and boards, which are not in every page: loaded for the circuit
 * that has one.
 *
 * The editor and the command line have them all from the start, by way of
 * `every-board.ts`; this is for an embed, which has no parts to offer.
 */

import { CHIP_PREFIX, isKnownKind, registerChip } from './model';

const LATER = {
	ArduinoNano: async () => (await import('./board-nano')).ARDUINO_NANO,
	ArduinoMega: async () => (await import('./board-mega')).ARDUINO_MEGA
};

/** Load what a circuit's text names, before it is read. */
export async function loadBoards(circuit: string): Promise<void> {
	// The table is one download for all its chips, and any of them says it is in.
	if (circuit.includes(`"${CHIP_PREFIX}`) && !isKnownKind(`${CHIP_PREFIX}NE555`)) {
		for (const chip of (await import('./chips')).CHIPS) registerChip(chip);
	}
	for (const [id, load] of Object.entries(LATER)) {
		const kind = CHIP_PREFIX + id;
		if (circuit.includes(`"${kind}"`) && !isKnownKind(kind)) registerChip(await load());
	}
}
