<!-- The two ways to begin, on a sheet with nothing on it. -->
<script lang="ts">
	import { LibraryBig, Plus } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';

	let { example, part }: { example(): void; part(): void } = $props();
</script>

<div class="start">
	<Button size="touch" onclick={example}><LibraryBig /> {t('Open an example')}</Button>
	<Button size="touch" onclick={part}><Plus /> {t('Add a part')}</Button>
</div>

<style>
	.start {
		position: absolute;
		top: 50%;
		left: 50%;
		translate: -50% -50%;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
</style>
