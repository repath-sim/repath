<!-- How fast the sweep goes, and what that comes to against a clock. -->
<script lang="ts">
	import { t } from '$lib/i18n';
	import { Button } from '$lib/ui';
	import { app } from '$lib/state.svelte';
	import { formatValue } from '$lib/units';

	/** A multiple of the four-second sweep, or a second per second. */
	const SPEEDS: Array<number | 'real'> = [0.25, 1, 4, 'real'];

	/** What a setting comes to, against the clock on the wall, with this window. */
	function against(speed: number | 'real'): string {
		const rate = speed === 'real' ? 1 : (app.stopTime / 4) * speed;
		if (Math.abs(rate - 1) < 1e-9) return t('real time');
		return rate > 1
			? t('{rate}× real time', { rate: formatValue(rate, 3) })
			: t('{fraction} real time', { fraction: `1/${formatValue(1 / rate, 3)}` });
	}

	function describe(speed: number | 'real'): string {
		if (speed === 'real') return t('Real time: 1 s simulated per 1 s');
		return t('{speed}×: one window per {seconds} s ({against})', {
			speed,
			seconds: formatValue(4 / speed, 2),
			against: against(speed)
		});
	}
</script>

<!--
	A wide window at 1× runs many times faster than real time, a narrow one many
	times slower, and the number is the only way to know which. It is the first
	to go where a desktop's row is short of room: each button's title has it too.
-->
<span class="min-[901px]:max-[1023px]:hidden font-mono text-3xs whitespace-nowrap text-muted" title={t('Simulated time vs real time')}>
	{against(app.playbackSpeed)}
</span>
<div class="flex" role="group" aria-label={t('Sweep speed')}>
	{#each SPEEDS as speed, i (speed)}
		<Button
			size="sm"
			active={app.playbackSpeed === speed}
			aria-pressed={app.playbackSpeed === speed}
			onclick={() => (app.playbackSpeed = speed)}
			title={describe(speed)}
			class="h-6.5 px-1.5 font-mono narrow:min-w-[44px] {app.playbackSpeed === speed ? 'z-10' : ''} {i > 0
				? '-ms-px rounded-s-none'
				: ''} {i < SPEEDS.length - 1
				? 'rounded-e-none'
				: ''}"
		>
			{speed === 'real' ? '1:1' : `${speed}×`}
		</Button>
	{/each}
</div>
