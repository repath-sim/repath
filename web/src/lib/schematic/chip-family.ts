/**
 * The field of a chip's logic family, which every page has. What a family does
 * to the circuit is in `chip-levels.ts`, fetched after the page.
 */

import type { ParamDef } from './model';

export type ChipFamily = 'HC' | 'HCT' | 'LS' | 'CD4000B';

/** Made as LS and, of the families here, no other. */
export const LS_ONLY = new Set(['7406', '7407', '7447', '7448', '7490', '7492', '7493', '74123', '74155', '74189']);
/** CD4000-series numbers also made as 74HC4000 parts. */
const ALSO_HC = new Set(['4002', '4017', '4040', '4049', '4050', '4060', '4094', '4511']);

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
		description: 'As the drawing: the levels of the logic family in the toolbar. A family here: its levels and delay at the supply of this chip.'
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
