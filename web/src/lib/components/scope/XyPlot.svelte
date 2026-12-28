<script lang="ts">
	/**
	 * The XY display: one trace against another over the stretch on the screen,
	 * as a bench scope shows a Lissajous figure or a part's curve.
	 */
	import { untrack } from 'svelte';
	import { t } from '$lib/i18n';
	import { Select } from '$lib/ui';
	import { app } from '$lib/state.svelte';
	import { ticks, visibleRange } from '$lib/plot';
	import { sampleAt } from '$lib/scope-cursors';
	import { formatWithUnit } from '$lib/units';
	import { watchPixelRatio } from '$lib/canvas/pixel-ratio';
	import { CANVAS_PALETTE } from '$lib/theme';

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
		/** The instant the pointer is over on the time plot, marked here too. */
		mark: number | null;
		sources: Array<{ value: string; label: string }>;
	};

	let { time, x, y, from, to, mark, sources }: Props = $props();

	const PADDING = { left: 58, right: 14, top: 10, bottom: 24 };
	const FONT_PX = 11;

	let canvas = $state<HTMLCanvasElement | null>(null);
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

	const at = $derived.by(() => {
		if (mark === null || !time || !x || !y) return null;
		const across = sampleAt(time, x.samples, mark);
		const up = sampleAt(time, y.samples, mark);
		return across === null || up === null ? null : { x: across, y: up };
	});

	function draw() {
		if (!canvas || size.width === 0) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		canvas.width = Math.round(size.width * dpr);
		canvas.height = Math.round(size.height * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		const style = getComputedStyle(canvas);
		const colour = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
		const plot = {
			x: PADDING.left,
			y: PADDING.top,
			w: Math.max(size.width - PADDING.left - PADDING.right, 10),
			h: Math.max(size.height - PADDING.top - PADDING.bottom, 10)
		};
		if (!time || !x || !y) return;
		const toX = (v: number) => plot.x + ((v - x.range.lo) / (x.range.hi - x.range.lo)) * plot.w;
		const toY = (v: number) => plot.y + plot.h - ((v - y.range.lo) / (y.range.hi - y.range.lo)) * plot.h;

		ctx.font = `${FONT_PX}px ${colour('--font-mono', 'monospace')}`;
		ctx.lineWidth = 1;
		const grid = colour('--grid-line', CANVAS_PALETTE.gridLine);
		const axis = colour('--scope-axis', grid);
		const dim = colour('--label-dim', CANVAS_PALETTE.labelDim);
		const step = (range: { lo: number; hi: number }, most: number) => {
			const raw = (range.hi - range.lo) / Math.max(most, 1);
			const decade = 10 ** Math.floor(Math.log10(raw));
			return decade * ([1, 2, 5, 10].find((m) => m * decade >= raw) ?? 10);
		};
		const line = (x0: number, y0: number, x1: number, y1: number, zero: boolean) => {
			ctx.strokeStyle = zero ? axis : grid;
			ctx.beginPath();
			ctx.moveTo(x0, y0);
			ctx.lineTo(x1, y1);
			ctx.stroke();
		};
		ctx.fillStyle = dim;
		ctx.textBaseline = 'top';
		ctx.textAlign = 'center';
		for (const v of ticks(x.range.lo, x.range.hi, step(x.range, Math.min(6, plot.w / 70)))) {
			line(toX(v), plot.y, toX(v), plot.y + plot.h, v === 0);
			ctx.fillText(formatWithUnit(v, x.unit, 3), toX(v), plot.y + plot.h + 6);
		}
		ctx.textBaseline = 'middle';
		ctx.textAlign = 'right';
		// A low plot can fit one line of a coarse step, which says no scale: then a finer one.
		let across = ticks(y.range.lo, y.range.hi, step(y.range, Math.min(5, plot.h / 28)));
		if (across.length < 2) across = ticks(y.range.lo, y.range.hi, step(y.range, 4));
		for (const v of across) {
			line(plot.x, toY(v), plot.x + plot.w, toY(v), v === 0);
			ctx.fillText(formatWithUnit(v, y.unit, 3), plot.x - 8, toY(v));
		}

		ctx.save();
		ctx.beginPath();
		ctx.rect(plot.x, plot.y, plot.w, plot.h);
		ctx.clip();
		ctx.strokeStyle = y.colour;
		ctx.lineWidth = 1.4;
		ctx.lineJoin = 'round';
		ctx.beginPath();
		const { start, end } = visibleRange(time, from, to);
		for (let i = start; i < end; i++) {
			if (i === start) ctx.moveTo(toX(x.samples[i]), toY(y.samples[i]));
			else ctx.lineTo(toX(x.samples[i]), toY(y.samples[i]));
		}
		ctx.stroke();
		if (at) {
			ctx.fillStyle = colour('--label-strong', dim);
			ctx.beginPath();
			ctx.arc(toX(at.x), toY(at.y), 3.5, 0, 2 * Math.PI);
			ctx.fill();
		}
		ctx.restore();
	}

	$effect(() => {
		void [time, x, y, from, to, at, size, dpr];
		untrack(draw);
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
		{#if !x || !y}
			<p class="absolute inset-0 m-0 grid place-content-center text-muted">{t('A source is not plotted.')}</p>
		{/if}
	</div>
</section>
