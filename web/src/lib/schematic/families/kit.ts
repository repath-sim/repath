/**
 * The Arduino kit's own code: see `../part-code.ts`. A new one goes here, with
 * its kind in `../board-loader.ts`.
 */

import { later } from '$lib/i18n';
import type { Painter } from '$lib/canvas';
import '$lib/breadboard/shapes/kit';
import { remoteModule, stepperModule, tm1637Module } from '$lib/breadboard/kits';
import { registerModule } from '$lib/breadboard/modules';
import { DIGITS, digitSegment, ledModelAt, ledRating, SEGMENTS } from '../led';
import { logicFamily } from '../logic';
import type { MatrixFrame } from '../max7219';
import { onScreen } from '../screen';
import { TM1637_BOARD, TM1637_FACE, TM1637_KIND, TM1637_LEG_Y, TM1637_LEGS, TM1637_PULL_UP, TM1637_RAISE, tm1637Device, tm1637LegX } from '../tm1637';
import { LEDMATRIX_KIND, LEDMATRIX_VF, MATRIX_LEDS, matrixElement, LEDMATRIX_RATED } from '../led-matrix';
import { IR_LEGS, IR_RECEIVER, IR_RECEIVER_BODY, IR_RECEIVER_KIND, IR_REMOTE_KIND, remote } from '../infrared';
import { changeover, chipUnpowered, lone, type Netlisting, num, str } from '../netlist';
import { registerFace, registerNetlist } from '../part-code';
import { RELAY_MODULE, RELAY_MODULE_KIND } from '../relay-module';
import { COLDEST, HOTTEST, TEMPERATURE_KIND, TEMPERATURE_BANDWIDTH, TEMPERATURE_JUNCTION, TEMPERATURE_SLEW, sensorOf, sensorVoltage } from '../temperature';
import { ENCODER_DETENTS, ENCODER_KIND, HAND_SHAPES, JOYSTICK_KIND, KEYPAD_KEYS, KEYPAD_KIND, KEY_SIDE, MOTION_KIND, MOTION_LENS, STICK, TURN_KNOB, handLegX, infraredPoints, keyMiddle, stickAt, handComponents } from '../hands';
import { type Instance, type ParamDef, type Part, TEMPERATURE_PARTS, analog, digitalBoth, digitalIn, registerPart } from '../model';
import { LOAD_MOST, MOTOR_KIND, MOTOR_RADIUS, motorComponents } from '../motor';
import { SERVO360_ARROW, SERVO360_KIND, SERVO_BODY, SERVO_BOSS, SERVO_KIND, SERVO_LEGS, SERVO_LEG_X, SERVO_SCALE, SERVO_SHAFT, SERVO_START_ANGLE, hornPath, servoDirection, servoLegY, SERVO_LOAD_OHMS, servoDeviceName } from '../servo';
import { pinKey } from '../nets';
import { L298N, L298N_INPUTS, L298N_KIND, L298N_OUTPUTS } from '../l298n';
import { MB102, MB102_KIND, MB102_LEGS, mb102Volts } from '../mb102';
import '../infrared-remote';
import { type Shape, type SymbolGeometry, type SymbolLabel, path, rectShape, registerSymbol, staggered, thermometer } from '../symbols';
import { registerFlow } from '../flow';
import { STEPPER_BOARD, STEPPER_FACE, STEPPER_KIND, STEPPER_LEG_X, STEPPER_LEGS, STEPPER_LIGHTS, STEPPER_PARTS, STEPPER_SHAFT, stepperDegrees, stepperDevice, stepperLegY } from '../stepper-motor';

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
	const { coil, input, on, led } = STEPPER_PARTS;
	const [v_on, v_off] = STEPPER_PARTS.threshold;
	const coils = STEPPER_LIGHTS.map((light, i) => {
		const n = i + 1;
		const [drive, out, sense] = [analogOf(instance, `IN${n}`), `${name}__out${n}`, `sense${n}_${instance.id}`];
		components.push(
			// A channel of the ULN2003 is a switch here: as two transistors, a run of steps was solved slower than real time.
			{ type: 'resistor', name: `${name}:in${n}`, a: drive, b: gnd, resistance: input },
			{ type: 'switch', name: `${name}:q${n}`, a: out, b: gnd, control_plus: drive, control_minus: gnd, model: { v_on, v_off, r_on: on, r_off: 1e7, latch: true } },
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
	devices.push({ type: 'stepper', name: stepperDevice(name), coils, wake: `wake_${instance.id}` });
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
registerModule(IR_REMOTE_KIND, remoteModule(remote.keys.map(([, print]) => print)));
registerNetlist(STEPPER_KIND, stepperMotor);
registerFace(STEPPER_KIND, stepperFace);
registerModule(STEPPER_KIND, stepperModule(STEPPER_LEGS));

// Each output is two switches in series to the supply and two to ground: one
// its input works, the other its enable. The clamp diodes are the module's own.
function motorDriver(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, warnings, analogOf } = part;
	const regulated = str(instance, 'regulator', 'fitted') === 'fitted';
	const open = (leg: string) => lone(connectivity, instance, leg);
	const missing = ['GND', '12V', ...(regulated ? [] : ['5V'])].find(open);
	if (missing) {
		part.leftDead();
		warnings.push(
			later('{name} is not powered: {reason} Its outputs are off.', {
				name,
				reason: later('its {leg} leg is not connected to anything.', { leg: missing })
			})
		);
		return;
	}
	const [vs, gnd, v5] = ['12V', 'GND', '5V'].map((leg) => analogOf(instance, leg));
	const dc = (value: number) => ({ type: 'dc', value });
	const source = (element: string, plus: string, volts: number) => ({
		type: 'voltage_source',
		name: element,
		plus,
		minus: gnd,
		waveform: dc(volts),
		ac_magnitude: 0,
		ac_phase: 0
	});
	const junction = (rs: number) => ({ is: L298N.junction, n: 1, rs, cj0: 0, tt: 0, bv: null, temp: 300.15 });
	const diode = (element: string, anode: string, cathode: string, model = JUNCTION) => ({ type: 'diode', name: element, anode, cathode, model });
	// Over its logic's high and under it: a switch against this is on while its input is low.
	const mid = `${name}__mid`;
	components.push(
		source(`${name}:mid`, mid, L298N.high + L298N.low),
		{ type: 'supply_current', name: `${name}:icc`, plus: v5, minus: gnd, current: L298N.logic },
		{ type: 'resistor', name: `${name}:PWR`, a: v5, b: gnd, resistance: L298N.led },
		{ type: 'supply_current', name: `${name}:is`, plus: vs, minus: gnd, current: L298N.motor }
	);
	for (const leg of L298N_INPUTS) {
		const input = analogOf(instance, leg);
		components.push({ type: 'resistor', name: `${name}:${leg}`, a: input, b: gnd, resistance: L298N.input });
		// An enable's jumper cap is on the header pin itself: it comes off for a wire.
		if (leg.startsWith('EN') && open(leg)) components.push({ type: 'resistor', name: `${name}:j${leg}`, a: v5, b: input, resistance: 0.01 });
	}
	const model = { v_on: L298N.high, v_off: L298N.low, r_on: 0.01, r_off: 1e7, latch: true };
	const gate = (element: string, a: string, b: string, control_plus: string, control_minus = gnd) => ({
		type: 'switch',
		name: element,
		a,
		b,
		control_plus,
		control_minus,
		model
	});
	L298N_OUTPUTS.forEach((leg, i) => {
		const input = analogOf(instance, `IN${i + 1}`);
		const enable = analogOf(instance, i < 2 ? 'ENA' : 'ENB');
		const output = analogOf(instance, leg);
		const n = i + 1;
		const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((node) => `${name}__${n}${node}`);
		components.push(
			gate(`${name}:${n}hi`, vs, a, input),
			gate(`${name}:${n}he`, a, b, enable),
			diode(`${name}:${n}h`, b, output, junction(L298N.source)),
			diode(`${name}:${n}l`, output, c, junction(L298N.sink)),
			gate(`${name}:${n}li`, c, d, mid, input),
			gate(`${name}:${n}le`, d, gnd, enable),
			diode(`${name}:${n}up`, output, vs),
			diode(`${name}:${n}dn`, gnd, output)
		);
	});
	if (!regulated) return;
	// The 78M05: an amplifier holding the 5 V terminal, fed from the motor
	// supply, which gives current and takes none.
	const [reference, rail, drive, limited] = ['ref', 'rail', 'drive', 'lim'].map((node) => `${name}__${node}`);
	components.push(
		source(`${name}:ref`, reference, L298N.regulator.volts),
		diode(`${name}:rail`, vs, rail),
		{
			type: 'op_amp',
			name: `${name}:amp`,
			output: drive,
			input_plus: reference,
			input_minus: v5,
			gain: 1e5,
			v_max: 6.5,
			v_min: 0,
			gbw: 1e5,
			slew: 1e6,
			r_out: 1,
			v_os: 0,
			i_bias: 0,
			v_noise: 0,
			supply_plus: rail,
			supply_minus: gnd,
			headroom_high: 0.6,
			headroom_low: 0
		},
		{ type: 'supply_current', name: `${name}:limit`, plus: drive, minus: limited, current: L298N.regulator.limit },
		diode(`${name}:reg`, limited, v5)
	);
}

// A regulator for each voltage asked of it, which a side's jumper takes its
// plus pin to. Both minus pins are its ground.
function breadboardSupply({ instance, name, components, analogOf }: Netlisting): void {
	const [plusA, minusA, plusB, minusB] = MB102_LEGS.map((leg) => analogOf(instance, leg));
	components.push({ type: 'resistor', name: `${name}:gnd`, a: minusA, b: minusB, resistance: 0.01 });
	if (str(instance, 'power', 'on') !== 'on') return;
	const sides = [
		['A', plusA, mb102Volts(str(instance, 'a', '5'))],
		['B', plusB, mb102Volts(str(instance, 'b', '5'))]
	] as const;
	// The 5 V one runs whatever the jumpers say: its LED is on it.
	for (const volts of new Set([5, ...sides.flatMap(([, , v]) => (v ? [v] : []))])) {
		components.push({ type: 'bench_supply', name: `${name}:${volts}`, plus: `${name}__${volts}`, minus: minusA, voltage: volts, limit: MB102.limit, on: true });
	}
	components.push({ type: 'resistor', name: `${name}:PWR`, a: `${name}__5`, b: minusA, resistance: MB102.led });
	for (const [side, plus, volts] of sides) {
		if (volts) components.push({ type: 'resistor', name: `${name}:${side}`, a: `${name}__${volts}`, b: plus, resistance: MB102.jumper });
	}
}

// The engine's `servo`, reading the pulses on SIG, and its load on the
// supply as a resistor under the part's own name, so the current it
// draws reads off it like any part's. One with no supply never moves,
// and draws nothing worth a resistor.
function servoHorn(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, devices, warnings, analogOf, digitalOf } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} The horn does not move.', { name, reason: unpowered }));
		return;
	}
	components.push({
		type: 'resistor',
		name,
		a: analogOf(instance, 'VCC'),
		b: analogOf(instance, 'GND'),
		resistance: SERVO_LOAD_OHMS
	});
	devices.push({
		type: 'servo',
		name: servoDeviceName(name),
		signal: digitalOf(instance, 'SIG'),
		...(instance.kind === SERVO360_KIND ? { continuous: true } : {})
	});
}

