<script lang="ts">
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import { debugged } from '$lib/debugger/chips';
	import { sketches, type View } from '$lib/debugger/debugger.svelte';
	import { group, registersOf } from '$lib/debugger/registers';
	import { t } from '$lib/i18n';
	import { Button, Disclosure, Select, TextInput } from '$lib/ui';
	import { fieldBox, fieldInput, hint } from './styles';

	/**
	 * A stopped chip's memory: its peripheral registers bit by bit, its RAM and
	 * EEPROM in hex, and how much of the RAM the program uses. `before` is the
	 * data space at the stop before, to mark what has changed.
	 */
	let { id, view, before }: { id: string; view: View; before: ArrayLike<number> | null } = $props();

	const data = $derived(view.snapshot.data);
	const hex = (value: number, digits: number) => value.toString(16).toUpperCase().padStart(digits, '0');

	const fold = 'flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-2xs font-medium text-muted outline-none hover:text-fg focus-visible:focus-ring';
	let shown = $state<string[]>([]);
	const toggle = (key: string, open: boolean) => (shown = open ? [...shown, key] : shown.filter((k) => k !== key));

	const groups = $derived.by(() => {
		const found = new Map<string, ReturnType<typeof registersOf>>();
		for (const register of registersOf(sketches.model(id))) {
			const name = group(register.name);
			found.set(name, [...(found.get(name) ?? []), register]);
		}
		return [...found];
	});
	/** The names of the groups that are words; the others are the datasheet's. */
	const title = (name: string) =>
		({ Ports: t('Ports'), Interrupts: t('Interrupts'), System: t('System') })[name] ?? name.replace('Timer', t('Timer'));

	const ROWS = 16;
	const COLUMNS = 8;
	const PAGE = ROWS * COLUMNS;
	let space = $state<'ram' | 'eeprom'>('ram');
	let from = $state<number | null>(null);
	const eeprom = $derived(space === 'eeprom' && shown.includes('memory') ? (view.time, sketches.eeprom(id)) : null);
	const ramStart = $derived(debugged(sketches.model(id)).ram);
	const bounds = $derived(space === 'ram' ? [ramStart, data.length] : [0, eeprom?.length ?? 0]);
	const start = $derived(Math.max(bounds[0], Math.min(from ?? bounds[0], bounds[1] - PAGE)));
	const bytes = $derived(space === 'ram' ? data : (eeprom ?? []));
	const rows = $derived(Array.from({ length: ROWS }, (_, row) => start + row * COLUMNS).filter((at) => at < bounds[1]));
	const changed = (at: number) => space === 'ram' && before !== null && before[at] !== data[at];
	const text = (value: number) => (value >= 32 && value < 127 ? String.fromCharCode(value) : '.');

	let typed = $state('');
	function goTo(event: SubmitEvent) {
		event.preventDefault();
		const at = parseInt(typed, 16);
		if (Number.isFinite(at)) from = at - (at % COLUMNS);
	}

	const use = $derived(sketches.memory(id, view));
</script>

