<script lang="ts">
	import NotLoaded from '$lib/components/NotLoaded.svelte';
	import Inspector from '$lib/components/inspector/Inspector.svelte';
	import Sidebar from '$lib/components/palette/Sidebar.svelte';
	import Deferred from '$lib/components/Deferred.svelte';
	import Playback from '$lib/components/Playback.svelte';
	import { runSetup } from '$lib/components/views.svelte';
	import BoardSchematic from '$lib/components/BoardSchematic.svelte';
	import Schematic from '$lib/components/Schematic.svelte';
	import HandCard from '$lib/components/phone/HandCard.svelte';
	import PhoneBar from '$lib/components/phone/PhoneBar.svelte';
	import SheetTop from '$lib/components/phone/SheetTop.svelte';
	import RunNote from '$lib/components/RunNote.svelte';
	import StartHere from '$lib/components/StartHere.svelte';
	import Scope from '$lib/components/Scope.svelte';
	import Toolbar from '$lib/components/toolbar/Toolbar.svelte';
	import CommandPalette from '$lib/commands/CommandPalette.svelte';
	import WorstCase from '$lib/components/WorstCase.svelte';
	import { say, t, tc, tn } from '$lib/i18n';
	import { Button, Pressable, Splitter, Toaster } from '$lib/ui';
	import { noFling } from '$lib/ui/no-fling';
	import { untrack } from 'svelte';
	import { ensureEngine } from '$lib/engine';
	import { loadFamilies } from '$lib/family-loader.svelte';
	import { loadExamples } from '$lib/examples-loader.svelte';
	import {
		Autosaver,
		chooseStart,
		draftLock,
		heldDrafts,
		newDraftId,
		openDraftStore,
		staleDrafts,
		unsavedNotice,
		type DraftRecord,
		type DraftStore
	} from '$lib/draft';
	import { flatBoard } from '$lib/breadboard/flat-board.svelte';
	import { preparePlacer } from '$lib/breadboard/placer';
	import { mcuPanel } from '$lib/components/inspector/mcu-panel.svelte';
	import { analysisPlots } from '$lib/components/scope/analysis-plots-in.svelte';
	import { board3d, wants3d } from '$lib/breadboard/render.svelte';
	import { problems } from '$lib/issues';
	import { PANEL_LIMITS, layout, type Panel } from '$lib/layout.svelte';
	import { loadBoards, PartsNotLoaded } from '$lib/schematic/board-loader';
	import { needChips } from '$lib/parts/chips-in.svelte';
	import { fetchEveryPart } from '$lib/part-loader.svelte';
	import { decodeCircuit, shareUrl } from '$lib/share';
	import { app } from '$lib/state.svelte';
	import type { Point } from '$lib/schematic/model';
	import { offersBreadboard } from '$lib/breadboard/convertible';
	import { makeBreadboardAndReport } from '$lib/document';
	import { CircuitBoard, ClipboardPaste, LoaderCircle, Maximize, TriangleAlert } from '@lucide/svelte';
	import { DRAWER_QUERY, drawerClosed, type Drawer } from '$lib/drawers';

	let schematic = $state<{ fitToContent(): void; viewCentre?(): Point | undefined; revealSelection?(): void } | null>(null);

	/** The board in 3D, while it is the one shown: it frames the board, and takes the camera presets. */
	let stage3d = $state<{ fitToContent(): void; viewCentre(): Point | undefined; preset(preset: 'top' | 'angle' | 'low' | 'fit'): void } | null>(null);

	/** A paste with no cursor to say where: the copy ends up in view. */
	function pasteByTouch() {
		// A board takes the nearest free place to where it is looked at. A drawing
		// joins what it lands on, so it pastes beside the original and is gone to.
		app.paste(app.onBoard ? (stage3d ?? schematic)?.viewCentre?.() : undefined);
		if (!app.onBoard) schematic?.revealSelection?.();
	}
	/**
	 * Whether the 3D board is the one drawn. It is asked for only when a board
	 * is to be shown in 3D; the flat board is shown while it is on its way, and
	 * is not swapped out from under a press.
	 */
	let shown3d = $state(false);
	let pressing = $state(false);
	const asks3d = $derived(wants3d(app, () => board3d.probe));
	$effect(() => {
		if (!asks3d) {
			shown3d = false;
			return;
		}
		board3d.load();
		if (board3d.view && !pressing) shown3d = true;
	});
	const asksFlat = $derived(app.onBoard && app.boardView === 'board' && !shown3d);
	$effect(() => {
		// Each circuit that is opened asks again, if it did not come.
		void app.arrivals;
		if (asksFlat) void untrack(() => flatBoard.open());
	});
	$effect(() => flatBoard.prepare());
	$effect(() => mcuPanel.prepare());
	$effect(() => analysisPlots.prepare());
	// What was chosen before this visit: one chosen now is fetched as it is shown.
	$effect(() => untrack(() => board3d.prepare()));
	$effect(() => preparePlacer());
	// On the window: a press that began on the canvas can end anywhere.
	$effect(() => {
		const released = () => (pressing = false);
		window.addEventListener('pointerup', released, true);
		window.addEventListener('pointercancel', released, true);
		return () => {
			window.removeEventListener('pointerup', released, true);
			window.removeEventListener('pointercancel', released, true);
		};
	});
	// One name for whichever is drawn, for Fit.
	$effect(() => {
		if (stage3d) schematic = stage3d;
	});
	/**
	 * Which side panel is out, on a screen too narrow to keep both open.
	 *
	 * On a phone the palette and the inspector are sheets that come up from the
	 * foot, one at a time. The parts go over the drawing and away when one is
	 * picked: what comes next is a tap on the drawing. The details leave the
	 * drawing what is above them, since what they say is about something on it.
	 */
	let panel = $state<Drawer | null>(null);
	/** Whether the sheet that is out was pulled up to nearly the whole screen. */
	let tall = $state(false);
	$effect(() => {
		void panel;
		tall = false;
	});
	let sidebar = $state<Sidebar | null>(null);

	/** From an empty sheet, to a shelf with something to put on it. */
	function startWith(shelf: 'examples' | 'parts') {
		// On a phone the cursor in the search would bring the keyboard up over the parts.
		sidebar?.show(shelf, shelf === 'parts' && !narrow);
		if (narrow) panel = 'parts';
	}

	let handHeight = $state(0);

	/** Nothing on the sheet yet: no fault to report, and a place to begin from. */
	const empty = $derived(app.schematic.instances.length === 0);
	const wrong = $derived(problems(app));
	/** Whether the command palette is open. */
	let finding = $state(false);

	/** Whether the side panels are drawers: see `drawerClosed`. */
	let narrow = $state(window.matchMedia(DRAWER_QUERY).matches);
	$effect(() => {
		const query = window.matchMedia(DRAWER_QUERY);
		const follow = (event: MediaQueryListEvent) => (narrow = event.matches);
		query.addEventListener('change', follow);
		return () => query.removeEventListener('change', follow);
	});

	/**
	 * Whether the scope is out. A narrow screen has no room for an empty one: it
	 * waits there for the first run, or for its button. Put away by hand it stays away.
	 */
	let scopeDue = $state(false);
	$effect(() => {
		if (!app.running && !app.playing) return;
		scopeDue = true;
		// What was set is now to be looked at.
		if (untrack(() => panel) === 'setup') panel = null;
	});
	/** The sheet keeps what is in it while it slides away. */
	/** How often the setup was opened: each time it starts from its top. */
	let setups = $state(0);
	$effect(() => {
		if (panel === 'setup') untrack(() => setups++);
	});
	const scopeOpen = $derived(layout.scopeOpen && (!narrow || scopeDue));
	function toggleScope() {
		// Under a sheet it is asked for, not put away.
		const covered = panel !== null && scopeOpen;
		panel = null;
		if (covered) return;
		if (scopeOpen || !layout.scopeOpen) layout.toggleScope();
		scopeDue = true;
	}

	$effect(() => {
		if (app.tool.mode !== 'select') panel = null;
	});
	// An example opened from the drawer is there to be looked at.
	$effect(() => {
		void app.arrivals;
		panel = null;
	});
	// A sketch stopped by the debugger is shown in the details, which can be put away.
	$effect(() => {
		if (app.debugger?.stops) panel = 'details';
	});

	/** The name of this tab's draft, kept where a reload of the same tab finds it. */
	const TAB_DRAFT_KEY = 'repath.draft';

	function tabDraft(): string | null {
		try {
			return sessionStorage.getItem(TAB_DRAFT_KEY);
		} catch {
			return null;
		}
	}

	function setTabDraft(id: string) {
		try {
			sessionStorage.setItem(TAB_DRAFT_KEY, id);
		} catch {
			// Without it a reload still finds the newest draft, which is usually this one.
		}
	}

	/**
	 * Hold a draft for as long as this tab is open, or say that another tab does.
	 *
	 * Two tabs writing one draft would each overwrite the other's work on every
	 * change, so a tab that finds its draft taken — a duplicated tab, the app
	 * opened twice — carries on from it under a new name instead.
	 */
	function claim(id: string): Promise<boolean> {
		if (typeof navigator === 'undefined' || !navigator.locks) return Promise.resolve(true);
		return new Promise((resolve) => {
			navigator.locks
				.request(draftLock(id), { ifAvailable: true }, (lock) => {
					resolve(lock !== null);
					return lock ? new Promise<void>(() => {}) : undefined;
				})
				.catch(() => resolve(true));
		});
	}

	let saver: Autosaver | null = null;
	/** Which arrival the draft being written belongs to; a new one starts a new draft. */
	let draftArrivals = -1;
	/** Where the next whole circuit to arrive came from, for the draft it starts. */
	let arrivingFrom = '';
	/** A link that was followed but set aside for a newer draft of it, to open on request. */
	let linkBehind = $state<string | null>(null);

	/** Drop a fragment that no longer describes what is on screen, keeping the router's history state. */
	function forgetLink() {
		if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
	}

	function offerRetry(notice: string, run: () => void) {
		app.notice = notice;
		app.retry = { notice, run };
	}

	async function openLink(hash: string): Promise<boolean> {
		const latest = app.ask();
		const release = app.hold();
		try {
			const circuit = await decodeCircuit(hash, latest);
			release();
			arrivingFrom = hash;
			app.loadShared(circuit);
			return true;
		} catch (cause) {
			release();
			if (!latest()) return false;
			arrivingFrom = '';
			// A notice, not an error: someone who followed a link needs to be told
			// that what they are looking at is not what they were sent.
			const why = cause instanceof Error ? cause.message : String(cause);
			const notice = t('Could not read the link. This is not the circuit from the link. {reason}', { reason: why });
			if (cause instanceof PartsNotLoaded) offerRetry(notice, () => void openLink(hash));
			else app.notice = notice;
			return false;
		}
	}

	/** Open what was left, with the sheet held until it has landed or will not: `release` lets go of it. */
	async function start(store: DraftStore | null, families: Promise<unknown>, release: () => void) {
		// A link followed while the rest is on its way is what gets opened.
		const latest = app.ask();
		const records: DraftRecord[] = store ? await store.all().catch(() => []) : [];
		const hash = location.hash.length > 2 ? location.hash : '';
		const choice = chooseStart(records, tabDraft(), hash);
		// An empty sheet has nothing on its way: it is drawn on at once.
		if (choice.kind === 'empty') release();
		// A circuit is opened with the logic families in; a run says so if they cannot be had.
		else await families;

		let resumed: DraftRecord | null = null;
		// A draft whose code did not come: left as it is, and asked for again on request.
		let unfetched: { record: DraftRecord; cause: PartsNotLoaded } | null = null;
		if (choice.kind === 'draft') {
			try {
				await loadBoards(choice.record.doc);
				release();
				if (latest()) {
					app.restoreDraft(JSON.parse(choice.record.doc));
					resumed = choice.record;
					if (choice.over) {
						linkBehind = choice.over;
						app.notice =
							t('This is the circuit from the link, with your later changes.');
					}
				}
			} catch (cause) {
				// A draft this build cannot read is left where it is, not deleted: a
				// newer build may well read it. Fall through as though there were none.
				if (cause instanceof PartsNotLoaded) unfetched = { record: choice.record, cause };
				else console.warn('The saved draft could not be restored.', cause);
			}
		}
		release();
		let origin = resumed?.origin ?? (latest() ? '' : arrivingFrom);
		// Not the link in place of a draft that only has to be asked for again.
		if (!resumed && !unfetched && hash && latest()) origin = (await openLink(hash)) ? hash : '';
		if (unfetched) {
			const { record, cause } = unfetched;
			offerRetry(t('Could not open your saved work. {reason}', { reason: cause.message }), () => void reopen(record.id));
		}

		if (!store) {
			// Said after whatever was opened, which clears notices as it loads: the
			// person needs to know before they put an hour into it.
			app.notice ??= unsavedNotice();
			return;
		}
		const id = resumed && (await claim(resumed.id)) ? resumed.id : newDraftId();
		if (id !== resumed?.id) await claim(id);
		// With a draft still to be opened, the tab goes on naming it until something else is written.
		if (!unfetched) setTabDraft(id);
		draftArrivals = app.arrivals;
		arrivingFrom = '';
		saver = new Autosaver(
			{
				...store,
				put: (record) => {
					setTabDraft(record.id);
					return store.put(record);
				}
			},
			{
				id,
				origin,
				edited: resumed?.edited ?? false,
				// As this build writes it, not as it was stored: a draft kept by an older
				// build would otherwise look edited the first time it is written again.
				doc: id === resumed?.id ? JSON.stringify(app.draft()) : null
			},
			{
				onError: () => {
					app.notice = unsavedNotice();
				},
				isEmpty: (doc) => {
					const draft = doc as ReturnType<typeof app.draft>;
					return draft.editor.levels.length === 0 && draft.schematic.instances.length === 0;
				}
			}
		);
		// Never another open tab's draft, however old: it is where that tab's next
		// change goes.
		const held = await heldDrafts();
		const keep = new Set([id, ...held]);
		if (unfetched) keep.add(unfetched.record.id);
		// Only what can be read is pruned, and reading a draft with a chip in it
		// takes the chips' table: fetched for the old ones alone.
		const past = new Set(staleDrafts(records, keep, () => true));
		if (past.size > 0) {
			void loadBoards(records.filter((record) => past.has(record.id)).map((record) => record.doc).join('\n'))
				.then(() => {
					for (const old of staleDrafts(records, keep, (doc) => app.readsDraft(doc))) void store.remove(old).catch(() => {});
				})
				.catch(() => {});
		}
		saverReady = true;
	}

	/** Ask again for a draft whose code did not come: the page is loaded afresh, on that draft. */
	async function reopen(id: string) {
		// What was drawn meanwhile is written first, and stays a draft of its own.
		await saver?.flush();
		setTabDraft(id);
		location.reload();
	}

	$effect(() => {
		// The drawing does not wait for the engine. Restoring a draft or opening a
		// link needs nothing from it, and waiting meant that an engine which failed
		// to load took the link and the saved work down with it, unexplained.
		// Nothing simulates until it is asked to, either: opening on a circuit that
		// is already running gives no moment to look at it before it moves.
		// The sheet is held while the saved work is on its way, or it would replace
		// what was drawn in the wait. Untracked, or letting go would start over.
		const release = untrack(() => app.hold());
		const families = loadFamilies().catch(() => {});
		const started = openDraftStore()
			.then((store) => start(store, families, release))
			.catch((cause) => {
				const why = cause instanceof Error ? cause.message : String(cause);
				app.notice = t('Could not open your saved work. {reason}', { reason: why });
			})
			.finally(release);
		// After what the reader waits for, so they are there without a network later.
		void started.then(loadExamples);
		// The chips' table too, which the list of parts has only the names of. One
		// that will not come is said when a chip is picked.
		void started.then(() => needChips('low')).catch(() => {});
		void started.then(fetchEveryPart).catch(() => {});
		ensureEngine().catch(
			async (cause) => {
				// After the start, which clears notices as it loads.
				await started;
				const why = cause instanceof Error ? cause.message : String(cause);
				app.notice = t('Could not load the simulation engine. Reload the page. {reason}', { reason: why });
			}
		);
	});

	/**
	 * Write the work down as it changes.
	 *
	 * A whole circuit arriving — an example, a file, a link — starts a new
	 * draft rather than overwriting the one on screen, which was somebody's
	 * work. And it drops the old link from the address bar, which described
	 * the circuit that just left.
	 */
	let saverReady = $state(false);
	$effect(() => {
		if (!saverReady || !saver) return;
		const arrivals = app.arrivals;
		const doc = app.draft();
		if (arrivals !== draftArrivals) {
			draftArrivals = arrivals;
			const id = newDraftId();
			void claim(id);
			setTabDraft(id);
			saver.fork(id, arrivingFrom, doc);
			linkBehind = null;
			if (!arrivingFrom) forgetLink();
			arrivingFrom = '';
			return;
		}
		saver.schedule(doc);
	});

	$effect(() => {
		// The debounce is for drags; leaving the page is not the moment to wait.
		const flush = () => void saver?.flush();
		const hidden = () => {
			if (document.visibilityState === 'hidden') flush();
		};
		// A link pasted into this tab's address bar changes only the fragment,
		// which does not reload the page; it is still a circuit being opened.
		const followed = () => {
			if (location.hash.length > 2 && location.hash !== saver?.origin) void openLink(location.hash);
		};
		window.addEventListener('pagehide', flush);
		document.addEventListener('visibilitychange', hidden);
		window.addEventListener('hashchange', followed);
		return () => {
			window.removeEventListener('pagehide', flush);
			document.removeEventListener('visibilitychange', hidden);
			window.removeEventListener('hashchange', followed);
		};
	});

	/** Whether a drawing has been on its way long enough to say so. */
	let slow = $state(false);
	const opening = $derived(app.opening);
	$effect(() => {
		if (!opening) return;
		const timer = setTimeout(() => (slow = true), 400);
		return () => {
			clearTimeout(timer);
			slow = false;
		};
	});

	/**
	 * Keep the results in step with the circuit, once there are results.
	 *
	 * Only after a deliberate Run — before that the scope is empty on purpose —
	 * and only when the netlist really differs, since the drawing changes on every
	 * frame of a drag while the circuit it describes usually does not.
	 *
	 * Debounced, or turning a value with the arrow keys would queue a simulation
	 * per keystroke and the answers would arrive behind the input.
	 */
	let lastSignature = '';
	/** Whether the effect below has seen the results live, so it knows the run they started from. */
	let wasLive = false;
	let pending: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		// `live` first: the signature is the whole netlist as text, and reading it
		// while nothing is running cost a stringify on every frame of every drag.
		if (!app.live) {
			wasLive = false;
			return;
		}
		const signature = app.netlistSignature;
		// Run was just pressed: that run is of this circuit.
		if (!wasLive) {
			wasLive = true;
			lastSignature = signature;
			return;
		}
		if (signature === lastSignature) return;
		// A value turned under a running circuit goes in at the instant the sweep
		// has reached, straight away and without the debounce: the run carries
		// on, and a knob being dragged is followed rather than replayed.
		if (!app.running && untrack(() => app.retuneLive())) {
			clearTimeout(pending);
			lastSignature = signature;
			return;
		}

		const rerun = () => {
			if (!app.live) return;
			// A run still starting — the first one waits for the engine to load —
			// is waited for rather than skipped, or this edit would never be run.
			if (app.running) {
				pending = setTimeout(rerun, 120);
				return;
			}
			lastSignature = app.netlistSignature;
			// A different circuit is a different run: the samples on screen were
			// solved for the old one, and carrying them over would be a chart of two
			// circuits spliced together. So a sweep that is going starts again from
			// zero — which is also why operating a switch deliberately does not come
			// through here — and one that was stopped is put away: `followEdit`.
			app.followEdit();
		};
		clearTimeout(pending);
		pending = setTimeout(rerun, 120);

		return () => clearTimeout(pending);
	});

	// Volts DC and AC are one circuit, so a turn from one to the other changes no netlist: the meters are read for it here.
	$effect(() => {
		void app.meterDials;
		untrack(() => app.readMeters(true));
	});

	/**
	 * Put the circuit in a link and make the draft continue that link.
	 *
	 * The address bar is left alone: sharing is handing a copy to somebody
	 * else, and rewriting the page's own URL under the user's hands for it was
	 * a side effect nobody asked for.
	 */
	async function share(): Promise<string> {
		const url = await shareUrl(app.toDocument(), new URL(location.href));
		// The draft now continues this link, so opening the link again in this
		// browser finds the draft with whatever was changed since.
		void saver?.setOrigin(new URL(url).hash, app.draft());
		return url;
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key !== 'Escape' || event.defaultPrevented || !app.converting) return;
		event.preventDefault();
		app.cancelConversion();
	}}
