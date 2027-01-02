<!-- Why an edit did not go in: said for a moment when a run refuses one, and not through the whole run. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { t } from '$lib/i18n';
	import { app } from '$lib/state.svelte';

	let shown = $state(false);
	let seen = untrack(() => app.refusals);
	$effect(() => {
		const count = app.refusals;
		if (count === seen) return;
		seen = count;
		shown = true;
		const settle = setTimeout(() => (shown = false), 2400);
		return () => clearTimeout(settle);
	});
</script>

<!-- There before it has anything to say, or a screen reader is not told. -->
<div role="status">
	{#if shown && app.locked && !app.playerOnly && !app.opening}<p>{t('Running. Stop to edit.')}</p>{/if}
</div>

<style>
	p {
		position: absolute;
		left: 50%;
		bottom: calc(0.75rem + var(--foot, 0px));
		z-index: 2;
		transform: translateX(-50%);
		margin: 0;
		padding: 0.3rem 0.75rem;
		border: 1px solid var(--accent);
		border-radius: 999px;
		background: var(--raised);
		color: var(--text);
		font-size: var(--text-2xs);
		white-space: nowrap;
		pointer-events: none;
	}
</style>
