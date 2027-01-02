<!-- The foot of a phone, where the thumb is: what opens over the drawing, and Run. -->
<script lang="ts">
	import { AudioWaveform, Plus } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import RunButton from '../RunButton.svelte';
	import SetupButton from '../SetupButton.svelte';

	type Props = {
		partsOpen: boolean;
		scopeOpen: boolean;
		setupOpen: boolean;
		onparts(): void;
		onscope(): void;
		onsetup(): void;
	};

	let { partsOpen, scopeOpen, setupOpen, onparts, onscope, onsetup }: Props = $props();

	const tab = 'h-[48px] min-w-[52px] flex-col gap-1 px-1 text-2xs max-[380px]:min-w-[44px] max-[380px]:px-0.5 max-[380px]:text-[10px] [&_svg]:size-5';
</script>

<nav class="phone-bar" aria-label={t('Phone controls')}>
	<Button variant="ghost" class={tab} active={partsOpen} aria-expanded={partsOpen} onclick={onparts}>
		<Plus />{t('Parts')}
	</Button>
	<Button variant="ghost" class={tab} active={scopeOpen} aria-expanded={scopeOpen} onclick={onscope}>
		<AudioWaveform />{t('Scope')}
	</Button>
	<SetupButton big open={setupOpen} onclick={onsetup} />
	<RunButton big />
</nav>

<style>
	.phone-bar {
		display: none;
	}

	@media (max-width: 900px), (max-width: 959px) and (max-height: 500px) {
		.phone-bar {
			position: relative;
			/* A sheet slides out from behind it. */
			z-index: 41;
			display: flex;
			align-items: center;
			gap: 4px;
			padding: 5px 8px calc(5px + env(safe-area-inset-bottom, 0px));
			border-top: 1px solid var(--border);
			background: var(--panel-bg);
		}
	}

	/* After Stop there are five in a row, and the time has to be read whole. */
	@media (max-width: 380px) {
		.phone-bar {
			gap: 2px;
			padding-inline: 6px;
		}
	}

	/* Held sideways it is a rail, with Run still in the corner under the thumb. */
	@media (min-width: 560px) and (max-width: 959px) and (max-height: 500px) {
		.phone-bar {
			flex-direction: column;
			align-items: stretch;
			padding: 6px 6px calc(6px + env(safe-area-inset-bottom, 0px)) calc(6px + env(safe-area-inset-left, 0px));
			border-top: 0;
			border-inline-end: 1px solid var(--border);
			/* A very low one scrolls, and keeps every button a thumb's size. */
			overflow-y: auto;
			scrollbar-width: none;
		}

		.phone-bar > :global(*) {
			flex: none;
		}
	}
</style>
