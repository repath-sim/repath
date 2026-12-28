<script lang="ts">
	import { ChevronRight } from '@lucide/svelte';
	import type { Model } from '$lib/debugger/chips';
	import type { View } from '$lib/debugger/debugger.svelte';
	import { pinsOf } from '$lib/debugger/registers';
	import { t } from '$lib/i18n';
	import { Disclosure } from '$lib/ui';
	import { hint } from './styles';

	/** A stopped chip's pins, its working registers and where it is in its program. */
	let { view, model }: { view: View; model: Model } = $props();

	let open = $state(false);
	const hex = (value: number, digits: number) => value.toString(16).toUpperCase().padStart(digits, '0');
	/** The chip's pins, as their DDRx, PORTx and PINx have them. */
	const pins = $derived(
		pinsOf(model).map(({ name, address, bit }) => {
			const on = (register: number) => ((view.snapshot.data[register] >> bit) & 1) === 1;
			return { name, output: on(address + 1), high: on(address), pullUp: !on(address + 1) && on(address + 2) };
		})
	);
</script>

<Disclosure
	{open}
	onOpenChange={(next) => (open = next)}
	triggerClass="flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-2xs font-medium text-muted outline-none hover:text-fg focus-visible:focus-ring"
	panelClass="flex flex-col gap-1.5 pt-1.5"
>
	{#snippet trigger()}
		<ChevronRight class="size-3 {open ? 'rotate-90' : ''}" />{t('Pins and registers')}
	{/snippet}
	<ul class="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-px p-0 font-mono text-3xs" aria-label={t('Pins')}>
		{#each pins as pin (pin.name)}
			<li class="flex justify-between gap-1">
				<span class="text-fg">{pin.name}</span>
				<span class="text-muted">
					{pin.output ? t('output') : pin.pullUp ? t('pull-up') : t('input')}
					<strong class="font-semibold text-fg">{pin.high ? 'HIGH' : 'LOW'}</strong>
				</span>
			</li>
		{/each}
	</ul>
	<div class="grid grid-cols-4 gap-x-2 gap-y-px font-mono text-3xs" aria-label={t('Registers')} role="group">
		{#each Array.from({ length: 32 }, (_, n) => n) as n (n)}
			<span class="flex justify-between"><span class="text-muted">r{n}</span>{hex(view.snapshot.data[n], 2)}</span>
		{/each}
	</div>
	<p class="{hint} font-mono">
		PC {hex(view.snapshot.pc * 2, 4)} · SP {hex(view.snapshot.sp, 4)} · SREG
		{[...'ITHSVNZC'].map((flag, k) => ((view.snapshot.sreg >> (7 - k)) & 1 ? flag : '-')).join('')}
	</p>
</Disclosure>
