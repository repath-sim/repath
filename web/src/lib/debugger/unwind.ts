// Who called whom: the chip's stack, taken apart by the compiler's frame
// information (.debug_frame).

import { Reader } from './elf';
import { decode } from './flash';

/** A chip's registers and memory, as the engine gives them (`mcuSnapshot`). */
export interface Snapshot {
	/** Seconds from the start of the run. */
	time: number;
	/** Word address of the next instruction. */
	pc: number;
	sp: number;
	sreg: number;
	/** The data space: r0 to r31, the I/O registers, RAM. */
	data: ArrayLike<number>;
	stopped: boolean;
	/** The word address of the instruction that changed a watched value. */
	changed_by?: number | null;
}

/** A function that is running, or waiting for the one it called. */
export interface Activation {
	/** Byte address of the next instruction it runs. */
	pc: number;
	/** A byte address in what it is doing now: the call it waits for, not what comes after. */
	at: number;
	sp: number;
	/** r0 to r31, `undefined` where a call since has used the register and not kept it. */
	registers: (number | undefined)[];
	/** The stack pointer once it has returned. DWARF calls it the canonical frame address. */
	cfa: number;
}

interface Rules {
	/** Where the CFA is measured from: the stack pointer, 32, or Y, 28. */
	register: number;
	offset: number;
	/** Where the caller's registers were put, from the CFA. */
	saved: Map<number, number>;
}

interface Entry {
	from: number;
	to: number;
	rows: { address: number; rules: Rules }[];
}

/** The return address, in the compiler's numbering of registers. */
const RETURN = 36;
const IN_R0_SREG = 0xb60f;
/** RAMPZ: the third byte of an address in the flash, which a Mega's interrupts keep as well. */
const IN_R0_RAMPZ = 0xb60b;
const PUSH_R0 = 0x920f;
/** Registers a call leaves as they were. The rest are the called function's to use. */
const KEPT = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 28, 29]);

export class Unwinder {
	private entries: Entry[] = [];
	/** The bytes of a return address: 2, or 3 on a chip with more than 128 KB of flash. */
	readonly link: number;

	constructor(
		frame: Uint8Array,
		private flash: Uint8Array
	) {
		const r = new Reader(frame);
		while (!r.done) {
			const length = r.u32();
			const end = r.at + length;
			const id = r.u32();
			if (id !== 0xffffffff) this.entries.push(this.addPush(this.addPush(readEntry(frame, id, r, end), IN_R0_SREG), IN_R0_RAMPZ));
			r.at = end;
		}
		this.entries.sort((a, b) => a.from - b.from);
		this.link = 1 - (this.entries[0]?.rows[0].rules.saved.get(RETURN) ?? -1);
	}

	/** Where RAM starts, after the registers and the I/O. */
	get ram(): number {
		return this.link === 3 ? 0x200 : 0x100;
	}

	private entry(address: number): Entry | undefined {
		return this.entries.find((e) => address >= e.from && address < e.to);
	}

	/** The rules at a byte address, if the compiler left any: the C library's assembler has none. */
	rules(address: number): Rules | undefined {
		return this.entry(address)?.rows.findLast((row) => row.address <= address)?.rules;
	}

	/**
	 * An interrupt keeps the status register, read by `reads`, with a push the compiler
	 * leaves out of its frame information: everything from there on is a byte further
	 * from the CFA.
	 */
	private addPush(entry: Entry, reads: number): Entry {
		let at = entry.from;
		while (at < entry.from + 16 && !(this.word(at) === reads && this.word(at + 2) === PUSH_R0)) at += 2;
		if (at >= entry.from + 16) return entry;
		const pushed = at + 4;
		const before = entry.rows.findLast((row) => row.address < pushed)?.rules.saved ?? new Map();
		const move = ({ register, offset, saved }: Rules): Rules => ({
			register,
			offset: offset + 1,
			saved: new Map([...saved].map(([n, where]) => [n, before.has(n) ? where : where - 1]))
		});
		const rows = entry.rows.map((row) => (row.address < pushed ? row : { ...row, rules: move(row.rules) }));
		if (!rows.some((row) => row.address === pushed)) {
			const last = entry.rows.findLast((row) => row.address < pushed);
			if (last) rows.push({ address: pushed, rules: move(last.rules) });
		}
		return { ...entry, rows: rows.sort((a, b) => a.address - b.address) };
	}

