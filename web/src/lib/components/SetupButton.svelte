<!-- What the next run is, or is now, on the button that opens what sets it. -->
<script lang="ts">
	import { ChevronUp } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { DEFAULT_TEMPERATURE } from '$lib/open';
	import { Button } from '$lib/ui';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';

	type Props = {
		open: boolean;
		onclick(): void;
		element?: HTMLButtonElement | null;
		/** The one in the phone bar, which has the clock in it too. */
		big?: boolean;
	};

	let { open, onclick, element = $bindable(null), big = false }: Props = $props();

	const name = $derived(
		{ transient: t('Transient'), frequency: t('Frequency'), noise: t('Noise'), dc: t('DC sweep') }[app.analysis]
	);
	/** How much it covers, and what is not as it is by default. */
	const settings = $derived(
		[
			app.analysis === 'transient'
				? formatWithUnit(app.stopTime, 's', 3)
				: app.analysis === 'dc'
					? (app.dcSwept?.name ?? t('no source'))
					: `${formatWithUnit(app.acStart, 'Hz', 2)}–${formatWithUnit(app.acStop, 'Hz', 2)}`,
			app.temperature === DEFAULT_TEMPERATURE ? '' : `${app.temperature} °C`,
			app.sample > 0 ? `#${app.sample}` : '',
			app.sweepCount > 0 ? `×${app.sweepCount}` : ''
		]
			.filter(Boolean)
			.join(' · ')
	);
	const clock = $derived(big && app.analysis === 'transient' && app.acquiring ? formatWithUnit(app.playbackTime, 's', 3) : null);
	const slow = $derived(clock && app.lagging);
</script>

<Button
	bind:element
	variant={big ? 'ghost' : 'default'}
	size="sm"
	active={open}
	aria-expanded={open}
	aria-label={t('Run setup')}
	title={t('Run setup')}
	class={big ? 'h-[48px] min-w-[44px] flex-1 shrink flex-col items-end gap-1 px-1 sideways:mt-auto sideways:items-center sideways:px-0' : 'h-6.5'}
	{onclick}
>
	{#if big}
		<!-- The name over the time, before a run and in it: what is read at a glance keeps its place. -->
		<span class="max-w-full truncate text-2xs sideways:text-[10px] {slow ? 'text-(--warn-text)' : 'text-muted'}">
			{slow ? t('{percent}% speed', { percent: Math.round(app.keeping * 100) }) : name}
		</span>
		<span data-clock={clock ? '' : undefined} class="max-w-full truncate font-mono text-ui text-fg max-[380px]:text-2xs">{clock ?? settings}</span>
	{:else}
		{name}<span class="font-mono font-normal text-muted">{settings}</span><ChevronUp class="text-muted" />
	{/if}
</Button>
