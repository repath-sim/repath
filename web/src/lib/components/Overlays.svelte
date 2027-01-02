<!-- What a run shows on the drawing itself. -->
<script lang="ts">
	import { Volume2, VolumeX } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { VOLTAGE_SCALE } from '$lib/schematic/animate';
	import { BUZZER_KIND } from '$lib/schematic/buzzer';
	import { app } from '$lib/state.svelte';

	/** Whether there is anything to hear: the sound switch is only here then. */
	const audible = $derived(app.schematic.instances.some((instance) => instance.kind === BUZZER_KIND));

	const layers = $derived([
		{ key: 'showVoltage', label: t('Voltage'), title: t('Colour wires by voltage') },
		{ key: 'showCurrent', label: t('Current'), title: t('Animate current in wires') },
		{
			key: 'showValues',
			label: t('Values'),
			title: t('Show net voltages and part currents')
		},
		{ key: 'showLight', label: t('Light'), title: t('Light LEDs by their current') }
	] as const);
</script>

<!--
	Off until clicked: a page may only start making sound after a click, and
	one that beeps the moment an example opens is one people close.
-->
{#if audible}
	<Button
		size="sm"
		class="h-6.5"
		active={app.soundOn}
		aria-pressed={app.soundOn}
		onclick={() => void app.setSound(!app.soundOn)}
		title={app.soundOn ? t('Mute buzzers') : t('Play buzzers')}
	>
		{#if app.soundOn}<Volume2 /> {t('Sound')}{:else}<VolumeX /> {t('Sound')}{/if}
	</Button>
{/if}
<div class="flex gap-1 narrow:flex-wrap" role="group" aria-label={t('Live overlay')}>
	{#each layers as layer (layer.key)}
		<Button
			size="sm"
			class="h-6.5"
			active={app[layer.key]}
			aria-pressed={app[layer.key]}
			onclick={() => (app[layer.key] = !app[layer.key])}
			title={layer.title}
		>
			{#if layer.key === 'showVoltage'}
				<span
					class="inline-block h-2 w-5 rounded-xs"
					style:background="linear-gradient(90deg, {VOLTAGE_SCALE.negative}, {VOLTAGE_SCALE.neutral}, {VOLTAGE_SCALE.positive})"
				></span>
			{:else if layer.key === 'showCurrent'}
				<span class="tracking-[-1px] text-(--overlay-amps)" aria-hidden="true">•••</span>
			{:else if layer.key === 'showValues'}
				<span class="font-mono text-3xs text-(--overlay-volts)" aria-hidden="true">5V</span>
			{:else}
				<span class="text-(--overlay-glow) [text-shadow:0_0_5px_var(--overlay-glow)]" aria-hidden="true">●</span>
			{/if}
			{layer.label}
		</Button>
	{/each}
</div>