	private word(address: number): number {
		return (this.flash[address] ?? 0xff) | ((this.flash[address + 1] ?? 0xff) << 8);
	}

	/**
	 * The rules on the way out of a function, which the frame information does not follow
	 * either: read off the instructions left to run. `undefined` anywhere else, and null
	 * for the one place between two halves of moving Y.
	 */
	private leaving(address: number): Rules | null | undefined {
		const entry = this.entry(address)!;
		const pops: number[] = [];
		let moved = 0;
		let halves = 0;
		let restores = false;
		for (let at = address; ; at += 2) {
			const op = this.word(at);
			const immediate = ((op >> 4) & 0xf0) | (op & 0xf);
			if (op === 0x9508 || op === 0x9518) break;
			// Its last call made as a jump, with its own frame already taken down.
			if (((op & 0xfe0e) === 0x940c || (op & 0xf000) === 0xc000) && isPop(this.word(at - 2))) {
				const target = decode(this.flash, at, entry.from, entry.to).leaves;
				if (target !== undefined) break;
			}
			if (isPop(op)) pops.push((op >> 4) & 0x1f);
			else if ((op & 0xff30) === 0x9620) moved += ((op >> 2) & 0x30) | (op & 0xf);
			else if ((op & 0xf0f0) === 0x50c0) [moved, halves] = [moved - immediate, halves + 1];
			else if ((op & 0xf0f0) === 0x40d0) [moved, halves] = [moved - (immediate << 8), halves + 1];
			else if (op === 0xbfcd || op === 0xbfde) restores = true;
			else if (op !== IN_R0_SREG && op !== 0xbe0f && op !== 0xbe0b && op !== 0x94f8) return undefined;
		}
		if (restores && halves === 1) return null;
		const offset = pops.length + this.link;
		const saved = new Map<number, number>([[RETURN, 1 - this.link]]);
		pops.forEach((register, k) => saved.set(register, k + 1 - offset));
		// `subi` and `sbci` add by taking away: 16 bits of it.
		const by = moved < 0 ? (moved & 0xffff) : moved;
		return restores ? { register: 28, offset: by + offset, saved } : { register: 32, offset, saved };
	}

	/** What is running at a snapshot, innermost first, as far as it can be followed. */
	stack(snapshot: Snapshot, interrupt: (address: number) => boolean): Activation[] {
		const found: Activation[] = [];
		let pc = snapshot.pc * 2;
		let at = pc;
		let sp = snapshot.sp;
		let registers: (number | undefined)[] = Array.from({ length: 32 }, (_, n) => snapshot.data[n]);
		while (found.length < 100) {
			const known = this.rules(at);
			if (!known) break;
			// Only what is about to run `pc` can be on its way out; one waiting for a call is not.
			const leaving = at === pc ? this.leaving(pc) : undefined;
			if (leaving === null) break;
			const rules = leaving ?? known;
			const cfa = measure(rules, registers, sp);
			const byte = (address: number) => (address >= this.ram ? snapshot.data[address] : undefined);
			if (cfa === undefined || cfa <= sp) break;
			found.push({ pc, at, sp, registers, cfa });
			// Its highest byte is at the lowest address, and its lowest at the CFA.
			let back = 0;
			for (let where = cfa + 1 - this.link; where <= cfa; where++) back = back * 256 + (byte(where) ?? NaN);
			if (Number.isNaN(back)) break;
			// An interrupt can come between any two instructions, and gives back every
			// register: what it interrupted is about to run the one at the address. A
			// call is over at its return address, which can be another line's.
			const interrupted = interrupt(at);
			registers = registers.map((value, n) => {
				const where = rules.saved.get(n);
				return where !== undefined ? byte(cfa + where) : interrupted || KEPT.has(n) ? value : undefined;
			});
			pc = back * 2;
			at = interrupted ? pc : pc - 1;
			sp = cfa;
		}
		return found;
	}

