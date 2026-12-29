/**
 * The sensors' own code: see `../part-code.ts`. A new one goes here, with its
 * kind in `../board-loader.ts`.
 */

import { registerModule } from '$lib/breadboard/modules';
import { sensedOn } from '$lib/breadboard/sensor-faces';
import { gasModule, sensorModule, touchModule, waterModule } from '$lib/breadboard/sensors';
import { later } from '$lib/i18n';
import { COMPARATOR, COMPARATOR_SENSORS, CONTACT_AT, sensedShare, thresholdOf, type ComparatorSensor } from '../comparator-sensors';
import { PAD_LED, TOUCH_KIND, TOUCH_SENSOR, WATER_KIND, WATER_SENSOR } from '../pad-sensors';
import { DS18B20_KIND, DS_HIGH, DS_LEGS, DS_LOW, DS_STANDBY, DS_SUPPLY, DS_SUPPLY_SLACK, DS_VOLTS_PER_DEGREE, dsDevice, dsSerial, DS_COLDEST, DS_HOTTEST } from '../ds18b20';
import { logicFamily } from '../logic';
import { chipUnpowered, fed, lone, num, type Netlisting } from '../netlist';
import { pinKey } from '../nets';
import { registerNetlist } from '../part-code';
import { type Shape, type SymbolGeometry, path, registerSymbol, thermometer } from '../symbols';
import { analog, digitalBoth, registerPart } from '../model';

// The engine's `ds18b20` on DQ, the same way as a DHT22: thresholds of its
// own, and low or let go. The pull-up is not in it. With VDD on ground it
// lives off DQ, and what it draws comes from there.
function ds18b20(part: Netlisting): void {
	const { instance, name, schematic, connectivity, family, components, devices, warnings, analogOf, digitalOf, restingVolts, closeSupply } = part;
	const chipBridges = part.bridges;
	const legNet = (leg: string) => connectivity.netOfPin.get(pinKey(instance.id, leg));
	const grounded = (leg: string) => connectivity.nets[legNet(leg) ?? -1]?.isGround === true;
	const parasite = grounded('VDD') && grounded('GND');
	const unpowered = parasite ? null : chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} It does not answer.', { name, reason: unpowered }));
		return;
	}
	const [high, low] = [restingVolts(legNet('VDD')), restingVolts(legNet('GND'))];
	if (!parasite && high !== undefined && low !== undefined) {
		const volts = high - low;
		if (volts < DS_SUPPLY.least - DS_SUPPLY_SLACK || volts > DS_SUPPLY.most) {
			warnings.push(
				later('{name} has a {volts} V supply and needs {least} V to {most} V. It does not answer.', {
					name,
					volts: Number(volts.toPrecision(3)),
					...DS_SUPPLY
				})
			);
		}
	}
	const bus = legNet('DQ');
	if (bus !== undefined && !lone(connectivity, instance, 'DQ') && !fed(bus, schematic, connectivity)) {
		warnings.push(later('{name} has no pull-up on DQ, so the bus is never high. Add 4.7 kΩ from DQ to the supply.', { name }));
	}
	const [firstComponent, firstDevice] = [components.length, devices.length];
	const [minus, data] = [analogOf(instance, 'GND'), analogOf(instance, 'DQ')];
	const plus = parasite ? data : analogOf(instance, 'VDD');
	const temperature = `${name}__temperature`;
	components.push(
		{ type: 'supply_current', name, plus, minus, current: DS_STANDBY },
		{
			type: 'voltage_source',
			name: `${name}:temperature`,
			plus: temperature,
			minus: 'gnd',
			waveform: { type: 'dc', value: num(instance, 'celsius', 24) * DS_VOLTS_PER_DEGREE },
			ac_magnitude: 0,
			ac_phase: 0
		}
	);
	const sense = `sense_${instance.id}`;
	chipBridges.push({
		direction: 'to_digital',
		name: `${name}:sense`,
		node: data,
		net: sense,
		delay: 0,
		family: { ...logicFamily(family), v_ih: DS_HIGH, v_il: DS_LOW }
	});
	devices.push({
		type: 'ds18b20',
		name: dsDevice(name),
		serial: dsSerial(instance.id, instance.params.serial),
		bits: num(instance, 'bits', 12),
		parasite,
		sense,
		data: digitalOf(instance, 'DQ'),
		temperature,
		plus,
		minus,
		draws: name,
		wake: `wake_${instance.id}`
	});
	closeSupply(instance, DS_LEGS, parasite ? 'DQ' : 'VDD', 'GND', null, firstComponent, firstDevice);
}

