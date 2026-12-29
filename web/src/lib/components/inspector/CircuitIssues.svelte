<script lang="ts">
	import { say, t, tn } from '$lib/i18n';
	import Message from '$lib/i18n/Message.svelte';
	import { Pressable } from '$lib/ui';
	import { CircleX, Cpu, Flame, Info, TriangleAlert } from '@lucide/svelte';
	import { isUnsimulated, unsimulatedMessage } from '$lib/schematic/chips-mcu';
	import { burnoutKey } from '$lib/schematic/led';
	import { chipOf } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';

	/**
	 * What is wrong with the circuit as a whole, whatever is selected: parts
	 * that burnt out during the run, and wiring that cannot be what was meant.
	 *
	 * Not "loose ends" any more: a part shorted by a wire drawn past it is the
	 * opposite problem, and belongs in the same list.
	 */
	const SHOWN = 6;
	const warnings = $derived(app.warnings);
	/** A frequency sweep or a noise analysis taken with some of the logic unread. */
	const logicUnread = $derived(
		app.analysis === 'frequency'
			? !!app.acResult?.logicUnread
			: app.analysis === 'noise' && !!app.noiseResult?.traces.some((trace) => trace.run.logicUnread)
	);
	/**
	 * What is wrong on the breadboard, in its strips and holes. Each is marked
	 * on the board; hovering one here marks it in the accent, as hovering a
	 * net a failed solve names lights it, and a click selects what it is about.
	 */
	const mistakes = $derived(app.boardMistakes);
	// An entry that goes while hovered gets no pointerleave: its mark goes with it.
	$effect(() => {
		const hovered = app.hoverMistake;
		if (hovered !== null && !mistakes.some((m) => m.id === hovered)) app.hoverMistake = null;
	});
	const burnouts = $derived(app.burnouts);
	const overloads = $derived(app.overloads);
	const leds = $derived(burnouts.filter((b) => b.kind === 'led').length);
	const fuses = $derived(burnouts.filter((b) => b.kind === 'fuse').length);
	const reversed = $derived(burnouts.some((b) => b.cause === 'reverse'));
	const surged = $derived(burnouts.some((b) => b.cause === 'surge'));
	/** Microcontrollers whose CPU stopped during the run: shown whatever is selected. */
	const stopped = $derived(
		Object.entries(app.mcuLogs).flatMap(([name, log]) => (log.fault ? [{ name, ...log.fault }] : []))
	);
	/**
	 * Parts of a chip its program used that are not simulated. Not a fault —
	 * the program runs on — but what it reads from them is not what a real chip
	 * would read, and that is easy to take for a result.
	 */
	const notices = $derived(
		Object.entries(app.mcuLogs).flatMap(([name, log]) =>
			log.notices.map((notice) => ({ name, peripheral: notice.peripheral }))
		)
	);
	const chipNamed = (name: string) => chipOf(app.schematic.instances.find((instance) => instance.name === name)?.kind ?? '');
	const unsimulated = $derived(notices.filter((notice) => isUnsimulated(notice.peripheral)));
	/**
	 * What a program met on its bus that a real board would let pass in
	 * silence: an I²C address nobody answered, the usual reason a display
	 * stays blank.
	 */
	const unanswered = $derived(notices.filter((notice) => !isUnsimulated(notice.peripheral)));
	/**
	 * Where the last solve failed, in the drawing's own names. The same parts
	 * and nets are marked on the canvas; hovering a net here lights it the way
	 * hovering it there does, and a part's name selects it.
	 */
	const failure = $derived(app.failure);

	const burnt = ({ peak, rated, time }: (typeof burnouts)[number]) => ({
		peak: formatWithUnit(peak, 'A'),
		rated: formatWithUnit(rated, 'A'),
		time: formatWithUnit(time, 's')
	});
</script>

