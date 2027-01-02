<script lang="ts">
	import { RotateCcw } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { app } from '$lib/state.svelte';

	/** `big` is the one in the phone bar, for a thumb. */
	let { big = false }: { big?: boolean } = $props();

	/*
		One button for the whole thing. Running is a state you are in or out of,
		and having to hunt for a different control to leave it is what made a
		stopped sweep sit there looking like a live one.

		Stopped, it carries on, as Space does; starting again from zero is then
		the button beside it.
	*/
	const stopping = $derived(app.playing && !app.running);

	function press() {
		if (stopping) app.stop();
		else if (app.stopped) app.togglePlay();
		else void app.run();
	}
</script>

{#snippet restart()}
	<Button
		size="sm"
		class={big ? 'h-[48px] w-[44px] rounded-xl px-0 sideways:h-[44px] sideways:w-auto [&_svg]:size-5' : 'h-6.5'}
		onclick={() => app.run()}
		title={t('Run from the start')}
		aria-label={t('Restart')}
	>
		<RotateCcw />{#if !big}{t('Restart')}{/if}
	</Button>
{/snippet}

<!-- The thumb finds the same button in the same place, so what comes and goes is on its other side. -->
{#if big && app.stopped}{@render restart()}{/if}
<Button
	variant="primary"
	active={stopping}
	size="sm"
	class={big ? 'h-[48px] min-w-[96px] rounded-xl px-3 text-base max-[380px]:min-w-[80px] max-[380px]:px-2 sideways:min-w-0 sideways:gap-1 sideways:px-0 sideways:text-ui [&_svg]:size-4 sideways:[&_svg]:size-3' : 'h-6.5 min-w-[4.6rem]'}
	pending={app.running}
	onclick={press}
	title={app.playing
		? t('Stop and hold the screen (Space)')
		: app.stopped
			? t('Continue (Space)')
			: app.depth > 0
				? t('Leave the block to run the circuit')
				: t('Run from the start (Space)')}
>
	<!-- With Restart beside it, the word alone: a phone has no room for both. -->
	<svg viewBox="0 0 12 12" aria-hidden="true" class="fill-current {big && app.stopped ? 'max-[430px]:hidden sideways:hidden' : ''}">
		{#if app.running}
			<circle
				cx="6"
				cy="6"
				r="4.2"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-dasharray="6 20"
				stroke-linecap="round"
			/>
		{:else if app.playing}
			<rect x="2.5" y="2.5" width="7" height="7" />
		{:else}
			<path d="M3.5 2l6 4-6 4z" />
		{/if}
	</svg>
	{app.running ? t('Starting…') : app.playing ? t('Stop') : app.stopped ? t('Continue') : t('Run')}
</Button>
{#if !big && app.stopped}{@render restart()}{/if}
