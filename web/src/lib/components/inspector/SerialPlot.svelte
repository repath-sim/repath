<script lang="ts">
	/**
	 * The serial plotter: what the sketch prints, drawn a sample to a line, on
	 * one scale that follows what is on the screen.
	 */
	import { untrack } from 'svelte';
	import { t } from '$lib/i18n';
	import { PLOT_POINTS, SerialPlotter } from '$lib/serial-plot';
	import { axisNames, ticks } from '$lib/plot';
	import { niceStep } from '$lib/plot-layout';
	import { formatValue } from '$lib/units';
	import { watchPixelRatio } from '$lib/canvas/pixel-ratio';
	import { CANVAS_PALETTE, TRACE_COLOURS } from '$lib/theme';

	type Props = {
		/** What the port has sent, as far back as the monitor keeps it. */
		text: string;
		/** How many lines it has sent since the run began. */
		sent: number;
	};

	let { text, sent }: Props = $props();

	/** The left one is as wide as its numbers are. */
	const PADDING = { right: 8, top: 8, bottom: 17 };
	const FONT_PX = 10;

	/** Made anew for each port looked at: it keeps the samples the monitor lets go. */
	const plotter = new SerialPlotter();
	const plot = $derived(plotter.take(text, sent));

	let canvas = $state<HTMLCanvasElement | null>(null);
	let width = $state(0);
	let height = $state(0);
	let dpr = $state(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);

	$effect(() => watchPixelRatio(window, (ratio) => (dpr = ratio)));

	function draw() {
		if (!canvas || width === 0) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		// Setting its size allocates the canvas again, and this is drawn at each line that comes.
		const [across, down] = [Math.round(width * dpr), Math.round(height * dpr)];
		if (canvas.width !== across || canvas.height !== down) [canvas.width, canvas.height] = [across, down];
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, height);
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

		ctx.font = `${FONT_PX}px ${colour('--font-mono', 'monospace')}`;
		const h = Math.max(height - PADDING.top - PADDING.bottom, 10);
		let step = niceStep(hi - lo, Math.min(h / 20, 6));
		// One line says no scale: then a finer step, which gives two at the least.
		if (ticks(lo, hi, step).length < 2) step = niceStep(hi - lo, 8);
		const levels = ticks(lo, hi, step);
		// As many figures as it takes to tell one line from the next: 101300 and 101302.
		const figures = (value: number) => (value === 0 ? 3 : Math.floor(Math.log10(Math.abs(value))) - Math.floor(Math.log10(step)) + 1);
		const names = levels.map((value) => formatValue(value, Math.min(Math.max(3, figures(value)), 15)));
		const left = Math.ceil(Math.max(...names.map((name) => ctx.measureText(name).width), 12)) + 12;
		const w = Math.max(width - left - PADDING.right, 10);
		// The samples grow into the screen and then roll across it.
		const columns = Math.max(Math.min(plot.samples, PLOT_POINTS), 50);
		const toX = (at: number) => left + (at / (columns - 1)) * w;
		const toY = (value: number) => PADDING.top + h - ((value - lo) / (hi - lo)) * h;

		// The grid of the scope: the zero line after the rest, for none to cross it.
		const numbers = ticks(plot.first, plot.first + columns - 1, Math.max(niceStep(columns, w / 48), 1));
		const line = (x0: number, y0: number, x1: number, y1: number) => {
			ctx.moveTo(x0, y0);
			ctx.lineTo(x1, y1);
		};
		ctx.lineWidth = 1;
		ctx.strokeStyle = colour('--grid-line', CANVAS_PALETTE.gridLine);
		ctx.beginPath();
		for (const number of numbers) line(toX(number - plot.first), PADDING.top, toX(number - plot.first), PADDING.top + h);
		for (const value of levels) if (value !== 0) line(left, toY(value), left + w, toY(value));
		ctx.stroke();
		if (levels.includes(0)) {
			ctx.strokeStyle = colour('--scope-axis', CANVAS_PALETTE.gridLine);
			ctx.beginPath();
			line(left, toY(0), left + w, toY(0));
			ctx.stroke();
		}
		ctx.fillStyle = colour('--label-dim', CANVAS_PALETTE.labelDim);
		ctx.textAlign = 'right';
		ctx.textBaseline = 'middle';
		levels.forEach((value, i) => ctx.fillText(names[i], left - 6, toY(value)));
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		const places = axisNames(
			numbers.map((number) => ({ x: toX(number - plot.first), width: ctx.measureText(String(number)).width })),
			width
		);
		places.forEach((x, i) => x !== null && ctx.fillText(String(numbers[i]), x, PADDING.top + h + 4));

		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		const ground = colour('--canvas-bg', CANVAS_PALETTE.background);
		const thin = plot.series.length > 4 ? 1.3 : 1.5;
		const perSample = w / (columns - 1);
		const perUnit = h / (hi - lo);
		let travel = 0;
		const lines = plot.series.map(({ values }, index) => {
			const path = new Path2D();
			const alone: number[] = [];
			let x = NaN;
			let y = NaN;
			let last = -1;
			for (let at = 0; at < values.length; at++) {
				const value = values[at];
				if (Number.isNaN(value)) continue;
				const before = y;
				x = left + at * perSample;
				y = PADDING.top + h - (value - lo) * perUnit;
				if (last < 0) path.moveTo(x, y);
				else {
					path.lineTo(x, y);
					travel += Math.abs(y - before);
				}
				if ((at === 0 || last !== at - 1) && Number.isNaN(values[at + 1] ?? NaN)) alone.push(x, y);
				last = at;
			}
			return { path, alone, x, y, ink: TRACE_COLOURS[index % TRACE_COLOURS.length] };
		});
		// An edge of the ground's colour, for one trace to be followed over another;
		// but not where they cross so much that the edges would cut up what is under them.
		const edged = lines.length > 1 && travel < 10 * w;
		for (const { path, alone, ink } of lines) {
			if (edged) {
				ctx.strokeStyle = ground;
				ctx.lineWidth = thin + 1.4;
				ctx.stroke(path);
			}
			ctx.strokeStyle = ink;
			ctx.lineWidth = thin;
			ctx.stroke(path);
			// A sample with none beside it is marked: the line there joins what was not sent together.
			ctx.fillStyle = ink;
			for (let i = 0; i < alone.length; i += 2) ctx.fillRect(alone[i] - 1.5, alone[i + 1] - 1.5, 3, 3);
		}
		// Where each is now, which is the number under the plot.
		for (const { x, y, ink } of lines) {
			ctx.fillStyle = ink;
			ctx.beginPath();
			ctx.arc(x, y, 2.2, 0, 2 * Math.PI);
			ctx.fill();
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