	/** How far below the CFA the stack pointer is at an address, once what goes before it has run. */
	depth(address: number): number | undefined {
		return this.rules(address)?.offset;
	}
}

const isPop = (op: number) => (op & 0xfe0f) === 0x900f;

function measure(rules: Rules, registers: (number | undefined)[], sp: number): number | undefined {
	if (rules.register === 32) return sp + rules.offset;
	const [low, high] = [registers[rules.register], registers[rules.register + 1]];
	return low === undefined || high === undefined ? undefined : ((high << 8) | low) + rules.offset;
}

function readEntry(frame: Uint8Array, common: number, r: Reader, end: number): Entry {
	const cie = new Reader(frame, common);
	const commonEnd = cie.u32() + cie.at;
	cie.u32();
	const version = cie.u8();
	if (cie.text() !== '') throw new Error('Frame information of a kind not known here.');
	if (version >= 4) cie.at += 2;
	const code = cie.uleb();
	const data = cie.sleb();
	if (version === 1) cie.u8();
	else cie.uleb();

	const from = r.u32();
	const to = from + r.u32();
	const rows: Entry['rows'] = [];
	let address = from;
	let rules: Rules = { register: 32, offset: 2, saved: new Map() };
	let initial = rules;
	const remembered: Rules[] = [];
	const copy = (rules: Rules): Rules => ({ ...rules, saved: new Map(rules.saved) });

	const run = (r: Reader, end: number, emit: boolean) => {
		const advance = (delta: number) => {
			if (emit) rows.push({ address, rules: copy(rules) });
			address += delta * code;
		};
		while (r.at < end) {
			const op = r.u8();
			const low = op & 0x3f;
			if (op >> 6 === 1) advance(low);
			else if (op >> 6 === 2) rules.saved.set(low, r.uleb() * data);
			else if (op >> 6 === 3) restore(low);
			else if (op === 0x01) advance((r.u32() - address) / code);
			else if (op === 0x02) advance(r.u8());
			else if (op === 0x03) advance(r.u16());
			else if (op === 0x04) advance(r.u32());
			else if (op === 0x05) rules.saved.set(r.uleb(), r.uleb() * data);
			else if (op === 0x06) restore(r.uleb());
			else if (op === 0x07 || op === 0x08) rules.saved.delete(r.uleb());
			else if (op === 0x0a) remembered.push(copy(rules));
			else if (op === 0x0b) rules = remembered.pop() ?? rules;
			else if (op === 0x0c) [rules.register, rules.offset] = [r.uleb(), r.uleb()];
			else if (op === 0x0d) rules.register = r.uleb();
			else if (op === 0x0e) rules.offset = r.uleb();
			else if (op === 0x11) rules.saved.set(r.uleb(), r.sleb() * data);
			else if (op === 0x12) [rules.register, rules.offset] = [r.uleb(), r.sleb() * data];
			else if (op === 0x13) rules.offset = r.sleb() * data;
			else if (op !== 0) throw new Error('Frame information of a kind not known here.');
		}
	};
	const restore = (register: number) => {
		const was = initial.saved.get(register);
		if (was === undefined) rules.saved.delete(register);
		else rules.saved.set(register, was);
	};
	run(cie, commonEnd, false);
	initial = copy(rules);
	run(r, end, true);
	rows.push({ address, rules });
	return { from, to, rows };
}
