/**
 * A bus read as a run comes in. Each look goes on from where the last one left
 * off, so it costs what is new, and can be taken for every picture of the plot.
 */

import type { Capture } from '$lib/capture';
import type { TransientRun } from '$lib/engine';
import {
	baudOf,
	decodeI2c,
	decodeSpi,
	decodeUart,
	levelLengths,
	noMark,
	noTiming,
	type Mark,
	type Row,
	type Timing
} from './decode';
import { decoderFor, DEVICES, isDevice, type Decoder, type DeviceProtocol } from './devices';
import { ROLES, type DecodeSettings, type Role } from './settings';
import { completeLines } from './span';

/** The level lengths a UART's rate is judged by: the newest. */
const TIMED = 1000;

type Run = Pick<TransientRun, 'time' | 'digital' | 'bursts' | 'netNames'>;
type Edges = Pick<Capture, 'completeSince' | 'drawnSince' | 'openingState'>;

export class Reader {
	/** What has been read: the frames of a row are added to in place. */
	rows: Row[] = [];
	/** Of a UART, the baud rate used. */
	baud: number | undefined;
	/** Where the lines are whole from; 0 where the whole run is there. */
	from = 0;
	/** Whether the lines have edges to read at all. */
	moving = false;

	private marks: Mark[] = [];
	private capture: Edges | null = null;
	private nets = '';
	private end = -1;
	/** Of a UART with no rate set: how long its levels lasted, how far each line is timed, and the rate they give. */
	private lengths: number[] = [];
	private timings: Partial<Record<Role, Timing>> = {};
	private found: number | null = null;
	/** Of a part's wire: its decoder, the frames it has finished, and the last edge it took. */
	private decoder: Decoder | null = null;
	private finished = 0;
	private taken = 0;

	constructor(private readonly settings: DecodeSettings) {}

	private reset() {
		this.rows = [];
		this.marks = [];
		this.end = -1;
		this.from = 0;
		this.moving = false;
		this.lengths = [];
		this.timings = {};
		this.found = null;
		this.baud = undefined;
		this.decoder = null;
		this.finished = 0;
		this.taken = 0;
	}

	/** Read what is new in `run`; `signal` names the net of a line. */
	read(run: Run, capture: Edges | null, signal: (role: Role) => string | undefined): this {
		const { protocol } = this.settings;
		if (!protocol) return this;
		const nets = (ROLES[protocol] as readonly Role[]).flatMap((role) => {
			const name = signal(role);
			const net = name ? run.netNames.indexOf(name) : -1;
			return net < 0 ? [] : [{ role, net }];
		});
		const to = run.time[run.time.length - 1] ?? 0;
		const key = nets.map((n) => `${n.role}${n.net}`).join();
		// Another run, or the same circuit begun again.
		if (capture !== this.capture || key !== this.nets || to < this.end) {
			this.reset();
			this.capture = capture;
			this.nets = key;
		}
		if (to === this.end) return this;
		this.end = to;
		this.from = 0;
		if (protocol === 'i2c') this.i2c(run, capture, nets);
		else if (protocol === 'spi') this.spi(run, capture, nets);
		else if (isDevice(protocol)) this.device(protocol, run, capture, nets, to);
		else this.uart(run, capture, nets, to);
		return this;
	}

	/**
	 * The lines of one row from where it got to, and the frames of it that the
	 * capture still has the edges of.
	 */
	private next(
		index: number,
		name: Row['name'],
		run: Run,
		capture: Edges | null,
		nets: ReadonlyArray<{ role: Role; net: number }>,
		drawn = false
	) {
		const row = (this.rows[index] ??= { name, frames: [] });
		let mark = (this.marks[index] ??= noMark());
		let read = completeLines(run, capture, nets, drawn, mark.at);
		this.from = Math.max(this.from, read.from);
		// Edges went missing before they were read: start again after them.
		if (read.from > mark.at && mark.at > -Infinity) {
			row.frames.length = 0;
			mark = this.marks[index] = noMark(read.from);
			read = completeLines(run, capture, nets, drawn, read.from);
		}
		row.frames.length = mark.count;
		let gone = 0;
		while (gone < row.frames.length && row.frames[gone].to < read.from) gone++;
		if (gone > 0) {
			row.frames.splice(0, gone);
			mark.count -= gone;
		}
		return { row, mark, lines: read.lines, from: read.from };
	}

