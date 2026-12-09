<script>
	import App from '$web/routes/+page.svelte';
	import { at, film } from './film.svelte.js';
	import Head from './lib/Head.svelte';
	import Lockup from './lib/Lockup.svelte';
	import Pointer from './lib/Pointer.svelte';
</script>

<!-- One stage. The ground is the canvas of the app, and the app is a window on it. -->
<div class="stage">
	<Lockup />
	<Head />
	<div class="window" class:up={at('app') && !at('close')} class:dim={film.dim}><App /></div>
	<Pointer />
</div>
