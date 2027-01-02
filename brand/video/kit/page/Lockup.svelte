<script>
	import { at } from './stage.svelte.js';

	let { closing = false, line = 'A circuit simulator that runs in your browser.' } = $props();

	// The mark and the name, as `brand/logo/repath-logo.svg` draws them. The mark is drawn here
	// as what it is: the answer of a circuit to a step. It rises, overshoots, rings and settles.
	const MARK = 'M36 102V66c0-26 6-40 14-40s9 30 17 30 8-18 15-18 7 9 14 9 5-4 12-4';
	const NAME =
		'M0 0V-34.176H7.68L8 -24.704L7.296 -24.832Q8.064 -29.76 10.208 -31.968Q12.352 -34.176 16.064 -34.176H19.2V-27.136H16Q13.376 -27.136 11.648 -26.368Q9.92 -25.6 9.056 -23.968Q8.192 -22.336 8.192 -19.712V0ZM36.16 0.768Q31.04 0.768 27.264 -1.44Q23.488 -3.648 21.44 -7.68Q19.392 -11.712 19.392 -17.088Q19.392 -22.464 21.44 -26.464Q23.488 -30.464 27.232 -32.704Q30.976 -34.944 35.968 -34.944Q40.832 -34.944 44.512 -32.768Q48.192 -30.592 50.176 -26.496Q52.16 -22.4 52.16 -16.64V-14.784H27.904Q28.16 -10.304 30.368 -8.032Q32.576 -5.76 36.224 -5.76Q38.976 -5.76 40.8 -7.008Q42.624 -8.256 43.328 -10.496L51.712 -9.984Q50.304 -4.992 46.176 -2.112Q42.048 0.768 36.16 0.768ZM27.904 -20.288H43.712Q43.456 -24.448 41.344 -26.464Q39.232 -28.48 35.968 -28.48Q32.704 -28.48 30.56 -26.368Q28.416 -24.256 27.904 -20.288ZM56.32 9.6V-34.176H64.192L64.384 -26.88L63.552 -27.264Q64.832 -31.04 67.744 -32.992Q70.656 -34.944 74.56 -34.944Q79.424 -34.944 82.656 -32.512Q85.888 -30.08 87.488 -26.048Q89.088 -22.016 89.088 -17.088Q89.088 -12.16 87.456 -8.128Q85.824 -4.096 82.592 -1.664Q79.36 0.768 74.496 0.768Q71.936 0.768 69.728 -0.128Q67.52 -1.024 65.952 -2.688Q64.384 -4.352 63.744 -6.592L64.512 -7.232V9.6ZM72.576 -5.888Q76.288 -5.888 78.432 -8.864Q80.576 -11.84 80.576 -17.088Q80.576 -22.336 78.432 -25.312Q76.288 -28.288 72.576 -28.288Q70.08 -28.288 68.288 -27.04Q66.496 -25.792 65.504 -23.296Q64.512 -20.8 64.512 -17.088Q64.512 -13.376 65.472 -10.88Q66.432 -8.384 68.256 -7.136Q70.08 -5.888 72.576 -5.888ZM103.616 0.768Q98.24 0.768 94.976 -1.696Q91.712 -4.16 91.712 -8.576Q91.712 -12.992 94.464 -15.488Q97.216 -17.984 102.848 -19.072L114.176 -21.312Q114.176 -24.96 112.512 -26.784Q110.848 -28.608 107.584 -28.608Q104.64 -28.608 102.944 -27.232Q101.248 -25.856 100.608 -23.296L92.288 -23.68Q93.312 -29.12 97.28 -32.032Q101.248 -34.944 107.584 -34.944Q114.88 -34.944 118.624 -31.264Q122.368 -27.584 122.368 -20.736V-8.32Q122.368 -6.976 122.848 -6.464Q123.328 -5.952 124.288 -5.952H125.376V0Q124.992 0.128 124.128 0.192Q123.264 0.256 122.368 0.256Q120.256 0.256 118.592 -0.416Q116.928 -1.088 116.032 -2.784Q115.136 -4.48 115.136 -7.424L115.84 -6.912Q115.328 -4.672 113.632 -2.912Q111.936 -1.152 109.376 -0.192Q106.816 0.768 103.616 0.768ZM105.28 -5.184Q108.032 -5.184 110.016 -6.272Q112 -7.36 113.088 -9.28Q114.176 -11.2 114.176 -13.824V-15.744L105.344 -13.952Q102.592 -13.376 101.408 -12.256Q100.224 -11.136 100.224 -9.344Q100.224 -7.36 101.536 -6.272Q102.848 -5.184 105.28 -5.184ZM139.328 0Q134.208 0 131.808 -2.368Q129.408 -4.736 129.408 -9.792V-42.176H137.6V-10.56Q137.6 -8.192 138.624 -7.264Q139.648 -6.336 141.824 -6.336H146.624V0ZM124.032 -27.84V-34.176H146.624V-27.84ZM149.888 0V-45.44H158.08V-26.368H157.056Q157.568 -29.312 159.104 -31.2Q160.64 -33.088 162.88 -34.016Q165.12 -34.944 167.808 -34.944Q171.584 -34.944 174.176 -33.312Q176.768 -31.68 178.08 -28.736Q179.392 -25.792 179.392 -21.952V0H171.2V-19.968Q171.2 -24.128 169.792 -26.208Q168.384 -28.288 165.376 -28.288Q162.048 -28.288 160.064 -26.112Q158.08 -23.936 158.08 -19.776V0Z';

	// A film opens on the mark alone, and closes on the whole of it.
	const shown = $derived(at('level') || at('end'));
	const alone = $derived(!closing && !at('name'));
