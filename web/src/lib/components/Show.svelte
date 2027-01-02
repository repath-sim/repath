<!-- How the drawing is shown, on a button over it: what it says is how it is shown now. -->
<script lang="ts">
	import { ChevronDown, Eye } from '@lucide/svelte';
	import { board3d } from '$lib/breadboard/render.svelte';
	import type { Preset } from '$lib/breadboard/three/camera';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { app } from '$lib/state.svelte';
	import Deferred from './Deferred.svelte';
	import { showPanel } from './views.svelte';

	/** `camera` puts the camera somewhere, while there is one. */
	let { camera }: { camera: ((preset: Preset) => void) | null } = $props();

	let open = $state(false);
	let button = $state<HTMLButtonElement | null>(null);
	$effect(() => showPanel.prepare());
</script>

<Button
	bind:element={button}
	size="sm"
	class="h-6.5 narrow:h-[44px] narrow:px-3 [@media(pointer:coarse)]:h-[44px] [@media(pointer:coarse)]:px-3"
	active={open}
	aria-expanded={open}
	onclick={() => (open = !open)}
>
	<Eye />
	{!app.onBoard ? t('Show') : app.boardRender === '3d' && board3d.probe !== 'none' ? t('3D view') : t('Flat view')}
	<ChevronDown class="text-muted" />
</Button>
{#if open && button}
	<Deferred view={showPanel} class="absolute end-0 top-full z-50 m-0 mt-1 w-max rounded-md border border-border bg-raised p-3 text-ui" said={t('Cannot load this view. Reload the page.')}>
		{#snippet children(ShowPanel)}<ShowPanel anchor={button!} {camera} close={() => (open = false)} />{/snippet}
	</Deferred>
{/if}