/** A small DC motor, under what load it is given: see `../motor.ts`. */
function dcMotor(part: Netlisting): void {
	const { instance, name, components, analogOf } = part;
	const positive = (key: string, fallback: number) => Math.max(num(instance, key, fallback), 1e-9);
	const rating = {
		voltage: positive('voltage', 6),
		speed: positive('speed', 9100),
		current: positive('current', 0.07),
		stall: positive('stall', 0.5),
		inductance: positive('inductance', 5e-3),
		spinUp: positive('spin_up', 0.06)
	};
	const load = Math.max(num(instance, 'load', 0), 0);
	components.push(...motorComponents(name, analogOf(instance, 'plus'), analogOf(instance, 'minus'), rating, load));
}

/** What a PIR module takes and gives: see `../hands.ts`. */
function motionSensor(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, warnings, analogOf } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} It sees no motion.', { name, reason: unpowered }));
		return;
	}
	components.push(...handComponents(instance, (leg) => analogOf(instance, leg)));
}

// An amplifier holding OUT at the voltage of the temperature, within what
// the supply allows. It pushes through an element that saturates at the
// datasheet's short-circuit current, inside the loop: a light load is
// held exactly, and one too heavy pulls the reading down as it does on
// the bench. That element has the part's own name, so the current shown
// for the part is the one OUT gives.
//
// All of it is fed through a junction from VCC, which is the headroom,
// and which leaves OUT at 0 V rather than under it when VCC is off.
function temperatureSensor(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, warnings, analogOf } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} It gives no reading.', { name, reason: unpowered }));
		return;
	}
	const sensor = sensorOf(instance.params.part);
	const vcc = analogOf(instance, 'VCC');
	const gnd = analogOf(instance, 'GND');
	const wired = connectivity.netOfPin.has(pinKey(instance.id, 'OUT'));
	const out = wired ? analogOf(instance, 'OUT') : `${name}__out`;
	const reading = `${name}__t`;
	const drive = `${name}__drive`;
	const rail = `${name}__rail`;
	components.push(
		{ type: 'supply_current', name, plus: drive, minus: out, current: sensor.limit },
		{
			type: 'voltage_source',
			name: `${name}:t`,
			plus: reading,
			minus: gnd,
			waveform: { type: 'dc', value: sensorVoltage(sensor, num(instance, 'celsius', 25)) },
			ac_magnitude: 0,
			ac_phase: 0
		},
		{
			type: 'op_amp',
			name: `${name}:amp`,
			output: drive,
			input_plus: reading,
			input_minus: out,
			gain: 1e5,
			v_max: 5,
			v_min: 0,
			gbw: TEMPERATURE_BANDWIDTH,
			slew: TEMPERATURE_SLEW,
			r_out: 1,
			v_os: 0,
			i_bias: 0,
			v_noise: 0,
			supply_plus: rail,
			supply_minus: gnd,
			headroom_high: 0,
			// Clear of the readings: the limit bends, and what is asked for never goes below 0 V.
			headroom_low: -0.05
		},
		{
			type: 'diode',
			name: `${name}:rail`,
			anode: vcc,
			cathode: rail,
			model: { is: TEMPERATURE_JUNCTION, n: sensor.junctions, rs: 0, cj0: 0, tt: 0, bv: null, temp: 300.15 }
		},
		{ type: 'supply_current', name: `${name}:icc`, plus: rail, minus: gnd, current: sensor.quiescent }
	);
}

