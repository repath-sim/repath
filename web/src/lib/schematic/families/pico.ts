/**
 * The Raspberry Pi Pico's netlist: see `../part-code.ts` and `../pico-chip.ts`.
 *
 * A pin is wired as a microcontroller's is in `../netlist.ts`: an output that
 * drives its net and an input that reads it back. On a net the analog side
 * shares it also has what the pad has: a pull-up and a pull-down of its own,
 * each closed by a net the engine drives, and a diode to each supply.
 *
 * The figures are the RP2040 data sheet's: pulls of 50 to 80 kΩ, and a pin
 * that takes no more than 0.5 V past its 3.3 V supply.
 */

import { loadPicoEngine } from '$lib/engine-pico';
import { later } from '$lib/i18n';
import { positiveSupply } from '../chip-kinds';
import { logicFamily } from '../logic';
import { chipOf, CHIP_PREFIX, registerChip } from '../model';
import { mcuPortOf, type Netlisting } from '../netlist';
import { pinKey, type PinRef } from '../nets';
import { registerNetlist, registerProgramFormat } from '../part-code';
import { PICO_ID, PICO_LED, RASPBERRY_PI_PICO } from '../pico-chip';
import { readPicoProgram, readUf2, toBase64 } from '../uf2';

const PULL_OHMS = 65e3;
/** A junction with next to no leakage: at 1 mA it drops 0.7 V, and reverse it passes a femtoamp. */
const CLAMP = { is: 1e-15, n: 1, rs: 1, cj0: 0, tt: 0, bv: null, temp: 300.15 };
/** The most and the least a pin takes, in volts. */
export const PICO_MOST_VOLTS = 3.8;
const LEAST_VOLTS = -0.5;
/** The first GPIO the converter measures. */
const FIRST_ANALOG = 26;

interface PicoPin {
	input: string;
	output: string;
	pullup?: string;
	pulldown?: string;
	analog?: string;
}

/** What is said of a Pico with nothing to run. */
export const noUf2 = (name: string) => later('{name} has no program, so its pins are inputs. Open a UF2 file in the inspector.', { name });

function pico(part: Netlisting): void {
	const { instance, name, components, devices, bridges, warnings, analogOf } = part;
	const { block, device, net, netsOf, serial } = part.programmed!;
	const program = String(instance.params.firmware ?? '').trim();
	const [supply, ground] = [analogOf(instance, '3V3'), analogOf(instance, 'GND')];
	const logic = logicFamily('cmos3v3');
	const pins: Record<string, PicoPin> = {};

	const pad = (port: string, node: string, pin: PicoPin | null) => {
		components.push(
			{ type: 'diode', name: `${name}:${port}_high`, anode: node, cathode: supply, model: CLAMP },
			{ type: 'diode', name: `${name}:${port}_low`, anode: ground, cathode: node, model: CLAMP }
		);
		// With no program the pads are as reset leaves them: pulled down.
		if (!pin) {
			components.push({ type: 'resistor', name: `${name}:pulldown_${port}`, a: node, b: ground, resistance: PULL_OHMS });
			return;
		}
		for (const [pull, rail] of [['pullup', supply], ['pulldown', ground]] as const) {
			pin[pull] = net(`${pull}_${port}`);
			const control = `${instance.id}_an_${pull}_${port}`;
			bridges.push({ direction: 'to_analog', name: `${name}:${pull}_${port}_drive`, net: pin[pull], node: control });
			components.push({
				type: 'switch',
				name: `${name}:${pull}_${port}`,
				a: rail,
				b: node,
				control_plus: control,
				control_minus: 'gnd',
				model: { v_on: 2.4, v_off: 1, r_on: PULL_OHMS, r_off: 1e12 }
			});
		}
		if (Number(port.slice(2)) >= FIRST_ANALOG) pin.analog = node;
	};

	for (const port of block.ports!) {
		if (port === PICO_LED) {
			// On no header pin: a net and a node of the part's own.
			const [line, node] = [net(port), `${instance.id}_an_${port}`];
			const pin = program ? { input: line, output: line } : null;
			if (pin) {
				pins[port] = pin;
				bridges.push({ direction: 'to_analog', name: `${name}:${port}_drive`, net: line, node, family: logic });
			}
			pad(port, node, pin);
			continue;
		}
		const nets = netsOf(port);
		if (!nets?.digital) continue;
		const pin: PicoPin = { output: nets.digital, input: nets.readBack ?? nets.digital };
		if (nets.analog) pad(port, nets.analog, program ? pin : null);
		pins[port] = pin;
	}

	checkVolts(part);
	// On a breadboard every pin is on a strip, so a net alone does not say a pin is used.
	for (const leg of block.unmodelled ?? []) {
		const on = part.connectivity.nets[part.connectivity.netOfPin.get(pinKey(instance.id, leg)) ?? -1];
		if (on && on.pins.length > 1) warnings.push(later('{name}: {pin} does nothing here: it is not simulated.', { name, pin: leg }));
	}
	if (!program) {
		warnings.push(noUf2(name));
		return;
	}
	serial(pins, logic);
	devices.push({ type: 'pico', name: device, firmware: program, pins, wake: net('wake') });
}

