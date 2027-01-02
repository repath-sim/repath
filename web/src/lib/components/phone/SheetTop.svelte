<!-- The top edge of a sheet: dragged to close it or to have more of it, and a cross for who does not drag. -->
<script lang="ts">
	import { X } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { noFling } from '$lib/ui/no-fling';
	import { sheetHandle } from '$lib/ui/sheet';

	/** `title` is for a sheet whose content does not start with a name of its own. */
	let { tall = $bindable(), close, title }: { tall: boolean; close(): void; title?: string } = $props();

	const drag = sheetHandle(
		() => (tall ? 'tall' : 'half'),
		(to) => (to === 'closed' ? close() : (tall = to === 'tall'))
	);
</script>

<div class="edge" class:titled={title} {@attach drag} {@attach noFling}>
	<span class="grip"></span>
	{#if title}<h2 class="m-0 px-3 pt-[20px] text-md font-semibold">{title}</h2>{/if}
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

	.titled {
		height: 52px;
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

	@media (min-width: 560px) and (max-width: 959px) and (max-height: 500px) {
		.edge {
			cursor: default;
		}

		.grip {
			display: none;
		}
	}
</style>
