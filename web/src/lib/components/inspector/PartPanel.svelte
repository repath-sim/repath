<script lang="ts">
	import { ChevronRight, RotateCw, Trash2 } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import NotLoaded from '$lib/components/NotLoaded.svelte';
	import { t, tn } from '$lib/i18n';
	import Message from '$lib/i18n/Message.svelte';
	import { partName } from '$lib/parts/library';
	import { Button, Disclosure } from '$lib/ui';
	import { chipName, mcuBlock } from '$lib/schematic/chip-kinds';
	import { ledRating } from '$lib/schematic/led';
	import { BUZZER_KIND } from '$lib/schematic/buzzer';
	import { pinKey } from '$lib/schematic/nets';
	import { DHT_KIND, DHT_SUPPLY, dhtModel } from '$lib/schematic/dht22';
	import { DS18B20_KIND, DS_SUPPLY, dsAddress, dsSerial } from '$lib/schematic/ds18b20';
	import { OLED_COLUMNS, OLED_KIND, OLED_ROWS, OLED_SUPPLY, oledCount } from '$lib/schematic/oled';
	import { PIXELS_KIND, PIXEL_SUPPLY } from '$lib/schematic/ws2812';
	import { isServo, MAX_PULSE_US, MIN_PULSE_US } from '$lib/schematic/servo';
	import {
		chipOf,
		definitionFor,
		isAdvanced,
		isParamVisible,
		paramValue,
		RESISTOR_RATING,
		type Instance
	} from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import { footprintOf, turnOf } from '$lib/breadboard/footprints';
	import { formatWithUnit } from '$lib/units';
	import PartIcon from '../palette/PartIcon.svelte';
	import BlockPanel from './BlockPanel.svelte';
	import NameField from './NameField.svelte';
	import { mcuPanel } from './mcu-panel.svelte';
	import BusPanel from './BusPanel.svelte';
	import BuzzerPanel from './BuzzerPanel.svelte';
	import { MASTER_KINDS } from '$lib/schematic/adapter';
	import HandPanel from './HandPanel.svelte';
	import InstrumentPanel from './InstrumentPanel.svelte';
	import { HAND_KINDS } from '$lib/schematic/hands';
	import { INSTRUMENT_KINDS } from '$lib/schematic/instruments';
	import CurrentLeads from './CurrentLeads.svelte';
	import { probedPins } from '$lib/current';
	import MemoryContents from './MemoryContents.svelte';
	import ParamField from './ParamField.svelte';
	import SpiceCard from './SpiceCard.svelte';
	import { hint } from './styles';

	let { instance }: { instance: Instance } = $props();

	const def = $derived(definitionFor(instance));
	/** The leads whose current can go on the scope. */
	const currentLeads = $derived(
		app.depth > 0
			? []
			: probedPins(instance, app.compiled).map((pin) => [{ instance: instance.id, pin }])
	);

	const shown = $derived(
		def.params.filter((param) => !param.hidden && !param.own && isParamVisible(param, instance.params))
	);
	const essential = $derived(shown.filter((param) => !isAdvanced(param)));
	const advanced = $derived(shown.filter(isAdvanced));
	/** Advanced values somebody changed: counted on the fold, so a folded change is not a hidden one. */
	const changed = $derived(
		advanced.filter((param) => paramValue(instance, param) !== param.default).length
	);

	const MORE_KEY = 'repath.moreSettings';
	let more = $state(read());
	function read(): boolean {
		try {
			return localStorage.getItem(MORE_KEY) === 'open';
		} catch {
			return false;
		}
	}
	function toggleMore() {
		more = !more;
		try {
			localStorage.setItem(MORE_KEY, more ? 'open' : 'closed');
		} catch {
			// Stays as it is for this tab.
		}
	}

	/** How many of the times a part was operated the inspector names. */
	const LAST_OPERATIONS = 5;
	/**
	 * How many times this part was operated by hand during the run that is
	 * going, and when the last few of those were. Only the last few: the whole
	 * list grew by a line a press and was set out again on each one.
	 */
	const operated = $derived(app.operationCount(instance.id));
	const lastOperations = $derived(app.operationsOf(instance.id).slice(-LAST_OPERATIONS));
	const times = $derived(lastOperations.map((time) => formatWithUnit(time, 's', 3)).join(', '));

	/** Whether every pin lands on the same net. */
	const shorted = $derived.by(() => {
		if (def.pins.length < 2) return false;
		const nets = new Set(
			def.pins.map((pin) => app.compiled.connectivity.netOfPin.get(pinKey(instance.id, pin.name)))
		);
		return nets.size === 1 && !nets.has(undefined);
	});

	/** What the part takes, or gives, on average. */
	const power = $derived.by(() => {
		const watts = app.powerOf(instance);
		if (watts === null) return null;
		const rating = instance.kind === 'resistor' ? Number(instance.params.rating ?? RESISTOR_RATING) : null;
		return { watts, rating };
	});

	/** What an LED is carrying right now, or null if that is not a question. */
	const lit = $derived.by(() => {
		if (instance.kind !== 'led') return null;
		const current = app.currentThrough(instance.name);
		if (current === null) return null;
		const rated = ledRating(instance);
		const flowing = Math.max(current, 0);
		return { current: flowing, rated, percent: Math.round((flowing / rated) * 1000) / 10 };
	});

	/**
	 * Where a servo's horn is at the playback instant, and the pulse that put
	 * it there, or null with no run to say. Kept beside the drawing because a
	 * horn a few degrees off reads the same as one on target, and because a
	 * pulse the servo ignored leaves it looking as if nothing had been sent.
	 */
	const servo = $derived.by(() => {
		if (!isServo(instance.kind)) return null;
		const frame = app.servoAt(instance.name);
		if (!frame) return null;
		return { ...frame, current: app.currentThrough(instance.name) };
	});

	/** What addressable LEDs are at, with what a drawing of dark ones cannot say: why. */
	const pixels = $derived.by(() => {
		if (instance.kind !== PIXELS_KIND) return null;
		const frame = app.pixelsAt(instance.name);
		if (!frame) return null;
		return { ...frame, on: frame.colours.filter((colour) => colour !== 0).length, current: app.currentThrough(instance.name) };
	});

	/** What a DHT22 last said, and why it did not answer when it did not. */
	const dht = $derived(instance.kind === DHT_KIND ? app.dhtAt(instance.name) : null);

	/** What a sketch reads from a DS18B20, and why it does not when it does not. */
	const ds = $derived(instance.kind === DS18B20_KIND ? app.dsAt(instance.name) : null);

	/** What an OLED shows, and why a dark one is dark. */
	const oled = $derived.by(() => {
		if (instance.kind !== OLED_KIND) return null;
		const frame = app.oledAt(instance.name);
		return frame && { ...frame, lit: oledCount(frame.pixels), current: app.currentThrough(instance.name) };
	});

	const takesCard = $derived(def.params.some((param) => param.key === 'spice'));
	/** A memory somebody programs, whose contents are edited as text. */
	const programmable = $derived.by(() => {
		const chip = chipOf(instance.kind);
		return chip?.contents ? chip : null;
	});
	/** A microcontroller, whose program is loaded rather than typed. */
	const runsProgram = $derived.by(() => {
		const chip = chipOf(instance.kind);
		return chip !== undefined && mcuBlock(chip) !== undefined;
	});
	// Each microcontroller selected asks again, if its panel did not come.
	$effect(() => {
		void instance.id;
		if (runsProgram) untrack(() => void mcuPanel.open());
	});
