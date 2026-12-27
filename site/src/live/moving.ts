/** What a run looks like at an instant: the state the app's live layer is drawn from, kept between frames. */

import type { Vec2 } from '$lib/canvas/geometry';
import type { Theme } from '$lib/schematic/draw';
import { tick, type DynamicView } from '$lib/schematic/dynamic';
import type { TransientRun } from '$lib/engine';
import { prepareFlow, type FlowContext } from '$lib/schematic/flow';
import type { Schematic } from '$lib/schematic/model';
import type { compileSchematic } from '$lib/schematic/netlist';
import { createFlowPlayer, operatedAt } from '$lib/schematic/player';

export interface Subject {
	schematic: Schematic;
	compiled: ReturnType<typeof compileSchematic>;
	junctions: readonly Vec2[];
	running: boolean;
	/** When a part was operated, for one that can be. */
	operationsOf?: (id: string) => readonly number[];
}

export class Moving {
	private flow: FlowContext | null = null;
	private planned: unknown = null;
	private last = 0;
	private readonly player = createFlowPlayer();
	/** Whether the current is drawn moving. */
	dots = true;

	/**
	 * `span` is how much of the run the dots' speed and the wires' colours are
	 * measured against, and `slowed` how many of the reader's seconds one of the
	 * run's takes.
	 */
	constructor(
		private readonly theme: Theme,
		private readonly span: number,
		private readonly slowed: number
	) {}

	/** Laid out again: the dots are somewhere else. */
	replan(): void {
		this.planned = null;
	}

	at(subject: Subject, result: TransientRun, now: number): DynamicView {
		const { schematic, compiled, junctions, running } = subject;
		if (this.planned !== compiled.connectivity || !this.flow) {
			this.planned = compiled.connectivity;
			const { connectivity, names, portFlow, netlist } = compiled;
			this.flow = prepareFlow(schematic, connectivity, names, result, undefined, portFlow, netlist);
			this.player.rest();
			this.player.restart();
		} else if (now < this.last) {
			// A run started over: nothing has moved, rather than all of it backwards.
			this.player.restart();
		}
		this.last = now;
		// The dots go by the reader's clock, as in the app.
		const { flow: frame, wall, multiple } = this.player.frame(this.flow, result, {
			time: now,
			window: this.span,
			rate: 1 / this.slowed,
			speed: 1,
			operated: operatedAt(schematic.instances, now, subject.operationsOf ?? (() => [])),
			playing: running,
			clock: now * this.slowed,
			// Nothing on the page burns.
			burnouts: NONE,
			quiet: true
		});
		const view: DynamicView = {
			schematic,
			frame,
			context: this.flow,
			animation: this.player.animation,
			netOfPoint: compiled.connectivity.netOfPoint,
			junctions,
			showVoltage: true,
			showCurrent: this.dots,
			showLight: true,
			showValues: false,
			running,
			time: now,
			stopTime: this.span,
			burnouts: NONE,
			displays: NONE,
			buzzers: NONE,
			servos: NONE,
			ink: this.theme.symbol,
			floating: NO_NETS,
			selection: NOTHING,
			selectionColour: this.theme.selection
		};
		tick(view, wall, multiple);
		return view;
	}
}

export const NOTHING: ReadonlySet<string> = new Set();
export const NO_COLOURS: ReadonlyMap<number, string> = new Map();
const NO_NETS: ReadonlySet<number> = new Set();
const NONE: ReadonlyMap<string, never> = new Map<string, never>();
