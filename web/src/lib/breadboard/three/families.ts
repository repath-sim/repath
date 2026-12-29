/**
 * The 3D models that are not in the view's own script: a family of them is
 * fetched for a circuit that has a part of it.
 *
 * Every body drawn is more for everyone who opens a board in 3D to fetch, and
 * most boards have few of them. The view waits for the families its circuit
 * needs before it makes the scene, so no part is ever missing from it, and
 * then fetches the others, so that a part put on later is there at once. Tests
 * have them all from the start: `every-model.ts`.
 */

import { fetchFirst } from '../../fetch-first';
import type { Instance } from '../../schematic/model';
import { caseOf } from '../cases';
import { caseKind } from '../footprints';
import { lookOf, moduleOf } from '../modules';

/** The scripts that only each family needs, from where this one is: `vite.config.ts` writes them in the build. */
declare const __CASES_FILES__: readonly string[];
declare const __MODULES_FILES__: readonly string[];

interface Families {
	/** Parts with a case of their own, which plug in. */
	cases: Pick<typeof import('./models/cases'), 'casePieces'>;
	/** What stands on the modules beside the board, and what of it a hand or a setting moves. */
	modules: Pick<typeof import('./models/modules'), 'MODULE_STANDING' | 'capPieces' | 'dialPieces' | 'handMarks' | 'relayArm' | 'reedPieces' | 'wetPieces' | 'touchMarks' | 'stepperTurned'>;
}

export type Family = keyof Families;

const beside = (files: readonly string[]) => files.map((file) => new URL(file, import.meta.url));

const SOURCES: { readonly [F in Family]: (priority: RequestPriority) => Promise<Families[F]> } = {
	cases: fetchFirst(
		() => (import.meta.env.PROD ? beside(__CASES_FILES__) : []),
		() => import('./models/cases')
	),
	modules: fetchFirst(
		() => (import.meta.env.PROD ? beside(__MODULES_FILES__) : []),
		() => import('./models/modules')
	)
};

export const FAMILIES = Object.keys(SOURCES) as Family[];

const here: Partial<Families> = {};

export function registerFamily<F extends Family>(name: F, models: Families[F]): void {
	(here as Families)[name] = models;
}

/** The models of a family; undefined until it has come. */
export const family = <F extends Family>(name: F): Families[F] | undefined => here[name];

/** The families these parts need that have not come. */
export function missingFamilies(parts: readonly Pick<Instance, 'kind' | 'params'>[]): Family[] {
	const needs: { readonly [F in Family]: (part: Pick<Instance, 'kind' | 'params'>) => boolean } = {
		cases: (part) => !!caseOf(caseKind(part)),
		modules: (part) => !!moduleOf(lookOf(part))
	};
	return FAMILIES.filter((name) => !here[name] && parts.some(needs[name]));
}

/** Fetch these families. Fails if one of them does not come; it is asked for again the next time. */
export async function loadFamilies(names: readonly Family[], priority: RequestPriority = 'auto'): Promise<void> {
	const load = async <F extends Family>(name: F) => here[name] ?? registerFamily(name, await SOURCES[name](priority));
	await Promise.all(names.map((name) => load(name)));
}