/>

<svelte:head>
	<title>{t('repath — free circuit simulator')}</title>
	<!-- The description is in app.html, with the link-preview tags. -->
</svelte:head>

{#snippet splitter(which: Panel, grow: 'right' | 'left' | 'up', label: string)}
	<Splitter
		size={layout[which]}
		{grow}
		min={PANEL_LIMITS[which].min}
		max={PANEL_LIMITS[which].max}
		initial={PANEL_LIMITS[which].initial}
		{label}
		onResize={(size) =>
			// The scope may not take the whole window, however tall the limit says.
			layout.resize(which, which === 'scope' ? Math.min(size, window.innerHeight * 0.7) : size)}
		onCommit={() => layout.save()}
		class="narrow:hidden"
	/>
{/snippet}

<!--
	First in the tab order, shown only when it has the focus: the palette is
	a hundred-odd buttons, and a keyboard user had to go through every one of
	them to reach the drawing and the inspector beside it.
-->
<!--
	The focus is moved by hand rather than by following `#drawing`: the address
	bar's hash is where a shared circuit travels, and a stray `#drawing` there
	would be read as a link at the next reload.
-->
<a
	class="skip-link"
	href="#drawing"
	onclick={(event) => {
		event.preventDefault();
		document.getElementById('drawing')?.focus();
	}}>{t('Skip to the canvas')}</a
>


<div
	class="app"
	class:scope-folded={!scopeOpen}
	class:detailed={panel === 'details' || panel === 'setup'}
	style:--left-width="{layout.left}px"
	style:--right-width="{layout.right}px"
	style:--scope-height="{layout.scope}px"
>
	<div class="top"><Toolbar {share} onFind={() => (finding = true)} onDetails={() => (panel = 'details')} /></div>

	{#if app.notice}
		<div class="banner warn" role="alert">
			{say(app.notice)}
			{#if app.retry && app.retry.notice === app.notice}
				<Pressable
					class="link-behind"
					onclick={() => {
						const { run } = app.retry!;
						app.retry = null;
						app.notice = null;
						run();
					}}
				>
					{t('Try again')}
				</Pressable>
			{/if}
			{#if linkBehind}
				<Pressable
					class="link-behind"
					onclick={async () => {
						const hash = linkBehind!;
						linkBehind = null;
						if (await openLink(hash)) app.notice = null;
					}}
				>
					{t('Open the original link')}
				</Pressable>
			{/if}
			<Pressable
				class="dismiss"
				onclick={() => {
					app.notice = null;
					linkBehind = null;
				}}
				aria-label={t('Dismiss')}>×</Pressable
			>
		</div>
	{:else if app.error}
		<div class="banner error" role="alert" title={app.failure ? say(app.error) : undefined}>
			<strong>{t('Could not simulate.')}</strong>
			{say(app.failure?.message ?? app.error)}
		</div>
	{/if}

	<main>
		<aside class="left sheet" class:open={panel === 'parts'} class:tall inert={app.opening || drawerClosed(narrow, panel, 'parts')}>
			{#if narrow}<SheetTop bind:tall close={() => (panel = null)} />{/if}
			<Sidebar bind:this={sidebar} />
			{@render splitter('left', 'right', t('Resize the parts panel'))}
		</aside>
		<section
			class="canvas"
			id="drawing"
			tabindex="-1"
			aria-label={t('Canvas')}
			data-opening={app.opening || undefined}
			style:--hand={handHeight > 0 ? `${handHeight + 4}px` : null}
			onpointerdowncapture={() => (pressing = true)}
			{@attach noFling}
		>
			<!--
				A circuit built on a breadboard is shown on it, and compiled from it,
				or as the schematic drawn from it, which is only looked at.
			-->
			{#if app.breadboard && app.depth === 0}
				{#if app.boardView === 'schematic'}
					<BoardSchematic bind:this={schematic} />
				{:else if shown3d && board3d.view}
					{@const Board3D = board3d.view}
					<Board3D bind:this={stage3d} onLost={() => board3d.fallBack()} />
				{:else}
					<!-- Fetched when a board is opened: who draws a schematic never needs it. -->
					{#if flatBoard.view}
						{@const Breadboard = flatBoard.view}
						<Breadboard bind:this={schematic} />
					{:else if flatBoard.failed}
						<p class="converting" role="alert"><NotLoaded view={flatBoard} said={t('Cannot load the board. Reload the page.')} /></p>
					{/if}
				{/if}
				<div class="views">
				<div class="flex" role="group" aria-label={t('View')}>
					{#each [{ view: 'board', label: t('Board') }, { view: 'schematic', label: t('Schematic') }] as const as choice, i (choice.view)}
						<Button
							size="sm"
							active={app.boardView === choice.view}
							aria-pressed={app.boardView === choice.view}
							onclick={() => (app.boardView = choice.view)}
							class="h-6.5 px-2 {app.boardView === choice.view ? 'z-10' : ''} {i === 0 ? 'rounded-e-none' : '-ms-px rounded-s-none'}"
						>
							{choice.label}
						</Button>
					{/each}
				</div>
				{#if app.boardView === 'board'}
					<!--
						How the board is drawn. Flat is the one that always works, so it is a choice and not a camera preset.
					-->
					<div class="flex" role="group" aria-label={t('Board drawing')}>
						{#each [{ render: '3d', label: t('3D') }, { render: 'flat', label: t('Flat') }] as const as choice, i (choice.render)}
							<Button
								size="sm"
								active={app.boardRender === choice.render}
								aria-pressed={app.boardRender === choice.render}
								disabled={choice.render === '3d' && board3d.probe === 'none'}
								title={choice.render === '3d' ? (board3d.note ?? undefined) : undefined}
								onclick={() => app.setBoardRender(choice.render)}
								class="h-6.5 px-2 {app.boardRender === choice.render ? 'z-10' : ''} {i === 0 ? 'rounded-e-none' : '-ms-px rounded-s-none'}"
							>
								{choice.label}
							</Button>
						{/each}
					</div>
					{#if shown3d && board3d.view}
						<div class="flex" role="group" aria-label={t('Camera')}>
							{#each [{ preset: 'top', label: tc('camera', 'Top'), key: '1' }, { preset: 'angle', label: tc('camera', 'Angle'), key: '2' }, { preset: 'low', label: tc('camera', 'Low'), key: '3' }, { preset: 'fit', label: tc('camera', 'Fit'), key: '0' }] as const as choice, i (choice.preset)}
								<Button
									size="sm"
									title="{choice.label} ({choice.key})"
									onclick={() => stage3d?.preset(choice.preset)}
									class="h-6.5 px-2 {i === 0 ? 'rounded-e-none' : i === 3 ? '-ms-px rounded-s-none' : '-ms-px rounded-none'}"
								>
									{choice.label}
								</Button>
							{/each}
						</div>
					{/if}
				{/if}
				</div>
			{:else}
				<Schematic bind:this={schematic} />
				<!-- Where a board has its Board and Schematic buttons, for who looks for the board there. -->
				{#if offersBreadboard(app)}
					<div class="views">
						<Button size="sm" class="h-6.5 px-2 narrow:h-[44px]" onclick={() => makeBreadboardAndReport(app)}>
							<CircuitBoard /> {t('Make a breadboard')}
						</Button>
					</div>
				{/if}
			{/if}
			{#if slow}
				<div class="converting" role="status">
					<LoaderCircle class="size-4 animate-spin" />
					{t('Opening the drawing…')}
				</div>
			{/if}
			{#if app.converting}
				<div class="converting">
					<LoaderCircle class="size-4 animate-spin" />
					<!-- The count changes many times a second, so only the words are announced. -->
					<span role="status">{t('Making the breadboard…')}</span>
					<span class="tabular-nums">{t('{done} of {total}', app.converting)}</span>
					<Button size="sm" onclick={() => app.cancelConversion()}>{t('Cancel')}</Button>
				</div>
			{/if}
			{#if empty && !app.breadboard && !app.inside && !app.locked && app.tool.mode === 'select'}
				<StartHere example={() => startWith('examples')} part={() => startWith('parts')} />
			{/if}
			<div class="corner">
				<Button class="size-[44px] px-0 [&_svg]:size-4.5" onclick={() => schematic?.fitToContent()} aria-label={t('Fit')} title={t('Fit circuit to screen')}>
					<Maximize />
				</Button>
				{#if wrong.count > 0}
					<Button
						class="h-[44px] min-w-[44px] px-2 font-mono {wrong.severe ? 'text-danger' : 'text-warn'}"
						onclick={() => {
							app.selection = [];
							panel = 'details';
						}}
						aria-label={tn(wrong.count, '{count} problem', '{count} problems')}
					>
						<TriangleAlert />{wrong.count}
					</Button>
				{/if}
				{#if app.hasClipboard && !app.locked && !app.viewOnly}
					<Button class="size-[44px] px-0 [&_svg]:size-4.5" onclick={pasteByTouch} aria-label={t('Paste')} title={t('Paste')}><ClipboardPaste /></Button>
				{/if}
			</div>
			<!-- Over the drawing, not above it: it comes and goes as parts do, and a banner would move them each time. -->
			{#if app.circuit.errors.length > 0 && !empty && !app.opening && !app.error}
				<p class="lacks" role="status">{say(app.circuit.errors[0])}</p>
			{/if}
			<RunNote />
			<HandCard bind:height={handHeight} paste={pasteByTouch} details={() => (panel = 'details')} />
		</section>
		<aside class="right sheet" class:open={panel === 'details'} class:tall inert={app.opening || drawerClosed(narrow, panel, 'details')}>
			{#if narrow}<SheetTop bind:tall close={() => (panel = null)} />{/if}
			<Inspector />
			{@render splitter('right', 'left', t('Resize the details panel'))}
		</aside>
		{#if narrow}
			<aside class="setup sheet" class:open={panel === 'setup'} class:tall inert={drawerClosed(narrow, panel, 'setup')} aria-label={t('Run setup')}>
				<SheetTop bind:tall close={() => (panel = null)} title={t('Run setup')} />
				{#if setups > 0}
					<Deferred view={runSetup} class="p-4" said={t('Cannot load this view. Reload the page.')}>
						{#snippet children(RunSetup)}{#key setups}<RunSetup close={() => (panel = null)} />{/key}{/snippet}
					</Deferred>
				{/if}
			</aside>
		{/if}
		{#if panel === 'parts'}
			<div class="backdrop" role="presentation" onclick={() => (panel = null)}></div>
		{/if}
	</main>

	<PhoneBar
		partsOpen={panel === 'parts'}
		scopeOpen={scopeOpen && panel === null}
		setupOpen={panel === 'setup'}
		onparts={() => (panel = panel === 'parts' ? null : 'parts')}
		onscope={toggleScope}
		onsetup={() => (panel = panel === 'setup' ? null : 'setup')}
	/>

	<section class="bottom">
		{#if scopeOpen}
			{@render splitter('scope', 'up', t('Resize the scope'))}
		{/if}
		<Playback />
		<div class="scope-host"><Scope /></div>
	</section>
</div>

<WorstCase />

{#if app.partsListOpen}
	{#await import('$lib/components/PartsList.svelte') then { default: PartsList }}
		<PartsList />
	{/await}
{/if}
<CommandPalette
	bind:open={finding}
	context={{ share, fitToContent: () => schematic?.fitToContent() }}
/>
<Toaster />

<style>
	.app {
		display: grid;
		/* The one column is sized by the window, not by the widest row in it. */
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: auto auto minmax(0, 1fr) auto var(--scope-height);
		height: 100vh;
		height: 100dvh;
	}

	/* Folded, the scope keeps its title bar and gives the rest to the drawing. */
	.app.scope-folded {
		grid-template-rows: auto auto minmax(0, 1fr) auto auto;
	}

	.scope-folded .scope-host {
		display: none;
	}

	/* Rows are assigned explicitly. The banner is conditional, and with automatic
	   placement its absence shifts everything below it up a row — which silently
	   collapses the scope to nothing. */
	.top {
		grid-row: 1;
		/* Or the toolbar's own width sets the column's, and the page scrolls sideways. */
		min-width: 0;
	}
	.banner {
		grid-row: 2;
	}
	main {
		grid-row: 3;
	}
	.bottom {
		grid-row: 5;
	}

	.banner {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		/* A link is one long word: it breaks rather than widen the page. */
		min-width: 0;
		overflow-wrap: anywhere;
		padding: 0.4rem 0.75rem;
		font-size: var(--text-2xs);
		line-height: var(--text-2xs--line-height);
		border-bottom: 1px solid var(--border);
	}

	/* The colour of what it says, as a rule down its leading edge. */
	.banner {
		box-shadow: inset 3px 0 0 var(--tone);
	}

	.banner:dir(rtl) {
		box-shadow: inset -3px 0 0 var(--tone);
	}

	.banner :global(.dismiss) {
		margin-inline-start: auto;
		border: none;
		background: none;
		color: var(--label-dim);
		font-size: 1rem;
		line-height: 1;
		cursor: pointer;
		padding: 0 0.25rem;
		border-radius: var(--radius-sm);
		transition: color var(--duration-fast) var(--ease-out-strong);
	}

	.banner :global(.dismiss:hover) {
		color: var(--text);
	}

	/* Tinted, not painted: the text stays the text colour, the tone says what kind. */
	.banner.error {
		--tone: var(--danger);
		background: color-mix(in srgb, var(--danger) 12%, var(--panel-bg));
		color: var(--text);
	}

	.banner.error strong {
		color: var(--danger);
	}

	.banner.warn {
		--tone: var(--warn);
		background: color-mix(in srgb, var(--warn) 9%, var(--panel-bg));
		color: var(--text);
	}

	main {
		display: grid;
		grid-template-columns: var(--left-width) minmax(0, 1fr) var(--right-width);
		min-height: 0;
		position: relative;
	}

	/* Phone-only, and folded away on anything wider. */
	.backdrop,
	.corner {
		display: none;
	}

	/* `overflow: hidden` is doing real work here: without it the palette's own
	   scroll container has no height to scroll within, so it grows to fit its
	   content and spills over the scope below. */
	.left,
	.right {
		background: var(--panel-bg);
		min-height: 0;
		overflow: hidden;
		/* For the splitter on its edge. */
		position: relative;
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		grid-template-columns: minmax(0, 1fr);
	}

	.left {
		border-inline-end: 1px solid var(--border);
	}

	.right {
		border-inline-start: 1px solid var(--border);
	}

	.canvas {
		position: relative;
		min-width: 0;
		min-height: 0;
	}

	/* Board or schematic, over the canvas's top left corner. */
	.views {
		position: absolute;
		top: 0.5rem;
		left: 0.5rem;
		right: 0.5rem;
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		z-index: 1;
		/* Only the buttons take a press: the canvas beside them still does. */
		pointer-events: none;
	}

	/* Each group on the canvas's own colour: a white board can lie under them in 3D. */
	.views > :global(*) {
		pointer-events: auto;
		border-radius: var(--radius-sm);
		background: var(--canvas-bg);
	}

	/* What the circuit still lacks to run, at the foot of the drawing. */
	.lacks {
		position: absolute;
		left: 50%;
		bottom: calc(0.75rem + var(--hand, 0px));
		z-index: 1;
		translate: -50%;
		width: max-content;
		max-width: calc(100% - 16px);
		margin: 0;
		padding: 0.3rem 0.75rem;
		border: 1px solid color-mix(in srgb, var(--warn) 45%, var(--border));
		border-radius: 1rem;
		background: var(--raised);
		font-size: var(--text-2xs);
		line-height: 1.35;
		text-align: center;
		pointer-events: none;
	}

	/* Other notes go over it, and it over what is in the hand. */
	.canvas {
		--foot: var(--hand, 0px);
	}

	.canvas:has(.lacks) {
		--foot: calc(var(--hand, 0px) + 36px);
	}

	.converting {
		position: absolute;
		top: 50%;
		left: 50%;
		translate: -50% -50%;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		/* On one line where there is room for it: placed from the middle, it would take half. */
		flex-wrap: wrap;
		justify-content: center;
		width: max-content;
		max-width: calc(100% - 1rem);
		white-space: nowrap;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--canvas-bg);
		font-size: 0.875rem;
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
	}

	/* Focused by the skip link only, as a place to continue tabbing from. */
	.canvas:focus {
		outline: none;
	}

	/* Flex rather than fixed grid rows: the transport bar is conditional, and with
	   `grid-template-rows` its absence would hand the scope an auto-sized row and
	   collapse it to nothing. */
	.bottom {
		border-top: 1px solid var(--border);
		min-height: 0;
		display: flex;
		flex-direction: column;
		position: relative;
		/* The transport bar scrolls sideways on a phone, but its buttons still
		   pushed the page wider than the screen without this. */
		overflow: hidden;
	}

	.scope-host {
		flex: 1;
		min-height: 0;
	}

	/*
		A phone, or a tablet held upright. The drawing takes the whole width; the
		palette and the inspector are sheets that come up from the foot, over the
		bar with Run on it.
	*/
	@media (max-width: 900px) {
		.app {
			/* The phone bar's own height, and a sheet's. */
			--bar: calc(59px + env(safe-area-inset-bottom, 0px));
			--sheet: 46dvh;
		}

		.app,
		.app.scope-folded {
			grid-template-rows: auto auto minmax(0, 1fr) auto auto;
		}

		.app > :global(.phone-bar) {
			grid-row: 5;
		}

		.bottom {
			grid-row: 4;
		}

		/* Run is in the bar, so with the scope away there is nothing to keep a title bar for. */
		.scope-folded .bottom,
		.detailed .bottom {
			display: none;
		}

		main {
			grid-template-columns: minmax(0, 1fr);
			/* The sheets wait just outside; the page must not scroll to them. */
			overflow: hidden;
		}

		.detailed main {
			padding-bottom: var(--sheet);
		}

		.left,
		.right,
		.setup {
			display: grid;
			position: fixed;
			inset-inline: 0;
			bottom: var(--bar);
			z-index: 40;
			height: var(--sheet);
			grid-template-rows: auto minmax(0, 1fr);
			border: 0;
			border-top: 1px solid var(--border-strong);
			border-radius: 16px 16px 0 0;
			background: var(--panel-bg);
			box-shadow: var(--shadow-drawer);
			overscroll-behavior: contain;
			visibility: hidden;
			transform: translateY(100%);
			transition:
				transform 300ms var(--ease-drawer),
				height 300ms var(--ease-drawer),
				visibility 0s 300ms;
		}

		.open {
			visibility: visible;
			transform: none;
			transition-delay: 0s;
		}

		.tall {
			height: calc(100dvh - var(--bar) - 56px);
		}

		.backdrop {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 39;
			background: var(--scrim);
		}

		.corner {
			position: absolute;
			top: 8px;
			inset-inline-end: 8px;
			z-index: 1;
			display: flex;
			flex-direction: column;
			align-items: flex-end;
			gap: 8px;
		}

		.views {
			inset-inline: 8px 60px;
		}

		.scope-host {
			flex: none;
			height: min(40dvh, 380px);
		}
	}

	/* A phone held sideways has no height to share. */
	@media (max-width: 900px) and (max-height: 500px) {
		.app {
			--sheet: calc(100dvh - var(--bar) - 49px);
		}

		.scope-host {
			height: 30dvh;
		}
	}

	/* The plot and what was decoded are one under the other: see `Scope.svelte`. */
	@media (max-width: 700px) {
		.scope-host:has(:global(.scope.decoding)) {
			height: min(420px, 50dvh);
		}
	}
</style>
