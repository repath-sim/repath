<script module lang="ts">
	import type { Frame } from '$lib/decode/decode';

	/** What the panel gives the plot to draw under the logic lanes. */
	export interface DecodeLayer {
		/** The name of each lane. */
		names: string[];
		/** Draw one of the lanes; `colour` reads a theme token. */
		draw(
			ctx: CanvasRenderingContext2D,
			row: number,
			place: {
				top: number;
				height: number;
				from: number;
				to: number;
				toX: (t: number) => number;
				colour: (token: string) => string;
			}
		): void;
	}

	/** A pause between two looks at a running capture: the whole of it is read again each time. */
	const EVERY_MS = 250;
	/** The most rows listed: the newest. */
	const LISTED = 400;
	/** Rows drawn past each end of what is in sight. */
	const OVER = 8;
</script>

<script lang="ts">
	/**
	 * The logic analyzer: what to read and from which lines, and what was read.
	 *
	 * Loaded only when it is opened, with all that decodes: none of it is in the
	 * first download.
	 */
	import { t, tn } from '$lib/i18n';
	import { X } from '@lucide/svelte';
	import { tick, untrack } from 'svelte';
	import { Button, Pressable, Select } from '$lib/ui';
	import { app } from '$lib/state.svelte';
	import { chipOf } from '$lib/schematic/model';
	import { levelSignal } from '$lib/schematic/netlist';
	import { probePin } from '$lib/schematic/nets';
	import { formatWithUnit } from '$lib/units';
	import { BAUD_RATES, type Decoded } from '$lib/decode/decode';
	import { suggestDevices } from '$lib/decode/devices-suggest';
	import { allowed, colour, measured } from '$lib/decode/devices-text';
	import { drawBoxes } from '$lib/decode/draw';
	import { Reader } from '$lib/decode/reader';
	import { DEFAULT_DECODE, ROLES, type DecodeSettings, type Protocol, type Role } from '$lib/decode/settings';
	import { suggest, wiredFirst, type Suggestion } from '$lib/decode/suggest';
	import { listText, listTimes } from '$lib/decode/text';

	type Props = {
		/** What the plot is to draw of it; null while there is nothing. */
		layer: DecodeLayer | null;
		/** Take the plot to a frame. */
		onjump: (from: number, to: number) => void;
	};

	let { layer = $bindable(), onjump }: Props = $props();

	const names = $derived<Record<Protocol, string>>({ i2c: 'I²C', spi: 'SPI', uart: 'UART', onewire: '1-Wire', dht: 'DHT', ws2812: 'WS2812', servo: t('Servo') });
	const required: Partial<Record<Role, true>> = { scl: true, sda: true, sck: true, dq: true, data: true, din: true, sig: true };

	const settings = $derived(app.decoder ?? DEFAULT_DECODE);
	const protocol = $derived(settings.protocol);

	function change(next: Partial<DecodeSettings>) {
		app.decoder = { ...settings, ...next };
		selected = null;
		held = null;
	}

	/** Every net with a logic signal, by the pin that names it for good. */
	const nets = $derived.by(() =>
		app.compiled.connectivity.nets.flatMap((net) => {
			const signal = app.compiled.names.get(net.index)?.digital;
			// A chip's own pin is the shortest name of a bus, and the one on the board.
			const pin = net.pins.find((ref) => chipOf(ref.instance.kind)) ?? net.pins[0];
			if (!signal || !pin || net.isGround) return [];
			const label = `${pin.instance.name}.${pin.pin.name}`;
			return [{ value: probePin(pin.instance.id, pin.pin.name), label, net: net.index }];
		})
	);

	/** The entry of `nets` a probe handle is on. */
	function onNet(key: string | undefined): string {
		if (!key) return '';
		const signal = app.signalOfProbe(key);
		return nets.find((n) => levelSignal(app.compiled.names.get(n.net)) === signal)?.value ?? '';
	}

	/** A TX with nothing on it, taken after the run stopped: that run has no edges of it. */
	const unrecorded = $derived(protocol === 'uart' ? app.unrecorded(settings.lines.tx) : null);
	const suggestions = $derived(
		[...suggest(app.schematic.instances, app.compiled.connectivity), ...suggestDevices(app.schematic.instances, app.compiled.connectivity)].sort(wiredFirst)
	);

	/** Read these lines, and put them on the scope so their edges are under what is read. */
	function read(chosen: Protocol, lines: DecodeSettings['lines'], rest: Partial<DecodeSettings> = {}) {
		app.plot(Object.values(lines));
		change({ ...rest, protocol: chosen, lines });
	}

	const take = (s: Suggestion) => read(s.protocol, s.lines, s.settings);

	/** A protocol picked by name takes the lines suggested for it, where there are any. */
	function pick(chosen: Protocol) {
		if (chosen === protocol) return;
		const found = suggestions.find((s) => s.protocol === chosen);
		read(chosen, found?.lines ?? {}, found?.settings);
	}

	function setLine(role: Role, value: string) {
		const lines = { ...settings.lines };
		if (value) lines[role] = value;
		else delete lines[role];
		read(protocol!, lines);
	}

	let decoded = $state.raw<Decoded | null>(null);
	/** Where the list starts, where that is not where the run did. */
	let late = $state<number | null>(null);
	/** Whether the lines move, which with nothing read is the middle of an I²C transfer. */
	let moving = $state(false);

	let reader: Reader | null = null;
	let readerOf = '';

	/**
	 * The reader brought up to the run as it is now. It goes on from where it
	 * was, so the plot takes it for every picture: what is on screen is read.
	 */
	function look(): Reader | null {
		const result = app.result;
		const now = app.decoder;
		if (!result || !now?.protocol || result.time.length === 0) return null;
		const key = JSON.stringify(now);
		if (!reader || key !== readerOf) {
			reader = new Reader(now);
			readerOf = key;
		}
		return reader.read(result, app.capture, (role) => {
			const line = now.lines[role];
			return line ? app.signalOfProbe(line) : undefined;
		});
	}

	/** Bring the list up to the run: not at every picture, being for reading. */
	function run() {
		const seen = look();
		late = seen && seen.from > 0 ? seen.from : null;
		moving = seen?.moving ?? false;
		const rows = seen?.rows.map(({ name, frames }) => ({ name, frames })) ?? [];
		decoded = seen
			? { rows, errors: rows.reduce((sum, row) => sum + row.frames.filter((f) => f.error).length, 0), baud: seen.baud }
			: null;
		// Another run: what was held to be read is of the one before.
		const newest = Math.max(0, ...rows.map((row) => row.frames.at(-1)?.from ?? 0));
		if (held && newest < (held.at(-1)?.frame.from ?? 0)) held = null;
	}

	let last = 0;
	let waiting: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		void [app.result, app.decoder];
		untrack(() => {
			clearTimeout(waiting);
			const wait = app.playing ? Math.max(0, last + EVERY_MS - performance.now()) : 0;
			waiting = setTimeout(() => {
				last = performance.now();
				run();
			}, wait);
		});
	});
	$effect(() => () => clearTimeout(waiting));

	/** The frame picked in the list, by where it starts: a new look makes new objects. */
	let selected = $state<{ row: string; from: number } | null>(null);

	// The lanes, by name: the plot draws them again when these change, when what is
	// picked does, and with each picture of its own, not with each look of the list.
	const lanes = $derived((decoded?.rows ?? []).map((row) => row.name).join());
	$effect(() => {
		const names = lanes ? (lanes.split(',') as Decoded['rows'][number]['name'][]) : [];
		const chosen = selected;
		const read = protocol;
		void app.decoder;
		layer =
			read && names.length > 0
				? {
						names,
						draw(ctx, index, place) {
							const row = look()?.rows[index];
							if (!row) return;
							drawBoxes({
								...place,
								ctx,
								frames: row.frames,
								protocol: read,
								selected: chosen?.row === row.name ? (row.frames.find((f) => f.from === chosen.from) ?? null) : null
							});
						}
					}
				: null;
	});
	$effect(() => () => (layer = null));

	type Entry = { row: string; frame: Frame };
	/** What is listed: the bytes, and not the marks of a transfer. */
	const listed = $derived.by(() => {
		const out: Entry[] = [];
		for (const row of decoded?.rows ?? []) {
			for (const frame of row.frames) {
				if (frame.kind !== 'start' && frame.kind !== 'restart' && frame.kind !== 'stop') {
					out.push({ row: row.name, frame });
				}
			}
		}
		out.sort((a, b) => a.frame.from - b.frame.from);
		return out;
	});
	const faults = $derived(listed.filter((entry) => entry.frame.error));
	/**
	 * The rows held still while they are being read: from when one is picked or
	 * the list is scrolled back, until it is scrolled to its end or the run goes on.
	 * Without it the list follows the newest.
	 */
	let held = $state.raw<Entry[] | null>(null);
	const shown = $derived(held ?? listed.slice(-LISTED));
	const times = $derived(listTimes(shown));
	const two = $derived((decoded?.rows.length ?? 0) > 1);

	let list = $state<HTMLElement>();

	/** Where the list was scrolled to: up from there is the reader's doing. */
	let scrolledTo = $state(0);
	/** How much of the list is in sight, and the height of a row, which the reader's text size sets. */
	let height = $state(0);
	let rowHeight = $state(18);
	// Only the rows in sight are drawn: all of them, made anew with each look at a
	// running bus, held the page for two frames four times a second.
	const inSight = $derived(Math.ceil(height / rowHeight) + 1);
	/** The scroll of the list's end, where it is while the newest is followed. */
	const end = $derived(Math.max(0, shown.length * rowHeight - height));
	const first = $derived(Math.max(0, Math.floor((held === null ? end : Math.min(scrolledTo, end)) / rowHeight) - OVER));
	const drawn = $derived(shown.slice(first, first + inSight + 2 * OVER));
	$effect(() => {
		void [shown, height, rowHeight];
		const row = list?.querySelector<HTMLElement>('li[aria-setsize]')?.offsetHeight;
		if (row) rowHeight = row;
		if (held !== null || !list) return;
		list.scrollTop = list.scrollHeight;
		scrolledTo = list.scrollTop;
	});
	// A run that goes on again is followed again.
	$effect(() => {
		if (app.playing) untrack(() => (held = null));
	});

	const atEnd = () => !!list && list.scrollHeight - list.scrollTop - list.clientHeight < 4;

	function scrolled() {
		if (!list) return;
		if (atEnd()) held = null;
		else if (list.scrollTop < scrolledTo) held ??= shown;
		scrolledTo = list.scrollTop;
	}

	/** Held still, the list outlives the edges: a row of those cannot be gone to. */
	const gone = (entry: Entry) => late !== null && entry.frame.from < late;

	function go(entry: Entry) {
		if (gone(entry)) return;
		held ??= shown;
		selected = { row: entry.row, from: entry.frame.from };
		onjump(entry.frame.from, entry.frame.to);
	}

	/** The fault after the one picked, round and round. */
	async function nextFault() {
		const there = faults.filter((f) => !gone(f));
		const after = there.find((f) => f.frame.from > (selected?.from ?? -1)) ?? there[0];
		if (!after) return;
		go(after);
		if (!held!.some((entry) => entry.frame.from === after.frame.from && entry.row === after.row)) {
			const at = listed.indexOf(after);
			held = listed.slice(Math.max(0, at - LISTED / 2), at + LISTED / 2);
		}
		await tick();
		const at = held!.findIndex((entry) => entry.frame.from === after.frame.from && entry.row === after.row);
		if (list) list.scrollTop = Math.min(at * rowHeight, Math.max(list.scrollTop, (at + 1) * rowHeight - list.clientHeight));
	}

	const PROTOCOLS: readonly Protocol[] = ['i2c', 'spi', 'uart', 'onewire', 'dht', 'ws2812', 'servo'];
	const sensors = [
		{ value: 'dht22', label: 'DHT22' },
		{ value: 'dht11', label: 'DHT11' }
	];
	/** What was out of time in the frame picked: the data sheet's limits, under the list. */
	const picked = $derived(
		selected && shown.find((e) => e.row === selected!.row && e.frame.from === selected!.from)?.frame.measured
	);

	const modes = [0, 1, 2, 3].map((m) => ({ value: String(m), label: t('Mode {mode}', { mode: m }) }));
	const orders = $derived([
		{ value: 'msb', label: t('MSB first') },
		{ value: 'lsb', label: t('LSB first') }
	]);
	const bauds = $derived([
		{ value: '0', label: decoded?.baud && settings.baud === 0 ? t('Auto: {baud}', { baud: decoded.baud }) : t('Auto baud') },
		...BAUD_RATES.map((b) => ({ value: String(b), label: String(b) }))
	]);
	const widths = [5, 6, 7, 8, 9].map((b) => ({ value: String(b), label: t('{bits} data', { bits: b }) }));
	const parities = $derived([
		{ value: 'none', label: t('No parity') },
		{ value: 'even', label: t('Even parity') },
		{ value: 'odd', label: t('Odd parity') }
	]);
	const stops = $derived([
		{ value: '1', label: t('1 stop') },
		{ value: '2', label: t('2 stops') }
	]);
