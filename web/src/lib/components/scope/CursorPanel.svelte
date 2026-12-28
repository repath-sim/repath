<script lang="ts">
	/**
	 * What the dragged cursors read: the two instants and what is between them,
	 * the two levels on the chosen trace, and every trace at both instants.
	 */
	import { t } from '$lib/i18n';
	import { Select } from '$lib/ui';
	import { formatWithUnit } from '$lib/units';

	type Props = {
		reading: {
			times: [number, number];
			/** Null where there are no analog traces to read levels on. */
			levels: [number, number] | null;
			/** The unit of the trace the levels are read on. */
			unit: string;
			values: Array<{
				key: string;
				label: string;
				colour: string;
				unit: string;
				/** At each instant; null where the samples do not reach. */
				at: readonly [number | null, number | null];
			}>;
		};
		sources: Array<{ value: string; label: string }>;
		source: number;
		onsource: (index: number) => void;
	};

	let { reading, sources, source, onsource }: Props = $props();

	const dt = $derived(reading.times[1] - reading.times[0]);
	const said = (value: number | null, unit: string) =>
		value === null ? '—' : formatWithUnit(value, unit, 4);
</script>

{#snippet pair(name: string, value: string)}
	<dt class="text-muted">{name}</dt>
	<dd class="m-0 text-end text-strong">{value}</dd>
{/snippet}

<section class="mt-2 flex flex-col gap-1 border-t border-border px-1.5 pt-2" aria-label={t('Cursors')}>
	<h3 class="m-0 px-1 eyebrow">{t('Cursors')}</h3>
	<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-1.5 px-1 font-mono text-3xs">
		{@render pair('t1', formatWithUnit(reading.times[0], 's', 4))}
		{@render pair('t2', formatWithUnit(reading.times[1], 's', 4))}
		{@render pair('Δt', formatWithUnit(dt, 's', 4))}
		{@render pair('1/Δt', Math.abs(dt) > 1e-15 ? formatWithUnit(1 / Math.abs(dt), 'Hz', 4) : '—')}
	</dl>
	{#if reading.levels}
		{#if sources.length > 1}
			<div class="px-1">
				<Select
					size="sm"
					class="max-w-full"
					items={sources}
					value={String(source)}
					onChange={(value) => onsource(Number(value))}
					aria-label={t('Trace the levels are read on')}
				/>
			</div>
		{/if}
		<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-1.5 px-1 font-mono text-3xs">
			{@render pair('y1', formatWithUnit(reading.levels[0], reading.unit, 4))}
			{@render pair('y2', formatWithUnit(reading.levels[1], reading.unit, 4))}
			{@render pair('Δy', formatWithUnit(reading.levels[1] - reading.levels[0], reading.unit, 4))}
		</dl>
	{/if}
	{#each reading.values as entry (entry.key)}
		{@const [first, second] = entry.at}
		<div class="px-1 font-mono text-3xs" data-trace>
			<span class="block truncate" style:color={entry.colour} title={entry.label}>{entry.label}</span>
			<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-1.5">
				{@render pair('t1', said(first, entry.unit))}
				{@render pair('t2', said(second, entry.unit))}
				{@render pair('Δ', said(first === null || second === null ? null : second - first, entry.unit))}
			</dl>
		</div>
	{/each}
</section>