</script>

<div class="lockup" class:shown class:alone class:closing>
	<svg viewBox="0 0 239.162 62.31" aria-label="repath">
		<defs>
			<linearGradient id="film-signal" x1="40" x2="104" gradientUnits="userSpaceOnUse">
				<stop offset=".25" stop-color="#4ea8ff" />
				<stop offset="1" stop-color="#7fe3a0" />
			</linearGradient>
		</defs>
		<g class="mark">
			<g transform="translate(-20.64 -14.289) scale(0.635)">
				<!-- The level the answer settles at: the step it was asked to follow. -->
				<path class="level" d="M36 43H190" />
				<path class="trace" class:drawn={closing || at('trace')} d={MARK} pathLength="1" />
			</g>
		</g>
		<path class="name" d={NAME} transform="translate(59.77 52.71)" />
	</svg>
	<p class="line" class:said={closing || at('line')}>{line}</p>
	<p class="where" class:said={at('where')}>
		<span>Free and open source</span>
		<i></i>
		<b>repath-lake.vercel.app</b>
	</p>
</div>

<style>
	.lockup {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		opacity: 0;
		transform: translateY(-10px);
		transition:
			opacity 0.4s ease,
			transform 0.5s cubic-bezier(0.4, 0, 0.6, 1);
	}

	.lockup.shown {
		opacity: 1;
		transform: none;
	}

	/* The close comes in slower than the open goes out. */
	.lockup.closing {
		transition:
			opacity 0.8s ease 0.3s,
			transform 0.9s cubic-bezier(0.22, 1, 0.36, 1) 0.3s;
	}

	svg {
		width: 420px;
		overflow: visible;
	}

	.mark {
		transform-box: fill-box;
		transform-origin: center;
		transition: transform 1s cubic-bezier(0.65, 0, 0.2, 1);
	}

	/* Alone, the mark stands where the whole logo will, and larger. */
	.alone .mark {
		transform: translate(94.5px, 0) scale(2.1);
	}

	.trace {
		fill: none;
		stroke: url(#film-signal);
		stroke-width: 7;
		stroke-linecap: round;
		stroke-linejoin: round;
		stroke-dasharray: 1;
		stroke-dashoffset: 1;
		opacity: 0;
		transition:
			stroke-dashoffset 1.1s cubic-bezier(0.3, 0, 0.35, 1),
			opacity 0.05s linear;
	}

	.trace.drawn {
		stroke-dashoffset: 0;
		opacity: 1;
	}

	.level {
		fill: none;
		stroke: var(--label-dim);
		stroke-width: 1.1;
		stroke-dasharray: 2.5 4;
		opacity: 0;
		transition: opacity 0.5s ease;
	}

	.shown.alone .level {
		opacity: 0.55;
	}

	.name {
		fill: #e8edf5;
		opacity: 1;
		transition:
			opacity 0.7s ease 0.35s,
			transform 0.9s cubic-bezier(0.22, 1, 0.36, 1) 0.25s;
	}

	.alone .name {
		opacity: 0;
		transform: translate(73.77px, 52.71px);
		transition: none;
	}

	p {
		margin: 0;
		opacity: 0;
		transform: translateY(6px);
		transition:
			opacity 0.7s ease,
			transform 0.9s cubic-bezier(0.22, 1, 0.36, 1);
	}

	p.said {
		opacity: 1;
		transform: none;
	}

	.line {
		margin-top: 34px;
		font-size: 25px;
		text-align: center;
		letter-spacing: -0.01em;
		color: var(--wire);
	}

	/* The address takes its room from the first frame, so nothing moves when it is said. */
	.where {
		margin-top: 46px;
		display: flex;
		gap: 14px;
		align-items: center;
		font-size: 19px;
		color: var(--label-strong);
	}

	.where i {
		width: 3px;
		height: 3px;
		border-radius: 50%;
		background: var(--pin);
	}

	.where b {
		font-family: var(--font-mono);
		font-size: 19px;
		font-weight: 500;
		color: var(--text);
	}

	:global(.tall) .where {
		flex-direction: column;
	}

	:global(.tall) .where i {
		display: none;
	}

	:global(.tall) .where b {
		font-size: 23px;
	}
</style>
