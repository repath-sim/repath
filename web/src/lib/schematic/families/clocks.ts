/**
 * The clock modules: see `../part-code.ts` and `../rtc.ts`.
 */

import '$lib/breadboard/shapes/clocks';
import { later } from '$lib/i18n';
import { logicFamily } from '../logic';
import { chipUnpowered, lone, num, type Netlisting } from '../netlist';
import { pinKey } from '../nets';
import { registerNetlist } from '../part-code';
import { analog, digitalBoth, digitalOut, type ParamDef, registerPart } from '../model';
import { CLOCKS, CLOCK_COLDEST, CLOCK_HOTTEST, CLOCK_LEG_X, CLOCK_PULL_UP, CLOCK_SUPPLY_SLACK, DS1307_KIND, DS3231_KIND, clockBoard, clockDevice, clockLegY, type ClockKind } from '../rtc';
import { type SymbolGeometry, path, rectShape, registerSymbol } from '../symbols';

/**
 * The engine's `i2c_clock`, on the microcontroller's bus as the OLED is. It
 * answers with a supply inside its limits, which two nets tell it, and drives
 * SQW and 32K where something is on them.
 */
function clockModule(part: Netlisting): void {
	const { instance, name, schematic, connectivity, family, components, devices, bridges, warnings, analogOf, digitalOf, logicNet, restingVolts, closeSupply, warnOffBus } = part;
	const kind = instance.kind as ClockKind;
	const { legs, supply, current } = CLOCKS[kind];
	const legNet = (leg: string) => connectivity.netOfPin.get(pinKey(instance.id, leg));
	const [high, low] = [restingVolts(legNet('VCC')), restingVolts(legNet('GND'))];
	const plus = analogOf(instance, 'VCC');
	const pullUps = () => {
		for (const line of ['SDA', 'SCL']) {
			components.push({ type: 'resistor', name: `${name}:${line}`, a: plus, b: analogOf(instance, line), resistance: CLOCK_PULL_UP });
		}
	};
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} It does not answer.', { name, reason: unpowered }));
		// With only GND off, the lines are still pulled up, and with VCC on ground they are pulled down.
		if (high !== undefined) {
			const [firstComponent, firstDevice] = [components.length, devices.length];
			pullUps();
			closeSupply(instance, legs, 'VCC', 'GND', null, firstComponent, firstDevice);
		}
		return;
	}
	if (high !== undefined && low !== undefined) {
		const volts = high - low;
		if (volts < supply.least - CLOCK_SUPPLY_SLACK || volts > supply.most) {
			warnings.push(
				later('{name} has a {volts} V supply and needs {least} V to {most} V. It does not answer.', {
					name,
					volts: Number(volts.toPrecision(3)),
					...supply
				})
			);
		}
	}
	const [firstComponent, firstDevice] = [components.length, devices.length];
	const minus = analogOf(instance, 'GND');
	components.push({ type: 'supply_current', name, plus, minus, current });
	pullUps();
	// Volts to ground, as an OLED's.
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
	// An output nothing is on is not driven: at 32 kHz it would only cost time.
	const output = (leg: string) => ((legs as readonly string[]).includes(leg) && !lone(connectivity, instance, leg) ? digitalOf(instance, leg) : undefined);
	devices.push({
		type: 'i2c_clock',
		name: clockDevice(name),
		chip: kind,
		sda: logicNet(instance, 'SDA'),
		scl: logicNet(instance, 'SCL'),
		enough: above('enough', supply.least - CLOCK_SUPPLY_SLACK),
		over: above('over', supply.most + 0.05),
		temperature: num(instance, 'celsius', 25),
		sqw: output('SQW'),
		out_32k: output('32K')
	});
	closeSupply(instance, legs, 'VCC', 'GND', null, firstComponent, firstDevice);
	warnOffBus(instance);
}

/** A module from the front: the board with its chip, and the header down its left side. */
function clockSymbol(kind: ClockKind): SymbolGeometry {
	const board = clockBoard(kind);
	const { legs } = CLOCKS[kind];
	return {
		shapes: [
			rectShape(board),
			...legs.map((_, i) => path(`M${CLOCK_LEG_X} ${clockLegY(kind, i)} H${board.x}`))
		],
		labels: [
			...legs.map((leg, i) => ({ x: board.x + 3, y: clockLegY(kind, i) + 0.5, text: leg, size: 7, anchor: 'start' as const, fine: true })),
			{ x: 26, y: 0.5, text: kind.toUpperCase(), size: 12, anchor: 'middle' as const }
		]
	};
}

const CELSIUS: ParamDef = {
	key: 'celsius',
	label: 'Temperature',
	unit: '°C',
	default: 25,
	min: CLOCK_COLDEST,
	max: CLOCK_HOTTEST,
	plain: true,
	step: 1,
	knob: true,
	description: 'The DS3231 measures it.'
};

for (const kind of [DS1307_KIND, DS3231_KIND] as const) {
	const { legs } = CLOCKS[kind];
	const board = clockBoard(kind);
	registerNetlist(kind, clockModule);
	registerSymbol(kind, () => clockSymbol(kind));
	registerPart({
		/** The pull-ups on SDA and SCL are resistors in the circuit, as they are on the module. */
		kind,
		box: { x: CLOCK_LEG_X, y: board.y, w: board.x + board.w - CLOCK_LEG_X, h: board.h },
		body: board,
		pins: legs.map((leg, i) => {
			const y = clockLegY(kind, i);
			if (leg === 'SDA' || leg === 'SCL') return { ...digitalBoth(leg, CLOCK_LEG_X, y), node: true };
			// Open drain: it needs a node for whatever pulls it up.
			if (leg === 'SQW' || leg === '32K') return { ...digitalOut(leg, CLOCK_LEG_X, y), node: true };
			return analog(leg, CLOCK_LEG_X, y);
		}),
		params: kind === DS3231_KIND ? [CELSIUS] : []
	});
}
