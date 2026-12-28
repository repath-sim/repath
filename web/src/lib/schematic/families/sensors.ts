/**
 * The sensors' own code: see `../part-code.ts`. A new one goes here, with its
 * kind in `../board-loader.ts`.
 */

import { later } from '$lib/i18n';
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
