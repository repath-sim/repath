/**
 * The Arduino kit's own code: see `../part-code.ts`. A new one goes here, with
 * its kind in `../board-loader.ts`.
 */

import { ledModelAt, ledRating } from '../led';
import { LEDMATRIX_KIND, LEDMATRIX_VF, MATRIX_LEDS, matrixElement } from '../led-matrix';
import { changeover, lone, type Netlisting } from '../netlist';
import { registerNetlist } from '../part-code';
import { RELAY_MODULE, RELAY_MODULE_KIND } from '../relay-module';

/**
 * The junction of a small signal diode, for a flyback diode and a transistor's base.
 * No capacitance: a switch closes in no time, and would empty it in one spike that
 * pulls a supply pin down a volt.
 */
const JUNCTION = { is: 2.52e-9, n: 1.752, rs: 0.568, cj0: 0, tt: 5e-9, bv: null, temp: 300.15 };

function relayModule(part: Netlisting): void {
	const { instance, name, components, analogOf } = part;
	const [vcc, gnd, input] = ['VCC', 'GND', 'IN'].map((pin) => analogOf(instance, pin));
	const [coil, drain, base] = ['coil', 'drain', 'base'].map((node) => `${name}__${node}`);
	const { on: r_on, off: r_off } = RELAY_MODULE;
	const [v_on, v_off] = RELAY_MODULE.input;
	components.push(
		{ type: 'resistor', name, a: vcc, b: coil, resistance: RELAY_MODULE.coil },
		{ type: 'inductor', name: `${name}:l`, a: coil, b: drain, inductance: RELAY_MODULE.inductance },
		{ type: 'diode', name: `${name}:flyback`, anode: drain, cathode: vcc, model: JUNCTION },
		{ type: 'switch', name: `${name}:q`, a: drain, b: gnd, control_plus: input, control_minus: gnd, model: { v_on, v_off, r_on: 1, r_off: 1e7, latch: true } },
		{ type: 'resistor', name: `${name}:signal`, a: input, b: base, resistance: RELAY_MODULE.base },
		{ type: 'diode', name: `${name}:be`, anode: base, cathode: gnd, model: JUNCTION },
		// The LEDs are named for what is printed beside them, which is what the drawing asks after.
		{ type: 'resistor', name: `${name}:PWR`, a: vcc, b: gnd, resistance: RELAY_MODULE.led },
		{ type: 'resistor', name: `${name}:IN`, a: vcc, b: drain, resistance: RELAY_MODULE.led },
		...changeover(name, {
			com: analogOf(instance, 'COM'),
			no: analogOf(instance, 'NO'),
			nc: analogOf(instance, 'NC'),
			coil: [vcc, coil],
			pullIn: RELAY_MODULE.pullIn,
			dropOut: RELAY_MODULE.dropOut,
			r_on,
			r_off
		})
	);
}

function ledMatrix({ instance, name, components, analogOf, connectivity }: Netlisting): void {
	const model = ledModelAt(LEDMATRIX_VF, ledRating(instance));
	// No current can go through an LED of a line that nothing else is on, and
	// nodes held by diodes alone stop the run when one of them burns.
	const open = (pin: string) => lone(connectivity, instance, pin);
	for (const { key, row, column } of MATRIX_LEDS.filter((led) => !open(led.row) && !open(led.column)))
		components.push({ type: 'diode', name: matrixElement(name, key), anode: analogOf(instance, column), cathode: analogOf(instance, row), model });
}

registerNetlist(RELAY_MODULE_KIND, relayModule);
registerNetlist(LEDMATRIX_KIND, ledMatrix);
