<script lang="ts" module>
	import type { LineEnding } from '$lib/schematic/serial';

	/**
	 * What each chip's monitor was last set to, by the converter it is on: the
	 * panel is rebuilt whenever the selection changes, and a monitor that forgot
	 * its baud rate every time would be set again on every look at it.
	 */
	const monitors = new Map<string, { baud: number; ending: LineEnding }>();
	/** The port each chip's monitor was last on. */
	const ports = new Map<string, number>();
	/** The chips whose plotter is open. */
	const plotted = new Set<string>();

	/** Which ports the numbered pins are, by the engine's name for the chip: those that run in order. */
	const PORT_PINS: Readonly<Record<string, readonly string[]>> = {
		atmega328p: ['D0–7 = PD0–7', 'D8–13 = PB0–5', 'A0–5 = PC0–5'],
		atmega2560: ['A0–7 = PF0–7', 'A8–15 = PK0–7', 'D22–29 = PA0–7', 'D37–30 = PC0–7', 'D49–42 = PL0–7'],
		attiny85: ['D0–4 = PB0–4', 'A1–3 = PB2, PB4, PB3']
	};
</script>

<script lang="ts">
	import { Bug, ChartLine, FileUp, SendHorizontal, X } from '@lucide/svelte';
	import Deferred from '$lib/components/Deferred.svelte';
	import { mcuListing, serialPlot } from '$lib/components/views.svelte';
	import { t, tr } from '$lib/i18n';
	import Message from '$lib/i18n/Message.svelte';
	import { Button, Select, TextArea, TextInput } from '$lib/ui';
	import { isUnsimulated, mcuFacts, mcuModel, mcuPin, unsimulatedMessage } from '$lib/schematic/chips-mcu';
	import type { Model } from '$lib/debugger/chips';
	import { readFirmware } from '$lib/schematic/firmware';
	import { chipOf, type Instance } from '$lib/schematic/model';
	import { programFormatOf } from '$lib/schematic/part-code';
	import { partsLoaded } from '$lib/part-loader.svelte';
	import {
		BAUD_RATES,
		DEFAULT_BAUD,
		DEFAULT_LINE_ENDING,
		LINE_ENDINGS,
		baudMismatch,
		serialPortName,
		usbSerialName
	} from '$lib/schematic/serial';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';
	import McuSketch, { compiledHere } from './McuSketch.svelte';
	import { fieldBox, fieldInput, hint, problem, sectionTitle } from './styles';

	/**
	 * A microcontroller's program, and what it has said while running.
	 *
	 * The program is the .hex file a toolchain writes, kept as text on the part
	 * the way an EEPROM keeps its contents, so it is saved and shared with the
	 * drawing. A Pico's is opened from a UF2 file, and kept as base64 of what
	 * that writes to the flash.
	 */
	let {
		instance,
		only
	}: {
		instance: Instance;
		/** One half of it, for a sheet on a phone: the program, or what is said on the serial port. */
		only?: 'code' | 'serial';
	} = $props();

	const chip = $derived(chipOf(instance.kind));
	const facts = $derived(mcuFacts(chip));
	const text = $derived(String(instance.params.firmware ?? ''));
	const loaded = $derived(text.trim() !== '');
	/** Given by the part's family where its program is not an AVR's, as a Pico's. */
	const format = $derived((partsLoaded(), programFormatOf(instance.kind)));
	const summary = $derived(loaded ? (format ? format.summary(text) : readFirmware(text, facts.flash)) : null);
	const log = $derived(app.mcuLogs[instance.name]);
	/** A run is going or has been, so there is a log to show, empty or not. */
	const ran = $derived(app.capture !== null);
	const unsimulated = $derived((log?.notices ?? []).filter((n) => isUnsimulated(n.peripheral)));
	/** What the program did that a real board would let pass in silence. */
	const circuit = $derived((log?.notices ?? []).filter((n) => !isUnsimulated(n.peripheral)));

	// The debugger of a program without its source comes with the first use of it.
	// It reads AVR instructions, so a Pico has none.
	const model = $derived(mcuModel(chip) as Model);
	const readable = $derived(loaded && !format && !summary?.problem);
	let listing = $state.raw<typeof import('./McuListing.svelte') | null>(null);
	const disassembling = $derived(readable && (listing?.isOpen(instance.id) ?? false));
	/** One compiled here is debugged from the sketch, by its lines. */
	const compiled = $derived(facts.compiles && compiledHere(instance.id, text));
	let unstarted = $state(false);
	$effect.pre(() => {
		// One opened before, on this chip or another, is there when the panel comes back.
		if (app.debugger && !listing) void loadListing();
	});
	async function loadListing() {
		listing = await mcuListing();
		return listing;
	}
	async function disassemble() {
		const [id, next] = [instance.id, text];
		unstarted = false;
		try {
			(await loadListing()).open(id, model, next);
		} catch {
			unstarted = true;
		}
	}

	let picker: HTMLInputElement | undefined = $state();
	let pasting = $state(false);
	let unreadable = $state<string | null>(null);

	async function load(file: File | undefined) {
		if (!file) return;
		unreadable = null;
		const id = instance.id;
		try {
			if (!format) {
				app.setParam(id, 'firmware', await file.text());
				return;
			}
			const read = await format.read(new Uint8Array(await file.arrayBuffer()));
			if (read.problem !== undefined) {
				unreadable = t('{file} could not be read: {reason}', { file: file.name, reason: tr(read.problem) });
				return;
			}
			app.setParam(id, 'firmware', read.text);
		} catch (cause) {
			unreadable = t('{file} could not be read: {reason}', {
				file: file.name,
				reason: cause instanceof Error ? cause.message : String(cause)
			});
		}
	}

	/** On the same timer as the memory contents, for the same reason. */
	let settling: ReturnType<typeof setTimeout> | undefined;

	// The monitor's input: what to send, and how, as the Arduino IDE has it.
	let typed = $state('');
	let baud = $state(DEFAULT_BAUD);
	let ending = $state<LineEnding>(DEFAULT_LINE_ENDING);
	let port = $state(0);
	let plotting = $state(false);
	/** Whose settings are showing: the panel can be handed another chip without being rebuilt. */
	let shown: string | null = null;
	$effect.pre(() => {
		if (instance.name === shown) return;
		shown = instance.name;
		const last = ports.get(instance.name) ?? 0;
		listen(last < facts.serial.length ? last : 0);
		plotting = plotted.has(instance.name);
	});
	function plot(on: boolean) {
		plotting = on;
		if (on) plotted.add(instance.name);
		else plotted.delete(instance.name);
	}
	function listen(to: number) {
		port = to;
		ports.set(instance.name, to);
		const remembered = monitors.get(usbSerialName(instance.name, to));
		baud = remembered?.baud ?? format?.baud ?? DEFAULT_BAUD;
		ending = remembered?.ending ?? DEFAULT_LINE_ENDING;
	}
	function choose(next: { baud?: number; ending?: LineEnding }) {
		baud = next.baud ?? baud;
		ending = next.ending ?? ending;
		monitors.set(usbSerialName(instance.name, port), { baud, ending });
	}
	/** A run to send into: going or paused, as long as it is still there. */
	const live = $derived(app.acquiring !== null && app.analysis === 'transient');
	const listening = $derived(log?.listening[port] ?? null);
	const garbled = $derived(listening !== null && baudMismatch(baud, listening, !!format));
	const baudItems = BAUD_RATES.map((rate) => ({
		value: String(rate),
		label: `${rate.toLocaleString('en')} baud`
	}));
	const endingItems = $derived(LINE_ENDINGS.map((e) => ({ value: e.id, label: tr(e.label) })));

	/** Which ports have sent something, as text: it is the same from frame to frame, so the open list is not drawn again under the pointer. */
	const heard = $derived(facts.serial.map((_, n) => (log?.text[n] ? '•' : '-')).join(''));
	/** A dot by each of those: a sketch may print on another than the one shown. */
	const portItems = $derived(
		facts.serial.map((_, n) => ({ value: String(n), label: heard[n] === '•' ? `${serialPortName(n)} •` : serialPortName(n) }))
	);

	function send() {
		if (app.sendSerial(instance.name, port, typed, ending, baud)) typed = '';
	}
