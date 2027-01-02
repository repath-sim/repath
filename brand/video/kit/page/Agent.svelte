<script>
	import { at, stage } from './stage.svelte.js';

	// What was asked of an agent, and the calls it made to repath: `ask`, then `call-0`, `call-1`, …
	let { ask = '', calls = [], box } = $props();
	const place = $derived(box ?? [0, 112, 430, stage.height - 112]);
</script>

<section style:left="{place[0]}px" style:top="{place[1]}px" style:width="{place[2]}px" style:height="{place[3]}px">
	<p class="ask" class:in={at('ask')}>{ask}</p>
	<ol>
		{#each calls as { tool, asked, text, bad }, i (i)}
			<li class:in={at(`call-${i}`)} class:bad>
				<code><b>{tool}</b> {asked}</code>
				<p>{text}</p>
			</li>
		{/each}
	</ol>
</section>

<style>
	section {
		position: absolute;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 24px 24px 20px 34px;
		border-top: 1px solid var(--border);
		background: var(--panel-bg);
		overflow: hidden;
	}

	.ask {
		align-self: flex-end;
		margin: 0;
		padding: 11px 16px;
		border-radius: 16px 16px 4px 16px;
		background: #24486f;
		font-size: 19px;
		line-height: 1.3;
	}

	ol {
		display: flex;
		flex-direction: column;
		gap: 15px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		padding-left: 13px;
		border-left: 2px solid #4ea8ff;
	}

	li.bad {
		border-color: var(--warn);
	}

	code {
		display: block;
		overflow: hidden;
		font-family: var(--font-mono);
		font-size: 14px;
		line-height: 1.4;
		white-space: nowrap;
		text-overflow: ellipsis;
		color: var(--label-strong);
	}

	code b {
		font-weight: 600;
		color: var(--text);
	}

	li p {
		margin: 3px 0 0;
		font-size: 15.5px;
		line-height: 1.35;
	}

	.ask,
	li {
		opacity: 0;
		transform: translateY(10px);
		transition:
			opacity 0.25s ease,
			transform 0.45s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.ask.in,
	li.in {
		opacity: 1;
		transform: none;
	}
</style>
