<script lang="ts">
	/**
	 * Noise spectral density against frequency, both logarithmic: at each plotted
	 * net, and under it the same referred to the input source.
	 */
	import { t, tc } from '$lib/i18n';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit, formatValue } from '$lib/units';
	import type { Rect } from '$lib/plot-layout';
	import { watchPixelRatio } from '$lib/canvas/pixel-ratio';

	let canvas = $state<HTMLCanvasElement | null>(null);
	let host = $state<HTMLDivElement | null>(null);
	let size = $state({ width: 0, height: 0 });
	let cursor = $state<number | null>(null);

	const PADDING = { left: 46, right: 14, top: 18, bottom: 26 };
	const GAP = 20;
	/** Decades shown under the highest, so one deep null does not flatten the rest. */
	const DEEPEST = 8;

	interface Trace {
		key: string;
		label: string;
		colour: string;
		frequencies: Float64Array;
		/** V/√Hz at the net. */
		output: Float64Array;
		/** Per root hertz at the input; empty without one. */
		input: Float64Array;
	}

	const roots = (density: Float64Array) => density.map(Math.sqrt);

	/** The traces of the last run whose nets are still plotted, in their colours. */
	const traces = $derived.by((): Trace[] => {
		const result = app.noiseResult;
		if (!result) return [];
		return result.traces.flatMap(({ net, run }) => {
			const probe = app.activeProbes.find((p) => p.analog === net);
			if (!probe) return [];
			return [{
				key: probe.key,
				label: probe.label,
				colour: probe.colour,
				frequencies: run.frequencies,
				output: roots(run.output),
				input: roots(run.input)
			}];
		});
	});

	const inputUnit = $derived(app.noiseResult?.input?.unit ?? 'V');
	const referred = $derived(traces.some((trace) => trace.input.some(Number.isFinite)));

	/** The decades an axis covers, as base-ten exponents. */
	function decades(series: Float64Array[]): { lo: number; hi: number } {
		let lo = Infinity;
		let hi = -Infinity;
		for (const values of series) {
			for (const v of values) {
				if (!(v > 0 && Number.isFinite(v))) continue;
				lo = Math.min(lo, Math.log10(v));
				hi = Math.max(hi, Math.log10(v));
			}
		}
		if (lo > hi) return { lo: -9, hi: -7 };
		lo = Math.max(lo, hi - DEEPEST);
		// At least a decade, so white noise is a line across the middle of one.
		const pad = Math.max((1.2 - (hi - lo)) / 2, 0.12);
		return { lo: lo - pad, hi: hi + pad };
	}

	const outputRange = $derived(decades(traces.map((trace) => trace.output)));
	const inputRange = $derived(decades(traces.map((trace) => trace.input)));

	/** The span of the frequency axis, as base-ten exponents. */
	const span = $derived.by(() => {
		const first = traces[0]?.frequencies;
		if (!first || first.length === 0) return null;
		const f0 = Math.log10(first[0]);
		return { f0, f1: Math.max(Math.log10(first[first.length - 1]), f0 + 1e-9) };
	});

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

	const width = () => Math.max(size.width - PADDING.left - PADDING.right, 10);

	function panels(): { output: Rect; input: Rect | null } {
		const w = width();
		const total = Math.max(size.height - PADDING.top - PADDING.bottom, 20);
		const h = referred ? Math.max((total - GAP) / 2, 10) : total;
		return {
			output: { x: PADDING.left, y: PADDING.top, w, h },
			input: referred ? { x: PADDING.left, y: PADDING.top + h + GAP, w, h } : null
		};
	}

	function draw() {
		if (!canvas || size.width === 0) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, size.width, size.height);
		if (!span) return;
		ctx.font = `11px ${colour('--font-mono') || 'monospace'}`;

		const { f0, f1 } = span;
		const plotW = width();
		const toX = (hz: number) => PADDING.left + ((Math.log10(hz) - f0) / (f1 - f0)) * plotW;
		const { output, input } = panels();
		const stacked = [
			{ rect: output, range: outputRange, values: (trace: Trace) => trace.output, title: tc('axis', 'output noise, V/√Hz') },
			...(input
				? [{
						rect: input,
						range: inputRange,
						values: (trace: Trace) => trace.input,
						title: inputUnit === 'A' ? tc('axis', 'input-referred, A/√Hz') : tc('axis', 'input-referred, V/√Hz')
					}]
				: [])
		];
		const bottom = stacked[stacked.length - 1].rect;

		// Decade gridlines in frequency, with the 2..9 subdivisions fainter.
		let written = -Infinity;
		for (let decade = Math.floor(f0); decade <= Math.ceil(f1); decade++) {
			for (let m = 1; m < 10; m++) {
				const hz = m * 10 ** decade;
				const x = toX(hz);
				if (x < PADDING.left - 1 || x > PADDING.left + plotW + 1) continue;
				ctx.strokeStyle = m === 1 ? colour('--grid-line') : colour('--grid-minor');
				ctx.lineWidth = 1;
				ctx.beginPath();
				for (const { rect } of stacked) {
					ctx.moveTo(x, rect.y);
					ctx.lineTo(x, rect.y + rect.h);
				}
				ctx.stroke();
				if (m === 1) {
					const name = formatWithUnit(hz, 'Hz', 3);
					const half = ctx.measureText(name).width / 2;
					if (x - half < written + 6 || x + half > size.width) continue;
					written = x + half;
					ctx.fillStyle = colour('--label-dim');
					ctx.textAlign = 'center';
					ctx.textBaseline = 'top';
					ctx.fillText(name, x, bottom.y + bottom.h + 6);
				}
			}
		}

		for (const { rect, range, values, title } of stacked) {
			const toY = (v: number) => rect.y + rect.h - ((Math.log10(v) - range.lo) / (range.hi - range.lo)) * rect.h;
			// Labels at 1, 2 and 5 while there is room for them, at the decades alone when not.
			const perDecade = rect.h / (range.hi - range.lo);
			const named = perDecade > 70 ? [1, 2, 5] : perDecade > 40 ? [1, 3] : [1];
			ctx.textAlign = 'right';
			ctx.textBaseline = 'middle';
			let labelled = Infinity;
			for (let decade = Math.floor(range.lo); decade <= Math.ceil(range.hi); decade++) {
				for (let m = 1; m < 10; m++) {
					const value = m * 10 ** decade;
					const y = toY(value);
					if (y < rect.y - 0.5 || y > rect.y + rect.h + 0.5) continue;
					ctx.strokeStyle = m === 1 ? colour('--grid-line') : colour('--grid-minor');
					ctx.beginPath();
					ctx.moveTo(PADDING.left, y);
					ctx.lineTo(PADDING.left + plotW, y);
					ctx.stroke();
					if (named.includes(m) && labelled - y >= 12) {
						labelled = y;
						ctx.fillStyle = colour('--label-dim');
						ctx.fillText(formatValue(value, 3), PADDING.left - 6, y);
					}
				}
			}

			ctx.save();
			ctx.beginPath();
			ctx.rect(rect.x - 1, rect.y - 1, rect.w + 2, rect.h + 2);
			ctx.clip();
			ctx.lineWidth = 1.6;
			ctx.lineJoin = 'round';
			for (const trace of traces) {
				const series = values(trace);
				ctx.strokeStyle = trace.colour;
				ctx.beginPath();
				let down = false;
				for (let i = 0; i < series.length; i++) {
					// Nothing to draw where nothing gets through from the source.
					if (!(series[i] > 0 && Number.isFinite(series[i]))) {
						down = false;
						continue;
					}
					const x = toX(trace.frequencies[i]);
					if (down) ctx.lineTo(x, toY(series[i]));
					else ctx.moveTo(x, toY(series[i]));
					down = true;
				}
				ctx.stroke();
			}
			ctx.restore();

			ctx.fillStyle = colour('--label-dim');
			ctx.textAlign = 'left';
			ctx.textBaseline = 'bottom';
			ctx.fillText(title, PADDING.left, rect.y - 3);
		}

		if (cursor !== null && cursor >= PADDING.left && cursor <= PADDING.left + plotW) {
			ctx.strokeStyle = colour('--scope-cursor');
			ctx.lineWidth = 1;
			ctx.setLineDash([4, 3]);
			ctx.beginPath();
			ctx.moveTo(cursor, PADDING.top);
			ctx.lineTo(cursor, bottom.y + bottom.h);
			ctx.stroke();
			ctx.setLineDash([]);
		}
	}

	/** The point of a trace nearest a frequency, on the logarithmic axis. */
	function nearest(frequencies: Float64Array, hz: number): number {
		let best = 0;
		for (let i = 1; i < frequencies.length; i++) {
			if (Math.abs(Math.log(frequencies[i] / hz)) < Math.abs(Math.log(frequencies[best] / hz))) best = i;
		}
		return best;
	}

	const readout = $derived.by(() => {
		if (!span || cursor === null) return null;
		const hz = 10 ** (span.f0 + ((cursor - PADDING.left) / width()) * (span.f1 - span.f0));
		// A net a source holds has no noise to read, and the box is over the plot.
		const noisy = traces.filter((trace) => trace.output.some((v) => v > 0));
		const values = noisy.map((trace) => {
			const i = nearest(trace.frequencies, hz);
			return {
				key: trace.key,
				label: trace.label,
				colour: trace.colour,
				hz: trace.frequencies[i],
				output: trace.output[i],
				input: trace.input[i]
			};
		});
		return values.length > 0 ? { hz: values[0].hz, values } : null;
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
		void [traces, outputRange, inputRange, inputUnit, size, cursor, dpr];
		draw();
	});
