<script lang="ts">
	/**
	 * Frequency response: magnitude in decibels over phase in degrees, both
	 * against a logarithmic frequency axis.
	 *
	 * Two stacked panels sharing one x-axis rather than two y-scales on one plot.
	 * A dual-axis chart makes the reader guess which curve belongs to which scale,
	 * and here the two quantities have nothing to do with each other numerically —
	 * the only thing they share is the frequency they were measured at.
	 */
	import { t, tc } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';
	import { bodePanels, phaseStep, stepsWithin, type Rect } from '$lib/plot-layout';
	import { watchPixelRatio } from '$lib/canvas/pixel-ratio';

	let canvas = $state<HTMLCanvasElement | null>(null);
	let host = $state<HTMLDivElement | null>(null);
	let size = $state({ width: 0, height: 0 });
	let cursor = $state<number | null>(null);

	const PADDING = { left: 58, right: 52, top: 12, bottom: 26 };
	/** Fraction of the plot height given to magnitude; phase gets the rest. */
	const MAGNITUDE_SHARE = 0.62;

	interface Trace {
		/** The probe's own key: labels are free text, and two can read the same. */
		key: string;
		label: string;
		colour: string;
		magnitudeDb: Float64Array;
		phase: Float64Array;
	}

	/** A magnitude in decibels, re 1 V or 1 A as it is one or the other. */
	function decibels(magnitude: Float64Array): Float64Array {
		const db = new Float64Array(magnitude.length);
		for (let i = 0; i < magnitude.length; i++) {
			// A true zero is minus infinity decibels; floor it well below
			// anything a plot would show rather than letting it break the scale.
			db[i] = 20 * Math.log10(Math.max(magnitude[i], 1e-12));
		}
		return db;
	}

	const voltages = $derived.by((): Trace[] => {
		const run = app.acResult;
		if (!run) return [];
		const out: Trace[] = [];
		for (const probe of app.activeProbes) {
			if (!probe.analog || probe.analog === 'gnd') continue;
			const index = run.unknownNames.indexOf(`v(${probe.analog})`);
			if (index < 0) continue;
			out.push({
				key: probe.key,
				label: probe.label,
				colour: probe.colour,
				magnitudeDb: decibels(run.magnitude[index]),
				phase: run.phase[index]
			});
		}
		return out;
	});

	const currents = $derived.by((): Trace[] => {
		const run = app.acResult;
		if (!run) return [];
		return app.currentProbes.flatMap(({ key, label, colour }) => {
			const found = run.currents.get(key);
			return found ? [{ key, label, colour, magnitudeDb: decibels(found.magnitude), phase: found.phase }] : [];
		});
	});

	const traces = $derived([...voltages, ...currents]);

	function magnitudeRange(traces: Trace[]): { lo: number; hi: number } {
		let lo = Infinity;
		let hi = -Infinity;
		for (const trace of traces) {
			for (const v of trace.magnitudeDb) {
				if (!Number.isFinite(v)) continue;
				if (v < lo) lo = v;
				if (v > hi) hi = v;
			}
		}
		if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: -60, hi: 20 };
		// Never show more than 140 dB of range: below that the interesting part
		// of a response gets squashed into a few pixels by one deep null.
		lo = Math.max(lo, hi - 140);
		const pad = Math.max((hi - lo) * 0.08, 3);
		return { lo: lo - pad, hi: hi + pad };
	}

	const dbRange = $derived(magnitudeRange(voltages.length > 0 ? voltages : currents));
	/** The currents' own, where they have a panel under the voltages'. */
	const currentRange = $derived(magnitudeRange(currents));
	const both = $derived(voltages.length > 0 && currents.length > 0);

	const phaseRange = $derived.by(() => {
		let lo = Infinity;
		let hi = -Infinity;
		for (const trace of traces) {
			for (const v of trace.phase) {
				if (v < lo) lo = v;
				if (v > hi) hi = v;
			}
		}
		if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: -180, hi: 180 };
		if (hi - lo < 30) return { lo: lo - 20, hi: hi + 20 };
		const pad = (hi - lo) * 0.08;
		return { lo: lo - pad, hi: hi + pad };
	});

	function niceStep(span: number, target: number): number {
		const raw = span / Math.max(target, 1);
		const power = Math.pow(10, Math.floor(Math.log10(raw)));
		for (const m of [1, 2, 5, 10]) if (power * m >= raw) return power * m;
		return power * 10;
	}

	/**
	 * The theme's colours, read once rather than on every draw — and the Bode
	 * plot draws on every pointer move. Forgotten when the canvas is resized
	 * and when the system theme changes, which is when they can change.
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

	let dpr = $state(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
	$effect(() => watchPixelRatio(window, (ratio) => (dpr = ratio)));

	/**
	 * Size the backing store when the size or density changes, not on every
	 * draw: assigning a canvas's width reallocates it even when the number is
	 * the same.
	 */
	$effect(() => {
		if (!canvas) return;
		canvas.width = Math.round(size.width * dpr);
		canvas.height = Math.round(size.height * dpr);
		colours = new Map();
	});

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

	/** Run `paint` with drawing confined to one panel. */
	function within(ctx: CanvasRenderingContext2D, panel: Rect, paint: () => void) {
		ctx.save();
		ctx.beginPath();
		// A line's width of slack, so a curve along the frame is not shaved.
		ctx.rect(panel.x - 1, panel.y - 1, panel.w + 2, panel.h + 2);
		ctx.clip();
		paint();
		ctx.restore();
	}

	function draw() {
		if (!canvas || size.width === 0) return;
		const run = app.acResult;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, size.width, size.height);
		ctx.font = `11px ${colour('--font-mono') || 'monospace'}`;

		const panels = bodePanels(size, PADDING, MAGNITUDE_SHARE, both ? 14 : 10, both);
		const plotW = panels.magnitude.w;
		const phaseTop = panels.phase.y;
		const phaseH = panels.phase.h;

		if (!run || run.frequencies.length === 0) return;

		const f0 = Math.log10(Math.max(run.frequencies[0], 1e-12));
		const f1 = Math.log10(Math.max(run.frequencies[run.frequencies.length - 1], 1e-11));
		const toX = (hz: number) =>
			PADDING.left + ((Math.log10(Math.max(hz, 1e-12)) - f0) / Math.max(f1 - f0, 1e-9)) * plotW;
		const magnitudes = [
			{
				rect: panels.magnitude,
				range: dbRange,
				traces: voltages.length > 0 ? voltages : currents,
				title: voltages.length > 0 ? tc('axis', 'magnitude') : tc('axis', 'current magnitude, dB re 1 A')
			},
			...(panels.current
				? [{ rect: panels.current, range: currentRange, traces: currents, title: tc('axis', 'current magnitude, dB re 1 A') }]
				: [])
		];
		const toY = (rect: Rect, range: { lo: number; hi: number }, db: number) =>
			rect.y + rect.h - ((db - range.lo) / (range.hi - range.lo)) * rect.h;
		const toPhaseY = (deg: number) =>
			phaseTop + phaseH - ((deg - phaseRange.lo) / (phaseRange.hi - phaseRange.lo)) * phaseH;

		// Decade gridlines, with the 2..9 subdivisions drawn fainter — that ladder
		// is how you read a log axis at a glance.
		let written = -Infinity;
		for (let decade = Math.floor(f0); decade <= Math.ceil(f1); decade++) {
			for (let m = 1; m < 10; m++) {
				const hz = m * Math.pow(10, decade);
				const x = toX(hz);
				if (x < PADDING.left - 1 || x > PADDING.left + plotW + 1) continue;
				ctx.strokeStyle = m === 1 ? colour('--grid-line') : colour('--grid-minor');
				ctx.lineWidth = 1;
				ctx.beginPath();
				for (const { rect } of magnitudes) {
					ctx.moveTo(x, rect.y);
					ctx.lineTo(x, rect.y + rect.h);
				}
				ctx.moveTo(x, phaseTop);
				ctx.lineTo(x, phaseTop + phaseH);
				ctx.stroke();
				if (m === 1) {
					// A decade with no room for its name keeps its line.
					const name = formatWithUnit(hz, 'Hz', 3);
					const half = ctx.measureText(name).width / 2;
					if (x - half < written + 6) continue;
					written = x + half;
					ctx.fillStyle = colour('--label-dim');
					ctx.textAlign = 'center';
					ctx.textBaseline = 'top';
					ctx.fillText(name, x, size.height - PADDING.bottom + 6);
				}
			}
		}

		ctx.textAlign = 'right';
		ctx.textBaseline = 'middle';
		for (const { rect, range } of magnitudes) {
			// Fewer in a short panel, so the labels do not touch.
			const step = niceStep(range.hi - range.lo, Math.min(4, Math.floor(rect.h / 16)));
			for (let db = Math.ceil(range.lo / step) * step; db <= range.hi; db += step) {
				const y = toY(rect, range, db);
				ctx.strokeStyle = Math.abs(db) < 1e-9 ? colour('--scope-axis') : colour('--grid-line');
				ctx.beginPath();
				ctx.moveTo(PADDING.left, y);
				ctx.lineTo(PADDING.left + plotW, y);
				ctx.stroke();
				ctx.fillStyle = colour('--label-dim');
				ctx.fillText(`${db.toFixed(0)} dB`, PADDING.left - 8, y);
			}
		}

		// In divisions of a turn: a phase axis marked 0° and −100° is one nobody
		// reads a phase in.
		for (const deg of stepsWithin(phaseRange.lo, phaseRange.hi, phaseStep(phaseRange.hi - phaseRange.lo))) {
			const y = toPhaseY(deg);
			ctx.strokeStyle = colour('--grid-line');
			ctx.beginPath();
			ctx.moveTo(PADDING.left, y);
			ctx.lineTo(PADDING.left + plotW, y);
			ctx.stroke();
			ctx.fillStyle = colour('--label-dim');
			ctx.fillText(`${deg.toFixed(0)}°`, PADDING.left - 8, y);
		}

		// Phase is drawn dashed so the two panels are never confused for one plot.
		// Each panel clipped to itself: the axis shows at most 140 dB, and a deep
		// null below that ran the magnitude curve down through the phase panel.
		ctx.lineWidth = 1.6;
		ctx.lineJoin = 'round';
		for (const { rect, range, traces } of magnitudes) {
			for (const trace of traces) {
				ctx.strokeStyle = trace.colour;
				within(ctx, rect, () => {
					ctx.setLineDash([]);
					ctx.beginPath();
					for (let i = 0; i < run.frequencies.length; i++) {
						const x = toX(run.frequencies[i]);
						const y = toY(rect, range, trace.magnitudeDb[i]);
						if (i === 0) ctx.moveTo(x, y);
						else ctx.lineTo(x, y);
					}
					ctx.stroke();
				});
			}
		}

		for (const trace of traces) {
			ctx.strokeStyle = trace.colour;
			within(ctx, panels.phase, () => {
				ctx.setLineDash([4, 3]);
				ctx.beginPath();
				for (let i = 0; i < run.frequencies.length; i++) {
					const x = toX(run.frequencies[i]);
					const y = toPhaseY(trace.phase[i]);
					if (i === 0) ctx.moveTo(x, y);
					else ctx.lineTo(x, y);
				}
				ctx.stroke();
				ctx.setLineDash([]);
			});
		}

		if (cursor !== null && cursor >= PADDING.left && cursor <= PADDING.left + plotW) {
			ctx.strokeStyle = colour('--scope-cursor');
			ctx.lineWidth = 1;
			ctx.setLineDash([4, 3]);
			ctx.beginPath();
			ctx.moveTo(cursor, PADDING.top);
			ctx.lineTo(cursor, phaseTop + phaseH);
			ctx.stroke();
			ctx.setLineDash([]);
		}

		ctx.fillStyle = colour('--label-dim');
		ctx.textAlign = 'left';
		// Each in the gap over its panel: inside it, its own curve ran through the words.
		ctx.textBaseline = 'bottom';
		for (const { rect, title } of magnitudes) ctx.fillText(title, PADDING.left + 6, rect.y);
		ctx.fillText(tc('axis', 'phase (dashed)'), PADDING.left + 6, phaseTop);
	}

	const readout = $derived.by(() => {
		const run = app.acResult;
		if (!run || cursor === null || run.frequencies.length === 0) return null;
		const plotW = Math.max(size.width - PADDING.left - PADDING.right, 10);
		const f0 = Math.log10(Math.max(run.frequencies[0], 1e-12));
		const f1 = Math.log10(Math.max(run.frequencies[run.frequencies.length - 1], 1e-11));
		const hz = Math.pow(10, f0 + ((cursor - PADDING.left) / plotW) * (f1 - f0));

		let nearest = 0;
		for (let i = 1; i < run.frequencies.length; i++) {
			if (Math.abs(Math.log10(run.frequencies[i]) - Math.log10(hz)) <
				Math.abs(Math.log10(run.frequencies[nearest]) - Math.log10(hz))) nearest = i;
		}
		return {
			hz: run.frequencies[nearest],
			values: traces.map((t) => ({
				key: t.key,
				label: t.label,
				colour: t.colour,
				db: t.magnitudeDb[nearest],
				phase: t.phase[nearest]
			}))
		};
	});

	$effect(() => {
		if (!host) return;
		const observer = new ResizeObserver(([entry]) => {
			size = { width: entry.contentRect.width, height: entry.contentRect.height };
		});
		observer.observe(host);
		return () => observer.disconnect();
	});

	$effect(() => {
		void [app.acResult, traces, dbRange, currentRange, phaseRange, size, cursor, dpr];
		draw();
	});
