<script>
	import { at } from './stage.svelte.js';

	// A few words and nothing else. Each one comes on its own beat: `say-0`, `say-1`, …
	let { lines = [] } = $props();
</script>

<div class="say">
	{#each lines as line, i (i)}
		<p class:said={at(`say-${i}`)}><span>{line}</span></p>
	{/each}
</div>

<style>
	.say {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 10px;
		padding: 0 110px;
	}

	p {
		margin: 0;
		overflow: hidden;
		padding-bottom: 0.12em;
		font-size: 76px;
		line-height: 1.06;
		font-weight: 600;
		letter-spacing: -0.045em;
	}

	span {
		display: block;
		transform: translateY(112%);
		transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.said span {
		transform: none;
	}

	:global(.tall) .say {
		padding: 0 36px;
	}

	:global(.tall) p {
		font-size: 58px;
	}
</style>
