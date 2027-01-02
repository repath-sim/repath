<script lang="ts">
	import { t, tc } from '$lib/i18n';
	import { overflowHint } from '$lib/ui/overflow';
	import { ArrowDown, ArrowUp, Minus, Plus, Search, X } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { Button, Menu, Pressable, TextInput } from '$lib/ui';
	import { netLabel } from '$lib/schematic/nets';
	import { search } from '$lib/search';
	import { app } from '$lib/state.svelte';
	import { currentHandle, currentLabel, probedPins } from '$lib/current';

	/**
	 * Which nets and currents the scope plots, and the knobs on each.
	 *
	 * Plotted signals first, each with its knobs; everything else is found by
	 * name underneath. The list used to be every net in the circuit with a box
	 * beside it, which is a list nobody reads past a few dozen — and a real
	 * circuit has hundreds.
	 */
	type Props = {
		/** Under the plot and as wide, on a phone: one row, and below it what was asked for. */
		slim: boolean;
		/** What can be done with the traces, for the menu: the scope's own. */
		tools: Snippet;
		/** The measurement rows, drawn by the scope that computes them. */
		measures?: Snippet;
		footer?: Snippet;
	};

	let { slim, tools, measures, footer }: Props = $props();

	interface Candidate {
		index: number;
		point: string;
		label: string;
		mixed: boolean;
		logic: boolean;
	}

	/** Every net worth plotting: named, and not ground. */
	const candidates = $derived.by((): Candidate[] => {
		const list: Candidate[] = [];
		for (const net of app.compiled.connectivity.nets) {
			const names = app.compiled.names.get(net.index);
			const signal = names?.analog ?? names?.digital;
			if (!signal || net.isGround) continue;
			const probe = app.activeProbes.find((p) => p.netIndex === net.index);
			list.push({
				index: net.index,
				point: net.points[0],
				label: probe?.label ?? netLabel(net, signal),
				mixed: !!(names?.analog && names?.digital),
				logic: !names?.analog && !!names?.digital
			});
		}
		return list;
	});

	const byIndex = $derived(new Map(candidates.map((c) => [c.index, c])));
	const probed = $derived(new Set(app.activeProbes.map((p) => p.netIndex)));
	const unplotted = $derived(candidates.filter((c) => !probed.has(c.index)));

	let query = $state('');
	/** Up to this many are listed without asking; past it, typing narrows them. */
	const SHOWN = 10;
	const found = $derived(
		search(unplotted, query, (c) => ({ label: c.label, keywords: c.logic ? ['logic'] : [] }))
	);
	const listed = $derived(query.trim() ? found.slice(0, 40) : found.slice(0, SHOWN));

	const chip =
		'rounded px-1 text-3xs font-medium leading-4 whitespace-nowrap';

	/** The traces up: the nets, then the currents. */
	const plotted = $derived([...app.activeProbes, ...app.currentProbes]);
	const currentKeys = $derived(new Set(app.currentProbes.map((p) => p.key)));

	/** On a phone: the signal whose knobs are out, and whether one is being added. */
	let picked = $state<string | null>(null);
	let adding = $state(false);
	const held = $derived(plotted.find((probe) => probe.key === picked));

	/** The leads whose current can be added, listed only for what is typed: a drawing has many. */
	const leads = $derived.by(() => {
		// None inside a block, which is not run.
		if (!query.trim() || app.depth > 0) return [];
		const all = app.schematic.instances.flatMap((instance) =>
			probedPins(instance, app.compiled).map((pin) => {
				const lead = { instance: instance.id, pin };
				return { lead, label: currentLabel([lead], app.schematic.instances) };
			})
		);
		return search(all, query, (c) => ({ label: c.label, keywords: [] }))
			.filter((c) => !currentKeys.has(currentHandle([c.lead])))
			.slice(0, SHOWN);
	});

	/**
	 * Parts whose current a DC sweep can plot by name and is not plotting yet:
	 * the whole of a two-terminal part, without picking a lead.
	 */
	const unplottedCurrents = $derived(
		app.analysis === 'dc'
			? app.dcCurrentCandidates.filter((part) => !app.dcCurrents.includes(part.name))
			: []
	);
