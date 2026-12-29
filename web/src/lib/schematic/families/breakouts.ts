/**
 * The screens and the modules with a chip of their own: see `../part-code.ts`.
 */

import '$lib/breadboard/shapes/screens';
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
	dhtModel, DHT_BOARD, DHT_CASE, DHT_COLDEST, DHT_HOTTEST, DHT_LEG_Y, dhtLegX, dhtSlots
} from '../dht22';
import { logicFamily } from '../logic';
import { chipUnpowered, lone, num, str, type Netlisting } from '../netlist';
import { pinKey } from '../nets';
import { OLED_ASLEEP, OLED_KIND, OLED_LEGS, OLED_PULL_UP, OLED_SUPPLY, OLED_SUPPLY_SLACK, oledAddress, oledDevice, OLED_ADDRESSES, OLED_BOARD, OLED_COLOURS, OLED_DOTS, OLED_GLASS, OLED_LEG_Y, oledLegX } from '../oled';
import { registerNetlist } from '../part-code';
import { ULTRASONIC_KIND, ULTRASONIC_SUPPLY_CURRENT, ultrasonicDeviceName, VOLTS_PER_CM, DISTANCE_MOST_CM, NEAREST_CM, TRANSDUCERS, TRANSDUCER_RADIUS, ULTRASONIC_BOARD, ULTRASONIC_LEGS, ULTRASONIC_LEG_Y, ultrasonicLegX } from '../ultrasonic';
import { PIXEL_LEGS, PIXEL_QUIESCENT, PIXEL_SUPPLY, PIXELS_KIND, pixelCount, pixelsDevice, PIXELS_MOST, PIXEL_BOARD, PIXEL_LEG_X, PIXEL_OUT_X, type PixelParams, pixelLegY, symbolPixels } from '../ws2812';
import { DEFAULT_LCD_ADDRESS, LCD2004_KIND, LCD2004_PARALLEL_KIND, LCDS, LCD_ADDRESSES, LCD_BACKLIGHT_SERIES, LCD_BIAS, LCD_KIND, LCD_LEGS, LCD_PARALLEL_KIND, LCD_PARALLEL_LEGS, LCD_PULL_UP, type LcdModel, dotAt, lcdAddress, lcdLegY, lcdParallelLegX } from '../lcd';
import { ledDiodeModel } from '../led';
import { LCD_PARALLEL_SUPPLY_CURRENT, LCD_SUPPLY_CURRENT, MATRIX_SUPPLY_CURRENT } from '../supply';
import { DHT_PARTS, type Part, analog, digitalBoth, digitalIn, digitalOut, registerPart } from '../model';
import { DOT_RADIUS, MATRIX_BOARD, MATRIX_FACE, MATRIX_KIND, MATRIX_LEGS, MATRIX_LEG_X, MATRIX_OUT_X, MATRIX_SIZE, matrixDot, matrixLegY } from '../max7219';
import { type Shape, type SymbolGeometry, path, rectShape, registerSymbol, staggered } from '../symbols';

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

// The engine's `i2c_lcd`, built into the microcontroller whose TWI it is
// on. Which one that is the engine works out from the nets, so all this
// passes on is where SDA and SCL go; the drawing is what can say why a
// module is on no bus, so that is said here.
function backpackLcd(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, devices, warnings, analogOf, logicNet, solvedNode, warnOffBus, closeSupply } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(
			later('{name} is not powered: {reason} The screen stays dark and it does not answer on the bus.', { name, reason: unpowered })
		);
		return;
	}
	const lcdDevice = devices.length;
	const before = components.length;
	// The backpack's pull-ups, where a line is solved anyway. On a net with
	// logic alone there is nothing to solve: the engine holds it high itself.
	for (const line of ['SDA', 'SCL']) {
		const node = solvedNode(instance, line);
		if (node) {
			components.push({ type: 'resistor', name: `${name}:${line}`, a: analogOf(instance, 'VCC'), b: node, resistance: LCD_PULL_UP });
		}
	}
	devices.push({
		type: 'i2c_lcd',
		name,
		columns: LCDS[instance.kind as LcdModel].columns,
		lines: LCDS[instance.kind as LcdModel].lines,
		address: lcdAddress(instance.params.address),
		sda: logicNet(instance, 'SDA'),
		scl: logicNet(instance, 'SCL')
	});
	closeSupply(
		instance,
		LCD_LEGS,
		'VCC',
		'GND',
		LCD_SUPPLY_CURRENT,
		before,
		lcdDevice
	);
	warnOffBus(instance);
}

