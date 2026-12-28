<script lang="ts">
	/**
	 * The XY display: one trace against another over the stretch on the screen,
	 * as a bench scope shows a Lissajous figure or a part's curve.
	 */
	import { untrack } from 'svelte';
	import { t } from '$lib/i18n';
	import { Select } from '$lib/ui';
	import { app } from '$lib/state.svelte';
	import { axisNames, ticks, visibleRange } from '$lib/plot';
	import { niceStep } from '$lib/plot-layout';
	import { sampleAt } from '$lib/scope-cursors';
	import { formatWithUnit } from '$lib/units';
	import { watchPixelRatio } from '$lib/canvas/pixel-ratio';
	import { CANVAS_PALETTE } from '$lib/theme';
	import { isDense, xyFigure, xyRanges } from '$lib/xy-figure';

	interface Axis {
		label: string;
		colour: string;
		unit: string;
		samples: Float64Array;
		range: { lo: number; hi: number };
	}

	type Props = {
		time: Float64Array | null;
		/** Null while its trace is not plotted. */
		x: Axis | null;
		y: Axis | null;
		from: number;
		to: number;
		/** The instant the drawing shows: where the beam is. */
		now: number | null;
		/** The instant the pointer is over on the time plot, marked here too. */
		mark: number | null;
		sources: Array<{ value: string; label: string }>;
	};

	let { time, x, y, from, to, now, mark, sources }: Props = $props();

	const PADDING = { left: 58, right: 14, top: 10, bottom: 24 };
	const FONT_PX = 11;

	let canvas = $state<HTMLCanvasElement | null>(null);
	/** The beam and the pointer's mark, over the figure: they move without it being drawn again. */
	let overlay = $state<HTMLCanvasElement | null>(null);
	let host = $state<HTMLDivElement | null>(null);
	let size = $state({ width: 0, height: 0 });
	let dpr = $state(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);

	$effect(() => watchPixelRatio(window, (ratio) => (dpr = ratio)));

	$effect(() => {
		if (!host) return;
		const observer = new ResizeObserver(([entry]) => {
			size = { width: entry.contentRect.width, height: entry.contentRect.height };
		});
		observer.observe(host);
		return () => observer.disconnect();
	});

	const valuesAt = (instant: number | null) => {
		if (instant === null || !time || !x || !y) return null;
		const across = sampleAt(time, x.samples, instant);
		const up = sampleAt(time, y.samples, instant);
		return across === null || up === null ? null : { x: across, y: up };
	};
	const at = $derived(valuesAt(mark));

	const plot = $derived({
		x: PADDING.left,
		y: PADDING.top,
		w: Math.max(size.width - PADDING.left - PADDING.right, 10),
		h: Math.max(size.height - PADDING.top - PADDING.bottom, 10)
	});
	const ranges = $derived(x && y ? xyRanges(x.range, y.range, x.unit === y.unit, plot) : null);

	/** Reused from one frame to the next. */
	let figure: Float32Array = new Float32Array(0);
	let recent: Float32Array = new Float32Array(0);

	/** A canvas ready to be drawn on, in CSS pixels and empty. Its size is set only when it is another: that allocates it again. */
	function clean(of: HTMLCanvasElement | null) {
		const ctx = size.width > 0 ? of?.getContext('2d') : null;
		if (!of || !ctx) return null;
		const [width, height] = [Math.round(size.width * dpr), Math.round(size.height * dpr)];
		if (of.width !== width || of.height !== height) [of.width, of.height] = [width, height];
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, size.width, size.height);
		return ctx;
	}

	const themed = (of: HTMLCanvasElement) => {
		const style = getComputedStyle(of);
		return (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
	};

	/** Points `[first, last]` of a figure as one stroke. */
	function stroke(ctx: CanvasRenderingContext2D, points: Float32Array, first: number, last: number) {
		ctx.beginPath();
		ctx.moveTo(points[2 * first], points[2 * first + 1]);
		// A beam that stands still is a dot, which a line to where it is draws.
		if (first === last) ctx.lineTo(points[2 * first], points[2 * first + 1]);
		for (let i = first + 1; i <= last; i++) ctx.lineTo(points[2 * i], points[2 * i + 1]);
		ctx.stroke();
	}

	function draw() {
		const ctx = clean(canvas);
		if (!ctx || !canvas || !time || !x || !y || !ranges) return;
		const colour = themed(canvas);
		const toX = (v: number) => plot.x + ((v - ranges.x.lo) / (ranges.x.hi - ranges.x.lo)) * plot.w;
		const toY = (v: number) => plot.y + plot.h - ((v - ranges.y.lo) / (ranges.y.hi - ranges.y.lo)) * plot.h;

		ctx.font = `${FONT_PX}px ${colour('--font-mono', 'monospace')}`;
		ctx.lineWidth = 1;
		const grid = colour('--grid-line', CANVAS_PALETTE.gridLine);
		const axis = colour('--scope-axis', grid);
		const line = (x0: number, y0: number, x1: number, y1: number, zero: boolean) => {
			ctx.strokeStyle = zero ? axis : grid;
			ctx.beginPath();
			ctx.moveTo(x0, y0);
			ctx.lineTo(x1, y1);
			ctx.stroke();
		};
		const marks = (range: { lo: number; hi: number }, most: number) => ticks(range.lo, range.hi, niceStep(range.hi - range.lo, most));
		const most = Math.min(5, plot.h / 28);
		// A low plot can fit one line of a coarse step, which says no scale: then a finer one.
		let up = marks(ranges.y, most);
		if (up.length < 2) up = marks(ranges.y, 4);
		// At one scale the grid is square too: the same step both ways.
		const across =
			ranges.square && up.length > 1 ? ticks(ranges.x.lo, ranges.x.hi, up[1] - up[0]) : marks(ranges.x, Math.min(6, plot.w / 70));
		// The axes after the grid, so that no line of it crosses them.
		for (const zero of [false, true]) {
			for (const v of across) if ((v === 0) === zero) line(toX(v), plot.y, toX(v), plot.y + plot.h, zero);
			for (const v of up) if ((v === 0) === zero) line(plot.x, toY(v), plot.x + plot.w, toY(v), zero);
		}
		ctx.fillStyle = colour('--label-dim', CANVAS_PALETTE.labelDim);
		ctx.textBaseline = 'top';
		ctx.textAlign = 'center';
		const names = across.map((v) => formatWithUnit(v, x.unit, 3));
		const places = axisNames(names.map((name, i) => ({ x: toX(across[i]), width: ctx.measureText(name).width })), size.width);
		places.forEach((place, i) => place !== null && ctx.fillText(names[i], place, plot.y + plot.h + 6));
		ctx.textBaseline = 'middle';
		ctx.textAlign = 'right';
		for (const v of up) ctx.fillText(formatWithUnit(v, y.unit, 3), plot.x - 8, toY(v));

		const { start, end } = visibleRange(time, from, to);
		const { points, count, length } = xyFigure(x.samples, y.samples, start, end, ranges, plot, figure);
		figure = points;
		if (count === 0) return;
		ctx.save();
		ctx.beginPath();
		ctx.rect(plot.x, plot.y, plot.w, plot.h);
		ctx.clip();
		ctx.strokeStyle = y.colour;
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		const last = count / 2 - 1;
		if (isDense(length, plot)) {
			ctx.lineWidth = 1.1;
			ctx.globalAlpha = 0.4;
			const parts = Math.min(PASSES, last);
			for (let i = 0; i < parts; i++) stroke(ctx, points, Math.floor((i * last) / parts), Math.floor(((i + 1) * last) / parts));
		} else {
			ctx.lineWidth = 1.6;
			stroke(ctx, points, 0, last);
		}
		ctx.restore();
	}

	/** Strokes a dense figure is made of: enough for its passes to add up. */
	const PASSES = 24;
	/** The part of the window that glows behind the beam, and in how many steps it fades. */
	const TAIL = 0.06;
	const STEPS = 6;

	function drawBeam() {
		const ctx = clean(overlay);
		if (!ctx || !overlay || !time || !x || !y || !ranges) return;
		const colour = themed(overlay);
		const bright = colour('--text', CANVAS_PALETTE.symbol);
		const place = (v: { x: number; y: number }) =>
			[
				plot.x + ((v.x - ranges.x.lo) / (ranges.x.hi - ranges.x.lo)) * plot.w,
				plot.y + plot.h - ((v.y - ranges.y.lo) / (ranges.y.hi - ranges.y.lo)) * plot.h
			] as const;
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		const beam = valuesAt(now);
		if (beam && now !== null) {
			const start = visibleRange(time, Math.max(from, now - TAIL * (to - from)), now).start;
			let end = start;
			while (end < time.length && time[end] <= now) end++;
			const { points, count } = xyFigure(x.samples, y.samples, start, end, ranges, plot, recent);
			recent = points;
			const last = count / 2 - 1;
			// About one round of the plot: many passes alight would hide the figure.
			let first = last;
			for (let left = plot.w + plot.h; first > 0 && left > 0; first--)
				left -= Math.hypot(points[2 * first] - points[2 * first - 2], points[2 * first + 1] - points[2 * first - 1]);
			for (let i = 0; i < STEPS; i++) {
				const [a, b] = [i, i + 1].map((step) => first + Math.floor((step * (last - first)) / STEPS));
				if (a === b) continue;
				const share = (i + 1) / STEPS;
				ctx.globalAlpha = 0.5 * share;
				ctx.strokeStyle = y.colour;
				ctx.lineWidth = 2 + 3 * share;
				stroke(ctx, points, a, b);
				ctx.globalAlpha = 0.9 * share;
				ctx.strokeStyle = bright;
				ctx.lineWidth = 1.4;
				stroke(ctx, points, a, b);
			}
			const [bx, by] = place(beam);
			ctx.fillStyle = y.colour;
			ctx.globalAlpha = 0.4;
			disc(ctx, bx, by, 7);
			ctx.fill();
			ctx.globalAlpha = 1;
			ctx.fillStyle = bright;
			disc(ctx, bx, by, 3.2);
			ctx.fill();
		}
		if (at) {
			// A ring, where the beam is a dot.
			const [mx, my] = place(at);
			for (const [width, ink] of [
				[4, colour('--panel-bg', CANVAS_PALETTE.background)],
				[1.6, bright]
			] as const) {
				ctx.strokeStyle = ink;
				ctx.lineWidth = width;
				disc(ctx, mx, my, 5);
				ctx.stroke();
			}
		}
	}

	function disc(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
		ctx.beginPath();
		ctx.arc(cx, cy, r, 0, 2 * Math.PI);
	}

	$effect(() => {
		void [time, x, y, from, to, ranges, size, dpr];
		untrack(draw);
	});
	$effect(() => {
		void [time, x, y, from, to, ranges, now, at, size, dpr];
		untrack(drawBeam);
	});
</script>

<section class="flex min-h-0 min-w-0 flex-col border-s border-t border-border" aria-label={t('XY display')}>
	<div class="flex flex-wrap items-center gap-1 px-2 py-1 text-2xs">
		<span class="eyebrow">XY</span>
		<span class="text-muted">X</span>
		<Select
			size="sm"
			items={sources}
			value={app.xy?.x ?? ''}
			onChange={(value) => app.xy && app.setXy({ ...app.xy, x: value })}
			aria-label={t('Trace across')}
		/>
		<span class="text-muted">Y</span>
		<Select
			size="sm"
			items={sources}
			value={app.xy?.y ?? ''}
			onChange={(value) => app.xy && app.setXy({ ...app.xy, y: value })}
			aria-label={t('Trace up')}
		/>
		{#if at && x && y}
			<span class="ms-auto font-mono text-muted" data-xy-at>
				{formatWithUnit(at.x, x.unit, 3)}, {formatWithUnit(at.y, y.unit, 3)}
			</span>
		{/if}
	</div>
	<div class="relative min-h-0 flex-1 overflow-hidden" bind:this={host}>
		<canvas
			class="absolute inset-0 block size-full"
			aria-label={t('XY plot')}
			bind:this={canvas}
		></canvas>
		<canvas class="pointer-events-none absolute inset-0 block size-full" aria-hidden="true" bind:this={overlay}></canvas>
		{#if !x || !y}
			<p class="absolute inset-0 m-0 grid place-content-center text-muted">{t('A source is not plotted.')}</p>
		{/if}
	</div>
</section>
