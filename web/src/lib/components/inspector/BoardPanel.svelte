<script lang="ts">
	import { Plus, Trash2 } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import type { Board } from '$lib/breadboard/board';
	import { heldBy } from '$lib/breadboard/clip';
	import { app } from '$lib/state.svelte';
	import { Button } from '$lib/ui';
	import { hint, sectionTitle } from './styles';

	/** A board among those clipped together: what is on it, another under it, and taking it off. */
	let { board, number }: { board: Board; number: number } = $props();

	const only = $derived((app.breadboard?.boards.length ?? 0) <= 1);
	const held = $derived(app.breadboard ? heldBy(app.breadboard, board.id) : null);

	function add() {
		const refused = app.addBoard('below');
		if (refused) app.sayOnBoard(refused);
	}
</script>

<section class="flex flex-col gap-2">
	<h3 class={sectionTitle}>{t('Board {number}', { number })}</h3>
	{#if held}
		<p class="m-0 font-mono text-ui text-fg" data-testid="board-holds">
			{t('Parts: {parts} · Jumpers: {jumpers}', { parts: held.placements.length, jumpers: held.jumpers.length })}
		</p>
	{/if}
	{#if !only}
		<p class={hint}>{t('Drag its number to clip it elsewhere. Only jumpers connect one board to another.')}</p>
	{/if}
	<Button disabled={app.locked || app.viewOnly} onclick={add}><Plus /> {t('Add a board')}</Button>
	<Button class="text-danger" disabled={app.locked || app.viewOnly || only} onclick={() => app.deleteSelection()}>
		<Trash2 /> {t('Remove board')} <kbd class="font-mono text-3xs text-muted">{t('Del')}</kbd>
	</Button>
</section>
