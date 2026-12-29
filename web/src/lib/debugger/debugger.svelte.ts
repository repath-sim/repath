// The debugger: breakpoints and steps on one side, a stopped chip on the other.
// Loaded the first time somebody opens it. It works on a compiled sketch by its
// lines, and on a .hex alone by its instructions. See docs/design/debugger.md.

import type { Acquisition, DebugListener } from '../acquire';
import { later } from '../i18n';
import { Bare } from './bare';
import type { Model } from './chips';
import { app } from '../state.svelte';
import { ExpressionError, namesIn, parse } from './expression';
import { layout, type Layout, type Usage, usage } from './memory';
import { type Copy, type Frame, Program, type StepKind, type Target } from './program';
import type { Snapshot } from './unwind';
import { type Variable, Values } from './values';
import { holds, look, type Names, simple, target } from './watch';

/** A sketch as compiled, with what the compiler said about the program. */
export interface Compiled {
	sketch: string;
	firmware: string;
	elf: Uint8Array;
}

/** A chip at rest, as the panel shows it. */
export interface View {
	time: number;
	snapshot: Snapshot;
	/** Whether this is the chip that was stopped, and not one that was going along. */
	stopped: boolean;
	/** Innermost first. Empty while the chip is in the Arduino core between two passes of loop(). */
	frames: Frame[];
	globals: Variable[];
	/** The line whose instruction changed a watched value, when that is why it stopped; else 0. */
	changedOn: number;
}

/** When a breakpoint stops: while `condition` is true, from the `from`-th time on. */
export interface Option {
	condition: string;
	from: number;
}

export interface Watch {
	text: string;
	/** Whether a change of it stops the run. */
	stop: boolean;
}

/** A watch as it is now: its value, or why it has none. */
export type Watching = Watch & ({ variable: Variable } | { said: string });

export interface Chip {
	id: string;
	compiled: Compiled;
	/** A compiled sketch, or the instructions of a .hex that came without one. */
	program: Program | Bare;
	values: Pick<Values, 'globals' | 'locals'>;
	/** The lines to stop at, each with code of its own. */
	breakpoints: number[];
	/** Where the RAM's statics and the heap's pointer are; a .hex does not say. */
	layout: Layout | null;
	/** By line, for those of them that do not stop every time. */
	options: ReadonlyMap<number, Option>;
	watches: readonly Watch[];
}

/** What a .hex has of a sketch's variables. */
const NO_VALUES: Chip['values'] = { globals: () => [], locals: () => [] };

/** How long a pause waits for the chip to run an instruction: one that has failed, or sleeps, does not. */
const PATIENCE = 250;
/** The stops gone through after which each costs enough to be told of: a second or so of them. */
const SLOW_AFTER = 1000;

class Debugger implements DebugListener {
	chips = $state.raw<ReadonlyMap<string, Chip>>(new Map());
	/** The chips whose panel shows the debugger and not the editor. */
	open = $state.raw<ReadonlySet<string>>(new Set());
	/** Counted at every rest and every start, for `view` to be worked out again. */
	private turn = $state(0);
	/** The chip the run was stopped for, and the function it was stopped in. */
	private at: { id: string; copy: Copy | null } | null = null;
	/** The step under way. */
	private step: { id: string; targets: Target[]; interrupts: boolean } | null = null;
	/** The times each breakpoint has been come to with its condition true, in this run. */
	private counts = new Map<string, number>();
	/** A condition that could not be worked out, which the run stopped to say. */
	failed = $state.raw<{ id: string; line: number; said: string } | null>(null);
	/** A line gone through so often, to check its condition or count, that the run is slow for it. */
	slow = $state.raw<{ id: string; line: number } | null>(null);
	private gone = 0;
	/** The checks the engine has been given, by chip and by the word each is at. */
	private taught = new Map<string, Map<number, number[]>>();
	private run: Acquisition | null = app.acquiring;
	/** Set while a step starts the run: it has somewhere to go. */
	private stepping = false;
	private waiting: ReturnType<typeof setTimeout> | undefined;

