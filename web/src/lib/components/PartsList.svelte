<script lang="ts">
	/** The circuit's bill of materials: what to have on the bench to build it. */
	import { Button, Dialog, toasts } from '$lib/ui';
	import { say, t, tr } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
	import { BOM_SECTIONS, billOfMaterials, bomCsv, type BomSection } from '$lib/bom';
	import { saveWaves } from '$lib/waves';

	// The whole circuit, wherever the editor stands.
	const rows = $derived.by(() => {
		const { schematic, breadboard } = app.toDocument();
		return billOfMaterials(schematic, breadboard);
	});

	const headings = $derived<Record<BomSection, string>>({
		parts: t('Parts'),
		boards: t('Boards'),
		jumpers: t('Jumpers'),
		equipment: t('Test equipment')
	});

	/** A text given by `later`, or one of the catalog's. */
	const word = (text: string): string => {
		const said = say(text);
		return said === text ? tr(text) : said;
	};

	function save(): void {
		const columns = [t('Section'), t('Quantity'), t('Part'), t('Value'), t('Names')] as const;
		saveWaves('parts.csv', bomCsv(rows, columns, (section) => headings[section], word));
		toasts.show(t('Saved parts.csv'));
	}
</script>

<Dialog
	bind:open={app.partsListOpen}
	title={t('Parts list')}
	class="top-[8vh] left-1/2 max-h-[84vh] w-[min(32rem,calc(100vw-1rem))] -translate-x-1/2"
>
	<h2 class="border-b border-border px-3 py-2 text-ui font-medium">{t('Parts list')}</h2>
	<div class="flex min-h-0 flex-col gap-3 overflow-y-auto p-3 text-2xs">
		{#each BOM_SECTIONS as section (section)}
			{@const found = rows.filter((row) => row.section === section)}
			{#if found.length > 0}
				<table class="w-full border-collapse">
					<caption class="pb-1 text-left font-medium">{headings[section]}</caption>
					<tbody>
						{#each found as row, k (k)}
							<tr class="border-t border-border align-top">
								<td class="w-8 py-1 pr-2 text-right tabular-nums">{row.quantity}</td>
								<td class="py-1 break-words">
									{word(row.part)}{#if row.value.length > 0}<span class="text-muted">, {row.value.map(word).join(', ')}</span>{/if}
									{#if row.names.length > 0}<div class="text-muted">{row.names.join(' ')}</div>{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		{/each}
		{#if rows.length === 0}<p class="text-muted">{t('No parts.')}</p>{/if}
	</div>
	<div class="flex justify-end gap-2 border-t border-border px-3 py-2">
		<Button size="sm" variant="ghost" onclick={() => (app.partsListOpen = false)}>{t('Close')}</Button>
		<Button size="sm" disabled={rows.length === 0} onclick={save}>{t('Save CSV')}</Button>
	</div>
</Dialog>
