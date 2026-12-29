/**
 * What a drawing's chips with a family of their own read and drive with, and
 * the warnings that come of it. A drawing with no such chip gets nothing from
 * here, so it compiles as it did.
 */

import { later } from '../i18n';
import { chipOf } from './model';
import { pinKey, type Connectivity, type Net, type PinRef } from './nets';
import { positiveSupply, negativeSupply } from './chip-kinds';
import {
	chipLevels,
	familyParam,
	inputLimit,
	SUPPLY_RANGE,
	TAKES_HIGHER_INPUTS,
	type ChipFamily,
	type ChipLevels
} from './chip-family';
import type { NetNames } from './netlist';
import type { Instance, Schematic } from './model';

export interface PlacedLevels extends ChipLevels {
	/** Its supply legs: the volts the drawing holds them at, and their nodes. */
	vcc: number;
	gnd: number;
	nodes: [string, string] | null;
}

/** An input of a chip that reads its net with other levels than the net's first reader does. */
export interface OwnRead {
	net: Net;
	/** The logic net its bridge writes and it reads. */
	logic: string;
	levels: PlacedLevels;
}

export interface FamilyPlan {
	/** By instance id. */
	levels: Map<string, PlacedLevels>;
	/** Those that asked for a family and have the drawing's: their supply is not known before a solve. */
	drawing: Set<string>;
	/** By pin key: the logic net that input reads. */
	ownRead: Map<string, string>;
	/** By net index: the family levels its one bridge reads with. */
	netRead: Map<number, PlacedLevels>;
	extra: OwnRead[];
	warnings: string[];
}

const volts = (value: number) => Number(value.toFixed(2));

/** What a reading bridge is given for a chip's inputs. */
export function readingWith(levels: PlacedLevels): { family: unknown; reference?: [string, string] } {
	const { drive, read, shares, vcc, gnd, nodes } = levels;
	if (shares && nodes) return { family: { ...drive, ...read }, reference: nodes };
	const at = (share: number) => gnd + share * (vcc - gnd);
	return { family: { ...drive, v_ih: shares ? at(read.v_ih) : read.v_ih, v_il: shares ? at(read.v_il) : read.v_il } };
}

/** Whether a leg drives its net: a logic output, or one an amplifier's side of the chip drives. */
export function drives({ instance, pin }: PinRef): boolean {
	if (pin.domain === 'digital') return pin.direction === 'out';
	return !!chipOf(instance.kind)?.analog?.some((block) => block.kind === 'drive' && block.node === pin.name);
}

