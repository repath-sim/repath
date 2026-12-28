/**
 * What the serial plotter draws: the numbers a sketch prints, a sample to a line.
 *
 * The lines are read as the Arduino IDE's Serial Plotter reads them
 * (arduino-serial-plotter-webapp, `msgAggregatorWorker.ts`): values apart by
 * commas, spaces or tabs, named `label:value` when the line has a colon and by
 * their place when it has none. The IDE draws up to eight of them.
 */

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
	/** The number of the first sample shown, counted from the oldest still held. */
	first: number;
	samples: number;
	series: PlotSeries[];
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
 * The samples in what a serial port has sent. `cut` says the start of the text
 * was let go, so that its first line may be half a line. The last line counts
 * once its newline has come.
 */
export function readPlot(text: string, cut: boolean): Plot {
	const lines = text.split(/\r?\n/);
	lines.pop();
	if (cut) lines.shift();
	// Text that is not a number, as a greeting at the start, is no sample.
	const samples = lines.map(readLine).filter((line) => line.length > 0);
	const first = Math.max(samples.length - PLOT_POINTS, 0);
	const shown = samples.slice(first);
	const series: PlotSeries[] = [];
	const byName = new Map<string, PlotSeries>();
	shown.forEach((sample, at) => {
		for (const [name, value] of sample) {
			let of = byName.get(name);
			if (!of) {
				if (series.length === PLOT_SERIES) continue;
				of = { name, values: new Array<number>(shown.length).fill(NaN) };
				byName.set(name, of);
				series.push(of);
			}
			of.values[at] = value;
		}
	});
	return { first, samples: shown.length, series };
}
