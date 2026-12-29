/**
 * The logic family of one chip: where its inputs switch and what its outputs
 * give, at its own supply, which they follow through a run. A chip with no `family` field reads and drives with
 * the drawing's family, as every chip did before there was the field, and a
 * drawing with no chip that has one compiles as it did.
 *
 * How long it takes to answer comes from here too. Fetched after the page: it
 * registers itself in `part-code.ts`, where the compiler finds it.
 *
 * Figures are from TI's sheets: SN74HC00 (SCLS181H), SN74HCT00 (SCLS062F),
 * SN74LS00 (SDLS025D), CD4001B (SCHS015C) and CD4511B (SCHS072B). Where a sheet
 * prints none, the line says so.
 */

import { later } from '../i18n';
import { chipOf } from './model';
import { pinKey, type Connectivity, type Net, type PinRef } from './nets';
import { positiveSupply, negativeSupply, type ChipBlock } from './chip-kinds';
import { familyParam, LS_ONLY, type ChipFamily } from './chip-family';
import type { LogicFamily } from './logic';
import { registerFamilies } from './part-code';
import type { NetNames } from './netlist';
import type { Instance, Schematic } from './model';

/** Recommended supply of each family, volts. */
const SUPPLY_RANGE: Readonly<Record<ChipFamily, readonly [low: number, high: number]>> = {
	HC: [2, 6],
	HCT: [4.5, 5.5],
	LS: [4.75, 5.25],
	CD4000B: [3, 18]
};

/** Level shifters: their inputs may stand above their supply. */
const TAKES_HIGHER_INPUTS: ReadonlySet<string> = new Set(['4049', '4050']);

export interface ChipLevels {
	family: ChipFamily;
	/** What a leg it drives gives. */
	drive: LogicFamily;
	/** Where its inputs switch: volts, or with `shares` parts of its supply, which follow it through a run. */
	read: { v_ih: number; v_il: number };
	shares: boolean;
}

/** The high side of a CD4000B output: 400 Ω at 5 V (IOH typ 1 mA at 0.4 V), 200 Ω from 10 V (2.6 mA at 0.5 V, 6.8 mA at 1.5 V). */
const cd4000Ohms = (supply: number) => Math.min(400, Math.max(200, 400 - (supply - 5) * 40));

/** A chip's levels with its supply legs at `vcc` and `gnd`, volts. */
function chipLevels(chip: string, family: ChipFamily, vcc: number, gnd: number): ChipLevels {
	const supply = vcc - gnd;
	const out = (high: number, low: number, ohms: number, rise = 2e-9, fall = 2e-9): LogicFamily => ({
		v_low: gnd + low,
		v_high: gnd + high,
		// Not read by an output.
		v_il: gnd + high / 2 - 0.1,
		v_ih: gnd + high / 2 + 0.1,
		r_out: ohms,
		rise,
		fall
	});
	// TTL levels at the input. Neither sheet prints where a typical input switches:
	// HCT guarantees 0.8 V and 2 V as LS does, and both are read between.
	if (family === 'HCT') {
		// VOH 4.3 V typ at 4 mA from 4.5 V, as HC's.
		return { family, drive: out(supply, 0, 50), read: { v_ih: gnd + 1.5, v_il: gnd + 1.3 }, shares: false };
	}
	if (family === 'LS') {
		// VOH 3.4 V typ, VOL 0.25 V typ at 4 mA. The sheet gives no output resistance:
		// 100 Ω, and the levels, are the drawing's TTL.
		return { family, drive: out(supply - 1.6, 0.25, 100, 5e-9, 4e-9), read: { v_ih: gnd + 1.45, v_il: gnd + 1.25 }, shares: false };
	}
	// CMOS switches near half its supply, with a narrow band so a slow edge is one event.
	const read = { v_ih: 0.52, v_il: 0.48 };
	// VOH 4.3 V typ at -4 mA from 4.5 V: 50 Ω.
	if (family === 'HC') return { family, drive: out(supply, 0, 50), read, shares: true };
	// The 4511's outputs are bipolar emitter followers: 4.55 V unloaded and 3.55 V at 25 mA from 5 V.
	if (chip === '4511') return { family, drive: out(supply - 0.45, 0, supply < 10 ? 40 : 32), read, shares: true };
	return { family, drive: out(supply, 0, cd4000Ohms(supply)), read, shares: true };
}

/** A gate's typical delay into 50 pF, seconds, by supply volts: each sheet's table. */
const GATE_DELAY: Readonly<Record<ChipFamily, ReadonlyArray<readonly [supply: number, delay: number]>>> = {
	HC: [[2, 45e-9], [4.5, 9e-9], [6, 8e-9]],
	HCT: [[4.5, 11e-9], [5.5, 10e-9]],
	// SN74LS00 prints 5 V only, into 15 pF.
	LS: [[5, 10e-9]],
	// CD4001B. Below 5 V the sheet gives no figure: a real part is slower still.
	CD4000B: [[5, 125e-9], [10, 60e-9], [15, 45e-9]]
};

