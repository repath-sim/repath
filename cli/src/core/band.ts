/** The band a sweep in frequency and a noise analysis cover. */

import type { Circuit } from './circuit';
import type { Fault } from './faults';
import { quantity, type Asked } from './question';

/** Decades in a sweep, end to end. */
const DECADES = 12;

export function readBand(circuit: Circuit, asked: Asked, faults: Fault[]): [start: number, stop: number] {
	const start = quantity(asked, 'ac_start', 'Hz', faults) ?? circuit.settings.acStart;
	const stop = quantity(asked, 'ac_stop', 'Hz', faults) ?? circuit.settings.acStop;
	if (!(start > 0)) faults.push({ code: 'out_of_range', at: 'ac_start', message: 'It has to be above zero.' });
	if (!(stop > start)) faults.push({ code: 'out_of_range', at: 'ac_stop', message: 'It has to be above ac_start.' });
	else if (Math.log10(stop / start) > DECADES) {
		faults.push({ code: 'out_of_range', at: 'ac_stop', message: `A sweep is at most ${DECADES} decades.` });
	}
	return [start, stop];
}
