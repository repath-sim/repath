/**
 * What a chip is, and the ones the page knows.
 *
 * The table of parts is in `chips.ts`, and is not imported from here: an
 * embed loads it only for a circuit that has a chip, so what the editor needs
 * to draw and run one must not bring the table with it.
 */

/** A primitive inside a package, wired to pin names rather than to nets. */
export interface ChipBlock {
	/** A kind the netlist already knows how to emit. */
	kind:
		| 'and'
		| 'nand'
		| 'or'
		| 'nor'
		| 'xor'
		| 'xnor'
		| 'not'
		| 'buffer'
		| 'tristate'
		| 'dff'
		| 'memory'
		| 'mcu';
	/** Gate inputs, in order. A tri-state buffer takes one. */
	inputs?: readonly string[];
	/** Gate output. */
	output?: string;
	/** Tri-state enable, active high: low lets go of the output. */
	enable?: string;
	/** Flip-flop pins, for `kind: 'dff'`. */
	clock?: string;
	data?: string;
	reset?: string;
	preset?: string;
	q?: string;
	qn?: string;
	/** Memory pins, for `kind: 'memory'`: address least significant first. */
	address?: readonly string[];
	dataIn?: readonly string[];
	dataOut?: readonly string[];
	/** Stores what is on `dataIn` while high. */
	write?: string;
	/**
	 * From what goes in to what comes out, seconds: an address or a write to a
	 * memory's outputs, or a gate's or flip-flop's own delay. 1 ns where unsaid.
	 * A package says it on the block at its legs, from its data sheet.
	 */
	delay?: number;
	/**
	 * How an EEPROM writes: address latched as `write` rises and data as it
	 * falls, then `writeTime` putting it in the array. With `page` above one,
	 * words of one page loaded within `loadWindow` of each other go in together.
	 * Absent for a RAM, which stores while `write` is high.
	 */
	programming?: { writeTime: number; page?: number; loadWindow?: number };
	/**
	 * A microcontroller's port legs, for `kind: 'mcu'`, by the names the engine
	 * and the datasheet give them (`PB5`). Each is an output and an input at
	 * once — which one, the program decides as it runs — so each is wired both
	 * ways; `reset` is its reset leg, active low.
	 */
	ports?: readonly string[];
	/**
	 * A microcontroller's analog-to-digital converter: the port legs that are
	 * its inputs, in channel order, and the legs of its reference and its
	 * ground. The device measures the nodes these are on; the reference and
	 * ground legs are analog pins, and nothing drives them.
	 */
	converter?: {
		inputs: readonly string[];
		aref: string;
		avcc: string;
		agnd: string;
	};
	/**
	 * Legs a microcontroller has that its model does nothing with: drawn and
	 * wireable, so a drawing of the real chip connects as it would on a board,
	 * and with nothing behind them.
	 */
	unmodelled?: readonly string[];
	/**
	 * Where a microcontroller's ports and supplies come out, by the engine's
	 * name, when that is not a leg of the same name: on a board, PB5 is the
	 * header pin printed 13, and the crystal's PB6 and PB7 reach no header at
	 * all. Absent, every name is its own leg, as on a bare package.
	 */
	legs?: Readonly<Record<string, string>>;
	/** The engine's name for the chip, where the part is not named for it: a board. */
	model?: string;
	/** What a sketch for it is compiled for, where that is not an Uno. */
	target?: SketchTarget;
	/**
	 * What runs before the program after every reset, by the engine's name:
	 * `optiboot` on an Uno. Absent, nothing does, as on a bare chip.
	 */
	bootloader?: string;
}

/** A board as the Arduino core has it: the names its boards.txt gives the compiler. */
export interface SketchTarget {
	/** What a message calls it. */
	name: string;
	mcu: string;
	/** `build.board`, which a sketch sees as `ARDUINO_AVR_NANO`. */
	board: string;
	/** `build.variant`: the folder its pins_arduino.h is in. */
	variant: string;
}

/**
 * What a chip is for, which is how the palette shelves them.
 *
 * Sixty-odd numbers in one grid is a list only somebody who already knows the
 * number can use. Filed by job, the person who wants "a counter" finds the
 * five there are without knowing that one of them is called 4017.
 */
export const CHIP_ROLES = [
	{ id: 'gates', label: 'Gates and buffers' },
	{ id: 'flip-flops', label: 'Flip-flops' },
	{ id: 'counters', label: 'Counters' },
	{ id: 'shift-registers', label: 'Shift registers' },
	{ id: 'decoders', label: 'Decoders, encoders, multiplexers' },
	{ id: 'display', label: 'Display drivers' },
	{ id: 'arithmetic', label: 'Arithmetic' },
	{ id: 'bus', label: 'Three-state and bus' },
	{ id: 'timers', label: 'Timers' },
	{ id: 'memory', label: 'Memory' },
	{ id: 'microcontrollers', label: 'Microcontrollers' },
	{ id: 'amplifiers', label: 'Op-amps and comparators' },
	{ id: 'analog', label: 'Analog switches and drivers' }
] as const;

