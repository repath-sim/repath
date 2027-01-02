<!--
	@component
	The circuit's two drawings, and which one is in view: one press goes to the
	other, and one comes back. The same in both, with the same words.
-->
<script lang="ts">
	import { showViewAndReport } from '$lib/document';
	import { t } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
	import { Button } from '$lib/ui';

	const key = 'S';

	/** Where a letter is typed, or picks a row, it is no shortcut. */
	const TAKES_LETTERS =
		'textarea, select, [contenteditable], [role="menu"], [role="listbox"], [role="dialog"], input:not([type="checkbox"], [type="range"], [type="radio"], [type="button"])';

	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
		if (event.key.toUpperCase() !== key || (event.target as Element | null)?.closest?.(TAKES_LETTERS)) return;
		event.preventDefault();
		void showViewAndReport(app, app.view === 'schematic' ? 'breadboard' : 'schematic');
	}
</script>

<svelte:window {onkeydown} />

<div class="flex" role="group" aria-label={t('View')}>
	{#each [{ view: 'schematic', label: t('Schematic') }, { view: 'breadboard', label: t('Breadboard') }] as const as choice, i (choice.view)}
		<Button
			size="sm"
			active={app.view === choice.view}
			aria-pressed={app.view === choice.view}
			aria-keyshortcuts={app.view === choice.view ? undefined : key}
			title={app.view === choice.view ? undefined : `${choice.label} (${key})`}
			disabled={app.opening}
			onclick={() => void showViewAndReport(app, choice.view)}
			class="h-6.5 px-2 [@media(pointer:coarse)]:h-[44px] [@media(pointer:coarse)]:px-3 {app.view === choice.view ? 'z-10' : ''} {i === 0
				? 'rounded-e-none'
				: '-ms-px rounded-s-none'}"
		>
			{choice.label}
		</Button>
	{/each}
</div>
