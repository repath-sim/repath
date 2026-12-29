/**
 * UF2, the file a Pico is programmed with. The engine reads it too and has the
 * last word (`rp2040::uf2`); it is read here so that the inspector can say what
 * is wrong with a file as it is opened, and so that the part keeps only what the
 * file writes to the flash, in base64, which is what the netlist carries.
 */

import { later } from '../i18n';
import type { FirmwareSummary } from './firmware';

/** The flash on a Pico's board. */
const FLASH_SIZE = 2 * 1024 * 1024;
const BLOCK = 512;
/** The two numbers a block begins with, and the one it ends with. */
const START = [0x0a324655, 0x9e5d5157];
const END = 0x0ab16f30;
/** Flags: not for the flash, and the word at 28 names the chip. */
const NOT_FLASH = 1;
const HAS_FAMILY = 1 << 13;
const RP2040 = 0xe48bff56;
const FLASH_BASE = 0x10000000;

/** What the program a Pico holds is: its bytes of flash, or why it cannot be loaded. */
export function readPicoProgram(text: string): FirmwareSummary {
	let bytes: number;
	try {
		bytes = atob(text.trim()).length;
	} catch {
		return { bytes: 0, problem: later('it is not a program from a UF2 file') };
	}
	return { bytes, problem: bytes > FLASH_SIZE ? later('the program does not fit in the 2 MB of flash') : null };
}

export type Uf2 = { image: Uint8Array; problem?: never } | { problem: string; image?: never };

/** The flash a UF2 file writes, from its start to the last byte written, with 0xFF where nothing is. */
export function readUf2(file: Uint8Array): Uf2 {
	if (file.length === 0 || file.length % BLOCK !== 0) {
		return { problem: later('a UF2 file is blocks of 512 bytes; this one may be cut short') };
	}
	const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
	const image = new Uint8Array(FLASH_SIZE).fill(0xff);
	let end = 0;
	for (let at = 0; at < file.length; at += BLOCK) {
		const word = (offset: number) => view.getUint32(at + offset, true);
		const number = at / BLOCK;
		if (word(0) !== START[0] || word(4) !== START[1] || word(BLOCK - 4) !== END) {
			return { problem: later('block {number} is not a UF2 block', { number }) };
		}
		const [flags, address, size] = [word(8), word(12), word(16)];
		if (flags & NOT_FLASH || (flags & HAS_FAMILY && word(28) !== RP2040)) continue;
		if (size > BLOCK - 36) return { problem: later('block {number} holds more bytes than fit in it', { number }) };
		const offset = address - FLASH_BASE;
		if (offset < 0 || offset + size > FLASH_SIZE) {
			return { problem: later('block {number} writes outside the 2 MB of flash', { number }) };
		}
		image.set(file.subarray(at + 32, at + 32 + size), offset);
		end = Math.max(end, offset + size);
	}
	if (end === 0) return { problem: later('it has no program for an RP2040') };
	return { image: image.slice(0, end) };
}

export function toBase64(bytes: Uint8Array): string {
	let text = '';
	// In pieces: a program has more bytes than a call takes arguments.
	for (let at = 0; at < bytes.length; at += 0x8000) {
		text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
	}
	return btoa(text);
}
