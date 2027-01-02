<!-- What the Show button opens. It stays while its buttons are tried: the drawing is beside it. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { board3d } from '$lib/breadboard/render.svelte';
	import type { Preset } from '$lib/breadboard/three/camera';
	import { t, tc } from '$lib/i18n';
	import { Button, Popover } from '$lib/ui';
	import { app } from '$lib/state.svelte';
	import Overlays from './Overlays.svelte';

	let { anchor, camera, close }: { anchor: HTMLElement; camera: ((preset: Preset) => void) | null; close(): void } = $props();

	/** Flat is the one that always works, so it is a choice and not a camera preset. */
	const renders = $derived([
		{ value: '3d', label: t('3D') },
		{ value: 'flat', label: t('Flat') }
	] as const);
	const presets = $derived([
		{ value: 'top', label: tc('camera', 'Top'), key: '1' },
		{ value: 'angle', label: tc('camera', 'Angle'), key: '2' },
		{ value: 'low', label: tc('camera', 'Low'), key: '3' }
	] as const);
</script>

{#snippet row(name: string, buttons: Snippet)}
	<div class="flex flex-col gap-1.5">
		<span class="text-2xs text-muted">{name}</span>
		<div class="flex flex-wrap gap-1" role="group" aria-label={name}>{@render buttons()}</div>
	</div>
{/snippet}

{#snippet overlays()}<Overlays />{/snippet}

<Popover {anchor} {close} placement="bottom-end" aria-label={t('How the drawing is shown')} class="sheet flex max-w-[calc(100vw-16px)] flex-col gap-3 p-3">
	{#if app.onBoard}
		{#snippet render()}
			{#each renders as choice (choice.value)}
				<Button
					size="sm"
					class="h-6.5"
					active={app.boardRender === choice.value}
					aria-pressed={app.boardRender === choice.value}
					disabled={choice.value === '3d' && board3d.probe === 'none'}
					title={choice.value === '3d' ? (board3d.note ?? undefined) : undefined}
					onclick={() => app.setBoardRender(choice.value)}
				>
					{choice.label}
				</Button>
			{/each}
		{/snippet}
		{@render row(t('Board drawing'), render)}
		{#if camera}
			{#snippet views()}
				{#each presets as choice (choice.value)}
					<Button size="sm" class="h-6.5" title="{choice.label} ({choice.key})" onclick={() => camera(choice.value)}>{choice.label}</Button>
				{/each}
			{/snippet}
			{@render row(t('Camera'), views)}
		{/if}
	{/if}
	{@render row(t('On the drawing'), overlays)}
</Popover>
