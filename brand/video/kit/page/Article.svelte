<script>
	// A page of somebody's own with a circuit in it. The circuit is a window of the stage, put
	// over the gap this leaves: see `gap` in the score.
	let { title, before, after, box, gap } = $props();
</script>

<article style:left="{box[0]}px" style:top="{box[1]}px" style:width="{box[2]}px" style:height="{box[3]}px">
	<h2>{title}</h2>
	<p>{before}</p>
	<div style:height="{gap}px"></div>
	<p>{after}</p>
</article>

<style>
	article {
		position: absolute;
		box-sizing: border-box;
		overflow: hidden;
		padding: 30px 60px;
		border-radius: 10px 10px 0 0;
		background: #f6f4ef;
		color: #23262b;
	}

	h2 {
		margin: 0 0 8px;
		font-size: 30px;
		line-height: 1.15;
		letter-spacing: -0.03em;
	}

	p {
		margin: 0 0 16px;
		font-size: 17px;
		line-height: 1.5;
	}

	:global(.tall) article {
		padding: 24px 26px;
	}
</style>
