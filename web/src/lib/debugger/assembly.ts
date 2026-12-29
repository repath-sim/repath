// The instructions of a .hex as the panel writes them: registers and vectors by
// name, and where a jump goes as an address.

import type { Debugged, Model } from './chips';
import type { Instruction, Listing, Operand } from './disasm';
import { registersOf } from './registers';

const hex = (value: number, digits: number) => value.toString(16).toUpperCase().padStart(digits, '0');

/** Registers by data address. The CPU's own are not in the table of peripherals. */
function registerNames(model: Model): ReadonlyMap<number, string> {
	const names = new Map([
		[0x5d, 'SPL'],
		[0x5e, 'SPH'],
		[0x5f, 'SREG']
	]);
	for (const { name, address, wide } of registersOf(model)) {
		if (!wide) names.set(address, name);
		else names.set(address, `${name}L`).set(address + 1, `${name}H`);
	}
	return names;
}

export function writer(model: Model): (instruction: Instruction) => string {
	const names = registerNames(model);
	const operand = (o: Operand): string => {
		if ('r' in o) return `r${o.r}`;
		if ('k' in o) return `0x${hex(o.k, o.digits)}`;
		if ('bit' in o) return String(o.bit);
		if ('io' in o) return names.get(o.io) ?? `0x${hex(o.io - 0x20, 2)}`;
		if ('data' in o) return names.get(o.data) ?? `0x${hex(o.data, 4)}`;
		if ('pointer' in o) return o.pointer;
		return o.to < 0 ? '?' : `0x${hex(o.to * 2, 4)}`;
	};
	return ({ mnemonic, operands }) => (operands.length ? `${mnemonic} ${operands.map(operand).join(', ')}` : mnemonic);
}

/**
 * What interrupt a row is for, by word address: the entries of the vector table,
 * and where each leads when it alone leads there. A program without a table,
 * which does not start with a jump, has none.
 */
export function vectorNames(chip: Debugged, { at, instructions }: Listing): ReadonlyMap<number, string> {
	const found = new Map<number, string>();
	const jumps = (i: number) => instructions[i]?.mnemonic === 'jmp' || instructions[i]?.mnemonic === 'rjmp';
	if (!jumps(0)) return found;
	const leads = new Map<number, string[]>();
	for (let i = 0; i < at.length && at[i] <= chip.vectors.length * chip.vectorWords; i++) {
		if (at[i] % chip.vectorWords !== 0 || !(jumps(i) || instructions[i].mnemonic === 'reti')) continue;
		const name = at[i] === 0 ? 'RESET' : chip.vectors[at[i] / chip.vectorWords - 1];
		found.set(at[i], name);
		const [target] = instructions[i].operands;
		if (target && 'to' in target) leads.set(target.to, [...(leads.get(target.to) ?? []), name]);
	}
	// Those without a handler of their own all lead to one place.
	for (const [to, from] of leads) if (from.length === 1 && !found.has(to)) found.set(to, `${from[0]} handler`);
	return found;
}
