<script lang="ts">
	/** Each plotted net's noise over the band, and which parts make it. */
	import { t, tc } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';
	import { noiseShares, type NoiseKind } from '$lib/noise';

	/** Parts listed per net; the rest are a count. */
	const LISTED = 6;

	const kinds = $derived<Record<NoiseKind, string>>({
		thermal: tc('noise', 'thermal'),
		shot: tc('noise', 'shot'),
		flicker: tc('noise', 'flicker'),
		voltage: tc('noise', 'voltage'),
		current: tc('noise', 'current')
	});

	const rows = $derived.by(() => {
		const result = app.noiseResult;
		if (!result) return [];
		const found = result.traces.flatMap(({ net, run }) => {
			const probe = app.activeProbes.find((p) => p.analog === net);
			return probe ? [{ probe, run, shares: noiseShares(run) }] : [];
		});
		// The panel is short: the noisiest first, so a net a source holds comes last.
		return found.sort((a, b) => b.run.total - a.run.total);
	});

	/** A decimal for the small, and for what would otherwise round up to all of it. */
	const percent = (share: number) => {
		if (share < 0.001) return '<0.1%';
		const whole = share >= 0.1 && (share < 0.99 || share > 0.9995);
		return `${(share * 100).toFixed(whole ? 0 : 1)}%`;
	};
</script>

{#if rows.length > 0}
	<div class="noise">
		{#each rows as { probe, run, shares } (probe.key)}
			<div class="net">
				<span class="who" style:color={probe.colour}>{probe.label}</span>
				<dl>
					<dt title={t('Noise at the net over the whole band')}>{tc('noise', 'output')}</dt>
					<dd>{formatWithUnit(Math.sqrt(run.total), 'V', 3)} rms</dd>
					{#if run.inputTotal !== null && app.noiseResult?.input}
						<dt title={t('The same noise, referred to {source}', { source: app.noiseResult.input.name })}>
							{tc('noise', 'input')}
						</dt>
						<dd>{formatWithUnit(Math.sqrt(run.inputTotal), app.noiseResult.input.unit, 3)} rms</dd>
					{/if}
				</dl>
				<ul title={t('Share of the noise power at the net')}>
					{#each shares.slice(0, LISTED) as { part, kind, share } (`${part} ${kind}`)}
						<li>
							<span class="part">{part}</span>
							<span class="kind">{kinds[kind]}</span>
							<span>{percent(share)}</span>
						</li>
					{:else}
						<li class="kind">{t('No part makes noise here.')}</li>
					{/each}
				</ul>
				{#if shares.length > LISTED}
					<p>{t('+{count} more.', { count: shares.length - LISTED })}</p>
				{/if}
			</div>
		{/each}
	</div>
{/if}

<style>
	.noise {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		margin-top: 0.4rem;
		padding: 0.4rem 0.6rem 0;
		border-top: 1px solid var(--border);
		font-size: var(--text-3xs);
	}

	.who {
		font-family: var(--font-mono);
	}

	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.05rem 0.4rem;
		margin: 0.15rem 0 0.25rem;
	}

	dt {
		color: var(--label-dim);
	}

	dd {
		margin: 0;
		font-family: var(--font-mono);
		text-align: end;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		font-family: var(--font-mono);
	}

	li {
		display: flex;
		gap: 0.35rem;
	}

	.part {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.kind {
		flex: 1;
		color: var(--label-dim);
	}

	p {
		margin: 0;
		color: var(--label-dim);
	}
</style>
