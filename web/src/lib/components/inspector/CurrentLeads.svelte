<script lang="ts">
	/**
	 * The currents that can go on the scope from what is selected: a button each,
	 * pressed while it is plotted.
	 */
	import { ChevronRight } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button, Disclosure } from '$lib/ui';
	import { currentHandle, currentLabel, type Lead } from '$lib/current';
	import { app } from '$lib/state.svelte';
	import { hint, sectionTitle } from './styles';

	let { options }: { options: Lead[][] } = $props();

	const shown = $derived(
		options.map((leads) => {
			const key = currentHandle(leads);
			return {
				key,
				leads,
				label: currentLabel(leads, app.schematic.instances),
				on: app.probes.includes(key)
			};
		})
	);
	/** A chip has a lead per pin: folded, unless one of them is plotted. */
	const MANY = 6;
	let opened = $state(false);
	const open = $derived(opened || shown.some((option) => option.on));
</script>

{#snippet buttons()}
	<div class="flex flex-wrap gap-1">
		{#each shown as option (option.key)}
			<Button
				size="sm"
				class="font-mono"
				active={option.on}
				aria-pressed={option.on}
				title={option.on
					? t('Stop plotting {name}', { name: option.label })
					: t('Plot {name}', { name: option.label })}
				onclick={() => app.toggleCurrentProbe(option.leads)}
			>
				{option.label}
			</Button>
		{/each}
	</div>
	<p class={hint}>{t('Positive: current into the pin.')}</p>
{/snippet}

<section class="flex flex-col gap-1.5" data-testid="current-leads">
	{#if shown.length > MANY}
		<Disclosure
			{open}
			onOpenChange={(next) => (opened = next)}
			class="flex flex-col gap-1.5"
			triggerClass="flex w-full cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-start text-2xs text-muted hover:text-fg"
			panelClass="flex flex-col gap-1.5"
		>
			{#snippet trigger()}
				<ChevronRight class="size-3 transition-transform {open ? 'rotate-90' : ''}" />
				{t('Current on scope')}
				<span class="font-mono opacity-70">({shown.length})</span>
			{/snippet}
			{@render buttons()}
		</Disclosure>
	{:else}
		<h3 class={sectionTitle}>{t('Current on scope')}</h3>
		{@render buttons()}
	{/if}
</section>
