<script>
	import Agent from './Agent.svelte';
	import Article from './Article.svelte';
	import Lockup from './Lockup.svelte';
	import Pointer from './Pointer.svelte';
	import Say from './Say.svelte';
	import Words from './Words.svelte';
	import { stage } from './stage.svelte.js';

	const cards = { Agent, Article, Lockup, Say };
	const Card = $derived(stage.card && cards[stage.card.name]);
</script>

<div class="stage" class:tall={stage.shape === 'tall'}>
	{#each stage.screens as screen (screen.id)}
		<div
			class="screen {screen.device}"
			class:gone={screen.gone}
			data-screen={screen.id}
			style:left="{screen.box[0]}px"
			style:top="{screen.box[1]}px"
			style:width="{screen.box[2]}px"
			style:height="{screen.box[3]}px"
		>
			<iframe title={screen.id} name={screen.id} src={screen.url} style:width="{screen.size[0]}px" style:height="{screen.size[1]}px"></iframe>
		</div>
	{/each}
	{#if Card}<Card {...stage.card.props} />{/if}
	<Words />
	{#if stage.foot > 0}
		<footer style:height="{stage.foot}px">
			<svg viewBox="16 10 104 104" aria-hidden="true">
				<path d="M36 102V66c0-26 6-40 14-40s9 30 17 30 8-18 15-18 7 9 14 9 5-4 12-4" />
			</svg>
			<b>repath</b>
			<span>repath-lake.vercel.app</span>
		</footer>
	{/if}
	<Pointer />
	<div class="fade" style:opacity={stage.fade}></div>
</div>
