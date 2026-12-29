// A program that came without its source, as a debugger sees it: instructions by
// address. It answers what the debugger asks of a compiled sketch (program.ts),
// with a "line" here the word address of an instruction plus one, so that none
// is zero.

import { debugged, type Model } from './chips';
import { type Listing, list, rowOf, wordsOf } from './disasm';
import type { Copy, Frame, StepKind, Stop, Target } from './program';
import type { Snapshot } from './unwind';

export class Bare {
	readonly chip;
	readonly words: Uint16Array;
	private listed: Listing;
	/** Addresses the chip has been seen at, which the listing keeps as the start of an instruction. */
	private starts = new Set<number>();
	private every: Target[] | null = null;
	/** For what a compiled sketch has and this has not. */
	readonly source = { lines: [] as string[] };
	readonly unwinder: { ram: number };

	constructor(
		readonly model: Model,
		firmware: string
	) {
		this.chip = debugged(model);
		this.words = wordsOf(firmware);
		this.listed = list(this.chip.core, this.words);
		this.unwinder = { ram: this.chip.ram };
	}

	get listing(): Listing {
		return this.listed;
	}

	/** The row the chip is stopped at, or -1 outside the program; lists it again if that was inside an instruction. */
	at(pc: number): number {
		if (pc >= this.words.length) return -1;
		if (this.listed.at[rowOf(this.listed, pc)] !== pc) {
			this.starts.add(pc);
			this.listed = list(this.chip.core, this.words, this.starts);
		}
		return rowOf(this.listed, pc);
	}

	breakable(line: number): number {
		return this.listed.at[rowOf(this.listed, line - 1)] === line - 1 ? line : 0;
	}

	stopsOn(line: number): readonly Stop[] {
		// No function is known, so no copy of one: only what has copies looks at it.
		return this.breakable(line) ? [{ address: (line - 1) * 2, line, copy: null as unknown as Copy, heading: false }] : [];
	}

	/** One instruction, or past the function it calls. */
	step(kind: StepKind, snapshot: Snapshot): Target[] {
		const row = this.at(snapshot.pc);
		const here = row < 0 ? null : this.listed.instructions[row];
		if (kind === 'over' && here?.call) return [{ address: (snapshot.pc + here.words) * 2, floor: snapshot.sp, copy: null }];
		return this.anywhere();
	}

	/** Every word of the flash: the chip stops at the next it comes to, its bootloader's included. */
	anywhere(): Target[] {
		return (this.every ??= Array.from({ length: this.chip.flashWords }, (_, word) => ({ address: word * 2, floor: 0, copy: null })));
	}

	stack(): Frame[] {
		return [];
	}

	shown(): null {
		return null;
	}

	lineOf(address: number): number {
		return address / 2 + 1;
	}
}
