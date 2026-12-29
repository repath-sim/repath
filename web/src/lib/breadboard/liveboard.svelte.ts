/**
 * The run on a board at the playhead: what `LiveBoard` holds, read from the
 * app once a frame.
 *
 * Both views of the board show the same run, the flat one with `drawVoltages` and `drawLive`
 * and the 3D one with its pieces. They take it from here, so the two cannot
 * come to differ in what is lit.
 */

import { untrack } from 'svelte';
import { MASTER_KINDS, busRequest, sendsAt } from '../schematic/adapter';
import { isActuatedAt, isClosedAt, isHighAt } from '../schematic/contacts';
import { advance } from '../schematic/animate';
import { prepareFlow } from '../schematic/flow';
import { closedByHand } from '../schematic/hands';
import { burnoutsById } from '../schematic/led';
import { logicFamily } from '../schematic/logic';
import { CONTACTS, SINGLE_CONTACTS } from '../schematic/model';
import { createFlowPlayer, operatedAt } from '../schematic/player';
import { app } from '../state.svelte';
import type { LiveBoard } from './draw';
import { boardPaths } from './flow';
import { layTable } from './table';

/** How long the light of a bus master stays on for a transfer that is over sooner, in seconds of the person who looks. */
const SEEN = 0.12;

export class BoardRun {
	/** The dots' clock, as the schematic has one. */
	private readonly player = createFlowPlayer();
	/** Planned once per run, as on the schematic; the samples are read per frame. */
	private readonly plan = $derived.by(() => {
		void app.acquiring;
		const board = app.compiledBreadboard;
		const family = logicFamily(app.logicFamily);
		// Not tracked: a run is read as it grows, and a plan is not made again for each sample.
		return untrack(() => {
			const run = app.result;
			const breadboard = app.breadboard;
			if (!run || !board || !breadboard) return null;
			const { connectivity, names, portFlow } = board.compiled;
			const paths = boardPaths(layTable(app.schematic, breadboard), app.schematic, breadboard, board.compiled, run.elementNames);
			const context = prepareFlow(board.lowered.schematic, connectivity, names, run, family, portFlow);
			// The dots go along the board's own jumpers and legs, not along a drawing's wires.
			return { paths, context: { ...context, runs: paths.runs } };
		});
	});
	private readonly burnouts = $derived(burnoutsById(app.burnouts));
	/** The floating nets for one set of closed contacts, kept until either changes. */
	private floating: { compiled: unknown; closed: string; loose: ReadonlySet<string>; nets: Set<number> } | null = null;

	/** Forget where the playhead was: the next sample starts a run afresh. */
	reset(): void {
		this.player.restart();
	}

	/** The run at the playhead, or null with none to show. */
	sample(): LiveBoard | null {
		const plan = this.plan;
		const run = app.result;
		const board = app.compiledBreadboard;
		if (!plan || !run || !board || app.analysis !== 'transient') return null;
		const { context, paths } = plan;
		const time = app.playbackTime;
		const hands = app.handsAt(time);
		const { flow: sampled, wall, multiple } = this.player.frame(context, run, {
			time,
			window: app.stopTime,
			rate: app.playbackRate,
			speed: typeof app.playbackSpeed === 'number' ? app.playbackSpeed : 1,
			operated: operatedAt(app.schematic.instances, time, (id) => app.operationsOf(id), hands),
			playing: app.playing,
			clock: performance.now() / 1000,
			burnouts: this.burnouts,
			quiet: !app.showLight
		});
		const { animation } = this.player;
		const scale = animation.scale ?? context.currentScale;
		if (app.showCurrent && wall !== 0) advance(animation, sampled, scale, wall, multiple, paths.runs);
		const closed = new Set(closedByHand(hands));
		const pressed = new Set<string>();
		for (const instance of app.schematic.instances) {
			const flips = app.operationsOf(instance.id);
			if (SINGLE_CONTACTS.has(instance.kind) && isClosedAt(instance, time, flips)) closed.add(instance.id);
			const over = instance.kind === 'toggle' ? isHighAt(instance, time, flips) : CONTACTS.has(instance.kind) && isActuatedAt(instance, time, flips);
			if (over) pressed.add(instance.id);
		}
		const sending = new Set<string>();
		for (const { id, name, kind, params } of app.schematic.instances) {
			if (MASTER_KINDS.has(kind) && sendsAt(app.busLogs[name], busRequest(kind, params).request.clock, time, SEEN * app.playbackRate)) sending.add(id);
		}
		const key = [...closed].sort().join(',');
		const loose = app.loosePins;
		if (this.floating?.compiled !== board.compiled || this.floating.closed !== key || this.floating.loose !== loose) {
			this.floating = { compiled: board.compiled, closed: key, loose, nets: board.compiled.floatingAt(closed, loose) };
		}
		return {
			current: app.showCurrent ? { paths, animation, frame: sampled, scale } : null,
			netVoltage: sampled.netVoltage,
			voltageRange: context.voltageRange,
			floating: new Set([...this.floating.nets, ...sampled.netUndriven]),
			instanceCurrent: sampled.instanceCurrent,
			segmentCurrent: sampled.segmentCurrent,
			burnouts: this.burnouts,
			time,
			displays: app.lcdHistory,
			matrices: app.matrixHistory,
			oleds: app.oledHistory,
			pixels: app.pixelHistory,
			servos: app.servoHistory,
			buzzers: app.buzzerTracks,
			meters: app.meterReadings,
			pressed,
			sending,
			hands,
			showVoltage: app.showVoltage,
			showLight: app.showLight
		};
	}
}
