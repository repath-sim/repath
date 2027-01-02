<script>
	import { stage } from './stage.svelte.js';

	// A headless browser draws no pointer, so one is drawn where the real one is: an arrow for a
	// mouse, and the tip of a finger for a touch.
	const pointer = $derived(stage.pointer);
</script>

<div class="pointer {pointer.kind}" class:shown={pointer.shown} class:down={pointer.down} style:transform="translate({pointer.x}px, {pointer.y}px)">
	{#if pointer.kind === 'arrow'}
		<svg viewBox="0 0 20 20"><path d="M3.2 1.6v14.3l3.9-3.5 2.5 5.7 2.3-1-2.5-5.6h5.3z" /></svg>
	{:else}
		<i></i>
	{/if}
</div>
{#if pointer.other}
	<div class="pointer finger shown" class:down={pointer.down} style:transform="translate({pointer.other.x}px, {pointer.other.y}px)"><i></i></div>
{/if}

<style>
	.pointer {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 1000;
		pointer-events: none;
		opacity: 0;
		transition: opacity 0.2s ease;
	}

	.pointer.shown {
		opacity: 1;
	}

	svg {
		display: block;
		width: 27px;
		height: 27px;
		margin: -2.2px 0 0 -4.3px;
		transform-origin: 4.3px 2.2px;
		transition: transform 0.08s ease-out;
		filter: drop-shadow(0 1px 3px rgb(0 0 0 / 0.55));
	}

	.down svg {
		transform: scale(0.84);
	}

	path {
		fill: #f4f6fa;
		stroke: #0b0d11;
		stroke-width: 1.1;
		stroke-linejoin: round;
	}

	i {
		display: block;
		width: 46px;
		height: 46px;
		margin: -23px 0 0 -23px;
		border-radius: 50%;
		background: rgb(244 246 250 / 0.22);
		box-shadow:
			inset 0 0 0 2px rgb(244 246 250 / 0.75),
			0 2px 10px rgb(0 0 0 / 0.35);
		transition:
			transform 0.1s ease-out,
			background 0.1s ease-out;
	}

	.down i {
		transform: scale(0.78);
		background: rgb(244 246 250 / 0.5);
	}
</style>