</script>

<div class="noise" bind:this={host}>
	<canvas
		aria-label={t('Noise plot')}
		bind:this={canvas}
		style:width="{size.width}px"
		style:height="{size.height}px"
		onpointermove={(e) => (cursor = e.clientX - e.currentTarget.getBoundingClientRect().left)}
		onpointerleave={() => (cursor = null)}
	></canvas>

	{#if !app.noiseResult}
		<p class="empty">{app.running ? t('Sweeping…') : t('Press Run to sweep.')}</p>
	{:else if traces.length === 0}
		<p class="empty">{t('Tick a net to plot its noise.')}</p>
	{/if}

	{#if readout}
		<div class="readout">
			<span class="freq">{formatWithUnit(readout.hz, 'Hz', 4)}</span>
			{#each readout.values as entry (entry.key)}
				<span style:color={entry.colour}>
					{entry.label}
					{formatWithUnit(entry.output, 'V/√Hz', 3)}
					{#if Number.isFinite(entry.input)}
						· {t('in {value}', { value: formatWithUnit(entry.input, `${inputUnit}/√Hz`, 3) })}
					{/if}
				</span>
			{/each}
		</div>
	{/if}
</div>

<style>
	.noise {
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
		top: 4px;
		right: 8px;
		display: flex;
		gap: 0.75rem;
		flex-wrap: wrap;
		justify-content: flex-end;
		font-family: var(--font-mono);
		font-size: var(--text-2xs);
		pointer-events: none;
		background: color-mix(in srgb, var(--raised) 94%, transparent);
		border: 1px solid var(--border);
		padding: 0.25rem 0.5rem;
		border-radius: var(--radius-sm);
	}

	.freq {
		color: var(--label-dim);
	}
</style>
