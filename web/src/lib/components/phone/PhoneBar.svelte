<!-- The foot of a phone, where the thumb is: what opens over the drawing, and Run. -->
<script lang="ts">
	import { AudioWaveform, ClipboardPaste, Plus } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
	import { Button } from '$lib/ui';
	import RunButton from '../RunButton.svelte';

	type Props = {
		partsOpen: boolean;
		scopeOpen: boolean;
		onparts(): void;
		onscope(): void;
		paste(): void;
	};

	let { partsOpen, scopeOpen, onparts, onscope, paste }: Props = $props();

	const tab = 'h-[48px] min-w-[64px] flex-col gap-1 px-1.5 text-2xs [&_svg]:size-5';
</script>

<nav class="phone-bar" aria-label={t('Phone controls')}>
	<Button variant="ghost" class={tab} active={partsOpen} aria-expanded={partsOpen} onclick={onparts}>
		<Plus />{t('Parts')}
	</Button>
	<Button variant="ghost" class={tab} active={scopeOpen} aria-expanded={scopeOpen} onclick={onscope}>
		<AudioWaveform />{t('Scope')}
	</Button>
	{#if app.hasClipboard}
		<Button variant="ghost" class={tab} disabled={app.locked || app.viewOnly} onclick={paste}>
			<ClipboardPaste />{t('Paste')}
		</Button>
	{/if}
	<span class="flex-1"></span>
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
