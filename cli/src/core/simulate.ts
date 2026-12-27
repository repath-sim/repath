/**
 * Running a circuit and answering questions about the run. Never the samples
 * themselves, which are the wrong thing to read.
 */

import { simulateAc, type AcAnswer } from './ac';
import type { Circuit } from './circuit';
import { simulateDc, type DcAnswer } from './dc';
import { analysisOf } from './language';
import type { Held } from './limits';
import { simulateNoise, type NoiseAnswer } from './noise';
import type { Asked } from './question';
import { simulateTransient, type Stop, type TransientAnswer } from './transient';
import { simulateWorstCase } from './worst';

export type Answer = Held<TransientAnswer> | Held<AcAnswer> | Held<NoiseAnswer> | Held<DcAnswer>;

/** Run a circuit the way it was asked to be, or the way its file says. The engine has to be loaded. */
export async function simulate(circuit: Circuit, asked: Asked, shouldStop?: Stop): Promise<Answer> {
	return asked.worst_case ? simulateWorstCase(circuit, asked, simulateOnce, shouldStop) : simulateOnce(circuit, asked, shouldStop);
}

async function simulateOnce(circuit: Circuit, asked: Asked, shouldStop?: Stop): Promise<Answer> {
	switch (asked.analysis ?? analysisOf(circuit.settings.analysis)) {
		case 'ac':
			return simulateAc(circuit, asked);
		case 'noise':
			return simulateNoise(circuit, asked);
		case 'dc':
			return simulateDc(circuit, asked);
		case 'transient':
			return simulateTransient(circuit, asked, shouldStop);
	}
}
