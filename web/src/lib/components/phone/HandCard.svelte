<!--
	What is in the hand, at the foot of the drawing: a part to put down, the
	wire tool, or what is selected with what can be done to it. Nothing is there
	when the hand is empty. Several are picked by a long press, since a finger
	has no Ctrl to hold and no keys to copy with: that much is for any width.
-->
<script lang="ts">
	import { ClipboardPaste, Copy, Ellipsis, FlipHorizontal2, RotateCw, Trash2, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { t, tn } from '$lib/i18n';
	import { partName } from '$lib/parts/library';
	import { editableValue } from '$lib/schematic/draw';
	import { mcuBlock } from '$lib/schematic/chip-kinds';
	import { chipOf, definitionFor, definitionOf } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import { Button, Pressable } from '$lib/ui';
	import { onBack } from '$lib/ui/back';
	import PartIcon from '../palette/PartIcon.svelte';
	import CardValue from './CardValue.svelte';
	import ProgramButtons from './ProgramButtons.svelte';

	let {
		paste,
		details,
		program,
		height = $bindable(0)
	}: {
		paste(): void;
		details(): void;
		program(sheet: 'code' | 'serial'): void;
		/** How high it is now, for what is said over the drawing to be said above it. */
		height?: number;
	} = $props();

	// Picking ends with what it was picking on: another document, tool or view, or a run.
	$effect(() => {
		void [app.arrivals, app.tool.mode, app.view, app.locked];
		untrack(() => (app.selecting = false));
	});

	const placing = $derived(app.tool.mode === 'place' ? app.tool : null);
	const count = $derived(app.selection.length);
	const part = $derived(count === 1 ? (app.selectedInstances[0] ?? null) : null);
	const value = $derived(part && editableValue(part));
	/** One that runs a program: that is what it is tapped for, more than to be turned. */
	const runs = $derived.by(() => {
		const chip = part && chipOf(part.kind);
		return !!chip && mcuBlock(chip) !== undefined;
	});
	/** A run or a view that is only looked at: what is selected can be read, and not moved. */
	const fixed = $derived(app.locked);
	const putDown = () => (app.tool = { mode: 'select' });
	$effect(() => {
		if (app.selecting) return onBack(() => app.stopSelecting());
		if (app.tool.mode !== 'select') return onBack(putDown);
	});

	const icon = 'size-[44px] px-0 [&_svg]:size-5';
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && (app.selecting = false)} />

{#snippet act(Icon: typeof X, label: string, run: () => void, disabled = false, tone = '')}
	<Button variant="ghost" class="{icon} {tone}" aria-label={label} title={label} {disabled} onclick={run}><Icon /></Button>
{/snippet}

<div class="hand" bind:offsetHeight={height}>
	{#if app.selecting}
		<div class="card several" role="toolbar" aria-label={t('Selection')}>
			<span class="count" role="status">{tn(count, '{count} selected', '{count} selected')}</span>
			{@render act(RotateCw, t('Rotate'), () => app.rotateSelection(), count === 0)}
			{@render act(Copy, t('Copy'), () => app.copySelection(), count === 0)}
			{@render act(ClipboardPaste, t('Paste'), paste, !app.hasClipboard)}
			<Button size="touch" variant="ghost" disabled={count === 0} onclick={() => app.duplicateSelection()}>{t('Duplicate')}</Button>
			{@render act(
				Trash2,
				t('Delete'),
				() => {
					app.deleteSelection();
					app.stopSelecting();
				},
				count === 0,
				'text-danger'
			)}
			<Button size="touch" variant="primary" onclick={() => app.stopSelecting()}>{t('Done')}</Button>
		</div>
	{:else if placing}
		<div class="card" role="toolbar" aria-label={t('Tap to place')}>
			<PartIcon kind={placing.kind} class="h-[34px] w-[46px] shrink-0 [--symbol-stroke:var(--symbol)]" />
			<span class="who">
				<strong>{t('Tap to place')}</strong>
				<span>{placing.part ?? partName(definitionOf(placing.kind))}</span>
			</span>
			{@render act(X, t('Cancel'), putDown)}
		</div>
	{:else if app.tool.mode === 'wire'}
		<div class="card" role="toolbar" aria-label={t('Wire')}>
			<span class="who"><strong>{app.onBoard ? t('Drag from hole to hole') : t('Drag from pin to pin')}</strong></span>
			<Button size="touch" onclick={putDown}>{t('Done')}</Button>
		</div>
	{:else if count > 0}
		<div class="card" role="toolbar" aria-label={t('Selection')}>
			<Pressable class="who" onclick={details}>
				{#if part}
					<strong>{part.name}</strong>
					<span>{partName(definitionFor(part))}</span>
				{:else if count > 1}
					<strong>{tn(count, '{count} selected', '{count} selected')}</strong>
				{:else}
					<strong>{app.selectedBoard ? t('Board') : app.onBoard ? t('Jumper') : t('Wire')}</strong>
				{/if}
			</Pressable>
			{#if part && value}
				{#key part.id}<CardValue {part} key={value.key} unit={value.unit} />{/key}
			{/if}
			{#if part && runs}<ProgramButtons instance={part} open={program} />{/if}
			{#if !fixed}
				{#if app.selectedInstances.length > 0 && !runs}
					{@render act(RotateCw, t('Rotate'), () => app.rotateSelection())}
					{#if app.onBoard}
						<!-- A part in a board is not flipped, and a finger has no Ctrl+D. -->
						{@render act(Copy, t('Duplicate'), () => app.duplicateSelection())}
					{:else}
						{@render act(FlipHorizontal2, t('Flip'), () => app.flipSelection('h'))}
					{/if}
				{/if}
				{@render act(Trash2, t('Delete'), () => app.deleteSelection(), false, 'text-danger')}
			{/if}
			{@render act(Ellipsis, t('Details'), details)}
		</div>
	{/if}
</div>

<style>
	.hand {
		position: absolute;
		inset-inline: 8px;
		bottom: 8px;
		z-index: 3;
		pointer-events: none;
	}

	.card {
		display: none;
		align-items: center;
		width: fit-content;
		max-width: 100%;
		margin-inline: auto;
		pointer-events: auto;
		padding: 4px;
		border: 1px solid var(--border-strong);
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow-popover);
	}

	.card.several {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
	}

	@media (max-width: 900px), (max-width: 959px) and (max-height: 500px) {
		.card {
			display: flex;
		}

		/* The details are of the same thing, with all of this in them. */
		:global(.detailed) .card:not(.several) {
			display: none;
		}
	}

	/* A row of its own, so the buttons stay in one on a phone. */
	.count {
		flex-basis: 100%;
		padding-top: 4px;
		text-align: center;
		font-size: var(--text-ui);
	}

	.card :global(.who) {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: flex-start;
		gap: 3px;
		flex: 0 1 auto;
		min-width: 44px;
		min-height: 44px;
		padding: 0 10px;
		border: 0;
		background: none;
		color: var(--text);
		font: inherit;
		line-height: 1.1;
		text-align: start;
	}

	.card :global(.who > *) {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card :global(.who strong) {
		font-size: var(--text-ui);
		font-weight: 600;
	}

	.card :global(.who span) {
		max-width: min(9rem, 100%);
		color: var(--label-dim);
		font-size: var(--text-2xs);
	}
</style>
