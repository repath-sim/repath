<script>
	import { CHAPTERS } from '../../score.mjs';
	import { at, latest } from '../film.svelte.js';

	// The words over the window: what this part of the film shows, said once.
	const now = $derived(latest(CHAPTERS.map((chapter) => chapter.beat)));
	const shown = $derived(at('app') && !at('close'));
	const pad = (n) => String(n).padStart(2, '0');
</script>

<header class:shown>
	{#each CHAPTERS as chapter, i (chapter.beat)}
		<div class="chapter" class:now={chapter.beat === now} class:gone={at(chapter.beat) && chapter.beat !== now}>
			<h1>{chapter.title}</h1>
			<p>{chapter.line}</p>
			<span>{pad(i + 1)}<i>/</i>{pad(CHAPTERS.length)}</span>
		</div>
	{/each}
</header>

<style>
	header {
		position: absolute;
		inset: 0 0 auto 0;
		height: 96px;
		opacity: 0;
		transition: opacity 0.4s ease;
	}

	header.shown {
		opacity: 1;
	}

	.chapter {
		position: absolute;
		inset: 0;
		padding: 21px 32px 0;
		opacity: 0;
		transform: translateY(8px);
		transition:
			opacity 0.6s ease 0.25s,
			transform 0.8s cubic-bezier(0.22, 1, 0.36, 1) 0.25s;
	}

	.chapter.now {
		opacity: 1;
		transform: none;
	}

	/* What was said leaves faster than what is said next arrives, and the other way. */
	.chapter.gone {
		transform: translateY(-6px);
		transition:
			opacity 0.25s ease,
			transform 0.3s ease;
	}

	h1 {
		margin: 0;
		font-size: 27px;
		line-height: 32px;
		font-weight: 600;
		letter-spacing: -0.035em;
		color: var(--text);
	}

	p {
		margin: 5px 0 0;
		font-size: 13.5px;
		line-height: 20px;
		color: var(--label-dim);
	}

	span {
		position: absolute;
		top: 30px;
		right: 32px;
		font-family: var(--font-mono);
		font-size: 11.5px;
		letter-spacing: 0.04em;
		color: var(--label-strong);
	}

	span i {
		font-style: normal;
		margin: 0 5px;
		color: var(--pin);
	}

	span i + :global(*) {
		color: var(--pin);
	}
</style>