/** The contacts of a keypad, a stick or a knob, which a hand works during a run. */
function handWorked({ instance, components, analogOf }: Netlisting): void {
	components.push(...handComponents(instance, (leg) => analogOf(instance, leg)));
}

registerNetlist(RELAY_MODULE_KIND, relayModule);
registerNetlist(LEDMATRIX_KIND, ledMatrix);
registerNetlist(SERVO_KIND, servoHorn);
registerNetlist(SERVO360_KIND, servoHorn);
registerNetlist(MOTOR_KIND, dcMotor);
registerNetlist(L298N_KIND, motorDriver);
registerNetlist(MB102_KIND, breadboardSupply);
registerNetlist(MOTION_KIND, motionSensor);
registerNetlist(TEMPERATURE_KIND, temperatureSensor);
registerNetlist(KEYPAD_KIND, handWorked);
registerNetlist(JOYSTICK_KIND, handWorked);
registerNetlist(ENCODER_KIND, handWorked);

/** The bounce of a contact worked by hand, which has none unless it is asked for. */
const BOUNCE: ParamDef = {
	key: 'bounce',
	label: 'Contact bounce',
	unit: 's',
	default: 0,
	min: 0,
	max: 50e-3,
	advanced: true,
	description: 'Contact chatter time.'
};

/** What a module worked by hand is, but for its name and its settings. */
function handDef(kind: string): Omit<Part, 'params'> {
	const { body, legs, legY } = HAND_SHAPES[kind];
	return { kind, box: { ...body, h: legY - body.y }, body, pins: legs.map((leg, i) => analog(leg, handLegX(kind, i), legY)) };
}

/** The relay module: its board, the coil its driver works, and the changeover at its terminal. */
function relayModuleSymbol(start: string): SymbolGeometry {
	return {
		shapes: [
			{ kind: 'rect', x: -30, y: -30, w: 60, h: 60 },
			path('M-40 -20 H-30 M-40 0 H-30 M-40 20 H-30 M30 -20 H40 M30 0 H40 M30 20 H40'),
			{ kind: 'rect', x: -13, y: -10, w: 8, h: 20 },
			path('M-2 0 H1 M4 0 H7'),
			path(`M30 -20 H6 V-10 M30 20 H6 V10 M30 0 H14 L7 ${start === 'closed' ? -8 : 8}`),
			{ kind: 'circle', cx: 6, cy: -9, r: 1.5 },
			{ kind: 'circle', cx: 6, cy: 9, r: 1.5 }
		],
		labels: [
			...(['VCC', 'IN', 'GND'] as const).map((text, i) => ({ x: -27, y: -20 + 20 * i + 2.5, text, anchor: 'start' as const, size: 7, fine: true })),
			// Each clear of its lead, and COM of the arm on either side.
			...(['NO', 'COM', 'NC'] as const).map((text, i) => ({ x: 28.5, y: [-23, -3.5, 25][i], text, anchor: 'end' as const, size: 7, fine: true }))
		]
	};
}

