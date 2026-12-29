/**
 * The logic family of one chip: where its inputs switch and what its outputs
 * give, at its own supply. A chip with no `family` field reads and drives with
 * the drawing's family, as every chip did before there was the field.
 *
 * Figures are from TI's sheets: SN74HC00 (SCLS181H), SN74HCT00 (SCLS062F),
 * SN74LS00 (SDLS025D), CD4001B (SCHS015C) and CD4511B (SCHS072B). Where a sheet
 * prints none, the line says so.
 */

import type { LogicFamily } from './logic';
import type { ParamDef } from './model';

export type ChipFamily = 'HC' | 'HCT' | 'LS' | 'CD4000B';

/** Recommended supply of each family, volts. */
export const SUPPLY_RANGE: Readonly<Record<ChipFamily, readonly [low: number, high: number]>> = {
	HC: [2, 6],
	HCT: [4.5, 5.5],
	LS: [4.75, 5.25],
	CD4000B: [3, 18]
};

/** Made as LS and, of the families here, no other. */
const LS_ONLY = new Set(['7447', '7448', '7490', '7493']);
/** CD4000-series numbers also made as 74HC4000 parts. */
const ALSO_HC = new Set(['4002', '4017', '4040', '4049', '4050', '4060', '4094', '4511']);
/** Level shifters: their inputs may stand above their supply. */
export const TAKES_HIGHER_INPUTS: ReadonlySet<string> = new Set(['4049', '4050']);

const AS_DRAWING = { value: '', label: 'As the drawing' };

const numbered = (family: 'HC' | 'HCT' | 'LS', digits: string) => ({
	value: family,
	label: family,
	number: `74${family}${digits}`,
	aliases: [`SN74${family}${digits}`, `CD74${family}${digits}`]
});

/**
 * The field of a chip's family, or null for a part with no logic of a family.
 * A new CD4000-series chip starts as CD4000B and follows its supply; a new
 * 74-series one starts as the drawing.
 */
export function familyParam(chip: { id: string; blocks: ReadonlyArray<{ kind: string }> }): ParamDef | null {
	const { id } = chip;
	if (chip.blocks.length === 0 || chip.blocks.some((block) => block.kind === 'mcu' || block.kind === 'memory')) return null;
	const field = {
		key: 'family',
		label: 'Family',
		unit: '',
		description: 'As the drawing: the levels of the logic family in the toolbar. A family here: its levels at the supply of this chip. Timing does not change.'
	};
	if (/^74\d{2,4}$/.test(id)) {
		const digits = id.slice(2);
		const made = LS_ONLY.has(id)
			? [numbered('LS', digits)]
			: [{ value: 'HC', label: 'HC' }, numbered('HCT', digits), numbered('LS', digits)];
		return { ...field, default: '', unset: true, choices: [AS_DRAWING, ...made] };
	}
	if (/^4[05]\d{2,3}$/.test(id)) {
		const choices = [AS_DRAWING, { value: 'CD4000B', label: 'CD4000B' }, ...(ALSO_HC.has(id) ? [numbered('HC', id)] : [])];
		return { ...field, default: 'CD4000B', absent: '', choices };
	}
	return null;
}

/** The same fields without a family: for a chip that is not newly picked, as an example's is. */
export function asDrawing(params: Record<string, number | string>): Record<string, number | string> {
	const { family: _, ...rest } = params;
	return rest;
}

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
export function chipLevels(chip: string, family: ChipFamily, vcc: number, gnd: number): ChipLevels {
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

/** The most an input may be given, volts from its own ground: LS by itself, the rest by their supply. */
export const inputLimit = (family: ChipFamily | '', drawingIsTtl: boolean, supply: number): number =>
	family === 'LS' || (family === '' && drawingIsTtl) ? 7 : supply + 0.5;
