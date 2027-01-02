<script lang="ts">
	import {
		ClipboardList,
		CodeXml,
		Ellipsis,
		Eraser,
		FileDown,
		FileImage,
		FolderOpen,
		Grid3x3,
		ListOrdered,
		Plus,
		Redo2,
		Search,
		Settings as Gear,
		Share2,
		SlidersHorizontal,
		Undo2
	} from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button, Menu, MenuItem, MenuSeparator, ToolbarSeparator } from '$lib/ui';
	import {
		clearAndReport,
		copyEmbedAndReport,
		copyStepsAndReport,
		addBoardAndReport,
		newBreadboardAndReport,
		openFromFile,
		saveSvgToFile,
		saveToFile,
		shareAndReport
	} from '$lib/document';
	import { app } from '$lib/state.svelte';
	import DocumentControls from './DocumentControls.svelte';
	import ViewSwitch from '../ViewSwitch.svelte';

	type Props = {
		share: () => Promise<string>;
		/** Open the command palette. */
		onFind: () => void;
		/** Open the details, on a narrow screen with nothing selected. */
		onDetails: () => void;
		/** Open the settings, which on a narrow screen are a sheet. */
		onSettings: () => void;
	};

	let { share, onFind, onDetails, onSettings }: Props = $props();

	const empty = $derived(app.schematic.instances.length === 0 && app.schematic.wires.length === 0);
	const thumb = 'size-[44px] [&_svg]:size-4.5';
</script>

<!--
	The document: what it is, and what happens to it. What is run on it is set
	beside Run, under the drawing. On a narrow screen the rest folds into one menu.
-->
<header
	class="flex items-center gap-4 border-b border-border bg-panel px-3 py-1.5 max-[1200px]:gap-2 narrow:h-[49px] narrow:py-0 narrow:ps-2.5 narrow:pe-1"
>
	<!--
		The mark from brand/mark/repath-mark.svg, drawn with the small cut's
		stroke (10.5 for 7): at this size the full weight thins to a hairline.
		Sized and set as in the logo: 1.16 times as tall as the h, standing on
		the baseline, which the box's margin under the stroke would lift. Its
		two colours are the brand's fixed Signal blue and Settled green for dark
		grounds, not theme tokens, so a theme change cannot recolour the logo.
	-->
	<strong class="brand flex shrink-0 items-baseline text-md font-semibold tracking-[-0.035em]">
		<svg class="size-[0.95em] translate-y-[0.065em]" viewBox="24 16 96 96" aria-hidden="true">
			<defs>
				<linearGradient id="toolbar-signal" x1="40" x2="104" gradientUnits="userSpaceOnUse">
					<stop offset=".25" stop-color="#4ea8ff" />
					<stop offset="1" stop-color="#7fe3a0" />
				</linearGradient>
			</defs>
			<path
				d="M36 102V66c0-26 6-40 14-40s9 30 17 30 8-18 15-18 7 9 14 9 5-4 12-4"
				fill="none"
				stroke="url(#toolbar-signal)"
				stroke-width="10.5"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
		<!-- On a phone the two drawings need the room more. -->
		<span class="max-[430px]:sr-only sideways:max-[760px]:sr-only">repath</span>
	</strong>

	<ViewSwitch />

	<span class="flex-1"></span>

	<div class="flex shrink-0 items-center gap-1.5 narrow:hidden">
		<!-- Where everything else is: every part, every command, by name. -->
		<Button
			class="w-52 justify-start font-normal text-muted max-[1023px]:w-auto"
			onclick={onFind}
			title={t('Find part or command (Ctrl+K)')}
		>
			<Search />
			<span class="max-[1023px]:hidden">{t('Find…')}</span>
			<kbd class="ms-auto font-mono text-3xs max-[1023px]:hidden">Ctrl K</kbd>
		</Button>
		<ToolbarSeparator />
		<DocumentControls {share} />
	</div>

	<div class="hidden shrink-0 items-center narrow:flex">
		<Button variant="ghost" size="icon" class={thumb} disabled={!app.canUndo} onclick={() => app.undo()} aria-label={t('Undo')}>
			<Undo2 />
		</Button>
		{#snippet more()}<Ellipsis />{/snippet}
		<Menu label={more} bare size="icon" class={thumb} variant="ghost" aria-label={t('File, share and edit')} title={t('File, share and edit')}>
			<MenuItem onAction={onFind}><Search /> {t('Find part or command')}</MenuItem>
			<MenuItem onAction={onDetails}><SlidersHorizontal /> {t('Details')}</MenuItem>
			<MenuItem onAction={() => app.redo()} disabled={!app.canRedo}><Redo2 /> {t('Redo')}</MenuItem>
			<MenuItem onAction={() => clearAndReport(app)} disabled={empty || app.opening}><Eraser /> {t('Clear circuit')}</MenuItem>
			<MenuSeparator />
			<MenuItem onAction={() => shareAndReport(app, share)}><Share2 /> {t('Share')}</MenuItem>
			<MenuItem onAction={() => copyEmbedAndReport(app)} disabled={empty}><CodeXml /> {t('Copy embed code')}</MenuItem>
			<MenuSeparator />
			<MenuItem onAction={() => newBreadboardAndReport(app)} disabled={app.locked}><Grid3x3 /> {t('New breadboard')}</MenuItem>
			{#if app.onBoard}
				<MenuItem onAction={() => addBoardAndReport(app)} disabled={app.locked}><Plus /> {t('Add a board')}</MenuItem>
			{/if}
			<MenuItem onAction={() => saveToFile(app)}><FileDown /> {t('Save to file')}</MenuItem>
			<MenuItem onAction={() => openFromFile(app)}><FolderOpen /> {t('Open file…')}</MenuItem>
			<MenuItem onAction={() => saveSvgToFile(app)}><FileImage /> {t('Export as SVG')}</MenuItem>
			<MenuItem onAction={() => (app.partsListOpen = true)}><ClipboardList /> {t('Parts list')}</MenuItem>
			<MenuItem onAction={() => copyStepsAndReport(app)}><ListOrdered /> {t('Copy edit steps')}</MenuItem>
			<MenuSeparator />
			<MenuItem onAction={onSettings}><Gear /> {t('Settings')}</MenuItem>
		</Menu>
	</div>
</header>
