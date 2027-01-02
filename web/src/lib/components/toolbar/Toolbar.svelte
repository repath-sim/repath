<script lang="ts">
	import {
		CircuitBoard,
		ClipboardList,
		CodeXml,
		Ellipsis,
		Eraser,
		FileDown,
		FolderOpen,
		Grid3x3,
		ListOrdered,
		Plus,
		Redo2,
		Search,
		Share2,
		SlidersHorizontal,
		Undo2,
		Workflow
	} from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Button, Menu, MenuGroup, MenuItem, MenuSeparator, ToolbarSeparator } from '$lib/ui';
	import { overflowHint } from '$lib/ui/overflow';
	import { LANGUAGES } from '$lib/i18n/languages';
	import { SYMBOL_STANDARDS } from '$lib/schematic/symbols';
	import {
		clearAndReport,
		copyEmbedAndReport,
		copyStepsAndReport,
		makeBreadboardAndReport,
		addBoardAndReport,
		newBreadboardAndReport,
		openAsSchematicAndReport,
		openFromFile,
		saveToFile,
		shareAndReport
	} from '$lib/document';
	import { offersBreadboard } from '$lib/breadboard/convertible';
	import { app } from '$lib/state.svelte';
	import AnalysisControls from './AnalysisControls.svelte';
	import DocumentControls from './DocumentControls.svelte';
	import LanguageItems from './LanguageItems.svelte';

	type Props = {
		share: () => Promise<string>;
		/** Open the command palette. */
		onFind: () => void;
		/** Open the details, on a narrow screen with nothing selected. */
		onDetails: () => void;
	};

	let { share, onFind, onDetails }: Props = $props();

	const thumb = 'size-[44px] [&_svg]:size-4.5';
</script>

<!--
	Two halves: what the simulation is set up to do on the left, and what
	happens to the document on the right. Run itself is under the drawing, with
	the rest of the transport.

	Where there is not room for both, the simulation settings scroll sideways,
	faded at the edge that has more; the document's controls never scroll away,
	and on a narrow screen fold into one menu. Scrolling the whole row hid File
	and Share off the right edge, with nothing to say they were there.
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
		repath
	</strong>

	<div
		use:overflowHint
		class="scroll-row relative -my-0.5 flex min-w-0 flex-1 items-center gap-1.5 p-0.5"
	>
		<AnalysisControls />
	</div>

	<div class="flex shrink-0 items-center gap-1.5 narrow:hidden">
		<!-- Where everything else is: every part, every command, by name. -->
		<Button
			class="w-52 justify-start font-normal text-muted max-[1200px]:w-auto"
			onclick={onFind}
			title={t('Find part or command (Ctrl+K)')}
		>
			<Search />
			<span class="max-[1200px]:hidden">{t('Find…')}</span>
			<kbd class="ms-auto font-mono text-3xs max-[1200px]:hidden">Ctrl K</kbd>
		</Button>
		<ToolbarSeparator />
		<DocumentControls {share} />
	</div>

	<div class="hidden shrink-0 items-center narrow:flex">
		<Button variant="ghost" size="icon" class={thumb} disabled={!app.canUndo} onclick={() => app.undo()} aria-label={t('Undo')}>
			<Undo2 />
		</Button>
		<Button variant="ghost" size="icon" class={thumb} onclick={onFind} title={t('Find part or command')} aria-label={t('Find part or command')}>
			<Search />
		</Button>
		{#snippet more()}<Ellipsis />{/snippet}
		<Menu label={more} bare size="icon" class={thumb} variant="ghost" aria-label={t('File, share and edit')} title={t('File, share and edit')}>
			<MenuItem onAction={() => shareAndReport(app, share)}><Share2 /> {t('Copy link')}</MenuItem>
			<MenuItem onAction={() => copyEmbedAndReport(app)}><CodeXml /> {t('Copy embed code')}</MenuItem>
			<MenuItem onAction={() => newBreadboardAndReport(app)} disabled={app.locked}><Grid3x3 /> {t('New breadboard')}</MenuItem>
			{#if offersBreadboard(app)}
				<MenuItem onAction={() => makeBreadboardAndReport(app)}><CircuitBoard /> {t('Make a breadboard')}</MenuItem>
			{/if}
			{#if app.onBoard && !app.viewOnly}
				<MenuItem onAction={() => addBoardAndReport(app)} disabled={app.locked}><Plus /> {t('Add a board')}</MenuItem>
				<MenuItem onAction={() => openAsSchematicAndReport(app)} disabled={app.locked}><Workflow /> {t('Open as schematic')}</MenuItem>
			{/if}
			<MenuItem onAction={() => saveToFile(app)}><FileDown /> {t('Save to file')}</MenuItem>
			<MenuItem onAction={() => openFromFile(app)}><FolderOpen /> {t('Open file…')}</MenuItem>
			<MenuItem onAction={() => (app.partsListOpen = true)}><ClipboardList /> {t('Parts list')}</MenuItem>
			<MenuItem onAction={() => copyStepsAndReport(app)}><ListOrdered /> {t('Copy edit steps')}</MenuItem>
			<MenuItem onAction={onDetails}><SlidersHorizontal /> {t('Details')}</MenuItem>
			<MenuSeparator />
			<MenuItem onAction={() => app.undo()}><Undo2 /> {t('Undo')}</MenuItem>
			<MenuItem onAction={() => app.redo()}><Redo2 /> {t('Redo')}</MenuItem>
			<MenuItem
				disabled={app.opening || (app.schematic.instances.length === 0 && app.schematic.wires.length === 0)}
				onAction={() => clearAndReport(app)}
			>
				<Eraser /> {t('Clear circuit')}
			</MenuItem>
			<MenuSeparator />
			<MenuGroup label={t('Symbols')}>
				{#each SYMBOL_STANDARDS as standard (standard.value)}
					<MenuItem onAction={() => app.setSymbolStandard(standard.value)}>
						<span class="w-3 text-accent">{app.symbolStandard === standard.value ? '✓' : ''}</span>
						{standard.label}
					</MenuItem>
				{/each}
			</MenuGroup>
			{#if LANGUAGES.length > 1}
				<MenuSeparator />
				<LanguageItems />
			{/if}
		</Menu>
	</div>
</header>
