<script lang="ts" module>
	import type { Model } from '$lib/debugger/chips';
	import { sketches } from '$lib/debugger/debugger.svelte';

	/** Whether a chip's panel shows its program as instructions. */
	export const isOpen = (id: string) => sketches.open.has(id) && sketches.bare(id) !== null;
	export const open = (id: string, model: Model, firmware: string) => sketches.showBare(id, model, firmware);
</script>

<script lang="ts">
	import { ArrowDownToDot, ArrowRightToLine, Pause, Play, RedoDot, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { vectorNames, writer } from '$lib/debugger/assembly';
	import type { View } from '$lib/debugger/debugger.svelte';
	import type { StepKind } from '$lib/debugger/program';
	import { t } from '$lib/i18n';
	import type { Instance } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import { Button, Pressable } from '$lib/ui';
	import { formatWithUnit } from '$lib/units';
	import DebugChip from './DebugChip.svelte';
	import DebugMemory from './DebugMemory.svelte';
	import { hint, sectionTitle } from './styles';

	/**
	 * A program without its source, as it runs: its instructions by address, with
	 * the ones to stop at, and where it is stopped what the chip holds.
	 */
	let { instance, model }: { instance: Instance; model: Model } = $props();

	const firmware = $derived(String(instance.params.firmware ?? ''));
	$effect.pre(() => {
		// Another program loaded into the chip is listed in this one's place.
		const next = firmware;
		untrack(() => sketches.showBare(instance.id, model, next));
	});

	const chip = $derived(sketches.chips.get(instance.id));
	const bare = $derived(chip && sketches.bare(instance.id));
	const running = $derived(app.playing);
	const now = $derived(sketches.view(instance.id));
	/** What was there before, dimmed, while a step runs: most take less than a blink. */
	let last = $state.raw<View | null>(null);
	let beforeData = $state.raw<ArrayLike<number> | null>(null);
	$effect.pre(() => {
		if (!now) {
			if (!app.acquiring) last = null;
			return;
		}
		untrack(() => {
			if (last && last !== now) beforeData = last.snapshot.data;
			last = now;
		});
	});
	const view = $derived(now ?? (app.acquiring ? last : null));

	/** The row the chip is at, and the list it is in: looking for it can change the list. */
	const shown = $derived.by(() => {
		if (!bare) return { row: -1, listing: { at: [], instructions: [] } };
		const row = view ? bare.at(view.snapshot.pc) : -1;
		return { row, listing: bare.listing };
	});
	const written = $derived(writer(model));
	const vectors = $derived(bare ? vectorNames(bare.chip, shown.listing) : new Map<number, string>());

	const hex = (value: number, digits: number) => value.toString(16).toUpperCase().padStart(digits, '0');
	/** An address in bytes, as the listings of the toolchain and the PC below give it. */
	const address = (word: number) => hex(word * 2, model === 'atmega2560' ? 5 : 4);
	const code = (row: number) => {
		const at = shown.listing.at[row];
		return Array.from({ length: shown.listing.instructions[row].words }, (_, k) => hex(bare!.words[at + k], 4)).join(' ');
	};

	// Only the rows in view are in the page: a program can have 100 000 of them.
	// A finger needs a taller row than a mouse, to stop at the one it is put on.
	const touch = new MediaQuery('pointer: coarse');
	const ROW = $derived(touch.current ? 32 : 18);
	const ROWS = $derived(touch.current ? 10 : 16);
	const SPARE = 8;
	let list: HTMLElement | undefined = $state();
	let scrolled = $state(0);
	const first = $derived(Math.max(0, Math.floor(scrolled / ROW) - SPARE));
	const rows = $derived(
		Array.from({ length: Math.max(0, Math.min(ROWS + 2 * SPARE, shown.listing.at.length - first)) }, (_, k) => first + k)
	);
	function reveal(row: number) {
		if (!list) return;
		const top = row * ROW;
		if (top < list.scrollTop || top + ROW > list.scrollTop + list.clientHeight) list.scrollTop = top - list.clientHeight / 3;
	}
	$effect(() => {
		if (shown.row >= 0) reveal(shown.row);
	});

	/** The instruction picked, to run to; by line. */
	let picked = $state(0);
	const toggle = (line: number) => sketches.toggle(instance.id, line);
	/** The row whose breakpoint button Tab stops at: one for them all, the arrows go between. */
	let focused = $state(0);
	function walk(event: KeyboardEvent) {
		const last = shown.listing.at.length - 1;
		const to = { ArrowDown: focused + 1, ArrowUp: focused - 1, PageDown: focused + ROWS, PageUp: focused - ROWS, Home: 0, End: last }[event.key];
		if (to === undefined) return;
		event.preventDefault();
		// The window's handler would move the selected chip with the same arrows.
		event.stopPropagation();
		focused = Math.min(last, Math.max(0, to));
		reveal(focused);
		requestAnimationFrame(() => list?.querySelector<HTMLElement>(`[data-row="${focused}"] button`)?.focus());
	}
	/** Tab has a button to stop at however far the list has been scrolled. */
	const tabbed = $derived(rows.includes(focused) ? focused : (rows[0] ?? 0));

	const steps: { kind: StepKind; icon: typeof RedoDot; label: () => string; title: () => string }[] = [
		{ kind: 'into', icon: ArrowDownToDot, label: () => t('Step'), title: () => t('Step: run one instruction (F11)') },
		{ kind: 'over', icon: RedoDot, label: () => t('Over'), title: () => t('Step over: run the function called (F10)') }
	];
	function goOn() {
		if (app.playing) sketches.pause(instance.id);
		else if (app.acquiring) app.togglePlay();
		else void app.run();
	}
	function keys(event: KeyboardEvent) {
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
		if (event.key === 'F8') goOn();
		else if (event.key === 'F10') sketches.go(instance.id, 'over');
		else if (event.key === 'F11') sketches.go(instance.id, 'into');
		else return;
		event.preventDefault();
		event.stopPropagation();
	}
</script>

<!-- The keys are for the buttons inside, which have the focus. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex flex-col gap-2" onkeydown={keys} data-debugger>
	<h3 class={sectionTitle}>{t('Debugger')}</h3>
	<div class="flex items-center gap-1">
		<Button size="sm" variant="primary" active={running} onclick={goOn} title={running ? t('Pause at the next instruction (F8)') : t('Go on (F8)')}>
			{#if running}
				<Pause class="fill-current" /> {t('Pause')}
			{:else}
				<Play class="fill-current" /> {app.acquiring ? t('Continue') : t('Run')}
			{/if}
		</Button>
		<Button size="sm" variant="ghost" class="ms-auto px-1.5" onclick={() => sketches.hide(instance.id)} title={t('Close the debugger')}>
			<X /> {t('Close')}
		</Button>
	</div>
	<div class="flex gap-1">
		<!-- Not disabled while a step runs, which would take the focus from the button pressed. -->
		{#each steps as { kind, icon: Icon, label, title } (kind)}
			<Button size="sm" class="flex-1" disabled={!app.acquiring} onclick={() => sketches.go(instance.id, kind)} title={title()}>
				<Icon /> {label()}
			</Button>
		{/each}
		<Button size="sm" class="flex-1" disabled={!app.acquiring || !picked} onclick={() => sketches.runTo(instance.id, picked)} title={t('Run to the instruction picked in the list')}>
			<ArrowRightToLine /> {t('To here')}
		</Button>
	</div>

	<p class={hint} role="status">
		{#if !app.acquiring}
			{t('Click an address to stop there.')}
		{:else if running}
			{t('Running')}
		{:else if view && shown.row >= 0}
			{t('At {address}, {time}', { address: `0x${address(view.snapshot.pc)}`, time: formatWithUnit(view.time, 's', 6) })}
		{:else if view}
			{t('Outside the program, at {time}', { time: formatWithUnit(view.time, 's', 6) })}
		{/if}
	</p>

	<!-- Not a table: a list of instructions, each with the button that stops at it. -->
	<div
		bind:this={list}
		class="listing overflow-auto rounded-control border border-border bg-canvas font-mono text-3xs"
		style:height={`${Math.min(ROWS, Math.max(1, shown.listing.at.length)) * ROW + 2}px`}
		onscroll={() => (scrolled = list?.scrollTop ?? 0)}
		role="group"
		aria-label={t('Instructions')}
	>
		<div class="relative w-max min-w-full" style:height={`${shown.listing.at.length * ROW}px`}>
			{#each rows as row (row)}
				{@const at = shown.listing.at[row]}
				{@const line = at + 1}
				{@const stops = chip?.breakpoints.includes(line) ?? false}
				{@const current = row === shown.row}
				{@const vector = vectors.get(at)}
				<div
					class="absolute inset-x-0 flex items-center whitespace-pre {current
						? 'bg-[color-mix(in_oklab,var(--color-accent)_20%,var(--color-canvas))]'
						: picked === line
							? 'bg-hover'
							: 'bg-canvas'} {running && current ? 'opacity-60' : ''}"
					style:top={`${row * ROW}px`}
					style:height={`${ROW}px`}
					data-row={row}
					aria-current={current && !running ? 'step' : undefined}
				>
					<Pressable
						class="sticky start-0 flex shrink-0 cursor-pointer items-center gap-1 self-stretch border-0 bg-inherit p-0 ps-1 pe-2 pointer-coarse:ps-2 pointer-coarse:pe-4 font-mono text-3xs text-muted outline-none hover:text-fg focus-visible:focus-ring"
						tabindex={row === tabbed ? 0 : -1}
						aria-pressed={stops}
						aria-label={t('Stop at {address}', { address: `0x${address(at)}` })}
						onclick={() => ((focused = row), toggle(line))}
						onkeydown={walk}
					>
						<span class="size-2 shrink-0 rounded-full {stops ? 'bg-danger' : ''}"></span>{address(at)}
					</Pressable>
					<!-- Picked with the mouse or a finger; the keyboard has the breakpoints. -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<div class="flex flex-1 cursor-pointer items-center self-stretch pe-2" onclick={() => (picked = line)} role="presentation">
						<span class="w-[10ch] shrink-0 text-muted">{code(row)}</span>
						<code class="font-[inherit] text-fg">{written(shown.listing.instructions[row])}</code>
						{#if vector}<span class="ps-2 text-muted">; {vector}</span>{/if}
					</div>
				</div>
			{/each}
		</div>
	</div>

	{#if chip && chip.breakpoints.length > 0}
		<div class="flex flex-col gap-1" data-stops>
			<h4 class="m-0 text-2xs font-medium text-muted">{t('Stops')}</h4>
			{#each chip.breakpoints as line (line)}
				<div class="flex items-center gap-2 font-mono text-3xs">
					<Pressable
						class="cursor-pointer border-0 bg-transparent p-0 font-mono text-3xs text-fg outline-none hover:underline focus-visible:focus-ring"
						onclick={() => bare && reveal(bare.at(line - 1))}
					>
						0x{address(line - 1)}
					</Pressable>
					<Button size="sm" variant="ghost" class="ms-auto shrink-0 px-1" onclick={() => toggle(line)} aria-label={t('Remove the stop at {address}', { address: `0x${address(line - 1)}` })}>
						<X />
					</Button>
				</div>
			{/each}
		</div>
	{/if}
	{#if chip && chip.breakpoints.length > 1}
		<Button size="sm" variant="ghost" class="self-start" onclick={() => sketches.clear(instance.id)}>
			{t('Clear all stops')}
		</Button>
	{/if}

	{#if view && chip}
		<div class="flex flex-col gap-2 transition-opacity {running ? 'opacity-50 delay-200' : ''}">
			<DebugChip {view} {model} />
			<DebugMemory id={instance.id} {view} before={beforeData} />
		</div>
	{/if}
</div>
