/** The outer edges of the samples of a sweep, at the instants of the nominal run. */

export class Spread {
	readonly low = new Map<string, Float64Array>();
	readonly high = new Map<string, Float64Array>();
	/** The signals with a band, in the order `read` takes their series. */
	readonly labels: readonly string[];
	/** Samples in the band. */
	count = 0;
	/** The sample being read, set apart until it is known to have run to its end. */
	private readonly drawn: Float64Array[];
	/** Its newest point: the next piece starts after it. */
	private readonly last: Float64Array;
	private until = 0;
	/** The first instant it has no value for yet. */
	private at = 0;

	constructor(
		readonly time: Float64Array,
		nominal: ReadonlyArray<readonly [string, ArrayLike<number>]>
	) {
		for (const [label, samples] of nominal) {
			this.low.set(label, Float64Array.from(samples));
			this.high.set(label, Float64Array.from(samples));
		}
		this.labels = [...this.low.keys()];
		this.drawn = this.labels.map(() => new Float64Array(time.length));
		this.last = new Float64Array(this.labels.length);
	}

	/** Begin a sample: what one that failed left behind is dropped. */
	begin(): void {
		this.at = 0;
		this.last.fill(NaN);
		for (const values of this.drawn) values.fill(NaN);
	}

	/**
	 * The next piece of the sample. Its instants are its own, so each of the
	 * nominal run's is read off the two points around it, which may be in two pieces.
	 */
	read(time: Float64Array, series: ReadonlyArray<ArrayLike<number> | undefined>): void {
		const n = time.length;
		if (n === 0) return;
		let j = 0;
		for (; this.at < this.time.length && this.time[this.at] < time[n - 1]; this.at++) {
			const t = this.time[this.at];
			while (time[j] <= t) j++;
			const before = j > 0 ? time[j - 1] : this.until;
			const span = time[j] - before;
			const alpha = span > 0 ? (t - before) / span : 1;
			series.forEach((samples, k) => {
				if (!samples) return;
				// A sample opens with its instant 0 alone, so there is a point before.
				const from = j > 0 ? samples[j - 1] : this.last[k];
				this.drawn[k][this.at] = from + (samples[j] - from) * alpha;
			});
		}
		this.until = time[n - 1];
		series.forEach((samples, k) => {
			if (samples) this.last[k] = samples[n - 1];
		});
	}

	/** Take the sample into the edges. */
	keep(): void {
		this.labels.forEach((label, k) => {
			const low = this.low.get(label)!;
			const high = this.high.get(label)!;
			const values = this.drawn[k];
			// Past its last point the sample holds its value.
			values.fill(this.last[k], this.at);
			for (let i = 0; i < values.length; i++) {
				if (values[i] < low[i]) low[i] = values[i];
				if (values[i] > high[i]) high[i] = values[i];
			}
		});
		this.count++;
	}
}
