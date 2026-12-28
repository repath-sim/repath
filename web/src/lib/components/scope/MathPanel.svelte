<script lang="ts">
	/** The math channels: which two traces each takes, what it does, and its knobs. */
	import { t } from '$lib/i18n';
	import { ArrowDown, ArrowUp, Minus, Plus, X } from '@lucide/svelte';
	import { Button, Select } from '$lib/ui';
	import { MATH_OPS, MATH_SIGNS, mathKey, mathUnit, type MathOp } from '$lib/math-channels';
	import { app } from '$lib/state.svelte';

	type Props = {
		/** The traces on the screen, math channels among them. */
		traces: Array<{ key: string; label: string; unit: string; colour: string }>;
	};

	let { traces }: Props = $props();

	const signals = $derived(traces.filter((trace) => !trace.key.startsWith('math:')));
	const sources = $derived(signals.map((trace) => ({ value: trace.key, label: trace.label })));
	const ops = MATH_OPS.map((op) => ({ value: op, label: MATH_SIGNS[op] }));
</script>

<section class="mt-2 flex flex-col gap-1.5 border-t border-border px-1.5 pt-2" aria-label={t('Math')}>
	<h3 class="m-0 px-1 eyebrow">{t('Math')}</h3>
	{#each app.math as channel, index (index)}
		{@const key = mathKey(channel)}
		{@const trace = traces.find((other) => other.key === key)}
		{@const a = signals.find((other) => other.key === channel.a)}
		{@const b = signals.find((other) => other.key === channel.b)}
		{@const knob = app.channels[key] ?? { gain: 1, offset: 0 }}
		<div class="flex flex-col gap-1 px-1" data-math={index + 1}>
			<div class="flex items-center gap-1.5">
				<span class="size-2.5 shrink-0 rounded-sm" style:background={trace?.colour ?? 'transparent'}></span>
				<span class="min-w-0 flex-1 truncate font-mono text-fg" title={trace?.label}>M{index + 1}</span>
				<Button
					variant="ghost"
					size="icon"
					class="size-5"
					onclick={() => app.removeMath(index)}
					title={t('Delete M{n}', { n: index + 1 })}
					aria-label={t('Delete M{n}', { n: index + 1 })}
				>
					<X />
				</Button>
			</div>
			<Select
				size="sm"
				class="max-w-full"
				items={sources}
				value={channel.a}
				onChange={(value) => app.setMath(index, { a: value })}
				aria-label={t('First trace of M{n}', { n: index + 1 })}
			/>
			<div class="flex min-w-0 items-center gap-1">
				<Select
					size="sm"
					items={ops}
					value={channel.op}
					onChange={(value) => app.setMath(index, { op: value as MathOp })}
					aria-label={t('Operation of M{n}', { n: index + 1 })}
				/>
				<Select
					size="sm"
					class="min-w-0 flex-1"
					items={sources}
					value={channel.b}
					onChange={(value) => app.setMath(index, { b: value })}
					aria-label={t('Second trace of M{n}', { n: index + 1 })}
				/>
			</div>
			{#if !a || !b}
				<p class="m-0 text-muted" role="status">{t('A source is not plotted.')}</p>
			{:else if !mathUnit(a.unit, channel.op, b.unit)}
				<p class="m-0 text-muted" role="status">{t('These units do not combine.')}</p>
			{:else}
				<div class="flex items-center gap-0.5 text-muted">
					<Button variant="ghost" size="icon" class="size-5" onclick={() => app.adjustGain(key, -1)} title={t('Less gain')} aria-label={t('Less gain on {name}', { name: `M${index + 1}` })}>
						<Minus />
					</Button>
					<span class="min-w-6 text-center font-mono text-3xs">×{knob.gain}</span>
					<Button variant="ghost" size="icon" class="size-5" onclick={() => app.adjustGain(key, 1)} title={t('More gain')} aria-label={t('More gain on {name}', { name: `M${index + 1}` })}>
						<Plus />
					</Button>
					<Button variant="ghost" size="icon" class="size-5" onclick={() => app.adjustOffset(key, 1)} title={t('Move up')} aria-label={t('Move {name} up', { name: `M${index + 1}` })}>
						<ArrowUp />
					</Button>
					<Button variant="ghost" size="icon" class="size-5" onclick={() => app.adjustOffset(key, -1)} title={t('Move down')} aria-label={t('Move {name} down', { name: `M${index + 1}` })}>
						<ArrowDown />
					</Button>
				</div>
			{/if}
		</div>
	{/each}
</section>