// The engine's `char_lcd`, on the nets of its own bus. The rest of the
// module is in the circuit: the ladder that biases the glass, from VDD
// down to VO, and the backlight's LEDs between A and K.
function parallelLcd(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, devices, warnings, glasses, analogOf, digitalOf, closeSupply } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} The screen stays dark.', { name, reason: unpowered }));
		return;
	}
	// The two mistakes a blank screen is made of.
	if (lone(connectivity, instance, 'VO')) warnings.push(later('{name}: VO is open, so nothing shows. Connect VO to a potentiometer between VDD and VSS.', { name }));
	if (lone(connectivity, instance, 'RW')) warnings.push(later('{name}: RW is open and reads high, so nothing is written. Connect RW to VSS.', { name }));
	const lcdDevice = devices.length;
	const before = components.length;
	const inside = `${name}.backlight`;
	components.push(
		{ type: 'resistor', name: `${name}:bias`, a: analogOf(instance, 'VDD'), b: analogOf(instance, 'VO'), resistance: LCD_BIAS },
		{ type: 'diode', name: `${name}:backlight`, anode: analogOf(instance, 'A'), cathode: inside, model: ledDiodeModel('white', Number.MAX_VALUE) },
		{ type: 'resistor', name: `${name}:series`, a: inside, b: analogOf(instance, 'K'), resistance: LCD_BACKLIGHT_SERIES }
	);
	glasses.push({ name, vdd: analogOf(instance, 'VDD'), vo: analogOf(instance, 'VO') });
	devices.push({
		type: 'char_lcd',
		name,
		columns: LCDS[instance.kind as LcdModel].columns,
		lines: LCDS[instance.kind as LcdModel].lines,
		rs: digitalOf(instance, 'RS'),
		rw: digitalOf(instance, 'RW'),
		e: digitalOf(instance, 'E'),
		data: Array.from({ length: 8 }, (_, bit) => digitalOf(instance, `D${bit}`))
	});
	closeSupply(instance, LCD_PARALLEL_LEGS, 'VDD', 'VSS', LCD_PARALLEL_SUPPLY_CURRENT, before, lcdDevice);
}

// The engine's `max7219`: an ordinary device on its three nets, so
// whatever drives them — the SPI, or shiftOut() on any pins — reaches it.
function matrixModule(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, devices, warnings, digitalOf, closeSupply } = part;
	const unpowered = chipUnpowered(instance, schematic, connectivity);
	if (unpowered) {
		part.leftDead();
		warnings.push(later('{name} is not powered: {reason} Its LEDs stay dark.', { name, reason: unpowered }));
		return;
	}
	const matrixDevice = devices.length;
	devices.push({
		type: 'max7219',
		name,
		din: digitalOf(instance, 'DIN'),
		clk: digitalOf(instance, 'CLK'),
		load: digitalOf(instance, 'CS'),
		dout: digitalOf(instance, 'DOUT')
	});
	closeSupply(
		instance,
		MATRIX_LEGS,
		'VCC',
		'GND',
		MATRIX_SUPPLY_CURRENT,
		components.length,
		matrixDevice
	);
}

