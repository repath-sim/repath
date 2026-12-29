/**
 * Memory: static RAM, and EEPROM read the way a ROM is.
 *
 * All four are the JEDEC byte-wide parts, which share one way of being wired:
 * address in, eight data legs that are inputs and outputs both, and three
 * active-low controls. Chip enable picks the part, output enable lets it drive
 * the data legs, write enable stores what is on them. The cells are the
 * engine's `memory` device; the controls and the three-state legs around it are
 * gates and buffers, the same way they sit around the cell array on the die.
 *
 * The RAMs come up holding nothing anybody can know, and read as undetermined
 * until written. The EEPROMs start from whatever the inspector says they hold,
 * which is how one is programmed here, and read FF where it says nothing; a
 * circuit can write them too, at the pace the real parts write.
 */

import type { ChipBlock, ChipTable } from './chips';

const DATA = [0, 1, 2, 3, 4, 5, 6, 7].map((bit) => `IO${bit}`);

/**
 * The inside of a byte-wide memory with `bits` address lines.
 *
 * Driving while CE and OE are low and WE is high. A RAM is written while CE
 * and WE are both low, whatever OE says, which is what lets one be written with
 * its outputs left enabled. An EEPROM only starts a write with OE high as well:
 * with it low, the part would be putting its own outputs on the legs it is
 * about to latch.
 */
function byteWide(
	bits: number,
	delay: number,
	programming?: ChipBlock['programming']
): ChipBlock[] {
	return [
		{ kind: 'not', inputs: ['CE'], output: 'selected' },
		{ kind: 'not', inputs: ['OE'], output: 'reading' },
		{ kind: 'not', inputs: ['WE'], output: 'writing' },
		{
			kind: 'and',
			inputs: programming ? ['selected', 'writing', 'OE'] : ['selected', 'writing'],
			output: 'store'
		},
		{ kind: 'and', inputs: ['selected', 'reading', 'WE'], output: 'drive' },
		{
			kind: 'memory',
			address: Array.from({ length: bits }, (_, bit) => `A${bit}`),
			dataIn: DATA,
			dataOut: DATA.map((_, bit) => `cell${bit}`),
			write: 'store',
			delay,
			programming
		},
		...DATA.map(
			(leg, bit): ChipBlock => ({
				kind: 'tristate',
				inputs: [`cell${bit}`],
				enable: 'drive',
				output: leg
			})
		)
	];
}

/** The 24-pin 2K × 8 package, shared by the 6116 and the 28C16. */
const DIP24 = [
	'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'IO0', 'IO1', 'IO2', 'GND',
	'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'CE', 'A10', 'OE', 'WE', 'A9', 'A8', 'VCC'
];

/** The 28-pin 32K × 8 package, shared by the 62256 and the 28C256. */
const DIP28 = [
	'A14', 'A12', 'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'IO0', 'IO1', 'IO2', 'GND',
	'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'CE', 'A10', 'OE', 'A11', 'A9', 'A8', 'A13', 'WE', 'VCC'
];

const EEPROM_CAVEAT =
	'Writes need OE high, take the write time and poll on I/O7. Not modelled: the I/O6 toggle bit and software data protection. Other outputs are undetermined during a write.';

const RAM_CAVEAT =
	'Contents are undetermined at power-up until each byte is written.';

export const MEMORY_CHIPS: ChipTable[] = [
	{
		id: '6116',
		layout: DIP24,
		wide: true,
		blocks: byteWide(11, 150e-9),
		caveat: RAM_CAVEAT
	},
	{
		id: '62256',
		layout: DIP28,
		wide: true,
		blocks: byteWide(15, 70e-9),
		caveat: RAM_CAVEAT
	},
	{
		id: '28C16',
		layout: DIP24,
		wide: true,
		// A byte at a time, a millisecond each.
		blocks: byteWide(11, 150e-9, { writeTime: 1e-3 }),
		contents: { erased: 0xff },
		caveat: EEPROM_CAVEAT
	},
	{
		id: '28C256',
		layout: DIP28,
		wide: true,
		// Up to 64 bytes of one page, each loaded within 150 µs of the last, then
		// ten milliseconds for the lot.
		blocks: byteWide(15, 150e-9, { writeTime: 10e-3, page: 64, loadWindow: 150e-6 }),
		contents: { erased: 0xff },
		caveat: EEPROM_CAVEAT
	},
	{
		id: '74189',
		// Sixteen words of four bits. CS and WE low write D; CS low and WE high
		// put the word on the outputs, inverted. Fairchild 74F189, DS009493: 18.5
		// ns from an address to the outputs.
		layout: [
			'A0', 'CS', 'WE', 'D0', 'O0', 'D1', 'O1', 'GND',
			'O2', 'D2', 'O3', 'D3', 'A3', 'A2', 'A1', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['CS'], output: 'selected' },
			{ kind: 'not', inputs: ['WE'], output: 'writing' },
			{ kind: 'and', inputs: ['selected', 'writing'], output: 'store' },
			{ kind: 'and', inputs: ['selected', 'WE'], output: 'drive' },
			{
				kind: 'memory',
				address: ['A0', 'A1', 'A2', 'A3'],
				dataIn: ['D0', 'D1', 'D2', 'D3'],
				dataOut: ['cell0', 'cell1', 'cell2', 'cell3'],
				write: 'store',
				delay: 18.5e-9
			},
			...[0, 1, 2, 3].flatMap((n): ChipBlock[] => [
				{ kind: 'not', inputs: [`cell${n}`], output: `inverse${n}` },
				{ kind: 'tristate', inputs: [`inverse${n}`], enable: 'drive', output: `O${n}` }
			])
		],
		caveat:
			'The outputs give the stored word inverted. Contents are undetermined at power-up until each word is written.'
	}
];