/** How large the name of a remote's key is, by its letters: as large as its ring takes. */
const REMOTE_PRINT = [10, 9, 7.4, 6];

/** A module that a hand works, from the front, with its header at the bottom. What moves is left off while a run draws it. */
function handSymbol(kind: string, params: Record<string, unknown>): SymbolGeometry {
	const { body, legs, legY } = HAND_SHAPES[kind];
	const base = body.y + body.h;
	const ring = (cx: number, cy: number, r: number): Shape => ({ kind: 'circle', cx, cy, r });
	const shapes: Shape[] = [rectShape(body), ...legs.map((_, i) => path(`M${handLegX(kind, i)} ${legY} V${base}`))];
	const labels: SymbolLabel[] = legs.map((leg, i) => ({
		x: handLegX(kind, i),
		y: base - 6,
		text: leg,
		size: 6.5,
		anchor: 'middle',
		fine: true,
		onSide: { x: handLegX(kind, i), y: base - 9 }
	}));
	if (kind === KEYPAD_KIND) {
		for (const key of KEYPAD_KEYS) {
			const { x, y } = keyMiddle(key);
			shapes.push(rectShape({ x: x - KEY_SIDE / 2, y: y - KEY_SIDE / 2, w: KEY_SIDE, h: KEY_SIDE }));
			labels.push({ x, y: y + 0.5, text: key, size: 13, anchor: 'middle', fine: true });
		}
	} else if (kind === IR_REMOTE_KIND) {
		for (const [i, [, print]] of remote.keys.entries()) {
			const { x, y } = remote.keyAt(i);
			shapes.push(ring(x, y, remote.ring));
			labels.push({ x, y: y + 0.5, text: print, size: REMOTE_PRINT[Math.min(print.length, 4) - 1], anchor: 'middle', fine: true, least: 5 });
		}
	} else if (kind === JOYSTICK_KIND) {
		shapes.push(ring(STICK.x, STICK.y, STICK.well));
		const { x, y } = stickAt({ params: params as Instance['params'] });
		if (params.horn !== 'live') shapes.push(ring(x, y, STICK.cap), ring(x, y, STICK.cap - 6));
	} else if (kind === ENCODER_KIND) {
		const { x, y, r } = TURN_KNOB;
		shapes.push(ring(x, y, r));
		if (params.horn !== 'live') shapes.push(path(`M${x} ${y - r * 0.45} V${y - r * 0.9}`));
		const ticks = Array.from({ length: ENCODER_DETENTS }, (_, i) => {
			const [sin, cos] = [Math.sin((i * 2 * Math.PI) / ENCODER_DETENTS), Math.cos((i * 2 * Math.PI) / ENCODER_DETENTS)];
			return `M${(x + 35 * sin).toFixed(1)} ${(y - 35 * cos).toFixed(1)} L${(x + 38 * sin).toFixed(1)} ${(y - 38 * cos).toFixed(1)}`;
		});
		shapes.push(path(ticks.join(' ')));
	} else {
		const { x, y, r } = MOTION_LENS;
		// The facets of a Fresnel lens.
		const spokes = Array.from({ length: 6 }, (_, i) => {
			const [c, s] = [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)];
			return `M${(x + 14 * c).toFixed(1)} ${(y + 14 * s).toFixed(1)} L${(x + r * c).toFixed(1)} ${(y + r * s).toFixed(1)}`;
		});
		shapes.push(ring(x, y, r), ring(x, y, 14), path(spokes.join(' ')));
	}
	return { shapes, labels };
}

/**
 * A servo seen from above: the case, the boss round the output shaft, the
 * marks at every 45° of its travel, and the three wires coming out of the
 * end. The horn is drawn at rest, at 90°, with `horn` — and left off while a
 * run is drawing it where the run has it, on the live layer.
 */
function servoSymbol(horn: boolean, continuous = false): SymbolGeometry {
	const marks = continuous ? [path(SERVO360_ARROW)] : [0, 45, 90, 135, 180].map((angle) => {
		const u = servoDirection(angle);
		const from = { x: SERVO_SHAFT.x + u.x * SERVO_SCALE.inner, y: SERVO_SHAFT.y + u.y * SERVO_SCALE.inner };
		const to = { x: SERVO_SHAFT.x + u.x * SERVO_SCALE.outer, y: SERVO_SHAFT.y + u.y * SERVO_SCALE.outer };
		return path(`M${from.x.toFixed(2)} ${from.y.toFixed(2)} L${to.x.toFixed(2)} ${to.y.toFixed(2)}`);
	});
	return {
		shapes: [
			rectShape(SERVO_BODY),
			{ kind: 'circle', cx: SERVO_SHAFT.x, cy: SERVO_SHAFT.y, r: SERVO_BOSS },
			...marks,
			...SERVO_LEGS.map((_, i) => path(`M${SERVO_LEG_X} ${servoLegY(i)} H${SERVO_BODY.x}`)),
			...(horn ? [path(hornPath(SERVO_START_ANGLE), true)] : [])
		],
		labels: staggered(
			SERVO_LEGS.map((leg, i) => ({
				x: SERVO_BODY.x + 4,
				y: servoLegY(i) + 0.5,
				text: leg,
				size: 6.5,
				anchor: 'start' as const,
				fine: true
			})),
			7
		)
	};
}