registerNetlist(OLED_KIND, oledModule);
registerNetlist(PIXELS_KIND, pixelStrip);
registerNetlist(DHT_KIND, dhtSensor);
registerNetlist(ULTRASONIC_KIND, ultrasonicSensor);
registerNetlist(LCD_KIND, backpackLcd);
registerNetlist(LCD2004_KIND, backpackLcd);
registerNetlist(LCD_PARALLEL_KIND, parallelLcd);
registerNetlist(LCD2004_PARALLEL_KIND, parallelLcd);
registerNetlist(MATRIX_KIND, matrixModule);

/** A character LCD behind an I²C backpack, its four legs on the left. */
function lcdBackpack(kind: string): Part {
	const { board, legs } = LCDS[kind];
	return {
		kind,
		box: { x: legs, y: board.y, w: board.x + board.w - legs, h: board.h },
		body: board,
		pins: LCD_LEGS.map((leg, i) => (leg === 'SDA' || leg === 'SCL' ? digitalBoth(leg, legs, lcdLegY(i)) : analog(leg, legs, lcdLegY(i)))),
		params: [
			{
				key: 'address',
				label: 'I²C address',
				unit: '',
				default: DEFAULT_LCD_ADDRESS,
				choices: [...LCD_ADDRESSES],
				description: 'Set by the A0–A2 jumpers. Must match the program; usually 0x27 or 0x3F.'
			}
		]
	};
}

/** A character LCD on its own header of sixteen, along the bottom: the HD44780's bus, the contrast and the backlight. */
function lcdHeader(kind: string): Part {
	const { board, legs } = LCDS[kind];
	return {
		kind,
		box: { x: board.x, y: board.y, w: board.w, h: legs - board.y },
		body: board,
		pins: LCD_PARALLEL_LEGS.map((leg, i) => {
			const pin = leg === 'RS' || leg === 'RW' || leg === 'E' ? digitalIn : /^D\d$/.test(leg) ? digitalBoth : analog;
			// Down, at the ends of the header too, where a leg is farther to one side than below.
			return { ...pin(leg, lcdParallelLegX(i), legs), faces: 'y' as const };
		}),
		params: []
	};
}

/**
 * A character LCD as it sits on a bench: the board with its four mounting
 * holes, the bezel and the glass, and its header, on the left for a backpack's
 * and along the bottom for the module's own. Each character position is
 * outlined so that, unpowered, it still reads as a character display; what
 * lights them is painted on the live layer.
 */
const lcdSymbol = (lcd: LcdModel): SymbolGeometry => {
	const { board, bezel, glass, legs, columns, lines } = lcd;
	const inset = 6;
	// The icon has two or four rows of characters, too few to close up into a white bar.
	const rows = lines === 2 ? [-5, 5] : [-9, -3, 3, 9];
	const height = lines === 2 ? 6 : 4;
	return {
		shapes: [
			rectShape(board),
			rectShape(bezel),
			rectShape(glass),
			...[board.x + inset, board.x + board.w - inset].flatMap((cx) =>
				[board.y + inset, board.y + board.h - inset].map((cy) => ({ kind: 'circle' as const, cx, cy, r: 2.5 }))
			),
			...Array.from({ length: columns * lines }, (_, cell) => {
				const corner = dotAt(lcd, cell, 0, 0);
				const far = dotAt(lcd, cell, 7, 4);
				return { kind: 'rect' as const, x: corner.x, y: corner.y, w: far.x + lcd.size.x - corner.x, h: far.y + lcd.size.y - corner.y };
			}),
			...(lcd.parallel
				? LCD_PARALLEL_LEGS.map((_, i) => path(`M${lcdParallelLegX(i)} ${legs} V${board.y + board.h}`))
				: LCD_LEGS.map((_, i) => path(`M${legs} ${lcdLegY(i)} H${board.x}`)))
		],
		labels: lcd.parallel
			? LCD_PARALLEL_LEGS.map((leg, i) => ({ x: lcdParallelLegX(i), y: board.y + board.h - 9, text: leg, size: 5, anchor: 'middle' as const, fine: true }))
			: staggered(
					LCD_LEGS.map((leg, i) => ({ x: board.x + 4, y: lcdLegY(i) + 0.5, text: leg, size: 6.5, anchor: 'start' as const, fine: true })),
					7
				),
		icon: {
			shapes: [
				{ kind: 'rect', x: -34, y: -22, w: 74, h: 44 },
				{ kind: 'rect', x: -26, y: -14, w: 58, h: 28 },
				...rows.flatMap((y) => [-20, -12, -4, 4, 12, 20].map((x) => ({ kind: 'rect' as const, x, y: y - height / 2, w: 4, h: height, fill: true }))),
				path(lcd.parallel ? 'M-24 22 V30 M-10 22 V30 M4 22 V30 M18 22 V30 M32 22 V30' : 'M-42 -15 H-34 M-42 -5 H-34 M-42 5 H-34 M-42 15 H-34')
			],
			labels: []
		}
	};
};

