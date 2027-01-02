<!-- The value of the one part in the hand, to be typed over: read the way it is said, as on the drawing. -->
<script lang="ts">
	import { entryRefusal } from '$lib/entry';
	import { t } from '$lib/i18n';
	import type { Instance } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import { TextInput } from '$lib/ui';
	import { formatWithUnit, parseQuantity } from '$lib/units';

	/** `key` and `unit` of the value; the caller makes this again for another part. */
	let { part, key, unit }: { part: Instance; key: string; unit: string } = $props();

	const shown = $derived(formatWithUnit(Number(part.params[key]), unit));
	/** What is being typed, for the part it is typed for. */
	let draft: { id: string; key: string; unit: string; text: string } | null = null;

	function commit() {
		const typed = draft;
		draft = null;
		if (!typed) return;
		const value = parseQuantity(typed.text, typed.unit);
		const refusal = value === null ? entryRefusal(typed.text, typed.unit) : app.setParam(typed.id, typed.key, value);
		if (refusal) app.notice = refusal;
	}

	// A tap on another part takes the field away before it has lost the focus.
	$effect(() => commit);
</script>

<TextInput
	class="h-[44px] w-[84px] shrink-0 rounded-[10px] border border-border bg-canvas px-2 font-mono text-[16px] text-fg field"
	value={shown}
	disabled={!app.editable(part.id, key)}
	enterkeyhint="done"
	autocomplete="off"
	spellcheck="false"
	aria-label={t('Part value')}
	onfocus={(event) => event.currentTarget.select()}
	oninput={(event) => (draft = { id: part.id, key, unit, text: event.currentTarget.value })}
	onblur={(event) => {
		commit();
		event.currentTarget.value = shown;
	}}
	onkeydown={(event) => {
		if (event.key === 'Escape') draft = null;
		if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
		event.stopPropagation();
	}}
/>
