/**
 * The Arduino kit's own code: see `../part-code.ts`. A new one goes here, with
 * its kind in `../board-loader.ts`.
 */

import { later } from '$lib/i18n';
import type { Painter } from '$lib/canvas';
import { remoteModule, stepperModule, tm1637Module } from '$lib/breadboard/kits';
import { registerModule } from '$lib/breadboard/modules';
import { DIGITS, digitSegment, ledModelAt, ledRating, SEGMENTS } from '../led';
import { logicFamily } from '../logic';
import type { MatrixFrame } from '../max7219';
import type { Instance } from '../model';
import { onScreen } from '../screen';
import { infraredPoints } from '../hands';
import { IR_LEGS, IR_RECEIVER, IR_RECEIVER_KIND, IR_REMOTE_KIND, REMOTE_KEYS } from '../infrared';
import { TM1637_FACE, TM1637_KIND, TM1637_LEGS, TM1637_PULL_UP, TM1637_RAISE, tm1637Device } from '../tm1637';
import { LEDMATRIX_KIND, LEDMATRIX_VF, MATRIX_LEDS, matrixElement } from '../led-matrix';
import { changeover, chipUnpowered, lone, type Netlisting } from '../netlist';
import { registerFace, registerNetlist } from '../part-code';
import { RELAY_MODULE, RELAY_MODULE_KIND } from '../relay-module';
import { STEPPER_FACE, STEPPER_KIND, STEPPER_LEGS, STEPPER_LIGHTS, STEPPER_PARTS, STEPPER_SHAFT, stepperDegrees, stepperDevice } from '../stepper-motor';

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

/** The engine's `tm1637` on CLK and DIO, which pulls DIO low to acknowledge, and the module's pull-ups. */
function fourDigits(part: Netlisting): void {
	const { instance, name, components, devices, warnings, schematic, connectivity, family } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} Its LEDs stay dark.', { name, reason: unpowered }));
		return;
	}
	const [firstComponent, firstDevice] = [components.length, devices.length];
	const [clk, dio, plus, minus] = TM1637_LEGS.map((leg) => part.analogOf(instance, leg));
	// The current is the engine's to set, by what is lit.
	components.push(
		{ type: 'supply_current', name, plus, minus, current: 0 },
		{ type: 'resistor', name: `${name}:clk`, a: plus, b: clk, resistance: TM1637_PULL_UP },
		{ type: 'resistor', name: `${name}:dio`, a: plus, b: dio, resistance: TM1637_PULL_UP }
	);
	const sense = `sense_${instance.id}`;
	part.bridges.push({
		direction: 'to_digital',
		name: `${name}:sense`,
		node: dio,
		net: sense,
		delay: 0,
		family: { ...logicFamily(family), v_ih: 0.7, v_il: 0.3 },
		reference: [plus, minus]
	});
	devices.push({ type: 'tm1637', name: tm1637Device(name), clk: part.digitalOf(instance, 'CLK'), sense, data: part.digitalOf(instance, 'DIO'), draws: name });
	part.closeSupply(instance, TM1637_LEGS, 'VCC', 'GND', null, firstComponent, firstDevice);
}

/** The four digits and the colon on the drawing. */
function fourDigitsFace(painter: Painter, instance: Instance, { lit, duty }: MatrixFrame): void {
	const ink = (on: boolean) => ({ color: on ? '#ff3a2e' : '#3d1716', alpha: on ? 0.55 + 0.45 * Math.sqrt(duty) : 1 });
	onScreen(painter, instance, TM1637_FACE, instance.rotation, () => {
		painter.rect(TM1637_FACE, { color: '#161616' });
		for (const digit of DIGITS) {
			for (const [bit, segment] of SEGMENTS.slice(0, 7).entries()) {
				const [x1, y1, x2, y2] = digitSegment(digit, segment);
				painter.line({ x: x1, y: y1 + TM1637_RAISE }, { x: x2, y: y2 + TM1637_RAISE }, { ...ink(((lit[digit - 1] >> bit) & 1) === 1), width: 4 * painter.viewport.scale });
			}
		}
		for (const side of [-10, 10]) painter.circle({ x: 0, y: side + TM1637_RAISE }, 2.5, ink((lit[1] & 0x80) !== 0));
	});
}