/** An HC-SR04 seen from the front: the board, the two transducers and the header under them. */
function ultrasonicSymbol(): SymbolGeometry {
	const base = ULTRASONIC_BOARD.y + ULTRASONIC_BOARD.h;
	return {
		shapes: [
			rectShape(ULTRASONIC_BOARD),
			...TRANSDUCERS.flatMap(({ x, y }): Shape[] => [
				{ kind: 'circle', cx: x, cy: y, r: TRANSDUCER_RADIUS },
				{ kind: 'circle', cx: x, cy: y, r: TRANSDUCER_RADIUS - 5 }
			]),
			...ULTRASONIC_LEGS.map((_, i) => path(`M${ultrasonicLegX(i)} ${ULTRASONIC_LEG_Y} V${base}`))
		],
		labels: [
			...TRANSDUCERS.map(({ x, y, name }) => ({ x, y: y + 0.5, text: name, size: 8, anchor: 'middle' as const, fine: true })),
			...ULTRASONIC_LEGS.map((leg, i) => ({
				x: ultrasonicLegX(i),
				y: base - 6,
				text: leg,
				size: 6.5,
				anchor: 'middle' as const,
				fine: true,
				// Turned, a name runs along its leg: far enough in to clear the board's edge.
				onSide: { x: ultrasonicLegX(i), y: base - 9 }
			}))
		]
	};
}

/** A DHT22 from the front: the board, the case with its slots, and the header under it. */
function dhtSymbol(): SymbolGeometry {
	const base = DHT_BOARD.y + DHT_BOARD.h;
	return {
		shapes: [
			rectShape(DHT_BOARD),
			rectShape(DHT_CASE),
			...dhtSlots(DHT_CASE).map(rectShape),
			...DHT_LEGS.map((_, i) => path(`M${dhtLegX(i)} ${DHT_LEG_Y} V${base}`))
		],
		labels: DHT_LEGS.map((leg, i) => ({
			x: dhtLegX(i),
			y: base - 7,
			text: leg,
			size: 6,
			anchor: 'middle' as const,
			fine: true,
			// Turned, DATA only just fits between the case and the board's edge.
			onSide: { x: dhtLegX(i), y: base - 8 }
		}))
	};
}

/** An OLED module from the front: the board, the glass and where the dots are in it, and the header over it. */
function oledSymbol(): SymbolGeometry {
	return {
		shapes: [
			rectShape(OLED_BOARD),
			rectShape(OLED_GLASS),
			rectShape(OLED_DOTS),
			...OLED_LEGS.map((_, i) => path(`M${oledLegX(i)} ${OLED_LEG_Y} V${OLED_BOARD.y}`))
		],
		labels: OLED_LEGS.map((leg, i) => ({ x: oledLegX(i), y: OLED_BOARD.y + 9, text: leg, size: 6.5, anchor: 'middle' as const, fine: true }))
	};
}

