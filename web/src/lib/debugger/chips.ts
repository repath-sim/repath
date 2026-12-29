// What the debugger of a program without its source has to know of each chip:
// its instruction set, where its memory is and what its interrupts are called.

import type { Core } from './disasm';
import { MEGA_VECTORS, VECTORS } from './program';

/** A chip by the engine's name for it. */
export type Model = 'atmega328p' | 'atmega2560' | 'attiny85';

export interface Debugged {
	core: Core;
	/** Where the RAM begins, a data address, and how long the data space is. */
	ram: number;
	end: number;
	flashWords: number;
	/** The words each entry of the vector table takes. */
	vectorWords: number;
	/** The interrupts after RESET, in the order of the table. */
	vectors: readonly string[];
}

const TINY_VECTORS = [
	'INT0', 'PCINT0', 'TIMER1_COMPA', 'TIMER1_OVF', 'TIMER0_OVF', 'EE_RDY', 'ANA_COMP', 'ADC', 'TIMER1_COMPB',
	'TIMER0_COMPA', 'TIMER0_COMPB', 'WDT', 'USI_START', 'USI_OVF'
];

export function debugged(model: Model): Debugged {
	switch (model) {
		case 'attiny85':
			return { core: { mulAndJmp: false, longPc: false }, ram: 0x60, end: 0x260, flashWords: 4096, vectorWords: 1, vectors: TINY_VECTORS };
		case 'atmega2560':
			return { core: { mulAndJmp: true, longPc: true }, ram: 0x200, end: 0x2200, flashWords: 131072, vectorWords: 2, vectors: MEGA_VECTORS };
		default:
			return { core: { mulAndJmp: true, longPc: false }, ram: 0x100, end: 0x900, flashWords: 16384, vectorWords: 2, vectors: VECTORS };
	}
}
