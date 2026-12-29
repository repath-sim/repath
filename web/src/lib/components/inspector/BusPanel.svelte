<script lang="ts">
	import { SendHorizontal } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { busRequest, I2C_MASTER_KIND, transferLine } from '$lib/schematic/adapter';
	import type { Instance } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';
	import { hint, sectionTitle } from './styles';

	/** A bus master's button, and what each of its transfers got back. */
	let { instance }: { instance: Instance } = $props();

	const asked = $derived(busRequest(instance.kind, instance.params));
	/** A run to send into: going or paused, as long as it is still there. */
	const live = $derived(app.acquiring !== null && app.analysis === 'transient');
	// With no bytes an I²C transfer still asks whether the address is there; an SPI one is nothing.
	const sendable = $derived(!asked.bad && (instance.kind === I2C_MASTER_KIND || asked.send));
	/** The newest first. */
	const log = $derived([...(app.busLogs[instance.name]?.transfers ?? [])].reverse());
</script>

<section class="flex flex-col gap-1.5">
	<h3 class={sectionTitle}>{t('Transfers')}</h3>
	<div class="flex items-center gap-2">
		<Button size="sm" disabled={!live || !sendable} onclick={() => app.sendBus(instance)}>
			<SendHorizontal /> {t('Send')}
		</Button>
		{#if !live}
			<span class={hint}>{t('Run to send.')}</span>
		{/if}
	</div>
	{#if log.length > 0}
		<ul
			class="m-0 flex max-h-48 list-none flex-col gap-0.5 overflow-auto rounded-control border border-border bg-canvas px-2 py-1.5 font-mono text-3xs leading-normal text-fg"
			aria-label={t('Transfers')}
		>
			{#each log as transfer, i (log.length - i)}
				<li class="break-words">
					<span class="text-muted">{formatWithUnit(transfer.time, 's', 4)}</span>
					{transferLine(transfer)}
					{#if transfer.waited}
						<span class="text-muted">{t('Waited for {name} to start.', { name: transfer.waited })}</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