/** Addressable LEDs from the front. What lights them is painted on the live layer. */
function pixelsSymbol(params: PixelParams): SymbolGeometry {
	const { spots, radius } = symbolPixels(params);
	const right = PIXEL_BOARD.x + PIXEL_BOARD.w;
	const label = (text: string, x: number, y: number, anchor: 'start' | 'end') => ({ x, y: y + 0.5, text, size: 5, anchor, fine: true });
	return {
		shapes: [
			rectShape(PIXEL_BOARD),
			...spots.map(({ x, y }) => ({ kind: 'circle' as const, cx: x, cy: y, r: radius })),
			...PIXEL_LEGS.map((_, i) => path(`M${PIXEL_LEG_X} ${pixelLegY(i)} H${PIXEL_BOARD.x}`)),
			path(`M${right} 0 H${PIXEL_OUT_X}`)
		],
		labels: [
			...staggered(
				PIXEL_LEGS.map((leg, i) => label(leg, PIXEL_BOARD.x + 2, pixelLegY(i), 'start')),
				5.5
			),
			label('DOUT', right - 2, 0, 'end')
		],
		icon: {
			shapes: [
				{ kind: 'rect', x: -34, y: -14, w: 68, h: 28 },
				...[-21, 0, 21].map((cx) => ({ kind: 'circle' as const, cx, cy: 0, r: 6 })),
				path('M-44 -8 H-34 M-44 0 H-34 M-44 8 H-34 M34 0 H44')
			],
			labels: []
		}
	};
}

registerPart({
	/**
	 * A 128×64 OLED with an SSD1306 on I²C. The pull-ups on SDA and SCL are
	 * resistors in the circuit, as they are on the module, so both always have
	 * a node. What it shows is painted from the run (`oled.ts`).
	 */
	kind: OLED_KIND,
	box: { x: OLED_BOARD.x, y: OLED_LEG_Y, w: OLED_BOARD.w, h: OLED_BOARD.y + OLED_BOARD.h - OLED_LEG_Y },
	body: OLED_BOARD,
	pins: OLED_LEGS.map((leg, i) =>
		leg === 'SDA' || leg === 'SCL'
			? { ...digitalBoth(leg, oledLegX(i), OLED_LEG_Y), node: true }
			: analog(leg, oledLegX(i), OLED_LEG_Y)
	),
	params: [
		{
			key: 'address',
			label: 'I²C address',
			unit: '',
			default: OLED_ADDRESSES[0],
			choices: OLED_ADDRESSES.map((value) => ({ value, label: value })),
			description: 'Set by a resistor on the back. Must match the program.'
		},
		{
			key: 'pull_up',
			label: 'Pull-ups on SDA and SCL',
			unit: '',
			default: 'module',
			choices: [
				{ value: 'module', label: '4.7 kΩ on the module' },
				{ value: 'none', label: 'None on the module' }
			]
		},
		{
			key: 'colour',
			label: 'Colour',
			unit: '',
			default: 'white',
			choices: [...OLED_COLOURS]
		}
	]
});

registerPart({
	/**
	 * WS2812B addressable LEDs: one, a strip or a ring, each LED's DOUT in the
	 * next one's DIN. VCC, DIN and GND at one end and DOUT at the other, for
	 * more of them. The colours are painted from the run (`ws2812.ts`).
	 */
	kind: PIXELS_KIND,
	box: { x: PIXEL_LEG_X, y: PIXEL_BOARD.y, w: PIXEL_OUT_X - PIXEL_LEG_X, h: PIXEL_BOARD.h },
	body: PIXEL_BOARD,
	pins: [
		...PIXEL_LEGS.map((leg, i) =>
			leg === 'DIN' ? digitalIn(leg, PIXEL_LEG_X, pixelLegY(i)) : analog(leg, PIXEL_LEG_X, pixelLegY(i))
		),
		digitalOut('DOUT', PIXEL_OUT_X, 0)
	],
	params: [
		{
			key: 'count',
			label: 'LEDs',
			unit: '',
			default: 8,
			min: 1,
			max: PIXELS_MOST,
			plain: true,
			step: 1,
			description: 'For more, connect DOUT to the DIN of the next part.'
		},
		{
			key: 'shape',
			label: 'Shape',
			unit: '',
			default: 'strip',
			choices: [
				{ value: 'strip', label: 'Strip' },
				{ value: 'ring', label: 'Ring' }
			]
		}
	]
});

