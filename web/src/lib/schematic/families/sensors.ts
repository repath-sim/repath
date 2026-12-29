/**
 * The sensors' own code: see `../part-code.ts`. A new one goes here, with its
 * kind in `../board-loader.ts`.
 */

import { registerModule } from '$lib/breadboard/modules';
import { gasModule, sensorModule, touchModule, waterModule } from '$lib/breadboard/sensors';
import { later } from '$lib/i18n';
import { COMPARATOR, COMPARATOR_SENSORS, CONTACT_AT, sensedShare, thresholdOf } from '../comparator-sensors';
import { PAD_LED, TOUCH_KIND, TOUCH_SENSOR, WATER_KIND, WATER_SENSOR } from '../pad-sensors';
import { DS18B20_KIND, DS_HIGH, DS_LEGS, DS_LOW, DS_STANDBY, DS_SUPPLY, DS_SUPPLY_SLACK, DS_VOLTS_PER_DEGREE, dsDevice, dsSerial } from '../ds18b20';
import { logicFamily } from '../logic';
import { chipUnpowered, fed, lone, num, type Netlisting } from '../netlist';
import { pinKey } from '../nets';
import { registerNetlist } from '../part-code';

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
	registerModule(kind, head === 'gas' ? gasModule(legs) : sensorModule(head, legs));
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
registerModule(WATER_KIND, waterModule(['S', 'VCC', 'GND']));
registerModule(TOUCH_KIND, touchModule(['GND', 'VCC', 'IO']));