	private i2c(run: Run, capture: Edges | null, nets: Array<{ role: Role; net: number }>) {
		if (nets.length < 2) return;
		const { row, mark, lines } = this.next(0, 'I²C', run, capture, nets, true);
		this.moving ||= lines.scl!.events.length > 0;
		decodeI2c(lines.scl!, lines.sda!, row.frames, mark);
	}

	private spi(run: Run, capture: Edges | null, nets: Array<{ role: Role; net: number }>) {
		if (!nets.some((n) => n.role === 'sck') || !nets.some((n) => n.role === 'mosi' || n.role === 'miso')) return;
		const { row, mark, lines, from } = this.next(0, 'SPI', run, capture, nets);
		// Older edges are gone and CS is low: the clocks that are left of that
		// transfer cannot be cut into bytes. A CS that is never high frames none.
		const select = nets.find((n) => n.role === 'cs')?.net;
		const lost =
			select !== undefined &&
			from > 0 &&
			mark.at <= from &&
			lines.cs!.opening === 'low' &&
			(capture?.openingState(select) === 'high' || run.digital[select].some(({ state }) => state !== 'low'));
		decodeSpi({ sck: lines.sck!, mosi: lines.mosi, miso: lines.miso, cs: lines.cs }, this.settings, row.frames, mark, lost);
	}

	/** A part's decoder keeps what it is in the middle of, and takes each edge once. */
	private device(protocol: DeviceProtocol, run: Run, capture: Edges | null, nets: Array<{ role: Role; net: number }>, to: number) {
		if (nets.length === 0) return;
		const { role, row: name } = DEVICES[protocol];
		const row = (this.rows[0] ??= { name, frames: [] });
		let read = completeLines(run, capture, nets, false, this.taken);
		// Edges went missing before they were read: start again after them.
		if (read.from > this.taken) {
			this.decoder = null;
			this.finished = 0;
			row.frames.length = 0;
		}
		this.from = read.from;
		const line = read.lines[role]!;
		if (!this.decoder) {
			this.decoder = decoderFor(protocol, this.settings, read.from > 0);
			this.decoder.opening(line.opening);
			this.taken = read.from;
		}
		// What was under way last time was not finished.
		row.frames.length = this.finished;
		this.decoder.feed(line.events, row.frames);
		this.taken = line.events.at(-1)?.time ?? this.taken;
		let gone = 0;
		while (gone < row.frames.length && row.frames[gone].to < read.from) gone++;
		if (gone > 0) row.frames.splice(0, gone);
		this.finished = row.frames.length;
		row.frames.push(...this.decoder.open(to));
	}

	private uart(run: Run, capture: Edges | null, nets: Array<{ role: Role; net: number }>, to: number) {
		if (nets.length === 0) return;
		if (this.settings.baud === 0) this.time(run, capture, nets);
		const baud = this.settings.baud || this.found || 9600;
		// Another rate reads everything another way.
		if (baud !== this.baud) {
			this.rows = [];
			this.marks = [];
			this.baud = baud;
		}
		nets.forEach(({ role, net }, index) => {
			const read = this.next(index, role === 'tx' ? 'TX' : 'RX', run, capture, [{ role, net }]);
			decodeUart(read.lines[role]!, this.settings, baud, { from: read.from, to }, read.row.frames, read.mark);
		});
	}

	/** Time what is new on the lines, and judge the rate again where something was. */
	private time(run: Run, capture: Edges | null, nets: Array<{ role: Role; net: number }>) {
		const before = this.lengths.length;
		for (const { role, net } of nets) {
			const timing = (this.timings[role] ??= noTiming());
			const { lines, from } = completeLines(run, capture, [{ role, net }], false, Math.max(0, timing.seen));
			// Edges were let go before they were timed: what was under way cannot be.
			if (from > timing.seen) Object.assign(timing, noTiming());
			levelLengths(lines[role]!, timing, this.lengths);
		}
		if (this.lengths.length === before) return;
		this.lengths.splice(0, this.lengths.length - TIMED);
		this.found = baudOf(this.lengths);
	}
}