registerPart({
	/**
	 * A DHT22 on its little board: the sensor holds or lets go of DATA, and a
	 * pull-up makes its highs, so DATA always has a node. The air round it is
	 * set by hand. The engine's `dht22` answers; see `dht22.ts`.
	 */
	kind: DHT_KIND,
	box: { x: DHT_BOARD.x, y: DHT_BOARD.y, w: DHT_BOARD.w, h: DHT_LEG_Y - DHT_BOARD.y },
	body: DHT_BOARD,
	pins: DHT_LEGS.map((leg, i) =>
		leg === 'DATA' ? { ...digitalBoth(leg, dhtLegX(i), DHT_LEG_Y), node: true } : analog(leg, dhtLegX(i), DHT_LEG_Y)
	),
	params: [
		DHT_PARTS,
		{
			key: 'celsius',
			label: 'Temperature',
			unit: '°C',
			default: 24,
			min: DHT_COLDEST,
			max: DHT_HOTTEST,
			plain: true,
			step: 1,
			knob: true
		},
		{
			key: 'humidity',
			label: 'Humidity',
			unit: '%',
			default: 50,
			min: 0,
			max: 100,
			plain: true,
			step: 1,
			knob: true
		},
		{
			key: 'pull_up',
			label: 'Pull-up on DATA',
			unit: '',
			default: 'module',
			choices: [
				{ value: 'module', label: '5.1 kΩ on the module' },
				{ value: 'none', label: 'None on the module' }
			],
			description: 'The sensor has 45 kΩ inside. Its manual asks for 5.1 kΩ outside.'
		}
	]
});

registerPart({
	/**
	 * An HC-SR04: a pulse on TRIG sends a burst of sound, and ECHO is high
	 * for as long as it took to come back. What is in front is set by hand.
	 * The engine's `ultrasonic` times both; see `ultrasonic.ts`.
	 */
	kind: ULTRASONIC_KIND,
	box: {
		x: ULTRASONIC_BOARD.x,
		y: ULTRASONIC_BOARD.y,
		w: ULTRASONIC_BOARD.w,
		h: ULTRASONIC_LEG_Y - ULTRASONIC_BOARD.y
	},
	body: ULTRASONIC_BOARD,
	pins: ULTRASONIC_LEGS.map((leg, i) => {
		const make = leg === 'TRIG' ? digitalIn : leg === 'ECHO' ? digitalOut : analog;
		return make(leg, ultrasonicLegX(i), ULTRASONIC_LEG_Y);
	}),
	params: [
		{
			key: 'distance',
			label: 'Distance',
			unit: 'cm',
			default: 50,
			min: NEAREST_CM,
			max: DISTANCE_MOST_CM,
			plain: true,
			step: 1,
			knob: true,
			description: 'Beyond 400 cm there is no echo.'
		}
	]
});

// The character LCDs of nearly every Arduino tutorial, 16×2 and 20×4. A
// module rather than a chip: the HD44780 controller and, on a backpack, the
// PCF8574 expander and the pull-ups on SDA and SCL are all on the board. What
// it shows is painted from the run (`lcd.ts`), from what the engine's
// controller holds.
registerPart(lcdBackpack(LCD_KIND));

registerPart(lcdBackpack(LCD2004_KIND));

registerPart(lcdHeader(LCD_PARALLEL_KIND));

registerPart(lcdHeader(LCD2004_PARALLEL_KIND));