export type ChipRole = (typeof CHIP_ROLES)[number]['id'];

/** What a chip is called and filed under: what `chip-list.ts` has of it. */
export type ChipListing = Pick<ChipDef, 'id' | 'role' | 'description' | 'aliases' | 'name'>;

/** A chip as its table has it: its legs and what is inside. */
export type ChipTable = Omit<ChipDef, 'role' | 'description' | 'aliases' | 'name'>;

export interface ChipDef {
	/** What is printed on the part, and the id it is placed by. */
	id: string;
	/** The shelf it is filed on. */
	role: ChipRole;
	/** One line, the way a catalogue lists it. */
	description: string;
	/** Other numbers and names it is sold or spoken of under: `555` for the NE555. */
	aliases?: readonly string[];
	/**
	 * Every pin of the package in order, starting at pin 1.
	 *
	 * The length is the package: fourteen entries is a DIP-14. `VCC` and `GND`
	 * are ordinary entries — they are legs like any other and have to be wired,
	 * which is the whole reason they are here.
	 */
	layout: readonly string[];
	/** Its two rows of legs are 0.6 in apart, where most packages have 0.3 in. */
	wide?: boolean;
	/** What is inside, written against the pin names above. */
	blocks: readonly ChipBlock[];
	/**
	 * The analog half of what is inside, for the parts that are not all logic:
	 * a 555, an op-amp package, an analog switch. Written against the same pin
	 * names, with internal nodes named the same way internal nets are.
	 */
	analog?: readonly AnalogBlock[];
	/**
	 * For a memory somebody programs: it carries its contents as a parameter,
	 * and a word nobody wrote reads `erased`.
	 */
	contents?: { erased: number };
	/**
	 * Legs with a resistor inside to the positive supply, in ohms: a
	 * microcontroller's reset. Always there, so a leg left to it reads high.
	 */
	pullUps?: Readonly<Record<string, number>>;
	/**
	 * Legs that are fine left unconnected, which the drawing does not nag about:
	 * the pins a program does not use, or the carry-on output of a chip meant
	 * to be chained when there is only one of it.
	 */
	optional?: readonly string[];
	/**
	 * A leg's other name, where people know it by that one too: on the bare
	 * chip, what an Uno's silkscreen calls it (PB5 is D13); on the board, what
	 * its chip's datasheet does (D13 is PB5).
	 */
	boardNames?: Readonly<Record<string, string>>;
	/** Anything about this part the model does not do. */
	caveat?: string;
	/** What it is called, where that is not a part number: `Arduino Uno`. */
	name?: string;
	/**
	 * Legs that are one conductor on the part itself: the Uno's SDA is the
	 * same copper as its A4, and its three GND pins are one ground. A wire to
	 * any of them is a wire to all. The first of each list is the one the
	 * others are the same pin as, and they take its kind.
	 */
	joined?: ReadonlyArray<readonly string[]>;
	/**
	 * A part that powers itself, as a board on a USB cable does: the legs it
	 * holds at a voltage, the one of those its chip runs from, and the leg that
	 * is its ground. That ground is the drawing's reference, the way a ground
	 * symbol is — the computer at the other end of the cable is earthed — so a
	 * board needs nothing else to run.
	 */
	power?: {
		rails: Readonly<Record<string, number>>;
		supply: string;
		ground: string;
		/**
		 * What each rail has in series with its source, in ohms: a fuse and a
		 * switch on a board. Small, and there so that a supply wired to the same
		 * net meets a resistance rather than a second ideal source head on.
		 */
		ohms: number;
	};
	/**
	 * The legs that carry a signal rather than a level, as an analog switch's
	 * do: one that goes beyond the supplies there is warned of after a run.
	 */
	signals?: readonly string[];
	/** Drawn as the board it is rather than as a DIP. */
	board?: BoardShape;
}

/** The tip of a header pin, and what the board as a whole does not say of it. */
export interface BoardPin {
	x: number;
	y: number;
	faces?: 'x' | 'y';
	/** Its hole, where that is not `lead` straight in from the tip. */
	hole?: { x: number; y: number };
	/** The middle of its print, where that is not `inset` in from the hole. */
	print?: { x: number; y: number; size?: number; onSide?: { x: number; y: number } };
	/** Its lead as SVG path data, where that is not one line from the tip to the hole. */
	path?: string;
}

export type Paint = string | readonly [colour: string, width: number] | null;

/**
 * The outline of a part that is a board, and where its header pins are.
 *
 * Schematic units, centred on the part's origin like every symbol. A pin is
 * where its wire lands; `lights` are LEDs on the board that a run lights up,
 * each the analog block of the same `light` name.
 */
