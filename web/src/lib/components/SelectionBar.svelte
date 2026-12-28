<!--
	What a finger does with several at once. A long press starts it; there is no
	Ctrl to hold and no keys to copy with on a phone.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { t, tn } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
	import { Button } from '$lib/ui';

	let { paste }: { paste(): void } = $props();

	// Picking ends with what it was picking on: another document, tool or view, or a run.
	$effect(() => {
		void [app.arrivals, app.tool.mode, app.boardView, app.locked];
		untrack(() => (app.selecting = false));
	});

	const none = $derived(app.selection.length === 0);
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && (app.selecting = false)} />

{#if app.selecting}
	<div class="bar" role="toolbar" aria-label={t('Selection')}>
		<span class="count" role="status">{tn(app.selection.length, '{count} selected', '{count} selected')}</span>
		<Button size="touch" disabled={none} onclick={() => app.copySelection()}>{t('Copy')}</Button>
		<Button size="touch" disabled={!app.hasClipboard} onclick={paste}>{t('Paste')}</Button>
		<Button size="touch" disabled={none} onclick={() => app.duplicateSelection()}>{t('Duplicate')}</Button>
		<Button
			size="touch"
			class="text-danger"
			disabled={none}
			onclick={() => {
				app.deleteSelection();
				app.stopSelecting();
			}}
		>
			{t('Delete')}
		</Button>
		<Button size="touch" variant="primary" onclick={() => app.stopSelecting()}>{t('Done')}</Button>
	</div>
{/if}

<style>
	.bar {
		position: absolute;
		left: 0.5rem;
		right: 0.5rem;
		bottom: 0.5rem;
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		align-items: center;
		gap: 0.25rem;
		width: fit-content;
		max-width: calc(100% - 1rem);
		margin-inline: auto;
		padding: 0.375rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--panel-bg);
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
	}

	/* A row of its own, so the buttons stay in one on a phone. */
	.count {
		flex-basis: 100%;
		text-align: center;
		font-size: 0.875rem;
	}
</style>