registerPart({
	/**
	 * An 8×8 LED matrix on a MAX7219: the module of the Arduino SPI
	 * tutorials, and of LedControl.
	 *
	 * A module, like the LCD: the driver, its current-setting resistor and
	 * the matrix are all on the board, so the drawing is the board, its input
	 * header and DOUT for the next one in a chain. What it lights is painted
	 * from the run (`max7219.ts`).
	 */
	kind: MATRIX_KIND,
	box: { x: MATRIX_LEG_X, y: MATRIX_BOARD.y, w: MATRIX_OUT_X - MATRIX_LEG_X, h: MATRIX_BOARD.h },
	body: MATRIX_BOARD,
	pins: [
		...MATRIX_LEGS.map((leg, i) =>
			leg === 'VCC' || leg === 'GND'
				? analog(leg, MATRIX_LEG_X, matrixLegY(i))
				: digitalIn(leg, MATRIX_LEG_X, matrixLegY(i))
		),
		digitalOut('DOUT', MATRIX_OUT_X, 0)
	],
	params: []
});

registerSymbol(LCD_KIND, () => lcdSymbol(LCDS[LCD_KIND]));
registerSymbol(LCD2004_KIND, () => lcdSymbol(LCDS[LCD2004_KIND]));
registerSymbol(LCD_PARALLEL_KIND, () => lcdSymbol(LCDS[LCD_PARALLEL_KIND]));
registerSymbol(LCD2004_PARALLEL_KIND, () => lcdSymbol(LCDS[LCD2004_PARALLEL_KIND]));
// The matrix module from the front: the board, the black face of the
	// 1088AS with its sixty-four LEDs, the input header on the left and DOUT
	// on the right. What lights the dots is painted on the live layer.
registerSymbol(MATRIX_KIND, () => ({
	shapes: [
		rectShape(MATRIX_BOARD),
		rectShape(MATRIX_FACE),
		...Array.from({ length: MATRIX_SIZE * MATRIX_SIZE }, (_, i) => {
			const { x, y } = matrixDot(Math.floor(i / MATRIX_SIZE), i % MATRIX_SIZE);
			return { kind: 'circle' as const, cx: x, cy: y, r: DOT_RADIUS };
		}),
		...MATRIX_LEGS.map((_, i) => path(`M${MATRIX_LEG_X} ${matrixLegY(i)} H${MATRIX_BOARD.x}`)),
		path(`M${MATRIX_BOARD.x + MATRIX_BOARD.w} 0 H${MATRIX_OUT_X}`)
	],
	labels: [
		...staggered(
			MATRIX_LEGS.map((leg, i) => ({
				x: MATRIX_BOARD.x + 2,
				y: matrixLegY(i) + 0.5,
				text: leg,
				size: 5,
				anchor: 'start' as const,
				fine: true
			})),
			5.5
		),
		{
			x: MATRIX_BOARD.x + MATRIX_BOARD.w - 2,
			y: 0.5,
			text: 'DOUT',
			size: 5,
			anchor: 'end' as const,
			fine: true
		}
	],
	// Sixty-four rings close up into a grey square there; five dots a side do not.
	icon: {
		shapes: [
			{ kind: 'rect', x: -30, y: -30, w: 60, h: 60 },
			...[-20, -10, 0, 10, 20].flatMap((y) =>
				[-20, -10, 0, 10, 20].map((cx) => ({ kind: 'circle' as const, cx, cy: y, r: 2.8, fill: true }))
			),
			path('M-40 -20 H-30 M-40 -10 H-30 M-40 0 H-30 M-40 10 H-30 M-40 20 H-30 M30 0 H40')
		],
		labels: []
	}
}));
registerSymbol(ULTRASONIC_KIND, () => ultrasonicSymbol());
registerSymbol(DHT_KIND, () => dhtSymbol());
registerSymbol(OLED_KIND, () => oledSymbol());
registerSymbol(PIXELS_KIND, (params) => pixelsSymbol(params as PixelParams));
