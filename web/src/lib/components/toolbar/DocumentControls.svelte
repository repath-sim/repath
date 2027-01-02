<script lang="ts">
	import { ClipboardList, CodeXml, Eraser, FileDown, FileImage, FolderOpen, Grid3x3, ListOrdered, Plus, Redo2, Settings as Gear, Share2, Undo2 } from '@lucide/svelte';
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
	import Deferred from '../Deferred.svelte';
	import { settings } from '../views.svelte';

	type Props = {
		/**
		 * Put the circuit in a link and resolve to it. The page does this rather
		 * than the toolbar, because the draft that is being autosaved has to
		 * learn that it now continues the link.
		 */
		share: () => Promise<string>;
	};

	let { share }: Props = $props();

	const empty = $derived(app.schematic.instances.length === 0 && app.schematic.wires.length === 0);

	let setting = $state(false);
	let gear = $state<HTMLButtonElement | null>(null);
	$effect(() => settings.prepare());
</script>

<Button
	variant="ghost"
	size="icon"
	disabled={!app.canUndo}
	onclick={() => app.undo()}
	title={t('Undo (Ctrl+Z)')}
	aria-label={t('Undo')}
>
	<Undo2 />
</Button>
<Button
	variant="ghost"
	size="icon"
	disabled={!app.canRedo}
	onclick={() => app.redo()}
	title={t('Redo (Ctrl+Shift+Z)')}
	aria-label={t('Redo')}
>
	<Redo2 />
</Button>

<ToolbarSeparator />

<Menu label={t('File')}>
	<MenuItem onAction={() => newBreadboardAndReport(app)} disabled={app.locked}><Grid3x3 /> {t('New breadboard')}</MenuItem>
	{#if app.onBoard}
		<MenuItem onAction={() => addBoardAndReport(app)} disabled={app.locked}><Plus /> {t('Add a board')}</MenuItem>
	{/if}
	<MenuSeparator />
	<MenuItem onAction={() => saveToFile(app)} shortcut="Ctrl+S"><FileDown /> {t('Save to file')}</MenuItem>
	<MenuItem onAction={() => openFromFile(app)} shortcut="Ctrl+O"><FolderOpen /> {t('Open file…')}</MenuItem>
	<MenuItem onAction={() => saveSvgToFile(app)} title={t('Save the drawing as an SVG file, readable as text')}>
		<FileImage /> {t('Export as SVG')}
	</MenuItem>
	<MenuItem onAction={() => (app.partsListOpen = true)}><ClipboardList /> {t('Parts list')}</MenuItem>
	<MenuSeparator />
	<MenuItem onAction={() => copyEmbedAndReport(app)} disabled={empty} title={t('Copy embed code: this circuit, live, in a web page')}>
		<CodeXml /> {t('Copy embed code')}
	</MenuItem>
	<MenuItem
		onAction={() => copyStepsAndReport(app)}
		title={t('Copy the edit steps as text, for replay')}
	>
		<ListOrdered /> {t('Copy edit steps')}
	</MenuItem>
	<MenuSeparator />
	<!-- No confirmation: it is one undo away, and the toast says so. -->
	<MenuItem onAction={() => clearAndReport(app)} disabled={empty || app.opening}><Eraser /> {t('Clear circuit')}</MenuItem>
</Menu>

<Button onclick={() => shareAndReport(app, share)} title={t('Copy a link that contains the circuit')}>
	<Share2 /> {t('Share')}
</Button>
<Button
	bind:element={gear}
	variant="ghost"
	size="icon"
	active={setting}
	aria-expanded={setting}
	onclick={() => (setting = !setting)}
	title={t('Settings')}
	aria-label={t('Settings')}
>
	<Gear />
</Button>
{#if setting && gear}
	<Deferred view={settings} class="fixed end-2 top-12 z-50 m-0 rounded-md border border-border bg-raised p-3 text-ui" said={t('Cannot load this view. Reload the page.')}>
		{#snippet children(Settings)}<Settings anchor={gear} close={() => (setting = false)} />{/snippet}
	</Deferred>
{/if}
