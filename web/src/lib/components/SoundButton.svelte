<!--
	Off until pressed: a page may only start making sound after a press, and one
	that beeps the moment an example opens is one people close. So it is on the
	drawing, for who sees a buzzer and hears nothing.
-->
<script lang="ts">
	import { Volume2, VolumeX } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { BUZZER_KIND } from '$lib/schematic/buzzer';
	import { app } from '$lib/state.svelte';

	let { class: className }: { class?: string } = $props();

	const audible = $derived(app.schematic.instances.some((instance) => instance.kind === BUZZER_KIND));
</script>

{#if audible}
	<Button
		size="sm"
		class={className}
		active={app.soundOn}
		aria-pressed={app.soundOn}
		aria-label={t('Sound')}
		onclick={() => void app.setSound(!app.soundOn)}
		title={app.soundOn ? t('Mute buzzers') : t('Play buzzers')}
	>
		{#if app.soundOn}<Volume2 />{:else}<VolumeX />{/if}
	</Button>
{/if}
