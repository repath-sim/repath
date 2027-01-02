<!--
	What a run is set to: what is worked out, over what, how warm, and with which
	values of the parts. A sheet on a phone; by its button where there is room.
-->
<script lang="ts">
	import { RotateCcw, StepForward } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { say, t, tn } from '$lib/i18n';
	import { Button, Popover, Select, UnitField } from '$lib/ui';
	import { definitionFor } from '$lib/schematic/model';
	import { LOGIC_FAMILIES } from '$lib/schematic/logic';
	import { app } from '$lib/state.svelte';
	import { formatValue, parseValue } from '$lib/units';
	import type { Analysis } from '$lib/format';
	import Overlays from './Overlays.svelte';
	import Speed from './Speed.svelte';

	/** `anchor` is the button it floats by; without one it is the content of a sheet. */
	let { anchor = null, close }: { anchor?: HTMLElement | null; close(): void } = $props();

	const analyses = $derived([
		{ value: 'transient', label: t('Transient') },
		{ value: 'frequency', label: t('Frequency') },
		{ value: 'noise', label: t('Noise') },
		{ value: 'dc', label: t('DC sweep') }
	]);

	/** The sources the sweep can turn, for the picker. */
	const sourceItems = $derived(app.dcSources.map((s) => ({ value: s.name, label: s.name })));
	const inputItems = $derived(app.noiseInputs.map((s) => ({ value: s.name, label: s.name })));
	const sweptUnit = $derived(app.dcSwept?.unit ?? 'V');

	/** Whether anything on the drawing has a digital pin to speak of. */
	const hasDigital = $derived(
		app.schematic.instances.some((instance) =>
			definitionFor(instance).pins.some((pin) => pin.domain === 'digital')
		)
	);
	const transient = $derived(app.analysis === 'transient');

	/** Hands a positive value in engineering notation on, and nothing else. */
	const positive = (set: (value: number) => void) => (text: string) => {
		const parsed = parseValue(text);
		if (parsed !== null && parsed > 0) set(parsed);
	};
	const any = (set: (value: number) => void) => (text: string) => {
		const parsed = parseValue(text);
		if (parsed !== null) set(parsed);
	};
	/** A run from here is to be looked at, and this is over it. */
	const then = (act: () => void) => () => {
		act();
		close();
	};
</script>