registerPart({
	/** A relay on its board with what drives it: see `relay-module.ts`. It has nothing to set. */
	kind: RELAY_MODULE_KIND,
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [
		analog('VCC', -40, -20),
		analog('IN', -40, 0),
		analog('GND', -40, 20),
		analog('NO', 40, -20),
		analog('COM', 40, 0),
		analog('NC', 40, 20)
	],
	params: []
});

const MB102_OUTPUT: ParamDef['choices'] = [
	{ value: '5', label: '5 V' },
	{ value: '3.3', label: '3.3 V' },
	{ value: 'off', label: 'Off' }
];

registerPart({
	/** The supply that plugs into a breadboard's rails: see `mb102.ts`. */
	kind: MB102_KIND,
	box: { x: -50, y: -30, w: 100, h: 60 },
	body: { x: -30, y: -30, w: 60, h: 60 },
	// What feeds it, a socket or USB, makes its minus the 0 V, as a board's GND on USB. B- is 0.01 ohm from it.
	pins: [analog('A+', -50, -20), { ...analog('A-', -50, 20), reference: true }, analog('B+', 50, -20), analog('B-', 50, 20)],
	params: [
		{ key: 'a', label: 'Jumper A', unit: '', default: '5', choices: MB102_OUTPUT },
		{ key: 'b', label: 'Jumper B', unit: '', default: '5', choices: MB102_OUTPUT },
		{
			key: 'power',
			label: 'Power switch',
			unit: '',
			default: 'on',
			choices: [
				{ value: 'on', label: 'On' },
				{ value: 'off', label: 'Off' }
			]
		}
	]
});

registerPart({
	/** A motor driver on its board: see `l298n.ts`. */
	kind: L298N_KIND,
	box: { x: -60, y: -80, w: 120, h: 160 },
	body: { x: -40, y: -60, w: 80, h: 120 },
	pins: [
		analog('12V', -10, -80),
		analog('5V', 10, -80),
		analog('GND', 0, 80),
		...L298N_INPUTS.map((leg, i) => analog(leg, -60, -50 + 20 * i)),
		...L298N_OUTPUTS.map((leg, i) => analog(leg, 60, [-40, -20, 20, 40][i]))
	],
	params: [
		{
			key: 'regulator',
			label: '5V jumper',
			unit: '',
			default: 'fitted',
			choices: [
				{ value: 'fitted', label: 'Fitted' },
				{ value: 'removed', label: 'Removed' }
			],
			description: 'Fitted, the board makes 5 V from 12V, and 5V is an output.'
		}
	]
});

registerPart({
	/** Sixty-four LEDs on their rows and columns: see `led-matrix.ts`. */
	kind: LEDMATRIX_KIND,
	box: { x: -90, y: -90, w: 180, h: 180 },
	pins: [
		...Array.from({ length: 8 }, (_, i) => analog(`R${i + 1}`, -90, -70 + 20 * i)),
		...Array.from({ length: 8 }, (_, i) => analog(`C${i + 1}`, -70 + 20 * i, -90))
	],
	params: [{ key: 'imax', label: 'Rated current', unit: 'A', default: LEDMATRIX_RATED, min: 0, nonZero: true, description: 'Per LED.' }]
});

registerPart({
	/**
	 * An analog temperature sensor in a transistor's case, a TMP36 or an
	 * LM35. The temperature round it is set by hand, as a pot's wiper is:
	 * nothing here heats it. See `temperature.ts`.
	 */
	kind: TEMPERATURE_KIND,
	box: { x: -20, y: -30, w: 50, h: 60 },
	body: { x: -20, y: -20, w: 40, h: 40 },
	pins: [analog('VCC', 0, -30), analog('OUT', 30, 0), analog('GND', 0, 30)],
	params: [
		TEMPERATURE_PARTS,
		{
			key: 'celsius',
			label: 'Temperature',
			unit: '°C',
			default: 25,
			min: COLDEST,
			max: HOTTEST,
			plain: true,
			step: 1,
			knob: true
		}
	]
});

registerPart({
	/** A 4x4 membrane keypad: sixteen contacts, each across a row and a column. See `hands.ts`. */
	...handDef(KEYPAD_KIND),
	params: [
		{
			key: 'typed',
			label: 'Keys pressed in a run',
			unit: '',
			default: '',
			description: 'Pressed one after the other: 1234#. Empty: only by hand.'
		},
		{ key: 'at', label: 'First key at', unit: 's', default: 0.1, min: 0, advanced: true },
		{ key: 'hold', label: 'Held for', unit: 's', default: 0.1, min: 1e-3, advanced: true, description: 'And as long between two keys.' },
		{ ...BOUNCE, default: 5e-3 },
		{ key: 'r_on', label: 'Closed resistance', unit: 'Ω', default: 100, min: 0, nonZero: true, advanced: true, description: 'An estimate. The datasheet does not give it.' }
	]
});

registerPart({
	/** A KY-023: a stick on two 10 kΩ tracks, and a switch under it. See `hands.ts`. */
	...handDef(JOYSTICK_KIND),
	params: [
		{ key: 'x', label: 'X', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.01, knob: true, description: 'VRX rises to the right.' },
		{ key: 'y', label: 'Y', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.01, knob: true, description: 'VRY rises as the stick comes down.' },
		BOUNCE
	]
});

registerPart({
	/** A KY-040: an EC11 encoder, its two contacts pulled up on the board, and a switch in its shaft. See `hands.ts`. */
	...handDef(ENCODER_KIND),
	params: [
		{
			key: 'detents',
			label: 'Detents turned in a run',
			unit: '',
			default: 0,
			min: -1000,
			max: 1000,
			plain: true,
			step: 1,
			description: '20 a turn. Below 0: anticlockwise.'
		},
		{ key: 'at', label: 'Turned at', unit: 's', default: 0.1, min: 0, advanced: true },
		{ ...BOUNCE, max: 3e-3 }
	]
});

