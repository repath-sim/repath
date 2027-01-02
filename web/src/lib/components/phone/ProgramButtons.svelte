<!-- What a chip runs and what it says, each in a sheet of its own on a phone. -->
<script lang="ts">
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { mcuFacts } from '$lib/schematic/chips-mcu';
	import { chipOf, type Instance } from '$lib/schematic/model';

	let { instance, open, class: className = '' }: { instance: Instance; open(sheet: 'code' | 'serial'): void; class?: string } = $props();

	/** An ATtiny85 has no serial port. */
	const talks = $derived(mcuFacts(chipOf(instance.kind)).serial.length > 0);
</script>

<div class="flex gap-1.5">
	<Button size="touch" class={className} onclick={() => open('code')}>{t('Code')}</Button>
	{#if talks}<Button size="touch" class={className} onclick={() => open('serial')}>{t('Serial')}</Button>{/if}
</div>