	/** Opens the debugger on a chip's sketch. Throws when the program cannot be read. */
	show(id: string, compiled: Compiled): void {
		const had = this.chips.get(id);
		// Stops set by address say nothing of the lines of a sketch.
		const known = had?.program instanceof Bare ? undefined : had;
		if (had?.compiled !== compiled) {
			const program = new Program(compiled.elf, compiled.sketch);
			const before = known ? follow(known.compiled.sketch, compiled.sketch, known.breakpoints) : [];
			const breakpoints = [...new Set(before.map((line) => program.breakable(line)).filter((line) => line > 0))];
			const options = new Map(
				[...(known?.options ?? [])].flatMap(([line, option]) => {
					const [now] = follow(known!.compiled.sketch, compiled.sketch, [line]);
					const on = now ? program.breakable(now) : 0;
					return on ? [[on, option] as const] : [];
				})
			);
			const chip = {
				id,
				compiled,
				program,
				values: new Values(program),
				layout: layout(compiled.elf, program.unwinder.ram),
				breakpoints,
				options,
				watches: known?.watches ?? []
			};
			this.chips = new Map([...this.chips, [id, chip]]);
			if (this.at?.id === id) this.at = null;
			if (this.run) this.arm(this.run, chip);
			this.turn++;
		}
		this.open = new Set([...this.open, id]);
	}

	/** Opens the debugger on a chip's program without its source. */
	showBare(id: string, model: Model, firmware: string): void {
		const had = this.chips.get(id);
		const known = had?.program instanceof Bare && had.program.model === model ? had : undefined;
		if (!known || !sameHex(known.compiled.firmware, firmware)) {
			const program = new Bare(model, firmware);
			// A stop stays at its address while an instruction still begins there.
			const breakpoints = (known?.breakpoints ?? []).filter((line) => program.breakable(line));
			const chip: Chip = {
				id,
				compiled: { sketch: '', firmware, elf: new Uint8Array() },
				program,
				values: NO_VALUES,
				layout: null,
				breakpoints,
				options: new Map(),
				watches: []
			};
			this.chips = new Map([...this.chips, [id, chip]]);
			if (this.at?.id === id) this.at = null;
			if (this.run) this.arm(this.run, chip);
			this.turn++;
		}
		this.open = new Set([...this.open, id]);
	}

	/** A chip's program, if it is debugged without source. */
	bare(id: string): Bare | null {
		const program = this.chips.get(id)?.program;
		return program instanceof Bare ? program : null;
	}

	/** The chip a program being debugged is for. */
	model(id: string): Model {
		return this.bare(id)?.model ?? (this.mega(id) ? 'atmega2560' : 'atmega328p');
	}

	/** Goes on until the chip comes to the instruction on `line`. */
	runTo(id: string, line: number): void {
		const chip = this.chips.get(id);
		const name = chip && this.nameOf(chip);
		if (!chip || !name || !this.run) return;
		this.send(name, id, chip.program.stopsOn(line).map((s) => ({ address: s.address, floor: 0, copy: null })), true);
	}

	hide(id: string): void {
		this.open = new Set([...this.open].filter((other) => other !== id));
	}

	/** The name of a chip on the sheet that runs the program debugged, or null. */
	private nameOf(chip: Chip): string | null {
		if (app.depth > 0) return null;
		const instance = app.schematic.instances.find((i) => i.id === chip.id);
		return instance && sameHex(String(instance.params.firmware ?? ''), chip.compiled.firmware) ? instance.name : null;
	}

	/**
	 * Sets a breakpoint on `line` or takes it away. Answers with the line it is on: the
	 * next one with code, or 0 when there is none to stop at.
	 */
	toggle(id: string, line: number): number {
		const chip = this.chips.get(id);
		const on = chip?.program.breakable(line) ?? 0;
		if (!chip || !on) return 0;
		const has = chip.breakpoints.includes(on);
		// Asked for on a line without code, one that is there already stays.
		if (has && on !== line) return on;
		this.setBreakpoints(chip, has ? chip.breakpoints.filter((l) => l !== on) : [...chip.breakpoints, on]);
		return on;
	}

	clear(id: string): void {
		const chip = this.chips.get(id);
		if (chip) this.setBreakpoints(chip, []);
	}

	private setBreakpoints(chip: Chip, breakpoints: number[]): void {
		this.slow = null;
		this.gone = 0;
		const options = new Map([...chip.options].filter(([line]) => breakpoints.includes(line)));
		this.change({ ...chip, breakpoints: breakpoints.sort((a, b) => a - b), options });
	}

	private change(chip: Chip): void {
		this.chips = new Map([...this.chips, [chip.id, chip]]);
		if (this.run) this.arm(this.run, chip);
	}

	setOption(id: string, line: number, option: Option): void {
		const chip = this.chips.get(id);
		if (!chip?.breakpoints.includes(line)) return;
		const options = new Map(chip.options);
		if (option.condition.trim() || option.from > 1) options.set(line, option);
		else options.delete(line);
		this.counts.delete(`${id}:${line}`);
		if (this.failed?.id === id && this.failed.line === line) this.failed = null;
		this.forget(id);
		this.slow = null;
		this.gone = 0;
		this.chips = new Map([...this.chips, [id, { ...chip, options }]]);
	}

