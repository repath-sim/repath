/**
 * The pins of a chip that something has to be connected to for what is used
 * of it to work: read off what is inside it, as its pins' directions are.
 *
 * A gate nobody uses is left alone, as it is on a bench: its inputs are only
 * asked for when its output goes somewhere. So is an output, a pin that is not
 * connected inside, one with a resistor inside that holds it, and one the
 * catalog calls optional.
 */

import { BARS, DIGITS, SEGMENTS } from '../schematic/led';
import { analogTerminals, isPower, negativeSupply, positiveSupply, type ChipDef } from '../schematic/chip-kinds';

/**
 * The pins of a display that something has to be connected to. A digit nobody
 * uses is left alone, and so is a bar with neither of its legs connected; the
 * decimal point always can be. One with nothing at all connected needs its
 * first LED.
 */
export function unlit(kind: string, open: (pin: string) => boolean): string[] {
	if (kind === 'bargraph') {
		const missing = BARS.flatMap((bar) => {
			const [anode, cathode] = [`a${bar}`, `k${bar}`];
			return open(anode) === open(cathode) ? [] : [open(anode) ? anode : cathode];
		});
		return BARS.every((bar) => open(`a${bar}`) && open(`k${bar}`)) ? ['a1', 'k1'] : missing;
	}
	const segments = SEGMENTS.filter((segment) => segment !== 'dp' && open(segment));
	const commons = kind === 'display7' ? ['common'] : DIGITS.map((digit) => `d${digit}`);
	return [...segments, ...(commons.every(open) ? [commons[0]] : [])];
}

/** The second supply of a driver, for its outputs. */
const LOAD = 'VCC2';

/** From each pin or node inside to those it decides, and the pins that take a level. */
interface Inside {
	decides: Map<string, string[]>;
	takes: Set<string>;
}

const inside = new Map<ChipDef, Inside>();

function insideOf(chip: ChipDef): Inside {
	const known = inside.get(chip);
	if (known) return known;
	const decides = new Map<string, string[]>();
	const takes = new Set<string>();
	const link = (from: string, to: string) => {
		const list = decides.get(from);
		if (list) list.push(to);
		else decides.set(from, [to]);
	};
	const required = new Set<string>();
	const driven = new Set<string>();
	for (const block of chip.blocks) {
		if (block.kind === 'mcu') continue;
		const from = [
			...(block.inputs ?? []),
			...(block.address ?? []),
			...(block.dataIn ?? []),
			...[block.clock, block.data, block.reset, block.preset, block.enable, block.write].filter((name) => name !== undefined)
		];
		const to = [block.output, block.q, block.qn, ...(block.dataOut ?? [])].filter((name) => name !== undefined);
		for (const a of from) {
			takes.add(a);
			for (const b of to) link(a, b);
		}
		for (const b of to) driven.add(b);
	}
	const held = new Set(Object.keys(chip.pullUps ?? {}));
	for (const block of chip.analog ?? []) {
		switch (block.kind) {
			case 'opamp':
				for (const input of [block.plus, block.minus]) {
					takes.add(input);
					link(input, block.out);
				}
				break;
			case 'sense':
				takes.add(block.node);
				link(block.node, block.net);
				break;
			case 'drive':
				link(block.net, block.node);
				break;
			case 'switch':
				takes.add(block.control);
				for (const end of [block.a, block.b]) link(block.control, end);
				break;
			case 'npn':
			case 'pnp':
				link(block.base, block.collector);
				link(block.base, block.emitter);
				break;
			case 'coupler':
				for (const input of [block.anode, block.cathode]) {
					takes.add(input);
					// The sheet's resistor across the two sides is no path for the LED.
					required.add(input);
					link(input, block.collector);
					link(input, block.emitter);
				}
				break;
			case 'resistor':
				link(block.a, block.b);
				link(block.b, block.a);
				held.add(block.a);
				held.add(block.b);
				break;
			default:
				for (const end of analogTerminals(block)) held.add(end);
		}
	}
	for (const name of [...driven, ...held]) if (!required.has(name)) takes.delete(name);
	const made = { decides, takes };
	inside.set(chip, made);
	return made;
}

/** The pins of a chip that need a connection and have none, in the order of the package. */
export function needed(chip: ChipDef, open: (pin: string) => boolean): string[] {
	const { decides, takes } = insideOf(chip);
	const own = new Set(chip.layout);
	const supplies = [positiveSupply(chip), negativeSupply(chip)];
	/** The pins something at `from` decides, not through a supply. */
	const decided = (from: string): string[] => {
		const seen = new Set([from]);
		for (const at of seen) for (const next of decides.get(at) ?? []) if (!isPower(next)) seen.add(next);
		seen.delete(from);
		return [...seen].filter((name) => own.has(name));
	};
	const inputs = chip.layout.filter((pin) => takes.has(pin));
	const outputs = new Set(inputs.flatMap(decided).filter((pin) => !takes.has(pin) && pin !== LOAD));
	// With nothing on any output yet, which of them will be used is not known.
	const unused = [...outputs].every(open);
	const converter = chip.blocks.find((block) => block.converter)?.converter;
	return chip.layout.filter((pin) => {
		if (!open(pin) || chip.optional?.includes(pin)) return false;
		if (takes.has(pin)) return unused || decided(pin).some((other) => outputs.has(other) && !open(other));
		// The supply of the outputs, a converter's own, and the ground of a chip that has no other supply.
		return pin === LOAD || pin === converter?.avcc || pin === converter?.agnd || (pin === supplies[1] && supplies[0] === undefined);
	});
}
