<script>
	import { stage } from './stage.svelte.js';

	// The words over the window: few and large, so that the film is understood with no sound.
	const words = $derived(stage.words);
	// Two sentences are side by side where there is room, and one under the other where there is not.
	const lines = $derived(words.title.split(stage.shape === 'tall' ? /\n|\u2002/ : '\n'));
</script>

<header
	style:left="{words.box[0]}px"
	style:top="{words.box[1]}px"
	style:width="{words.box[2]}px"
	style:height="{words.box[3]}px"
>
	{#key words.turn}
		<h1>
			{#each lines as line, i (i)}
				<span><i style:animation-delay="{i * 0.07}s">{line}</i></span>
			{/each}
		</h1>
		{#if words.line}<p>{words.line}</p>{/if}
	{/key}
</header>

<style>
	header {
		position: absolute;
		display: flex;
		flex-direction: column;
		justify-content: center;
		box-sizing: border-box;
		padding: 4px 34px 0;
	}

	h1 {
		margin: 0;
		font-size: 42px;
		line-height: 1.1;
		font-weight: 600;
		letter-spacing: -0.042em;
	}

	/* Each line comes up from behind an edge. The edge leaves room for the tails of the letters. */
	h1 span {
		display: block;
		overflow: hidden;
		margin-bottom: -0.16em;
		padding-bottom: 0.16em;
	}

	h1 i {
		display: block;
		font-style: normal;
		animation: rise 0.55s cubic-bezier(0.22, 1, 0.36, 1) both;
	}

	p {
		margin: 8px 0 0;
		font-size: 18px;
		line-height: 1.35;
		letter-spacing: -0.01em;
		color: var(--label-strong);
		animation: show 0.5s ease 0.18s both;
	}

	:global(.tall) header {
		padding: 30px 26px 0;
	}

	:global(.tall) h1 {
		font-size: 50px;
		line-height: 1.04;
	}

	:global(.tall) p {
		font-size: 21px;
	}

	@keyframes rise {
		from {
			transform: translateY(105%);
		}
	}

	@keyframes show {
		from {
			opacity: 0;
		}
	}
</style>
