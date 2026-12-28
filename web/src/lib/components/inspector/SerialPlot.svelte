<script lang="ts">
	/**
	 * The serial plotter: what the sketch prints, drawn a sample to a line, on
	 * one scale that follows what is on the screen.
	 */
	import { untrack } from 'svelte';
	import { t } from '$lib/i18n';
	import { PLOT_POINTS, SerialPlotter } from '$lib/serial-plot';
	import { ticks } from '$lib/plot';
	import { formatValue } from '$lib/units';
	import { watchPixelRatio } from '$lib/canvas/pixel-ratio';
	import { CANVAS_PALETTE, TRACE_COLOURS } from '$lib/theme';

	type Props = {
		/** What the port has sent, as far back as the monitor keeps it. */
		text: string;
		/** How many lines it has sent since the run began. */
		lines: number;
	};

	let { text, lines }: Props = $props();

	const PADDING = { left: 38, right: 8, top: 6, bottom: 16 };
	const FONT_PX = 10;

	/** Made anew for each port looked at: it keeps the samples the monitor lets go. */
	const plotter = new SerialPlotter();
	const plot = $derived(plotter.take(text, lines));

	let canvas = $state<HTMLCanvasElement | null>(null);
	let width = $state(0);
	let height = $state(0);
	let dpr = $state(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);

	$effect(() => watchPixelRatio(window, (ratio) => (dpr = ratio)));

	function draw() {
		if (!canvas || width === 0) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		const style = getComputedStyle(canvas);
		const colour = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;

		let lo = Infinity;
		let hi = -Infinity;
		for (const { values } of plot.series) {
			for (const value of values) {
				if (value < lo) lo = value;
				if (value > hi) hi = value;
			}
		}
		if (!(lo <= hi)) return;
		const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1;
		[lo, hi] = [lo - pad, hi + pad];

		const w = Math.max(width - PADDING.left - PADDING.right, 10);
		const h = Math.max(height - PADDING.top - PADDING.bottom, 10);
		// The samples grow into the screen and then roll across it.
		const columns = Math.max(Math.min(plot.samples, PLOT_POINTS), 50);
		const toX = (at: number) => PADDING.left + (at / (columns - 1)) * w;
		const toY = (value: number) => PADDING.top + h - ((value - lo) / (hi - lo)) * h;

		ctx.font = `${FONT_PX}px ${colour('--font-mono', 'monospace')}`;
		ctx.lineWidth = 1;
		ctx.fillStyle = colour('--label-dim', CANVAS_PALETTE.labelDim);
		ctx.strokeStyle = colour('--grid-line', CANVAS_PALETTE.gridLine);
		const raw = (hi - lo) / Math.max(Math.min(h / 24, 6), 2);
		const decade = 10 ** Math.floor(Math.log10(raw));
		const step = decade * ([1, 2, 5, 10].find((m) => m * decade >= raw) ?? 10);
		ctx.textAlign = 'right';
		ctx.textBaseline = 'middle';
		for (const value of ticks(lo, hi, step)) {
			ctx.beginPath();
			ctx.moveTo(PADDING.left, toY(value));
			ctx.lineTo(PADDING.left + w, toY(value));
			ctx.stroke();
			ctx.fillText(formatValue(value, 3), PADDING.left - 4, toY(value));
		}
		// The sample numbers at the two ends.
		ctx.textBaseline = 'bottom';
		ctx.textAlign = 'left';
		ctx.fillText(String(plot.first), PADDING.left, height - 2);
		ctx.textAlign = 'right';
		// Past the last sample while the screen still fills.
		ctx.fillText(String(plot.last + columns - plot.samples), PADDING.left + w, height - 2);

		ctx.lineWidth = 1.4;
		ctx.lineJoin = 'round';
		for (const [index, { values }] of plot.series.entries()) {
			ctx.strokeStyle = TRACE_COLOURS[index % TRACE_COLOURS.length];
			ctx.beginPath();
			let down = false;
			values.forEach((value, at) => {
				if (Number.isNaN(value)) return;
				if (down) ctx.lineTo(toX(at), toY(value));
				else ctx.moveTo(toX(at), toY(value));
				down = true;
			});
			ctx.stroke();
			// A sample with none beside it makes no line: it is a dot.
			ctx.fillStyle = ctx.strokeStyle;
			values.forEach((value, at) => {
				if (Number.isNaN(value) || !Number.isNaN(values[at - 1] ?? NaN) || !Number.isNaN(values[at + 1] ?? NaN)) return;
				ctx.fillRect(toX(at) - 1.5, toY(value) - 1.5, 3, 3);
			});
		}
	}

	$effect(() => {
		void [plot, width, height, dpr];
		untrack(draw);
	});
</script>

<div class="flex flex-col gap-1" data-serial-plot data-samples={plot.samples} data-last={plot.last}>
	<div class="h-36 min-w-0 overflow-hidden rounded-control border border-border bg-canvas" bind:clientWidth={width} bind:clientHeight={height}>
		<canvas class="block size-full" aria-label={t('Serial plot')} bind:this={canvas}></canvas>
	</div>
	{#if plot.series.length > 0}
		<ul class="m-0 flex list-none flex-wrap gap-x-2 p-0 font-mono text-3xs">
			{#each plot.series as series, index (series.name)}
				{@const last = series.values.findLast((value) => !Number.isNaN(value))}
				<li class="max-w-full truncate" style:color={TRACE_COLOURS[index % TRACE_COLOURS.length]}>
					{series.name} <span class="text-strong">{last === undefined ? '—' : String(last)}</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="m-0 text-3xs text-muted">{t('Print numbers, one sample on each line.')}</p>
	{/if}
</div>
