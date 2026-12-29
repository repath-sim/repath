/**
 * The beginner's floating input, said during a run: a program reads a pin that
 * nothing holds at a level. The engine says which pins are inputs with no
 * pull-up and which of them the program has looked at; the drawing says whether
 * the circuit holds them.
 */

import { later, sentences } from '../i18n';
import { mcuLeg, positiveSupply } from './chip-kinds';
import { mcuPin } from './chips-mcu';
import { controlId, insideOf } from './hands';
import { SINGLE_CONTACTS, chipOf, type Schematic } from './model';
import type { CompileResult } from './netlist';
import { pinKey } from './nets';

/** What a microcontroller reports, by the engine's names for its pins. */
export interface LoosePins {
	/** Inputs with no pull-up, now. */
	loose: string[];
	/** Those read, or with an interrupt armed, since last asked. */
	read: string[];
	/** Those the converter has measured since last asked. */
	converted: string[];
}

/** The `pinKey` of a microcontroller's port, or null for one on no leg of its part. */
export function portKey(compiled: CompileResult, device: string, port: string): string | null {
	const mcu = compiled.mcus?.get(device);
	const leg = mcu && mcuLeg(mcu.chip, mcu.block, port);
	return leg === undefined ? null : pinKey(mcu!.instance.id, leg);
}

/** The parts whose two or three legs are one path for a level, for which way to pull. */
const PASSIVE = new Set(['resistor', 'potentiometer', 'led', 'diode', 'inductor']);

/** Whether `net` leads to ground, to a supply or both, with these contacts closed. */
function railsFrom(
	schematic: Schematic,
	compiled: CompileResult,
	net: number,
	closed: ReadonlySet<string>
): { ground: boolean; supply: boolean } {
	const { nets, netOfPin } = compiled.connectivity;
	const netOf = (id: string, pin: string) => netOfPin.get(pinKey(id, pin));
	const paths = new Map<number, number[]>();
	const join = (all: (number | undefined)[]) => {
		const on = all.filter((index): index is number => index !== undefined);
		for (const a of on) paths.set(a, [...(paths.get(a) ?? []), ...on.filter((b) => b !== a)]);
	};
	for (const instance of schematic.instances) {
		for (const { from, to, via } of insideOf(instance.kind)) {
			if (!via || closed.has(controlId(instance.id, via))) join([netOf(instance.id, from), netOf(instance.id, to)]);
		}
		if (PASSIVE.has(instance.kind) || (SINGLE_CONTACTS.has(instance.kind) && closed.has(instance.id))) {
			join(
				[...netOfPin.keys()]
					.filter((key) => key.startsWith(pinKey(instance.id, '')))
					.map((key) => netOfPin.get(key))
			);
		}
	}

	const found = { ground: false, supply: false };
	const seen = new Set([net]);
	const queue = [net];
	while (queue.length > 0) {
		const at = queue.pop()!;
		const supplies = nets[at]?.pins.some(({ instance, pin }) => {
			if (instance.kind === 'supply') return true;
			if (instance.kind === 'battery' || instance.kind === 'vsource') return pin.name === 'plus';
			const chip = chipOf(instance.kind);
			return !!chip && (pin.name === positiveSupply(chip) || pin.name === '5V' || pin.name === '3V3');
		});
		if (nets[at]?.isGround) found.ground = true;
		else if (supplies) found.supply = true;
		else {
			for (const next of paths.get(at) ?? []) {
				if (!seen.has(next)) queue.push(next);
				seen.add(next);
			}
		}
	}
	return found;
}

/**
 * What to say of a program reading `port` of `device`, or null where the
 * circuit holds it, or has nothing on it to hold.
 */
export function looseWarning(
	schematic: Schematic,
	compiled: CompileResult,
	device: string,
	port: string,
	analog: boolean,
	closed: ReadonlySet<string>,
	loose: ReadonlySet<string>
): string | null {
	const mcu = compiled.mcus?.get(device);
	const key = portKey(compiled, device, port);
	const net = key === null ? undefined : compiled.connectivity.netOfPin.get(key);
	if (!mcu || net === undefined) return null;
	// A pin with nothing on it, or only a probe, is read for its noise.
	const wired = compiled.connectivity.nets[net].pins.some(
		({ instance, pin }) => instance.kind !== 'probe' && pinKey(instance.id, pin.name) !== key
	);
	const asked = new Set(loose).add(key!);
	if (!wired || !compiled.floatingAt(closed, asked).has(net)) return null;

	// The contact that would hold it, if one would.
	const contacts = schematic.instances.flatMap((instance) => [
		...(SINGLE_CONTACTS.has(instance.kind) ? [{ id: instance.id, name: instance.name }] : []),
		...insideOf(instance.kind).flatMap(({ via }) =>
			via ? [{ id: controlId(instance.id, via), name: instance.name }] : []
		)
	]);
	const holds = contacts.find(
		({ id }) => !closed.has(id) && !compiled.floatingAt(new Set(closed).add(id), asked).has(net)
	);
	const { ground, supply } = holds
		? railsFrom(schematic, compiled, net, new Set(closed).add(holds.id))
		: { ground: false, supply: false };

	const values = { name: mcu.instance.name, pin: mcuPin(mcu.chip, port), part: holds?.name ?? '' };
	// The resistor goes to the other rail than the contact does, and the chip's
	// own only goes to the supply.
	const remedy =
		supply && !ground
			? later('Add a pull-down.')
			: ground && !supply
				? analog
					? later('Add a pull-up.')
					: later('Add a pull-up, or use INPUT_PULLUP.')
				: analog
					? later('Add a pull-up or a pull-down.')
					: later('Add a pull-up or a pull-down, or use INPUT_PULLUP.');
	return sentences([
		holds
			? later('{name}: {pin} is not held while {part} is open.', values)
			: later('{name}: {pin} is not held.', values),
		remedy
	]);
}