registerPart({
	/** An HC-SR501: a pyroelectric motion sensor. Its output is high for a time it is set to. See `hands.ts`. */
	...handDef(MOTION_KIND),
	params: [
		{ key: 'delay', label: 'Time high', unit: 's', default: 5, min: 0.3, max: 300, advanced: false, description: 'The left trimmer: 5–300 s.' },
		{
			key: 'repeat',
			label: 'Jumper',
			unit: '',
			default: 'H',
			choices: [
				{ value: 'H', label: 'H: more motion extends it' },
				{ value: 'L', label: 'L: once for each motion' }
			]
		},
		{ key: 'at', label: 'Motion at', unit: 's', default: 0, min: 0, advanced: true, description: '0: only by hand.' }
	]
});

const SERVO_PART = {
	/**
	 * A hobby servo, an SG90 or anything wired like one: ground, supply and
	 * signal, and a horn that turns to the angle the signal's pulses ask for.
	 *
	 * The engine measures the pulses and turns the horn (`servo` in
	 * repath-core); the supply sees a fixed load (`servo.ts`). The horn is
	 * drawn where the run has it, on the live layer.
	 */
	kind: SERVO_KIND,
	box: {
		x: SERVO_LEG_X,
		y: SERVO_SHAFT.y - SERVO_SCALE.outer,
		w: SERVO_SHAFT.x + SERVO_SCALE.outer - SERVO_LEG_X,
		h: SERVO_BODY.y + SERVO_BODY.h - (SERVO_SHAFT.y - SERVO_SCALE.outer)
	},
	body: {
		x: SERVO_BODY.x,
		y: SERVO_SHAFT.y - SERVO_SCALE.outer,
		w: SERVO_SHAFT.x + SERVO_SCALE.outer - SERVO_BODY.x,
		h: SERVO_BODY.y + SERVO_BODY.h - (SERVO_SHAFT.y - SERVO_SCALE.outer)
	},
	pins: SERVO_LEGS.map((leg, i) =>
		leg === 'SIG' ? digitalIn(leg, SERVO_LEG_X, servoLegY(i)) : analog(leg, SERVO_LEG_X, servoLegY(i))
	),
	params: []
};
registerPart(SERVO_PART);
/** The same case and wires, for the one that turns without end: see `../servo.ts`. */
registerPart({ ...SERVO_PART, kind: SERVO360_KIND });

registerPart({
	/**
	 * A small brushed DC motor, from four figures of its datasheet: see
	 * `motor.ts`. The defaults are the "130" motor of the Arduino kits, as
	 * Adafruit gives it (product 711), at its rated 6 V.
	 *
	 * No commutator: a real one's brushes make its current ripple and spark.
	 */
	kind: MOTOR_KIND,
	box: { x: -30, y: -MOTOR_RADIUS, w: 60, h: 2 * MOTOR_RADIUS },
	pins: [analog('plus', -30, 0), analog('minus', 30, 0)],
	params: [
		{
			key: 'load',
			label: 'Load',
			unit: 'mN·m',
			default: 0,
			min: 0,
			max: LOAD_MOST,
			plain: true,
			step: 0.1,
			knob: true,
			description: 'The torque that holds it back.'
		},
		{ key: 'voltage', label: 'Rated voltage', unit: 'V', default: 6, min: 0, nonZero: true },
		{ key: 'speed', label: 'No-load speed', unit: 'r/min', default: 9100, min: 0, nonZero: true, plain: true },
		{ key: 'current', label: 'No-load current', unit: 'A', default: 0.07, min: 0, nonZero: true },
		{ key: 'stall', label: 'Stall current', unit: 'A', default: 0.5, min: 0, nonZero: true },
		{ key: 'inductance', label: 'Inductance', unit: 'H', default: 5e-3, min: 0, nonZero: true, advanced: true, description: 'Not on most datasheets. About 5 mH for this size.' },
		{ key: 'spin_up', label: 'Spin-up time', unit: 's', default: 0.06, min: 0, nonZero: true, advanced: true, description: 'To 63% of its speed. About 60 ms for this size.' }
	]
});

