/**
 * The netlists of four modules with a chip of their own: the OLED, the pixel
 * strip, the DHT sensors and the ultrasonic ranger. See `../part-code.ts`.
 *
 * Fetched for a circuit that has one, by the editor too: they are not among
 * what `../editor-parts.ts` has from the start.
 */

import { later } from '$lib/i18n';
import {
	DHT_HIGH,
	DHT_KIND,
	DHT_LEGS,
	DHT_LOW,
	DHT_OWN_PULL_UP,
	DHT_PULL_UP,
	DHT_SUPPLY,
	DHT_SUPPLY_SLACK,
	DHT_VOLTS_PER_UNIT,
	dhtDevice,
	dhtModel
} from '../dht22';
import { logicFamily } from '../logic';
import { chipUnpowered, num, str, type Netlisting } from '../netlist';
import { pinKey } from '../nets';
import { OLED_ASLEEP, OLED_KIND, OLED_LEGS, OLED_PULL_UP, OLED_SUPPLY, OLED_SUPPLY_SLACK, oledAddress, oledDevice } from '../oled';
import { registerNetlist } from '../part-code';
import { ULTRASONIC_KIND, ULTRASONIC_SUPPLY_CURRENT, ultrasonicDeviceName, VOLTS_PER_CM } from '../ultrasonic';
import { PIXEL_LEGS, PIXEL_QUIESCENT, PIXEL_SUPPLY, PIXELS_KIND, pixelCount, pixelsDevice } from '../ws2812';

/**
 * The engine's `i2c_oled`, on the microcontroller's bus as the LCD is. It
 * answers with a supply inside its limits, which two nets tell it, and with
 * lines that something holds high: here the pull-ups on the module. What it
 * draws is under the part's own name, by how many dots are lit.
 */
function oledModule(part: Netlisting): void {
	const { instance, name, schematic, connectivity, family, components, devices, bridges, warnings, analogOf, logicNet, restingVolts, closeSupply, warnOffBus } = part;
	const legNet = (leg: string) => connectivity.netOfPin.get(pinKey(instance.id, leg));
	const [high, low] = [restingVolts(legNet('VCC')), restingVolts(legNet('GND'))];
	const plus = analogOf(instance, 'VCC');
	const pullUps = () => {
		if (str(instance, 'pull_up', 'module') === 'none') return;
		for (const line of ['SDA', 'SCL']) {
			components.push({ type: 'resistor', name: `${name}:${line}`, a: plus, b: analogOf(instance, line), resistance: OLED_PULL_UP });
		}
	};
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(
			later('{name} is not powered: {reason} The screen stays dark and it does not answer on the bus.', { name, reason: unpowered })
		);
		// With only GND off, the lines are still pulled up, and with VCC on ground they are pulled down.
		if (high !== undefined) {
			const [firstComponent, firstDevice] = [components.length, devices.length];
			pullUps();
			// What the pull-ups carry still comes in at the module's legs.
			closeSupply(instance, OLED_LEGS, 'VCC', 'GND', null, firstComponent, firstDevice);
		}
		return;
	}
	if (high !== undefined && low !== undefined) {
		const volts = high - low;
		if (volts < OLED_SUPPLY.least - OLED_SUPPLY_SLACK || volts > OLED_SUPPLY.most) {
			warnings.push(
				later('{name} has a {volts} V supply and needs {least} V to {most} V. It does not answer.', {
					name,
					volts: Number(volts.toPrecision(3)),
					...OLED_SUPPLY
				})
			);
		}
	}
	const [firstComponent, firstDevice] = [components.length, devices.length];
	const minus = analogOf(instance, 'GND');
	components.push({ type: 'supply_current', name, plus, minus, current: OLED_ASLEEP });
	pullUps();
	// Volts, and not shares of a supply: this is what is measured. They are to
	// ground, so a module with its GND on another voltage has its supply copied there.
	let measured = plus;
	if (minus !== 'gnd') {
		measured = `${name}__supply`;
		components.push({ type: 'vcvs', name: `${name}:supply`, plus: measured, minus: 'gnd', control_plus: plus, control_minus: minus, gain: 1 });
	}
	const above = (limit: string, volts: number) => {
		const net = `${limit}_${instance.id}`;
		bridges.push({
			direction: 'to_digital',
			name: `${name}:${limit}`,
			node: measured,
			net,
			delay: 0,
			family: { ...logicFamily(family), v_ih: volts, v_il: volts - 0.05 }
		});
		return net;
	};
	devices.push({
		type: 'i2c_oled',
		name: oledDevice(name),
		address: oledAddress(instance.params.address),
		sda: logicNet(instance, 'SDA'),
		scl: logicNet(instance, 'SCL'),
		enough: above('enough', OLED_SUPPLY.least - OLED_SUPPLY_SLACK),
		over: above('over', OLED_SUPPLY.most + 0.05),
		draws: name
	});
	closeSupply(instance, OLED_LEGS, 'VCC', 'GND', null, firstComponent, firstDevice);
	warnOffBus(instance);
}