export interface BoardShape {
	/** Every header place of `layout`, NC included, at the tip of its pin. */
	pins: Readonly<Record<string, BoardPin>>;
	/** From a pin's tip in to the hole it comes out of, along its axis. */
	lead: number;
	/** The way every pin faces, on a board so long that its end pins are further along than out. */
	faces?: 'x' | 'y';
	/**
	 * It has pins underneath in place of sockets, so it plugs into a breadboard
	 * as a chip does. Absent, it lies beside one and jumpers go into it.
	 */
	plugs?: boolean;
	/** What of one that plugs in is over the breadboard, seen from above: the board, and what sticks out past it. */
	over?: ReadonlyArray<{ x: number; y: number; w: number; h: number }>;
	/** What the silkscreen prints by each pin, just inside its hole. */
	silkscreen: Readonly<Record<string, string>>;
	/** From a hole in to the middle of its print, 16 unless said. */
	inset?: number;
	/** How tall that print is, 7 unless said. */
	printSize?: number;
	/** Pins whose print is set a line further in, where two long ones side by side would touch. */
	staggered?: readonly string[];
	/** The circuit board's colour, an Uno's unless said. */
	colour?: string;
	/** The board itself, which is what a click selects. */
	body: { x: number; y: number; w: number; h: number };
	lights: ReadonlyArray<{ name: string; x: number; y: number; colour: string }>;
	/** Everything else drawn on it, as SVG path data, and the rest of its print. */
	art: {
		strokes: readonly string[];
		fills: readonly string[];
		print: ReadonlyArray<{ x: number; y: number; text: string; size: number; onSide?: { x: number; y: number } }>;
		/**
		 * What each of the strokes is seen as on a breadboard's table, from above: the
		 * colour of a thing that stands there, or the colour and the width of a line.
		 * Null for one that is not seen.
		 */
		paint: readonly Paint[];
		/** What else is seen there, over all of those. */
		over?: ReadonlyArray<readonly [path: string, colour: string]>;
	};
}

/**
 * A voltage inside a chip, given outright or as a fraction of its supply.
 *
 * `{ supply: 2 / 3 }` is two thirds of the way from the negative supply leg to
 * the positive one, read off what the drawing powers the chip from. It is how a
 * 555's thresholds follow its supply, and a Schmitt input's too.
 */
export type ChipVolts = number | { supply: number };

/** What an op-amp inside a package is like, from the first page of its datasheet. */
export interface OpAmpSpec {
	gain: number;
	/** Gain-bandwidth product, Hz. */
	gbw: number;
	/** Slew rate, V/s. */
	slew: number;
	rOut: number;
	vOs: number;
	iBias: number;
	/** Input noise voltage, V/√Hz, and current, A/√Hz, at 1 kHz. */
	vNoise: number;
	iNoise?: number;
	/**
	 * How far short of each supply the output stops: above the negative one,
	 * below the positive one. A comparator feeding logic inside the package
	 * swings between fixed levels instead, which is what `fixed` is for.
	 */
	swing: readonly [number, number] | { fixed: readonly [number, number] };
}

/**
 * A primitive inside a package that the analog solver builds.
 *
 * `sense` and `drive` are the two ways across: a `sense` reads a node against
 * a pair of thresholds onto a logic net — a pair apart is a Schmitt input — and
 * a `drive` puts a logic net onto a node at the logic family's levels.
 */
export type AnalogBlock =
	| { kind: 'resistor'; a: string; b: string; ohms: number }
	| { kind: 'diode'; anode: string; cathode: string }
	/**
	 * An indicator on a board, named for what is printed beside it (`L`) so the
	 * drawing can light it where it is drawn.
	 */
	| { kind: 'led'; anode: string; cathode: string; colour: string; light: string }
	| { kind: 'npn' | 'pnp'; collector: string; base: string; emitter: string; beta?: number }
	/**
	 * An LED that lights a phototransistor, with nothing electrical between them.
	 * The collector takes `ratio` times the LED's current. The LED drops `vf` at
	 * 20 mA and fails above `rated`.
	 */
	| { kind: 'coupler'; anode: string; cathode: string; collector: string; base: string; emitter: string; ratio: number; vf: number; rated: number }
	| { kind: 'opamp'; plus: string; minus: string; out: string; spec: OpAmpSpec }
	| {
			kind: 'switch';
			a: string;
			b: string;
			/** Closed when `control` is above `reference` by `on`, open below `off`. */
			control: string;
			reference: string;
			on: ChipVolts;
			off: ChipVolts;
			ron: number;
			/**
			 * Open until `control` reaches `on`, closed until it is back to `off`, and
			 * open at the start. For a control a drive works, which begins a run halfway.
			 */
			latch?: boolean;
			roff?: number;
	  }
	| { kind: 'source'; plus: string; minus: string; volts: number }
	| { kind: 'sense'; node: string; net: string; rising?: ChipVolts; falling?: ChipVolts }
	| { kind: 'drive'; net: string; node: string };

