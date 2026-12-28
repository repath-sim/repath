// Machine code as the instructions it is, for the debugger of a program that
// came without its source. It accepts what the engine's CPU accepts and no
// more: an opcode the chip would fail on reads as `.dw`
// (crates/repath-core/src/avr/cpu.rs).

/** What the instruction set of one chip has beyond that of the smallest. */
export interface Core {
	/** MUL and the other multiplies, JMP and CALL: not in an ATtiny85. */
	mulAndJmp: boolean;
	/** ELPM, EIJMP and EICALL: a chip with more than 128 KiB of flash. */
	longPc: boolean;
}

export type Operand =
	/** A register, r0 to r31. */
	| { r: number }
	/** A constant; `digits` hex digits of it, or decimal for 0. */
	| { k: number; digits: number }
	/** A bit number. */
	| { bit: number }
	/** A register of the I/O space, by its address in the data space. */
	| { io: number }
	/** An address in the data space, from LDS and STS. */
	| { data: number }
	/** Where a jump, call or branch goes, as a word address. */
	| { to: number; relative: number | null }
	/** X, Y or Z, with what is done to it: `Y+`, `-Z`, `Z+5`. */
	| { pointer: string };

export interface Instruction {
	mnemonic: string;
	operands: Operand[];
	/** How many words of flash it takes. */
	words: 1 | 2;
	/** Whether it calls a function, so that a step over it runs to the next one. */
	call: boolean;
}

const one = (mnemonic: string, ...operands: Operand[]): Instruction => ({ mnemonic, operands, words: 1, call: false });
const two = (mnemonic: string, ...operands: Operand[]): Instruction => ({ mnemonic, operands, words: 2, call: false });

/** A word that is no instruction: data, erased flash, or one the chip does not have. */
export const data = (word: number): Instruction => one('.dw', { k: word, digits: 4 });

const BRANCH_SET = ['brcs', 'breq', 'brmi', 'brvs', 'brlt', 'brhs', 'brts', 'brie'];
const BRANCH_CLEAR = ['brcc', 'brne', 'brpl', 'brvc', 'brge', 'brhc', 'brtc', 'brid'];
const FLAG_SET = ['sec', 'sez', 'sen', 'sev', 'ses', 'seh', 'set', 'sei'];
const FLAG_CLEAR = ['clc', 'clz', 'cln', 'clv', 'cls', 'clh', 'clt', 'cli'];

const signed = (value: number, bits: number) => (value << (32 - bits)) >> (32 - bits);

/**
 * The instruction at word address `at`, whose first word is `op`. `next` is
 * the word after it, for the two-word ones; undefined at the end of a program,
 * where such a word is data.
 */