/**
 * The engine's `ws2812` on DIN and DOUT, and what it draws from its supply
 * under the part's own name: how much is for the colours it is sent.
 */
function pixelStrip(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, devices, warnings, analogOf, digitalOf, restingVolts, closeSupply } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} Its LEDs stay dark.', { name, reason: unpowered }));
		return;
	}
	const legNet = (leg: string) => connectivity.netOfPin.get(pinKey(instance.id, leg));
	const [high, low] = [restingVolts(legNet('VCC')), restingVolts(legNet('GND'))];
	if (high !== undefined && low !== undefined) {
		const volts = high - low;
		if (volts < PIXEL_SUPPLY.least || volts > PIXEL_SUPPLY.most) {
			warnings.push(
				later('{name} has a {volts} V supply and needs {least} V to {most} V. Its LEDs stay dark.', {
					name,
					volts: Number(volts.toPrecision(3)),
					least: PIXEL_SUPPLY.least,
					most: PIXEL_SUPPLY.most
				})
			);
		}
	}
	const [firstComponent, firstDevice] = [components.length, devices.length];
	const [plus, minus] = [analogOf(instance, 'VCC'), analogOf(instance, 'GND')];
	const count = pixelCount(instance.params);
	components.push({ type: 'supply_current', name, plus, minus, current: count * PIXEL_QUIESCENT });
	devices.push({
		type: 'ws2812',
		name: pixelsDevice(name),
		count,
		din: digitalOf(instance, 'DIN'),
		dout: digitalOf(instance, 'DOUT'),
		plus,
		minus,
		draws: name,
		wake: `wake_${instance.id}`
	});
	closeSupply(instance, [...PIXEL_LEGS, 'DOUT'], 'VCC', 'GND', null, firstComponent, firstDevice);
}

/**
 * The engine's `dht22` on DATA, which it reads with thresholds of its own
 * whatever else is on the net, and pulls low or lets go of: its highs are
 * the pull-ups'. What it draws is under the part's own name, and the air is
 * two sources' levels, which a hand can move during a run.
 */