registerNetlist(TM1637_KIND, fourDigits);
registerFace(TM1637_KIND, fourDigitsFace);
registerModule(TM1637_KIND, tm1637Module(TM1637_LEGS));
/** A 28BYJ-48 and its ULN2003 board: see `../stepper-motor.ts`. */
function stepperMotor(part: Netlisting): void {
	const { instance, name, components, devices, warnings, schematic, connectivity, family, analogOf } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} It does not turn.', { name, reason: unpowered }));
		return;
	}
	const [supply, gnd] = ['VCC', 'GND'].map((pin) => analogOf(instance, pin));
	// Behind a source of 0 V, which reads all the board takes from its supply.
	const vcc = `${name}__vcc`;
	components.push({ type: 'voltage_source', name, plus: supply, minus: vcc, waveform: { type: 'dc', value: 0 }, ac_magnitude: 0, ac_phase: 0 });
	const { coil, input, first, second, led } = STEPPER_PARTS;
	const npn = (bf: number, is: number) => ({ polarity: 'npn', is, bf, br: 4, vaf: 100, cje: 1e-10, cjc: 1e-10, tf: 5e-8, temp: 300.15 });
	const coils = STEPPER_LIGHTS.map((light, i) => {
		const n = i + 1;
		const [base, mid, out, sense] = [`${name}__base${n}`, `${name}__mid${n}`, `${name}__out${n}`, `sense${n}_${instance.id}`];
		components.push(
			{ type: 'resistor', name: `${name}:in${n}`, a: analogOf(instance, `IN${n}`), b: base, resistance: input },
			{ type: 'resistor', name: `${name}:be${n}`, a: base, b: gnd, resistance: first },
			{ type: 'bjt', name: `${name}:qa${n}`, collector: out, base, emitter: mid, model: npn(50, 1e-13) },
			{ type: 'resistor', name: `${name}:mid${n}`, a: mid, b: gnd, resistance: second },
			{ type: 'bjt', name: `${name}:qb${n}`, collector: out, base: mid, emitter: gnd, model: npn(60, 1e-12) },
			{ type: 'diode', name: `${name}:clamp${n}`, anode: out, cathode: vcc, model: JUNCTION },
			{ type: 'resistor', name: `${name}:coil${n}`, a: vcc, b: out, resistance: coil },
			{ type: 'resistor', name: `${name}:${light}`, a: vcc, b: out, resistance: led }
		);
		// The coil is on while its output is pulled well under the supply.
		part.bridges.push({
			direction: 'to_digital',
			name: `${name}:sense${n}`,
			node: out,
			net: sense,
			delay: 0,
			family: { ...logicFamily(family), v_ih: 0.6, v_il: 0.4 },
			reference: [vcc, gnd]
		});
		return sense;
	});
	devices.push({ type: 'stepper', name: stepperDevice(name), coils });
}

/** The motor's shaft seen from above, with a flag on it and its angle under it. */
function stepperFace(painter: Painter, instance: Instance, frame: MatrixFrame): void {
	const degrees = stepperDegrees(frame);
	const angle = (degrees * Math.PI) / 180;
	const { x, y, radius } = STEPPER_SHAFT;
	const tip = { x: x + (radius - 3) * Math.sin(angle), y: y - (radius - 3) * Math.cos(angle) };
	onScreen(painter, instance, STEPPER_FACE, instance.rotation, () => {
		painter.line({ x, y }, tip, { color: '#d8b24a', width: 3 * painter.viewport.scale });
		painter.circle({ x, y }, 4, { color: '#d8b24a' });
	});
}

/** A receiver: its output transistor follows what the remotes send. See `../infrared.ts`. */
function irReceiver(part: Netlisting): void {
	const { instance, name, components, warnings, schematic, connectivity, analogOf } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} It receives nothing.', { name, reason: unpowered }));
		return;
	}
	const [out, gnd, vcc] = IR_LEGS.map((pin) => analogOf(instance, pin));
	const points = infraredPoints(schematic.instances);
	components.push(
		{ type: 'supply_current', name, plus: vcc, minus: gnd, current: IR_RECEIVER.current },
		{ type: 'resistor', name: `${name}:pull`, a: vcc, b: out, resistance: IR_RECEIVER.pullUp },
		{ type: 'contact', name: `${name}:rx`, a: out, b: gnd, waveform: points.length > 1 ? { type: 'pwl', points } : { type: 'dc', value: 0 }, r_on: IR_RECEIVER.on, r_off: 1e9 }
	);
}

registerNetlist(IR_RECEIVER_KIND, irReceiver);
// A remote has no wires, and so nothing to add.
registerNetlist(IR_REMOTE_KIND, () => {});
registerModule(IR_REMOTE_KIND, remoteModule(REMOTE_KEYS.map(([, print]) => print)));
registerNetlist(STEPPER_KIND, stepperMotor);
registerFace(STEPPER_KIND, stepperFace);
registerModule(STEPPER_KIND, stepperModule(STEPPER_LEGS));
registerNetlist(RELAY_MODULE_KIND, relayModule);
registerNetlist(LEDMATRIX_KIND, ledMatrix);