export function decode(core: Core, at: number, op: number, next: number | undefined): Instruction {
	const d = (op >> 4) & 0x1f;
	const r = (op & 0x0f) | ((op >> 5) & 0x10);
	const dh = 16 + ((op >> 4) & 0x0f);
	const k = ((op >> 4) & 0xf0) | (op & 0x0f);
	const relative = (mnemonic: string, offset: number, ...before: Operand[]) =>
		one(mnemonic, ...before, { to: at + 1 + offset, relative: offset * 2 });
	const immediate = (mnemonic: string) => one(mnemonic, { r: dh }, { k, digits: 2 });
	const registers = (mnemonic: string) => one(mnemonic, { r: d }, { r });
	switch (op >> 12) {
		case 0x0: {
			const kind = (op >> 10) & 3;
			if (kind) return registers(['', 'cpc', 'sbc', 'add'][kind]);
			switch ((op >> 8) & 3) {
				case 0:
					return op === 0 ? one('nop') : data(op);
				case 1:
					return one('movw', { r: ((op >> 4) & 0x0f) * 2 }, { r: (op & 0x0f) * 2 });
				case 2:
					return core.mulAndJmp ? one('muls', { r: dh }, { r: 16 + (op & 0x0f) }) : data(op);
				default: {
					if (!core.mulAndJmp) return data(op);
					const name = ['mulsu', 'fmul', 'fmuls', 'fmulsu'][((op >> 6) & 2) | ((op >> 3) & 1)];
					return one(name, { r: 16 + ((op >> 4) & 7) }, { r: 16 + (op & 7) });
				}
			}
		}
		case 0x1:
			return registers(['cpse', 'cp', 'sub', 'adc'][(op >> 10) & 3]);
		case 0x2:
			return registers(['and', 'eor', 'or', 'mov'][(op >> 10) & 3]);
		case 0x3:
			return immediate('cpi');
		case 0x4:
			return immediate('sbci');
		case 0x5:
			return immediate('subi');
		case 0x6:
			return immediate('ori');
		case 0x7:
			return immediate('andi');
		case 0x8:
		case 0xa: {
			const q = (op & 7) | ((op >> 7) & 0x18) | ((op >> 8) & 0x20);
			const pointer = { pointer: (op & 8 ? 'Y' : 'Z') + (q ? `+${q}` : '') };
			const store = (op & 0x0200) !== 0;
			const name = (store ? 'st' : 'ld') + (q ? 'd' : '');
			return store ? one(name, pointer, { r: d }) : one(name, { r: d }, pointer);
		}
		case 0x9:
			return groupNine(core, op, next, d, r);
		case 0xb: {
			const io = { io: 0x20 + ((op & 0x0f) | ((op >> 5) & 0x30)) };
			return op & 0x0800 ? one('out', io, { r: d }) : one('in', { r: d }, io);
		}
		case 0xc:
			return relative('rjmp', signed(op & 0x0fff, 12));
		case 0xd:
			return { ...relative('rcall', signed(op & 0x0fff, 12)), call: true };
		case 0xe:
			return immediate('ldi');
		default: {
			const kind = (op >> 10) & 3;
			if (kind < 2) return relative((kind ? BRANCH_CLEAR : BRANCH_SET)[op & 7], signed((op >> 3) & 0x7f, 7));
			if (op & 8) return data(op);
			if (kind === 2) return one(op & 0x0200 ? 'bst' : 'bld', { r: d }, { bit: op & 7 });
			return one(op & 0x0200 ? 'sbrs' : 'sbrc', { r: d }, { bit: op & 7 });
		}
	}
}

/** Everything under 1001. */
function groupNine(core: Core, op: number, next: number | undefined, d: number, r: number): Instruction {
	const group = (op >> 9) & 7;
	const reg = { r: d };
	const pointers: Record<number, string> = { 0x1: 'Z+', 0x2: '-Z', 0x9: 'Y+', 0xa: '-Y', 0xc: 'X', 0xd: 'X+', 0xe: '-X' };
	if (group === 0) {
		const low = op & 0x0f;
		if (low === 0x0) return next === undefined ? data(op) : two('lds', reg, { data: next });
		if (pointers[low]) return one('ld', reg, { pointer: pointers[low] });
		if (low === 0x4 || low === 0x5) return one('lpm', reg, { pointer: low === 0x5 ? 'Z+' : 'Z' });
		if (core.longPc && (low === 0x6 || low === 0x7)) return one('elpm', reg, { pointer: low === 0x7 ? 'Z+' : 'Z' });
		return low === 0xf ? one('pop', reg) : data(op);
	}
	if (group === 1) {
		const low = op & 0x0f;
		if (low === 0x0) return next === undefined ? data(op) : two('sts', { data: next }, reg);
		if (pointers[low]) return one('st', { pointer: pointers[low] }, reg);
		return low === 0xf ? one('push', reg) : data(op);
	}
	if (group === 2) return oneOperand(core, op, next, d);
	if (group === 3) {
		const pair = { r: 24 + 2 * ((op >> 4) & 3) };
		const k = { k: (op & 0x0f) | ((op >> 2) & 0x30), digits: 2 };
		return one(op & 0x0100 ? 'sbiw' : 'adiw', pair, k);
	}
	if (group === 4 || group === 5) {
		const name = ['cbi', 'sbic', 'sbi', 'sbis'][(op >> 8) & 3];
		return one(name, { io: 0x20 + ((op >> 3) & 0x1f) }, { bit: op & 7 });
	}
	return core.mulAndJmp ? one('mul', reg, { r }) : data(op);
}

