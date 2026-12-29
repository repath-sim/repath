/** Programs in the microcontrollers of a circuit: a sketch, and the HEX file made from it. */

import { mcuFacts } from '$lib/schematic/chips-mcu';
import { readFirmware } from '$lib/schematic/firmware';
import { mcuBlock, type SketchTarget } from '$lib/schematic/chips';
import { chipOf, type Instance } from '$lib/schematic/model';
import { withParams, type Circuit } from './circuit';
import { choices, refuse } from './faults';

export interface ProgramOf {
	/** Bytes of the chip's flash it takes. */
	bytes: number;
	sketch?: string;
}

const isProgrammable = (part: Instance) => 'firmware' in part.params;

/** What each microcontroller holds, for those that hold something: a sketch not yet compiled takes 0 bytes. */
export function programsIn({ parts }: Circuit): Record<string, ProgramOf> {
	return Object.fromEntries(
		parts.filter(isProgrammable).flatMap((part) => {
			const firmware = String(part.params.firmware).trim();
			const sketch = String(part.params.sketch ?? '');
			if (!firmware && !sketch) return [];
			const bytes = firmware ? readFirmware(String(part.params.firmware), mcuFacts(chipOf(part.kind)).flash).bytes : 0;
			return [[part.name, { bytes, ...(sketch ? { sketch } : {}) }]];
		})
	);
}

/** The microcontroller meant: the one named, or the only one there is. */
export function chipToProgram({ parts }: Circuit, name?: string): { name: string; clock: number; target?: SketchTarget } {
	const chips = parts.filter(isProgrammable);
	const names = chips.map((chip) => chip.name);
	if (chips.length === 0) {
		refuse({ code: 'no_chip', at: 'part', message: 'Nothing here runs a program. Add an ic:ArduinoUno, an ic:ArduinoNano, an ic:ArduinoMega, an ic:ATmega328P or an ic:ATtiny85 first.' });
	}
	const chip = name === undefined && chips.length === 1 ? chips[0] : chips.find((other) => other.name === name);
	if (!chip) {
		refuse({
			code: name === undefined ? 'missing_field' : 'unknown_part',
			at: 'part',
			message:
				name === undefined ? 'There is more than one microcontroller. Say which.' : `${name} is not a microcontroller of this circuit.`,
			...(name === undefined ? { valid: names } : choices(name, names))
		});
	}
	const def = chipOf(chip!.kind);
	return { name: chip!.name, clock: Number(chip!.params.frequency ?? mcuFacts(def).clock), target: def && mcuBlock(def)?.target };
}

/** Put a sketch in a chip as text only, for the app to compile. A program of an earlier one goes: it is not this. */
export const keepSketch = (circuit: Circuit, name: string, sketch: string): string => withParams(circuit, name, { firmware: '', sketch });

/** Put a program in a chip. Nothing else of the document changes. */
export function program(circuit: Circuit, name: string, { hex, sketch }: { hex: string; sketch?: string }): { text: string; bytes: number } {
	const { bytes, problem } = readFirmware(hex, mcuFacts(chipOf(circuit.parts.find((part) => part.name === name)?.kind ?? '')).flash);
	if (problem || bytes === 0) {
		refuse({ code: 'bad_hex', at: 'hex', message: problem ? `This is not Intel HEX the chip can hold: ${problem}.` : 'The program is empty.' });
	}
	// A sketch of an earlier program would be shown as this one's.
	return { text: withParams(circuit, name, { firmware: hex, sketch: sketch ?? '' }), bytes };
}