/** Say what the drawing puts on a pin that a Pico does not take, before anything runs. */
function checkVolts(part: Netlisting): void {
	const { instance, name, warnings, connectivity, restingVolts, family } = part;
	const volts = (of: (typeof connectivity.nets)[number]['pins'][number]['instance'], leg: string) =>
		restingVolts(connectivity.netOfPin.get(pinKey(of.id, leg)));
	/** What an output puts out when it is high. */
	const high = ({ instance: other, pin }: PinRef): number | undefined => {
		const chip = chipOf(other.kind);
		if (chip) {
			const leg = positiveSupply(chip);
			if (leg !== undefined) return chip.power?.rails[leg] ?? volts(other, leg);
		}
		const leg = ['VCC', 'VDD'].find((name) => name !== pin.name && connectivity.netOfPin.has(pinKey(other.id, name)));
		return leg === undefined ? logicFamily(family).v_high : volts(other, leg);
	};
	/** A DC source to ground holds its net too, though the compiler does not count it for levels. */
	const sourced = (index: number): number | undefined => {
		for (const { instance: source, pin } of connectivity.nets[index].pins) {
			if (source.kind !== 'vsource' || pin.name !== 'plus' || (source.params.waveform ?? 'dc') !== 'dc') continue;
			const minus = connectivity.netOfPin.get(pinKey(source.id, 'minus'));
			if (minus !== undefined && connectivity.nets[minus].isGround) return Number(source.params.value ?? 5);
		}
		return undefined;
	};
	for (const port of part.programmed!.block.ports!) {
		const index = connectivity.netOfPin.get(pinKey(instance.id, port));
		if (index === undefined) continue;
		const held = restingVolts(index) ?? sourced(index);
		if (held !== undefined) {
			if (held > PICO_MOST_VOLTS || held < LEAST_VOLTS) {
				warnings.push(
					later('{name}: {pin} is wired to {volts} V. A Pico pin takes 3.3 V: past 3.8 V a real one is damaged.', {
						name,
						pin: port,
						volts: Number(held.toPrecision(3))
					})
				);
			}
			continue;
		}
		for (const ref of connectivity.nets[index].pins) {
			if (ref.instance.id === instance.id || ref.pin.domain !== 'digital') continue;
			const model = mcuPortOf(ref);
			if (model === 'rp2040' || (model === null && ref.pin.direction !== 'out')) continue;
			const given = high(ref);
			if (given === undefined || given <= PICO_MOST_VOLTS) continue;
			warnings.push(
				later('{name}: {pin} is on {other}, which puts out {volts} V. A Pico pin takes 3.3 V: past 3.8 V a real one is damaged. Use a divider or a level shifter.', {
					name,
					pin: port,
					other: `${ref.instance.name}.${ref.pin.name}`,
					volts: Number(given.toPrecision(3))
				})
			);
			break;
		}
	}
}

// The part comes with its code: the list has only its name.
registerChip(RASPBERRY_PI_PICO);
registerNetlist(CHIP_PREFIX + PICO_ID, pico);
registerProgramFormat(CHIP_PREFIX + PICO_ID, {
	accept: '.uf2',
	open: later('Open UF2'),
	empty: later('No program. The pins are inputs. Open a UF2 file.'),
	note: later('The .uf2 file that the Pico SDK builds. USB is not simulated: print to UART0.'),
	receiverOff: later('Receiver off: input is ignored until the program turns UART0 on.'),
	// What the Pico SDK sets its UART stdio to.
	baud: 115_200,
	summary: readPicoProgram,
	async read(file) {
		const read = readUf2(file);
		if (read.problem !== undefined) return { problem: read.problem };
		// Fetched now, so that a run already going can start again with it.
		await loadPicoEngine();
		return { text: toBase64(read.image) };
	}
});
