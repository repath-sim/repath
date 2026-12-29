/**
 * Signals given to a chip beyond its supplies, read off a run.
 *
 * A real analog switch has a diode from each signal leg to each supply and
 * conducts through it; the switches here do not, so the run looks fine and the
 * bench would not. A Pico's pins are not meant to conduct at all: past the
 * supply a real one is damaged. Said by the app and by the command line alike.
 */

import { groundLeg, mcuBlock, positiveSupply, type ChipDef } from './chip-kinds';
import { later } from '../i18n';
import { chipOf, type Instance } from './model';
import { pinKey, type Connectivity } from './nets';

/** How far past a supply a leg may go: the data sheets' absolute maximum. */
const MARGIN = 0.5;

/** The voltages of a run at an analog node, sample by sample; nothing for one that is not known. */
type Samples = (node: string) => ArrayLike<number> | undefined;
type Names = ReadonlyMap<number, { analog?: string }>;

export interface Beyond {
	/** The chip's name on the drawing, and the leg that went furthest. */
	name: string;
	pin: string;
	/** What that leg reached, in volts. */
	volts: number;
	/** The leg is a Pico's, which this damages. */
	pico?: true;
}

/** The nodes a run has to keep for `beyondSupplies` to read. */
export function signalNodes(connectivity: Connectivity, names: Names): string[] {
	const nodes = analogSwitches(connectivity).flatMap(({ instance, chip }) =>
		[...chip.signals!, positiveSupply(chip), floor(chip)].map((leg) => nodeOf(connectivity, names, instance, leg))
	);
	return [...new Set(nodes)].filter((node) => node !== undefined && node !== 'gnd') as string[];
}

/** The chips of a run that were given a signal beyond their supplies, one finding each. */
export function beyondSupplies(connectivity: Connectivity, names: Names, samples: Samples): Beyond[] {
	return analogSwitches(connectivity).flatMap(({ instance, chip }) => {
		/** A leg's voltage at sample `k`, for one that has a node the run kept. */
		const voltage = (leg: string | undefined): ((k: number) => number) | undefined => {
			const node = nodeOf(connectivity, names, instance, leg);
			// Ground is 0 V and has no samples of its own.
			if (node === 'gnd') return () => 0;
			const trace = node === undefined ? undefined : samples(node);
			return trace && ((k) => trace[k]);
		};
		const high = voltage(positiveSupply(chip));
		const low = voltage(floor(chip));
		if (!high || !low) return [];

		let worst: (Beyond & { past: number }) | null = null;
		for (const pin of chip.signals!) {
			const node = nodeOf(connectivity, names, instance, pin);
			const trace = node === undefined || node === 'gnd' ? undefined : samples(node);
			for (let k = 0; k < (trace?.length ?? 0); k++) {
				const [value, top, bottom] = [trace![k], high(k), low(k)];
				// A chip with next to no supply is off, which is said elsewhere.
				if (top - bottom < 1) continue;
				const past = Math.max(value - top, bottom - value);
				if (past > MARGIN && past > (worst?.past ?? 0)) worst = { name: instance.name, pin, volts: value, past };
			}
		}
		const pico = mcuBlock(chip)?.model === 'rp2040' ? { pico: true as const } : {};
		return worst ? [{ name: worst.name, pin: worst.pin, volts: worst.volts, ...pico }] : [];
	});
}

/** The parts of a drawing whose signal legs are checked, those inside blocks included. */
function analogSwitches(connectivity: Connectivity): Array<{ instance: Instance; chip: ChipDef }> {
	const parts = new Map(connectivity.nets.flatMap((net) => net.pins.map(({ instance }) => [instance.id, instance])));
	return [...parts.values()].flatMap((instance) => {
		const chip = chipOf(instance.kind);
		return chip?.signals ? [{ instance, chip }] : [];
	});
}

/** How far down a chip's signals may go: VEE where it has one. */
const floor = (chip: ChipDef) => (chip.layout.includes('VEE') ? 'VEE' : groundLeg(chip.layout));

function nodeOf(connectivity: Connectivity, names: Names, instance: Instance, leg: string | undefined): string | undefined {
	const net = leg === undefined ? undefined : connectivity.netOfPin.get(pinKey(instance.id, leg));
	return net === undefined ? undefined : names.get(net)?.analog;
}

/** A finding in words. */
export function beyondWarning({ name, pin, volts, pico }: Beyond): string {
	const values = { name, pin, volts: volts.toFixed(1) };
	// Each text on its own: the checker of the translations reads them where they are written.
	return pico
		? later('{name}: {pin} goes to {volts} V. A Pico pin takes 0 V to 3.3 V: past 3.8 V, or under -0.5 V, a real one is damaged.', values)
		: later('{name}: {pin} goes to {volts} V, beyond the chip’s supplies. The real part conducts there, and this one passes the signal on.', values);
}
