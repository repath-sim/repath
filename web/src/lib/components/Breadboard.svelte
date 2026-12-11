<script lang="ts">
	/**
	 * Host for the breadboard: a second client of the canvas editor, beside
	 * the schematic's. Read-only for now: the board, its parts and jumpers
	 * drawn, the run shown on them, and a hovered hole lighting its net.
	 *
	 * Wiring only, as in `Schematic.svelte`. The drawing, the layout and the
	 * hit test live in `$lib/breadboard`, where they are tested without a browser.
	 */
	import { untrack } from 'svelte';
	import { CanvasEditor, type Painter, type Rect } from '$lib/canvas';
	import { buttonAt, buttonBodies, drawBreadboard, drawLive, drawTable, type BreadboardView, type LiveBoard } from '$lib/breadboard/draw';
	import { PITCH, stripOf } from '$lib/breadboard/board';
	import { socketPrint } from '$lib/breadboard/footprints';
	import { createHoverTool, type Hovered } from '$lib/breadboard/hover';
	import { layTable } from '$lib/breadboard/table';
	import { drawnText } from '$lib/schematic/appearance';
	import { isActuatedAt, isClosedAt } from '$lib/schematic/contacts';
	import { readTheme, setCurrentTheme, type Theme } from '$lib/schematic/draw';
	import { prepareFlow, rescale, sampleFlow, sampleIndexAt } from '$lib/schematic/flow';
	import { burnoutsById } from '$lib/schematic/led';
	import { logicFamily } from '$lib/schematic/logic';
	import { SINGLE_CONTACTS, type Point } from '$lib/schematic/model';
	import { netLabel } from '$lib/schematic/nets';
	import { app } from '$lib/state.svelte';
	import { formatWithUnit } from '$lib/units';

	const inside = (r: Rect, p: Point) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

	let host = $state<HTMLDivElement | null>(null);
	let editor = $state.raw<CanvasEditor | null>(null);
	let theme: Theme | null = null;

	const compiled = $derived(app.compiledBreadboard);
	const table = $derived(app.breadboard ? layTable(app.schematic, app.breadboard) : null);
	const faultNets = $derived(new Set(app.failure?.nets ?? []));
	const faultParts = $derived(new Set(app.failure?.parts ?? []));
	const burnoutMap = $derived(burnoutsById(app.burnouts));

	function view(): BreadboardView | null {
		if (!app.breadboard || !table || !compiled || !theme) return null;
		return {
			schematic: app.schematic,
			breadboard: app.breadboard,
			table,
			theme,
			holeNet: compiled.holeNet,
			hoverNet: app.hoverNet,
			faultNets,
			faultParts
		};
	}

	/** The hole under the pointer, and what the readout beside it says. */
	let hovered = $state<Hovered | null>(null);
	/** The hovered net's voltage at the instant shown, while there is a run. */
	let hoverVolts = $state<string | null>(null);

	const readout = $derived.by(() => {
		if (!hovered || !compiled) return null;
		const holder = app.schematic.instances.find((i) => i.id === hovered!.on);
		const name = holder ? `${holder.name} ${socketPrint(holder, hovered.hole)}` : hovered.hole;
		const strip = holder ? null : stripOf(hovered.hole);
		const net = hovered.net === null ? null : compiled.compiled.connectivity.nets[hovered.net];
		const label = net && net.pins.length > 0 ? netLabel(net, '') : 'Nothing connected';
		return { title: strip ? `${name} · ${strip}` : name, net: label, x: hovered.screen.x, y: hovered.screen.y };
	});

	const hoverTool = createHoverTool({
		board: () =>
			app.breadboard && table && compiled
				? { table, breadboard: app.breadboard, holeNet: compiled.holeNet }
				: null,
		hover: (next) => {
			hovered = next;
			const net = next?.net ?? null;
			if (net !== app.hoverNet) app.hoverNet = net;
		},
		press: (point) => {
			if (!app.breadboard || !table) return;
			const id = buttonAt(table, app.breadboard, app.schematic, point);
			if (id) app.pressButton(id);
		},
		release: () => app.releaseButton()
	});

	/** The run at the playhead, as the live layer draws it; null with nothing live. */
	let live: LiveBoard | null = null;

	$effect(() => {
		if (!host) return;
		theme = readTheme(host);
		setCurrentTheme(theme);
		const created = new CanvasEditor(host, {
			layers: ['table', 'board', 'dynamic', 'overlay'],
			overlayLayer: 'overlay',
			gridSize: PITCH,
			hitTolerance: 7,
			// The hole that was under the pointer may not be once the view moves.
			onViewportChange: () => {
				if (!hovered) return;
				hovered = null;
				hoverVolts = null;
				app.hoverNet = null;
			},
			render: {
				table: (painter: Painter, e: CanvasEditor) => drawTable(painter, theme!, e.visibleBounds),
				board: (painter: Painter) => {
					const shown = view();
					if (shown) drawBreadboard(painter, shown);
				},
				dynamic: (painter: Painter) => {
					const shown = view();
					if (shown && live) drawLive(painter, shown, live);
				},
				overlay: () => {}
			}
		});
		created.viewport.limits = { minScale: 0.15, maxScale: 6 };
		created.setTool(hoverTool);
		editor = created;

		if (import.meta.env.DEV) {
			// A handle for the console and for checks run against the dev server.
			(window as unknown as Record<string, unknown>).__repath = {
				editor: created,
				app,
				get board() {
					return { table, live };
				}
			};
		}

		return () => {
			created.destroy();
			editor = null;
			// Only its own: switching between the board and the schematic mounts the
			// other view before this one is gone, and its handle is already there.
			const handle = window as unknown as Record<string, { editor?: unknown } | undefined>;
			if (import.meta.env.DEV && handle.__repath?.editor === created) delete handle.__repath;
		};
	});

	// What a fit takes in: the boards and what sits beside them.
	$effect(() => {
		const active = editor;
		const areas = table?.areas;
		if (!active) return;
		// One item per area, so the empty table between two boards is not indexed;
		// none can be picked, so a finger on the board pans it. A push button can,
		// so a finger on one presses it at once rather than waiting to see if it pans.
		const buttons = app.breadboard && table ? buttonBodies(table, app.breadboard, app.schematic) : [];
		active.scene.replaceAll([
			...(areas ?? []).map((bounds, i) => ({ id: `area${i}`, kind: 'area', bounds, z: 0, data: null, hit: () => false })),
			...buttons.map(({ id, body }) => ({ id, kind: 'button', bounds: body, z: 1, data: null, hit: (p: Point) => inside(body, p) }))
		]);
		active.invalidate('board', 'dynamic');
	});

	$effect(() => {
		void [app.hoverNet, faultNets, faultParts, compiled, drawnText(app.schematic)];
		editor?.invalidate('board', 'dynamic');
	});

	// Another circuit, by undo or anything else, has other nets: the hovered
	// hole's net index is from the old one, so it goes until the pointer moves.
	$effect(() => {
		void compiled;
		untrack(() => {
			if (!hovered) return;
			hovered = null;
			hoverVolts = null;
			app.hoverNet = null;
		});
	});

	// A board arrives whole, so it is fitted, as the schematic fits a drawing.
	$effect(() => {
		const active = editor;
		void app.arrivals;
		queueMicrotask(() => active?.fit());
	});

	$effect(() => {
		const active = editor;
		if (!active || typeof document === 'undefined' || !document.fonts) return;
		let alive = true;
		void document.fonts.load('12px "Geist Mono Variable"').then(() => {
			if (alive) active.invalidate('board', 'dynamic');
		});
		return () => (alive = false);
	});

	/** Planned once per run, as on the schematic; the samples are read per frame. */
	const flowContext = $derived.by(() => {
		void app.acquiring;
		const board = compiled;
		const family = logicFamily(app.logicFamily);
		return untrack(() => {
			const run = app.result;
			if (!run || !board) return null;
			const { connectivity, names, portFlow } = board.compiled;
			return prepareFlow(board.lowered.schematic, connectivity, names, run, family, portFlow);
		});
	});

	/** The floating nets for one set of closed contacts, kept until either changes. */
	let floating: { compiled: unknown; closed: string; nets: Set<number> } | null = null;

	$effect(() => {
		const active = editor;
		if (!active) return;
		if (!app.live) {
			untrack(() => {
				if (live) {
					live = null;
					active.invalidate('dynamic');
				}
				hoverVolts = null;
			});
			return;
		}
		let frame = 0;
		let lastPlayback: number | null = null;
		const step = () => {
			const context = flowContext;
			const run = app.result;
			const board = compiled;
			if (context && run && board && app.analysis === 'transient') {
				const time = app.playbackTime;
				const index = sampleIndexAt(run.time, time);
				const since = lastPlayback === null || lastPlayback > time ? index : sampleIndexAt(run.time, lastPlayback);
				rescale(context, run, sampleIndexAt(run.time, time - app.stopTime), index);
				const sampled = sampleFlow(context, run, index, since);
				const closed = new Set<string>();
				const pressed = new Set<string>();
				for (const instance of app.schematic.instances) {
					const flips = app.operationsOf(instance.id);
					if (SINGLE_CONTACTS.has(instance.kind) && isClosedAt(instance, time, flips)) closed.add(instance.id);
					if (instance.kind === 'pushbutton' && isActuatedAt(instance, time, flips)) pressed.add(instance.id);
				}
				const key = [...closed].sort().join(',');
				if (floating?.compiled !== board.compiled || floating.closed !== key) {
					floating = { compiled: board.compiled, closed: key, nets: board.compiled.floatingAt(closed) };
				}
				live = {
					netVoltage: sampled.netVoltage,
					voltageRange: context.voltageRange,
					floating: new Set([...floating.nets, ...sampled.netUndriven]),
					instanceCurrent: sampled.instanceCurrent,
					segmentCurrent: sampled.segmentCurrent,
					burnouts: burnoutMap,
					time,
					pressed,
					showVoltage: app.showVoltage,
					showLight: app.showLight
				};
				const net = hovered?.net ?? null;
				const volts = net === null ? undefined : sampled.netVoltage.get(net);
				const text = volts === undefined || live.floating.has(net!) ? null : formatWithUnit(volts, 'V');
				if (text !== hoverVolts) hoverVolts = text;
				active.invalidate('dynamic');
				lastPlayback = time;
			} else {
				if (hoverVolts !== null) hoverVolts = null;
				if (live) {
					live = null;
					active.invalidate('dynamic');
				}
			}
			frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => {
			cancelAnimationFrame(frame);
			live = null;
			editor?.invalidate('dynamic');
		};
	});

	export function fitToContent() {
		editor?.fit();
	}

	/** Whether keys pressed now are somebody typing into a field. */
	function typingInto(target: HTMLElement | null): boolean {
		if (!target) return false;
		if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
		return target.tagName === 'INPUT';
	}

	function onKeyDown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (typingInto(target)) return;
		if (event.ctrlKey || event.metaKey) {
			const key = event.key.toLowerCase();
			if (key === 'z' || key === 'y') {
				event.preventDefault();
				if (key === 'y' || event.shiftKey) app.redo();
				else app.undo();
			}
			return;
		}
		if (event.altKey) return;
		if (event.key === ' ' && !target?.closest('button, a[href], [role="button"]')) {
			event.preventDefault();
			app.togglePlay();
		} else if (event.key === 'f' || event.key === 'F') {
			editor?.fit();
		}
	}
</script>

<svelte:window onkeydown={onKeyDown} />

<div class="stage">
	<div class="host" bind:this={host} role="application" aria-label="Breadboard"></div>
	{#if readout}
		<div class="readout" data-testid="hole-readout" style="left: {readout.x + 14}px; top: {readout.y + 14}px">
			<strong>{readout.title}</strong>
			<span>{readout.net}</span>
			{#if hoverVolts}<span class="volts">{hoverVolts}</span>{/if}
		</div>
	{/if}
</div>

<style>
	.stage {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 0;
	}

	.host {
		position: relative;
		width: 100%;
		height: 100%;
		background: var(--canvas-bg);
		overflow: hidden;
		touch-action: none;
		user-select: none;
	}

	.readout {
		position: absolute;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		padding: 0.25rem 0.45rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-xs);
		background: var(--raised);
		color: var(--label-dim);
		font-family: var(--font-mono);
		font-size: var(--text-2xs);
		white-space: nowrap;
		pointer-events: none;
	}

	.readout strong {
		color: var(--text);
		font-weight: 600;
	}

	.readout .volts {
		color: var(--text);
	}
</style>