</script>

<div class="bode" bind:this={host}>
	<canvas
		aria-label={t('Frequency response plot')}
		bind:this={canvas}
		style:width="{size.width}px"
		style:height="{size.height}px"
		onpointermove={(e) => (cursor = e.clientX - e.currentTarget.getBoundingClientRect().left)}
		onpointerleave={() => (cursor = null)}
	></canvas>

	{#if !app.acResult}
		<p class="empty">
			{app.running ? t('Sweeping…') : t('Press Run to sweep.')}
		</p>
	{:else if traces.length === 0}
		<p class="empty">{t('Tick a net to plot its response.')}</p>
	{/if}

	{#if (readout && readout.values.length > 0) || (app.acResult && app.unswept.length > 0)}
		<div class="readout">
			{#if readout && readout.values.length > 0}
				<span class="freq">{formatWithUnit(readout.hz, 'Hz', 4)}</span>
				{#each readout.values as entry (entry.key)}
					<span style:color={entry.colour}>
						{entry.label} {(Math.round(entry.db * 10) / 10 || 0).toFixed(1)} dB · {Math.round(entry.phase) || 0}°
					</span>
				{/each}
			{/if}
			{#if app.acResult}
				{#each app.unswept as probe (probe.key)}
					<span style:color={probe.colour}>{t('{name}: no figure in a sweep', { name: probe.label })}</span>
				{/each}
			{/if}
		</div>
	{/if}
</div>

<style>
	.bode {
		position: relative;
		min-width: 0;
		height: 100%;
	}

	canvas {
		display: block;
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
		text-align: center;
		padding: 0 2rem;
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
		/* Nearly opaque, with a frame: it sits over the curves it describes. */
		background: color-mix(in srgb, var(--raised) 94%, transparent);
		border: 1px solid var(--border);
		padding: 0.25rem 0.5rem;
		border-radius: var(--radius-sm);
	}

	.freq {
		color: var(--label-dim);
	}
</style>
