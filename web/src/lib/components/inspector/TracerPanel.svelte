<script lang="ts">
	import { untrack } from 'svelte';
	import { t, tr } from '$lib/i18n';
	import { curveLabels, curvePlot, textBox } from '$lib/curve-plot';
	import type { Instance } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import { TRACER_OHMS } from '$lib/tracer';
	import { formatWithUnit } from '$lib/units';
	import { hint, problem, sectionTitle } from './styles';

	/** The curves of a curve tracer: traced again for each change while they are looked at. */
	let { instance }: { instance: Instance } = $props();

	const PLOT = { x: 4, y: 12, w: 252, h: 150 };

	const traced = $derived(app.traces.get(instance.name)?.traced ?? null);
	const family = $derived(traced && 'curves' in traced ? traced : null);
	const plot = $derived(family && curvePlot(family, PLOT));
	/** What each curve's step is, in the unit B takes. */
	const unit = $derived(family?.device === 'npn' || family?.device === 'pnp' ? 'A' : 'V');
	const amps = $derived(plot ? formatWithUnit(plot.amps, 'A') : '');
	const volts = $derived(plot ? formatWithUnit(plot.volts, 'V') : '');
	const labels = $derived(
		plot && family && family.device !== 'diode'
			? curveLabels(plot.lines, family.curves.map((curve) => formatWithUnit(curve.step, unit)), [
					textBox(amps, PLOT.x, PLOT.y - 3),
					// Right-aligned: it starts a text's width before the corner.
					textBox(volts, PLOT.x + PLOT.w - textBox(volts, 0, 0).w, PLOT.y + PLOT.h + 11)
				])
			: []
	);

	let last = '';
	let lastNetlist: unknown = null;
	$effect(() => {
		const netlist = app.compiled.netlist;
		const settings = JSON.stringify(instance.params);
		// A run that stops or restarts takes the curves with it.
		const missing = !app.traces.has(instance.name);
		if (!missing && netlist === lastNetlist && settings === last) return;
		lastNetlist = netlist;
		last = settings;
		untrack(() => void app.traceCurves());
	});
</script>

<section class="flex flex-col gap-1.5">
	<h3 class={sectionTitle}>{t('Curves')}</h3>

	<svg viewBox="0 0 300 178" class="w-full rounded-md border border-border bg-canvas text-accent" role="img" aria-label={t('Curves')} data-testid="tracer-plot">
		{#each [0, 1, 2, 3, 4] as k (k)}
			<path class="text-border" d="M{PLOT.x + (k * PLOT.w) / 4} {PLOT.y} v{PLOT.h} M{PLOT.x} {PLOT.y + (k * PLOT.h) / 4} h{PLOT.w}" stroke="currentColor" stroke-width="0.6" fill="none" />
		{/each}
		{#if plot && family}
			{#each plot.lines as points, n (n)}
				<polyline points={points.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke="currentColor" stroke-width="1.4" />
			{/each}
			{#each labels as label, n (n)}
				<text x={label.x} y={label.y} class="fill-muted font-mono" font-size="9">{label.text}</text>
			{/each}
			<text x={PLOT.x} y={PLOT.y - 3} class="fill-muted font-mono" font-size="9">{amps}</text>
			<text x={PLOT.x + PLOT.w} y={PLOT.y + PLOT.h + 11} class="fill-muted font-mono" font-size="9" text-anchor="end">{volts}</text>
		{/if}
	</svg>

	{#if family?.gain}
		<p class="m-0 font-mono text-ui text-fg" data-testid="tracer-gain">
			{t('hFE {gain} at {current}, {volts}', {
				gain: family.gain.value.toFixed(0),
				current: formatWithUnit(family.gain.current, 'A', 3),
				volts: formatWithUnit(family.gain.at, 'V', 3)
			})}
		</p>
	{/if}
	{#if traced && 'refused' in traced}
		<p class={problem}>{tr(traced.refused)}</p>
	{/if}
	<p class={hint}>{t('C sweeps through {ohms}. A supply in the circuit stays on.', { ohms: formatWithUnit(TRACER_OHMS, 'Ω') })}</p>
</section>
