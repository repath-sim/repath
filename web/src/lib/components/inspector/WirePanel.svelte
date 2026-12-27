<script lang="ts">
	/** A wire: the current through it, where the drawing says what that is. */
	import { Trash2 } from '@lucide/svelte';
	import { t, say } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { wireLeads } from '$lib/current';
	import type { Wire } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import CurrentLeads from './CurrentLeads.svelte';
	import { hint, sectionTitle } from './styles';

	let { wire }: { wire: Wire } = $props();

	/** Nothing inside a block, which is not run: its copies share it. */
	const found = $derived(app.depth > 0 ? null : wireLeads(app.schematic, app.compiled, wire.id));
</script>

<section class="flex flex-col gap-2">
	<h3 class={sectionTitle}>{t('Wire')}</h3>
	{#if !found}
		<!-- A block's inside has no currents to plot. -->
	{:else if 'options' in found}
		<CurrentLeads options={found.options} />
		{#if found.partial}
			<p class={hint}>{t('One part of this wire has no figure: there is a second path around it.')}</p>
		{/if}
	{:else}
		<p class={hint}>{say(found.reason)}</p>
	{/if}
	{#if !app.viewOnly}
		<Button class="text-danger" disabled={app.locked} onclick={() => app.deleteSelection()}>
			<Trash2 /> {t('Delete')} <kbd class="font-mono text-3xs text-muted">{t('Del')}</kbd>
		</Button>
	{/if}
</section>
