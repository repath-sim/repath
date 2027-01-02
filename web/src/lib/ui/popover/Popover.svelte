<script lang="ts">
	import { Popover } from '@human-kit/ui';
	import type { Snippet } from 'svelte';
	import { onBack } from '../back';
	import { floatingSurface } from '../surface';

	/**
	 * Controls that float by the button which opened them, with the page still in
	 * use behind. Only the panel: the button is the caller's, so that the panel
	 * can be fetched when it is first wanted.
	 */
	type Props = {
		anchor: HTMLElement;
		close: () => void;
		'aria-label': string;
		class?: string;
		placement?: 'top-start' | 'bottom-end';
		children: Snippet;
	};

	let { anchor, close, class: className = '', placement = 'top-start', children, ...rest }: Props = $props();

	/** The panel stands at the end of the page: from the button, Tab would go past it. */
	let start = $state<HTMLElement>();
	$effect(() => start?.focus({ preventScroll: true }));
	$effect(() => onBack(() => close()));
</script>

<!-- A list opened from inside it takes the focus, and is not a reason to close. -->
<Popover.Content
	open
	triggerRef={anchor}
	onOpenChange={(open, { reason }) => {
		if (open) return;
		// The caller takes the panel away at once, and with it what would do this.
		if (reason === 'escape-key') anchor.focus({ preventScroll: true });
		close();
	}}
	nonModal
	shouldCloseOnBlur={false}
	{placement}
	offset={6}
	aria-label={rest['aria-label']}
	class="{floatingSurface} {className}"
>
	<span bind:this={start} tabindex="-1" class="sr-only"></span>
	{@render children()}
</Popover.Content>