registerNetlist(DS18B20_KIND, ds18b20);

// The ten boards with an LM393: see `../comparator-sensors.ts`.
/** A source of 0 V between a module's VCC pin and the rest of it: its current is the module's. */
const supplyMeter = (name: string, plus: string, minus: string) => ({ type: 'voltage_source', name, plus, minus, waveform: { type: 'dc', value: 0 }, ac_magnitude: 0, ac_phase: 0 });

function comparatorModule(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, warnings, analogOf } = part;
	const sensor = COMPARATOR_SENSORS[instance.kind];
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} Its output is not driven.', { name, reason: unpowered }));
		return;
	}
	const [supply, gnd, out] = ['VCC', 'GND', sensor.output].map((pin) => analogOf(instance, pin));
	// Behind a source of 0 V, which reads all the board takes from its supply.
	const vcc = `${name}__vcc`;
	const [sensed, trim] = [sensor.legs.includes('AO') ? analogOf(instance, 'AO') : `${name}__sensed`, `${name}__trim`];
	const value = num(instance, sensor.key, 0);
	const contact = sensor.input === 'closes' || sensor.input === 'opens';
	const share = contact ? 0 : sensedShare(sensor, value);
	const closed = (value >= CONTACT_AT) === (sensor.input === 'closes');
	const over = contact ? COMPARATOR.top : COMPARATOR.top * (1 - share);
	const under = contact ? (closed ? COMPARATOR.closed : COMPARATOR.open) : COMPARATOR.top * share;
	const wiper = Math.min(Math.max(num(instance, 'threshold', thresholdOf(sensor)), 0.01), 0.99);
	const { hysteresis, on: r_on, off: r_off, led } = COMPARATOR;
	// The transistor is on while the first of these is over the second.
	const [plus, minus] = sensor.released === 'above' ? [trim, sensed] : [sensed, trim];
	components.push(
		supplyMeter(name, supply, vcc),
		{ type: 'resistor', name: `${name}:pull`, a: vcc, b: out, resistance: COMPARATOR.pull },
		{ type: 'switch', name: `${name}:q`, a: out, b: gnd, control_plus: plus, control_minus: minus, model: { v_on: hysteresis, v_off: -hysteresis, r_on, r_off, latch: true } },
		{ type: 'resistor', name: `${name}:over`, a: vcc, b: sensed, resistance: over },
		{ type: 'resistor', name: `${name}:under`, a: sensed, b: gnd, resistance: under },
		{ type: 'resistor', name: `${name}:pot1`, a: vcc, b: trim, resistance: COMPARATOR.pot * (1 - wiper) },
		{ type: 'resistor', name: `${name}:pot2`, a: trim, b: gnd, resistance: COMPARATOR.pot * wiper },
		// The LEDs are named for what the drawing and the boards ask after.
		{ type: 'resistor', name: `${name}:PWR`, a: vcc, b: gnd, resistance: led }
	);
	if (sensor.heater) components.push({ type: 'resistor', name: `${name}:heater`, a: vcc, b: gnd, resistance: sensor.heater });
	if (sensor.lit === 'low') components.push({ type: 'resistor', name: `${name}:DO`, a: vcc, b: out, resistance: led });
	else {
		// Lit while the output is high, and no load on it.
		const lamp = `${name}__lamp`;
		components.push(
			{ type: 'switch', name: `${name}:lamp`, a: vcc, b: lamp, control_plus: out, control_minus: gnd, model: { v_on: 2, v_off: 1.5, r_on: 1, r_off, latch: true } },
			{ type: 'resistor', name: `${name}:DO`, a: lamp, b: gnd, resistance: led }
		);
	}
}
for (const [kind, { head, legs }] of Object.entries(COMPARATOR_SENSORS)) {
	registerNetlist(kind, comparatorModule);
	registerModule(kind, { ...(head === 'gas' ? gasModule(legs) : sensorModule(head, legs)), sensed: sensedOn(kind) });
}

/** The nodes of VCC and GND, or null and a warning where the module has no supply. */
function supplied(part: Netlisting): [vcc: string, gnd: string] | null {
	const { instance, name, schematic, connectivity, warnings, analogOf } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (!unpowered) return [analogOf(instance, 'VCC'), analogOf(instance, 'GND')];
	part.leftDead();
	warnings.push(later('{name} is not powered: {reason} Its output is not driven.', { name, reason: unpowered }));
	return null;
}

