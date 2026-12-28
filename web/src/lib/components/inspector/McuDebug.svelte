<script lang="ts" module>
	import { type Compiled, sketches } from '$lib/debugger/debugger.svelte';

	/** Whether a chip's panel shows the debugger and not the editor. */
	export const isOpen = (id: string) => sketches.open.has(id);
	export const open = (id: string, compiled: Compiled) => sketches.show(id, compiled);
	export const close = (id: string) => sketches.hide(id);
</script>

<script lang="ts">
	import { ArrowDownToDot, ArrowUpFromDot, ChevronRight, CircleDot, Pause, Pencil, Play, RedoDot, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import type { View } from '$lib/debugger/debugger.svelte';
	import { ExpressionError, parse } from '$lib/debugger/expression';
	import type { StepKind } from '$lib/debugger/program';
	import { pins as boardPins } from '$lib/debugger/registers';
	import type { Snapshot } from '$lib/debugger/unwind';
	import type { State, Variable } from '$lib/debugger/values';
	import { t, tr } from '$lib/i18n';
	import type { Instance } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import { Button, Disclosure, Pressable, TextInput } from '$lib/ui';
	import { formatWithUnit } from '$lib/units';
	import DebugMemory from './DebugMemory.svelte';
	import { fieldBox, fieldInput, hint, problem } from './styles';

	/**
	 * A sketch as it runs: its lines, with the ones to stop at, and where it is stopped
	 * what its variables hold. The text is the one compiled, which is what the program
	 * does whatever has been typed since.
	 */
	let { instance, edited, onedit }: { instance: Instance; edited: boolean; onedit: () => void } = $props();

	const chip = $derived(sketches.chips.get(instance.id));
	const lines = $derived(chip?.program.source.lines ?? []);
	const running = $derived(app.playing);
	const now = $derived(sketches.view(instance.id));
	/** What was there before, dimmed, while a step runs: most take less than a blink. */
	let last = $state.raw<View | null>(null);
	/** The text each variable had at the stop before, to mark the ones that are new. */
	let before = $state.raw<ReadonlyMap<string, string>>(new Map());
	let beforeData = $state.raw<ArrayLike<number> | null>(null);
	$effect.pre(() => {
		if (!now) {
			if (!app.acquiring) last = null;
			return;
		}
		untrack(() => {
			if (last && last !== now) [before, beforeData] = [texts(last), last.snapshot.data];
			last = now;
			picked = Math.max(0, now.frames.findIndex((f) => f.line > 0));
		});
	});
	const view = $derived(now ?? (app.acquiring ? last : null));
	let picked = $state(0);
	const frame = $derived(view?.frames[picked]);
	const locals = $derived(view && chip && frame ? chip.values.locals(view.snapshot, view.frames, frame) : []);

	const texts = (view: View) =>
		new Map([
			...view.globals.map((v) => [`::${v.name}`, v.text] as const),
			...(chip && view.frames[0] ? chip.values.locals(view.snapshot, view.frames, view.frames[0]) : []).map(
				(v) => [`${view.frames[0].name}::${v.name}`, v.text] as const
			),
			...sketches
				.watching(instance.id, view, view.frames[picked])
				.flatMap((w) => ('variable' in w ? [[`watch::${w.text}`, w.variable.text] as const] : []))
		]);
	const isNew = (scope: string, variable: Variable) => {
		const was = before.get(`${scope}::${variable.name}`);
		return was !== undefined && was !== variable.text && variable.state === 'value';
	};

	const steps: { kind: StepKind; icon: typeof RedoDot; label: () => string; title: () => string }[] = [
		{ kind: 'over', icon: RedoDot, label: () => t('Over'), title: () => t('Step over: go to the next line (F10)') },
		{ kind: 'into', icon: ArrowDownToDot, label: () => t('Into'), title: () => t('Step into: enter the function called (F11)') },
		{ kind: 'out', icon: ArrowUpFromDot, label: () => t('Out'), title: () => t('Step out: go back to the caller (Shift+F11)') }
	];

	function goOn() {
		if (app.playing) sketches.pause(instance.id);
		else if (app.acquiring) app.togglePlay();
		else void app.run();
	}
	/** The keys of the browsers' own debuggers, while the focus is in this one. */
	function keys(event: KeyboardEvent) {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.key === 'F8') goOn();
		else if (event.key === 'F10') sketches.go(instance.id, 'over');
		else if (event.key === 'F11') sketches.go(instance.id, event.shiftKey ? 'out' : 'into');
		else return;
		event.preventDefault();
		event.stopPropagation();
	}

	/** The line whose breakpoint button Tab stops at: one for them all, the arrows go between. */
	let focused = $state(1);
	let refused = $state(0);
	let list: HTMLElement | undefined = $state();
	function toggle(line: number) {
		focused = line;
		refused = sketches.toggle(instance.id, line) ? 0 : line;
	}
	function walk(event: KeyboardEvent) {
		const to = { ArrowDown: focused + 1, ArrowUp: focused - 1, Home: 1, End: lines.length }[event.key];
		if (to === undefined) return;
		event.preventDefault();
		// The window's handler would move the selected chip with the same arrows.
		event.stopPropagation();
		focused = Math.min(lines.length, Math.max(1, to));
		list?.querySelector<HTMLElement>(`[data-line="${focused}"] button`)?.focus();
	}

	// The current line in view, by scrolling the list alone and not the panel around it.
	$effect(() => {
		const line = frame?.line;
		const row = line ? list?.querySelector<HTMLElement>(`[data-line="${line}"]`) : null;
		if (!row || !list) return;
		const top = row.offsetTop - list.offsetTop;
		if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
			list.scrollTop = top - list.clientHeight / 3;
		}
	});

	/** Why there is no value, in a few words, and in a sentence. */
	function without(state: State): [word: string, why: string] {
		switch (state) {
			case 'gone':
				return [t('optimised away'), t('The compiler removed this variable from the program.')];
			case 'away':
				return [t('not kept here'), t('The program does not keep the value at this line.')];
			case 'unset':
				return [t('no value yet'), t('The line that sets it has not run.')];
			case 'behind':
				return [t('not in memory yet'), t('The compiler moved the write. The memory does not have the correct value at this line.')];
			default:
				return [t('cannot be read'), t('The debugger cannot read this type of value.')];
		}
	}

	let unfolded = $state<string[]>([]);
	const fold = (key: string) => (unfolded = unfolded.includes(key) ? unfolded.filter((k) => k !== key) : [...unfolded, key]);

	let chipOpen = $state(false);
	const hex = (value: number, digits: number) => value.toString(16).toUpperCase().padStart(digits, '0');
	/** The board's pins, as their DDRx, PORTx and PINx have them. */
	const pins = ({ data }: Snapshot) =>
		boardPins(sketches.mega(instance.id)).map(({ name, address, bit }) => {
			const on = (register: number) => ((data[register] >> bit) & 1) === 1;
			return { name, output: on(address + 1), high: on(address), pullUp: !on(address + 1) && on(address + 2) };
		});

	// -- Conditions and watches -----------------------------------------------

	/** Why an expression typed cannot be read, or null. */
	function unreadable(text: string): string | null {
		try {
			if (text.trim()) parse(text);
			return null;
		} catch (cause) {
			if (cause instanceof ExpressionError) return cause.said;
			throw cause;
		}
	}
	/** By line. */
	let misread = $state<Record<number, string | null>>({});
	function setOption(line: number, change: { condition?: string; from?: string }) {
		const option = chip?.options.get(line) ?? { condition: '', from: 1 };
		const condition = change.condition ?? option.condition;
		const from = change.from === undefined ? option.from : Math.max(1, Math.trunc(Number(change.from)) || 1);
		misread[line] = unreadable(condition);
		// One that cannot be read is not kept: the breakpoint goes on as it was.
		if (!misread[line]) sketches.setOption(instance.id, line, { condition, from });
	}

	const watching = $derived(sketches.watching(instance.id, view, frame));
	let typed = $state('');
	let refusedWatch = $state<string | null>(null);
	function addWatch(event: SubmitEvent) {
		event.preventDefault();
		refusedWatch = unreadable(typed);
		if (refusedWatch) return;
		sketches.watch(instance.id, typed);
		typed = '';
	}
	const stopOn = (text: string, stop: boolean) => (refusedWatch = sketches.stopOn(instance.id, text, stop));
