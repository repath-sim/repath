/**
 * The bill of materials of a circuit: what to have on the bench to build it.
 * Parts, boards, jumper wires and test equipment apart, each with its values
 * and how many of it.
 */

import type { Breadboard } from './breadboard/lower';
import { later } from './i18n';
import { unfoldBlocks } from './schematic/blocks';
import { chipName } from './schematic/chip-kinds';
import { BOARD_LIST } from './schematic/chip-list';
import { sourceLabel } from './schematic/draw';
import { EDITOR_BOARDS } from './schematic/editor-parts';
import { BLOCK_PREFIX, chipOf, definitionOf, partNumberOf, type Instance, type Schematic } from './schematic/model';
import { formatWithUnit } from './units';
import { cell } from './waves';

export const BOM_SECTIONS = ['parts', 'boards', 'jumpers', 'equipment'] as const;
export type BomSection = (typeof BOM_SECTIONS)[number];

export interface BomRow {
	section: BomSection;
	/** The catalog's name in English, or the name a chip is printed with. */
	part: string;
	/** What tells it from another of its kind. Texts of the catalog, or given by `later`. */
	value: string[];
	/** As the drawing names them; a board of its own and a jumper have none. */
	names: string[];
	quantity: number;
}

const DEV_BOARDS = new Set([...EDITOR_BOARDS, ...BOARD_LIST].map((board) => board.id));

/** Not things: what a drawing marks its nets with. */
const MARKS = new Set(['ground', 'label', 'port']);

/** What is on the bench beside the circuit, not a part of it. A battery is a part. */
const equipment = (kind: string, group: string | undefined): boolean =>
	group === 'measure' || (group === 'sources' && kind !== 'battery') || kind === 'supply' || kind === 'clock' || kind === 'toggle';

/** A choice of a part, as the catalog calls it. */
function chosen(instance: Instance, key: string): string | undefined {
	const param = definitionOf(instance.kind).params.find((p) => p.key === key);
	const value = String(instance.params[key] ?? param?.default);
	const label = param?.choices?.find((choice) => choice.value === value)?.label;
	// That a part is no part in particular is nothing to shop by.
	return label === 'Generic' ? undefined : label;
}

function valueOf(instance: Instance): string[] {
	const { kind, params } = instance;
	const defined = definitionOf(kind).params;
	// A file that leaves a value out runs with the catalog's.
	const given = (key: string) => params[key] ?? defined.find((p) => p.key === key)?.default;
	const amount = (key: string, unit: string) => formatWithUnit(Number(given(key)), unit);
	const tolerance = Number(given('tolerance') ?? 0) > 0 ? [`±${Number(given('tolerance'))} %`] : [];
	const number = partNumberOf(instance);
	switch (kind) {
		case 'resistor':
		case 'potentiometer':
			return [amount('resistance', 'Ω'), ...tolerance];
		case 'capacitor':
			return [amount('capacitance', 'F'), ...tolerance];
		case 'electrolytic':
			return [amount('capacitance', 'F'), amount('rated_voltage', 'V'), ...tolerance];
		case 'inductor':
			return [amount('inductance', 'H'), ...tolerance];
		case 'varcap':
			return [`${amount('minimum', 'F')}–${amount('maximum', 'F')}`];
		case 'transformer':
			return [`1:${Number(given('ratio'))}`, amount('inductance', 'H')];
		case 'fuse':
			return [amount('rated', 'A')];
		case 'crystal':
			return [amount('frequency', 'Hz')];
		case 'relay':
			return [later('Coil {ohms}', { ohms: amount('coil_r', 'Ω') })];
		case 'lamp':
			return [amount('voltage', 'V'), amount('power', 'W')];
		case 'battery':
		case 'supply':
			return [amount('voltage', 'V')];
		case 'vsource':
			return [sourceLabel(params, 'V')];
		case 'isource':
			return [sourceLabel(params, 'A')];
		case 'dipswitch':
			return [later('{count} positions', { count: Number(given('positions')) })];
		case 'ldr':
			return [later('{ohms} at 10 lx', { ohms: amount('r10', 'Ω') })];
		case 'thermistor':
			return number ? [number] : [amount('r25', 'Ω'), `B ${Number(given('beta'))}`];
		case 'ws2812':
			return [later('{count} LEDs', { count: Number(given('count')) }), chosen(instance, 'shape') ?? ''].filter(Boolean);
		case 'regulator':
			return [number ?? amount('voltage', 'V')];
	}
	if (defined.some((p) => p.key === 'inputs')) return [later('{count} inputs', { count: Number(given('inputs')) })];
	const words = [number ?? chosen(instance, 'part'), chosen(instance, 'colour'), chosen(instance, 'polarity')];
	// A diode described by a card of its own is known by the name the card gives it.
	const card = /\.model\s+(\S+)/i.exec(String(params.spice ?? ''));
	return [...words, card?.[1]].filter((word): word is string => !!word);
}