// Its LEDs where row and column meet, unlit: the live layer lights them.
registerSymbol(LEDMATRIX_KIND, () => ({
	shapes: [
		{ kind: 'rect', x: -80, y: -80, w: 160, h: 160 },
		...Array.from({ length: 8 }, (_, i) => path(`M-90 ${-70 + 20 * i} H-80 M${-70 + 20 * i} -90 V-80`)),
		...MATRIX_LEDS.map(({ row, column }) => ({ kind: 'circle' as const, cx: -90 + 20 * Number(column.slice(1)), cy: -90 + 20 * Number(row.slice(1)), r: 6 }))
	],
	labels: [],
	icon: {
		shapes: [
			{ kind: 'rect', x: -32, y: -32, w: 64, h: 64 },
			...[-20, 0, 20].flatMap((y) => [-20, 0, 20].map((x) => ({ kind: 'circle' as const, cx: x, cy: y, r: 6 })))
		],
		labels: []
	}
}));
registerSymbol('temperature', () => thermometer('OUT'));
// A circle with an M in it, as every standard draws a
registerSymbol('motor', () => ({
	shapes: [path('M-30 0 H-18 M18 0 H30'), { kind: 'circle', cx: 0, cy: 0, r: MOTOR_RADIUS }],
	labels: [{ x: 0, y: 0.5, text: 'M', size: 14, anchor: 'middle' }]
}));
registerSymbol(RELAY_MODULE_KIND, (params) => relayModuleSymbol(String(params.start ?? 'open')));
for (const kind of [KEYPAD_KIND, JOYSTICK_KIND, ENCODER_KIND, MOTION_KIND, IR_REMOTE_KIND]) registerSymbol(kind, (params) => handSymbol(kind, params));
registerSymbol(SERVO_KIND, (params) => servoSymbol(params.horn !== 'live'));
registerSymbol(MB102_KIND, () => ({
	shapes: [
		{ kind: 'rect', x: -30, y: -30, w: 60, h: 60 },
		path('M-50 -20 H-30 M-50 20 H-30 M30 -20 H50 M30 20 H50')
	],
	labels: [
		{ x: -27, y: -19.5, text: 'A+', anchor: 'start', size: 7, fine: true },
		{ x: -27, y: 20.5, text: 'A-', anchor: 'start', size: 7, fine: true },
		{ x: 27, y: -19.5, text: 'B+', anchor: 'end', size: 7, fine: true },
		{ x: 27, y: 20.5, text: 'B-', anchor: 'end', size: 7, fine: true },
		{ x: 0, y: 0.5, text: 'MB102', anchor: 'middle', size: 12 }
	]
}));
registerSymbol(L298N_KIND, () => ({
	shapes: [
		{ kind: 'rect', x: -40, y: -60, w: 80, h: 120 },
		path('M-10 -80 V-60 M10 -80 V-60 M0 60 V80'),
		...L298N_INPUTS.map((_, i) => path(`M-60 ${-50 + 20 * i} H-40`)),
		...[-40, -20, 20, 40].map((y) => path(`M40 ${y} H60`))
	],
	labels: [
		...L298N_INPUTS.map((text, i) => ({ x: -37, y: -50 + 20 * i + 0.5, text, anchor: 'start' as const, size: 7, fine: true })),
		...L298N_OUTPUTS.map((text, i) => ({ x: 37, y: [-40, -20, 20, 40][i] + 0.5, text, anchor: 'end' as const, size: 7, fine: true })),
		{ x: -10, y: -53, text: '12V', anchor: 'middle', size: 7, fine: true },
		{ x: 10, y: -53, text: '5V', anchor: 'middle', size: 7, fine: true },
		{ x: 0, y: 53, text: 'GND', anchor: 'middle', size: 7, fine: true },
		{ x: 0, y: 0.5, text: 'L298N', anchor: 'middle', size: 12 }
	]
}));
registerSymbol(SERVO360_KIND, (params) => servoSymbol(params.horn !== 'live', true));

// The coil, its two LEDs and the flyback diode off VCC, and all of it back out at GND.
registerFlow(RELAY_MODULE_KIND, [
		['VCC', -1],
		['VCC', -1, ':PWR'],
		['VCC', -1, ':IN'],
		['VCC', 1, ':flyback'],
		['GND', 1, ':PWR'],
		['GND', 1, ':q'],
		['GND', 1, ':be'],
		['IN', -1, ':signal'],
		['COM', -1, ':no'],
		['NO', 1, ':no'],
		['COM', -1, ':nc'],
		['NC', 1, ':nc']
	]);
// Each side out of its regulator, the returns and the LED into the A- pin,
// and what the B side returns by way of its own.
registerFlow(MB102_KIND, [
	['A+', 1, ':A'],
	['B+', 1, ':B'],
	['A-', 1, ':5'],
	['A-', 1, ':3.3'],
	['A-', 1, ':PWR'],
	['A-', -1, ':gnd'],
	['B-', 1, ':gnd']
]);
// Each output's four ways, the logic and the LED off 5 V, what the inputs
// take, the enables' jumpers, and the regulator out of the motor supply.
registerFlow(L298N_KIND, [
	['12V', -1, ':is'],
	['12V', -1, ':rail'],
	['5V', -1, ':icc'],
	['5V', -1, ':PWR'],
	['5V', 1, ':reg'],
	['5V', -1, ':jENA'],
	['5V', -1, ':jENB'],
	['ENA', 1, ':jENA'],
	['ENB', 1, ':jENB'],
	['GND', 1, ':is'],
	['GND', 1, ':icc'],
	['GND', 1, ':PWR'],
	['GND', -1, ':amp:vm'],
	...L298N_INPUTS.flatMap((leg): Array<[string, number, string]> => [
		[leg, -1, `:${leg}`],
		['GND', 1, `:${leg}`]
	]),
	...L298N_OUTPUTS.flatMap((leg, i): Array<[string, number, string]> => [
		['12V', -1, `:${i + 1}h`],
		[leg, 1, `:${i + 1}h`],
		[leg, -1, `:${i + 1}l`],
		['GND', 1, `:${i + 1}l`],
		[leg, -1, `:${i + 1}up`],
		['12V', 1, `:${i + 1}up`],
		['GND', -1, `:${i + 1}dn`],
		[leg, 1, `:${i + 1}dn`]
	])
]);
// Each LED is a path of its own, from its column to its row.
registerFlow(LEDMATRIX_KIND, MATRIX_LEDS.flatMap(({ key, row, column }) => [
		[column, -1, `:${key}`],
		[row, 1, `:${key}`]
	] as Array<[pin: string, sign: number, series?: string]>), []);
// What it draws for itself, and what its output gives, out of the supply.
registerFlow('temperature', [
		['VCC', -1, ':rail'],
		['GND', 1, ':icc'],
		// And what a pull-up on its output sends in, which comes out at ground.
		['GND', -1, ':amp:vm'],
		['OUT', 1]
	]);
// Its load on the supply, a resistor from VCC to GND under its own name.
registerFlow('servo', [['VCC', -1], ['GND', 1]]);
registerFlow(SERVO360_KIND, [['VCC', -1], ['GND', 1]]);
registerFlow('motor', [['plus', -1], ['minus', 1]]);

registerPart({
	/** The display module on a TM1637 (`tm1637.ts`): CLK and DIO have the board's pull-ups. */
	kind: TM1637_KIND,
	box: { x: TM1637_BOARD.x, y: TM1637_BOARD.y, w: TM1637_BOARD.w, h: TM1637_LEG_Y - TM1637_BOARD.y },
	body: TM1637_BOARD,
	pins: TM1637_LEGS.map((leg, i) => {
		const [x, y] = [tm1637LegX(i), TM1637_LEG_Y];
		if (leg === 'CLK') return { ...digitalIn(leg, x, y), node: true };
		return leg === 'DIO' ? { ...digitalBoth(leg, x, y), node: true } : analog(leg, x, y);
	}),
	params: []
});