	/** The times a breakpoint has been come to in this run, with its condition true. */
	hits(id: string, line: number): number {
		void this.turn;
		return this.counts.get(`${id}:${line}`) ?? 0;
	}

	watch(id: string, text: string): void {
		const chip = this.chips.get(id);
		if (chip && text.trim() && !chip.watches.some((w) => w.text === text.trim())) {
			this.change({ ...chip, watches: [...chip.watches, { text: text.trim(), stop: false }] });
		}
	}

	unwatch(id: string, text: string): void {
		const chip = this.chips.get(id);
		if (chip) this.change({ ...chip, watches: chip.watches.filter((w) => w.text !== text) });
	}

	/** Sets whether a change of a watch stops the run. Answers why it cannot, or null. */
	stopOn(id: string, text: string, stop: boolean): string | null {
		const chip = this.chips.get(id);
		if (!chip) return null;
		try {
			if (stop) target(text, this.atStart(chip));
		} catch (cause) {
			return said(cause);
		}
		this.change({ ...chip, watches: chip.watches.map((w) => (w.text === text ? { ...w, stop } : w)) });
		return null;
	}

	/** The names of a chip as they are before it has run: where things are, not what they hold. */
	private atStart(chip: Chip): Names {
		const mega = isMega(chip);
		const data = new Uint8Array(mega ? 0x2200 : 0x900);
		const snapshot = { time: 0, pc: 0, sp: data.length - 1, sreg: 0, data, stopped: false };
		return { mega, data, locals: [], globals: chip.values.globals(snapshot, []) };
	}

	private arm(run: Acquisition, chip: Chip): void {
		const name = this.nameOf(chip);
		if (!name) return;
		const stops = chip.breakpoints.flatMap((line) => chip.program.stopsOn(line));
		run.setBreakpoints(name, Uint32Array.from(new Set(stops.map((stop) => stop.address / 2))));
		this.taught.delete(chip.id);
		const names = chip.watches.some((w) => w.stop) ? this.atStart(chip) : null;
		const watched = chip.watches.flatMap((w) => {
			if (!w.stop) return [];
			try {
				return target(w.text, names!);
			} catch {
				// One the program compiled now no longer has: it is said beside it.
				return [];
			}
		});
		run.setWatches(name, Uint32Array.from(watched.flatMap((w) => [w.address, w.mask])));
	}

	// -- What the runs say ---------------------------------------------------

	begin(run: Acquisition): void {
		this.run = run;
		this.at = this.step = this.failed = this.slow = null;
		this.counts.clear();
		this.gone = 0;
		for (const chip of this.chips.values()) this.arm(run, chip);
		this.turn++;
	}

	/**
	 * A stop of the engine's that is not one to stay at: a breakpoint whose condition is
	 * false, or whose count is not reached. The step the engine gave up is sent again.
	 */
	passes(): boolean {
		const run = this.run;
		if (!run) return false;
		for (const chip of this.chips.values()) {
			const name = this.nameOf(chip);
			const snapshot = name && chip.options.size ? run.mcuSnapshot(name) : null;
			if (!snapshot?.stopped) continue;
			// A watched value has changed: that stops whatever line it is on.
			if (snapshot.changed_by != null) return false;
			const pc = snapshot.pc * 2;
			if (this.step?.id === chip.id && this.step.targets.some((t) => t.address === pc && snapshot.sp >= t.floor)) return false;
			const lines = chip.breakpoints.filter((line) => chip.program.stopsOn(line).some((s) => s.address === pc));
			// With two lines at one place, one condition alone could not speak for both.
			if (!lines.length || lines.map((line) => this.wants(chip, line, snapshot, lines.length === 1)).some(Boolean)) return false;
			const step = this.step && this.chips.get(this.step.id);
			const stepping = step && this.nameOf(step);
			if (stepping) run.setStep(stepping, targetWords(this.step!.targets), this.step!.interrupts);
			// Said once, and only of a line that has been gone through many times over.
			if (++this.gone === SLOW_AFTER) this.slow = { id: chip.id, line: lines[0] };
			return true;
		}
		return false;
	}

