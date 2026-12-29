/**
 * What a person needs to find a part, kept apart from what the engine needs
 * to simulate it.
 *
 * The catalog in `schematic/model.ts` says what a part *is*: pins, geometry,
 * parameters. This says what it is *called*: one line to recognise it by, and
 * the words somebody might type when they do not know our name for it — "pot"
 * is not a resistor to us yet, but "pull-up" and "ohm" are.
 */
export interface PartInfo {
	description: string;
	keywords: readonly string[];
}

export const PART_INFO: Readonly<Record<string, PartInfo>> = {
	resistor: {
		description: 'Fixed resistance, with tolerance and temperature drift',
		keywords: ['r', 'ohm', 'resistance', 'pull-up', 'pull-down', 'load', 'divider']
	},
	capacitor: {
		description: 'Stores charge; blocks DC, passes AC',
		keywords: ['c', 'cap', 'farad', 'filter', 'decoupling', 'bypass', 'timing']
	},
	bridge: {
		description: 'Four diodes in one case: AC in at the two ~, DC out at plus and minus',
		keywords: ['rectifier', 'diode bridge', 'graetz', 'full wave', 'ac to dc', 'power supply']
	},
	electrolytic: {
		description: 'Polarised capacitor. It fails reversed or above its voltage rating',
		keywords: ['c', 'cap', 'polarised capacitor', 'polarized capacitor', 'radial', 'can', 'filter', 'smoothing', 'reservoir']
	},
	inductor: {
		description: 'Stores energy in a magnetic field; resists changes in current',
		keywords: ['l', 'coil', 'henry', 'choke', 'filter']
	},
	varcap: {
		description: 'Capacitance set between a minimum and a maximum',
		keywords: ['variable capacitor', 'trimmer', 'tuning capacitor', 'varicap', 'air variable', 'radio', 'tank']
	},
	transformer: {
		description: 'Two coupled windings with a turns ratio; steps AC up or down',
		keywords: ['coupled inductors', 'mutual inductance', 'mains', 'isolation', 'step down', 'step up', 'winding', 'ratio', 'k']
	},
	fuse: {
		description: 'Opens permanently on sustained overcurrent',
		keywords: ['f', 'protection', 'overcurrent', 'blow', 'i2t', 'slow blow', 'fast acting', 'polyfuse']
	},
	switch: {
		description: 'SPST contacts, clicked or timed, with bounce',
		keywords: ['s', 'spst', 'slide', 'button', 'push-button', 'momentary', 'contact', 'bounce']
	},
	tilt: {
		description: 'Ball switch: open when tipped past 45°',
		keywords: ['sw-520d', 'sw520d', 'tilt', 'ball switch', 'vibration', 'angle', 'position', 'sensor']
	},
	dipswitch: {
		description: 'Four or eight switches in one package',
		keywords: ['dip', 'switch', 'bank', 'address', 'code', 'spst', 'ds-08']
	},
	pushbutton: {
		description: 'Momentary contacts: they change while held',
		keywords: ['button', 'push button', 'momentary', 'tactile', 'tact switch', 'no', 'nc', 'press']
	},
	potentiometer: {
		description: 'Resistance track with a wiper: an adjustable divider',
		keywords: ['pot', 'trimmer', 'trimpot', 'rheostat', 'variable resistor', 'wiper', 'volume', 'divider', 'knob']
	},
	ldr: {
		description: 'Resistance that falls with light: GL5528, 15 kΩ at 10 lx',
		keywords: ['ldr', 'photoresistor', 'light dependent resistor', 'photocell', 'gl5528', 'gl5516', 'cds', 'light sensor', 'light', 'lux', 'sensor', 'night light', 'dark']
	},
	thermistor: {
		description: 'Resistance that falls with temperature: MF52 or NTCLE100E3, or by R25 and B',
		keywords: ['ntc', 'thermistor', '3950', '10k ntc', 'temperature', 'thermometer', 'sensor', 'celsius', 'beta', 'heat']
	},
	crystal: {
		description: 'Quartz resonator, modelled as its motional arm and holder capacitance',
		keywords: ['xtal', 'quartz', 'resonator', 'oscillator', 'clock', '16mhz', '32.768khz', 'watch crystal']
	},
	spdt: {
		description: 'Changeover contacts: common to NC at rest, to NO when thrown',
		keywords: ['switch', 'slide', 'changeover', 'change-over', 'toggle switch', 'selector', 'no', 'nc', 'two way']
	},
	relay: {
		description: 'Coil with changeover contacts',
		keywords: ['coil', 'electromechanical', 'contactor', 'spdt', 'no', 'nc', 'flyback', 'k']
	},
	relaymodule: {
		description: 'One relay with its driver: a high on IN pulls it in',
		keywords: ['relay', 'module', 'ky-019', 'srd-05vdc', 'switch', 'driver']
	},
	mb102: {
		description: 'Breadboard power supply: each side 5 V, 3.3 V or off, 700 mA at most',
		keywords: ['mb102', 'power', 'supply', 'breadboard', 'psu', '5v', '3.3v', 'regulator', 'ywrobot']
	},
	l298n: {
		description: 'Dual H-bridge on a board: two DC motors or one stepper, up to 2 A each, with a 5 V regulator',
		keywords: ['l298n', 'l298', 'h-bridge', 'motor driver', 'motor', 'driver', 'robot', 'stepper', 'pwm']
	},
	gassensor: {
		description: 'MQ-2 gas sensor on an LM393 board: DO goes low with gas, AO rises. Its heater takes 170 mA',
		keywords: ['gas', 'smoke', 'mq-2', 'mq2', 'lpg', 'methane', 'butane', 'air', 'lm393']
	},
	watersensor: {
		description: 'Traces and a transistor: S rises as the water does',
		keywords: ['water', 'level', 'liquid', 'depth', 'tank', 'leak']
	},
	touchsensor: {
		description: 'Capacitive touch key: IO is high while the pad is touched',
		keywords: ['touch', 'capacitive', 'ttp223', 'ttp223b', 'pad']
	},
	soilsensor: {
		description: 'Soil moisture probe on an LM393 board: DO goes low when wet, AO falls',
		keywords: ['soil', 'moisture', 'humidity', 'fc-28', 'yl-69', 'lm393', 'plant', 'irrigation']
	},
	rainsensor: {
		description: 'Rain plate on an LM393 board: DO goes low when wet, AO falls',
		keywords: ['rain', 'water', 'drop', 'yl-83', 'fc-37', 'lm393', 'weather']
	},
	flamesensor: {
		description: 'Infrared flame detector on an LM393 board: DO goes high on a flame',
		keywords: ['flame', 'fire', 'infrared', 'ky-026', 'lm393']
	},
	soundsensor: {
		description: 'Microphone on an LM393 board: DO goes high on a sound',
		keywords: ['sound', 'microphone', 'mic', 'noise', 'clap', 'ky-037', 'ky-038', 'lm393']
	},
	hallsensor: {
		description: 'Linear Hall sensor on an LM393 board: DO goes high near a south pole',
		keywords: ['hall', 'magnet', 'magnetic', '49e', 'ss49e', 'ky-024', 'lm393']
	},
	reedsensor: {
		description: 'Reed switch on an LM393 board: DO goes high near a magnet',
		keywords: ['reed', 'magnet', 'door', 'ky-025', 'lm393']
	},
	linesensor: {
		description: 'Reflective sensor on an LM393 board: DO goes low on a surface that reflects',
		keywords: ['line', 'follower', 'tracking', 'tcrt5000', 'infrared', 'reflective', 'lm393', 'robot']
	},
	obstaclesensor: {
		description: 'Infrared obstacle detector: OUT goes low with something close',
		keywords: ['obstacle', 'proximity', 'infrared', 'avoidance', 'fc-51', 'ky-032', 'lm393', 'robot']
	},
	vibrationsensor: {
		description: 'Vibration switch on an LM393 board: DO goes high while shaken',
		keywords: ['vibration', 'shake', 'shock', 'knock', 'sw-420', 'lm393']
	},
	ledmatrix: {
		description: 'Bare 8×8 red LED matrix: eight rows, eight columns, no driver',
		keywords: ['1088as', 'led matrix', 'matrix', '8x8', 'dot matrix', 'rows', 'columns', 'multiplex', 'display']
	},
	lamp: {
		description: 'Filament bulb rated in volts and watts',
		keywords: ['bulb', 'light', 'incandescent', 'filament', 'indicator', 'torch']
	},
	buzzer: {
		description: 'Piezo: passive for tone(), or active at 2.4 kHz',
		keywords: ['piezo', 'buzzer', 'speaker', 'beeper', 'sound', 'tone', 'notone', 'melody', 'audio', 'beep', 'transducer', 'active', 'passive', 'alarm']
	},
	port: {
		description: 'Block terminal: each port is a pin on the box',
		keywords: ['terminal', 'pin', 'io', 'label', 'net']
	},
	probe: {
		description: 'Names a net so the scope can plot it',
		keywords: ['measure', 'label', 'scope', 'net', 'test point', 'marker']
	},
	ground: {
		description: '0 V reference for all voltages',
		keywords: ['gnd', '0v', 'earth', 'common', 'reference']
	},
	label: {
		description: 'Joins every point with the same name, with no wire',
		keywords: ['net label', 'net name', 'name', 'tag', 'flag', 'global', 'connect', 'join']
	},
	supply: {
		description: 'Fixed voltage rail (VCC, +5 V); one net per name',
		keywords: ['vcc', 'vdd', 'rail', 'power', 'battery', 'dc', '+5v']
	},
	vsource: {
		description: 'DC, sine, square or pulse voltage, with an AC magnitude for sweeps',
		keywords: ['v', 'battery', 'signal', 'sine', 'square', 'pulse', 'ac', 'dc']
	},
	generator: {
		description: 'Bench instrument: sine, square, triangle or ramp from 50 Ω',
		keywords: ['signal generator', 'function generator', 'waveform', 'sine', 'square', 'triangle', 'sawtooth', 'awg', 'instrument']
	},
	psu: {
		description: 'Bench instrument: voltage with a current limit, one or two channels',
		keywords: ['bench supply', 'power supply', 'psu', 'dc source', 'lab supply', 'current limit', 'cv', 'cc', 'instrument']
	},
	multimeter: {
		description: 'Volts, amperes, ohms and continuity, as a real meter loads them',
		keywords: ['dmm', 'voltmeter', 'ammeter', 'ohmmeter', 'continuity', 'meter', 'tester', 'measure', 'instrument']
	},
	isource: {
		description: 'DC, sine, square or pulse current',
		keywords: ['i', 'current', 'bias', 'constant current', 'generator']
	},
	cccs: {
		description: 'SPICE F: current = gain × current in a voltage source',
		keywords: ['f', 'cccs', 'dependent', 'controlled', 'current mirror', 'current gain', 'beta', 'macromodel']
	},
	ccvs: {
		description: 'SPICE H: voltage = transresistance × current in a voltage source',
		keywords: ['h', 'ccvs', 'dependent', 'controlled', 'transresistance', 'transimpedance', 'macromodel']
	},
	battery: {
		description: 'Cell or stack, with internal resistance',
		keywords: ['cell', 'bt', '9v', 'aa', 'aaa', 'lipo', 'alkaline', 'coin cell', 'power']
	},
	diode: {
		description: 'Conducts one way; rectifier, Schottky and Zener presets',
		keywords: ['d', 'rectifier', 'zener', 'schottky', 'zener 3v3', 'zener 5v1', 'zener 9v1', 'zener 12v', 'clamp', 'regulator']
	},
	led: {
		description: 'Lights with its current; burns out above its rating',
		keywords: ['light', 'indicator', 'lamp', 'diode', 'red', 'green', 'blue', 'infrared', 'ir']
	},
	bicolour: {
		description: 'Red with the current one way, green with it the other; burns out above its rating',
		keywords: ['light', 'indicator', 'diode', 'bicolour', 'bicolor', 'dual', 'two colour']
	},
	rgbled: {
		description: 'Red, green and blue LEDs in one 5 mm lens, common cathode or anode',
		keywords: ['rgb', 'rgb led', 'led', 'colour', 'color', 'multicolour', 'multicolor', 'common cathode', 'common anode', 'light', 'red', 'green', 'blue', 'ky-016']
	},
	photodiode: {
		description: 'Current in proportion to light: BPW34, 75 µA at 1 klx',
		keywords: ['photodiode', 'bpw34', 'light sensor', 'light', 'lux', 'sensor', 'pin diode', 'transimpedance', 'optical', 'solar']
	},
	phototransistor: {
		description: 'Transistor worked by light: TEPT5600, 350 µA at 100 lx',
		keywords: ['phototransistor', 'photo transistor', 'tept5600', 'temt6000', 'light sensor', 'light', 'lux', 'sensor', 'optical']
	},
	display7: {
		description: 'Seven LED segments and a decimal point, common anode or cathode',
		keywords: ['seven segment', '7seg', 'digit', 'display', 'number', 'readout']
	},
	display7x4: {
		description: 'Four multiplexed digits on shared segment pins',
		keywords: ['seven segment', '7seg', 'multiplexed', 'multiplex', 'clock', 'four digit', '4 digit', 'display', 'readout']
	},
	bargraph: {
		description: 'Ten LEDs in a row, every anode and cathode brought out',
		keywords: ['bar graph', 'led bar', 'level meter', 'vu', 'ladder', 'display', 'indicator']
	},
	lcd2004: {
		description: '20×4 characters on an I²C backpack: GND, VCC, SDA, SCL',
		keywords: [
			'lcd', '2004', '20x4', 'i2c lcd', 'lcd i2c', 'pcf8574', 'hd44780', 'liquidcrystal',
			'liquidcrystal_i2c', 'character display', 'display', 'text', 'screen'
		]
	},
	lcd1602_parallel: {
		description: '16×2 characters on their own 16 pins: HD44780, with contrast and backlight',
		keywords: ['lcd', '1602', '16x2', '1602a', 'qapass', 'hd44780', 'liquidcrystal', 'parallel lcd', 'character display', 'display', 'text', 'screen', 'arduino kit']
	},
	lcd2004_parallel: {
		description: '20×4 characters on their own 16 pins: HD44780, with contrast and backlight',
		keywords: ['lcd', '2004', '20x4', '2004a', 'hd44780', 'liquidcrystal', 'parallel lcd', 'character display', 'display', 'text', 'screen']
	},
	lcd1602: {
		description: '16×2 characters on an I²C backpack: GND, VCC, SDA, SCL',
		keywords: [
			'lcd', '1602', '16x2', 'i2c lcd', 'lcd i2c', 'pcf8574', 'hd44780', 'liquidcrystal',
			'liquidcrystal_i2c', 'character display', 'display', 'text', 'screen'
		]
	},
	ssd1306: {
		description: '128×64 dots on I²C, 0.96 inch: GND, VCC, SCL, SDA',
		keywords: [
			'oled', 'ssd1306', '128x64', '0.96', 'i2c oled', 'oled i2c', 'adafruit ssd1306', 'gfx', 'graphic', 'graphics',
			'display', 'screen', 'text', 'pixel'
		]
	},
	ds1307: {
		description: 'Keeps the date and time on I²C: GND, VCC, SDA, SCL, SQW',
		keywords: ['rtc', 'ds1307', 'clock', 'real time clock', 'time', 'date', 'calendar', 'tiny rtc', 'rtclib', 'i2c']
	},
	ds3231: {
		description: 'An accurate clock with alarms and a thermometer on I²C: 32K, SQW, SCL, SDA, VCC, GND',
		keywords: ['rtc', 'ds3231', 'zs-042', 'clock', 'real time clock', 'time', 'date', 'calendar', 'alarm', 'rtclib', 'i2c']
	},
	counter: {
		description: 'Reads the frequency or the period of a signal, as a bench counter does',
		keywords: ['frequency', 'period', 'hertz', 'counter', 'tachometer', 'gfc-8010h', 'instrument']
	},
	wattmeter: {
		description: 'Reads the power a load takes, with volts, amperes and power factor',
		keywords: ['power', 'watt', 'power meter', 'power factor', 'energy', 'wt310', 'instrument']
	},
	pattern: {
		description: 'Eight digital lines and a clock that play the steps you set, to feed a chip under test',
		keywords: ['pattern', 'pattern generator', 'digital', 'stimulus', 'word generator', 'sequence', 'test vector', 'instrument']
	},
	tracer: {
		description: 'Draws the characteristic curves of the transistor or diode on its leads C, B and E',
		keywords: ['curve tracer', 'iv curve', 'characteristic curves', 'transistor tester', 'hfe', 'beta', 'output curves', 'dca75', 'instrument']
	},
	i2c_master: {
		description: 'Sends the I²C transfer you type and shows what comes back, with no program',
		keywords: ['i2c', 'iic', 'twi', 'master', 'bus', 'debugger', 'aardvark', 'bus pirate', 'sda', 'scl', 'instrument']
	},
	spi_master: {
		description: 'Sends the SPI bytes you type and shows what comes back, with no program',
		keywords: ['spi', 'master', 'bus', 'debugger', 'aardvark', 'bus pirate', 'mosi', 'miso', 'sck', 'instrument']
	},
	max7219: {
		description: '8×8 red LEDs over SPI: VCC, GND, DIN, CS, CLK. DOUT chains the next.',
		keywords: [
			'max7219', 'led matrix', 'matrix', '8x8', 'dot matrix', 'spi', 'ledcontrol', '1088as',
			'display', 'max7221'
		]
	},
	irreceiver: {
		description: 'A 38 kHz infrared receiver: OUT, GND, VCC. OUT goes low while it sees the remote. NEC frames.',
		keywords: ['vs1838b', 'vs1838', 'tsop38238', 'tsop', 'hx1838', 'ky-022', 'infrared', 'ir', 'irremote', 'receiver']
	},
	irremote: {
		description: 'The 21-key remote of the kits. Press its keys during a run. Every IR receiver hears it.',
		keywords: ['remote control', 'infrared', 'ir', 'nec', 'hx1838', 'car mp3', 'irremote', 'keys']
	},
	stepper: {
		description: 'A 5 V stepper motor on its ULN2003 board: IN1 to IN4, VCC, GND. 4096 half steps a turn.',
		keywords: ['28byj-48', '28byj48', 'uln2003', 'stepper', 'step motor', 'unipolar', 'stepper library', 'accelstepper', 'motor']
	},
	tm1637: {
		description: 'Four digits and a colon on a TM1637: CLK, DIO, VCC, GND.',
		keywords: ['tm1637', 'tm1637display', '7-segment', 'seven segment', '4 digit', 'digits', 'clock', 'display']
	},
	ws2812: {
		description: 'WS2812B colour LEDs on one data wire: one, a strip or a ring of up to 60. DOUT chains the next.',
		keywords: [
			'ws2812', 'ws2812b', 'ws2811', 'sk6812', 'neopixel', 'addressable', 'rgb', 'rgb led', 'led strip', 'strip',
			'ring', 'pixel', 'fastled', 'colour', 'color', 'display'
		]
	},
	servo: {
		description: 'Hobby servo (SG90): 544–2400 µs pulses on SIG set 0–180°',
		keywords: ['servo', 'sg90', 'mg90', 'motor', 'rc servo', 'hobby servo', 'pwm', 'angle', 'horn', 'actuator']
	},
	servo360: {
		description: 'Continuous rotation servo (FS90R): a 1.5 ms pulse on SIG stops it, longer turns counterclockwise, shorter clockwise',
		keywords: ['servo', 'continuous servo', 'continuous rotation', '360', 'fs90r', 'sg90', 'wheel', 'robot', 'drive', 'motor', 'pwm']
	},
	motor: {
		description: 'Brushed DC motor, from the rated voltage, no-load speed and currents of its datasheet',
		keywords: ['dc motor', 'motor', 'fan', '130', 'brushed', 'gearmotor', 'rpm', 'h-bridge', 'actuator', 'flyback']
	},
	keypad: {
		description: 'Matrix of 16 keys on 8 wires: a key joins its row and its column',
		keywords: ['keypad', '4x4', 'membrane', 'matrix keypad', 'keyboard', 'keys', 'button', 'digits', 'code lock', '27899']
	},
	joystick: {
		description: 'Thumb stick on two 10 kΩ tracks, with a push switch',
		keywords: ['joystick', 'ky-023', 'ky023', 'thumbstick', 'analog stick', 'gamepad', 'ps2', 'axis', 'potentiometer', 'xy']
	},
	encoder: {
		description: 'Endless knob: two contacts, a quarter step apart, 20 detents a turn, and a push switch',
		keywords: ['rotary encoder', 'encoder', 'ky-040', 'ky040', 'ec11', 'knob', 'quadrature', 'dial', 'detent', 'incremental']
	},
	motion: {
		description: 'Motion sensor: OUT is at 3.3 V for a set time after motion',
		keywords: ['pir', 'hc-sr501', 'hcsr501', 'motion', 'movement', 'presence', 'infrared', 'pyroelectric', 'alarm', 'sensor']
	},
	ultrasonic: {
		description: 'Ultrasonic distance sensor: 10 µs on TRIG, then 58 µs of ECHO for each cm, 2–400 cm',
		keywords: ['hc-sr04', 'hcsr04', 'ultrasonic', 'sonar', 'distance', 'ping', 'range', 'sensor', 'echo', 'trigger']
	},
	dht22: {
		description: 'Humidity and temperature on one data wire: 40 bits each time it is asked, at most once in 2 s',
		keywords: [
			'dht22', 'dht', 'am2302', 'humidity', 'temperature', 'hygrometer', 'thermometer', 'sensor', 'weather', 'climate',
			'celsius', 'one-wire', 'single bus'
		]
	},
	ds18b20: {
		description: 'Digital thermometer on a 1-Wire bus: 9 to 12 bits, −55 to 125 °C, many on one wire',
		keywords: ['ds18b20', '18b20', 'dallas', 'onewire', '1-wire', 'one-wire', 'thermometer', 'temperature', 'sensor', 'celsius', 'heat', 'to-92']
	},
	temperature: {
		description: 'Analog temperature sensor: TMP36 or LM35, 10 mV for each °C on OUT',
		keywords: ['tmp35', 'thermometer', 'temperature', 'sensor', 'celsius', 'heat', 'to-92']
	},
	nmos: {
		description: 'N-channel MOSFET, Shichman-Hodges',
		keywords: ['mosfet', 'fet', 'transistor', 'n-channel', 'switch', '2n7000', 'logic level', 'power mosfet']
	},
	pmos: {
		description: 'P-channel MOSFET, Shichman-Hodges',
		keywords: ['mosfet', 'fet', 'transistor', 'p-channel', 'high side']
	},
	npn: {
		description: 'NPN bipolar transistor, Gummel-Poon',
		keywords: ['bjt', 'transistor', 'amplifier']
	},
	pnp: {
		description: 'PNP bipolar transistor, Gummel-Poon',
		keywords: ['bjt', 'transistor', 'high side']
	},
	darlington: {
		description: 'Power darlington: two transistors in one, with a diode across them',
		keywords: ['bjt', 'transistor', 'high gain', 'motor driver', 'tip121']
	},
	darlingtonp: {
		description: 'Power darlington, PNP, with a diode across it',
		keywords: ['bjt', 'transistor', 'high gain', 'high side', 'tip125', 'tip126']
	},
	opamp: {
		description: 'Operational amplifier with finite gain, bandwidth and slew rate',
		keywords: ['op amp', 'amplifier', 'comparator', 'integrator']
	},
	regulator: {
		description: 'Linear regulator: 78xx, 79xx, LM317',
		keywords: ['3v3', 'ldo', 'negative', 'linear', 'power supply', 'vreg']
	},
	and: { description: 'Output high only when every input is high', keywords: ['gate', '&'] },
	nand: { description: 'Output low only when every input is high', keywords: ['gate', 'not and'] },
	or: { description: 'Output high when any input is high', keywords: ['gate', '≥1'] },
	nor: { description: 'Output high only when every input is low', keywords: ['gate', 'not or'] },
	xor: { description: 'Output high when the inputs differ', keywords: ['gate', 'exclusive or', 'parity'] },
	xnor: { description: 'Output high when the inputs agree', keywords: ['gate', 'equality', 'parity'] },
	buffer: { description: 'Passes its input through, with a delay', keywords: ['gate', 'driver', 'repeater'] },
	tristate: {
		description: 'Buffer; output is high-Z when not enabled',
		keywords: ['gate', 'three-state', 'enable', 'bus', 'high-z']
	},
	not: { description: 'Inverts its input', keywords: ['gate', 'inverter'] },
	dff: {
		description: 'Edge-triggered D flip-flop with set and reset',
		keywords: ['flip-flop', 'flipflop', 'register', 'latch', 'memory', 'clocked']
	},
	clock: {
		description: 'Logic-level square wave',
		keywords: ['oscillator', 'clk', 'square', 'timer', 'pulse']
	},
	toggle: {
		description: 'Logic level; click to flip',
		keywords: ['switch', 'input', 'button', 'high', 'low', 'level']
	}
};
