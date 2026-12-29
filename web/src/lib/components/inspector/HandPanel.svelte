<script lang="ts">
	import { RotateCcw, RotateCw } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { ENCODER_DETENTS, ENCODER_KIND, JOYSTICK_KIND, KEYPAD_KEYS, KEYPAD_KIND, MOTION_KIND, motionOut } from '$lib/schematic/hands';
	import { IR_REMOTE_KIND, REMOTE_KEYS } from '$lib/schematic/infrared';
	import type { Instance } from '$lib/schematic/model';
	import { grasp, type Grasp } from '$lib/schematic/tools/grasp';
	import { app } from '$lib/state.svelte';
	import { Pressable } from '$lib/ui';
	import { formatWithUnit } from '$lib/units';
	import { hint, sectionTitle } from './styles';

	/**
	 * The controls of a module that a hand works, large enough for a finger: the
	 * same ones as on the part, and worked the same way.
	 */
	let { instance }: { instance: Instance } = $props();

	const ready = $derived(app.operating);
	const state = $derived.by(() => {
		void app.playbackTime;
		return app.handAt(instance, app.playbackTime);
	});
	/** When a motion sensor's output falls, while it is high. */
	const until = $derived.by(() => {
		if (instance.kind !== MOTION_KIND || !state.down.has('motion')) return null;
		return motionOut(instance, app.workedOn(instance.id)).find(({ from, to }) => from <= app.playbackTime && app.playbackTime < to)?.to ?? null;
	});
	const at = (key: 'x' | 'y') => Number(instance.params[key] ?? 0.5);

	/** A button that is held: by a pointer, or by Space or Enter while it has the focus. */
	function held(control: string) {
		const down = () => app.pressButton(instance.id, control);
		const up = () => app.releaseButton();
		return {
			onpointerdown: (event: PointerEvent) => {
				if (event.button !== 0) return;
				(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
				down();
			},
			onpointerup: up,
			onpointercancel: up,
			onkeydown: (event: KeyboardEvent) => {
				if (event.key !== ' ' && event.key !== 'Enter') return;
				event.preventDefault();
				event.stopPropagation();
				if (!event.repeat) down();
			},
			onkeyup: (event: KeyboardEvent) => {
				if (event.key === ' ' || event.key === 'Enter') up();
			},
			oncontextmenu: (event: Event) => event.preventDefault()
		};
	}

	let stick: Grasp | null = null;
	const point = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });

	/** The key a keyboard holds down on a keypad. */
	let typed: string | null = null;
	const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
	function keyDown(event: KeyboardEvent) {
		if (instance.kind !== KEYPAD_KIND || !ready || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
		const key = event.key.toUpperCase();
		if (!KEYPAD_KEYS.includes(key)) return;
		// Before the canvas has it: there a digit is a view and a letter a command.
		event.preventDefault();
		event.stopPropagation();
		if (event.repeat || typed) return;
		typed = event.code;
		app.pressButton(instance.id, key);
	}
	function keyUp(event: KeyboardEvent) {
		if (typed !== event.code) return;
		typed = null;
		app.releaseButton();
	}
	$effect(() => () => {
		stick?.cancel();
		if (typed) app.releaseButton();
	});

	const button =
		'flex h-9 touch-none items-center justify-center gap-1.5 rounded-md border border-border bg-raised px-3 font-mono text-xs text-fg select-none outline-none focus-visible:focus-ring enabled:cursor-pointer enabled:hover:border-accent disabled:opacity-50 data-down:border-accent data-down:bg-accent/30';
</script>

<svelte:window onkeydowncapture={keyDown} onkeyupcapture={keyUp} onblur={() => typed && ((typed = null), app.releaseButton())} />

<section class="flex flex-col gap-1.5" data-hand={instance.kind}>
	<h3 class={sectionTitle}>{t('Controls')}</h3>
	{#if instance.kind === KEYPAD_KIND}
		<div class="grid max-w-52 grid-cols-4 gap-1" dir="ltr">
			{#each KEYPAD_KEYS as key (key)}
				<Pressable class="{button} px-0" disabled={!ready} data-down={state.down.has(key) ? '' : undefined} {...held(key)}>{key}</Pressable>
			{/each}
		</div>
	{:else if instance.kind === IR_REMOTE_KIND}
		<div class="grid max-w-44 grid-cols-3 gap-1" dir="ltr">
			{#each REMOTE_KEYS as [key, print] (key)}
				<Pressable class="{button} px-0" disabled={!ready} aria-label={key} data-down={state.down.has(key) ? '' : undefined} {...held(key)}>{print}</Pressable>
			{/each}
		</div>
	{:else if instance.kind === JOYSTICK_KIND}
		<div class="flex items-center gap-3" dir="ltr">
			<div
				class="relative size-24 shrink-0 touch-none rounded-full border border-border bg-canvas {ready ? 'cursor-grab' : 'opacity-50'}"
				role="presentation"
				onpointerdown={(event) => {
					if (event.button !== 0) return;
					event.currentTarget.setPointerCapture(event.pointerId);
					stick = grasp(instance, 'stick', point(event));
				}}
				onpointermove={(event) => stick?.move(point(event))}
				onpointerup={() => {
					stick?.drop();
					stick = null;
				}}
				onpointercancel={() => {
					stick?.cancel();
					stick = null;
				}}
			>
				<span
					class="pointer-events-none absolute size-9 -translate-1/2 rounded-full border border-accent {state.down.has('sw') ? 'bg-accent' : 'bg-accent/30'}"
					style:left="{20 + 60 * at('x')}%"
					style:top="{20 + 60 * at('y')}%"
				></span>
			</div>
			<Pressable class={button} disabled={!ready} data-down={state.down.has('sw') ? '' : undefined} {...held('sw')}>{t('Press')}</Pressable>
		</div>
	{:else if instance.kind === ENCODER_KIND}
		<div class="flex gap-1" dir="ltr">
			<Pressable class={button} disabled={!ready} aria-label={t('Anticlockwise')} title={t('Anticlockwise')} onclick={() => app.work(instance.id, 'ccw')}><RotateCcw class="size-4" /></Pressable>
			<Pressable class={button} disabled={!ready} aria-label={t('Clockwise')} title={t('Clockwise')} onclick={() => app.work(instance.id, 'cw')}><RotateCw class="size-4" /></Pressable>
			<Pressable class={button} disabled={!ready} data-down={state.down.has('sw') ? '' : undefined} {...held('sw')}>{t('Press')}</Pressable>
		</div>
		{#if app.capture}<p class={hint}>{t('Detents: {count}. A turn is {turn}.', { count: state.detent, turn: ENCODER_DETENTS })}</p>{/if}
	{:else}
		<Pressable class="{button} self-start" disabled={!ready} data-down={until !== null ? '' : undefined} onclick={() => app.work(instance.id, 'motion')}>{t('Motion')}</Pressable>
		{#if app.capture}
			<p class={hint}>{until === null ? t('OUT is low.') : t('OUT is high until {time}.', { time: formatWithUnit(until, 's', 3) })}</p>
		{/if}
	{/if}
	{#if !ready}<p class={hint}>{t('Works during a run.')}</p>{/if}
</section>