	/** Whether a breakpoint come to is one to stop at, counting it. */
	private wants(chip: Chip, line: number, snapshot: Snapshot, alone: boolean): boolean {
		const option = chip.options.get(line);
		if (!option) return true;
		if (option.condition.trim()) {
			const stops = chip.program.stopsOn(line).filter((s) => s.address === snapshot.pc * 2);
			const frames = chip.program.stack(snapshot, chip.program.shown(snapshot.pc * 2, stops.map((s) => s.copy)));
			try {
				const used = namesIn(parse(option.condition));
				const names = this.names(chip, snapshot, frames, frames[0], used);
				if (!holds(option.condition, names)) {
					if (alone) this.teach(chip, snapshot.pc, option.condition, names);
					return false;
				}
			} catch (cause) {
				this.failed = { id: chip.id, line, said: said(cause) };
				return true;
			}
		}
		const key = `${chip.id}:${line}`;
		const count = (this.counts.get(key) ?? 0) + 1;
		this.counts.set(key, count);
		return count >= option.from;
	}

	/** Hands a condition to the engine where it can look at it itself, to stop only when true. */
	private teach(chip: Chip, word: number, condition: string, names: Names): void {
		const made = simple(condition, names);
		const name = this.nameOf(chip);
		if (!made || !name) return;
		const checks = this.taught.get(chip.id) ?? new Map<number, number[]>();
		this.taught.set(chip.id, checks.set(word, [word, ...made]));
		this.run!.setChecks(name, Float64Array.from([...checks.values()].flat()));
	}

	/** Takes back a chip's checks, for conditions that have changed. */
	private forget(id: string): void {
		const chip = this.chips.get(id);
		const name = chip && this.nameOf(chip);
		if (this.taught.delete(id) && name) this.run?.setChecks(name, new Float64Array());
	}

	private names(chip: Chip, snapshot: Snapshot, frames: Frame[], frame: Frame | undefined, only?: ReadonlySet<string>): Names {
		return {
			mega: isMega(chip),
			data: snapshot.data,
			locals: frame ? chip.values.locals(snapshot, frames, frame, only) : [],
			globals: chip.values.globals(snapshot, frames, only)
		};
	}

	/** The watches of a chip at rest, as seen from one of its frames. */
	watching(id: string, view: View | null, frame: Frame | undefined): Watching[] {
		const chip = this.chips.get(id);
		if (!chip) return [];
		if (!view) return chip.watches.map((w) => ({ ...w, said: later('No value yet.') }));
		const names = this.names(chip, view.snapshot, view.frames, frame);
		return chip.watches.map((w) => {
			try {
				return { ...w, variable: look(w.text, names) };
			} catch (cause) {
				return { ...w, said: said(cause) };
			}
		});
	}

	/** A line of a function called from the line it is stopped on can start at the same instruction. */
	stays(): boolean {
		if (this.stepping) return false;
		const chip = this.at && this.chips.get(this.at.id);
		const frames = chip ? (this.view(chip.id)?.frames ?? []) : [];
		const shown = frames[0]?.copy;
		if (chip && shown) {
			const stops = chip.breakpoints.flatMap((line) => chip.program.stopsOn(line));
			const deeper = stops.filter((s) => s.address === frames[0].activation.pc && inlinedIn(s.copy, shown));
			const next = chip.program.shown(frames[0].activation.pc, deeper.map((s) => s.copy));
			if (next) {
				this.at = { id: chip.id, copy: next };
				this.turn++;
				return true;
			}
		}
		this.leave();
		return false;
	}

	private leave(): void {
		this.at = null;
		this.turn++;
	}

	rest(): void {
		clearTimeout(this.waiting);
		const run = this.run;
		if (!run) return;
		const step = this.step;
		this.step = null;
		if (run.halted) {
			for (const chip of this.chips.values()) {
				const name = this.nameOf(chip);
				const snapshot = name ? run.mcuSnapshot(name) : null;
				if (!snapshot?.stopped) continue;
				const pc = snapshot.pc * 2;
				const stops = chip.breakpoints.flatMap((line) => chip.program.stopsOn(line)).filter((s) => s.address === pc);
				const ends = step?.id === chip.id ? step.targets.filter((t) => t.address === pc) : [];
				this.at = { id: chip.id, copy: chip.program.shown(pc, [...stops, ...ends].map((s) => s.copy)) };
				this.reveal(chip.id);
				break;
			}
		} else if (step) {
			// Stopped by hand on the way.
			const chip = this.chips.get(step.id);
			const name = chip && this.nameOf(chip);
			if (name) run.setStep(name, null);
		}
		this.turn++;
	}

	end(): void {
		clearTimeout(this.waiting);
		this.run = this.at = this.step = null;
		this.turn++;
	}

	/** Puts the chip that stopped in front of whoever is looking. */
	private reveal(id: string): void {
		this.open = new Set([...this.open, id]);
		if (app.selection.length !== 1 || app.selection[0] !== id) app.selection = [id];
		this.stops++;
	}

	/** Counted at every stop, for the page to bring the panel out where it is put away. */
	stops = $state(0);