</script>

{#snippet value(variable: Variable, key: string, depth: number, fresh: boolean)}
	{@const parts = variable.state === 'value' && variable.parts.length > 0}
	{@const wide = unfolded.includes(key)}
	<div
		class="flex items-baseline gap-2 px-1.5 py-px font-mono text-3xs odd:bg-canvas/60"
		style:padding-inline-start={`${depth * 0.75 + 0.375}rem`}
	>
		{#if parts}
			<Pressable
				class="-ms-1 flex shrink-0 cursor-pointer items-center gap-0.5 border-0 bg-transparent p-0 text-fg outline-none focus-visible:focus-ring"
				aria-expanded={wide}
				onclick={() => fold(key)}
				title={variable.type}
			>
				<ChevronRight class="size-3 {wide ? 'rotate-90' : ''}" />{variable.name}
			</Pressable>
		{:else}
			<span class="shrink-0 text-fg" title={variable.type || undefined}>{variable.name}</span>
		{/if}
		{#if variable.state === 'value'}
			<span class="min-w-0 flex-1 text-end break-words {fresh ? 'font-semibold text-accent' : 'text-fg'}">{variable.text}</span>
		{:else}
			{@const [word, why] = without(variable.state)}
			<span class="min-w-0 flex-1 text-end font-sans text-muted italic" title={why}>{word}</span>
		{/if}
	</div>
	{#if parts && wide}
		{#each variable.parts as part (part.name)}
			{@render value(part, `${key}.${part.name}`, depth + 1, false)}
		{/each}
	{/if}
{/snippet}

{#snippet variables(title: string, scope: string, all: Variable[])}
	<div class="flex flex-col gap-1">
		<h4 class="m-0 text-2xs font-medium text-muted">{title}</h4>
		<div class="overflow-hidden rounded-control border border-border">
			{#each all as variable (variable.name)}
				{@render value(variable, `${scope}::${variable.name}`, 0, isNew(scope, variable))}
			{/each}
		</div>
	</div>
{/snippet}

<!-- The keys are for the buttons inside, which have the focus. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex flex-col gap-2" onkeydown={keys} data-debugger>
	<div class="flex items-center gap-1">
		<Button size="sm" variant="primary" active={running} onclick={goOn} title={running ? t('Pause at the next instruction (F8)') : t('Go on (F8)')}>
			{#if running}
				<Pause class="fill-current" /> {t('Pause')}
			{:else}
				<Play class="fill-current" /> {app.acquiring ? t('Continue') : t('Run')}
			{/if}
		</Button>
		<Button size="sm" variant="ghost" class="ms-auto px-1.5" onclick={onedit} title={t('Close the debugger and edit the sketch')}>
			<Pencil /> {t('Edit')}
		</Button>
	</div>
	<div class="flex gap-1">
		<!-- Not disabled while a step runs, which would take the focus from the button pressed. -->
		{#each steps as { kind, icon: Icon, label, title } (kind)}
			<Button size="sm" class="flex-1" disabled={!app.acquiring} onclick={() => sketches.go(instance.id, kind)} title={title()}>
				<Icon /> {label()}
			</Button>
		{/each}
	</div>

	<p class={hint} role="status">
		{#if !app.acquiring}
			{t('Click a line number to stop there.')}
		{:else if running}
			{t('Running')}
		{:else if frame?.line}
			{t('Line {line}, at {time}', { line: frame.line, time: formatWithUnit(view?.time ?? 0, 's', 6) })}
		{:else if view}
			{t('In the Arduino core, at {time}', { time: formatWithUnit(view.time, 's', 6) })}
		{/if}
	</p>
	{#if edited}
		<p class={hint}>{t('This is the compiled sketch. The text changed since: compile it to debug the new one.')}</p>
	{/if}

	<!-- Not a table: a list of lines, each with the button that stops at it. -->
	<div
		bind:this={list}
		class="max-h-[18lh] min-h-[8lh] overflow-auto rounded-control border border-border bg-canvas py-1 font-mono text-3xs leading-normal"
		role="group"
		aria-label={t('Compiled sketch')}
	>
		<div class="w-max min-w-full">
			{#each lines as text, k (k)}
				{@const line = k + 1}
				{@const stops = chip?.breakpoints.includes(line) ?? false}
				{@const current = view !== null && frame?.line === line}
				<div
					class="flex {current ? 'bg-accent/20' : ''} {running && current ? 'opacity-60' : ''}"
					data-line={line}
					aria-current={current && !running ? 'step' : undefined}
				>
					<Pressable
						class="sticky start-0 flex shrink-0 cursor-pointer items-center justify-between border-0 bg-canvas p-0 ps-1 pe-1.5 font-mono text-3xs leading-normal text-muted outline-none hover:text-fg focus-visible:focus-ring"
						style="width: calc({String(lines.length).length}ch + 1.35rem)"
						tabindex={line === focused ? 0 : -1}
						aria-pressed={stops}
						aria-label={t('Stop at line {line}', { line })}
						onclick={() => toggle(line)}
						onkeydown={walk}
					>
						<span class="size-2 shrink-0 rounded-full {stops ? 'bg-danger' : ''}"></span>{line}
					</Pressable>
					<code class="pe-2 font-[inherit] whitespace-pre text-fg [tab-size:2]">{text || ' '}</code>
				</div>
			{/each}
		</div>
	</div>
	{#if refused}
		<p class={hint} role="alert">{t('Line {line} has no code to stop at.', { line: refused })}</p>
	{/if}
	{#if view?.snapshot.changed_by != null && view.stopped && !running}
		<p class={hint} role="status">
			{view.changedOn ? t('A watched value changed on line {line}.', { line: view.changedOn }) : t('A watched value changed.')}
		</p>
	{/if}
	{#if sketches.failed?.id === instance.id}
		<p class={problem} role="alert">{t('Line {line}: {why}', { line: sketches.failed.line, why: tr(sketches.failed.said) })}</p>
	{/if}
	{#if sketches.slow?.id === instance.id}
		<p class={hint} role="status">{t('Line {line} runs often: its check makes the run slow.', { line: sketches.slow.line })}</p>
	{/if}
	{#if chip && chip.breakpoints.length > 0}
		<div class="flex flex-col gap-1" data-stops>
			<h4 class="m-0 text-2xs font-medium text-muted">{t('Stops')}</h4>
			{#each chip.breakpoints as line (line)}
				{@const option = chip.options.get(line)}
				<div class="flex items-center gap-1">
					<span class="w-8 shrink-0 text-end font-mono text-3xs text-muted">{line}</span>
					<label class={[fieldBox, 'min-w-0 flex-1']}>
						<TextInput
							class={fieldInput}
							value={option?.condition ?? ''}
							onchange={(e: Event) => setOption(line, { condition: (e.target as HTMLInputElement).value })}
							placeholder={t('Condition')}
							aria-label={t('Condition of line {line}', { line })}
							spellcheck="false"
							autocomplete="off"
							autocapitalize="off"
						/>
					</label>
					<div class="w-12 shrink-0" title={t('Stop from this hit on')}>
						<label class={fieldBox}>
							<TextInput
								class="{fieldInput} w-full"
								value={String(option?.from ?? 1)}
								onchange={(e: Event) => setOption(line, { from: (e.target as HTMLInputElement).value })}
								inputmode="numeric"
								aria-label={t('Hit count of line {line}', { line })}
							/>
						</label>
					</div>
					<span class="w-9 shrink-0 font-mono text-3xs text-muted" title={t('Hits in this run')}>×{sketches.hits(instance.id, line)}</span>
					<Button size="sm" variant="ghost" class="shrink-0 px-1" onclick={() => sketches.toggle(instance.id, line)} aria-label={t('Remove breakpoint at line {line}', { line })}>
						<X />
					</Button>
				</div>
				{#if misread[line]}
					<p class={problem} role="alert">{tr(misread[line])}</p>
				{/if}
			{/each}
		</div>
	{/if}
	{#if chip && chip.breakpoints.length > 1}
		<Button size="sm" variant="ghost" class="self-start" onclick={() => sketches.clear(instance.id)}>
			{t('Clear all stops')}
		</Button>
	{/if}

	<div class="flex flex-col gap-1" data-watches>
		<h4 class="m-0 text-2xs font-medium text-muted">{t('Watches')}</h4>
		{#each watching as watch (watch.text)}
			<div class="flex items-start gap-1" data-watch={watch.text}>
				<div class="min-w-0 flex-1 overflow-hidden rounded-control border border-border {running ? 'opacity-50' : ''}">
					{#if 'variable' in watch}
						{@render value(watch.variable, `watch::${watch.text}`, 0, isNew('watch', watch.variable))}
					{:else}
						<div class="flex items-baseline gap-2 px-1.5 py-px font-mono text-3xs">
							<span class="shrink-0 text-fg">{watch.text}</span>
							<span class="min-w-0 flex-1 text-end font-sans text-muted italic">{tr(watch.said)}</span>
						</div>
					{/if}
				</div>
				<Button size="sm" variant="ghost" class="shrink-0 px-1 {watch.stop ? 'text-danger' : ''}" aria-pressed={watch.stop} onclick={() => stopOn(watch.text, !watch.stop)} aria-label={t('Stop when {name} changes', { name: watch.text })} title={t('Stop when {name} changes', { name: watch.text })}>
					<CircleDot />
				</Button>
				<Button size="sm" variant="ghost" class="shrink-0 px-1" onclick={() => sketches.unwatch(instance.id, watch.text)} aria-label={t('Remove the watch {name}', { name: watch.text })}>
					<X />
				</Button>
			</div>
		{/each}
		<form class="flex gap-1" onsubmit={addWatch}>
			<label class={[fieldBox, 'min-w-0']}>
				<TextInput class={fieldInput} bind:value={typed} placeholder={t('Variable, register or pin')} aria-label={t('Add a watch')} spellcheck="false" autocomplete="off" autocapitalize="off" />
			</label>
			<Button size="sm" type="submit" disabled={!typed.trim()}>{t('Add')}</Button>
		</form>
		{#if refusedWatch}
			<p class={problem} role="alert">{tr(refusedWatch)}</p>
		{/if}
	</div>

	{#if view && chip}
		<div class="flex flex-col gap-2 transition-opacity {running ? 'opacity-50 delay-200' : ''}">
			{#if view.frames.length > 1}
				<div class="flex flex-col gap-1">
					<h4 class="m-0 text-2xs font-medium text-muted">{t('Calls')}</h4>
					<ol class="m-0 list-none overflow-hidden rounded-control border border-border p-0">
						{#each view.frames as call, k (k)}
							<li>
								<Pressable
									class="flex w-full items-baseline justify-between gap-2 border-0 px-1.5 py-0.5 text-start font-mono text-3xs outline-none focus-visible:focus-ring {k === picked ? 'bg-accent/15 text-fg' : 'bg-transparent text-fg'} {call.line ? 'cursor-pointer hover:bg-hover' : 'text-muted'}"
									aria-pressed={k === picked}
									disabled={!call.line}
									onclick={() => (picked = k)}
								>
									<span class="break-all">{call.name}</span>
									<span class="shrink-0 text-muted">{call.line ? t('line {line}', { line: call.line }) : t('library')}</span>
								</Pressable>
							</li>
						{/each}
					</ol>
				</div>
			{/if}
			{#if frame && locals.length > 0}
				{@render variables(t('In {name}', { name: frame.name }), frame.name, locals)}
			{/if}
			{#if view.globals.length > 0}
				{@render variables(t('Global variables'), '', view.globals)}
			{/if}
			<Disclosure
				open={chipOpen}
				onOpenChange={(open) => (chipOpen = open)}
				triggerClass="flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-2xs font-medium text-muted outline-none hover:text-fg focus-visible:focus-ring"
				panelClass="flex flex-col gap-1.5 pt-1.5"
			>
				{#snippet trigger()}
					<ChevronRight class="size-3 {chipOpen ? 'rotate-90' : ''}" />{t('Pins and registers')}
				{/snippet}
				<ul class="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-px p-0 font-mono text-3xs" aria-label={t('Pins')}>
					{#each pins(view.snapshot) as pin (pin.name)}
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
			<DebugMemory id={instance.id} {view} before={beforeData} />
		</div>
	{/if}
</div>