/** 1001 010x: one register, the flags, returns, jumps and calls. */
function oneOperand(core: Core, op: number, next: number | undefined, d: number): Instruction {
	const low = op & 0x0f;
	const names: Record<number, string> = { 0x0: 'com', 0x1: 'neg', 0x2: 'swap', 0x3: 'inc', 0x5: 'asr', 0x6: 'lsr', 0x7: 'ror', 0xa: 'dec' };
	if (names[low]) return one(names[low], { r: d });
	if (low === 0x8) {
		if (!(op & 0x0100)) return one((op & 0x80 ? FLAG_CLEAR : FLAG_SET)[(op >> 4) & 7]);
		switch ((op >> 4) & 0x0f) {
			case 0x0:
				return one('ret');
			case 0x1:
				return one('reti');
			case 0x8:
				return one('sleep');
			case 0x9:
				return one('break');
			case 0xa:
				return one('wdr');
			case 0xc:
				return one('lpm');
			case 0xd:
				return core.longPc ? one('elpm') : data(op);
			case 0xe:
				return one('spm');
			default:
				return data(op);
		}
	}
	if (low === 0x9) {
		if (op === 0x9409) return one('ijmp');
		if (op === 0x9509) return { ...one('icall'), call: true };
		if (op === 0x9419 && core.longPc) return one('eijmp');
		if (op === 0x9519 && core.longPc) return { ...one('eicall'), call: true };
		return data(op);
	}
	if (low >= 0xc && core.mulAndJmp && next !== undefined) {
		const to = ((((op >> 3) & 0x3e) | (op & 1)) << 16) | next;
		const call = (op & 0x02) !== 0;
		return { ...two(call ? 'call' : 'jmp', { to, relative: null }), call };
	}
	return data(op);
}

/** A program as instructions, in order. */
export interface Listing {
	/** The word address of each, ascending. */
	at: number[];
	instructions: Instruction[];
}

/**
 * The whole of a program, read from its start: each instruction begins where
 * the one before ends, so none is cut in two however the list is scrolled.
 *
 * `starts` are word addresses known to begin an instruction, such as where the
 * chip is stopped. A table of data can end in the first word of a two-word
 * instruction, which would take the code after it with it: at a known start
 * that word is data.
 */
export function list(core: Core, words: ArrayLike<number>, starts: ReadonlySet<number> = new Set()): Listing {
	const listing: Listing = { at: [], instructions: [] };
	for (let at = 0; at < words.length; ) {
		const next = at + 1 < words.length && !starts.has(at + 1) ? words[at + 1] : undefined;
		const instruction = decode(core, at, words[at], next);
		listing.at.push(at);
		listing.instructions.push(instruction);
		at += instruction.words;
	}
	return listing;
}

/** The row an address is on, or of the instruction it is inside; -1 before the first. */
export function rowOf(listing: Listing, address: number): number {
	let low = 0;
	let high = listing.at.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (listing.at[middle] <= address) low = middle + 1;
		else high = middle;
	}
	return low - 1;
}

/**
 * The words a HEX file writes, from address zero up to the last one; those it
 * skips read as erased flash. For text `readFirmware` found no fault with.
 */
export function wordsOf(hex: string): Uint16Array {
	const bytes: number[] = [];
	let base = 0;
	for (const line of hex.split(/\r?\n/)) {
		const record = line.trim();
		if (!record.startsWith(':')) continue;
		const data = Array.from({ length: (record.length - 1) / 2 }, (_, i) => parseInt(record.slice(1 + 2 * i, 3 + 2 * i), 16));
		const [count, high, low, type] = data;
		if (type === 0x01) break;
		if (type === 0x02) base = ((data[4] << 8) | data[5]) << 4;
		if (type === 0x04) base = ((data[4] << 8) | data[5]) * 0x10000;
		if (type === 0x00) for (let i = 0; i < count; i++) bytes[base + ((high << 8) | low) + i] = data[4 + i];
	}
	const words = new Uint16Array(Math.ceil(bytes.length / 2));
	for (let i = 0; i < words.length; i++) words[i] = (bytes[2 * i] ?? 0xff) | ((bytes[2 * i + 1] ?? 0xff) << 8);
	return words;
}