	// -- What the panel asks -------------------------------------------------

	/** The chip where the run is at rest, or null while it goes and before it starts. */
	view(id: string): View | null {
		void this.turn;
		const chip = this.chips.get(id);
		if (!chip || !this.run || app.playing) return null;
		const name = this.nameOf(chip);
		const snapshot = name ? this.run.mcuSnapshot(name) : null;
		if (!snapshot) return null;
		const stopped = this.at?.id === id;
		const frames = chip.program.stack(snapshot, stopped ? this.at!.copy : null);
		const by = stopped && snapshot.changed_by != null ? chip.program.lineOf(snapshot.changed_by * 2) : 0;
		return { time: snapshot.time, snapshot, stopped, frames, globals: chip.values.globals(snapshot, frames), changedOn: by };
	}

	/** How the program of a chip at rest is using its RAM. */
	memory(id: string, view: View): Usage | null {
		const chip = this.chips.get(id);
		return chip?.layout ? usage(view.snapshot, chip.layout, chip.program.unwinder.ram) : null;
	}

	/** What the chip's EEPROM holds where the run is at rest. */
	eeprom(id: string): Uint8Array | null {
		void this.turn;
		const chip = this.chips.get(id);
		const name = chip && this.nameOf(chip);
		return name && this.run ? this.run.mcuEeprom(name) : null;
	}

	/** Whether a chip's program is for an ATmega2560. */
	mega(id: string): boolean {
		const chip = this.chips.get(id);
		return !!chip && isMega(chip);
	}

	/** The line of the program the run is stopped at, for a word on it outside the panel. */
	get line(): number {
		void this.turn;
		return (this.at && this.view(this.at.id)?.frames.find((f) => f.line)?.line) || 0;
	}

	/** Goes on to the end of a step from where the chip is. */
	go(id: string, kind: StepKind): void {
		const chip = this.chips.get(id);
		const name = chip && this.nameOf(chip);
		const view = this.view(id);
		if (!chip || !name || !view || !this.run) return;
		const next = chip.program.step(kind, view.snapshot, view.frames);
		if (!Array.isArray(next)) {
			this.at = { id, copy: next };
			this.turn++;
			return;
		}
		this.send(name, id, next, false);
	}

	/** Stops the run at the chip's next instruction. */
	pause(id: string): void {
		const chip = this.chips.get(id);
		const name = chip && this.nameOf(chip);
		if (!chip || !name || !this.run || !app.playing) return;
		this.send(name, id, chip.program.anywhere(), true);
		clearTimeout(this.waiting);
		this.waiting = setTimeout(() => app.playing && app.stop(), PATIENCE);
	}

	private send(name: string, id: string, targets: Target[], interrupts: boolean): void {
		this.step = { id, targets, interrupts };
		this.run!.setStep(name, targetWords(targets), interrupts);
		if (app.playing) return;
		this.leave();
		this.stepping = true;
		app.togglePlay();
		this.stepping = false;
	}
}

const targetWords = (targets: Target[]) => Uint32Array.from(targets.flatMap((t) => [t.address / 2, t.floor]));

/** An ATmega2560 has its RAM from 0x200, after more registers. */
const isMega = (chip: Chip) => chip.program.unwinder.ram === 0x200;

const said = (cause: unknown): string => {
	if (cause instanceof ExpressionError) return cause.said;
	throw cause;
};

/** HEX text as it compares: objcopy ends lines with CRLF, a pasted copy may not. */
export const sameHex = (one: string, other: string) =>
	one === other || one.replace(/\r\n?/g, '\n').trim() === other.replace(/\r\n?/g, '\n').trim();

const inlinedIn = (copy: Copy, outer: Copy): boolean =>
	copy.parent !== null && (copy.parent === outer || inlinedIn(copy.parent, outer));

/** Where lines of a text are once it has been edited: those before and after the change are the same. */
function follow(before: string, after: string, lines: number[]): number[] {
	const [old, now] = [before.split('\n'), after.split('\n')];
	let head = 0;
	while (head < old.length && head < now.length && old[head] === now[head]) head++;
	let tail = 0;
	while (tail < Math.min(old.length, now.length) - head && old.at(-1 - tail) === now.at(-1 - tail)) tail++;
	return lines.flatMap((line) => {
		if (line <= head) return [line];
		if (line > old.length - tail) return [line + now.length - old.length];
		// In the part that changed: kept if the line is still there as it was.
		const again = now.indexOf(old[line - 1], head);
		return old[line - 1].trim() && again >= 0 && again < now.length - tail ? [again + 1] : [];
	});
}

export const sketches = new Debugger();
app.debugger = sketches;