// The display module from the front: the board, the face of its digits and
// the header under it. The digits are painted on the live layer.
registerSymbol(TM1637_KIND, () => ({
	shapes: [
		rectShape(TM1637_BOARD),
		rectShape(TM1637_FACE),
		...TM1637_LEGS.map((_, i) => path(`M${tm1637LegX(i)} ${TM1637_LEG_Y} V${TM1637_BOARD.y + TM1637_BOARD.h}`))
	],
	labels: TM1637_LEGS.map((leg, i) => ({ x: tm1637LegX(i), y: TM1637_BOARD.y + TM1637_BOARD.h - 8, text: leg, size: 6.5, anchor: 'middle' as const, fine: true }))
}));

// The chip's own draw, and the board's two pull-ups.
registerFlow(TM1637_KIND, [
	['VCC', -1],
	['GND', 1],
	['VCC', -1, ':clk'],
	['CLK', 1, ':clk'],
	['VCC', -1, ':dio'],
	['DIO', 1, ':dio']
]);

registerPart({
	/** A 28BYJ-48 on its ULN2003 board (`stepper-motor.ts`). */
	kind: STEPPER_KIND,
	box: { x: STEPPER_LEG_X, y: STEPPER_BOARD.y, w: STEPPER_BOARD.x + STEPPER_BOARD.w - STEPPER_LEG_X, h: STEPPER_BOARD.h },
	body: STEPPER_BOARD,
	// All on the left side, the top and bottom ones too.
	pins: STEPPER_LEGS.map((leg, i) => ({ ...analog(leg, STEPPER_LEG_X, stepperLegY(i)), faces: 'x' as const })),
	params: []
});

// A stepper motor and its board as one box: the motor's shaft from above,
// with its flag painted on the live layer, and the board's header at the side.
registerSymbol(STEPPER_KIND, () => ({
	shapes: [
		rectShape(STEPPER_BOARD),
		{ kind: 'circle', cx: STEPPER_SHAFT.x, cy: STEPPER_SHAFT.y, r: STEPPER_SHAFT.radius },
		{ kind: 'circle', cx: STEPPER_SHAFT.x, cy: STEPPER_SHAFT.y, r: 4 },
		...STEPPER_LEGS.map((_, i) => path(`M${STEPPER_LEG_X} ${stepperLegY(i)} H${STEPPER_BOARD.x}`))
	],
	labels: [
		...STEPPER_LEGS.map((leg, i) => ({ x: STEPPER_BOARD.x + 3, y: stepperLegY(i) + 0.5, text: leg, size: 6.5, anchor: 'start' as const, fine: true })),
		{ x: STEPPER_SHAFT.x, y: STEPPER_BOARD.y + 20, text: '28BYJ-48', size: 6, anchor: 'middle' as const, fine: true }
	]
}));

// All it takes from VCC, then what each channel returns to GND and takes at its input.
registerFlow(STEPPER_KIND, [
	['VCC', -1],
	...[1, 2, 3, 4].flatMap((n): Array<[pin: string, sign: number, series?: string]> => [
		['GND', 1, `:be${n}`],
		['GND', 1, `:mid${n}`],
		['GND', -1, `:qb${n}:e`],
		[`IN${n}`, -1, `:in${n}`]
	])
]);

registerPart({
	/** A 38 kHz receiver of a remote's frames (`infrared.ts`). */
	kind: IR_RECEIVER_KIND,
	box: { x: IR_RECEIVER_BODY.x, y: IR_RECEIVER_BODY.y, w: IR_RECEIVER_BODY.w + 10, h: IR_RECEIVER_BODY.h },
	body: IR_RECEIVER_BODY,
	pins: [analog('VCC', 30, -20), analog('OUT', 30, 0), analog('GND', 30, 20)],
	params: []
});

registerPart({
	/** The remote of the kits, which every receiver hears. See `hands.ts`. */
	...handDef(IR_REMOTE_KIND),
	box: remote.body,
	params: [
		{
			key: 'typed',
			label: 'Keys pressed in a run',
			unit: '',
			default: '',
			description: 'Names with spaces between: 1 2 VOL+ PLAY. Empty: only by hand.'
		},
		{ key: 'at', label: 'First key at', unit: 's', default: 0.1, min: 0, advanced: true },
		{ key: 'hold', label: 'Held for', unit: 's', default: 0.1, min: 1e-3, advanced: true, description: 'And as long between two keys.' }
	]
});

// A receiver from the front: its lens, and its three legs at the side.
registerSymbol(IR_RECEIVER_KIND, () => ({
	shapes: [
		rectShape(IR_RECEIVER_BODY),
		{ kind: 'circle', cx: -7, cy: 0, r: 9 },
		...[-20, 0, 20].map((y) => path(`M20 ${y} H30`))
	],
	labels: [
		{ x: 18, y: -19.5, text: 'VCC', size: 6.5, anchor: 'end', fine: true },
		{ x: 18, y: 0.5, text: 'OUT', size: 6.5, anchor: 'end', fine: true },
		{ x: 18, y: 20.5, text: 'GND', size: 6.5, anchor: 'end', fine: true },
		{ x: -7, y: 20.5, text: 'IR', size: 7, anchor: 'middle', fine: true }
	]
}));

registerFlow(IR_RECEIVER_KIND, [
	['VCC', -1],
	['GND', 1],
	['VCC', -1, ':pull'],
	['OUT', 1, ':pull'],
	['OUT', -1, ':rx'],
	['GND', 1, ':rx']
]);
