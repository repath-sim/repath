import { BLOCK_PREFIX, CATALOG, chipDefinition, entryKey, keyParts, partChoice, SUBCIRCUIT_PREFIX, type Group } from '$lib/schematic/model';
import { CHIP_ROLES, CHIPS } from '$lib/schematic/chips';
import { MORE_BOARDS } from '$lib/schematic/every-board';
import { tr } from '$lib/i18n';
import { search, squash } from '$lib/search';
import { PART_INFO } from './info';

/**
 * Everything that can be placed, the way the palette and the command palette
 * see it: a name, where it is filed, and how it is found.
 *
 * One list for both, so a part cannot be findable by search and missing from
 * the shelf, or the other way round. The drawing adds its own blocks and
 * imported parts at runtime with the same shape.
 */
export interface PartEntry {
	kind: string;
	label: string;
	section: SectionId;
	description: string;
	keywords: readonly string[];
	/** Something the model leaves out, shown where the part is chosen. */
	caveat?: string;
	/** A heading inside its section, for a section too long to read as one grid. */
	shelf?: string;
	/** For one part of a kind, found by its number: the choice that picks it. */
	part?: string;
	/** Other numbers that one goes by. */
	aliases?: readonly string[];
}

export type SectionId = Group | 'blocks' | 'imported';

export const SECTIONS: ReadonlyArray<{ id: SectionId; label: string }> = [
	{ id: 'passive', label: 'Passive' },
	{ id: 'sources', label: 'Sources' },
	{ id: 'semiconductor', label: 'Semiconductors' },
	{ id: 'analog', label: 'Analog' },
	{ id: 'logic', label: 'Logic' },
	{ id: 'ic', label: 'Chips' },
	{ id: 'modules', label: 'Modules' },
	{ id: 'measure', label: 'Measuring' },
	{ id: 'blocks', label: 'Blocks' },
	{ id: 'imported', label: 'Imported' }
];

export const sectionLabel = (id: SectionId): string =>
	SECTIONS.find((section) => section.id === id)?.label ?? id;

/** What a part is called on screen. A block's name and an imported part's are their author's. */
export const partName = (part: { kind: string; label: string }): string =>
	part.kind.startsWith(BLOCK_PREFIX) || part.kind.startsWith(SUBCIRCUIT_PREFIX) ? part.label : tr(part.label);

/**
 * Parts the palette does not offer on its shelves.
 *
 * A port only means something inside a block, where the palette offers it
 * next to the wire; out on the drawing it would be a label and nothing more.
 */
const OFF_SHELF = new Set(['port']);

const EVERY_CHIP = [...CHIPS, ...MORE_BOARDS];

export const BUILT_IN: readonly PartEntry[] = [
	...CATALOG.filter((def) => !OFF_SHELF.has(def.kind)).map((def) => ({
		kind: def.kind,
		label: def.label,
		section: def.group,
		description: PART_INFO[def.kind]?.description ?? '',
		// The numbers it can be given find the kind too, from the same list that names them.
		keywords: [
			...(PART_INFO[def.kind]?.keywords ?? []),
			...(partChoice(def.kind)?.choices ?? []).flatMap(({ number, aliases }) =>
				number ? [number, ...(aliases ?? [])].map((name) => name.toLowerCase()) : []
			)
		]
	})),
	// Filed by job, in the order the roles are listed, and by number within one.
	...CHIP_ROLES.flatMap((role) => EVERY_CHIP.filter((chip) => chip.role === role.id)).map((chip) => {
		const def = chipDefinition(chip);
		const role = CHIP_ROLES.find((r) => r.id === chip.role)!;
		return {
			kind: def.kind,
			label: def.label,
			section: 'ic' as const,
			description: chip.description,
			// The bare number is how these are spoken of, and the family is how they
			// are bought: "7400" and "74HC00" should both land on the SN7400.
			keywords: [
				chip.id,
				chip.id.replace(/^74/, '74hc'),
				chip.id.replace(/^74/, '74ls'),
				role.label,
				// What a gate does is what it is looked for by: "nand" is a 7400.
				...(chip.role === 'gates' ? chip.description.split(' ') : []),
				...(chip.aliases ?? []),
				'ic',
				'chip',
				'dip'
			],
			caveat: chip.caveat,
			shelf: role.label
		};
	})
];

const numbered = new WeakMap<PartEntry, PartEntry[]>();

/** The parts of a kind that are bought by a number, each as a thing to place. */
function numbersOf(entry: PartEntry): PartEntry[] {
	let parts = numbered.get(entry);
	if (!parts) {
		parts = (partChoice(entry.kind)?.choices ?? []).flatMap(({ value, number, aliases = [] }) =>
			number
				? [
						{
							...entry,
							part: value,
							label: number,
							aliases,
							// What it is: the name of its kind.
							description: entry.label,
							keywords: [...aliases, ...(PART_INFO[entry.kind]?.keywords ?? [])]
						}
					]
				: []
		);
		numbered.set(entry, parts);
	}
	return parts;
}

/** The entry a remembered key stands for, among the kinds at hand. */
export function entryFor(byKind: ReadonlyMap<string, PartEntry>, key: string): PartEntry | undefined {
	const { kind, part } = keyParts(key);
	const entry = byKind.get(kind);
	return entry && part !== undefined ? numbersOf(entry).find((numbered) => numbered.part === part) : entry;
}

/** Fewer characters than this do not yet say a number. */
const SAYS_A_NUMBER = 3;

/** Whether one of the words asked for is the start of a number this part goes by. */
function isNamed({ label, aliases = [] }: PartEntry, words: readonly string[]): boolean {
	const names = [label, ...aliases].map(squash);
	return words.some((word) => word.length >= SAYS_A_NUMBER && names.some((name) => name.startsWith(word)));
}

/**
 * The parts that fit a query, best first. See `$lib/search` for how they are
 * ranked. A part asked for by its number comes before the kinds, ready to be
 * placed as that part.
 */
export function searchParts(entries: readonly PartEntry[], query: string, behind?: (entry: PartEntry) => boolean): PartEntry[] {
	const fields = (entry: PartEntry) => ({
		label: entry.label,
		id: entry.kind.replace(/^[a-z]+:/, ''),
		keywords: entry.keywords,
		group: sectionLabel(entry.section),
		description: entry.description
	});
	const words = query.split(/\s+/).map(squash);
	const parts = entries.flatMap(numbersOf).filter((part) => isNamed(part, words));
	return [...search(parts, query, fields, behind), ...search(entries, query, fields, behind)];
}
