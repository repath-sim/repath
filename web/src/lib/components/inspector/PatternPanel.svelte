<script lang="ts">
	import { say, t } from '$lib/i18n';
	import type { Instance } from '$lib/schematic/model';
	import { DATA_LEGS, MOST_STEPS, formatSteps, parseSteps } from '$lib/schematic/families/patterns';
	import { app, LOCKED_NOTE } from '$lib/state.svelte';
	import { Button, Pressable, TextArea, TextInput } from '$lib/ui';
	import { fieldLabel, hint, problem, sectionTitle } from './styles';

	/** The pattern of a pattern generator, drawn a step at a time or typed as bytes. */
	let { instance }: { instance: Instance } = $props();

	/** As many steps as the panel holds with each still a target for a finger. */
	const PAGE = 8;

	const read = $derived(parseSteps(String(instance.params.pattern ?? '')));
	const steps = $derived(read.steps);
	const editable = $derived(app.editable(instance.id, 'pattern'));
	/** A run locks the pattern: dimmed as the fields below it are. */
	const dimmed = $derived(editable ? '' : 'opacity-50');
	const why = $derived(editable ? undefined : say(LOCKED_NOTE));
	let page = $state(0);
	const pages = $derived(Math.max(Math.ceil(steps.length / PAGE), 1));
	const at = $derived(Math.min(page, pages - 1) * PAGE);
	const shown = $derived(steps.slice(at, at + PAGE));

	const write = (next: readonly number[]) => app.setParam(instance.id, 'pattern', formatSteps(next));

	const toggle = (step: number, bit: number) => write(steps.map((byte, k) => (k === step ? byte ^ (1 << bit) : byte)));

	/** So many steps, the new ones all low. */
	function resize(count: number) {
		if (!Number.isInteger(count) || count < 1) return;
		write(Array.from({ length: Math.min(count, MOST_STEPS) }, (_, k) => steps[k] ?? 0));
	}

	const fill = (byte: (step: number) => number) => write(Array.from({ length: Math.max(steps.length, 1) }, (_, k) => byte(k)));
</script>

<section class="flex flex-col gap-1.5">
	<h3 class={sectionTitle}>{t('Pattern')}</h3>

	<div class="flex items-center justify-between gap-1">
		<Button size="sm" disabled={at === 0} onclick={() => (page = at / PAGE - 1)} aria-label={t('Previous steps')}>‹</Button>
		<span class="font-mono text-2xs text-muted">{at + 1}–{at + shown.length} / {steps.length}</span>
		<Button size="sm" disabled={at + PAGE >= steps.length} onclick={() => (page = at / PAGE + 1)} aria-label={t('Next steps')}>›</Button>
	</div>

	<div class="grid items-center gap-px {dimmed}" title={why} style="grid-template-columns: auto repeat({PAGE}, minmax(0, 1fr))" role="group" aria-label={t('Pattern')}>
		{#each DATA_LEGS as leg, bit (leg)}
			<!-- From the first column, so that a page with few steps still has a line to a row. -->
			<span class="col-start-1 pe-1 font-mono text-3xs text-muted">{leg}</span>
			{#each shown as byte, k (at + k)}
				{@const high = (byte >> bit) & 1}
				<Pressable
					class="h-6 cursor-pointer rounded-xs border border-border p-0 {high ? 'bg-accent' : 'bg-canvas'} disabled:cursor-default"
					aria-label={t('{line}, step {step}', { line: leg, step: at + k + 1 })}
					aria-pressed={high === 1}
					disabled={!editable}
					onclick={() => toggle(at + k, bit)}
				/>
			{/each}
		{/each}
		<span class="col-start-1"></span>
		{#each shown as byte, k (at + k)}
			<span class="text-center font-mono text-3xs text-muted">{byte.toString(16).padStart(2, '0').toUpperCase()}</span>
		{/each}
	</div>

	<label class="flex items-center gap-2 {dimmed}" title={why}>
		<span class="{fieldLabel} flex-1">{t('Steps')}</span>
		<TextInput
			type="number"
			min="1"
			max={MOST_STEPS}
			value={String(steps.length)}
			disabled={!editable}
			onchange={(e) => resize(e.currentTarget.valueAsNumber)}
			class="h-7 w-20 rounded-control border border-border bg-control px-2 font-mono text-ui text-fg field"
		/>
	</label>

	<div class="flex flex-wrap gap-1">
		<Button size="sm" disabled={!editable} onclick={() => fill((k) => k & 0xff)}>{t('Count')}</Button>
		<Button size="sm" disabled={!editable} onclick={() => fill((k) => 1 << (k % 8))}>{t('Walking one')}</Button>
		<Button size="sm" disabled={!editable} onclick={() => fill(() => 0)}>{t('Clear')}</Button>
	</div>

	<label class="flex flex-col gap-1 {dimmed}" title={why}>
		<span class={fieldLabel}>{t('Bytes in hex, one for each step. D0 is bit 0.')}</span>
		<TextArea
			rows={3}
			spellcheck="false"
			value={String(instance.params.pattern ?? '')}
			disabled={!editable}
			onchange={(e) => app.setParam(instance.id, 'pattern', e.currentTarget.value)}
			class="w-full resize-y rounded-control border border-border bg-canvas px-2 py-1.5 font-mono text-3xs leading-normal text-fg outline-none field"
		/>
	</label>
	{#if read.bad !== null}
		<p class={problem} role="alert">{t('“{text}” is not a byte in hex.', { text: read.bad })}</p>
	{/if}
	<p class={hint}>{t('Data changes as CLK falls. Read it as CLK rises.')}</p>
</section>
