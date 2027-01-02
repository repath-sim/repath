<script lang="ts">
	import Deferred from '$lib/components/Deferred.svelte';
	import NotLoaded from '$lib/components/NotLoaded.svelte';
	import { cursorPanel, decoderPanel, mathPanel, xyPlot } from '$lib/components/views.svelte';
	import { t, tc, tn } from '$lib/i18n';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { SIDEWAYS_QUERY } from '$lib/drawers';
	import { measureBurst, measureLogic } from '$lib/measure';
	import { DEPTH } from '$lib/capture';
	import { logicFamily } from '$lib/schematic/logic';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';
	import { axisNames, decimate, extent, laneShape, laneStart, ticks, timeLabel, visibleRange, wheelFactor } from '$lib/plot';
	import { firstAfter, levelAt } from '$lib/transitions';
	import { advance, freshScan, pickFrame, resolveLevels, type TriggerScan } from '$lib/trigger';
	import { spectrumSpan } from '$lib/spectrum';
	import {
		axisY,
		fitLabel,
		marginFor,
		measureVisible,
		playheadPixel,
		scopeLayout,
		splitBand,
		settleReading,
		unitPanels,
		type Rect
	} from '$lib/plot-layout';
	import { sumTerms } from '$lib/current';
	import { watchPixelRatio } from '$lib/canvas/pixel-ratio';
	import { I2C_DRAWN_STEP, type Burst, type DigitalTransition, type LogicState } from '$lib/engine';
	import type { DecodeLayer } from './scope/DecoderPanel.svelte';
	import { DEFAULT_DECODE } from '$lib/decode/settings';
	import { suggest } from '$lib/decode/suggest';
	import { analysisPlots } from './scope/analysis-plots-in.svelte';
	import NoiseSummary from './scope/NoiseSummary.svelte';
	import SignalsPanel from './scope/SignalsPanel.svelte';
	import TriggerPanel from './scope/TriggerPanel.svelte';
	import { MATH_LIMIT, MATH_SIGNS, combine, mathKey, mathUnit } from '$lib/math-channels';
	import { screenOf } from '$lib/reference';
	import { cursorNear, cursorTags, newCursors, pixelOf, sampleAt, valueOfPixel, type Band, type CursorHandle, type Cursors } from '$lib/scope-cursors';
	import { TRACE_COLOURS } from '$lib/theme';
	import { Button, MenuGroup, MenuItem, MenuSeparator } from '$lib/ui';
	import { toasts } from '$lib/ui/toast/toasts.svelte';
	import { CANVAS_PALETTE } from '$lib/theme';

	/** `bare`: the plot alone, for the embedded page, which has no room for the panel beside it. */
	let { bare = false }: { bare?: boolean } = $props();

	let canvas = $state<HTMLCanvasElement | null>(null);
	let host = $state<HTMLDivElement | null>(null);
	let size = $state({ width: 0, height: 0 });
	let cursor = $state<{ x: number; time: number } | null>(null);
	/**
	 * A second cursor, left where you put it.
	 *
	 * One cursor answers "what is it here". Two answer "how much did it change,
	 * and how long did that take", which is most of what anyone walks up to a
	 * scope to find out. Shift-click drops it; shift-click again picks it up.
	 */
	let marker = $state<number | null>(null);

	/** The least left margin: room for the volts. Widened for long lane names. */
	const LEFT_LEAST = 62;
	const PADDING = { right: 14, top: 14, bottom: 26 };
	/** The size the canvas writes its labels at. */
	const FONT_PX = 11;

	const analogProbes = $derived(app.activeProbes.filter((p) => p.analog && p.analog !== 'gnd'));
	const digitalProbes = $derived(app.activeProbes.filter((p) => p.digital));

	/** A voltage or a current, or what a math channel makes of them. */
	type Unit = string;

	interface Trace {
		label: string;
		colour: string;
		unit: Unit;
		samples: Float64Array;
		/** The envelope of the samples the memory has let go, and its time axis. */
		older?: Float64Array;
		olderTime?: Float64Array;
		/** How far this signal moved across a tolerance sweep, if one was run. */
		low?: Float64Array;
		high?: Float64Array;
		/** Where this channel's knobs are set. */
		gain: number;
		offset: number;
		key: string;
		/** The signals of the run it is of: a math channel has those of both its sources. */
		signals: readonly string[];
		/**
		 * Whether the node is being driven with a time average at the moment: it
		 * hangs off a logic net switching faster than this timebase shows, and the
		 * engine holds the bridge at the net's average rather than solving every
		 * edge. The trace is then a level where the circuit has a square wave.
		 */
		averaged: boolean;
		/** Nothing holds the node at the instant the run has reached: its volts are leakage. */
		floating?: boolean;
	}

	const traces = $derived.by((): Trace[] => {
		const run = app.result;
		if (!run) return [];
		const out: Trace[] = [];
		// Only while it lines up. The tolerance band is a batch answer over one
		// window, and a sweep that has rolled past that window shares no time
		// axis with it — drawing it anyway would put the spread of one stretch of
		// time underneath a trace from another.
		const band = app.envelope?.time.length === run.time.length ? app.envelope : null;
		const newest = run.time[run.time.length - 1] ?? 0;
		const averaged = (digital: string | undefined) => {
			const net = digital ? run.netNames.indexOf(digital) : -1;
			const burst = net < 0 ? undefined : run.bursts?.[net]?.at(-1);
			return burst !== undefined && burst.to >= newest - app.stopTime / 200;
		};
		for (const probe of analogProbes) {
			const key = `v(${probe.analog})`;
			const samples = run.signals.get(key);
			if (!samples) continue;
			const knobs = app.channels[probe.key] ?? { gain: 1, offset: 0 };
			out.push({
				label: probe.label,
				colour: probe.colour,
				unit: 'V',
				samples,
				floating: app.looseNets.has(probe.netIndex),
				older: run.older?.signals[run.unknownNames.indexOf(key)],
				olderTime: run.older?.time,
				low: band?.low.get(key),
				high: band?.high.get(key),
				gain: knobs.gain,
				offset: knobs.offset,
				key: probe.key,
				signals: [probe.digital ?? probe.analog!],
				averaged: averaged(probe.digital)
			});
		}
		for (const probe of app.currentProbes) {
			const knobs = app.channels[probe.key] ?? { gain: 1, offset: 0 };
			out.push({
				label: probe.label,
				colour: probe.colour,
				unit: 'A',
				samples: sumTerms(probe.terms, run.elementNames, run.currents, run.time.length),
				older: run.olderCurrents?.byKey.get(probe.key),
				olderTime: run.olderCurrents?.time,
				low: band?.low.get(probe.key),
				high: band?.high.get(probe.key),
				gain: knobs.gain,
				offset: knobs.offset,
				key: probe.key,
				signals: probe.digital ? [probe.digital] : [],
				averaged: averaged(probe.digital)
			});
		}
		// The math channels, of the signals above: worked out only when there are any.
		const signals = out.length;
		for (const [index, channel] of app.math.entries()) {
			const a = out.slice(0, signals).find((trace) => trace.key === channel.a);
			const b = out.slice(0, signals).find((trace) => trace.key === channel.b);
			const unit = a && b && mathUnit(a.unit, channel.op, b.unit);
			if (!a || !b || !unit) continue;
			const key = mathKey(channel);
			const knobs = app.channels[key] ?? { gain: 1, offset: 0 };
			out.push({
				label: `${a.label} ${MATH_SIGNS[channel.op]} ${b.label}`,
				colour: TRACE_COLOURS[(signals + index) % TRACE_COLOURS.length],
				unit,
				samples: combine(a.samples, channel.op, b.samples),
				gain: knobs.gain,
				offset: knobs.offset,
				key,
				signals: [...a.signals, ...b.signals],
				averaged: a.averaged || b.averaged
			});
		}
		return out;
	});

	const digitalTraces = $derived.by(() => {
		const run = app.result;
		if (!run) return [];
		const out: Array<{
			key: string;
			label: string;
			colour: string;
			/** Which net, in the run's numbering. */
			index: number;
			events: DigitalTransition[];
			/** Spans the net switched through too fast for the events to record. */
			bursts: Burst[];
			/** The level the net was already at when the memory opens. */
			opening: LogicState;
			/** The instant its transitions are complete from. */
			since: number;
			/** Whether its edges reach back past what the samples do. */
			kept: boolean;
			/** Where the lane sits, in lane heights. The one knob a lane has. */
			offset: number;
		}> = [];
		for (const probe of digitalProbes) {
			const index = run.netNames.indexOf(probe.digital!);
			if (index < 0) continue;
			// Bridged nets are drawn as an analog trace as well, and that trace is
			// what the gain knob is for; the lane only ever has a position.
			out.push({
				key: probe.key,
				label: probe.label,
				colour: probe.colour,
				index,
				events: run.digital[index],
				bursts: run.bursts?.[index] ?? [],
				opening: app.capture?.openingState(index) ?? 'unknown',
				since: app.capture?.completeSince(index) ?? -Infinity,
				kept: app.capture?.keeps(index) ?? false,
				offset: app.channels[probe.key]?.offset ?? 0
			});
		}
		return out;
	});

	/** The plotted signals as a file: what is on the screen, or all that is kept of the run. */
	async function exportWaves(format: 'csv' | 'vcd', whole: boolean) {
		const { csvText, vcdText, either, hasUnseen, keptStretch, saveWaves } = await import('$lib/waves');
		// Read once the code is in: a run that goes on has moved.
		const run = app.result;
		if (!run || run.time.length === 0) return;
		const waves = {
			time: run.time,
			analog: traces.map((trace) => ({ name: trace.label, unit: trace.unit, values: trace.samples, unseen: either(trace.signals.map((signal) => app.unseenOf(signal))) })),
			// A file takes every edge there is, not the bands of the lanes.
			logic: digitalTraces.map(({ label, index, events, bursts, opening, since }) => ({ name: label, opening, since, events, bursts, ...app.filedLine(index), unseen: app.unseenOf(run.netNames[index]) }))
		};
		const now = run.time[run.time.length - 1];
		const asked = whole ? { from: -Infinity, to: now } : { from: span.from, to: Math.min(span.to, now) };
		const name = `waves.${format}`;
		saveWaves(name, (format === 'csv' ? csvText : vcdText)(waves, asked));
		// Older than the samples there is only the scope's minimum and maximum, which is no record.
		const early = waves.analog.length > 0 && keptStretch(waves, asked).from < run.time[0];
		const said = early
			? t('Saved {name}. Voltages and currents start at {time}.', { name, time: formatWithUnit(run.time[0], 's', 3) })
			: t('Saved {name}', { name });
		toasts.show(hasUnseen(waves, asked) ? `${said.replace(/\.?$/, '.')} ${t('I²C that was not drawn is marked x.')}` : said);
	}

	/**
	 * The lanes of the logic analyzer, once it is open and has read something.
	 * The panel that fills it in is loaded when it is opened.
	 */
	let decodeLayer = $state.raw<DecodeLayer | null>(null);

	/** Put a stretch of the run on the screen, and stop the sweep so it stays there. */
	function goTo(from: number, to: number) {
		if (app.playing) app.stop();
		const size = Math.max(to - from, 1e-9);
		const current = span.to - span.from;
		// At the zoom there is, where what was picked can be read at it.
		const width = size > current / 40 && size < current / 4 ? current : size * 12;
		const middle = (from + to) / 2;
		view = { from: middle - width / 2, to: middle + width / 2 };
	}

	/**
	 * An I²C bus on the scope with no edge to show for it, at a window too long
	 * for its wires to be drawn.
	 */
	const busNotDrawn = $derived.by(() => {
		const run = app.result;
		if (!run || bare || app.stopTime / 200 <= I2C_DRAWN_STEP * 1.001) return false;
		const bus = suggest(app.schematic.instances, app.compiled.connectivity)
			.filter((s) => s.protocol === 'i2c')
			.flatMap((s) => Object.values(s.lines).map((key) => app.signalOfProbe(key)));
		const lines = digitalTraces.filter((trace) => bus.includes(run.netNames[trace.index]));
		return (
			lines.length > 0 &&
			lines.every((trace) => {
				const next = trace.events[firstAfter(trace.events, span.from)];
				return !next || next.time > span.to;
			})
		);
	});

	/**
	 * What the screen covers, in simulated seconds.
	 *
	 * Running, it follows the sweep: a window of the chosen width with the newest
	 * instant at its right edge, so the trace rolls leftwards the way a roll-mode
	 * scope's does. Stopped, it stays wherever it was left and can be dragged and
	 * zoomed — inside what memory still holds, which is the honest limit: the
	 * samples, and before them their envelope across one window. Nothing outside
	 * that was kept, and a scope that let you scroll to it would be drawing a
	 * blank and calling it a measurement.
	 */
	let view = $state<{ from: number; to: number } | null>(null);

	/**
	 * The ends of what is still in memory.
	 *
	 * Read off `app.result` rather than off the capture itself, and that is not
	 * incidental: the capture is a plain object that mutates in place, so nothing
	 * watching it would ever be told it had grown. The run *object* is replaced on
	 * every chunk, which is what makes this recompute — and what makes the window
	 * follow the sweep instead of freezing where it was first drawn.
	 */
	const held = $derived.by(() => {
		const time = app.result?.time;
		if (!time || time.length === 0) return { earliest: 0, now: 0 };
		return { earliest: time[0], now: time[time.length - 1] };
	});

	/** How far back there is anything to draw: the samples, or the envelope before them. */
	const reach = $derived(Math.min(held.earliest, app.result?.older?.time[0] ?? Infinity));

	/** How long the newest samples are sure to cover. */
	const exact = $derived.by(() => {
		const time = app.result?.time;
		return time?.length ? held.now - time[Math.max(0, time.length - DEPTH)] : 0;
	});

	/**
	 * How much of the chosen window the memory can actually fill.
	 *
	 * The memory is a fixed number of samples, and a fast circuit spends them
	 * quickly: a clock at a hundred megahertz fills it in a couple of hundred
	 * microseconds. Drawn across a five-millisecond window that came out as a
	 * flat line with a smear at the right-hand end, which reads as the simulator
	 * having broken. What was let go is drawn from its envelope; where that does
	 * not reach either, the window is only as wide as what is still held.
	 */
	const coverage = $derived.by(() => {
		const width = Math.max(app.stopTime, 1e-12);
		const time = app.result?.time;
		if (!time || reach <= 0) return width;
		// The memory is a ring that holds between one and two depths of samples
		// and lets a depth go at a time, so "everything held" lurches back and
		// forth by half at every compaction — and a window sized to it lurched
		// with it. What is guaranteed is the newest depth; the width is that.
		const guaranteed = Math.min(time[Math.max(0, time.length - DEPTH)], app.result?.older?.from ?? Infinity);
		return Math.min(width, Math.max(held.now - guaranteed, 1e-12));
	});
	const narrowed = $derived(app.result !== null && coverage < Math.max(app.stopTime, 1e-12) * 0.999);

	/**
	 * The trace the trigger watches: the one chosen, or the first while the
	 * chosen one is not plotted.
	 */
	const triggerIndex = $derived(
		traces.length === 0 ? -1 : Math.min(app.trigger.source, traces.length - 1)
	);

	/** What an automatic level and hysteresis come to, from all the source has done in memory. */
	const triggerLevels = $derived.by(() => {
		const source = traces[triggerIndex];
		if (!source || app.trigger.mode === 'off') return null;
		const { lo, hi } = extent(source.samples, 0, source.samples.length);
		return resolveLevels(app.trigger, lo, hi);
	});

	/**
	 * Where the trigger search has got to. Not reactive: it is the memo of the
	 * search, carried from chunk to chunk, and started again from nothing when
	 * the run, the source or a setting that decides where it fires changes —
	 * an automatic level included, once it has moved by a hysteresis.
	 */
	let scan: TriggerScan = freshScan();
	let scanFor: { acquiring: unknown; key: string } = { acquiring: null, key: '' };

	/** When single was last armed: a trigger before it is not the one it waits for. */
	let armedAt = $state(-Infinity);

	const triggerFrame = $derived.by(() => {
		const run = app.result;
		const source = traces[triggerIndex];
		const t = app.trigger;
		if (!run || !source || !triggerLevels || t.mode === 'off') return null;
		// The level as it resolved, in steps of the hysteresis: an automatic level
		// that moves by more than that — the swing still growing at the start of
		// a run — searches again, so a trigger found at a level that has since
		// moved does not stand. One that settles stops moving, and stops this.
		const step = Math.max(triggerLevels.hysteresis, 1e-12);
		const key = [source.key, t.edge, t.holdoff, Math.round(triggerLevels.level / step), step].join('|');
		const newest = run.time[run.time.length - 1] ?? 0;
		if (scanFor.acquiring !== app.acquiring || scanFor.key !== key || newest < scan.scanned) {
			scan = freshScan();
			scanFor = { acquiring: app.acquiring, key };
		}
		scan = advance(scan, run.time, source.samples, { ...triggerLevels, edge: t.edge, holdoff: t.holdoff });
		return pickFrame(scan.events, {
			mode: t.mode,
			width: coverage,
			position: t.position,
			now: held.now,
			running: app.playing,
			armedAt
		});
	});

	// Single arms from the start of a new run, when a stopped run is picked up
	// again, and when single is chosen.
	let armedFor: unknown = null;
	let wasPlaying = false;
	let lastMode = untrack(() => app.trigger.mode);
	$effect(() => {
		const acquiring = app.acquiring;
		const playing = app.playing;
		const mode = app.trigger.mode;
		untrack(() => {
			if (acquiring !== armedFor) armedAt = -Infinity;
			else if ((playing && !wasPlaying) || (mode === 'single' && lastMode !== 'single')) armedAt = held.now;
			armedFor = acquiring;
			wasPlaying = playing;
			lastMode = mode;
		});
	});

	// Caught: a single stops the run, as Single on a bench scope does, so the
	// screen it caught stays in memory to be looked at.
	$effect(() => {
		if (triggerFrame?.status === 'captured' && untrack(() => app.playing)) app.stop();
	});

	/** Wait for the next trigger, running on if the run had stopped. */
	function arm() {
		armedAt = held.now;
		view = null;
		if (!app.playing && app.acquiring) app.togglePlay();
	}

	const span = $derived.by(() => {
		const width = coverage;
		if (!app.result) return { from: 0, to: width };
		// A running sweep follows itself. Whatever the window was dragged to while
		// it was stopped is kept for when it stops again, but it cannot hold the
		// screen still over a run that has moved on.
		if (view && !app.playing) return view;
		// Triggered, the screen is placed around the trigger instead.
		if (triggerFrame?.window) return triggerFrame.window;
		// Before the first full window has gone by, the axis holds still and the
		// trace grows into it; after that the window slides along with the sweep.
		const to = Math.max(held.now, width);
		return { from: to - width, to };
	});

	// A new acquisition is a new picture: whatever the last one was zoomed into
	// belonged to a run that no longer exists.
	$effect(() => {
		void app.acquiring;
		view = null;
	});

	/**
	 * One vertical scale, or one per trace.
	 *
	 * Shared is what a scope does when the signals are comparable. They often are
	 * not: a 5 V square wave and the 400 mV of ripple it produces share an axis
	 * only in the sense that the ripple becomes a flat line. Separated, each trace
	 * gets a band of its own and is scaled to fill it — which is what the vertical
	 * knob on a bench scope is for.
	 */
	let separate = $state(false);

	/**
	 * Turn the extremes of a signal into a window worth drawing it in.
	 *
	 * Filling the plot with whatever the signal did is right for a signal that did
	 * something and badly wrong for one that did not. Two traces sitting on a 5 V
	 * rail differ by half a millivolt, and scaled to themselves that half
	 * millivolt filled the screen: five gridlines, all of them labelled `5V`,
	 * with the traces apparently miles apart. Nothing about that reading was
	 * false and none of it was useful.
	 *
	 * So a swing that is negligible beside the level it sits on is treated as no
	 * swing, and the window opens out to include ground — which is the thing a
	 * flat trace is actually telling you about. A signal that genuinely moves
	 * keeps the close-up, and the gain knob is there for anyone who wants the
	 * ripple on a rail.
	 */
	function windowFor(lo: number, hi: number, unit: Unit) {
		// What is drawn around nothing: a volt, or two microamperes.
		const idle = unit === 'V' ? { least: 1e-12, half: 0.5 } : { least: 1e-9, half: 1e-6 };
		if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: -2 * idle.half, hi: 2 * idle.half };
		const level = Math.max(Math.abs(lo), Math.abs(hi));
		if (hi - lo < Math.max(level * 0.01, idle.least)) {
			if (level < idle.least) return { lo: -idle.half, hi: idle.half };
			lo = Math.min(lo, 0);
			hi = Math.max(hi, 0);
		}
		const pad = (hi - lo) * 0.1;
		return { lo: lo - pad, hi: hi + pad };
	}

	/**
	 * Which samples the window covers.
	 *
	 * Found by bisection, and everything drawn or scaled works from it: the
	 * memory holds up to two depths of samples per signal, and walking all of
	 * them on every chunk to draw a sliver of them was most of what a frame
	 * cost.
	 */
	const visible = $derived.by(() => {
		const time = app.result?.time;
		return time ? visibleRange(time, span.from, span.to) : { start: 0, end: 0 };
	});

	/** The points of an envelope the window covers, short of where the samples begin. */
	function olderRange(time: Float64Array | undefined) {
		const first = app.result?.time[0];
		if (!time || first === undefined || span.from >= first) return { start: 0, end: 0 };
		const range = visibleRange(time, span.from, Math.min(span.to, first));
		let end = range.end;
		while (end > range.start && time[end - 1] >= first) end--;
		return { start: range.start, end };
	}
	const visibleOlder = $derived(olderRange(app.result?.older?.time));
	const visibleOlderCurrents = $derived(olderRange(app.result?.olderCurrents?.time));

	/**
	 * One range for some traces of one unit.
	 *
	 * Of what is on screen, not of everything in memory: a scope's autoset
	 * scales what it is showing, and a spike that has scrolled off the left
	 * should not keep the trace squashed.
	 */
	function spanOf(of: readonly Trace[], unit: Unit) {
		const into = { lo: Infinity, hi: -Infinity };
		for (const trace of of) {
			// The band too, or a sweep whose corners leave the nominal window would
			// be drawn flat against the frame — which reads as "it stays inside"
			// when what happened is that the plot ran out of room.
			for (const series of [trace.samples, trace.low, trace.high]) {
				extent(series, visible.start, visible.end, into);
			}
			const older = unit === 'V' ? visibleOlder : visibleOlderCurrents;
			extent(trace.older, older.start, older.end, into);
		}
		return windowFor(into.lo, into.hi, unit);
	}

	/**
	 * The numbers a bench scope has a button for.
	 *
	 * Off by default: they are what you want once you have stopped to check
	 * something, and a wall of figures over a moving trace is what you want at no
	 * other time.
	 */
	let measuring = $state(false);

	/** A phone has no width for a list beside the plot: see `SignalsPanel`. */
	const slim = new MediaQuery(`(max-width: 700px), ${SIDEWAYS_QUERY}`);
	/** Whether the trigger's knobs were asked for there. */
	let triggering = $state(false);

	const measurements = $derived.by(() => {
		const run = app.result;
		if (!run || !measuring) return [];
		return traces
			.map((t) => ({
				key: t.key,
				label: t.label,
				colour: t.colour,
				unit: t.unit,
				averaged: t.averaged,
				floating: t.floating,
				m: measureVisible(run.time, t.samples, span.from, span.to)
			}))
			.filter((row) => row.m !== null);
	});

	/**
	 * The same for the logic lanes, which had no way to be asked how fast they
	 * were going — the one question anybody has about a counter's outputs.
	 */
	const logicMeasurements = $derived.by(() => {
		void app.result;
		const capture = app.capture;
		if (!capture || !measuring) return [];
		// Measured from the edges the capture keeps beyond its samples: the top of
		// a counter changes once in seconds, and the memory holds milliseconds. A
		// lane that has not gone round even once still gets a row, saying so —
		// silence read as the button not working.
		return digitalTraces.map((t) => {
			const { events, opening } = capture.edges(t.index);
			// A net that is busy — switching faster than the screen can show — is
			// read off the burst the engine folded it into, which is newer than any
			// edge the history holds.
			const burst = t.bursts[t.bursts.length - 1];
			const newest = events[events.length - 1];
			const m =
				burst && (!newest || burst.to >= newest.time)
					? measureBurst(burst)
					: measureLogic(events, opening);
			return { key: t.key, label: t.label, colour: t.colour, m };
		});
	});

	/** The trace the spectrum is of: the one chosen, or the first while that one is not plotted. */
	const spectrumOf = $derived(
		traces.length === 0 ? null : traces[Math.min(app.spectrum.source, traces.length - 1)]
	);

	/** The stretch of time the spectrum is taken over. */
	const fftSpan = $derived.by(() => {
		const run = app.result;
		if (!run || !spectrumOf || !app.spectrum.on) return { from: span.from, to: span.to, whole: false };
		const period =
			app.spectrum.span === 'periods'
				? (measureVisible(run.time, spectrumOf.samples, span.from, span.to)?.period ?? null)
				: null;
		return spectrumSpan(app.spectrum, span, held, period);
	});

	/** The analog traces by their place in the list, for the pickers that choose one. */
	const sourceItems = $derived(traces.map((t, i) => ({ value: String(i), label: t.label })));

	/** One range per trace, for when they are drawn separated: nothing to read through otherwise. */
	const lanes = $derived(separate ? traces.map((t) => spanOf([t], t.unit)) : []);

	/** The units plotted, volts first: a panel each. Volts alone with nothing plotted. */
	const units = $derived.by((): Unit[] => {
		// Volts over amperes, and then what the math channels add to them.
		const present = new Set(traces.map((t) => t.unit));
		const out = ['V', 'A', ...present].filter((unit, i, all) => present.has(unit) && all.indexOf(unit) === i);
		return out.length > 0 ? out : ['V'];
	});

	/** Vertical range of each unit's traces, padded so nothing touches the frame. */
	const ranges = $derived(
		Object.fromEntries(units.map((unit) => [unit, spanOf(traces.filter((t) => t.unit === unit), unit)]))
	);

	function niceStep(span: number, target: number): number {
		const raw = span / Math.max(target, 1);
		const power = Math.pow(10, Math.floor(Math.log10(raw)));
		for (const m of [1, 2, 5, 10]) {
			if (power * m >= raw) return power * m;
		}
		return power * 10;
	}

	/**
	 * The theme's colours, read once rather than on every frame.
	 *
	 * `getComputedStyle` forces style to be worked out, and the scope used to
	 * ask for it on every chunk of a running sweep. Read again after the canvas
	 * is resized and when the system theme changes, which is when they can.
	 */
	let colours = new Map<string, string>();
	function colour(name: string): string {
		let value = colours.get(name);
		if (value === undefined && canvas) {
			value = getComputedStyle(canvas).getPropertyValue(name).trim();
			colours.set(name, value);
		}
		return value ?? '';
	}

	/**
	 * Device pixels per CSS pixel. Watched, not only read at a resize: moving the
	 * window to a screen with another scale changes it with the size unchanged,
	 * and the scope stayed blurry until something else resized it.
	 */
	let dpr = $state(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
	$effect(() => watchPixelRatio(window, (ratio) => (dpr = ratio)));
	// Each analysis chosen asks again, if its plot did not come.
	$effect(() => {
		const other = app.analysis === 'frequency' || app.analysis === 'noise' || app.analysis === 'dc';
		if (other || (app.spectrum.on && !bare)) untrack(() => void analysisPlots.open());
	});

	/**
	 * Size the backing store, and only when the size changes.
	 *
	 * Assigning a canvas's width reallocates it even when the number is the same,
	 * and that used to happen on every repaint.
	 */
	$effect(() => {
		if (!canvas) return;
		canvas.width = Math.round(size.width * dpr);
		canvas.height = Math.round(size.height * dpr);
		colours = new Map();
	});

	/** Width of a label as the canvas will write it. */
	let measurer: CanvasRenderingContext2D | null = null;
	function textWidth(text: string): number {
		if (!measurer && canvas) {
			measurer = document.createElement('canvas').getContext('2d');
			if (measurer) measurer.font = `${FONT_PX}px ${colour('--font-mono') || 'monospace'}`;
		}
		// A monospace advance is about six tenths of the size, for the first frame
		// before the canvas exists.
		return measurer ? measurer.measureText(text).width : text.length * FONT_PX * 0.6;
	}

	/** Whether split traces are too close for a name over each: then it is in the margin. */
	const namesInMargin = $derived.by(() => {
		if (!separate || traces.length === 0) return false;
		const { plot } = scopeLayout({
			width: size.width,
			height: size.height,
			padding: { ...PADDING, left: LEFT_LEAST, top: head, bottom: foot },
			analog: true,
			lanes: digitalTraces.length
		});
		return splitBand(plot, 0, traces.length, FONT_PX + 3).name === null;
	});

	/**
	 * The left margin: wide enough for the volts and for the longest lane name.
	 *
	 * Lane names are written right-aligned into this margin, and at a fixed 62 px
	 * a name like `BUTTON.p+1` lost its first letters off the canvas's edge.
	 */
	const left = $derived(
		marginFor(
			// A split trace with no room for its name over it has it in the margin too.
			[
				...(namesInMargin ? traces.map((t) => t.label) : []),
				...digitalTraces.map((t) => t.label),
				...(decodeLayer?.names ?? [])
			],
			textWidth,
			{ least: LEFT_LEAST, width: size.width }
		)
	);
	/** What the scope says about its memory, if anything. */
	const note = $derived.by(() => {
		if (narrowed) return 'narrowed';
		return app.result?.older && traces.length > 0 && span.from < held.earliest ? 'envelope' : null;
	});
	/** It takes one line, or two in a narrow plot. */
	let noteHeight = $state(0);
	/** The room under the plot: the note has its own, under the names of the time axis. */
	const foot = $derived(PADDING.bottom + (note ? noteHeight + 2 : 0));
	/** And over it: the banner has a line of its own, and hides no trace. */
	let bannerHeight = $state(0);
	const head = $derived(busNotDrawn ? Math.max(PADDING.top, bannerHeight + 10) : PADDING.top);
	const padding = $derived({ ...PADDING, left, top: head, bottom: foot });

	$effect(() => {
		const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
		if (!scheme) return;
		const forget = () => {
			colours = new Map();
			draw();
		};
		scheme.addEventListener('change', forget);
		return () => scheme.removeEventListener('change', forget);
	});

	/** Where the plot, the lanes and each trace's scale are on the screen. */
	const geometry = $derived.by(() => {
		// A purely digital circuit has no voltage axis to draw, so give the whole
		// panel over to the logic lanes instead of leaving an empty graph above.
		// With both, the lanes shrink first and the analog plot keeps a floor;
		// lanes there is no room for at all are counted rather than drawn over
		// the time axis.
		const layout = scopeLayout({
			width: size.width,
			height: size.height,
			padding,
			analog: traces.length > 0,
			lanes: digitalTraces.length + (decodeLayer?.names.length ?? 0)
		});
		const { plot } = layout;
		// Where each trace lives and what it is scaled against. Shared, they all
		// have the whole plot and one range; separated, a band each and their own.
		// Worked out once and not for every point: each point of each trace asks,
		// and built there they were a large part of what a paint cost.
		const panels = unitPanels(plot, units.length);
		const bands = traces.map((t, index): Band & { name: number | null } => {
			const panel = panels[units.indexOf(t.unit)];
			const band = separate
				? { ...splitBand(plot, index, traces.length, FONT_PX + 3), span: lanes[index] }
				: { top: panel.y, h: panel.h, span: ranges[t.unit], name: null };
			return { ...band, centre: (band.span.lo + band.span.hi) / 2, gain: t.gain, offset: t.offset };
		});
		return { layout, panels, bands };
	});

	/** Two instants and two levels to drag over the screen, when they are on. */
	let cursors = $state<Cursors | null>(null);
	/** The line that is held. */
	let holding: CursorHandle | null = null;

	const cursorSource = $derived(Math.min(cursors?.source ?? 0, traces.length - 1));

	const cursorReading = $derived.by(() => {
		const run = app.result;
		if (!cursors || !run || run.time.length === 0) return null;
		const [a, b] = cursors.t.map((place) => span.from + place * (span.to - span.from));
		const source = traces[cursorSource];
		const band = geometry.bands[cursorSource];
		const { plot } = geometry.layout;
		const levels =
			source && band
				? cursors.y.map((place) => valueOfPixel(band, plot.y + place * plot.h))
				: null;
		return {
			times: [a, b] as [number, number],
			levels: levels as [number, number] | null,
			unit: source?.unit ?? 'V',
			values: traces.map((trace) => ({
				key: trace.key,
				label: trace.label,
				colour: trace.colour,
				unit: trace.unit,
				at: [sampleAt(run.time, trace.samples, a), sampleAt(run.time, trace.samples, b)] as const
			}))
		};
	});

	/** Keep what is on the screen, or let go of what was kept. */
	function toggleReference() {
		const run = app.result;
		app.reference =
			app.reference || !run
				? null
				: traces.map((t) => ({
						key: t.key,
						label: t.label,
						unit: t.unit,
						colour: t.colour,
						...screenOf(run.time, t.samples, span.from, span.to)
					}));
	}

	/** The traces the XY display has, or null while it is off or one of them is not plotted. */
	const xyTraces = $derived.by(() => {
		const pair = app.xy;
		if (!pair) return null;
		const x = traces.findIndex((t) => t.key === pair.x);
		const y = traces.findIndex((t) => t.key === pair.y);
		const of = (index: number) =>
			index < 0 ? null : { ...traces[index], range: spanOf([traces[index]], traces[index].unit) };
		return { x: of(x), y: of(y) };
	});

	function draw() {
		if (!canvas || size.width === 0) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

		const w = size.width;
		const h = size.height;
		ctx.clearRect(0, 0, w, h);

		const hasAnalog = traces.length > 0;
		const { layout, panels, bands } = geometry;
		const { plot, lane } = layout;
		const laneHeight = layout.shown * lane;
		hiddenLanes = layout.hidden;
		// With no room for them all, what was decoded stays and logic lanes go.
		const decodedRows = Math.min(decodeLayer?.names.length ?? 0, layout.shown);
		const logicRows = layout.shown - decodedRows;

		const run = app.result;
		const { from, to } = span;
		const width = Math.max(to - from, 1e-15);
		const toX = (t: number) => plot.x + ((t - from) / width) * plot.w;

		// Gain about the middle of the band, so turning it up expands the trace
		// where it is rather than launching it off the top; offset in divisions,
		// which is what the marks on the screen are.
		const mapY = (index: number, v: number) => pixelOf(bands[index], v);
		// Grid. On the axis itself, not through any channel's knobs: mapped through
		// the first trace's gain, the gridlines and their volts followed that one
		// knob out of the plot and over the lanes.
		ctx.strokeStyle = colour('--scope-grid') || CANVAS_PALETTE.gridLine;
		ctx.fillStyle = colour('--label-dim') || CANVAS_PALETTE.labelDim;
		ctx.lineWidth = 1;
		ctx.font = `${FONT_PX}px ${colour('--font-mono') || 'monospace'}`;

		ctx.textAlign = 'right';
		ctx.textBaseline = 'middle';
		for (const [i, unit] of (hasAnalog && !separate ? units : []).entries()) {
			const panel = panels[i];
			const range = ranges[unit];
			// Fewer in a panel that shares the height, so the labels do not touch.
			const most = units.length > 1 ? Math.min(5, Math.max(2, Math.floor(panel.h / 24))) : 5;
			let marks = ticks(range.lo, range.hi, niceStep(range.hi - range.lo, most));
			// A range about zero can fit one line of a coarse step, which says no scale:
			// a finer step where there is height for it, and else the ends of the range.
			if (marks.length < 2 && panel.h >= 5 * FONT_PX) marks = ticks(range.lo, range.hi, niceStep(range.hi - range.lo, most * 2));
			if (marks.length < 2) marks = [range.lo, range.hi];
			for (const v of marks) {
				const y = axisY(range, panel, v);
				if (y < panel.y - 0.5 || y > panel.y + panel.h + 0.5) continue;
				ctx.beginPath();
				ctx.moveTo(panel.x, y);
				ctx.lineTo(panel.x + panel.w, y);
				ctx.strokeStyle = v === 0 ? colour('--scope-axis') : colour('--scope-grid');
				ctx.stroke();
				ctx.fillStyle = colour('--label-dim');
				ctx.fillText(formatWithUnit(v, unit, 3), panel.x - 8, y);
			}
		}

		// As many as have room to be read, six at the most.
		const tStep = niceStep(width, Math.max(3, Math.min(6, Math.floor(plot.w / 70))));
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		const times = ticks(from, to, tStep);
		const names = times.map((t) => timeLabel(t, tStep));
		const places = axisNames(names.map((name, i) => ({ x: toX(times[i]), width: ctx.measureText(name).width })), w);
		for (const [i, t] of times.entries()) {
			const x = toX(t);
			ctx.beginPath();
			ctx.moveTo(x, plot.y);
			ctx.lineTo(x, plot.y + plot.h + laneHeight);
			ctx.strokeStyle = colour('--scope-grid');
			ctx.stroke();
			ctx.fillStyle = colour('--label-dim');
			const at = places[i];
			if (at !== null) ctx.fillText(names[i], at, h - padding.bottom + 6);
		}

		if (!run) return;

		// Clipped, which a whole-run plot never had to be: the memory holds more
		// than the window shows, and without this the traces would be painted over
		// the axis labels and out into the panel.
		ctx.save();
		ctx.beginPath();
		ctx.rect(plot.x, plot.y - 6, plot.w, plot.h + laneHeight + 12);
		ctx.clip();

		// The spread first, so the nominal trace sits on top of its own band. A
		// filled shape rather than two lines: the useful reading is how much room
		// the answer has, and an outline invites reading the edges as two more
		// traces that some particular circuit followed. No sample followed either
		// of them — each edge is the worst any sample managed at that instant.
		ctx.lineJoin = 'round';
		const { start, end } = visible;
		traces.forEach((trace, index) => {
			if (!trace.low || !trace.high) return;
			ctx.beginPath();
			const top = decimate(run.time, trace.high, start, end, toX);
			for (let i = 0; i < top.length; i += 2) {
				const y = mapY(index, top[i + 1]);
				if (i === 0) ctx.moveTo(top[i], y);
				else ctx.lineTo(top[i], y);
			}
			const bottom = decimate(run.time, trace.low, start, end, toX);
			for (let i = bottom.length - 2; i >= 0; i -= 2) {
				ctx.lineTo(bottom[i], mapY(index, bottom[i + 1]));
			}
			ctx.closePath();
			ctx.globalAlpha = 0.22;
			ctx.fillStyle = trace.colour;
			ctx.fill();
			ctx.globalAlpha = 1;
		});

		// The reference behind them, from the same left edge it was saved from.
		for (const saved of app.reference ?? []) {
			const index = traces.findIndex((trace) => trace.key === saved.key);
			if (index < 0) continue;
			// A wide pale band, where a trace is a thin line: they are told apart where
			// one lies on the other, too, and by who does not see their colours.
			ctx.save();
			ctx.globalAlpha = 0.32;
			ctx.lineWidth = 5;
			ctx.strokeStyle = saved.colour;
			if (separate) {
				// What does not fit the scale of now stays out of the next trace's band.
				ctx.beginPath();
				ctx.rect(plot.x, bands[index].top - 3, plot.w, bands[index].h + 6);
				ctx.clip();
			}
			ctx.beginPath();
			saved.time.forEach((t, i) => {
				const x = toX(from + t);
				const y = mapY(index, saved.samples[i]);
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			});
			ctx.stroke();
			ctx.restore();
		}

		// Analog traces.
		ctx.lineWidth = 1.6;
		traces.forEach((trace, index) => {
			ctx.strokeStyle = trace.colour;
			ctx.beginPath();
			let line = decimate(run.time, trace.samples, start, end, toX);
			// What the memory let go runs on into what it kept, as one trace.
			if (trace.olderTime && trace.older) {
				const older = trace.unit === 'V' ? visibleOlder : visibleOlderCurrents;
				line = decimate(trace.olderTime, trace.older, older.start, older.end, toX).concat(line);
			}
			for (let i = 0; i < line.length; i += 2) {
				const y = mapY(index, line[i + 1]);
				if (i === 0) ctx.moveTo(line[i], y);
				else ctx.lineTo(line[i], y);
			}
			ctx.stroke();

		});

		// Separated, each band carries its name and its own two numbers in its own
		// colour: a shared axis on the left would be describing only one of them.
		// Written outside the clip, where the numbers are.
		ctx.restore();
		const written: Rect[] = [];
		if (separate) {
			traces.forEach((trace, index) => {
				const b = bands[index];
				ctx.fillStyle = trace.colour;
				ctx.textAlign = 'right';
				if (b.name === null) {
					ctx.textBaseline = 'middle';
					ctx.fillText(fitLabel(trace.label, plot.x - 12, textWidth), plot.x - 8, b.top + b.h / 2);
					return;
				}
				ctx.textBaseline = 'top';
				ctx.fillText(formatWithUnit(b.span.hi, trace.unit, 3), plot.x - 8, b.top);
				ctx.textBaseline = 'bottom';
				ctx.fillText(formatWithUnit(b.span.lo, trace.unit, 3), plot.x - 8, b.top + b.h);
				ctx.textAlign = 'left';
				ctx.textBaseline = 'top';
				const name = fitLabel(trace.label, plot.w - 12, textWidth);
				ctx.fillText(name, plot.x + 6, b.name);
				written.push({ x: plot.x + 6, y: b.name, w: textWidth(name), h: FONT_PX + 1 });
			});
		}
		ctx.save();
		ctx.beginPath();
		ctx.rect(plot.x, plot.y - 6, plot.w, plot.h + laneHeight + 12);
		ctx.clip();

		// Digital lanes below the analog plot.
		const labels: Array<{ text: string; y: number }> = [];
		ctx.lineWidth = 1.8;
		// What the memory holds of the window.
		const first = Math.max(from, run.older?.time[0] ?? run.time[0] ?? from);
		const last = Math.min(to, run.time[run.time.length - 1] ?? from);
		digitalTraces.slice(0, logicRows).forEach((trace, index) => {
			// Moved by its own knob, in half-lane steps, so two lanes can be laid
			// over each other to compare edges — which is what moving a channel on a
			// scope is for.
			const shift = trace.offset * lane * 0.5;
			const top = plot.y + plot.h + index * lane + lane * 0.22 - shift;
			const bottom = top + lane * 0.56;
			const levelY = (state: string) =>
				state === 'high' ? top : state === 'low' ? bottom : (top + bottom) / 2;

			// A line where each edge can be seen, a band between the two levels where
			// the net switched faster than that. Only what is in the window, and of
			// that only what has been simulated: the line starts from what the net was
			// already at, the last edge before it, and ends where the traces above do.
			const since = laneStart(first, from, trace.since, trace.kept);
			const shape = laneShape(trace.events, trace.bursts, since, last, toX, trace.opening);
			ctx.strokeStyle = trace.colour;
			ctx.beginPath();
			for (const line of shape.lines) {
				line.forEach(([x, state], i) => (i === 0 ? ctx.moveTo(x, levelY(state)) : ctx.lineTo(x, levelY(state))));
			}
			ctx.stroke();
			ctx.globalAlpha = 0.6;
			ctx.fillStyle = trace.colour;
			for (const [left, right] of shape.bands) ctx.fillRect(left, top, right - left, bottom - top);
			ctx.globalAlpha = 1;

			labels.push({ text: trace.label, y: (top + bottom) / 2 });
		});
		ctx.font = `${FONT_PX}px ${colour('--font-mono') || 'monospace'}`;
		for (let row = 0; row < decodedRows; row++) {
			const top = plot.y + plot.h + (logicRows + row) * lane + lane * 0.12;
			const height = lane * 0.76;
			decodeLayer!.draw(ctx, row, { top, height, from, to, toX, colour });
			labels.push({ text: decodeLayer!.names[row], y: top + height / 2 });
		}
		ctx.restore();

		// Lane names, outside the clip so they sit in the margin like the volts do.
		ctx.fillStyle = colour('--label-dim');
		ctx.textAlign = 'right';
		ctx.textBaseline = 'middle';
		// Shortened from the middle if even the widened margin cannot take them.
		for (const label of labels) {
			ctx.fillText(fitLabel(label.text, plot.x - 12, textWidth), plot.x - 8, label.y);
		}

		// Playhead: the instant the drawing is showing.
		if (app.result) {
			const x = toX(Math.min(Math.max(app.playbackTime, from), to));
			ctx.strokeStyle = colour('--accent');
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.moveTo(x, plot.y - 4);
			ctx.lineTo(x, plot.y + plot.h + laneHeight);
			ctx.stroke();
			// A small tab at the top, so it reads as a handle rather than a gridline.
			ctx.fillStyle = colour('--accent');
			ctx.beginPath();
			ctx.moveTo(x - 4, plot.y - 8);
			ctx.lineTo(x + 4, plot.y - 8);
			ctx.lineTo(x, plot.y - 2);
			ctx.closePath();
			ctx.fill();
		}

		// The trigger: a tab on the top edge where it fired, and one on the right
		// edge at its level, in the colour of the trace it watches.
		const source = traces[triggerIndex];
		if (source && triggerLevels) {
			ctx.fillStyle = source.colour;
			if (triggerFrame?.at != null) {
				const x = toX(triggerFrame.at);
				ctx.beginPath();
				ctx.moveTo(x - 5, plot.y - 10);
				ctx.lineTo(x + 5, plot.y - 10);
				ctx.lineTo(x, plot.y - 3);
				ctx.closePath();
				ctx.fill();
				ctx.save();
				ctx.globalAlpha = 0.5;
				ctx.setLineDash([2, 4]);
				ctx.strokeStyle = source.colour;
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.moveTo(x, plot.y);
				ctx.lineTo(x, plot.y + plot.h);
				ctx.stroke();
				ctx.restore();
			}
			const y = mapY(triggerIndex, triggerLevels.level);
			if (y >= plot.y - 1 && y <= plot.y + plot.h + 1) {
				const right = plot.x + plot.w;
				ctx.beginPath();
				ctx.moveTo(right + 1, y);
				ctx.lineTo(right + 9, y - 5);
				ctx.lineTo(right + 9, y + 5);
				ctx.closePath();
				ctx.fill();
			}
		}

		// What the spectrum under the scope is taken over, as a bar along the
		// bottom of the plot: it need not be the screen.
		if (app.spectrum.on && spectrumOf) {
			const a = Math.max(toX(fftSpan.from), plot.x);
			const b = Math.min(toX(fftSpan.to), plot.x + plot.w);
			if (b > a) {
				ctx.save();
				ctx.globalAlpha = 0.6;
				ctx.fillStyle = spectrumOf.colour;
				ctx.fillRect(a, plot.y + plot.h - 3, b - a, 3);
				ctx.restore();
			}
		}

		// The dragged cursors. Whole lines: what follows the pointer is dashed.
		if (cursors) {
			ctx.save();
			ctx.strokeStyle = colour('--label-strong');
			ctx.globalAlpha = 0.7;
			ctx.lineWidth = 1;
			ctx.beginPath();
			for (const place of cursors.t) {
				const x = plot.x + place * plot.w;
				ctx.moveTo(x, plot.y);
				ctx.lineTo(x, plot.y + plot.h + laneHeight);
			}
			for (const place of hasAnalog ? cursors.y : []) {
				const y = plot.y + place * plot.h;
				ctx.moveTo(plot.x, y);
				ctx.lineTo(plot.x + plot.w, y);
			}
			ctx.stroke();
			// Their names on a ground of their own, to be read over any trace.
			ctx.globalAlpha = 1;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			for (const { name, x, y, w, h } of cursorTags(cursors, plot, { w: 19, h: FONT_PX + 4 }, hasAnalog, written)) {
				ctx.fillStyle = colour('--label-strong');
				ctx.beginPath();
				ctx.roundRect(x, y, w, h, 3);
				ctx.fill();
				ctx.fillStyle = colour('--canvas-bg');
				ctx.fillText(name, x + w / 2, y + h / 2 + 0.5);
			}
			ctx.restore();
		}

		// Cursor.
		if (marker !== null) {
			const x = toX(marker);
			ctx.save();
			ctx.setLineDash([3, 3]);
			ctx.strokeStyle = colour('--scope-cursor');
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(x, plot.y);
			ctx.lineTo(x, plot.y + plot.h + laneHeight);
			ctx.stroke();
			ctx.restore();
		}

		if (cursor) {
			ctx.strokeStyle = colour('--scope-cursor');
			ctx.lineWidth = 1;
			ctx.setLineDash([4, 3]);
			ctx.beginPath();
			ctx.moveTo(cursor.x, plot.y);
			ctx.lineTo(cursor.x, plot.y + plot.h + laneHeight);
			ctx.stroke();
			ctx.setLineDash([]);
		}
	}

	/**
	 * The playhead quantized to whole pixels.
	 *
	 * The redraw effect depends on this rather than on the raw time, so a playing
	 * animation repaints the scope only when the line actually moves — sixty
	 * full-canvas repaints a second for a sub-pixel move is not a good trade.
	 */
	const playheadPx = $derived.by(() => {
		const run = app.result;
		if (!run || run.time.length === 0) return -1;
		const plotW = Math.max(size.width - left - PADDING.right, 10);
		return playheadPixel(app.playbackTime, span, plotW);
	});

	/** Where the XY display's beam is: the playhead, moved when its pixel is another. */
	const beamAt = $derived.by(() => {
		const { from, to } = span;
		return playheadPx < 0 ? null : untrack(() => Math.min(Math.max(app.playbackTime, from), to));
	});

	/** Logic lanes there was no room for in the last frame drawn. */
	let hiddenLanes = $state(0);

	/** Simulated time under a pointer. */
	function timeAt(clientX: number): number | null {
		if (!canvas) return null;
		const rect = canvas.getBoundingClientRect();
		const plotW = Math.max(rect.width - left - PADDING.right, 10);
		const fraction = (clientX - rect.left - left) / plotW;
		return span.from + fraction * (span.to - span.from);
	}

	/**
	 * Whether a pointer is on the playhead, close enough to pick it up.
	 *
	 * A finger is wider than a line, so it gets more room than a mouse.
	 */
	function onPlayhead(event: PointerEvent): boolean {
		if (!canvas || !app.result || app.playing) return false;
		const rect = canvas.getBoundingClientRect();
		const plotW = Math.max(rect.width - left - PADDING.right, 10);
		const at = Math.min(Math.max(app.playbackTime, span.from), span.to);
		const x = left + ((at - span.from) / Math.max(span.to - span.from, 1e-15)) * plotW;
		return Math.abs(event.clientX - rect.left - x) <= (event.pointerType === 'touch' ? 14 : 6);
	}

	function seekTo(event: PointerEvent) {
		const t = timeAt(event.clientX);
		if (t !== null) app.seek(t);
	}

	/**
	 * Put the window somewhere, bounded by what is still in memory.
	 *
	 * Both ways: a scope will not scroll back past what it kept, and it will not
	 * scroll forward past the last thing it caught. There is nothing there.
	 */
	function place(from: number, width: number) {
		if (!app.result) return;
		let start = Math.max(from, reach);
		start = Math.min(start, Math.max(held.now - width, reach));
		view = { from: start, to: start + width };
	}

	/** Zoom about the pointer, so whatever is under it stays under it. */
	function zoom(factor: number, about: number) {
		if (!app.result) return;
		const memory = Math.max(held.now - reach, 1e-12);
		const width = Math.min(Math.max((span.to - span.from) * factor, 1e-9), memory);
		const share = (about - span.from) / Math.max(span.to - span.from, 1e-15);
		place(about - share * width, width);
	}

	/** Narrowest and widest the timebase can be turned to. */
	const TIMEBASE = { least: 1e-9, most: 100 };

	/**
	 * Turn the timebase, as the knob on a bench scope does.
	 *
	 * Running, the window follows the sweep at whatever width it has, so the
	 * knob is the width itself — the same setting as the field in the header,
	 * and the run follows it without starting over. Stopped, the trace is a
	 * picture, and the knob zooms the picture about the pointer.
	 */
	function turn(factor: number, about: number | null) {
		if (!app.result) return;
		if (app.playing) {
			const width = Math.min(Math.max(app.stopTime * factor, TIMEBASE.least), TIMEBASE.most);
			app.setStopTime(width);
			return;
		}
		zoom(factor, about ?? (span.from + span.to) / 2);
	}

	/** Index of the sample nearest a time. */
	function indexAt(time: Float64Array, at: number): number {
		let lo = 0;
		let hi = time.length - 1;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (time[mid] < at) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}

	/** What the cursors read, and the difference between them if there are two. */
	const readout = $derived.by(() => {
		const run = app.result;
		if (!run || !cursor || run.time.length === 0) return null;
		const at = cursor.time;
		// Before the samples there is only their envelope, and nothing is read off it.
		const unread = (t: number) => run.older !== undefined && t < run.time[0];
		if (unread(at)) return null;
		const here = indexAt(run.time, at);
		const there = marker === null || unread(marker) ? null : indexAt(run.time, marker);
		const family = logicFamily(app.logicFamily);
		const adrift = t('floating');
		const delta = there === null ? null : run.time[here] - run.time[there];
		return {
			time: run.time[here],
			delta,
			// A cursor pair on two edges is one period, and the frequency is what
			// the person was after; dividing it out by hand is the step that gets
			// skipped.
			rate: delta !== null && Math.abs(delta) > 1e-15 ? 1 / Math.abs(delta) : null,
			values: traces.map((t) => {
				const read = (value: number) =>
					formatWithUnit(settleReading(value, ranges[t.unit].hi - ranges[t.unit].lo), t.unit, 4);
				return {
					key: t.key,
					label: t.label,
					colour: t.colour,
					text: t.floating ? adrift : read(t.samples[here]),
					// The change between the two, which is the number nobody wants to do
					// by subtracting two readings they wrote down.
					delta: there === null || t.floating ? null : read(t.samples[here] - t.samples[there])
				};
			}),
			// And the logic lanes, which read nothing at all until now: a lane is two
			// levels and a label, so "is that a one, and what is a one here" was a
			// question the panel underneath the trace could not answer.
			logic: digitalTraces.map((t) => {
				const state = levelAt(t.events, at, t.opening);
				const volts =
					state === 'high' ? family.v_high : state === 'low' ? family.v_low : null;
				return {
					key: t.key,
					label: t.label,
					colour: t.colour,
					text:
						state === 'high' || state === 'low'
							? `${state === 'high' ? 1 : 0} (${formatWithUnit(volts ?? 0, 'V', 3)})`
							: state === 'highz' ? tc('level', 'highz') : tc('level', 'unknown')
				};
			})
		};
	});

	/** Where a drag started, in screen pixels and in seconds. */
	let dragging: { x: number; from: number } | null = null;
	/** The playhead is held and follows the pointer, for a seek finer than a click. */
	let scrubbing = $state(false);
	/** The pointer is over the playhead, so the plot shows it can be picked up. */
	let overPlayhead = $state(false);

	/** Fingers on the plot, for a pinch. */
	const touches = new Map<number, number>();
	/** How far apart the two fingers were when the last turn was taken from them. */
	let pinchSpread: number | null = null;

	function onDown(event: PointerEvent) {
		// Every pointer, not only a finger: a mouse drag that left the canvas
		// stopped panning at its edge, and one let go outside it left the drag
		// behind.
		canvas?.setPointerCapture(event.pointerId);
		if (event.pointerType === 'touch') {
			touches.set(event.pointerId, event.clientX);
			if (touches.size === 2) {
				// Two fingers: the timebase, and neither of them is a seek or a drag.
				dragging = null;
				scrubbing = false;
				pinchSpread = spread();
				return;
			}
		}
		if (cursors && canvas) {
			const rect = canvas.getBoundingClientRect();
			holding = cursorNear(
				cursors,
				geometry.layout.plot,
				event.clientX - rect.left,
				event.clientY - rect.top,
				event.pointerType === 'touch' ? 16 : 6,
				traces.length > 0
			);
			if (holding) return;
		}
		if (event.shiftKey) {
			// Second press in the same place picks it up again.
			marker =
				marker !== null && cursor && Math.abs(marker - cursor.time) < 1e-12
					? null
					: (cursor?.time ?? null);
			return;
		}
		if (onPlayhead(event)) {
			// Picked up by the line itself: the drag moves it rather than the view.
			scrubbing = true;
			return;
		}
		seekTo(event);
		// Stopped, the trace is a picture that can be dragged along. Running, the
		// newest instant is the only place there is, so there is nowhere to drag to.
		if (!app.playing && canvas) {
			const rect = canvas.getBoundingClientRect();
			dragging = { x: event.clientX - rect.left, from: span.from };
		}
	}

	function onUp(event: PointerEvent) {
		if (canvas?.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
		touches.delete(event.pointerId);
		if (touches.size < 2) pinchSpread = null;
		dragging = null;
		scrubbing = false;
		holding = null;
	}

	function spread(): number {
		const [a, b] = [...touches.values()];
		return Math.abs(a - b);
	}

	function onMove(event: PointerEvent) {
		if (!canvas) return;
		if (touches.has(event.pointerId)) touches.set(event.pointerId, event.clientX);
		if (pinchSpread !== null && touches.size === 2) {
			// Wider apart is a narrower window: what was between the fingers grows to
			// fill the screen. Taken in whole notches so the ratio is exact over the
			// gesture rather than accumulating rounding from every move event.
			const now = spread();
			if (now > 0 && pinchSpread > 0) {
				const [a, b] = [...touches.values()];
				turn(pinchSpread / now, timeAt((a + b) / 2));
				pinchSpread = now;
			}
			return;
		}
		const rect = canvas.getBoundingClientRect();
		const x = event.clientX - rect.left;
		if (holding && cursors) {
			const { plot } = geometry.layout;
			const place =
				holding.axis === 't'
					? (x - plot.x) / plot.w
					: (event.clientY - rect.top - plot.y) / plot.h;
			cursors[holding.axis][holding.index] = Math.min(Math.max(place, 0), 1);
			return;
		}
		const t = timeAt(event.clientX);
		cursor = t !== null && t >= span.from && t <= span.to ? { x, time: t } : null;

		if (scrubbing) {
			if (t !== null) app.seek(Math.min(Math.max(t, span.from), span.to));
			return;
		}
		overPlayhead = event.pointerType !== 'touch' && onPlayhead(event);

		// Dragging pans the window — and only when the sweep has stopped, because a
		// running acquisition has nowhere to be dragged to: the newest instant is
		// the only one there is. Shift is measuring and must not move anything.
		if (dragging && event.buttons & 1 && !event.shiftKey) {
			const plotW = Math.max(rect.width - left - PADDING.right, 10);
			const width = span.to - span.from;
			place(dragging.from + ((dragging.x - x) / plotW) * width, width);
		}
	}

	function onWheel(event: WheelEvent) {
		if (!app.result) return;
		const factor = wheelFactor(event);
		if (factor === null) return;
		event.preventDefault();
		turn(factor, timeAt(event.clientX));
	}

	$effect(() => {
		if (!host) return;
		const observer = new ResizeObserver(([entry]) => {
			size = { width: entry.contentRect.width, height: entry.contentRect.height };
		});
		observer.observe(host);
		return () => observer.disconnect();
	});

	$effect(() => {
		// Redraw whenever anything the plot depends on changes.
		void [
			app.result,
			traces,
			digitalTraces,
			ranges,
			lanes,
			visible,
			separate,
			marker,
			size,
			cursor,
			playheadPx,
			span,
			padding,
			dpr,
			app.channels,
			triggerFrame,
			triggerLevels,
			fftSpan,
			app.spectrum.on,
			decodeLayer,
			geometry,
			app.reference,
			cursors && [...cursors.t, ...cursors.y]
		];
		// Untracked, so the list above is the whole of what repaints it. `draw`
		// reads the raw playback time, and tracked it would repaint the canvas on
		// every frame of the animation however little the line moved — which is
		// what `playheadPx` exists to stop.
		untrack(draw);
	});
</script>

<div class="scope" class:bare class:decoding={app.decoder && !bare && app.analysis === 'transient'} data-scope>
	{#if app.analysis === 'frequency' || app.analysis === 'noise' || app.analysis === 'dc'}
		{#if analysisPlots.view}
			{@const plots = analysisPlots.view}
			{#if app.analysis === 'frequency'}
				<plots.BodePlot />
			{:else if app.analysis === 'noise'}
				<plots.NoisePlot />
			{:else}
				<plots.SweepPlot />
			{/if}
		{:else if analysisPlots.failed}
			<p class="problem" role="alert"><NotLoaded view={analysisPlots} said={t('Cannot load this view. Reload the page.')} /></p>
		{/if}
	{:else}
	<div class="stack" class:sheet={slim.current && !bare} class:split={(app.spectrum.on || app.xy) && !bare} class:xy={app.xy && !bare} class:decoding={app.decoder && !bare}>
	<div class="plot" bind:this={host}>
		<canvas
			aria-label={t('Scope traces')}
			bind:this={canvas}
			style:width="{size.width}px"
			style:height="{size.height}px"
			onpointermove={onMove}
			onpointerdown={onDown}
			onpointerup={onUp}
			onpointercancel={onUp}
			onwheel={onWheel}
			onpointerleave={() => {
				cursor = null;
				overPlayhead = false;
			}}
			class:grab-playhead={overPlayhead || scrubbing}
		></canvas>

		{#if !app.result}
			<p class="empty">
				{app.running ? t('Simulating…') : t('Press Run to simulate.')}
			</p>
		{:else if app.activeProbes.length + app.currentProbes.length === 0}
			<p class="empty">{t('Tick a net to plot it.')}</p>
		{/if}

		{#if note === 'narrowed'}
			<p class="memory" bind:clientHeight={noteHeight} title={t('Sample memory is fixed. Use a shorter timebase to see the full window.')}>
				{t('memory holds {kept} of the {window} window', {
					kept: formatWithUnit(coverage, 's', 3),
					window: formatWithUnit(app.stopTime, 's', 3)
				})}
			</p>
		{:else if note === 'envelope'}
			<p class="memory" bind:clientHeight={noteHeight} title={t('Sample memory is fixed. Older samples keep their minimum and maximum.')}>
				{t('before the last {kept}: minimum and maximum only', { kept: formatWithUnit(exact, 's', 3) })}
			</p>
		{/if}

		{#if busNotDrawn}
			<p class="not-drawn" role="status" bind:clientHeight={bannerHeight} title={t('I²C is not drawn with a window over 10 ms.')}>
				{size.width < 340 ? t('I²C not drawn.') : t('I²C is not drawn with a window over 10 ms.')}
				<Button size="sm" class="h-5 px-1.5 text-3xs" onclick={() => app.setStopTime(I2C_DRAWN_STEP * 200)}>
					{t('Set 10 ms')}
				</Button>
			</p>
		{/if}

		{#if hiddenLanes > 0}
			<p class="lanes-hidden" style:bottom="{foot + 4}px" title={t('Make the scope taller, or untick a net.')}>
				{tn(hiddenLanes, '+{count} lane hidden', '+{count} lanes hidden')}
			</p>
		{/if}

		{#if traces.some((trace) => trace.floating)}
			<p class="lanes-hidden adrift" style:bottom="{foot + 4}px" role="status">
				{t('Floating: {names}', { names: traces.filter((trace) => trace.floating).map((trace) => trace.label).join(', ') })}
			</p>
		{/if}

		{#if readout && readout.values.length + readout.logic.length > 0}
			<div class="readout">
				<span class="time">
					t = {formatWithUnit(readout.time, 's', 4)}
					{#if readout.delta !== null}
						<span class="delta">Δt = {formatWithUnit(readout.delta, 's', 4)}</span>
						{#if readout.rate !== null}
							<span class="delta">1/Δt = {formatWithUnit(readout.rate, 'Hz', 4)}</span>
						{/if}
					{/if}
				</span>
				{#each readout.values as entry (entry.key)}
					<span class="value" style:color={entry.colour}>
						{entry.label} = {entry.text}
						{#if entry.delta !== null}
							<span class="delta">Δ {entry.delta}</span>
						{/if}
					</span>
				{/each}
				{#each readout.logic as entry (entry.key)}
					<span class="value" style:color={entry.colour}>{entry.label} = {entry.text}</span>
				{/each}
				{#if marker === null && !bare}
					<span class="hint">{t('shift-click: measure Δ')}</span>
				{/if}
			</div>
		{/if}
	</div>
	{#if app.spectrum.on && !bare}
		{#if analysisPlots.view}
			{@const plots = analysisPlots.view}
			<plots.SpectrumPlot
				time={app.result?.time ?? null}
				samples={spectrumOf?.samples ?? null}
				from={fftSpan.from}
				to={fftSpan.to}
				whole={fftSpan.whole}
				colour={spectrumOf?.colour ?? 'currentColor'}
				unit={spectrumOf?.unit ?? 'V'}
				sources={sourceItems}
			/>
		{:else if analysisPlots.failed}
			<p class="problem" role="alert"><NotLoaded view={analysisPlots} said={t('Cannot load this view. Reload the page.')} /></p>
		{/if}
	{/if}
	{#if app.xy && !bare}
		<!-- Fetched when it is turned on, as the cursors' and the math channels' panels are. -->
		<Deferred view={xyPlot} class="problem" said={t('Cannot load this view. Reload the page.')}>
			{#snippet children(XyPlot)}
				<XyPlot
					time={app.result?.time ?? null}
					x={xyTraces?.x ?? null}
					y={xyTraces?.y ?? null}
					from={span.from}
					to={span.to}
					now={beamAt}
					mark={cursor?.time ?? null}
					sources={traces.map((t) => ({ value: t.key, label: t.label }))}
				/>
			{/snippet}
		</Deferred>
	{/if}
	{#if app.decoder && !bare}
		<!-- Fetched when it is opened: nothing of the analyzer is in the first download. -->
		<Deferred view={decoderPanel} class="problem" said={t('Cannot load the decoder. Reload the page.')}>
			{#snippet children(DecoderPanel)}<DecoderPanel bind:layer={decodeLayer} onjump={goTo} />{/snippet}
		</Deferred>
	{/if}
	</div>
	{/if}

	{#if !bare}
	{#snippet tool(name: string, title: string, run: () => void, on: boolean, disabled = false)}
		<MenuItem onAction={run} {disabled} {title} class={on ? 'bg-accent/15 font-semibold' : ''}><span class="w-3 text-accent">{on ? '✓' : ''}</span>{name}</MenuItem>
	{/snippet}
	<SignalsPanel slim={slim.current}>
		{#snippet tools()}
			{@render tool(t('Measurements'), t('Frequency, period, duty, RMS, rise time, overshoot'), () => (measuring = !measuring), measuring)}
			{#if app.analysis === 'transient'}
				{@render tool(t('Cursors'), t('Cursors: drag two instants and two levels'), () => (cursors = cursors ? null : newCursors()), cursors !== null)}
				{@render tool(t('Spectrum'), t('Spectrum (FFT): tones, levels, THD'), () => app.setSpectrum({ on: !app.spectrum.on }), app.spectrum.on)}
				{@render tool(t('Decoder'), t('Logic analyzer: decode buses and part signals'), () => (app.decoder = app.decoder ? null : { ...DEFAULT_DECODE }), app.decoder !== null)}
				{@render tool(
					t('Math channel'),
					t('Add a math channel: A+B, A−B, A×B'),
					() => {
						const [a, b = a] = traces.filter((trace) => !trace.key.startsWith('math:'));
						if (a) app.addMath({ a: a.key, op: a.unit === b.unit ? 'sub' : 'mul', b: b.key });
					},
					false,
					traces.length === 0 || app.math.length >= MATH_LIMIT
				)}
				{@render tool(
					t('XY display'),
					t('XY display: one trace against another'),
					() => app.setXy(app.xy ? null : { x: traces[0].key, y: traces[1].key }),
					app.xy !== null,
					app.xy === null && traces.length < 2
				)}
				{@render tool(
					t('Reference'),
					app.reference ? t('Delete the reference traces') : t('Keep the traces as a reference'),
					toggleReference,
					app.reference !== null,
					app.reference === null && traces.length === 0
				)}
			{/if}
			{#if traces.length > 1}
				{@render tool(t('Separate axes'), t('Give each trace its own scale'), () => (separate = !separate), separate)}
			{/if}
			{#if app.analysis === 'transient'}
				<!-- Beside the plot it is always in view. -->
				{#if slim.current}{@render tool(t('Trigger'), '', () => (triggering = !triggering), triggering)}{/if}
				{#if app.result && traces.length + digitalTraces.length > 0}
					<MenuSeparator />
					<MenuGroup label={t('Export')}>
						{#each [['csv', 'CSV'], ['vcd', 'VCD']] as const as [format, heading] (format)}
							<MenuItem onAction={() => exportWaves(format, false)}>{t('{format}: shown span', { format: heading })}</MenuItem>
							<MenuItem onAction={() => exportWaves(format, true)}>{t('{format}: whole record', { format: heading })}</MenuItem>
						{/each}
					</MenuGroup>
				{/if}
			{/if}
		{/snippet}
		{#snippet measures()}
		{#if app.analysis === 'transient'}
			{#if app.math.length > 0}
				<Deferred view={mathPanel} said={t('Cannot load this view. Reload the page.')}>
					{#snippet children(MathPanel)}
						<MathPanel traces={traces.map((t) => ({ key: t.key, label: t.label, unit: t.unit, colour: t.colour }))} />
					{/snippet}
				</Deferred>
			{/if}
			{#if cursors && cursorReading}
				<Deferred view={cursorPanel} said={t('Cannot load this view. Reload the page.')}>
					{#snippet children(CursorPanel)}
						<CursorPanel
							reading={cursorReading!}
							sources={sourceItems}
							source={cursorSource}
							onsource={(index) => cursors && (cursors.source = index)}
						/>
					{/snippet}
				</Deferred>
			{/if}
			{#if !slim.current || triggering || app.trigger.mode !== 'off'}
				<TriggerPanel
					sources={sourceItems}
					status={triggerFrame?.status ?? null}
					resolved={triggerLevels}
					unit={traces[triggerIndex]?.unit ?? 'V'}
					{arm}
				/>
			{/if}
		{/if}
		{#if measurements.length > 0 || logicMeasurements.length > 0}
			<!--
				Each of these is something you could get from two cursors and some
				arithmetic. Doing it by hand is slow, and being slow is the reason
				nobody checks.
			-->
			<div class="measures">
				{#each measurements as row (row.key)}
					{@const m = row.m!}
					<div class="measure">
						<span class="who" style:color={row.colour}>{row.label}</span>
						<dl>
							{#if row.floating}
								<dt></dt>
								<dd class="folded">{t('floating')}</dd>
							{:else}
							<dt>{tc('measure', 'pk-pk')}</dt>
							<dd>{formatWithUnit(m.peakToPeak, row.unit, 3)}</dd>
							<dt>{tc('measure', 'mean')}</dt>
							<dd>{formatWithUnit(m.mean, row.unit, 3)}</dd>
							<dt>{tc('measure', 'rms')}</dt>
							<dd>{formatWithUnit(m.rms, row.unit, 3)}</dd>
							{#if m.frequency !== null && m.period !== null}
								<dt>{tc('measure', 'freq')}</dt>
								<dd>{formatWithUnit(m.frequency, 'Hz', 3)}</dd>
								<dt>{tc('measure', 'period')}</dt>
								<dd>{formatWithUnit(m.period, 's', 3)}</dd>
								<dt>{tc('measure', 'duty')}</dt>
								<dd>{Math.round((m.duty ?? 0) * 100)}%</dd>
							{/if}
							{#if m.riseTime !== null}
								<dt>{tc('measure', 'rise')}</dt>
								<dd>{formatWithUnit(m.riseTime, 's', 3)}</dd>
							{/if}
							{#if m.overshoot !== null && m.overshoot > 0.005}
								<dt>{tc('measure', 'over')}</dt>
								<dd>{Math.round(m.overshoot * 100)}%</dd>
							{/if}
							{#if row.averaged}
								<dt></dt>
								<dd class="folded" title={t('Driven by a logic net that switches faster than this timebase. The trace is the time average. Zoom in to see the edges.')}>
									{t('averaged')}
								</dd>
							{/if}
							{/if}
						</dl>
					</div>
				{/each}
				{#each logicMeasurements as row (row.key)}
					<div class="measure">
						<span class="who" style:color={row.colour}>{row.label}</span>
						{#if row.m}
							{@const m = row.m}
							<dl>
								<dt>{tc('measure', 'freq')}</dt>
								<dd>{formatWithUnit(m.frequency, 'Hz', 3)}</dd>
								<dt>{tc('measure', 'period')}</dt>
								<dd>{formatWithUnit(m.period, 's', 3)}</dd>
								<dt>{tc('measure', 'duty')}</dt>
								<dd>{Math.round(m.duty * 100)}%</dd>
								<dt>{tc('measure', 'cycles')}</dt>
								<dd title={t('Whole cycles in the average')}>{m.cycles}</dd>
								{#if m.folded}
									<dt></dt>
									<dd class="folded" title={t('Switches faster than this timebase. Values are averaged over the busy span (the band). Zoom in to see the edges.')}>
										{tc('net', 'busy')}
									</dd>
								{/if}
							</dl>
						{:else}
							<span class="waiting" title={t('Needs two rising edges')}>
								{t('no full cycle yet')}
							</span>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
		{#if app.analysis === 'noise'}
			<NoiseSummary />
		{/if}

		{/snippet}
		{#snippet footer()}
		{#if app.analysis === 'frequency' && app.acResult}
			<!-- Each figure kept whole, so a narrow column breaks between them, never inside one. -->
			<footer>
				<span>{tn(app.acResult.frequencies.length, '{count} point', '{count} points')}</span> ·
				<span>{app.acResult.elapsedMs.toFixed(0)} ms</span>
			</footer>
		{/if}

		{#if app.analysis === 'noise' && app.noiseResult}
			<footer>
				<span>{app.noiseResult.elapsedMs.toFixed(0)} ms</span>
			</footer>
		{/if}

		{#if app.analysis === 'dc' && app.dcResult}
			<footer>
				<span>{tn(app.dcResult.values.length, '{count} point', '{count} points')}</span> ·
				<span>{app.dcResult.elapsedMs.toFixed(0)} ms</span>
			</footer>
		{/if}

		{#if app.analysis === 'transient' && app.result}
			<footer>
				<span>{tn(app.result.stats.accepted_steps, '{count} step', '{count} steps')}</span> ·
				<span>{tn(app.result.stats.newton_iterations, '{count} iteration', '{count} iterations')}</span> ·
				<span title={t('Solve time on this machine')}>{app.result.elapsedMs.toFixed(0)} ms</span>
			</footer>
		{/if}
		{/snippet}
	</SignalsPanel>
	{/if}
</div>

<style>
	.measures {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		padding: 0.4rem 0.15rem 0;
		border-top: 1px solid var(--border);
		margin-top: 0.4rem;
	}

	.measure .who {
		font-size: var(--text-3xs);
		font-family: var(--font-mono);
	}

	.measure .waiting {
		display: block;
		font-size: var(--text-3xs);
		color: var(--label-dim);
		font-style: italic;
	}

	.measure .folded {
		color: var(--label-dim);
		font-style: italic;
	}

	.measure dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.05rem 0.4rem;
		margin: 0.15rem 0 0;
		font-size: var(--text-3xs);
	}

	.measure dt {
		color: var(--label-dim);
	}

	.measure dd {
		margin: 0;
		text-align: right;
		font-family: var(--font-mono);
		color: var(--label-strong);
	}

	.readout .delta {
		margin-left: 0.35rem;
		opacity: 0.8;
	}

	.readout .hint {
		opacity: 0.5;
		font-style: italic;
	}

	.scope {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 210px;
		/*
			Explicit, because the row would otherwise size itself to the canvas —
			which is sized to the row. Nothing in that loop can ever shrink, so a
			scope that lost height kept its old canvas and spilled off the page.
		*/
		grid-template-rows: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
		background: var(--panel-bg);
	}

	@media (max-width: 900px), (max-width: 959px) and (max-height: 500px) {
		.scope {
			grid-template-columns: minmax(0, 1fr) 160px;
		}
	}

	.scope.bare {
		grid-template-columns: minmax(0, 1fr);
	}

	.stack {
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		min-width: 0;
		min-height: 0;
	}

	.stack.split {
		grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
	}

	/* The analyzer is a column beside the plot, and beside the spectrum under it. */
	.stack.decoding {
		grid-template-columns: minmax(0, 1fr) auto;
	}

	.stack.decoding > :global(section[aria-label]:last-child) {
		grid-column: 2;
		grid-row: 1 / -1;
	}

	/* The XY display is beside the plot, where it is nearer square than under it. */
	.stack.xy:not(.decoding) {
		grid-template-rows: minmax(0, 1fr);
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
	}

	/* On a phone it takes the plot's place, as XY does on a bench scope's one screen. */
	@media (max-width: 700px), (min-width: 560px) and (max-width: 959px) and (max-height: 500px) {
		.stack.xy:not(.decoding) {
			grid-template-columns: minmax(0, 1fr);
		}

		.stack.xy:not(.decoding) > .plot {
			display: none;
		}
	}

	/*
		A phone has no width for columns. The plot takes all of it, with one row
		under it for the signals, and what is asked for under that. What was decoded
		is under the plot, and scrolls with it.
	*/
	@media (max-width: 700px), (min-width: 560px) and (max-width: 959px) and (max-height: 500px) {
		.scope:not(.bare) {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: minmax(0, 1fr) fit-content(55%);
		}

		/* As many signals side by side as fit. */
		.measures {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
			gap: 0.6rem 1.25rem;
			padding: 0.5rem 0.75rem;
		}

		.scope.decoding > .stack {
			overflow-y: auto;
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: none;
			grid-auto-rows: 11rem;
		}

		.scope.decoding > .stack > :global(section[aria-label]:last-child) {
			grid-column: 1;
			grid-row: auto;
			width: 100%;
			border-inline-start: 0;
			border-block-start: 1px solid var(--border);
		}
	}

	.not-drawn {
		position: absolute;
		top: 0.4rem;
		left: 50%;
		translate: -50% 0;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		align-items: center;
		gap: 0.25rem 0.5rem;
		width: max-content;
		max-width: calc(100% - 1rem);
		text-align: center;
		margin: 0;
		padding: 0.2rem 0.5rem;
		border: 1px solid var(--border-strong);
		border-radius: 0.4rem;
		background: var(--raised);
		color: var(--label-strong);
		font-size: var(--text-3xs);
	}

	.plot {
		position: relative;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
		--scope-grid: var(--grid-line);
	}

	canvas {
		display: block;
		cursor: crosshair;
		/* The plot takes the fingers: a pinch is the timebase, a drag is a pan. */
		touch-action: none;
	}

	canvas.grab-playhead {
		cursor: ew-resize;
	}

	.empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		margin: 0;
		color: var(--label-dim);
		font-size: var(--text-ui);
		pointer-events: none;
	}

	/* Bottom left, under the time axis: `foot` keeps the room. */
	.memory {
		position: absolute;
		left: 12px;
		bottom: 4px;
		margin: 0;
		font-family: var(--font-mono);
		font-size: var(--text-2xs);
		color: var(--label-dim);
		pointer-events: auto;
		background: color-mix(in srgb, var(--panel-bg) 85%, transparent);
		padding: 0.15rem 0.4rem;
		border-radius: var(--radius-sm);
	}

	.readout {
		position: absolute;
		top: 8px;
		right: 12px;
		display: flex;
		gap: 0.75rem;
		flex-wrap: wrap;
		justify-content: flex-end;
		font-family: var(--font-mono);
		font-size: var(--text-2xs);
		pointer-events: none;
		/* Nearly opaque, with a frame: it sits over the traces it describes. */
		background: color-mix(in srgb, var(--raised) 94%, transparent);
		border: 1px solid var(--border);
		padding: 0.25rem 0.5rem;
		border-radius: var(--radius-sm);
	}

	.readout .time {
		color: var(--label-dim);
	}

	footer span {
		white-space: nowrap;
	}

	.lanes-hidden.adrift {
		right: auto;
		left: 12px;
	}
	.lanes-hidden {
		position: absolute;
		right: 12px;
		margin: 0;
		font-family: var(--font-mono);
		font-size: var(--text-2xs);
		color: var(--label-dim);
		background: color-mix(in srgb, var(--panel-bg) 85%, transparent);
		padding: 0.15rem 0.4rem;
		border-radius: var(--radius-sm);
	}

	footer {
		border-top: 1px solid var(--border);
		padding: 0.4rem 0.75rem;
		font-size: var(--text-2xs);
		color: var(--label-dim);
		font-family: var(--font-mono);
	}
</style>
