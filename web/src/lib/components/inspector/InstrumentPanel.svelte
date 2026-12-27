<script lang="ts">
	/** What the multimeter reads and the generator puts out, with what each does to the circuit. */
	import { t } from '$lib/i18n';
	import { METER_WINDOW } from '$lib/meter';
	import { unfoldBlocks } from '$lib/schematic/blocks';
	import {
		GENERATOR_KIND,
		METER_KIND,
		METER_SHUNT,
		drivesSweep,
		generatorEmf,
		generatorSettings,
		meterJack,
		meterMode
	} from '$lib/schematic/instruments';
	import type { Instance } from '$lib/schematic/model';
	import { pinKey } from '$lib/schematic/nets';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';
	import { hint, problem } from './styles';

	let { instance }: { instance: Instance } = $props();

	const meter = $derived(instance.kind === METER_KIND);
	const mode = $derived(meterMode(instance.params.mode));
	const ohms = $derived(mode === 'ohm' || mode === 'cont');
	const amps = $derived(mode === 'adc' || mode === 'aac');
	const reading = $derived.by(() => {
		if (!meter) return null;
		const shown = app.meterReadings.get(instance.name);
		return shown?.mode === mode ? shown : null;
	});
	const powered = $derived(ohms && app.compiled.meters.some((m) => m.id === instance.id && m.powered));
	/** Whether something else is on the net of a jack: a lead is in it. */
	const wired = (pin: string) => {
		const { netOfPin, nets } = app.compiled.connectivity;
		const net = netOfPin.get(pinKey(instance.id, pin));
		return net !== undefined && nets[net].pins.length > 1;
	};
	const shunted = $derived(meter && !amps && wired('A') && wired('COM'));
	const shunt = $derived(formatWithUnit(METER_SHUNT[meterJack(instance.params.input)], 'Ω'));

	const generator = $derived(instance.kind === GENERATOR_KIND ? generatorSettings(instance.params) : null);
	const limited = $derived(generator !== null && generatorEmf(generator).limited);
	/** The other sources of a frequency sweep, whose responses add to the generator's. */
	const alsoDriving = $derived(
		unfoldBlocks(app.schematic)
			.schematic.instances.filter((other) => other.id !== instance.id && drivesSweep(other))
			.map((other) => other.name)
	);
</script>

{#if meter}
	<div class="flex flex-col gap-1.5 rounded-md border border-border bg-canvas px-2 py-1.5">
		<p class="m-0 text-end font-mono text-xl text-fg" data-testid="meter-reading">
			{#if reading}
				{reading.text} <span class="text-ui">{reading.unit}</span>
			{:else}
				– – – –
			{/if}
		</p>
		{#if powered}
			<p class={problem}>{t('The circuit has power. The resistance reading is wrong. Remove the source, or lift one leg of the part.')}</p>
		{/if}
		{#if shunted}
			<p class={problem}>{t('A lead is in A. There are {ohms} from A to COM in all functions.', { ohms: shunt })}</p>
		{/if}
		<p class={hint}>
			{#if !app.result}
				{t('Run the circuit to read.')}
			{/if}
			{#if amps}
				{t('In series, on A and COM. Adds {ohms} to the circuit.', { ohms: shunt })}
			{:else if ohms}
				{t('Test source: 0.66 V through 600 Ω, on V and COM.')}
				{#if mode === 'cont'}{t('Beeps below 25 Ω.')}{/if}
			{:else}
				{t('On V and COM. Puts 10 MΩ across the circuit.')}
			{/if}
			{#if mode === 'vac' || mode === 'aac'}
				{t('True RMS. The mean is not included.')}
			{/if}
			{t('Averages up to {time} of circuit time.', { time: formatWithUnit(METER_WINDOW, 's') })}
		</p>
	</div>
{:else if generator}
	<div class="flex flex-col gap-1.5">
		{#if limited}
			<p class={problem}>{t('The output is limited to ±10 V.')}</p>
		{/if}
		<p class={hint}>
			{#if generator.load === '50'}
				{t('Levels are for a 50 Ω load. With no load, they are twice as large.')}
			{:else}
				{t('Levels are for a high-Z load. A 50 Ω load gets half.')}
			{/if}
		</p>
		{#if app.analysis === 'frequency'}
			<p class={hint}>
				{t('In a frequency sweep: 1 V AC behind 50 Ω. The level and the waveform have no effect.')}
				{#if alsoDriving.length > 0}
					{t('The sweep also has {names} as a source. The plot shows the sum.', { names: alsoDriving.join(', ') })}
				{/if}
			</p>
		{/if}
	</div>
{/if}
