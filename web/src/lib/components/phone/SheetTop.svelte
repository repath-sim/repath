<!-- The top edge of a sheet: dragged to close it or to have more of it, and a cross for who does not drag. -->
<script lang="ts">
	import { X } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { noFling } from '$lib/ui/no-fling';
	import { sheetHandle } from '$lib/ui/sheet';

	let { tall = $bindable(), close }: { tall: boolean; close(): void } = $props();

	const drag = sheetHandle(
		() => (tall ? 'tall' : 'half'),
		(to) => (to === 'closed' ? close() : (tall = to === 'tall'))
	);
</script>

<div class="edge" {@attach drag} {@attach noFling}>
	<span class="grip"></span>
	<Button variant="ghost" class="absolute! end-[4px] top-[6px] z-1 size-[44px] px-0 [&_svg]:size-5" aria-label={t('Close the panel')} onclick={close}><X /></Button>
</div>

<style>
	.edge {
		position: relative;
		/* The cross reaches below it, beside what the sheet starts with. */
		height: 26px;
		cursor: grab;
		touch-action: none;
	}

	.grip {
		position: absolute;
		top: 8px;
		left: 50%;
		width: 36px;
		height: 5px;
		margin-left: -18px;
		border-radius: 3px;
		background: var(--border-strong);
	}
</style>
