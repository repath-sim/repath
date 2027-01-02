<script lang="ts">
	import { Trash2 } from '@lucide/svelte';
	import { say, t, tr } from '$lib/i18n';
	import { Button, Pressable } from '$lib/ui';
	import { JUMPER_INK } from '$lib/breadboard/colours';
	import { socketPrint } from '$lib/breadboard/footprints';
	import type { Jumper, LegEnd } from '$lib/breadboard/lower';
	import { JUMPER_COLOURS } from '$lib/breadboard/stored';
	import { holeKey } from '$lib/breadboard/lower';
	import { NOT_DEFINED, wireLeads } from '$lib/current';
	import { pointKey } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import CurrentLeads from './CurrentLeads.svelte';
	import { fieldLabel, hint, sectionTitle } from './styles';

	/**
	 * A jumper: where its ends are, and its colour. The colour is the
	 * builder's own information, red for + and black for 0 V, and the next
	 * jumper drawn takes the one chosen here.
	 */
	let { jumper }: { jumper: Jumper } = $props();

	/** The current through the jumper, found on the circuit the board makes. */
	const current = $derived.by(() => {
		const board = app.compiledBreadboard;
		if (!board) return null;
		const at = (end: LegEnd) => ('on' in end ? board.lowered.holes.get(holeKey(end.on, end.hole)) : undefined);
		const [from, to] = [at(jumper.from), at(jumper.to)];
		if (!from || !to) return null;
		const [a, b] = [from, to].map((p) => pointKey(p.x, p.y));
		// One end to a hole, so this is the one tie between the two.
		const ties = board.lowered.ties.map(([p, q]) => ({
			id: pointKey(p.x, p.y) === a && pointKey(q.x, q.y) === b ? jumper.id : undefined,
			a: p,
			b: q
		}));
		return wireLeads(board.lowered.schematic, board.compiled, jumper.id, ties);
	});

	/** An end as it is printed: a hole by its name, a socket by its part and print. */
	function shown(end: LegEnd): string {
		if (!('on' in end)) return t('not plugged in');
		const holder = app.schematic.instances.find((i) => i.id === end.on);
		return holder ? `${holder.name} ${socketPrint(holder, end.hole)}` : end.hole;
	}
</script>

<section class="flex flex-col gap-2">
	<h3 class={sectionTitle}>{t('Jumper')}</h3>
	<p class="m-0 font-mono text-ui text-fg" data-testid="jumper-ends">{shown(jumper.from)} – {shown(jumper.to)}</p>
	<div class="flex flex-col gap-1">
		<span class={fieldLabel} id="jumper-colour">{t('Colour')}</span>
		<div class="flex flex-wrap gap-1" role="radiogroup" aria-labelledby="jumper-colour">
			{#each JUMPER_COLOURS as colour (colour)}
				<Pressable
					role="radio"
					aria-checked={jumper.colour === colour}
					aria-label={tr(colour)}
					title={tr(colour)}
					disabled={app.locked}
					class="size-6 narrow:size-[44px] cursor-pointer rounded-full border border-border p-0 outline-offset-1 aria-checked:outline-2 aria-checked:outline-accent disabled:cursor-default disabled:opacity-50"
					style="background: {JUMPER_INK[colour]}"
					onclick={() => app.setJumperColour(jumper.id, colour)}
				/>
			{/each}
		</div>
	</div>
	{#if current && 'options' in current}
		<CurrentLeads options={current.options} />
	{:else if current}
		<p class={hint}>
			{current.reason === NOT_DEFINED
				? t('The current in this jumper is not defined: there is a second path around it.')
				: t('There is no current figure for this jumper.')}
		</p>
	{/if}
	<Button class="text-danger" disabled={app.locked || app.viewOnly} onclick={() => app.deleteSelection()}>
		<Trash2 /> {t('Delete')} <kbd class="font-mono text-3xs text-muted">{t('Del')}</kbd>
	</Button>
</section>