function dhtSensor(part: Netlisting): void {
	const { instance, name, schematic, connectivity, family, components, devices, bridges, warnings, analogOf, digitalOf, restingVolts, closeSupply } = part;
	const legNet = (leg: string) => connectivity.netOfPin.get(pinKey(instance.id, leg));
	const [high, low] = [restingVolts(legNet('VCC')), restingVolts(legNet('GND'))];
	const pullUps = () => {
		const [a, b] = [analogOf(instance, 'VCC'), analogOf(instance, 'DATA')];
		const resistor = (part: string, resistance: number) =>
			components.push({ type: 'resistor', name: `${name}:${part}`, a, b, resistance });
		resistor('own_pullup', DHT_OWN_PULL_UP);
		if (str(instance, 'pull_up', 'module') === 'module') resistor('pullup', DHT_PULL_UP);
	};
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} It does not answer.', { name, reason: unpowered }));
		// With only GND off, DATA is still pulled up, and with VCC on ground it is pulled down.
		if (high !== undefined) {
			const [firstComponent, firstDevice] = [components.length, devices.length];
			pullUps();
			closeSupply(instance, DHT_LEGS, 'VCC', 'GND', null, firstComponent, firstDevice);
		}
		return;
	}
	if (high !== undefined && low !== undefined) {
		const volts = high - low;
		if (volts < DHT_SUPPLY.least - DHT_SUPPLY_SLACK || volts > DHT_SUPPLY.most) {
			warnings.push(
				later('{name} has a {volts} V supply and needs {least} V to {most} V. It does not answer.', {
					name,
					volts: Number(volts.toPrecision(3)),
					...DHT_SUPPLY
				})
			);
		}
	}
	const [firstComponent, firstDevice] = [components.length, devices.length];
	const [plus, minus, data] = ['VCC', 'GND', 'DATA'].map((leg) => analogOf(instance, leg));
	const sensor = dhtModel(instance.params);
	components.push({ type: 'supply_current', name, plus, minus, current: sensor.standby });
	pullUps();
	const air = (quantity: string, value: number) => {
		const node = `${name}__${quantity}`;
		components.push({
			type: 'voltage_source',
			name: `${name}:${quantity}`,
			plus: node,
			minus: 'gnd',
			waveform: { type: 'dc', value: value * DHT_VOLTS_PER_UNIT },
			ac_magnitude: 0,
			ac_phase: 0
		});
		return node;
	};
	const sense = `sense_${instance.id}`;
	bridges.push({
		direction: 'to_digital',
		name: `${name}:sense`,
		node: data,
		net: sense,
		delay: 0,
		family: { ...logicFamily(family), v_ih: DHT_HIGH, v_il: DHT_LOW },
		reference: [plus, minus]
	});
	devices.push({
		type: 'dht22',
		name: dhtDevice(name),
		sense,
		data: digitalOf(instance, 'DATA'),
		humidity: air('humidity', num(instance, 'humidity', 50)),
		temperature: air('temperature', num(instance, 'celsius', 24)),
		plus,
		minus,
		draws: name,
		wake: `wake_${instance.id}`,
		// The engine's default is the DHT22.
		...(sensor.model === 'dht22' ? {} : { model: sensor.model })
	});
	closeSupply(instance, DHT_LEGS, 'VCC', 'GND', null, firstComponent, firstDevice);
}

function ultrasonicSensor(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, devices, warnings, analogOf, digitalOf } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} There is no echo.', { name, reason: unpowered }));
		return;
	}
	const distance = `${name}__distance`;
	components.push(
		{
			type: 'supply_current',
			name,
			plus: analogOf(instance, 'VCC'),
			minus: analogOf(instance, 'GND'),
			current: ULTRASONIC_SUPPLY_CURRENT
		},
		{
			type: 'voltage_source',
			name: `${name}:distance`,
			plus: distance,
			minus: 'gnd',
			waveform: { type: 'dc', value: num(instance, 'distance', 50) * VOLTS_PER_CM },
			ac_magnitude: 0,
			ac_phase: 0
		}
	);
	devices.push({
		type: 'ultrasonic',
		name: ultrasonicDeviceName(name),
		trigger: digitalOf(instance, 'TRIG'),
		echo: digitalOf(instance, 'ECHO'),
		distance,
		wake: `wake_${instance.id}`
	});
}

registerNetlist(OLED_KIND, oledModule);
registerNetlist(PIXELS_KIND, pixelStrip);
registerNetlist(DHT_KIND, dhtSensor);
registerNetlist(ULTRASONIC_KIND, ultrasonicSensor);