// The water level board and the touch key: see `../pad-sensors.ts`.
function waterSensor(part: Netlisting): void {
	const { instance, name, components, analogOf } = part;
	const supply = supplied(part);
	if (!supply) return;
	const [pin, gnd] = supply;
	const vcc = `${name}__vcc`;
	const out = analogOf(instance, 'S');
	const share = WATER_SENSOR.full * Math.min(Math.max(num(instance, 'wetness', 0), 0), 1);
	// Over the resistor to ground, one that leaves that share on S.
	const over = share > 0 ? (WATER_SENSOR.low * (1 - share)) / share : 1e9;
	components.push(
		supplyMeter(name, pin, vcc),
		{ type: 'resistor', name: `${name}:over`, a: vcc, b: out, resistance: over },
		{ type: 'resistor', name: `${name}:low`, a: out, b: gnd, resistance: WATER_SENSOR.low },
		{ type: 'resistor', name: `${name}:PWR`, a: vcc, b: gnd, resistance: PAD_LED }
	);
}

function touchSensor(part: Netlisting): void {
	const { instance, name, components, analogOf } = part;
	const supply = supplied(part);
	if (!supply) return;
	const [pin, gnd] = supply;
	const vcc = `${name}__vcc`;
	const out = analogOf(instance, 'IO');
	const touched = num(instance, 'touched', 0) >= CONTACT_AT;
	const { on, off } = TOUCH_SENSOR;
	components.push(
		supplyMeter(name, pin, vcc),
		{ type: 'resistor', name: `${name}:high`, a: vcc, b: out, resistance: touched ? on : off },
		{ type: 'resistor', name: `${name}:low`, a: out, b: gnd, resistance: touched ? off : on },
		{ type: 'resistor', name: `${name}:OUT`, a: out, b: gnd, resistance: PAD_LED }
	);
}
registerNetlist(WATER_KIND, waterSensor);
registerNetlist(TOUCH_KIND, touchSensor);
registerModule(WATER_KIND, { ...waterModule(['S', 'VCC', 'GND']), sensed: sensedOn(WATER_KIND) });
registerModule(TOUCH_KIND, { ...touchModule(['GND', 'VCC', 'IO']), sensed: sensedOn(TOUCH_KIND) });

/** What a sensor's board senses, as short as its box takes. */
const SENSOR_WORDS: Record<ComparatorSensor['head'], string> = { gas: 'GAS', soil: 'SOIL', rain: 'RAIN', flame: 'FLAME', sound: 'SOUND', hall: 'HALL', reed: 'REED', line: 'LINE', obstacle: 'OBST', vibration: 'VIB' };

/**
 * The coil on the left, the changeover on the right, and the dashed line that
 * says the one works the other. `closed` is the coil pulled in, blade on NO:
 * the drawing passes that in during a run, the same way it moves a switch.
 * The contacts are named, since nothing else on the symbol says which of the
 * three is which.
 */
function comparatorSensorSymbol({ head, legs, output }: ComparatorSensor): SymbolGeometry {
	return sensorBoxSymbol({ word: SENSOR_WORDS[head], output, ao: legs.includes('AO'), comparator: true, lights: [-5, 5] });
}

/** A sensor's board: its comparator if it has one, what it senses and its LEDs. The word is all that tells one icon from the next. */
function sensorBoxSymbol({ word, output, ao, comparator, lights }: { word: string; output: string; ao: boolean; comparator: boolean; lights: readonly number[] }): SymbolGeometry {
	const box: Shape = { kind: 'rect', x: -30, y: -30, w: 60, h: 60 };
	const leads = path(`M-40 -20 H-30 M-40 20 H-30 M30 -20 H40${ao ? ' M30 20 H40' : ''}`);
	return {
		icon: { shapes: [box, leads], labels: [{ x: 0, y: 5, text: word, anchor: 'middle', size: 14 }] },
		shapes: [
			box,
			leads,
			...(comparator ? [path('M-5 -27 L6 -21.5 L-5 -16 Z')] : []),
			...lights.map((cx): Shape => ({ kind: 'circle', cx, cy: 22, r: 3 }))
		],
		labels: [
			{ x: -27, y: -17.5, text: 'VCC', anchor: 'start', size: 7, fine: true },
			{ x: -27, y: 22.5, text: 'GND', anchor: 'start', size: 7, fine: true },
			{ x: 27, y: -17.5, text: output, anchor: 'end', size: 7, fine: true },
			...(ao ? [{ x: 27, y: 22.5, text: 'AO', anchor: 'end' as const, size: 7, fine: true }] : []),
			// In the middle, where however the part is turned it stays.
			{ x: 0, y: 3, text: word, anchor: 'middle', size: 9, fine: true }
		]
	};
}

