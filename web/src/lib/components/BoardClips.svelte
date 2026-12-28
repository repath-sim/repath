<script lang="ts">
	/**
	 * What clips boards together, over the board view, flat or in 3D: a "+" at
	 * the edge where another board goes, and with more than one a handle on
	 * each. A handle is pressed to select its board and dragged to clip it
	 * elsewhere; where it would go is drawn while it is held.
	 *
	 * The view says where a point of the table is on screen and back, and counts
	 * `revision` up when that changes.
	 */
	import { Plus } from '@lucide/svelte';
	import { t } from '$lib/i18n';
	import { Pressable } from '$lib/ui';
	import { addAt, boardRect, nearestSlot } from '$lib/breadboard/clip';
	import { PITCH } from '$lib/breadboard/board';
	import type { Point } from '$lib/schematic/model';
	import { app } from '$lib/state.svelte';

	let {
		project,
		unproject,
		revision
	}: {
		project: (point: Point) => Point | null;
		unproject: (screen: Point) => Point | null;
		revision: number;
	} = $props();

	let root = $state<HTMLDivElement | null>(null);

	/** The board a hand holds by its handle, where it was pressed, and where it would be clipped. */
	let held = $state<{ id: string; from: Point; table: Point; to: Point | null } | null>(null);

	const boards = $derived(app.breadboard?.boards ?? []);
	const shown = $derived(app.onBoard && !app.locked && !app.viewOnly && app.tool.mode !== 'place');

	/** Where a point of the table is over the view now; `revision` says when that is another place. */
	function at(point: Point): Point | null {
		void revision;
		return project(point);
	}

	/** Kept in the view while the edge it belongs to is: a fit can leave less room than the control takes. */
	const inside = (at: number, edge: number, size = Infinity) => (edge < size ? Math.min(at, size - 12) : at);

	/** The "+" controls: each in the middle of the edge the new board would clip to, just past it. */
	const adds = $derived.by(() => {
		if (!shown || boards.length === 0) return [];
		return (
			[
				{ side: 'right', label: t('Add a board to the right'), dx: 14, dy: 0 },
				{ side: 'below', label: t('Add a board below'), dx: 0, dy: 14 }
			] as const
		).flatMap(({ side, label, dx, dy }) => {
			const slot = addAt(boards, side);
			const body = boardRect(slot);
			// Below, past the middle: batteries are laid out from the left.
			const edge = side === 'right' ? { x: body.x, y: body.y + body.h / 2 } : { x: body.x + body.w * 0.75, y: body.y };
			const screen = at(edge);
			if (!screen) return [];
			const x = inside(screen.x + dx, screen.x, root?.clientWidth);
			const y = inside(screen.y + dy, screen.y, root?.clientHeight);
			return [{ side, label, x, y }];
		});
	});

	/** A handle in each board's top-left corner, where there is no hole. */
	const handles = $derived.by(() => {
		if (!shown || boards.length < 2) return [];
		return boards.flatMap((board, i) => {
			const screen = at({ x: board.x - 0.5 * PITCH, y: board.y + 0.5 * PITCH });
			return screen ? [{ id: board.id, number: i + 1, x: screen.x, y: screen.y }] : [];
		});
	});

	/** The outline of a board at a place, as the view sees it. */
	function outline(board: Point): string {
		const { x, y, w, h } = boardRect(board);
		const corners = [
			{ x, y },
			{ x: x + w, y },
			{ x: x + w, y: y + h },
			{ x, y: y + h }
		].map(at);
		return corners.every(Boolean) ? corners.map((p) => `${p!.x},${p!.y}`).join(' ') : '';
	}

	const outlines = $derived.by(() => {
		const selected = app.selectedBoard?.board;
		return {
			selected: shown && selected && boards.length > 1 ? outline(selected) : '',
			slot: held?.to ? outline(held.to) : ''
		};
	});

	function local(event: PointerEvent): Point {
		const box = root!.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	}

	function press(event: PointerEvent, id: string) {
		if (event.button !== 0) return;
		const from = local(event);
		const table = unproject(from);
		if (!table) return;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		held = { id, from, table, to: null };
		app.selection = [id];
	}

	function drag(event: PointerEvent) {
		if (!held) return;
		const screen = local(event);
		// A press that has not left its place is a press.
		if (!held.to && Math.hypot(screen.x - held.from.x, screen.y - held.from.y) < 6) return;
		const table = unproject(screen);
		const board = boards.find((b) => b.id === held!.id);
		if (!table || !board) return;
		const wanted = { x: board.x + table.x - held.table.x, y: board.y + table.y - held.table.y };
		held.to = nearestSlot(boards, held.id, wanted);
	}

	function drop() {
		const was = held;
		held = null;
		if (!was?.to) return;
		const refused = app.moveBoard(was.id, was.to);
		if (refused) app.sayOnBoard(refused);
	}

	function add(side: 'right' | 'below') {
		const refused = app.addBoard(side);
		if (refused) app.sayOnBoard(refused);
	}
</script>

<div class="clips" bind:this={root}>
	{#if outlines.selected || outlines.slot}
		<svg aria-hidden="true">
			{#if outlines.selected}<polygon class="selected" points={outlines.selected} />{/if}
			{#if outlines.slot}<polygon class="slot" data-testid="board-slot" points={outlines.slot} />{/if}
		</svg>
	{/if}
	{#each handles as handle (handle.id)}
		<Pressable
			class="clip handle"
			style="left: {handle.x}px; top: {handle.y}px"
			aria-label={t('Board {number}', { number: handle.number })}
			title={t('Drag to clip this board elsewhere')}
			aria-pressed={app.selectedBoard?.board.id === handle.id}
			onpointerdown={(event: PointerEvent) => press(event, handle.id)}
			onpointermove={drag}
			onpointerup={drop}
			onpointercancel={() => (held = null)}
			onclick={() => (app.selection = [handle.id])}
		>
			{handle.number}
		</Pressable>
	{/each}
	{#each adds as control (control.side)}
		<Pressable
			class="clip add"
			style="left: {control.x}px; top: {control.y}px"
			aria-label={control.label}
			title={control.label}
			onclick={() => add(control.side)}
		>
			<Plus size={14} />
		</Pressable>
	{/each}
</div>

<style>
	.clips {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
	}

	svg {
		position: absolute;
		width: 100%;
		height: 100%;
	}

	polygon {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.5;
	}

	.slot {
		fill: color-mix(in srgb, var(--accent) 16%, transparent);
		stroke-dasharray: 6 4;
	}

	.clips :global(.clip) {
		position: absolute;
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		transform: translate(-50%, -50%);
		padding: 0;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--raised);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--text-2xs);
		pointer-events: auto;
		cursor: pointer;
		touch-action: none;
	}

	.clips :global(.handle) {
		cursor: grab;
	}

	.clips :global(.clip:hover),
	.clips :global(.clip[aria-pressed='true']) {
		border-color: var(--accent);
	}

	/* A finger needs more than it sees. */
	@media (pointer: coarse) {
		.clips :global(.clip)::after {
			content: '';
			position: absolute;
			inset: -9px;
		}
	}
</style>