<!-- `wide` is a group of buttons, which on a phone has a line of its own under its name. -->
{#snippet row(label: string, control: Snippet, title?: string, wide = false)}
	<div
		class="flex min-h-7 shrink-0 items-center justify-between gap-3 narrow:min-h-[48px] {wide ? 'narrow:flex-col narrow:items-start narrow:gap-1.5 narrow:py-2' : ''}"
		{title}
	>
		<span class="text-muted">{label}</span>
		<span class="flex flex-wrap items-center justify-end gap-1.5 {wide ? 'narrow:justify-start' : ''}">{@render control()}</span>
	</div>
{/snippet}

{#snippet content()}
	{#snippet analysis()}
		<Select items={analyses} value={app.analysis} onChange={(value) => app.setAnalysis(value as Analysis)} aria-label={t('Analysis')} />
	{/snippet}
	{@render row(t('Analysis'), analysis)}

	{#if app.analysis === 'frequency' || app.analysis === 'noise'}
		{#snippet from()}
			<UnitField unit="Hz" value={formatValue(app.acStart, 3)} commit={positive((value) => (app.acStart = value))} aria-label={t('Sweep start frequency')} />
		{/snippet}
		{#snippet to()}
			<UnitField unit="Hz" value={formatValue(app.acStop, 3)} commit={positive((value) => (app.acStop = value))} aria-label={t('Sweep stop frequency')} />
		{/snippet}
		{@render row(t('From'), from)}
		{@render row(t('To'), to)}
		{#if app.analysis === 'noise' && app.noiseSource}
			<!-- Noise is measured at the plotted nets; this is where it is referred back to. -->
			{#snippet input()}
				{#if inputItems.length > 1}
					<Select items={inputItems} value={app.noiseSource!.name} onChange={(value) => (app.noiseInput = value)} aria-label={t('Input source')} />
				{:else}
					<span class="font-mono">{app.noiseSource!.name}</span>
				{/if}
			{/snippet}
			{@render row(t('Input source'), input, t('Source for input-referred noise'))}
		{/if}
	{:else if app.analysis === 'dc'}
		<!-- Only a choice when there is one. -->
		{#snippet source()}
			{#if sourceItems.length > 1}
				<Select items={sourceItems} value={app.dcSwept?.name ?? ''} onChange={(value) => (app.dcSource = value)} aria-label={t('Source to sweep')} />
			{:else}
				<span class="font-mono">{app.dcSwept?.name ?? t('no source')}</span>
			{/if}
		{/snippet}
		{#snippet from()}
			<UnitField unit={sweptUnit} value={formatValue(app.dcStart, 4)} commit={any((value) => (app.dcStart = value))} aria-label={t('Sweep start value')} />
		{/snippet}
		{#snippet to()}
			<UnitField unit={sweptUnit} value={formatValue(app.dcStop, 4)} commit={any((value) => (app.dcStop = value))} aria-label={t('Sweep stop value')} />
		{/snippet}
		{#snippet step()}
			<!-- How many points that is, or what is wrong with it, before Run is pressed. -->
			{#if 'error' in app.dcPlan}
				<span class="text-2xs text-danger" role="status">{say(app.dcPlan.error)}</span>
			{:else}
				<span class="font-mono text-2xs text-muted" title={t('Points in the sweep')}>
					{tn(app.dcPlan.values.length, '{count} pt', '{count} pts')}
				</span>
			{/if}
			<UnitField unit={sweptUnit} value={formatValue(app.dcStep, 4)} commit={any((value) => (app.dcStep = value))} aria-label={t('Sweep step')} />
		{/snippet}
		{@render row(t('Source to sweep'), source)}
		{@render row(t('From'), from)}
		{@render row(t('To'), to)}
		{@render row(t('Step'), step)}
	{:else}
		<!-- Not a length, which a run does not have: the width it is watched through, and what Single captures one of. -->
		{#snippet window()}
			<UnitField unit="s" value={formatValue(app.stopTime, 3)} commit={positive((value) => app.setStopTime(value))} aria-label={t('Timebase')} />
		{/snippet}
		{@render row(t('Window'), window, t('Simulated time across the screen'))}
	{/if}

	<!-- One for the drawing: every junction drop, every gain and every resistor moves with it. -->
	{#snippet temperature()}
		<UnitField
			unit="°C"
			value={String(app.temperature)}
			commit={(text) => {
				const parsed = Number(text);
				if (text.trim() !== '' && Number.isFinite(parsed)) app.setTemperature(parsed);
			}}
			aria-label={t('Circuit temperature')}
		/>
	{/snippet}
	{@render row(t('Temperature'), temperature)}

	<!-- Only where it means something: on an analog drawing the family decides nothing. -->
	{#if hasDigital}
		{#snippet family()}
			<Select items={LOGIC_FAMILIES} value={app.logicFamily} onChange={(value) => app.setLogicFamily(value)} aria-label={t('Logic family')} />
		{/snippet}
		{@render row(t('Logic family'), family, t('Logic voltage levels'))}
	{/if}

	{#snippet tolerance()}
		<Button
			active={app.sample === 0 && app.sweepCount === 0}
			aria-pressed={app.sample === 0 && app.sweepCount === 0}
			onclick={() => {
				app.setSample(0);
				app.setSweep(0);
			}}
			title={t('Use nominal part values')}
		>
			{t('Nominal')}
		</Button>
		<!-- One sample says little, so each press takes another. -->
		<Button
			active={app.sample > 0}
			aria-pressed={app.sample > 0}
			class="tabular-nums"
			onclick={() => app.setSample(app.sample + 1)}
			title={t('Use random part values within each tolerance')}
		>
			{app.sample > 0 ? t('Sample #{number}', { number: app.sample }) : t('One sample')}
		</Button>
		<Button
			active={app.sweepCount > 0}
			aria-pressed={app.sweepCount > 0}
			onclick={() => app.setSweep(app.sweepCount > 0 ? 0 : 25)}
			title={t('Run 25 samples and shade their spread')}
		>
			{t('25 samples')}
		</Button>
		<!-- Samples can miss the corner that a search goes to. -->
		<Button onclick={then(() => (app.worstCaseOpen = true))} title={t('Find the lowest and highest result within the part tolerances')}>
			{t('Worst case')}
		</Button>
	{/snippet}
	{@render row(t('Tolerance'), tolerance, undefined, true)}

	{#if transient}
		{#if !anchor}
			{#snippet speed()}<Speed />{/snippet}
			{#snippet drawn()}<Overlays />{/snippet}
			{@render row(t('Speed'), speed, undefined, true)}
			{@render row(t('On the drawing'), drawn, undefined, true)}
		{/if}
		<div class="mt-1 flex shrink-0 gap-1.5 *:flex-1">
			<Button onclick={then(() => app.single())} disabled={app.playing} title={t('Run one window, then stop')}>
				<StepForward /> {t('Single')}
			</Button>
			<!-- The way out that Stop is not: clock at zero, scope empty, switches back where they are drawn. -->
			<Button onclick={then(() => app.reset())} disabled={app.acquiring === null} title={t('Discard the run and go back to t = 0')}>
				<RotateCcw /> {t('Reset')}
			</Button>
		</div>
	{/if}
{/snippet}

{#if anchor}
	<Popover {anchor} {close} aria-label={t('Run setup')} class="flex w-88 flex-col gap-1 p-3">{@render content()}</Popover>
{:else}
	<div class="flex flex-col overflow-y-auto px-3 pt-[26px] pb-3 text-ui">{@render content()}</div>
{/if}
