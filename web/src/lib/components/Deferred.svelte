<!--
	A part of the screen that is fetched when it is shown. Nothing is drawn while
	it is on its way; if it does not come, that is said, with what asks again.
-->
<script lang="ts" generics="View">
	import { untrack, type Snippet } from 'svelte';
	import type { DeferredView } from '$lib/deferred-view.svelte';
	import NotLoaded from './NotLoaded.svelte';

	let { view, said, class: className, children }: { view: DeferredView<View>; said: string; class?: string; children: Snippet<[View]> } = $props();

	$effect(() => untrack(() => void view.open()));
</script>

{#if view.view}
	{@render children(view.view)}
{:else if view.failed}
	<p class={className} role="alert"><NotLoaded {view} {said} /></p>
{/if}
