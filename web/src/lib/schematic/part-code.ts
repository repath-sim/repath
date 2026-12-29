/**
 * The code a part brings, for a part whose code is not in every page.
 *
 * What is added to the first load is more for every visitor to fetch, whether
 * or not their circuit has the part. So a new part has one line in `model.ts`,
 * for the palette and the search, and everything else in a module of its
 * family under `families/`: definition, netlist, symbol, flow rows and, for a
 * module beside a board, its shape. The command line imports them all
 * (`every-board.ts`), a page those its circuit or its user asks for
 * (`board-loader.ts`).
 */

import type { blockDelay, drives, planFamilies, readingWith } from './chip-levels';
import type { Painter } from '$lib/canvas';
import type { ShownCurves, ShownReadout } from '$lib/meter';
import type { MatrixFrame } from './max7219';
import type { Instance } from './model';
import type { FirmwareSummary } from './firmware';
import type { Netlisting } from './netlist';

/** Adds one part to the netlist being built. */
export type PartNetlist = (part: Netlisting) => void;

const NETLISTS = new Map<string, PartNetlist>();

export function registerNetlist(kind: string, build: PartNetlist): void {
	NETLISTS.set(kind, build);
}

export const netlistOf = (kind: string): PartNetlist | undefined => NETLISTS.get(kind);

/**
 * The program of a chip that takes something other than an AVR's Intel HEX:
 * what the inspector says of it, and how its file is read. The texts are keys
 * to translate.
 */
export interface ProgramFormat {
	/** Its file's extension, with the dot. */
	accept: string;
	open: string;
	empty: string;
	note: string;
	receiverOff: string;
	/** The serial monitor's speed until one is chosen. */
	baud: number;
	/** What the text the part keeps holds. */
	summary(text: string): FirmwareSummary;
	/** The text the part keeps of a file, or why the file cannot be read. */
	read(file: Uint8Array): Promise<{ text: string; problem?: never } | { problem: string; text?: never }>;
}

const PROGRAMS = new Map<string, ProgramFormat>();

export function registerProgramFormat(kind: string, format: ProgramFormat): void {
	PROGRAMS.set(kind, format);
}

export const programFormatOf = (kind: string): ProgramFormat | undefined => PROGRAMS.get(kind);

/** Paints an instrument's glass, in its symbol's frame: with what it reads, or null before it does. */
export type PartScreen = (painter: Painter, instance: Instance, reading: ShownReadout | ShownCurves | null) => void;

const SCREENS = new Map<string, PartScreen>();

export function registerScreen(kind: string, paint: PartScreen): void {
	SCREENS.set(kind, paint);
}

export const screenOf = (kind: string): PartScreen | undefined => SCREENS.get(kind);

/**
 * Paints what a part driven on wires of its own shows, in its symbol's place on the
 * drawing: the frame its driver last reported.
 */
export type PartFace = (painter: Painter, instance: Instance, frame: MatrixFrame) => void;

const FACES = new Map<string, PartFace>();

export function registerFace(kind: string, paint: PartFace): void {
	FACES.set(kind, paint);
}

export const faceOf = (kind: string): PartFace | undefined => FACES.get(kind);

/** Every kind whose code has been registered. */
export const netlistKinds = (): string[] => [...NETLISTS.keys()];

/** What a chip with a logic family of its own needs: `chip-levels.ts`, which registers it. */
interface Families {
	plan: typeof planFamilies;
	reading: typeof readingWith;
	drives: typeof drives;
	delay: typeof blockDelay;
}

let families: Families | null = null;

export function registerFamilies(code: Families): void {
	families = code;
}

/** Null until it is in: until then every chip has the drawing's family. */
export const familyCode = (): Families | null => families;