</script>

{#snippet badge(c: Candidate)}
	{#if c.mixed}
		<span
			class="{chip} bg-[var(--badge-mixed)] text-[var(--badge-mixed-text)]"
			title={t('Net bridges the analog and digital domains')}>{tc('net', 'mixed')}</span
		>
	{:else if c.logic}
		<span class="{chip} bg-[var(--badge-logic)] text-[var(--badge-logic-text)]">{tc('net', 'logic')}</span>
	{/if}
{/snippet}

{#snippet knobs(probe: (typeof plotted)[number], size: string)}
	{#if probe.analog}
		<Button variant="ghost" size="icon" class={size} onclick={() => app.adjustGain(probe.key, -1)} title={t('Less gain')} aria-label={t('Less gain on {name}', { name: probe.label })}>
			<Minus />
		</Button>
		<span class="min-w-6 text-center font-mono text-3xs">×{app.channels[probe.key]?.gain ?? 1}</span>
		<Button variant="ghost" size="icon" class={size} onclick={() => app.adjustGain(probe.key, 1)} title={t('More gain')} aria-label={t('More gain on {name}', { name: probe.label })}>
			<Plus />
		</Button>
	{/if}
	<Button variant="ghost" size="icon" class={size} onclick={() => app.adjustOffset(probe.key, 1)} title={t('Move up')} aria-label={t('Move {name} up', { name: probe.label })}>
		<ArrowUp />
	</Button>
	<Button variant="ghost" size="icon" class={size} onclick={() => app.adjustOffset(probe.key, -1)} title={t('Move down')} aria-label={t('Move {name} down', { name: probe.label })}>
		<ArrowDown />
	</Button>
{/snippet}

{#snippet adder()}
	{#if app.schematic.instances.length > 0}
		<section class="mt-2 flex flex-col gap-1 border-t border-border px-1.5 pt-2">
			<label
				class="mx-1 flex h-6 items-center gap-1.5 rounded-control border border-border bg-control px-1.5 text-muted field"
			>
				<Search class="size-3 shrink-0" />
				<TextInput
					bind:value={query}
					placeholder={t('Add a signal…')}
					aria-label={t('Find a net to plot')}
					spellcheck="false"
					class="h-full min-w-0 flex-1 border-0 bg-transparent p-0 font-mono text-2xs text-fg outline-none"
					onkeydown={(e) => {
						if (e.key === 'Enter' && listed[0]) {
							app.toggleProbe(listed[0].point);
							query = '';
						} else if (e.key === 'Enter' && leads[0]) {
							app.toggleCurrentProbe([leads[0].lead]);
							query = '';
						} else if (e.key === 'Escape') query = '';
					}}
				/>
			</label>
			<ul class="m-0 flex list-none flex-col p-0">
				{#each listed as c (c.index)}
					<li>
						<Pressable
							type="button"
							class="flex w-full cursor-pointer items-center gap-1.5 rounded-md border-0 px-1 py-0.5 text-start hover:bg-hover hover:text-fg {app.hoverNet ===
							c.index
								? 'bg-hover text-fg ring-1 ring-accent/60'
								: 'bg-transparent text-strong'}"
							onpointerenter={() => (app.hoverNet = c.index)}
							onpointerleave={() => (app.hoverNet = null)}
							onclick={() => app.toggleProbe(c.point)}
							title={t('Plot {name}', { name: c.label })}
						>
							<Plus class="size-3 shrink-0 text-muted" />
							<span class="min-w-0 flex-1 truncate font-mono">{c.label}</span>
							{@render badge(c)}
						</Pressable>
					</li>
				{:else}
					{#if query.trim() && leads.length === 0}
						<li class="px-1 py-0.5 text-muted">{t('No match for “{query}”.', { query: query.trim() })}</li>
					{/if}
				{/each}
				{#each leads as c (currentHandle([c.lead]))}
					<li>
						<Pressable
							type="button"
							class="flex w-full cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-1 py-0.5 text-start text-strong hover:bg-hover hover:text-fg"
							onclick={() => app.toggleCurrentProbe([c.lead])}
							title={t('Plot {name}', { name: c.label })}
						>
							<Plus class="size-3 shrink-0 text-muted" />
							<span class="min-w-0 flex-1 truncate font-mono">{c.label}</span>
						</Pressable>
					</li>
				{/each}
			</ul>
			{#if found.length > listed.length}
				<p class="m-0 px-1 text-3xs text-muted">
					{t('+{count} more. Type to filter.', { count: found.length - listed.length })}
				</p>
			{/if}
		</section>
	{/if}
{/snippet}

{#snippet currents()}
	{#if app.analysis === 'dc'}
		<!--
			What each part carries, against the sweep: the other half of an I-V
			curve. Listed by part rather than searched, since a drawing has far
			fewer parts worth a current than it has nets.
		-->
		<section class="mt-2 flex flex-col gap-0.5 border-t border-border px-1.5 pt-2">
			<h3 class="m-0 px-1 pb-0.5 eyebrow">
				{t('Currents')}
			</h3>
			<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
				{#each app.plottedCurrents as current (current.name)}
					<li class="group flex items-center gap-1.5 rounded-md px-1 py-1 hover:bg-hover">
						<span class="size-2.5 shrink-0 rounded-sm" style:background={current.colour}></span>
						<span class="min-w-0 flex-1 truncate font-mono text-fg">{current.label}</span>
						<Pressable
							type="button"
							class="flex cursor-pointer border-0 bg-transparent p-0 text-muted opacity-60 group-hover:opacity-100 hover:text-fg"
							title={t('Stop plotting {name}', { name: current.label })}
							aria-label={t('Stop plotting {name}', { name: current.label })}
							onclick={() => app.toggleCurrent(current.name)}
						>
							<X class="size-3.5" />
						</Pressable>
					</li>
				{/each}
				{#each unplottedCurrents as part (part.id)}
					<li>
						<Pressable
							type="button"
							class="flex w-full cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-1 py-0.5 text-start text-strong hover:bg-hover hover:text-fg"
							onclick={() => app.toggleCurrent(part.name)}
							title={t('Plot {name}', { name: `I(${part.name})` })}
						>
							<Plus class="size-3 shrink-0 text-muted" />
							<span class="min-w-0 flex-1 truncate font-mono">I({part.name})</span>
						</Pressable>
					</li>
				{:else}
					{#if app.plottedCurrents.length === 0}
						<li class="px-1 py-0.5 text-muted">{t('No parts.')}</li>
					{/if}
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#if slim}
<aside class="sheet flex min-h-0 flex-col overflow-y-auto border-t border-border bg-panel text-2xs">
	<div use:overflowHint class="scroll-row flex shrink-0 items-center gap-1.5 px-2 py-1 *:shrink-0">
		<Menu label={t('Measure')} size="touch">{@render tools()}</Menu>
		{#each plotted as probe (probe.key)}
			<Button
				size="touch"
				class="font-mono text-2xs"
				active={picked === probe.key}
				aria-expanded={picked === probe.key}
				onclick={() => (picked = picked === probe.key ? null : probe.key)}
			>
				<span class="size-2.5 rounded-sm" style:background={probe.colour}></span>
				<span class="max-w-36 truncate">{probe.label}</span>
			</Button>
		{/each}
		<Button size="touch" class="text-2xs" active={adding} aria-expanded={adding} onclick={() => (adding = !adding)}><Plus />{t('Signal')}</Button>
	</div>
	{#if held}
		{@const gone = app.isPlacedProbe(held.key) ? t('Delete probe {name}', { name: held.label }) : t('Stop plotting {name}', { name: held.label })}
		<div class="flex shrink-0 items-center px-2 pb-1">
			{@render knobs(held, 'size-[44px]')}
			<Button variant="ghost" class="h-[44px]" onclick={() => app.resetChannel(held.key)} title={t('Reset to automatic')}>{t('Auto')}</Button>
			<Button variant="ghost" class="ms-auto size-[44px] text-danger" onclick={() => app.unplot(held.key)} title={gone} aria-label={gone}><X /></Button>
		</div>
	{/if}
	{#if adding}{@render adder()}{/if}
	{@render currents()}
	{@render measures?.()}
</aside>
{:else}
<aside class="flex h-full min-h-0 flex-col overflow-y-auto border-s border-border bg-panel text-3xs">
	<header class="flex shrink-0 items-center gap-1 px-2.5 pt-2 pb-1">
		<h3 class="m-0 me-auto eyebrow">{t('Signals')}</h3>
		<Menu label={t('Measure')} size="sm">{@render tools()}</Menu>
	</header>

	<!--
		Pointing at a name lights that net up on the schematic: a label can only
		say so much in the width of a sidebar, and the drawing says the rest. And
		back the other way: pointing at a wire lights its name here.
	-->
	<ul class="m-0 flex list-none flex-col gap-0.5 px-1.5 py-0">
		{#each plotted as probe (probe.key)}
			{@const current = currentKeys.has(probe.key)}
			{@const c = current ? undefined : byIndex.get(probe.netIndex)}
			{@const knob = app.channels[probe.key] ?? { gain: 1, offset: 0 }}
			{@const turned = (probe.analog && knob.gain !== 1) || knob.offset !== 0}
			<li
				class="group rounded-md px-1 py-1 hover:bg-hover {app.hoverNet === probe.netIndex
					? 'bg-hover ring-1 ring-accent/60'
					: ''}"
				onpointerenter={() => (app.hoverNet = probe.netIndex)}
				onpointerleave={() => (app.hoverNet = null)}
			>
				<div class="flex items-center gap-1.5">
					<span class="size-2.5 shrink-0 rounded-sm" style:background={probe.colour}></span>
					<span class="min-w-0 flex-1 truncate font-mono text-fg" title={probe.label}>{probe.label}</span>
					{#if c}{@render badge(c)}{/if}
					{#if c || current}
						{@const placed = app.isPlacedProbe(probe.key)}
						{@const what = placed ? t('Delete probe {name}', { name: probe.label }) : t('Stop plotting {name}', { name: probe.label })}
						<Pressable
							type="button"
							class="flex cursor-pointer border-0 bg-transparent p-0 text-muted opacity-60 group-hover:opacity-100 hover:text-fg"
							title={what}
							aria-label={what}
							onclick={() => app.unplot(probe.key)}
						>
							<X class="size-3.5" />
						</Pressable>
					{/if}
				</div>
				<!--
					The knobs. Automatic is the right default — nobody wants to set up a
					scope before seeing anything — but a scope you cannot turn is a
					picture of a scope. Gain only where there is an amplitude: a logic
					lane is two levels, and a knob that moves nothing on screen teaches
					you that the panel lies.
				-->
				<!-- Out of the way until wanted, unless they are turned: then they say so. -->
				<div
					class="mt-0.5 items-center gap-0.5 ps-4 text-muted group-focus-within:flex group-hover:flex [@media(pointer:coarse)]:flex {turned
						? 'flex'
						: 'hidden'}"
				>
					{@render knobs(probe, 'size-5')}
					{#if turned}
						<Pressable
							type="button"
							class="ms-auto cursor-pointer border-0 bg-transparent p-0 font-mono text-3xs text-accent hover:underline"
							onclick={() => app.resetChannel(probe.key)}
							title={t('Reset to automatic')}>{tc('scale', 'auto')}</Pressable
						>
					{/if}
				</div>
			</li>
		{:else}
			<li class="px-1 py-1 text-muted">{t('Nothing plotted.')}</li>
		{/each}
	</ul>

	{@render adder()}

	{@render currents()}
	{@render measures?.()}
	<div class="mt-auto">{@render footer?.()}</div>
</aside>
{/if}