// The boards with an LM393: see `comparator-sensors.ts`.
registerPart({
	kind: 'gassensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20), analog('AO', 40, 20)],
	params: [
		{
			key: 'gas',
			label: 'Gas',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'watersensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('S', 40, -20)],
	params: [
		{
			key: 'wetness',
			label: 'Water level',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		}
	]
});

registerPart({
	kind: 'touchsensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('IO', 40, -20)],
	params: [
		{
			key: 'touched',
			label: 'Touch',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		}
	]
});

registerPart({
	kind: 'soilsensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20), analog('AO', 40, 20)],
	params: [
		{
			key: 'wetness',
			label: 'Wetness',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'rainsensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20), analog('AO', 40, 20)],
	params: [
		{
			key: 'wetness',
			label: 'Wetness',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'flamesensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20), analog('AO', 40, 20)],
	params: [
		{
			key: 'flame',
			label: 'Flame',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'soundsensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20), analog('AO', 40, 20)],
	params: [
		{
			key: 'sound',
			label: 'Sound',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'hallsensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20), analog('AO', 40, 20)],
	params: [
		{
			key: 'field',
			label: 'Magnetic field',
			unit: '',
			default: 0,
			min: -1,
			max: 1,
			description: 'Positive is a south pole in front of it.',
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.67, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'reedsensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20), analog('AO', 40, 20)],
	params: [
		{
			key: 'magnet',
			label: 'Magnet',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'linesensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20), analog('AO', 40, 20)],
	params: [
		{
			key: 'reflection',
			label: 'Reflection',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'obstaclesensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('OUT', 40, -20)],
	params: [
		{
			key: 'nearness',
			label: 'Nearness',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	kind: 'vibrationsensor',
	box: { x: -40, y: -30, w: 80, h: 60 },
	pins: [analog('VCC', -40, -20), analog('GND', -40, 20), analog('DO', 40, -20)],
	params: [
		{
			key: 'shaking',
			label: 'Shaking',
			unit: '',
			default: 0,
			min: 0,
			max: 1,
			knob: true
		},
		{ key: 'threshold', label: 'Trimmer', unit: '', default: 0.5, min: 0, max: 1, plain: true, step: 0.05 }
	]
});

registerPart({
	/**
	 * A DS18B20: it holds DQ low or lets go of it, and the pull-up on the bus,
	 * which is a part of its own, makes the highs. So DQ always has a node. The
	 * temperature round it is set by hand. The engine's `ds18b20` answers; see
	 * `ds18b20.ts`.
	 */
	kind: DS18B20_KIND,
	box: { x: -20, y: -30, w: 50, h: 60 },
	body: { x: -20, y: -20, w: 40, h: 40 },
	pins: [analog('VDD', 0, -30), { ...digitalBoth('DQ', 30, 0), node: true }, analog('GND', 0, 30)],
	params: [
		{
			key: 'celsius',
			label: 'Temperature',
			unit: '°C',
			default: 24,
			min: DS_COLDEST,
			max: DS_HOTTEST,
			plain: true,
			step: 1,
			knob: true
		},
		{
			key: 'bits',
			label: 'Resolution',
			unit: '',
			default: '12',
			choices: [
				{ value: '9', label: '9 bits (0.5 °C, 94 ms)' },
				{ value: '10', label: '10 bits (0.25 °C, 188 ms)' },
				{ value: '11', label: '11 bits (0.125 °C, 375 ms)' },
				{ value: '12', label: '12 bits (0.0625 °C, 750 ms)' }
			],
			description: 'At the start of a run. A sketch can change it.'
		},
		{
			key: 'serial',
			label: 'Serial number',
			unit: '',
			default: '',
			advanced: true,
			description: '12 hex digits. Empty: one of its own.'
		}
	]
});

// Pulses, for one that sends bits.
registerSymbol('ds18b20', () => thermometer('DQ', path('M0 -9 H3 V-14 H7 V-9 H10 V-14 H14 V-9 H17')));
for (const [kind, sensor] of Object.entries(COMPARATOR_SENSORS)) registerSymbol(kind, () => comparatorSensorSymbol(sensor));
registerSymbol(WATER_KIND, () => sensorBoxSymbol({ word: 'WATER', output: 'S', ao: false, comparator: false, lights: [0] }));
registerSymbol(TOUCH_KIND, () => sensorBoxSymbol({ word: 'TOUCH', output: 'IO', ao: false, comparator: false, lights: [0] }));
