<!--
	What the reader sets for every drawing, and no drawing has in it: how the
	symbols are drawn, and the language. A sheet on a phone; by its button where
	there is room.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { chooseAndReport } from '$lib/commands/commands';
	import { t, tr } from '$lib/i18n';
	import { LANGUAGES } from '$lib/i18n/languages';
	import { locale } from '$lib/i18n/locale.svelte';
	import { SYMBOL_STANDARDS } from '$lib/schematic/symbols';
	import { app } from '$lib/state.svelte';
	import { Button, Popover } from '$lib/ui';
	import { build } from '$lib/version';

	/** `anchor` is the button it floats by; without one it is the content of a sheet. */
	let { anchor = null, close = () => {} }: { anchor?: HTMLElement | null; close?(): void } = $props();

	const unreviewed = LANGUAGES.some((language) => !language.reviewed);
</script>

{#snippet row(name: string, buttons: Snippet)}
	<div class="flex flex-col gap-1.5">
		<span class="text-muted">{name}</span>
		<div class="flex flex-wrap gap-1" role="group" aria-label={name}>{@render buttons()}</div>
	</div>
{/snippet}

{#snippet content()}
	{#snippet symbols()}
		{#each SYMBOL_STANDARDS as standard (standard.value)}
			<Button
				active={app.symbolStandard === standard.value}
				aria-pressed={app.symbolStandard === standard.value}
				title={tr(standard.description)}
				onclick={() => app.setSymbolStandard(standard.value)}
			>
				{standard.label}
			</Button>
		{/each}
	{/snippet}
	{@render row(t('Symbols'), symbols)}

	{#if LANGUAGES.length > 1}
		{#snippet languages()}
			{#each LANGUAGES as language (language.tag)}
				<Button active={locale.tag === language.tag} aria-pressed={locale.tag === language.tag} onclick={() => chooseAndReport(app, language.tag)}>
					<!-- Each in its own language, for a screen reader to say it in. -->
					<span lang={language.tag} dir={language.rtl ? 'rtl' : 'ltr'}>{language.name}</span>
					{#if !language.reviewed}<span class="text-muted" aria-hidden="true">*</span>{/if}
				</Button>
			{/each}
		{/snippet}
		{@render row(t('Language'), languages)}
	{/if}

	<!-- Where a bug report finds it: the number, and the commit the build is of. -->
	<p class="m-0 text-3xs text-muted">
		{#if unreviewed}{t('* Not checked by a native speaker')}<br />{/if}
		{t('Version {version}', { version: build.version })}
		{#if build.commit}<span class="font-mono">{' '}{build.commit}</span>{/if}
	</p>
{/snippet}

{#if anchor}
	<Popover {anchor} {close} placement="bottom-end" aria-label={t('Settings')} class="flex w-80 flex-col gap-3 p-3 text-ui">{@render content()}</Popover>
{:else}
	<div class="flex flex-col gap-4 overflow-y-auto px-3 pb-3 text-ui">{@render content()}</div>
{/if}