function partOf(instance: Instance): Pick<BomRow, 'section' | 'part' | 'value'> {
	const chip = chipOf(instance.kind);
	if (chip) {
		const family = String(instance.params.family ?? '');
		return { section: DEV_BOARDS.has(chip.id) ? 'boards' : 'parts', part: chipName(chip, family), value: [] };
	}
	const { label, group } = definitionOf(instance.kind);
	return { section: equipment(instance.kind, group) ? 'equipment' : 'parts', part: label, value: valueOf(instance) };
}

const inOrder = new Intl.Collator('en', { numeric: true }).compare;

/** The rows of a drawing's bill, those inside its blocks counted with it. */
export function billOfMaterials(schematic: Schematic, breadboard?: Breadboard | null): BomRow[] {
	const rows = new Map<string, BomRow>();
	for (const instance of unfoldBlocks(schematic).schematic.instances) {
		// A block is its insides, which the unfolding has put beside it.
		if (MARKS.has(instance.kind) || instance.kind.startsWith(BLOCK_PREFIX)) continue;
		const found = partOf(instance);
		const key = JSON.stringify(found);
		const row = rows.get(key) ?? { ...found, names: [], quantity: 0 };
		rows.set(key, row);
		row.names.push(instance.name);
		// Symbols of one supply are one rail on the bench.
		row.quantity = instance.kind === 'supply' ? 1 : row.quantity + 1;
	}
	for (const row of rows.values()) row.names.sort(inOrder);
	const sorted = [...rows.values()].sort(
		(a, b) => BOM_SECTIONS.indexOf(a.section) - BOM_SECTIONS.indexOf(b.section) || inOrder(a.names[0], b.names[0])
	);
	if (!breadboard) return sorted;
	const bare = (section: BomSection, part: string, value: string[], quantity: number): BomRow[] =>
		quantity > 0 ? [{ section, part, value, names: [], quantity }] : [];
	const at = sorted.findIndex((row) => row.section === 'equipment');
	sorted.splice(
		at < 0 ? sorted.length : at,
		0,
		...bare('boards', later('Breadboard'), [later('{count} points', { count: 830 })], breadboard.boards.length),
		...bare('jumpers', later('Jumper wire'), [], breadboard.jumpers.length)
	);
	return sorted;
}

/** The bill as a CSV file, in the words given for its headings, sections and texts. */
export function bomCsv(
	rows: readonly BomRow[],
	headings: readonly [string, string, string, string, string],
	section: (of: BomSection) => string,
	word: (text: string) => string = (text) => text
): string {
	const lines = rows.map((row) => [section(row.section), String(row.quantity), word(row.part), row.value.map(word).join(', '), row.names.join(' ')]);
	return `${[headings, ...lines].map((line) => line.map(cell).join(',')).join('\r\n')}\r\n`;
}
