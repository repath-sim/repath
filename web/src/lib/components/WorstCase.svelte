<script lang="ts">
	/** How low and how high a result goes within the tolerances of the parts, and which values take it there. */
	import { untrack } from 'svelte';
	import { Button, Dialog, UnitField } from '$lib/ui';
	import { say, sentences, t, tc, tn } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
	import { tolerancedParts } from '$lib/schematic/netlist';
	import { failureReason } from '$lib/schematic/culprits';
	import { formatValue, formatWithUnit, parseValue } from '$lib/units';
	import { pinKey } from '$lib/schematic/nets';
	import { knobsOf, searchWorstCase, spreadNetlist, valueAtTolerance, type Knob, type Range, type Search } from '$lib/worst-case';
	import { readResult, RESULTS, stepFor, type ResultKind, type Signal } from '$lib/worst-case-run';

	interface Found {
		/** What was searched: a change to any of it makes the figures stale. */
		of: string;
		unit: string;
		knobs: Knob[];
		search: Search;
		range: Range | null;
	}

	const names = $derived<Record<ResultKind, string>>({
		average: t('Average'),
		peak_to_peak: t('Peak to peak'),
		max: t('Maximum'),
		min: t('Minimum'),
		rms: t('RMS'),
		frequency: t('Frequency'),
		upper_cutoff: t('Upper cut-off'),
		lower_cutoff: t('Lower cut-off'),
		gain: t('Gain'),
		noise: t('Noise (RMS)')
	});

	const kinds = $derived<readonly ResultKind[]>(app.analysis === 'dc' ? [] : RESULTS[app.analysis]);

	const signals = $derived.by((): Array<Signal & { label: string }> => {
		const nets = app.activeProbes.filter((p) => p.analog && p.analog !== 'gnd');
		if (app.analysis === 'noise') return nets;
		// A sweep reads a current only where it has a tap for it.
		const currents = app.currentProbes.filter(
			(p) => app.analysis === 'transient' || app.acTaps.some((tap) => tap.key === p.key)
		);
		return [...nets, ...currents.map(({ key, label, terms }) => ({ key, label, terms }))];
	});

	/** The nets a source holds: no tolerance moves those, so they are not what is asked first. */
	const held = $derived(
		new Set(
			app.schematic.instances
				.filter((i) => i.kind === 'vsource' || i.kind === 'supply' || i.kind === 'battery')
				.flatMap((i) =>
					['plus', 'v'].map((pin) => app.compiled.connectivity.netOfPin.get(pinKey(i.id, pin)))
				)
		)
	);

	let chosenSignal = $state('');
	let chosenKind = $state<ResultKind>('average');
	let at = $state(1000);
	const signal = $derived(
		signals.find((s) => s.key === chosenSignal) ??
			signals.find((s) => app.activeProbes.some((p) => p.key === s.key && !held.has(p.netIndex))) ??
			signals[0]
	);
	const kind = $derived(kinds.includes(chosenKind) ? chosenKind : kinds[0]);

	let busy = $state(false);
	let runs = $state(0);
	let found = $state.raw<Found | null>(null);
	let cancelled = false;

	const parts = $derived(app.worstCaseOpen ? tolerancedParts(app.schematic) : []);
	const marked = $derived(app.worstCaseOpen ? app.compileMarked() : null);
	const subject = $derived(
		JSON.stringify([marked?.netlist, parts, app.analysis, signal?.key, kind, at, app.stopTime, app.acStart, app.acStop, app.noiseSource?.name])
	);
	const current = $derived(found?.of === subject ? found : null);

	$effect(() => {
		if (!app.worstCaseOpen) untrack(() => (cancelled = true));
		// A circuit whose nets are not on the scope gets the ones the run would plot.
		else if (untrack(() => app.probes.length) === 0) untrack(() => app.autoProbe());
	});

	async function find(): Promise<void> {
		const compiled = marked;
		if (!compiled?.netlist || !signal || !kind) return;
		const netlist = compiled.netlist;
		const of = subject;
		const knobs = knobsOf(parts);
		const setting = {
			kind,
			signal,
			at,
			stop: app.stopTime,
			step: stepFor(app.schematic.instances, app.stopTime),
			band: [app.acStart, app.acStop] as [number, number],
			input: app.noiseSource?.name,
			taps: app.acTaps
		};
		busy = true;
		cancelled = false;
		runs = 0;
		found = null;
		let painted = performance.now();
		try {
			const search = await searchWorstCase(
				knobs.length,
				[{ low: 0, high: 0 }],
				async (where) => {
					// The engine holds the thread: let the page draw now and then.
					if (performance.now() - painted > 50) {
						await new Promise((resolve) => setTimeout(resolve, 0));
						painted = performance.now();
					}
					runs++;
					try {
						return [await readResult(spreadNetlist(netlist, knobs, where), setting, () => cancelled)];
					} catch (cause) {
						throw new Error(failureReason(cause, compiled, app.schematic));
					}
				},
				() => cancelled
			);
			const unit =
				kind === 'gain' ? 'dB' : kind === 'frequency' || kind.endsWith('cutoff') ? 'Hz' : signal.terms ? 'A' : 'V';
			found = { of, unit, knobs, search, range: search.ranges[0] };
		} finally {
			busy = false;
		}
	}

	const ran = ({ runs, failed }: Search) =>
		tn(runs, '{ran} of {count} run gave a result.', '{ran} of {count} runs gave a result.', { ran: runs - failed });

	const figure = (value: number, unit: string) => (unit === 'dB' ? `${value.toFixed(3)} dB` : formatWithUnit(value, unit));
	const UNITS = { resistance: 'Ω', capacitance: 'F', inductance: 'H' } as const;
	const offset = (percent: number) => `${percent > 0 ? '+' : ''}${Number(percent.toFixed(2))}%`;

	const rows = $derived.by(() => {
		const range = current?.range;
		if (!range) return [];
		return current.knobs
			.flatMap((knob, k) =>
				knob.map((part) => ({
					part,
					effect: range.effects[k],
					ends: [range.min.at[k], range.max.at[k]].map((where) => ({
						value: formatWithUnit(valueAtTolerance(part, where), UNITS[part.quantity]),
						offset: offset(where * part.percent)
					}))
				}))
			)
			.sort((a, b) => b.effect.share - a.effect.share);
	});
	const unsure = $derived(rows.some(({ effect }) => effect.turns || effect.depends));
