<script lang="ts">
	import { Popover } from '@human-kit/ui';
	import type { Snippet } from 'svelte';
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
		children: Snippet;
	};

	let { anchor, close, class: className = '', children, ...rest }: Props = $props();
</script>

<!-- A list opened from inside it takes the focus, and is not a reason to close. -->
<Popover.Content
	open
	triggerRef={anchor}
	onOpenChange={(open) => !open && close()}
	nonModal
	shouldCloseOnBlur={false}
	placement="top-start"
	offset={6}
	aria-label={rest['aria-label']}
	class="{floatingSurface} {className}"
>
	{@render children()}
</Popover.Content>
