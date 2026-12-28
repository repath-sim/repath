/**
 * What the serial plotter draws: the numbers a sketch prints, a sample to a line.
 *
 * The lines are read as the Arduino IDE's Serial Plotter reads them
 * (arduino-serial-plotter-webapp, `msgAggregatorWorker.ts`): values apart by
 * commas, spaces or tabs, named `label:value` when the line has a colon and by
 * their place when it has none. The IDE draws up to eight of them.
 */

import { SERIAL_KEPT } from './serial-log';

/** As many signals as the IDE's plotter draws. */
export const PLOT_SERIES = 8;
/** Samples on the screen, as the plotter of the Arduino IDE 1.8 keeps (`BUFFER_CAPACITY`). */
export const PLOT_POINTS = 500;

export interface PlotSeries {
	name: string;
	/** One to each sample on the screen; NaN where a line did not have it. */
	values: number[];
}

export interface Plot {
	/** The number of the first and of the last sample shown, counted from the start of the run. */
	first: number;
	last: number;
	samples: number;
	series: PlotSeries[];
}

interface Sample {
	number: number;
	values: Array<[string, number]>;
}

/** One line as its names and numbers; none where it has no number in it. */
function readLine(line: string): Array<[string, number]> {
	const tokens = line.split(/[, \t]+/);
	const out: Array<[string, number]> = [];
	if (line.indexOf(':') > 0) {
		for (const token of tokens) {
			const [name, value] = token.split(':').map((part) => part.trim());
			const number = value ? Number.parseFloat(value) : NaN;
			if (name && Number.isFinite(number)) out.push([name, number]);
		}
		return out;
	}
	tokens.filter((token) => token !== '').forEach((token, place) => {
		const number = Number.parseFloat(token);
		if (Number.isFinite(number)) out.push([`value ${place + 1}`, number]);
	});
	return out;
}

/**
 * The samples of one serial port, kept apart from the monitor's text: the monitor
 * holds its last characters, and the plotter the last samples.
 */
export class SerialPlotter {
	private held: Sample[] = [];
	/** The lines taken so far of all the port has sent. */
	private taken = 0;
	/** The number of the next sample. */
	private next = 0;

	/**
	 * Take what has come since the last time: `text` is what the monitor holds, and
	 * `lines` how many lines the port has sent since the run began. Only the new
	 * lines are read, from the end; the first time, all the monitor still holds.
	 */
	take(text: string, lines: number): Plot {
		// Fewer than before is another run.
		if (lines < this.taken) {
			this.held = [];
			this.taken = this.next = 0;
		}
		const fresh: string[] = [];
		// A line counts once its newline has come.
		for (let to = text.lastIndexOf('\n'); to >= 0 && fresh.length < lines - this.taken; ) {
			const from = to === 0 ? -1 : text.lastIndexOf('\n', to - 1);
			// The oldest line of a full monitor may be half a line.
			if (from < 0 && text.length >= SERIAL_KEPT) break;
			fresh.push(text.slice(from + 1, to));
			to = from;
		}
		// A line that came and went unread is taken for a sample, to keep count.
		this.next += lines - this.taken - fresh.length;
		for (let back = fresh.length - 1; back >= 0; back--) {
			const values = readLine(fresh[back]);
			// Text that is not a number, as a greeting at the start, is no sample.
			if (values.length) this.held.push({ number: this.next++, values });
		}
		this.taken = lines;
		if (this.held.length > PLOT_POINTS) this.held.splice(0, this.held.length - PLOT_POINTS);
		return this.plot();
	}

	private plot(): Plot {
		const samples = this.held.length;
		const series: PlotSeries[] = [];
		const byName = new Map<string, PlotSeries>();
		this.held.forEach(({ values }, at) => {
			for (const [name, value] of values) {
				let of = byName.get(name);
				if (!of) {
					if (series.length === PLOT_SERIES) continue;
					of = { name, values: new Array<number>(samples).fill(NaN) };
					byName.set(name, of);
					series.push(of);
				}
				of.values[at] = value;
			}
		});
		return { first: this.held[0]?.number ?? 0, last: this.held.at(-1)?.number ?? 0, samples, series };
	}
}