</script>

<div class="flex flex-col gap-3">
	<header class="flex items-center gap-2">
		<span class="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-canvas [--symbol-stroke:var(--symbol)]">
			<PartIcon kind={instance.kind} class="h-[24px] w-[32px]" />
		</span>
		<div class="flex min-w-0 flex-1 flex-col">
			<NameField
				prominent
				value={instance.name}
				commit={(raw) => app.rename(instance.id, raw)}
				disabled={app.locked}
				aria-label={t('Reference designator')}
			/>
			<span class="truncate px-1 text-2xs text-muted">{instance.params.family ? chipName(chipOf(instance.kind)!, String(instance.params.family)) : partName(def)}</span>
		</div>
	</header>

	<!--
		A block is a circuit in a box, and the box is what is edited here. What is
		inside is edited by opening the box up.
	-->
	{#if app.selectedBlock}
		<BlockPanel boxed={app.selectedBlock} />
	{/if}

	<!-- The meter's reading stands over its settings, as its glass does over its dial. -->
	{#if INSTRUMENT_KINDS.has(instance.kind)}
		<InstrumentPanel {instance} />
	{/if}

	{#if HAND_KINDS.has(instance.kind)}
		{#key instance.id}
			<HandPanel {instance} />
		{/key}
	{/if}

	{#if essential.length > 0}
		<div class="flex flex-col gap-2.5">
			{#each essential as param (instance.id + ':' + param.key)}
				<ParamField id={instance.id} {param} value={paramValue(instance, param)} />
			{/each}
		</div>
	{/if}

	{#if app.compiled.drawingLevels?.has(instance.id)}
		<p class={hint}>{t('Uses the drawing’s logic family: its supply is not a fixed voltage.')}</p>
	{/if}

	{#if advanced.length > 0}
		<section>
			<Disclosure
				open={more}
				onOpenChange={toggleMore}
				class="flex flex-col gap-2.5"
				triggerClass="flex w-full cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-start text-2xs text-muted hover:text-fg"
				panelClass="flex flex-col gap-2.5"
			>
				{#snippet trigger()}
					<ChevronRight class="size-3 transition-transform {more ? 'rotate-90' : ''}" />
					{t('More settings')}
					<span class="font-mono opacity-70">({advanced.length})</span>
					{#if changed > 0 && !more}
						<span class="ms-auto rounded bg-accent/15 px-1.5 text-3xs text-accent">
							{tn(changed, '{count} changed', '{count} changed')}
						</span>
					{/if}
				{/snippet}
				{#each advanced as param (instance.id + ':' + param.key)}
					<ParamField id={instance.id} {param} value={paramValue(instance, param)} />
				{/each}
			</Disclosure>
		</section>
	{/if}

	{#if MASTER_KINDS.has(instance.kind)}
		<BusPanel {instance} />
	{/if}

	<!--
		What has been done to this part during the run that is going. The field
		above says where it *starts*, which reads as a contradiction against a
		switch sitting closed on the drawing until the operations are named.
	-->
	{#if operated > 0}
		<p class={hint}>
			{operated > lastOperations.length
				? tn(
						operated,
						'Operated {count} time in this run, last at {times}. The next run starts from the position above.',
						'Operated {count} times in this run, last at {times}. The next run starts from the position above.',
						{ times }
					)
				: tn(
						operated,
						'Operated once in this run, at {times}. The next run starts from the position above.',
						'Operated {count} times in this run, at {times}. The next run starts from the position above.',
						{ times }
					)}
		</p>
	{/if}

	<!--
		Why an LED is not lighting is the question this readout exists to answer.
		Brightness is not linear in current, so a part carrying a fiftieth of its
		rating is very nearly dark; saying the number turns guessing into arithmetic.
	-->
	{#if lit}
		<p class="{hint} rounded-md border border-border bg-canvas px-2 py-1.5">
			<Message text={'{current}, {percent}% of the {rated} rating.'} percent={lit.percent} rated={formatWithUnit(lit.rated, 'A')}>
				{#snippet current()}<strong class="text-fg">{formatWithUnit(lit.current, 'A')}</strong>{/snippet}
			</Message>
			{#if shorted}
				{app.onBoard
					? t('No current: both legs are joined.')
					: t('No current: a wire crosses both pins. End the wire on each pin.')}
			{:else if lit.percent < 5}
				{t('Too little current to light. Check the voltage across the series resistor.')}
			{/if}
		</p>
	{/if}

	{#if power}
		<p class="{hint} rounded-md border border-border bg-canvas px-2 py-1.5">
			{#if power.rating !== null}
				{t('{power} average, {percent}% of the {rating} rating.', {
					power: formatWithUnit(power.watts, 'W'),
					percent: Math.round((power.watts / power.rating) * 100),
					rating: formatWithUnit(power.rating, 'W')
				})}
			{:else if power.watts < 0}
				{t('Delivers {power} average.', { power: formatWithUnit(-power.watts, 'W') })}
			{:else}
				{t('Takes {power} average.', { power: formatWithUnit(power.watts, 'W') })}
			{/if}
		</p>
	{/if}

	{#if servo}
		<p class="{hint} rounded-md border border-border bg-canvas px-2 py-1.5">
			{#snippet angle()}<strong class="text-fg">{servo.angle.toFixed(1)}°</strong>{/snippet}
			{#if servo.speed !== null}
				{@const speed = `${Math.round(Math.abs(servo.speed) / 6)} r/min`}
				{#if servo.speed > 0}
					{t('Turning counterclockwise at {speed}.', { speed })}
				{:else if servo.speed < 0}
					{t('Turning clockwise at {speed}.', { speed })}
				{:else}
					{t('Stopped.')}
				{/if}
			{:else if Math.abs(servo.angle - servo.target) > 0.05}
				<Message text={'Horn at {angle}, moving to {target}.'} {angle} target="{servo.target.toFixed(1)}°" />
			{:else}
				<Message text={'Horn at {angle}.'} {angle} />
			{/if}
			{#if !servo.pulse}
				<Message text={'No pulse on SIG. The Servo library sends one every 20 ms after {attach}.'}>
					{#snippet attach()}<code>attach()</code>{/snippet}
				</Message>
			{:else if servo.pulse.taken}
				{t('Last pulse {width} at {time}.', {
					width: formatWithUnit(servo.pulse.width, 's', 4),
					time: formatWithUnit(servo.pulse.at, 's', 4)
				})}
			{:else}
				{t('Pulse {width} at {time} ignored. Valid: {shortest}–{longest} µs, at least 3 ms after the previous pulse.', {
					width: formatWithUnit(servo.pulse.width, 's', 4),
					time: formatWithUnit(servo.pulse.at, 's', 4),
					shortest: MIN_PULSE_US,
					longest: MAX_PULSE_US
				})}
			{/if}
			{#if servo.current !== null}
				{t('{current} from VCC.', { current: formatWithUnit(Math.max(servo.current, 0), 'A') })}
			{/if}
		</p>
	{/if}

	{#if dht}
		<p class="{hint} rounded-md border border-border bg-canvas px-2 py-1.5">
			{#if !dht.powered}
				{t('No answer: the supply is not {least} V to {most} V.', DHT_SUPPLY)}
			{:else if dht.humidity === null}
				{t('No answer yet.')}
			{:else}
				{t('Last answer: {celsius} °C, {humidity} %. A change shows one answer later.', { celsius: dht.temperature ?? 0, humidity: dht.humidity })}
			{/if}
			{#if dht.soon > 0}
				{t('Asked too soon: {count}. Wait 2 s between reads, and 1 s after power-up.', { count: dht.soon })}
			{/if}
			{#if dht.short > 0}
				{t('Start too short: {count}. Hold DATA low for {ms} ms.', { count: dht.short, ms: dhtModel(instance.params).start })}
			{/if}
		</p>
	{/if}

	{#if instance.kind === DS18B20_KIND}
		<p class="{hint} rounded-md border border-border bg-canvas px-2 py-1.5">
			{#if ds}
				{#if !ds.powered}
					{t('No answer: the supply is not {least} V to {most} V.', DS_SUPPLY)}
				{:else if ds.resets === 0}
					{t('No answer yet.')}
				{:else if ds.measured === 0}
					{t('Reads 85 °C: not measured yet.')}
				{:else}
					{t('Reads {celsius} °C.', { celsius: ds.temperature })}
				{/if}
				{#if ds.measuring}
					{t('Measuring.')}
				{/if}
				{#if ds.starved > 0}
					{t('Measurements lost: {count}. DQ must be driven high while it measures.', { count: ds.starved })}
				{/if}
			{/if}
			{t('Address: {address}', { address: dsAddress(dsSerial(instance.id, instance.params.serial)) })}
		</p>
	{/if}

	{#if oled}
		<p class="{hint} rounded-md border border-border bg-canvas px-2 py-1.5">
			{#if !oled.powered}
				{t('Dark: the supply is not {least} V to {most} V.', OLED_SUPPLY)}
			{:else if !oled.on}
				{t('Dark: the program did not switch the display on.')}
			{:else if !oled.pump}
				{t('Dark: the charge pump is off. Send 8Dh, 14h, then AFh.')}
			{:else}
				{t('{lit} of {count} dots on, contrast {contrast} of 255.', { lit: oled.lit, count: OLED_COLUMNS * OLED_ROWS, contrast: oled.contrast })}
			{/if}
			{#if oled.current !== null}
				{t('{current} from VCC.', { current: formatWithUnit(Math.max(oled.current, 0), 'A') })}
			{/if}
		</p>
	{/if}

	{#if pixels}
		<p class="{hint} rounded-md border border-border bg-canvas px-2 py-1.5">
			{#if !pixels.powered}
				{t('Dark: the supply is not {least} V to {most} V.', PIXEL_SUPPLY)}
			{:else}
				{t('{on} of {count} LEDs on.', { on: pixels.on, count: pixels.colours.length })}
			{/if}
			{#if pixels.doubtful > 0}
				{t('Bits with wrong timing: {count}. High must be 220–380 ns for a 0 and 580–1000 ns for a 1.', { count: pixels.doubtful })}
			{/if}
			{#if pixels.current !== null}
				{t('{current} from VCC.', { current: formatWithUnit(Math.max(pixels.current, 0), 'A') })}
			{/if}
		</p>
	{/if}

	{#if programmable}
		{#key instance.id}
			<MemoryContents {instance} chip={programmable} />
		{/key}
	{/if}

	{#if runsProgram}
		{#key instance.id}
			{#if mcuPanel.view}
				{@const McuPanel = mcuPanel.view}
				<McuPanel {instance} />
			{:else if mcuPanel.failed}
				<p role="alert"><NotLoaded view={mcuPanel} said={t('Cannot load this view. Reload the page.')} /></p>
			{/if}
		{/key}
	{/if}

	{#if instance.kind === BUZZER_KIND}
		<BuzzerPanel {instance} />
	{/if}

	{#if takesCard}
		{#key instance.id}
			<SpiceCard {instance} label={def.label} />
		{/key}
	{/if}

	{#if currentLeads.length > 0}
		<CurrentLeads options={currentLeads} />
	{/if}

	<!-- The schematic drawn from a board and the 3D board are only looked at: a part is turned or taken away on the flat board. -->
	{#if !app.viewOnly}
		<div class="flex gap-1.5">
			<Button
				class="flex-1"
				disabled={app.locked || (app.onBoard && !footprintOf(instance.kind))}
				onclick={() => app.rotateSelection()}
				title={!app.onBoard ? t('Rotate 90°; wires follow') : turnOf(instance.kind) === 180 ? t('Turn end for end') : t('Turn a quarter turn, or swap the legs')}
			>
				<RotateCw /> {t('Rotate')} <kbd class="font-mono text-3xs text-muted">R</kbd>
			</Button>
			<Button class="flex-1 text-danger" disabled={app.locked} onclick={() => app.deleteSelection()}>
				<Trash2 /> {t('Delete')} <kbd class="font-mono text-3xs text-muted">{t('Del')}</kbd>
			</Button>
		</div>
	{/if}
</div>