/** Straight between the sheet's points, and level outside them. */
function gateDelay(family: ChipFamily, supply: number): number {
	const points = GATE_DELAY[family];
	const at = points.findIndex(([volts]) => supply <= volts);
	if (at === 0) return points[0][1];
	if (at < 0) return points[points.length - 1][1];
	const [[v0, d0], [v1, d1]] = [points[at - 1], points[at]];
	return d0 + ((d1 - d0) * (supply - v0)) / (v1 - v0);
}

/** The family whose sheet a chip's own delays in the table were read from, at 5 V. */
const tableFamily = (chip: string): ChipFamily => (chip.startsWith('4') ? 'CD4000B' : LS_ONLY.has(chip) ? 'LS' : 'HC');

/**
 * How long a block of a chip with a family takes, seconds. What the table says
 * is scaled from its sheet's family to this one and this supply. Where it says
 * nothing, the block at a leg takes a gate of the family; inside stays 1 ns.
 */
export function blockDelay(levels: PlacedLevels, block: ChipBlock, legs: ReadonlySet<string>): number {
	const now = gateDelay(levels.family, levels.vcc - levels.gnd);
	if (block.delay !== undefined) return (block.delay * now) / gateDelay(tableFamily(levels.chip), 5);
	const atLeg = [block.output, block.q, block.qn, ...(block.dataOut ?? [])].some((net) => net !== undefined && legs.has(net));
	return atLeg ? now : 1e-9;
}

/** The least a TTL output is guaranteed to give for a high: SN74LS00, at 4.75 V. */
const TTL_HIGH = 2.7;

/** The most an input may be given, volts from its own ground: LS by itself, the rest by their supply. */
const inputLimit = (family: ChipFamily | '', drawingIsTtl: boolean, supply: number): number =>
	family === 'LS' || (family === '' && drawingIsTtl) ? 7 : supply + 0.5;

export interface PlacedLevels extends ChipLevels {
	/** The chip's number in the table. */
	chip: string;
	/** Its supply legs: the volts the drawing holds them at, and their nodes. */
	vcc: number;
	gnd: number;
	nodes: [string, string] | null;
	/** What has the engine move its outputs with those legs through a run. */
	rails?: { plus: string; minus: string; high_drop: number; low_rise: number };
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
	/** Those that asked for a family and have the drawing's: no supply, or one not known before a solve. */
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
		if (!chip || !field?.choices?.some((choice) => choice.value === chosen)) continue;
		// Not simulated, and the compiler says why; the inspector still says whose family it would have.
		if (dead(instance)) {
			plan.drawing.add(instance.id);
			continue;
		}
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
		const levels: PlacedLevels = { ...chipLevels(chip.id, family, vcc, gnd), chip: chip.id, vcc, gnd, nodes: null };
		if (supply && ground) {
			const { v_high, v_low } = levels.drive;
			levels.nodes = [supply, ground];
			levels.rails = { plus: supply, minus: ground, high_drop: volts(vcc - v_high), low_rise: volts(v_low - gnd) };
		}
		plan.levels.set(instance.id, levels);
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

		// A TTL output's guaranteed high is under what a CMOS input needs from 3.9 V up.
		// The typical one is enough, so only the warning tells.
		const ttl = net.pins.find((ref) => drives(ref) && chipOf(ref.instance.kind) && (plan.levels.get(ref.instance.id)?.family ?? (drawingIsTtl ? 'LS' : '')) === 'LS');
		for (const ref of ttl ? net.pins : []) {
			const levels = plan.levels.get(ref.instance.id);
			if (!levels || (levels.family !== 'HC' && levels.family !== 'CD4000B') || ref.pin.domain !== 'digital' || ref.pin.direction === 'out' || warned.has(ref.instance.id)) continue;
			const needs = 0.7 * (levels.vcc - levels.gnd);
			if (needs <= TTL_HIGH) continue;
			const pulledUp = net.pins.some(
				(to) => to.instance.kind === 'resistor' && (restingVolts(netOf(to.instance, to.pin.name === 'a' ? 'b' : 'a')) ?? -Infinity) >= levels.gnd + needs
			);
			if (pulledUp) continue;
			warned.add(ref.instance.id);
			plan.warnings.push(
				later('{name}: {pin} needs {volts} V for a high. {from} guarantees only 2.7 V. Add a pull-up resistor.', {
					name: ref.instance.name,
					pin: ref.pin.name,
					volts: volts(needs),
					from: ttl!.instance.name
				})
			);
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

registerFamilies({ plan: planFamilies, reading: readingWith, drives, delay: blockDelay });
