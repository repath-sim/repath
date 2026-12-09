<script>
	import { at } from '../film.svelte.js';

	// The pointer of the film. The recorder moves a real one, which the app answers; a headless
	// browser draws none, so an arrow is drawn here where the real one is.
	let x = $state(-40);
	let y = $state(-40);
	let down = $state(false);
	let seen = $state(false);

	$effect(() => {
		const move = (event) => {
			x = event.clientX;
			y = event.clientY;
			seen = true;
		};
		const press = () => (down = true);
		const release = () => (down = false);
		window.addEventListener('pointermove', move, true);
		window.addEventListener('pointerdown', press, true);
		window.addEventListener('pointerup', release, true);
		return () => {
			window.removeEventListener('pointermove', move, true);
			window.removeEventListener('pointerdown', press, true);
			window.removeEventListener('pointerup', release, true);
		};
	});
</script>

<div class="pointer" class:seen={seen && !at('close')} style:transform="translate({x}px, {y}px)">
	<svg viewBox="0 0 20 20" class:down>
		<path d="M3.2 1.6v14.3l3.9-3.5 2.5 5.7 2.3-1-2.5-5.6h5.3z" />
	</svg>
</div>

<style>
	.pointer {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 1000;
		pointer-events: none;
		opacity: 0;
		transition: opacity 0.3s ease;
	}

	.pointer.seen {
		opacity: 1;
	}

	svg {
		display: block;
		width: 20px;
		height: 20px;
		margin: -1.6px 0 0 -3.2px;
		transform-origin: 3.2px 1.6px;
		transition: transform 0.08s ease-out;
		filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.5));
	}

	svg.down {
		transform: scale(0.86);
	}

	path {
		fill: #f4f6fa;
		stroke: #0b0d11;
		stroke-width: 1.1;
		stroke-linejoin: round;
	}
</style>
