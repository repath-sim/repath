// How a program uses a chip's RAM. The statics are where the linker put them and
// the heap ends where avr-libc says; how deep the stack has been is read off the
// bytes it has left, as RAM starts at zero.

import { sections, symbol } from './elf';
import type { Snapshot } from './unwind';

/** Where the compiler's addresses have RAM. */
const RAM = 0x800000;

export interface Layout {
	/** The first byte after the statics, a data address. */
	statics: number;
	/** `__brkval`, the pointer that is the top of the heap once something has asked for it. */
	brk: number | undefined;
}

export function layout(elf: Uint8Array, ramStart: number): Layout {
	const all = sections(elf);
	const ends = ['.data', '.bss', '.noinit'].map((name) => {
		const section = all.get(name);
		return section ? section.address - RAM + section.size : ramStart;
	});
	const brk = symbol(elf, '__brkval');
	return { statics: Math.max(ramStart, ...ends), brk: brk === undefined ? undefined : brk - RAM };
}

export interface Usage {
	/** All of the RAM, in bytes, as are the rest. */
	size: number;
	statics: number;
	heap: number;
	/** The stack as it is, and at its deepest so far. */
	stack: number;
	deepest: number;
	/** Between the heap and the stack as it is now. */
	free: number;
}

export function usage({ data, sp }: Snapshot, { statics, brk }: Layout, ramStart: number): Usage {
	const end = data.length;
	const top = brk === undefined ? 0 : data[brk] | (data[brk + 1] << 8);
	const heap = Math.max(top, statics);
	// The stack grows down: the lowest byte it has written is as far as it has been.
	let low = heap;
	while (low < end && data[low] === 0) low++;
	const stack = end - 1 - sp;
	return {
		size: end - ramStart,
		statics: statics - ramStart,
		heap: heap - statics,
		stack,
		deepest: Math.max(stack, end - low),
		free: Math.max(0, sp + 1 - heap)
	};
}