<Disclosure open={shown.includes('registers')} onOpenChange={(open) => toggle('registers', open)} triggerClass={fold} panelClass="flex flex-col gap-1 pt-1.5 ps-1">
	{#snippet trigger()}
		<ChevronRight class="size-3 {shown.includes('registers') ? 'rotate-90' : ''}" />{t('Peripheral registers')}
	{/snippet}
	{#each groups as [name, list] (name)}
		<Disclosure open={shown.includes(name)} onOpenChange={(open) => toggle(name, open)} triggerClass={fold} panelClass="flex flex-col gap-1.5 py-1">
			{#snippet trigger()}
				<ChevronRight class="size-3 {shown.includes(name) ? 'rotate-90' : ''}" />{title(name)}
			{/snippet}
			{#each list as register (register.name)}
				{@const value = register.wide ? data[register.address] | (data[register.address + 1] << 8) : data[register.address]}
				{@const fresh = before !== null && (changed(register.address) || before[register.address] !== data[register.address])}
				<div class="font-mono text-3xs" data-register={register.name}>
					<div class="flex justify-between gap-2">
						<span class="text-fg">{register.name} <span class="text-muted">0x{hex(register.address, 2)}</span></span>
						<span class={fresh ? 'font-semibold text-accent' : 'text-fg'}>0x{hex(value, register.wide ? 4 : 2)} ({value})</span>
					</div>
					{#if register.bits.length > 0}
						<div class="grid grid-cols-4 gap-px overflow-hidden rounded-control border border-border bg-border">
							{#each register.bits as bit, k (k)}
								{@const on = (value >> (7 - k)) & 1}
								<span
									class="flex min-w-0 flex-col items-center px-px {on ? 'bg-accent/20 text-fg' : 'bg-panel text-muted'}"
									title={bit ? `${bit} = ${on}` : undefined}
								>
									<span class="max-w-full overflow-hidden leading-tight whitespace-nowrap">{bit || '–'}</span>
									<span>{on}</span>
								</span>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		</Disclosure>
	{/each}
</Disclosure>

<Disclosure open={shown.includes('memory')} onOpenChange={(open) => toggle('memory', open)} triggerClass={fold} panelClass="flex flex-col gap-1.5 pt-1.5">
	{#snippet trigger()}
		<ChevronRight class="size-3 {shown.includes('memory') ? 'rotate-90' : ''}" />{t('Memory')}
	{/snippet}
	<div class="flex gap-1">
		<Select
			size="sm"
			items={[{ value: 'ram', label: 'RAM' }, { value: 'eeprom', label: 'EEPROM' }]}
			value={space}
			onChange={(value) => ((space = value as typeof space), (from = null))}
			aria-label={t('Memory')}
		/>
		<form class="flex min-w-0 flex-1 gap-1" onsubmit={goTo}>
			<label class={[fieldBox, 'min-w-0']}>
				<TextInput class={fieldInput} bind:value={typed} placeholder={t('Address (hex)')} aria-label={t('Address (hex)')} spellcheck="false" autocomplete="off" />
			</label>
		</form>
		<Button size="sm" variant="ghost" class="px-1.5" disabled={start <= bounds[0]} onclick={() => (from = start - PAGE)} aria-label={t('Lower addresses')}>
			<ChevronLeft />
		</Button>
		<Button size="sm" variant="ghost" class="px-1.5" disabled={start + PAGE >= bounds[1]} onclick={() => (from = start + PAGE)} aria-label={t('Higher addresses')}>
			<ChevronRight />
		</Button>
	</div>
	<div class="overflow-x-auto rounded-control border border-border bg-canvas px-1.5 py-1 font-mono text-3xs leading-normal whitespace-pre text-fg" role="table" aria-label={space === 'ram' ? 'RAM' : 'EEPROM'}>
		{#each rows as row (row)}
			{@const cells = Array.from({ length: COLUMNS }, (_, k) => row + k).filter((at) => at < bounds[1])}
			<div class="flex w-max gap-2" role="row">
				<span class="text-muted" role="rowheader">{hex(row, 4)}</span>
				<span class="flex gap-1">
					{#each cells as at (at)}
						<span class={changed(at) ? 'font-semibold text-accent' : ''} role="cell">{hex(bytes[at] ?? 0, 2)}</span>
					{/each}
				</span>
				<span class="text-muted" aria-hidden="true">{cells.map((at) => text(bytes[at] ?? 0)).join('')}</span>
			</div>
		{/each}
	</div>
</Disclosure>

{#if use}
	<div class="flex flex-col gap-1" data-stack>
		<h4 class="m-0 text-2xs font-medium text-muted">{t('RAM use')}</h4>
		<div class="flex h-2 overflow-hidden rounded-full bg-border" aria-hidden="true">
			<span class="bg-muted" style:width="{(100 * use.statics) / use.size}%"></span>
			<span class="bg-warning" style:width="{(100 * use.heap) / use.size}%"></span>
			<span class="ms-auto bg-accent/40" style:width="{(100 * (use.deepest - use.stack)) / use.size}%"></span>
			<span class="bg-accent" style:width="{(100 * use.stack) / use.size}%"></span>
		</div>
		<p class="{hint} font-mono">{t('Stack {now} B, maximum {most} B', { now: use.stack, most: use.deepest })}</p>
		<p class="{hint} font-mono">{t('Statics {statics} B, heap {heap} B, free {free} of {size} B', use)}</p>
	</div>
{/if}
