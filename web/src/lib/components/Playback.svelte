<script lang="ts">
	import { t } from '$lib/i18n';
	/**
	 * The instrument's front panel, under the drawing: the run, what it is set
	 * to, its clock and its speed, and what it shows on the drawing.
	 *
	 * There is no scrubber, because there is nothing to scrub: the newest
	 * instant is the only one that exists while it runs, and the way to look
	 * back is to stop.
	 *
	 * It is also the scope's title bar, so it stays when the scope is folded
	 * away: the overlays and the transport are what a folded scope still needs.
	 * A phone has the run in its bar, and the rest in the sheet that sets it.
	 */
	import { ChevronDown } from '@lucide/svelte';
	import { Button, ToolbarSeparator } from '$lib/ui';
	import { overflowHint } from '$lib/ui/overflow';
	import { layout } from '$lib/layout.svelte';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';
	import Deferred from './Deferred.svelte';
	import Overlays from './Overlays.svelte';
	import RunButton from './RunButton.svelte';
	import SetupButton from './SetupButton.svelte';
	import Speed from './Speed.svelte';
	import { runSetup } from './views.svelte';

	let setting = $state(false);
	let button = $state<HTMLButtonElement | null>(null);
	$effect(() => runSetup.prepare());

	const started = $derived(app.acquiring !== null);
</script>

<div
	use:overflowHint
	class="scroll-row flex items-center gap-1.5 bg-panel px-2.5 py-1 text-2xs *:shrink-0 narrow:hidden {layout.scopeOpen ? 'border-b border-border' : ''}"
>
	<!-- Outside the analysis switch: a frequency sweep is started here too. -->
	<RunButton />
	<SetupButton bind:element={button} open={setting} onclick={() => (setting = !setting)} />
	{#if setting && button}
		<Deferred view={runSetup} said={t('Cannot load this view. Reload the page.')}>
			{#snippet children(RunSetup)}<RunSetup anchor={button} close={() => (setting = false)} />{/snippet}
		</Deferred>
	{/if}
	{#if app.analysis === 'transient'}
		<!-- Running, the clock is the one number on the panel that is moving. -->
		<span data-clock class="min-w-[4.5rem] text-end font-mono {app.playing ? 'text-fg' : 'text-muted'}">
			{formatWithUnit(app.playbackTime, 's', 3)}
		</span>
		{#if app.lagging}
			<span class="whitespace-nowrap text-(--warn-text)" title={t('The run is slower than the selected speed')}>
				{t('{percent}% speed', { percent: Math.round(app.keeping * 100) })}
			</span>
		{:else if started && !app.playing}
			<!-- A hint is what goes first where the row is short of room; where it stopped stays longer. -->
			<span class="whitespace-nowrap text-muted {app.debugger?.line ? '' : 'max-[1200px]:hidden'}">
				{app.debugger?.line
					? t('stopped at line {line}', { line: app.debugger.line })
					: t('stopped · drag the scope to pan')}
			</span>
		{/if}

		<span class="flex-1"></span>
		<Speed />
		<ToolbarSeparator />
		<Overlays />
	{:else}
		<span class="flex-1"></span>
	{/if}

	<ToolbarSeparator />
	<Button
		variant="ghost"
		size="icon"
		class="size-6.5"
		aria-expanded={layout.scopeOpen}
		onclick={() => layout.toggleScope()}
		title={layout.scopeOpen ? t('Hide scope') : t('Show scope')}
		aria-label={layout.scopeOpen ? t('Hide scope') : t('Show scope')}
	>
		<ChevronDown class="transition-transform {layout.scopeOpen ? '' : 'rotate-180'}" />
	</Button>
</div>