</script>

<section
	class="flex min-h-0 w-64 flex-col gap-1.5 border-s border-border p-2 text-2xs"
	aria-label={t('Decoder')}
>
	<div class="flex flex-wrap items-center gap-1">
		{#each PROTOCOLS as p (p)}
			<Button size="sm" class="h-6 px-1.5 narrow:hidden" active={protocol === p} aria-pressed={protocol === p} onclick={() => pick(p)}>
				{names[p]}
			</Button>
		{/each}
		<!-- On a phone seven buttons take two rows of a short panel. -->
		<span class="hidden narrow:block">
			<Select
				size="sm"
				class="h-7 px-2"
				items={[...(protocol ? [] : [{ value: '', label: t('Protocol') }]), ...PROTOCOLS.map((p) => ({ value: p, label: names[p] }))]}
				value={protocol ?? ''}
				onChange={(p) => p && pick(p as Protocol)}
				aria-label={t('Protocol')}
			/>
		</span>
		<Button size="sm" class="ms-auto h-6 px-1 narrow:min-w-[44px]" onclick={() => (app.decoder = null)} title={t('Close the decoder')} aria-label={t('Close the decoder')}>
			<X />
		</Button>
	</div>

	{#if !protocol}
		{#if suggestions.length > 0}
			<p class="m-0 text-muted">{t('Buses in this circuit')}</p>
			{#each suggestions as s (s.protocol + Object.values(s.lines).join())}
				<Button size="sm" class="h-auto justify-start gap-2 py-1 text-start" onclick={() => take(s)}>
					<strong>{names[s.protocol]}</strong>
					<span class="font-mono text-3xs text-muted">{s.pins}</span>
				</Button>
			{/each}
		{:else}
			<p class="m-0 text-muted">{t('No bus found. Select a protocol, then its lines.')}</p>
		{/if}
	{:else}
		<div class="grid grid-cols-2 gap-1">
			{#each ROLES[protocol] as role (role)}
				<span class="flex min-w-0 items-center gap-1">
					<span class="w-8 shrink-0 font-mono text-3xs text-muted">{role.toUpperCase()}</span>
					<Select
						size="sm"
						class="h-6 px-1.5"
						items={required[role] ? nets : [{ value: '', label: t('None'), net: -1 }, ...nets]}
						value={onNet(settings.lines[role])}
						onChange={(value) => setLine(role, value)}
						aria-label={t('Line {role}', { role: role.toUpperCase() })}
					/>
				</span>
			{/each}
			{#if protocol === 'dht'}
				<Select size="sm" class="h-6 px-1.5" items={sensors} value={settings.sensor ?? 'dht22'} onChange={(v) => change({ sensor: v as DecodeSettings['sensor'] })} aria-label={t('Sensor')} />
			{/if}
		</div>
		{#if protocol === 'spi'}
			<div class="flex flex-wrap items-center gap-1">
				<Select size="sm" class="h-6 px-1.5" items={modes} value={String(settings.mode)} onChange={(v) => change({ mode: Number(v) as DecodeSettings['mode'] })} aria-label={t('SPI mode')} />
				<Select size="sm" class="h-6 px-1.5" items={orders} value={settings.order} onChange={(v) => change({ order: v as DecodeSettings['order'] })} aria-label={t('Bit order')} />
			</div>
		{:else if protocol === 'uart'}
			<div class="flex flex-wrap items-center gap-1">
				<Select size="sm" class="h-6 px-1.5" items={bauds} value={String(settings.baud)} onChange={(v) => change({ baud: Number(v) })} aria-label={t('Baud rate')} />
				<Select size="sm" class="h-6 px-1.5" items={widths} value={String(settings.bits)} onChange={(v) => change({ bits: Number(v) })} aria-label={t('Data bits')} />
				<Select size="sm" class="h-6 px-1.5" items={parities} value={settings.parity} onChange={(v) => change({ parity: v as DecodeSettings['parity'] })} aria-label={t('Parity')} />
				<Select size="sm" class="h-6 px-1.5" items={stops} value={String(settings.stop)} onChange={(v) => change({ stop: Number(v) as DecodeSettings['stop'] })} aria-label={t('Stop bits')} />
			</div>
		{/if}

		{#if faults.length > 0}
			<Button size="sm" class="h-6 justify-start text-danger" onclick={nextFault} title={t('Go to the next error')}>
				{tn(faults.length, '{count} error', '{count} errors')}
			</Button>
		{/if}

		{#if late !== null}
			<p class="m-0 text-3xs text-muted">
				{t('The list starts at {time}. There are no older edges.', { time: formatWithUnit(late, 's', 3) })}
			</p>
		{/if}

		{#if listed.length === 0}
			<p class="m-0 text-muted" role="status">
				{unrecorded
					? t('This run did not record {pin}. Press Restart to record it.', { pin: unrecorded })
					: moving
						? t('Waiting for the start of the next transfer.')
						: app.running
							? t('Nothing decoded.')
							: t('Nothing decoded. Run the circuit.')}
			</p>
		{:else}
			<ol
				class="listing m-0 min-h-0 flex-1 list-none overflow-y-auto p-0 font-mono"
				bind:this={list}
				bind:clientHeight={height}
				onscroll={scrolled}
				onwheel={(event) => {
					if (event.deltaY > 0 && atEnd()) held = null;
				}}
				aria-label={t('Decoded bytes')}
			>
				<li aria-hidden="true" style:height="{first * rowHeight}px"></li>
				{#each drawn as entry, index (entry.row + entry.frame.from)}
					{@const on = selected?.row === entry.row && selected.from === entry.frame.from}
					<li aria-setsize={shown.length} aria-posinset={first + index + 1}>
						<Pressable
							class="flex w-full cursor-pointer gap-2 rounded border-0 px-1 py-px text-start font-mono whitespace-pre outline-none hover:bg-hover focus-visible:focus-ring {on ? 'bg-hover' : 'bg-transparent'} {entry.frame.error ? 'text-danger' : 'text-fg'} {gone(entry) ? 'opacity-50' : ''}"
							aria-current={on}
							disabled={gone(entry)}
							focusableWhenDisabled
							onclick={() => go(entry)}
						>
							<span class="text-muted">{times[first + index]}</span>
							{#if two}<span class="text-muted">{entry.row}</span>{/if}
							{#if entry.frame.item?.is === 'pixel'}
								<span class="size-2.5 shrink-0 self-center rounded-xs border border-border" style:background={colour(entry.frame.item.rgb)} aria-hidden="true"></span>
							{/if}
							<span>{listText(entry.frame, protocol)}</span>
						</Pressable>
					</li>
				{/each}
				<li aria-hidden="true" style:height="{(shown.length - first - drawn.length) * rowHeight}px"></li>
			</ol>
			{#if picked}
				<p class="m-0 text-3xs text-danger" role="status">
					{t('{measured}. Permitted: {range}.', { measured: measured(picked), range: allowed(picked) })}
				</p>
			{/if}
		{/if}
	{/if}
</section>