{#if failure}
	<section
		class="flex flex-col gap-1.5 rounded-md border border-danger/40 bg-danger/10 p-2"
		aria-label={t('Solve failure')}
	>
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-danger">
			<CircleX class="size-3.5" />
			{failure.kind === 'singular' ? t('Singular matrix') : t('No convergence')}
			{#if failure.time !== null && failure.time > 0}
				<span class="ms-auto font-mono text-3xs font-normal opacity-70"
					>{t('at {time}', { time: formatWithUnit(failure.time, 's') })}</span
				>
			{/if}
		</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0 text-2xs leading-snug text-strong">
			{#each failure.parts as id, i (id)}
				<li>
					<Pressable
						class="cursor-pointer border-0 bg-transparent p-0 text-start font-semibold text-fg hover:underline"
						onclick={() => (app.selection = [id])}>{failure.partNames[i]}</Pressable
					>
				</li>
			{/each}
			{#each failure.nets as net, i (net)}
				<li
					class="rounded-sm {app.hoverNet === net ? 'bg-hover' : ''}"
					onpointerenter={() => (app.hoverNet = net)}
					onpointerleave={() => (app.hoverNet = null)}
				>
					<Message text={'net {name}'}>
						{#snippet name()}<span class="font-mono text-fg">{failure.netLabels[i]}</span>{/snippet}
					</Message>
				</li>
			{/each}
		</ul>
		<p class="m-0 text-2xs text-muted">{say(failure.message)}</p>
	</section>
{/if}

{#if stopped.length > 0}
	<section class="flex flex-col gap-1.5 rounded-md border border-danger/40 bg-danger/10 p-2">
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-danger">
			<Cpu class="size-3.5" /> {t('Program stopped')}
		</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0 text-2xs leading-snug text-strong">
			{#each stopped as fault (fault.name)}
				<li>
					<Message text={'{name} stopped at {time}: {reason}.'} time={formatWithUnit(fault.time, 's')} reason={fault.message}>
						{#snippet name()}<strong class="text-fg">{fault.name}</strong>{/snippet}
					</Message>
				</li>
			{/each}
		</ul>
		<p class="m-0 text-2xs text-muted">
			{t('Usual causes: a program built for another chip, or a program that ran into erased flash.')}
		</p>
	</section>
{/if}

{#if burnouts.length > 0}
	<section class="flex flex-col gap-1.5 rounded-md border border-danger/40 bg-danger/10 p-2">
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-danger">
			<Flame class="size-3.5" />
			{fuses === burnouts.length ? t('Blown') : fuses === 0 ? t('Burnt out') : t('Burnt out and blown')}
		</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0 text-2xs leading-snug text-strong">
			{#each burnouts as burnout (burnoutKey(burnout))}
				<li>
					<strong class="text-fg">{burnout.name}</strong>: {burnout.cause === 'reverse'
						? t('Wrong way round. Failed at {time}.', burnt(burnout))
						: burnout.cause === 'surge'
							? t('Over its surge voltage. Failed at {time}.', burnt(burnout))
							: burnout.kind === 'fuse'
								? t('{peak} peak, {rated} rated. Blew at {time}.', burnt(burnout))
								: t('{peak} peak, {rated} rated. Burnt out at {time}.', burnt(burnout))}
				</li>
			{/each}
		</ul>
		<p class="m-0 text-2xs text-muted">
			{#if leds + fuses > 0}{t('Open circuit for the rest of the run.')}{/if}
			{#if leds > 0}{t('Add a series resistor.')}{/if}
			{#if fuses > 0}{t('Find the overcurrent before you fit a larger fuse.')}{/if}
			{#if reversed}{t('Connect its plus to the higher voltage.')}{/if}
			{#if surged}{t('Fit a higher voltage rating.')}{/if}
			{#if reversed || surged}{t('The run keeps it as a capacitor.')}{/if}
		</p>
	</section>
{/if}

{#if overloads.length > 0}
	<section class="flex flex-col gap-1.5 rounded-md border border-warn/30 bg-warn/5 p-2" aria-label={t('Over rating')}>
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-warn">
			<Flame class="size-3.5" /> {t('Over rating')}
		</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0 text-2xs leading-snug text-strong">
			{#each overloads.slice(0, SHOWN) as overload (overload.name)}
				<li>
					<strong class="text-fg">{overload.name}</strong>: {t('{power} average, {rating} rating.', {
						power: formatWithUnit(overload.power, 'W'),
						rating: formatWithUnit(overload.rating, 'W')
					})}
				</li>
			{/each}
			{#if overloads.length > SHOWN}
				<li class="text-muted">{t('+{count} more', { count: overloads.length - SHOWN })}</li>
			{/if}
		</ul>
		<p class="m-0 text-2xs text-muted">{t('Use a larger resistance, or a resistor with a larger rating.')}</p>
	</section>
{/if}

{#if mistakes.length > 0}
	<section class="flex flex-col gap-1.5 rounded-md border border-warn/30 bg-warn/5 p-2" aria-label={t('Board mistakes')}>
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-warn">
			<TriangleAlert class="size-3.5" /> {t('Check the board')}
			<span class="ms-auto font-mono text-3xs font-normal opacity-70">{mistakes.length}</span>
		</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0 text-2xs leading-snug text-strong">
			{#each mistakes.slice(0, SHOWN) as mistake (mistake.id)}
				<li
					class="rounded-sm {app.hoverMistake === mistake.id ? 'bg-hover' : ''}"
					onpointerenter={() => (app.hoverMistake = mistake.id)}
					onpointerleave={() => (app.hoverMistake = null)}
				>
					{#if mistake.select}
						<Pressable
							class="cursor-pointer border-0 bg-transparent p-0 text-start text-strong hover:underline"
							onclick={() => (app.selection = [mistake.select!])}>{say(mistake.message)}</Pressable
						>
					{:else}
						{say(mistake.message)}
					{/if}
				</li>
			{/each}
			{#if mistakes.length > SHOWN}
				<li class="text-muted">{t('+{count} more', { count: mistakes.length - SHOWN })}</li>
			{/if}
		</ul>
	</section>
{/if}

{#if logicUnread}
	<section class="flex gap-1.5 rounded-md border border-warn/30 bg-warn/5 p-2 text-2xs leading-snug text-strong">
		<Info class="size-3.5 shrink-0 text-warn" />
		<p class="m-0">{t('Some logic has no rest state. Its inputs are not read.')}</p>
	</section>
{/if}

{#if warnings.length > 0}
	<section class="flex flex-col gap-1.5 rounded-md border border-warn/30 bg-warn/5 p-2">
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-warn">
			<TriangleAlert class="size-3.5" /> {t('Check the wiring')}
			<span class="ms-auto font-mono text-3xs font-normal opacity-70">{warnings.length}</span>
		</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0 text-2xs leading-snug text-strong">
			{#each warnings.slice(0, SHOWN) as warning, i (i)}
				<li>{say(warning)}</li>
			{/each}
			{#if warnings.length > SHOWN}
				<li class="text-muted">{t('+{count} more', { count: warnings.length - SHOWN })}</li>
			{/if}
		</ul>
	</section>
{/if}

{#if app.sweepShort}
	{@const { ran, of, reason } = app.sweepShort}
	<section class="flex flex-col gap-1.5 rounded-md border border-warn/30 bg-warn/5 p-2" aria-label={t('Tolerance sweep')}>
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-warn">
			<TriangleAlert class="size-3.5" /> {t('Tolerance sweep')}
		</h3>
		<p class="m-0 text-2xs leading-snug text-strong">
			{tn(of, '{ran} of {count} sample ran.', '{ran} of {count} samples ran.', { ran })}
			{#if !app.envelope && of > 1}{t('A band needs two samples.')}{/if}
		</p>
		<p class="m-0 text-2xs text-muted">{say(reason)}</p>
	</section>
{/if}

{#if unanswered.length > 0}
	<section class="flex flex-col gap-1.5 rounded-md border border-warn/30 bg-warn/5 p-2">
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-warn">
			<TriangleAlert class="size-3.5" /> {t('No I²C response')}
		</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0 text-2xs leading-snug text-strong">
			{#each unanswered as notice (`${notice.name}:${notice.peripheral}`)}
				<li>
					<strong class="text-fg">{notice.name}</strong>: {unsimulatedMessage(notice.peripheral, chipNamed(notice.name))}
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if unsimulated.length > 0}
	<section class="flex flex-col gap-1.5 rounded-md border border-accent/30 bg-accent/5 p-2">
		<h3 class="m-0 flex items-center gap-1.5 text-2xs font-semibold text-accent">
			<Info class="size-3.5" /> {t('Not simulated')}
		</h3>
		<ul class="m-0 flex list-none flex-col gap-1 p-0 text-2xs leading-snug text-strong">
			{#each unsimulated as notice (`${notice.name}:${notice.peripheral}`)}
				<li>
					<strong class="text-fg">{notice.name}</strong>: {unsimulatedMessage(notice.peripheral, chipNamed(notice.name))}
				</li>
			{/each}
		</ul>
		<p class="m-0 text-2xs text-muted">{t('The program continues. These peripherals do not operate as on a real chip.')}</p>
	</section>
{/if}
