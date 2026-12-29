/**
 * The code for a chip with a logic family of its own, fetched after the page.
 *
 * The editor waits for it before it opens a circuit, and a run waits for it as
 * it does for the engine. What was compiled without it reads `familiesLoaded`,
 * so it is compiled again once it is in.
 */

let loaded = $state.raw(false);
let loading: Promise<void> | null = null;

export function loadFamilies(): Promise<void> {
	loading ??= import('./schematic/chip-levels').then(
		() => {
			loaded = true;
		},
		(cause) => {
			loading = null;
			throw cause;
		}
	);
	return loading;
}

export const familiesLoaded = (): boolean => loaded;