</script>

{#if only === 'serial'}
	{#if !ran || !loaded}<p class={hint}>{loaded ? t('Press Run to simulate.') : t('No program. All pins are high-Z.')}</p>{/if}
{:else if disassembling && listing}
	<listing.default {instance} {model} />
{:else if facts.compiles}
	<McuSketch {instance} fill={only === 'code'} />
{/if}

{#if only !== 'serial'}
<section class="flex flex-col gap-1.5">
	<h3 class={sectionTitle}>{t('Program')}</h3>
	{#if !loaded}
		<p class={hint}>{format ? tr(format.empty) : t('No program. All pins are high-Z.')}</p>
	{:else if summary?.problem}
		<p class={problem} role="alert">{t('Not a valid program: {reason}.', { reason: summary.problem })}</p>
	{:else if summary}
		<p class={hint}>
			<Message text={'{used} of {available}.'} available={facts.flash.toLocaleString('en')}>
				{#snippet used()}<strong class="text-fg">{t('{size} bytes', { size: summary.bytes.toLocaleString('en') })}</strong>{/snippet}
			</Message>
		</p>
	{/if}
	{#if unreadable}<p class={problem} role="alert">{unreadable}</p>{/if}
	{#if unstarted}<p class={problem} role="alert">{t('Cannot load this view. Reload the page.')}</p>{/if}
	<div class="flex gap-1.5">
		<Button size="sm" onclick={() => picker?.click()}>
			<FileUp /> {format ? tr(format.open) : t('Load .hex')}
		</Button>
		{#if !format}
			<Button size="sm" variant="ghost" active={pasting} onclick={() => (pasting = !pasting)}>
				{t('Paste')}
			</Button>
		{/if}
		{#if readable && !compiled && !disassembling}
			<Button size="sm" variant="ghost" onclick={disassemble} title={t('Stop at addresses and see the instructions')}>
				<Bug /> {t('Debug .hex')}
			</Button>
		{/if}
		{#if loaded}
			<Button
				size="sm"
				variant="ghost"
				class="ms-auto"
				onclick={() => app.setParam(instance.id, 'firmware', '')}
			>
				<X /> {t('Clear')}
			</Button>
		{/if}
	</div>
	<input
		bind:this={picker}
		type="file"
		accept={format?.accept ?? '.hex,.ihex,.ihx,text/plain'}
		class="hidden"
		aria-label={t('Program file')}
		onchange={(e) => {
			void load(e.currentTarget.files?.[0]);
			e.currentTarget.value = '';
		}}
	/>
	{#if pasting}
		<TextArea
			rows={4}
			spellcheck="false"
			placeholder=":100000000C9434000C943E000C943E000C943E0082 … :00000001FF"
			value={text}
			oninput={(e) => {
				const raw = e.currentTarget.value;
				const id = instance.id;
				clearTimeout(settling);
				settling = setTimeout(() => app.setParam(id, 'firmware', raw), 350);
			}}
			onblur={(e) => {
				clearTimeout(settling);
				app.setParam(instance.id, 'firmware', e.currentTarget.value);
			}}
			aria-label={t('Program as Intel HEX')}
			class="w-full resize-y rounded-control border border-border bg-canvas px-2 py-1.5 font-mono text-3xs leading-normal text-fg outline-none field"
		/>
	{/if}
	<p class={hint}>
		{#if format}
			{tr(format.note)}
		{:else if facts.compiles && model !== 'attiny85'}
			<Message
				text={'Or compile the sketch above. Intel HEX, no bootloader. Arduino IDE: Sketch → Export Compiled Binary, the {extension} without “with_bootloader”.'}
			>
				{#snippet extension()}<code>.hex</code>{/snippet}
			</Message>
		{:else}
			<Message text={'Intel HEX, no bootloader. Arduino IDE with ATTinyCore: Sketch → Export Compiled Binary, the {extension} file.'}>
				{#snippet extension()}<code>.hex</code>{/snippet}
			</Message>
		{/if}
	</p>
	<!-- A Pico's pins carry the names the program uses. -->
	{#if !format}
		<p class={hint}>
			{#each PORT_PINS[mcuModel(chip)] as pins, i (pins)}{i > 0 ? ' · ' : ''}<span class="whitespace-nowrap">{pins}</span>{/each}
		</p>
	{/if}
</section>
{/if}

{#if ran && loaded && circuit.length > 0}
	<section class="flex flex-col gap-1.5">
		<h3 class={sectionTitle}>{t('On the bus')}</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0">
			{#each circuit as notice (notice.peripheral)}
				<li class={hint}>
					<span class="text-fg">{unsimulatedMessage(notice.peripheral, chip)}</span>
					{t('First at {time}.', { time: formatWithUnit(notice.time, 's', 4) })}
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if ran && loaded && unsimulated.length > 0}
	<section class="flex flex-col gap-1.5">
		<h3 class={sectionTitle}>{t('Not simulated')}</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0">
			{#each unsimulated as notice (notice.peripheral)}
				<li class={hint}>
					<span class="text-fg">{unsimulatedMessage(notice.peripheral, chip)}</span>
					{t('First at {time}.', { time: formatWithUnit(notice.time, 's', 4) })}
				</li>
			{/each}
		</ul>
		<p class={hint}>{t('The program continues. These peripherals do not operate as on a real chip.')}</p>
	</section>
{/if}

<!-- A chip with no USART has no monitor; why it stopped is still said. -->
{#if ran && loaded && !summary?.problem && facts.serial.length === 0 && log?.fault}
	<p class={problem} role="alert">
		{t('Stopped at {time}: {reason}.', {
			time: formatWithUnit(log.fault.time, 's', 4),
			reason: log.fault.message
		})}
	</p>
{/if}

{#if only !== 'code' && ran && loaded && !summary?.problem && facts.serial.length > 0}
	<section class="flex flex-col gap-1.5 {only ? 'min-h-full shrink-0' : ''}">
		<div class="flex items-center justify-between gap-2">
			<h3 class={sectionTitle}>{t('Serial')}</h3>
			<div class="flex items-center gap-1.5">
				{#if facts.serial.length > 1}
					<Select size="sm" items={portItems} value={String(port)} onChange={(value) => listen(Number(value))} aria-label={t('Serial port')} />
				{/if}
				<Button size="sm" variant="ghost" active={plotting} aria-pressed={plotting} onclick={() => plot(!plotting)}>
					<ChartLine /> {t('Plot')}
				</Button>
			</div>
		</div>
		{#if log?.fault}
			<p class={problem} role="alert">
				{t('Stopped at {time}: {reason}.', {
					time: formatWithUnit(log.fault.time, 's', 4),
					reason: log.fault.message
				})}
			</p>
		{/if}
		{#if plotting}
			<!-- Loaded when asked for, as the plotter is on few runs. -->
			<Deferred view={serialPlot} class={problem} said={t('Cannot load this view. Reload the page.')}>
				{#snippet children(SerialPlot)}
					{#key `${instance.name}:${port}`}
						<SerialPlot text={log?.text[port] ?? ''} sent={log?.lines[port] ?? 0} />
					{/key}
				{/snippet}
			</Deferred>
		{/if}
		<!-- Turned over, so that the newest line stays in view with nothing scrolling it. -->
		<pre
			aria-label={t('Serial output')}
			class="m-0 flex {only
				? 'h-24 min-h-24 flex-1 text-ui'
				: 'max-h-40 min-h-12 text-3xs'} flex-col-reverse overflow-auto rounded-control border border-border bg-canvas px-2 py-1.5 font-mono leading-normal whitespace-pre-wrap break-all text-fg"><span class="mb-auto">{log?.text[port] ?? ''}</span></pre>
		<form
			class="flex gap-1.5"
			onsubmit={(e) => {
				e.preventDefault();
				send();
			}}
		>
			<label class={[fieldBox, 'min-w-0']}>
				<TextInput
					class={fieldInput}
					bind:value={typed}
					disabled={!live}
					placeholder={live ? t('Message') : t('Run the circuit to send')}
					aria-label={t('Serial input')}
					spellcheck="false"
					autocomplete="off"
				/>
			</label>
			<Button size="sm" type="submit" disabled={!live || (typed === '' && ending === 'none')}>
				<SendHorizontal /> {t('Send')}
			</Button>
		</form>
		<div class="flex flex-wrap gap-1.5">
			<Select
				size="sm"
				items={endingItems}
				value={ending}
				onChange={(value) => choose({ ending: value as LineEnding })}
				aria-label={t('Line ending')}
			/>
			<Select
				size="sm"
				items={baudItems}
				value={String(baud)}
				onChange={(value) => choose({ baud: Number(value) })}
				aria-label={t('Baud rate')}
			/>
		</div>
		{#if garbled && listening !== null}
			<p class={problem} role="alert">
				{t('The program listens at {listening} baud. Data sent at {baud} baud arrives garbled.', {
					listening: Math.round(listening).toLocaleString('en'),
					baud: baud.toLocaleString('en')
				})}
			</p>
		{:else if log && listening === null}
			<p class={hint}>{format ? tr(format.receiverOff) : t('Receiver off: input is ignored. {port}.begin() turns it on.', { port: serialPortName(port) })}</p>
		{/if}
		<p class={hint}>{t("Output: TX ({tx}), at the program's baud. Input: RX ({rx}), at the baud set here.", {
				tx: mcuPin(chip, facts.serial[port].tx),
				rx: mcuPin(chip, facts.serial[port].rx)
			})}</p>
	</section>
{/if}