</script>

<Dialog
	bind:open={app.worstCaseOpen}
	title={t('Worst case')}
	class="top-[8vh] left-1/2 max-h-[84vh] w-[min(36rem,calc(100vw-1rem))] -translate-x-1/2"
>
	<h2 class="border-b border-border px-3 py-2 text-ui font-medium">{t('Worst case')}</h2>
	<div class="flex min-h-0 flex-col gap-3 overflow-y-auto p-3 text-2xs">
		{#if app.analysis === 'dc'}
			<p class="text-muted">{t('Not available for a DC sweep.')}</p>
		{:else if app.depth > 0}
			<p class="text-muted">
				{t('Leave the block to run the circuit. A block inside has no voltages: all copies share it.')}
			</p>
		{:else if marked && !marked.netlist}
			<p class="text-muted">{sentences(marked.errors)}</p>
		{:else if parts.length === 0}
			<p class="text-muted">{t('No part has a tolerance.')}</p>
		{:else if !signal}
			<p class="text-muted">{t('Nothing to measure. Put a probe on a net.')}</p>
		{:else}
			<!-- Buttons, not menus: a menu opened from a dialog is shut out of it. -->
			<div class="flex flex-wrap gap-1" role="group" aria-label={t('Signal')}>
				{#each signals as s (s.key)}
					{@const chosen = s.key === signal.key}
					<Button size="sm" class="font-mono" active={chosen} aria-pressed={chosen} onclick={() => (chosenSignal = s.key)}>
						{s.label}
					</Button>
				{/each}
			</div>
			<div class="flex flex-wrap gap-1" role="group" aria-label={t('Result')}>
				{#each kinds as value (value)}
					<Button size="sm" active={value === kind} aria-pressed={value === kind} onclick={() => (chosenKind = value)}>
						{names[value]}
					</Button>
				{/each}
			</div>
			<div class="flex flex-wrap items-center gap-2">
				{#if kind === 'gain'}
					<UnitField
						prefix={tc('time', 'at')}
						unit="Hz"
						value={formatValue(at, 3)}
						commit={(text) => {
							const parsed = parseValue(text);
							if (parsed !== null && parsed > 0) at = parsed;
						}}
						aria-label={t('Frequency of the gain')}
					/>
				{/if}
				{#if busy}
					<Button onclick={() => (cancelled = true)}>{t('Stop')}</Button>
					<span class="text-muted tabular-nums">{tn(runs, '{count} run', '{count} runs')}</span>
				{:else}
					<Button active onclick={find}>{tc('button', 'find')}</Button>
				{/if}
			</div>
		{/if}

		{#if current?.range}
			{@const range = current.range}
			<dl class="grid grid-cols-3 gap-2 text-center" data-worst-case>
				<div>
					<dt class="text-muted">{t('Lowest')}</dt>
					<dd class="m-0 font-mono text-ui">{figure(range.min.value, current.unit)}</dd>
				</div>
				<div>
					<dt class="text-muted">{t('Nominal')}</dt>
					<dd class="m-0 font-mono text-ui">{figure(range.nominal[0], current.unit)}</dd>
				</div>
				<div>
					<dt class="text-muted">{t('Highest')}</dt>
					<dd class="m-0 font-mono text-ui">{figure(range.max.value, current.unit)}</dd>
				</div>
			</dl>
			<table class="w-full border-collapse">
				<thead class="text-muted">
					<tr class="border-b border-border">
						<th class="py-1 text-start font-normal">{t('Part')}</th>
						<th class="py-1 text-end font-normal">{t('Share')}</th>
						<th class="py-1 text-end font-normal">{t('For lowest')}</th>
						<th class="py-1 text-end font-normal">{t('For highest')}</th>
					</tr>
				</thead>
				<tbody class="font-mono">
					{#each rows as { part, effect, ends } (part.name)}
						<tr>
							<td class="py-0.5">
								{part.name}{effect.turns || effect.depends ? ' *' : ''}
								{#if part.set}<span class="text-muted">{t('set {number}', { number: part.set.split(/[ .]/).at(-1)! })}</span>{/if}
							</td>
							<td class="py-0.5 text-end tabular-nums">{Math.round(effect.share * 100)}%</td>
							{#each ends as end, i (i)}
								<td class="py-0.5 text-end">{end.value} <span class="text-muted">{end.offset}</span></td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
			{#if unsure}
				<p>{t('* The result does not go one way with this part. The true range can be wider.')}</p>
			{/if}
			{#if range.missing}
				<p>{ran(current.search)} {t('The worst case can be one of the others.')} {say(current.search.reason)}</p>
			{/if}
		{:else if current?.search.stopped}
			<p class="text-muted">{t('Stopped before the end.')}</p>
		{:else if current && current.search.failed > 0 && current.search.runs > 1}
			<p>{ran(current.search)} {say(current.search.reason)}</p>
		{:else if current}
			<p>{say(current.search.reason) || t('The result has no value at nominal values.')}</p>
		{/if}

		{#if app.analysis === 'transient' && parts.length > 0}
			<p class="text-muted">
				{t('Measured from the start of the run over {time}.', { time: formatWithUnit(app.stopTime, 's') })}
			</p>
		{/if}

		{#if current}
			<p class="text-muted">
				{tn(current.search.runs, '{count} run', '{count} runs')}. {t('Only R, C, L and potentiometer tolerances change.')}
			</p>
		{/if}
	</div>
</Dialog>
