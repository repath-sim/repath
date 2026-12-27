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
	noMark,
	shortestLevel,
	type Mark,
	type Row
} from './decode';
import { ROLES, type DecodeSettings, type Role } from './settings';
import { completeLines } from './span';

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
	/** Of a UART with no rate set: its shortest level so far, and how far that has been looked. */
	private shortest = Infinity;
	private measured: Partial<Record<Role, number>> = {};

	constructor(private readonly settings: DecodeSettings) {}

	private reset() {
		this.rows = [];
		this.marks = [];
		this.end = -1;
		this.from = 0;
		this.moving = false;
		this.shortest = Infinity;
		this.measured = {};
		this.baud = undefined;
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
		return { row, mark, lines: read.lines };
	}

	private i2c(run: Run, capture: Edges | null, nets: Array<{ role: Role; net: number }>) {
		if (nets.length < 2) return;
		const { row, mark, lines } = this.next(0, 'I²C', run, capture, nets, true);
		this.moving ||= lines.scl!.events.length > 0;
		decodeI2c(lines.scl!, lines.sda!, row.frames, mark);
	}

	private spi(run: Run, capture: Edges | null, nets: Array<{ role: Role; net: number }>) {
		if (!nets.some((n) => n.role === 'sck') || !nets.some((n) => n.role === 'mosi' || n.role === 'miso')) return;
		const { row, mark, lines } = this.next(0, 'SPI', run, capture, nets);
		decodeSpi({ sck: lines.sck!, mosi: lines.mosi, miso: lines.miso, cs: lines.cs }, this.settings, row.frames, mark);
	}

	private uart(run: Run, capture: Edges | null, nets: Array<{ role: Role; net: number }>, to: number) {
		if (nets.length === 0) return;
		if (this.settings.baud === 0) {
			for (const { role, net } of nets) {
				// From the edge before the last one looked at: the level across the seam counts.
				const { lines } = completeLines(run, capture, [{ role, net }], false, this.measured[role]);
				const { events } = lines[role]!;
				this.shortest = Math.min(this.shortest, shortestLevel(events));
				this.measured[role] = events.at(-2)?.time ?? this.measured[role];
			}
		}
		const baud = this.settings.baud || baudOf(this.shortest) || 9600;
		// Another rate reads everything another way.
		if (baud !== this.baud) {
			this.rows = [];
			this.marks = [];
			this.baud = baud;
		}
		nets.forEach(({ role, net }, index) => {
			const read = this.next(index, role === 'tx' ? 'TX' : 'RX', run, capture, [{ role, net }]);
			decodeUart(read.lines[role]!, this.settings, baud, { from: this.from, to }, read.row.frames, read.mark);
		});
	}
}
