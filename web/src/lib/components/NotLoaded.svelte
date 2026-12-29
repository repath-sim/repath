<!--
	What is said where a part of the screen did not come, with what asks for it
	again: a click, or the line coming back while this is still on screen.
-->
<script lang="ts">
	import type { DeferredView } from '$lib/deferred-view.svelte';
	import { NewVersion } from '$lib/fetch-first';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';

	let { view, said }: { view: DeferredView<unknown>; said: string } = $props();

	// A file the server no longer has stays gone: only a reload is of use.
	const stale = $derived(view.cause instanceof NewVersion ? view.cause.message : null);
	const again = () => {
		if (!stale) void view.open();
	};
</script>

<svelte:window ononline={again} />

{stale ?? said}
{#if !stale}<Button size="sm" onclick={again}>{t('Try again')}</Button>{/if}