export function planFamilies(
	schematic: Schematic,
	connectivity: Connectivity,
	names: Map<number, NetNames>,
	restingVolts: (net: number | undefined) => number | undefined,
	dead: (instance: Instance) => boolean,
	drawingIsTtl: boolean
): FamilyPlan {
	const plan: FamilyPlan = { levels: new Map(), drawing: new Set(), ownRead: new Map(), netRead: new Map(), extra: [], warnings: [] };
	const netOf = (instance: Instance, pin: string | undefined) =>
		pin === undefined ? undefined : connectivity.netOfPin.get(pinKey(instance.id, pin));
	const nodeOf = (net: number | undefined) => (net === undefined ? undefined : names.get(net)?.analog);

	for (const instance of schematic.instances) {
		const chosen = instance.params.family;
		if (!chosen) continue;
		const chip = chipOf(instance.kind);
		const field = chip && familyParam(chip);
		if (!chip || !field?.choices?.some((choice) => choice.value === chosen) || dead(instance)) continue;
		const plus = netOf(instance, positiveSupply(chip));
		const minus = netOf(instance, negativeSupply(chip));
		const vcc = restingVolts(plus);
		const gnd = restingVolts(minus);
		if (vcc === undefined || gnd === undefined) {
			plan.drawing.add(instance.id);
			plan.warnings.push(later('{name}: its supply is not a fixed voltage, so it uses the drawing’s logic family.', { name: instance.name }));
			continue;
		}
		const family = chosen as ChipFamily;
		const [low, high] = SUPPLY_RANGE[family];
		if (vcc - gnd < low || vcc - gnd > high) {
			plan.warnings.push(later('{name}: {family} works from {low} to {high} V. Its supply is {volts} V.', { name: instance.name, family, low, high, volts: volts(vcc - gnd) }));
		}
		const [supply, ground] = [nodeOf(plus), nodeOf(minus)];
		plan.levels.set(instance.id, {
			...chipLevels(chip.id, family, vcc, gnd),
			vcc,
			gnd,
			nodes: supply && ground ? [supply, ground] : null
		});
	}
	if (plan.levels.size === 0) return plan;

	const warned = new Set<string>();
	for (const net of connectivity.nets) {
		if (net.isGround) continue;
		// What a chip of a family puts out, against what each chip on the net takes.
		for (const source of net.pins) {
			const from = plan.levels.get(source.instance.id);
			if (!from || !drives(source)) continue;
			for (const ref of net.pins) {
				const chip = chipOf(ref.instance.kind);
				if (!chip || ref.instance === source.instance || warned.has(ref.instance.id)) continue;
				const senses = chip.analog?.some((block) => block.kind === 'sense' && block.node === ref.pin.name);
				if (!senses && (ref.pin.domain !== 'digital' || ref.pin.direction === 'out')) continue;
				if (TAKES_HIGHER_INPUTS.has(chip.id)) continue;
				const supplyLeg = positiveSupply(chip);
				const supply = restingVolts(netOf(ref.instance, supplyLeg)) ?? (supplyLeg ? chip.power?.rails[supplyLeg] : undefined);
				if (supply === undefined) continue;
				const ground = restingVolts(netOf(ref.instance, negativeSupply(chip))) ?? 0;
				const limit = inputLimit(plan.levels.get(ref.instance.id)?.family ?? '', drawingIsTtl, supply - ground);
				const given = from.drive.v_high - ground;
				if (given <= limit + 1e-9) continue;
				warned.add(ref.instance.id);
				plan.warnings.push(
					later('{name}: {pin} gets {volts} V from {from}. Its limit is {limit} V.', {
						name: ref.instance.name,
						pin: ref.pin.name,
						volts: volts(given),
						from: source.instance.name,
						limit: volts(limit)
					})
				);
			}
		}

		const entry = names.get(net.index);
		if (!entry?.digital) continue;
		if (!entry.analog) {
			// No node to read a voltage from: the drawing shows the levels of who drives it.
			const driver = net.pins.find((ref) => drives(ref) && plan.levels.has(ref.instance.id));
			const drive = driver && plan.levels.get(driver.instance.id)!.drive;
			if (drive) entry.levels = { low: drive.v_low, high: drive.v_high };
			continue;
		}
		// Inputs that switch at other voltages need a bridge and a logic net each.
		const groups = new Map<string, { levels: PlacedLevels | null; pins: PinRef[] }>();
		for (const ref of net.pins) {
			if (ref.pin.domain !== 'digital' || ref.pin.direction === 'out') continue;
			const levels = plan.levels.get(ref.instance.id) ?? null;
			const key = levels ? JSON.stringify(readingWith(levels)) : '';
			const group = groups.get(key) ?? { levels, pins: [] };
			group.pins.push(ref);
			groups.set(key, group);
		}
		// The net's own bridge serves the drawing's family, or with none of those the first.
		const first = groups.has('') ? '' : groups.keys().next().value;
		let k = 0;
		for (const [key, group] of groups) {
			if (key === first) {
				if (group.levels) plan.netRead.set(net.index, group.levels);
				continue;
			}
			const logic = `${entry.digital}~${++k}`;
			for (const ref of group.pins) plan.ownRead.set(pinKey(ref.instance.id, ref.pin.name), logic);
			plan.extra.push({ net, logic, levels: group.levels! });
		}
	}
	return plan;
}