/** Every name an analog block connects to, legs and internal nodes alike. */
export function analogTerminals(block: AnalogBlock): string[] {
	switch (block.kind) {
		case 'resistor':
			return [block.a, block.b];
		case 'diode':
		case 'led':
			return [block.anode, block.cathode];
		case 'npn':
		case 'pnp':
			return [block.collector, block.base, block.emitter];
		case 'coupler':
			return [block.anode, block.cathode, block.collector, block.base, block.emitter];
		case 'opamp':
			return [block.plus, block.minus, block.out];
		case 'switch':
			return [block.a, block.b, block.control, block.reference];
		case 'source':
			return [block.plus, block.minus];
		case 'sense':
			return [block.node];
		case 'drive':
			return [block.node];
	}
}

/** The program-running block of a chip, if it is a microcontroller. */
export function mcuBlock(chip: ChipDef): ChipBlock | undefined {
	return chip.blocks.find((block) => block.kind === 'mcu');
}

/**
 * The leg a microcontroller's port or supply comes out on, by the engine's
 * name for it; undefined where it reaches none, as an Uno's crystal pins do.
 */
export function mcuLeg(chip: ChipDef, block: ChipBlock, name: string): string | undefined {
	const leg = block.legs ? block.legs[name] : name;
	return leg !== undefined && chip.layout.includes(leg) ? leg : undefined;
}

const BY_ID = new Map<string, ChipDef>();

/** Add a chip to the ones known: see `registerChip` in `model.ts`, which is what to call. */
export function addChip(chip: ChipDef): void {
	BY_ID.set(chip.id, chip);
}

export function chipById(id: string): ChipDef | undefined {
	return BY_ID.get(id);
}

/**
 * What is printed on the lid: `CD4027`, `SN7400`.
 *
 * The table keys the parts by the bare number because that is how they are
 * spoken of, but on a drawing `4027` reads as a value, not a part. The prefix is
 * the family's — RCA's CD for the 4000 series, TI's SN for the 74 — and the
 * family is what the first digit already says.
 */
export function chipName(chip: Pick<ChipDef, 'id' | 'name'>, family = ''): string {
	// A chip of one family is printed with its number.
	if (family === 'HCT' || family === 'LS') return `SN74${family}${chip.id.slice(2)}`;
	if (family === 'HC' && /^4/.test(chip.id)) return `CD74HC${chip.id}`;
	// Read off the whole number rather than its first digit: a 4N25 starts with
	// a 4 and is an optocoupler, and a part from neither family keeps the name
	// it came with rather than borrowing one.
	if (/^4[05]\d{2,3}$/.test(chip.id)) return 'CD' + chip.id;
	if (/^74\d{2,4}$/.test(chip.id)) return 'SN' + chip.id;
	return chip.name ?? chip.id;
}

/**
 * A supply pin, whichever family's name it goes by.
 *
 * The 4000 series calls them VDD and VSS and it is not a synonym worth
 * flattening: somebody reading the drawing against a datasheet should see the
 * name their datasheet uses.
 */
export function isPower(pin: string): boolean {
	return pin === 'VCC' || pin === 'GND' || pin === 'VDD' || pin === 'VSS' || pin === 'VEE';
}

/** The leg a chip takes its positive supply on, if it has one. */
export function positiveSupply(chip: ChipDef): string | undefined {
	return chip.power?.supply ?? chip.layout.find((pin) => pin === 'VCC' || pin === 'VDD');
}

/**
 * The leg a chip takes its negative supply or ground on. A multiplexer has both
 * VSS and VEE, and VSS is its ground: VEE is only as far as its signals go.
 */
export function negativeSupply(chip: ChipDef): string | undefined {
	return chip.power?.ground ?? groundLeg(chip.layout);
}

/** Of these legs, the one that is the ground, or the negative supply where there is no ground. */
export function groundLeg(legs: readonly string[]): string | undefined {
	return legs.find((pin) => pin === 'GND' || pin === 'VSS') ?? legs.find((pin) => pin === 'VEE');
}

/**
 * A leg the die does not connect to.
 *
 * Real packages have them — a 7420 is two four-input gates in a case with room
 * for fourteen legs — and leaving them off the symbol would put every pin number
 * after them wrong, which is the one thing a pinout has to get right.
 */
export function isUnused(pin: string): boolean {
	return pin.startsWith('NC');
}

/** Pins that carry a signal: everything that is neither supply nor unused. */
export function signalPins(chip: ChipDef): string[] {
	return chip.layout.filter((pin) => !isPower(pin) && !isUnused(pin));
}
