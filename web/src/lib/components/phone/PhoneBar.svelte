<!-- The foot of a phone, where the thumb is: what opens over the drawing, and Run. -->
<script lang="ts">
	import { AudioWaveform, Plus } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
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

	/** Restart comes in beside Continue: on a narrow phone the names of these two make room for it. */
	const tight = $derived(app.stopped);
	const tab = $derived(`h-[48px] min-w-[64px] flex-col gap-1 px-1.5 text-2xs [&_svg]:size-5 ${tight ? 'max-[430px]:min-w-[44px]' : ''}`);
	const name = $derived(tight ? 'max-[430px]:sr-only' : '');
</script>

<nav class="phone-bar" aria-label={t('Phone controls')}>
	<Button variant="ghost" class={tab} active={partsOpen} aria-expanded={partsOpen} onclick={onparts}>
		<Plus /><span class={name}>{t('Parts')}</span>
	</Button>
	<Button variant="ghost" class={tab} active={scopeOpen} aria-expanded={scopeOpen} onclick={onscope}>
		<AudioWaveform /><span class={name}>{t('Scope')}</span>
	</Button>
	<SetupButton big open={setupOpen} onclick={onsetup} />
	<RunButton big />
</nav>

<style>
	.phone-bar {
		display: none;
	}

	@media (max-width: 900px) {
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
</style>
