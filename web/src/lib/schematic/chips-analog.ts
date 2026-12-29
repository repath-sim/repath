/**
 * The chips that are not all logic: a timer, op-amp packages, comparators, an
 * analog switch, drivers, and the Schmitt-trigger gates.
 *
 * Nothing here is a new kind of device either. A 555 is three resistors, two
 * comparators, a latch and three switches, written the way a 7400 is written
 * as four gates; see `AnalogBlock` in `chips.ts` for the pieces and for how
 * they cross between the two halves of the simulator.
 *
 * The supply is a node like any other. An amplifier's output stops short of
 * whatever its supply legs are at, moment by moment, and a Schmitt input's
 * thresholds are shares of the supply across its legs — so a 5 V part run
 * from a sagging battery sags with it.
 */

import type { AnalogBlock, ChipBlock, ChipTable, OpAmpSpec } from './chips';

/**
 * A comparator inside a package that feeds logic: fast, and swinging between
 * fixed levels that the logic reads cleanly, whatever the chip is powered from.
 *
 * The gain-bandwidth sets how late it answers a small overdrive. This one is the
 * 555's: a fifth of a microsecond late on its own ramp at 200 kHz.
 */
const INTERNAL_COMPARATOR: OpAmpSpec = {
	gain: 1e5,
	gbw: 1e8,
	slew: 5e7,
	rOut: 100,
	vOs: 0,
	iBias: 0,
	// It drives logic: there is no noise figure to have.
	vNoise: 0,
	swing: { fixed: [0, 5] }
};

/**
 * The LM393 and LM339, slower: 1.4 us for a step that ends 5 mV past the
 * reference, where the datasheet has 1.3 us.
 */
const OPEN_COLLECTOR_COMPARATOR: OpAmpSpec = { ...INTERNAL_COMPARATOR, gbw: 2e7 };

/** The LM358 and LM324: single supply, output down to the negative rail. */
const LM358: OpAmpSpec = {
	gain: 1e5,
	gbw: 1e6,
	slew: 0.3e6,
	rOut: 75,
	vOs: 2e-3,
	// Negative: a PNP input pair, so the 45 nA flows out of each input rather
	// than into it, as TI's datasheet says in so many words. Through a source
	// resistance it lifts the input instead of pulling it down.
	iBias: -45e-9,
	// TI's typical at 1 kHz; the data sheet gives no noise current.
	vNoise: 40e-9,
	// Down to within millivolts of ground, and a volt and a half short of the
	// top: the reason it is the single-supply part, and the reason a 5 V one
	// cannot give a 5 V output.
	swing: [0.005, 1.5]
};

/** The TL072 and TL074: JFET inputs, so almost no bias current, and fast. */
const TL072: OpAmpSpec = {
	gain: 2e5,
	gbw: 3e6,
	slew: 13e6,
	rOut: 75,
	vOs: 3e-3,
	iBias: 65e-12,
	// The original TL07x's typicals at 1 kHz, which the newer silicon does not meet.
	vNoise: 18e-9,
	iNoise: 10e-15,
	swing: [1.5, 1.5]
};

const LM741: OpAmpSpec = {
	gain: 2e5,
	gbw: 1e6,
	slew: 0.5e6,
	rOut: 75,
	vOs: 1e-3,
	iBias: 80e-9,
	// No maker promises one; this is the figure usually quoted.
	vNoise: 20e-9,
	swing: [1, 1]
};

/** One amplifier of a package, on pins numbered for it: `1IN+`, `1IN-`, `1OUT`. */
const amplifier = (n: number, spec: OpAmpSpec): AnalogBlock => ({
	kind: 'opamp',
	plus: `${n}IN+`,
	minus: `${n}IN-`,
	out: `${n}OUT`,
	spec
});

/** The eight legs every dual op-amp and dual comparator shares. */
const DUAL: readonly string[] = ['1OUT', '1IN-', '1IN+', 'GND', '2IN+', '2IN-', '2OUT', 'VCC'];

/** And the fourteen of every quad: the supply in the middle of each side. */
const QUAD: readonly string[] = [
	'1OUT', '1IN-', '1IN+', 'VCC', '2IN+', '2IN-', '2OUT',
	'3OUT', '3IN-', '3IN+', 'GND', '4IN+', '4IN-', '4OUT'
];

const withNegative = (layout: readonly string[]) =>
	layout.map((pin) => (pin === 'GND' ? 'VEE' : pin));

/**
 * One open-collector comparator: an amplifier whose output turns on a
 * transistor to the ground leg, so the output can only pull down.
 *
 * Its inputs are wired the other way round from an op-amp's on purpose: the
 * transistor conducts, pulling the output low, when the inverting input is the
 * higher one — which leaves the output high, through whatever pull-up the
 * drawing gives it, when IN+ is above IN-.
 */
function openCollector(n: number): AnalogBlock[] {
	return [
		{
			kind: 'opamp',
			plus: `${n}IN-`,
			minus: `${n}IN+`,
			out: `${n}cmp`,
			spec: OPEN_COLLECTOR_COMPARATOR
		},
		{ kind: 'resistor', a: `${n}cmp`, b: `${n}base`, ohms: 10e3 },
		{ kind: 'npn', collector: `${n}OUT`, base: `${n}base`, emitter: 'GND' }
	];
}

/**
 * A Schmitt input: the leg read against two thresholds, as fractions of the
 * supply, onto a logic net of its own.
 */
const schmitt = (pin: string, net: string, rising: number, falling: number): AnalogBlock => ({
	kind: 'sense',
	node: pin,
	net,
	rising: { supply: rising },
	falling: { supply: falling }
});

/** Ground, as opposed to whatever the chip's own ground leg is on. */
const EARTH = '0';

/**
 * A switch of a multiplexer's tree, worked by one of its logic legs: closed
 * while the leg is `level`. Analog like a 4066, so a frequency or a DC sweep
 * follows the address as a run does.
 */
const passWhen = (level: 'high' | 'low', pin: string, ground: string, a: string, b: string, ron: number): AnalogBlock => ({
	kind: 'switch',
	a,
	b,
	control: pin,
	reference: ground,
	on: { supply: level === 'high' ? 0.7 : 0.3 },
	off: { supply: level === 'high' ? 0.3 : 0.7 },
	ron,
	roff: 1e10
});

/**
 * `com` to the one of `ends` that the legs in `select` name, the highest bit
 * first: a changeover for that bit, and under each of its sides the tree of
 * the other bits.
 */
function selector(com: string, select: readonly string[], ends: readonly string[], ground: string, ron: number): AnalogBlock[] {
	const [pin, ...rest] = select;
	return (['low', 'high'] as const).flatMap((level, side) => {
		const half = ends.slice((side * ends.length) / 2, ((side + 1) * ends.length) / 2);
		const to = half.length === 1 ? half[0] : `${com}.${side}`;
		const under = half.length === 1 ? [] : selector(to, rest, half, ground, ron);
		return [passWhen(level, pin, ground, com, to, ron), ...under];
	});
}

/**
 * One pole of a multiplexer: the enable switch and then the tree. `ron` is what
 * the sheet gives for the whole path, which the switches in series share.
 */
function pole(com: string, enable: string, select: readonly string[], ends: readonly string[], ground: string, ron: number): AnalogBlock[] {
	const each = ron / (select.length + 1);
	return [passWhen('low', enable, ground, com, `${com}.on`, each), ...selector(`${com}.on`, select, ends, ground, each)];
}

/** The channels of a ULN2003 or ULN2803: a darlington, its input resistor and its flyback diode. */
const darlingtons = (channels: number): AnalogBlock[] =>
	Array.from({ length: channels }, (_, i) => i + 1).flatMap((n): AnalogBlock[] => [
		{ kind: 'resistor', a: `${n}B`, b: `${n}base`, ohms: 2.7e3 },
		{ kind: 'resistor', a: `${n}base`, b: 'GND', ohms: 7.2e3 },
		{ kind: 'npn', collector: `${n}C`, base: `${n}base`, emitter: `${n}mid` },
		{ kind: 'resistor', a: `${n}mid`, b: 'GND', ohms: 3e3 },
		{ kind: 'npn', collector: `${n}C`, base: `${n}mid`, emitter: 'GND' },
		{ kind: 'diode', anode: `${n}C`, cathode: 'COM' }
	]);

/*
 * The one-shots, timed by a resistor and a capacitor outside the package.
 *
 * All of them are one mechanism: a leg that the chip discharges, that the
 * resistor charges again, and that the chip reads against a level. The level
 * sets the multiplier of R C. The discharge ends at 2 % of the supply, so a leg
 * that has to take `k` R C from there is read at `chargedTo(k)` of the supply.
 */
const chargedTo = (k: number) => 1 - 0.98 * Math.exp(-k);

/** `net` high once `node` is past `level` of the supply, low again `gap` under it. */
const passed = (node: string, net: string, level: number, gap = 0.01): AnalogBlock =>
	schmitt(node, net, level, level - gap);

/** The discharge of one timing leg, worked by the logic net `net`. `${net}empty` says it is done. */
function discharge(node: string, net: string, ground: string): { blocks: ChipBlock[]; analog: AnalogBlock[] } {
	return {
		blocks: [{ kind: 'not', inputs: [`${net}held`], output: `${net}empty` }],
		analog: [
			{ kind: 'drive', net, node: `${net}gate` },
			{ kind: 'switch', a: node, b: ground, control: `${net}gate`, reference: EARTH, on: 2.4, off: 1, ron: 10 },
			passed(node, `${net}held`, 0.03)
		]
	};
}

/** The two levels a flip-flop's data is wired to. */
const levels = (supply: string, ground: string): AnalogBlock[] => [
	{ kind: 'sense', node: supply, net: 'one' },
	{ kind: 'sense', node: ground, net: 'zero' }
];

/**
 * Half of a dual monostable: an edge of `${n}go` discharges `node`, and Q is
 * high until the resistor has charged it back. An edge while Q is high starts
 * the time again, as on the retriggerable parts.
 */
function oneShot(
	n: string,
	{ node, cap, ground }: { node: string; cap: string; ground: string },
	k: number
): { blocks: ChipBlock[]; analog: AnalogBlock[] } {
	const leg = discharge(node, `${n}dump`, ground);
	return {
		blocks: [
			{ kind: 'or', inputs: [`${n}dumpempty`, `${n}off`], output: `${n}stop` },
			{ kind: 'dff', clock: `${n}go`, data: 'one', reset: `${n}stop`, q: `${n}dump`, qn: `${n}dumpn` },
			{ kind: 'dff', clock: `${n}full`, data: 'zero', preset: `${n}dump`, reset: `${n}off`, q: `${n}Q`, qn: `${n}QN` },
			...leg.blocks
		],
		analog: [
			...leg.analog,
			passed(node, `${n}full`, chargedTo(k), 0.02),
			// The capacitor's other leg is ground inside the package.
			{ kind: 'resistor', a: cap, b: ground, ohms: 1 }
		]
	};
}

/**
 * Both halves of a dual monostable, with what turns each one's inputs into
 * `${n}go` and `${n}off`.
 */
function dualOneShot(
	half: (n: string) => { blocks: ChipBlock[]; analog: AnalogBlock[] },
	inputs: (n: string) => ChipBlock[],
	supply: string,
	ground: string
): { blocks: ChipBlock[]; analog: AnalogBlock[] } {
	const halves = ['1', '2'].map(half);
	return {
		blocks: [...inputs('1'), ...inputs('2'), ...halves.flatMap((h) => h.blocks)],
		analog: [...halves.flatMap((h) => h.analog), ...levels(supply, ground)]
	};
}

/**
 * The 4047: the same discharge, worked either by a trigger or by the leg itself
 * as it fills, which makes an oscillator of it (TI SCHS044C).
 */
function oneShotOrOscillator(): { blocks: ChipBlock[]; analog: AnalogBlock[] } {
	const leg = discharge('RCC', 'dump', 'VSS');
	return {
		blocks: [
			{ kind: 'not', inputs: ['ASTABLE_N'], output: 'gated' },
			{ kind: 'or', inputs: ['ASTABLE', 'gated'], output: 'astable' },
			{ kind: 'not', inputs: ['astable'], output: 'mono' },
			{ kind: 'not', inputs: ['-TR'], output: 'fall' },
			{ kind: 'and', inputs: ['+TR', 'fall', 'mono'], output: 'go' },
			{ kind: 'or', inputs: ['monoqn', 'RETRIG'], output: 'allowed' },
			{ kind: 'and', inputs: ['astable', 'turn'], output: 'again' },
			{ kind: 'or', inputs: ['dumpempty', 'RESET'], output: 'stop' },
			{ kind: 'dff', clock: 'go', data: 'allowed', preset: 'again', reset: 'stop', q: 'dump', qn: 'dumpn' },
			// The single pulse.
			{ kind: 'and', inputs: ['dump', 'mono'], output: 'shot' },
			{ kind: 'or', inputs: ['RESET', 'astable'], output: 'monooff' },
			{ kind: 'dff', clock: 'full', data: 'zero', preset: 'shot', reset: 'monooff', q: 'monoq', qn: 'monoqn' },
			// The oscillator's divide by two, which squares the wave.
			{ kind: 'or', inputs: ['RESET', 'mono'], output: 'halfoff' },
			{ kind: 'dff', clock: 'dump', data: 'halfqn', reset: 'halfoff', q: 'halfq', qn: 'halfqn' },
			// Q follows whichever of the two is at work, through a flip-flop: a
			// gate has no level for its first instant, which is a pulse on Q.
			{ kind: 'or', inputs: ['monoq', 'halfq'], output: 'lit' },
			{ kind: 'nor', inputs: ['monoq', 'halfq'], output: 'dark' },
			{ kind: 'dff', clock: 'zero', data: 'zero', preset: 'lit', reset: 'dark', q: 'Q', qn: 'QN' },
			{ kind: 'buffer', inputs: ['middle'], output: 'OSC' },
			...leg.blocks
		],
		analog: [
			...leg.analog,
			// 2.48 R C for the single pulse, 2.2 R C for a turn of the oscillator.
			passed('RCC', 'full', chargedTo(2.48)),
			passed('RCC', 'turn', chargedTo(2.2)),
			passed('RCC', 'middle', 0.5),
			{ kind: 'resistor', a: 'C', b: 'VSS', ohms: 1 },
			{ kind: 'resistor', a: 'R', b: 'VDD', ohms: 1 },
			{ kind: 'sense', node: 'VSS', net: 'zero' }
		]
	};
}

/** `CH0` to `CH7`, or as many as asked. */
const numbered = (name: string, count: number) => Array.from({ length: count }, (_, n) => `${name}${n}`);

const HC_MUX_CAVEAT =
	'Fixed 70 Ω on-resistance, the typical at 4.5 V. A channel changes at once, where the real part takes about 20 ns. A signal beyond VEE or VCC passes, with a warning: the real part conducts there. The control thresholds come from the supply at the start of the run.';

export const ANALOG_CHIPS: readonly ChipTable[] = [
	{
		// A half starts when A' low, B and CLR' high all hold, on the edge that
		// makes it so; CLR' low ends the pulse (TI SDLS043). 0.33 R C is the
		// sheet's figure for 1 µF and over.
		id: '74123',
		layout: [
			'1A', '1B', '1CLR', '1QN', '2Q', '2CEXT', '2REXT', 'GND',
			'2A', '2B', '2CLR', '2QN', '1Q', '1CEXT', '1REXT', 'VCC'
		],
		...dualOneShot(
			(n) => oneShot(n, { node: `${n}REXT`, cap: `${n}CEXT`, ground: 'GND' }, 0.33),
			(n) => [
				{ kind: 'not', inputs: [`${n}A`], output: `${n}an` },
				{ kind: 'and', inputs: [`${n}an`, `${n}B`, `${n}CLR`], output: `${n}go` },
				{ kind: 'not', inputs: [`${n}CLR`], output: `${n}off` }
			],
			'VCC',
			'GND'
		),
		caveat: 'The pulse is 0.33 R C, the figure for 1 µF and more. With 1 nF the part gives 0.45 R C.'
	},
	{
		// +TR rising while -TR is high, or -TR falling while +TR is low. For a
		// pulse that does not start again, wire QN to -TR (TI SCHS093C).
		id: '4538',
		layout: [
			'1CX', '1RXCX', '1RESET', '1+TR', '1-TR', '1Q', '1QN', 'VSS',
			'2QN', '2Q', '2-TR', '2+TR', '2RESET', '2RXCX', '2CX', 'VDD'
		],
		...dualOneShot(
			(n) => oneShot(n, { node: `${n}RXCX`, cap: `${n}CX`, ground: 'VSS' }, 1),
			(n) => [
				{ kind: 'not', inputs: [`${n}-TR`], output: `${n}fall` },
				{ kind: 'or', inputs: [`${n}+TR`, `${n}fall`], output: `${n}go` },
				{ kind: 'not', inputs: [`${n}RESET`], output: `${n}off` }
			],
			'VDD',
			'VSS'
		)
	},
	{
		// One pulse of 2.48 R C, or an oscillator whose Q has a period of 4.4 R C
		// (TI SCHS044C). R goes from leg 2 to leg 3, C from leg 1 to leg 3.
		id: '4047',
		layout: [
			'C', 'R', 'RCC', 'ASTABLE_N', 'ASTABLE', '-TR', 'VSS',
			'+TR', 'RESET', 'Q', 'QN', 'RETRIG', 'OSC', 'VDD'
		],
		...oneShotOrOscillator(),
		caveat: 'Leg 1 stays low. On the part it swings, so do not use a capacitor with polarity.'
	},
	{
		id: 'NE555',
		layout: ['GND', 'TRIG', 'OUT', 'RESET', 'CONT', 'THR', 'DIS', 'VCC'],
		blocks: [
			// The latch. Trigger wins over threshold when both are asserted, which
			// is what the part does: pull TRIG low and the output goes high whatever
			// THR says.
			{ kind: 'not', inputs: ['under'], output: 'not_under' },
			{ kind: 'and', inputs: ['over', 'not_under'], output: 'clear' },
			{ kind: 'nor', inputs: ['clear', 'qn'], output: 'q' },
			{ kind: 'nor', inputs: ['under', 'q'], output: 'qn' },
			// Reset, active low, beats both.
			{ kind: 'and', inputs: ['q', 'running'], output: 'high' },
			{ kind: 'not', inputs: ['high'], output: 'low' }
		],
		analog: [
			// Three equal resistors from the supply to ground, which put CONT at two
			// thirds of it and the trigger reference at one third. That ratio is why
			// the timing does not depend on the supply voltage.
			{ kind: 'resistor', a: 'VCC', b: 'CONT', ohms: 5e3 },
			{ kind: 'resistor', a: 'CONT', b: 'third', ohms: 5e3 },
			{ kind: 'resistor', a: 'third', b: 'GND', ohms: 5e3 },
			{ kind: 'opamp', plus: 'THR', minus: 'CONT', out: 'thr_cmp', spec: INTERNAL_COMPARATOR },
			{ kind: 'opamp', plus: 'third', minus: 'TRIG', out: 'trig_cmp', spec: INTERNAL_COMPARATOR },
			{ kind: 'sense', node: 'thr_cmp', net: 'over' },
			{ kind: 'sense', node: 'trig_cmp', net: 'under' },
			// Reset reads low below about 0.7 V, as on the part.
			{ kind: 'sense', node: 'RESET', net: 'running', rising: 1, falling: 0.4 },
			// The output stage: one switch to the supply, one to ground, and the
			// discharge transistor as a third that closes with the lower one.
			{ kind: 'drive', net: 'high', node: 'up' },
			{ kind: 'drive', net: 'low', node: 'down' },
			{ kind: 'switch', a: 'VCC', b: 'OUT', control: 'up', reference: EARTH, on: 2.4, off: 1, ron: 10 },
			{ kind: 'switch', a: 'OUT', b: 'GND', control: 'down', reference: EARTH, on: 2.4, off: 1, ron: 10 },
			{ kind: 'switch', a: 'DIS', b: 'GND', control: 'down', reference: EARTH, on: 2.4, off: 1, ron: 10 }
		],
		caveat:
			'The output swings to the supply through 10 Ω. A bipolar 555 stops about 1.7 V below it.'
	},

	// Op-amps. The pin names are the datasheets', and so is the shape: one
	// package, several amplifiers, one supply for all of them.
	{
		id: 'LM358',
		layout: DUAL,
		blocks: [],
		analog: [amplifier(1, LM358), amplifier(2, LM358)],
	},
	{
		id: 'LM324',
		layout: QUAD,
		blocks: [],
		analog: [1, 2, 3, 4].map((n) => amplifier(n, LM358)),
	},
	{
		id: 'TL072',
		layout: withNegative(DUAL),
		blocks: [],
		analog: [amplifier(1, TL072), amplifier(2, TL072)],
	},
	{
		id: 'TL074',
		layout: withNegative(QUAD),
		blocks: [],
		analog: [1, 2, 3, 4].map((n) => amplifier(n, TL072)),
	},
	{
		id: 'LM741',
		// Pins 1 and 5 are offset null on the real part, for trimming the offset
		// with a potentiometer; they are not modelled, so they are drawn as not
		// connected. Pin 8 really is not connected.
		layout: ['NC1', 'IN-', 'IN+', 'VEE', 'NC2', 'OUT', 'VCC', 'NC3'],
		blocks: [],
		analog: [{ kind: 'opamp', plus: 'IN+', minus: 'IN-', out: 'OUT', spec: LM741 }],
		caveat: 'The offset-null pins (1 and 5) are not modelled.'
	},

	// Comparators: open collector, so the output needs a pull-up to go high.
	{
		id: 'LM393',
		layout: DUAL,
		blocks: [],
		analog: [...openCollector(1), ...openCollector(2)],
		caveat: 'Open collector: each output needs a pull-up resistor.'
	},
	{
		id: 'LM339',
		// Not the op-amp quad's pinout: the supply is on pin 3 and the outputs
		// come first, two and one in that order.
		layout: [
			'2OUT', '1OUT', 'VCC', '1IN-', '1IN+', '2IN-', '2IN+',
			'3IN-', '3IN+', '4IN-', '4IN+', 'GND', '4OUT', '3OUT'
		],
		blocks: [],
		analog: [1, 2, 3, 4].flatMap(openCollector),
		caveat: 'Open collector: each output needs a pull-up resistor.'
	},

	// Schmitt-trigger gates. Each input is read against two thresholds, rising
	// and falling, so a slow edge or a noisy one gives one clean transition —
	// and an RC on the input makes an oscillator out of one gate.
	{
		id: '7414',
		layout: ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC'],
		blocks: [1, 2, 3, 4, 5, 6].map(
			(n): ChipBlock => ({ kind: 'not', inputs: [`${n}in`], output: `${n}Y` })
		),
		analog: [1, 2, 3, 4, 5, 6].map((n) => schmitt(`${n}A`, `${n}in`, 0.55, 0.36)),
		caveat:
			'Thresholds of the 74HC14, as fractions of the supply. The TTL part switches lower, at about 1.6 V and 0.8 V.'
	},
	{
		id: '74132',
		layout: ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND', '3Y', '3A', '3B', '4Y', '4A', '4B', 'VCC'],
		blocks: [1, 2, 3, 4].map(
			(n): ChipBlock => ({ kind: 'nand', inputs: [`${n}a`, `${n}b`], output: `${n}Y` })
		),
		analog: [1, 2, 3, 4].flatMap((n) => [
			schmitt(`${n}A`, `${n}a`, 0.55, 0.36),
			schmitt(`${n}B`, `${n}b`, 0.55, 0.36)
		]),
		caveat: 'Thresholds of the 74HC132, as fractions of the supply.'
	},
	{
		id: '40106',
		layout: ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'VSS', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VDD'],
		blocks: [1, 2, 3, 4, 5, 6].map(
			(n): ChipBlock => ({ kind: 'not', inputs: [`${n}in`], output: `${n}Y` })
		),
		analog: [1, 2, 3, 4, 5, 6].map((n) => schmitt(`${n}A`, `${n}in`, 0.58, 0.38))
	},
	{
		id: '4093',
		layout: ['1A', '1B', '1Y', '2Y', '2A', '2B', 'VSS', '3A', '3B', '3Y', '4Y', '4A', '4B', 'VDD'],
		blocks: [1, 2, 3, 4].map(
			(n): ChipBlock => ({ kind: 'nand', inputs: [`${n}a`, `${n}b`], output: `${n}Y` })
		),
		analog: [1, 2, 3, 4].flatMap((n) => [
			schmitt(`${n}A`, `${n}a`, 0.58, 0.38),
			schmitt(`${n}B`, `${n}b`, 0.58, 0.38)
		])
	},

	// Switches and drivers.
	{
		id: '4066',
		// Each switch is A to B, either way round, closed while its C is high.
		layout: ['1A', '1B', '2B', '2A', '2C', '3C', 'VSS', '3A', '3B', '4B', '4A', '4C', '1C', 'VDD'],
		blocks: [],
		analog: [1, 2, 3, 4].map(
			(n): AnalogBlock => ({
				kind: 'switch',
				a: `${n}A`,
				b: `${n}B`,
				control: `${n}C`,
				reference: 'VSS',
				on: { supply: 0.7 },
				off: { supply: 0.3 },
				ron: 125,
				roff: 1e10
			})
		),
		signals: [1, 2, 3, 4].flatMap((n) => [`${n}A`, `${n}B`]),
		caveat:
			'Fixed 125 Ω on-resistance. On the real part it rises near either supply, more at a low supply voltage. The control thresholds come from the supply at the start of the run.'
	},
	{
		id: '4051',
		// COM to the one of CH0 to CH7 that C, B and A name, either way round; none
		// while INH is high. Signals may go from VEE to VDD, the levels of A, B, C
		// and INH are the logic's: with VEE on a negative rail, 5 V logic switches
		// a signal that swings both ways. TI CD4051B.
		layout: [
			'CH4', 'CH6', 'COM', 'CH7', 'CH5', 'INH', 'VEE', 'VSS',
			'C', 'B', 'A', 'CH3', 'CH0', 'CH1', 'CH2', 'VDD'
		],
		blocks: [],
		analog: pole('COM', 'INH', ['C', 'B', 'A'], numbered('CH', 8), 'VSS', 470),
		signals: ['COM', ...numbered('CH', 8)],
		caveat:
			'Fixed 470 Ω on-resistance, the typical at 5 V. A channel changes at once, where the real part takes 450 ns. A signal beyond VEE or VDD passes, with a warning: the real part conducts there. The control thresholds come from the supply at the start of the run.'
	},
	{
		id: '4052',
		// Two poles that move together: XCOM to X0 to X3 and YCOM to Y0 to Y3, as B
		// and A name them. TI CD4052B.
		layout: [
			'Y0', 'Y2', 'YCOM', 'Y3', 'Y1', 'INH', 'VEE', 'VSS',
			'B', 'A', 'X3', 'X0', 'XCOM', 'X1', 'X2', 'VDD'
		],
		blocks: [],
		analog: ['X', 'Y'].flatMap((name) => pole(`${name}COM`, 'INH', ['B', 'A'], numbered(name, 4), 'VSS', 470)),
		signals: ['XCOM', 'YCOM', ...[0, 1, 2, 3].flatMap((n) => [`X${n}`, `Y${n}`])],
		caveat:
			'Fixed 470 Ω on-resistance, the typical at 5 V. A channel changes at once, where the real part takes 450 ns. A signal beyond VEE or VDD passes, with a warning: the real part conducts there. The control thresholds come from the supply at the start of the run.'
	},
	{
		id: '4053',
		// Three changeover switches: ACOM to AX while A is low and to AY while it
		// is high, and the same for B and C. TI CD4053B.
		layout: [
			'BY', 'BX', 'CY', 'CCOM', 'CX', 'INH', 'VEE', 'VSS',
			'C', 'B', 'A', 'AX', 'AY', 'ACOM', 'BCOM', 'VDD'
		],
		blocks: [],
		analog: ['A', 'B', 'C'].flatMap((name) => pole(`${name}COM`, 'INH', [name], [`${name}X`, `${name}Y`], 'VSS', 470)),
		signals: ['A', 'B', 'C'].flatMap((pole) => [`${pole}COM`, `${pole}X`, `${pole}Y`]),
		caveat:
			'Fixed 470 Ω on-resistance, the typical at 5 V. A channel changes at once, where the real part takes 450 ns. A signal beyond VEE or VDD passes, with a warning: the real part conducts there. The control thresholds come from the supply at the start of the run.'
	},
	{
		id: '74HC4051',
		// The CD4051's legs, a seventh of its resistance and a lower supply: 2 to
		// 6 V, and up to 10 V from VEE. TI CD74HC4051, SCHS122O.
		layout: [
			'CH4', 'CH6', 'COM', 'CH7', 'CH5', 'E', 'VEE', 'GND',
			'S2', 'S1', 'S0', 'CH3', 'CH0', 'CH1', 'CH2', 'VCC'
		],
		blocks: [],
		analog: pole('COM', 'E', ['S2', 'S1', 'S0'], numbered('CH', 8), 'GND', 70),
		signals: ['COM', ...numbered('CH', 8)],
		caveat: HC_MUX_CAVEAT
	},
	{
		id: '74HC4052',
		// ACOM to A0 to A3 and BCOM to B0 to B3, as S1 and S0 name them. TI CD74HC4052, SCHS122O.
		layout: [
			'B0', 'B2', 'BCOM', 'B3', 'B1', 'E', 'VEE', 'GND',
			'S1', 'S0', 'A3', 'A0', 'ACOM', 'A1', 'A2', 'VCC'
		],
		blocks: [],
		analog: ['A', 'B'].flatMap((name) => pole(`${name}COM`, 'E', ['S1', 'S0'], numbered(name, 4), 'GND', 70)),
		signals: ['ACOM', 'BCOM', ...[0, 1, 2, 3].flatMap((n) => [`A${n}`, `B${n}`])],
		caveat: HC_MUX_CAVEAT
	},
	{
		id: '74HC4053',
		// ACOM to A0 or A1 as S0 says, BCOM by S1 and CCOM by S2. TI CD74HC4053, SCHS122O.
		layout: [
			'B1', 'B0', 'C1', 'CCOM', 'C0', 'E', 'VEE', 'GND',
			'S2', 'S1', 'S0', 'A0', 'A1', 'ACOM', 'BCOM', 'VCC'
		],
		blocks: [],
		analog: ['A', 'B', 'C'].flatMap((name, i) => pole(`${name}COM`, 'E', [`S${i}`], [`${name}0`, `${name}1`], 'GND', 70)),
		signals: ['A', 'B', 'C'].flatMap((name) => [`${name}COM`, `${name}0`, `${name}1`]),
		caveat: HC_MUX_CAVEAT
	},
	{
		id: '74HC4067',
		// COM to the one of CH0 to CH15 that S3 to S0 name, either way round; none
		// while E is high. The bare chip, in the wide 24-pin package: the module it
		// is often sold on brings the same signals out under the names SIG and C0
		// to C15.
		//
		// TI CD74HC4067.
		wide: true,
		layout: [
			'COM', 'CH7', 'CH6', 'CH5', 'CH4', 'CH3', 'CH2', 'CH1', 'CH0', 'S0', 'S1', 'GND',
			'S3', 'S2', 'E', 'CH15', 'CH14', 'CH13', 'CH12', 'CH11', 'CH10', 'CH9', 'CH8', 'VCC'
		],
		blocks: [],
		analog: pole('COM', 'E', ['S3', 'S2', 'S1', 'S0'], numbered('CH', 16), 'GND', 70),
		signals: ['COM', ...numbered('CH', 16)],
		caveat:
			'Fixed 70 Ω on-resistance, the typical at 4.5 V. A channel changes at once, where the real part takes 25 ns. A signal beyond GND or VCC passes, with a warning: the real part conducts there. The control thresholds come from the supply at the start of the run.'
	},
	{
		id: 'L293D',
		// Two supplies: VCC for the logic on pin 16 and VCC2 for the load on pin 8.
		// The four ground legs in the middle are the heat sink as well as the
		// ground, and are one node inside.
		layout: [
			'12EN', '1A', '1Y', 'GND', 'GND2', '2Y', '2A', 'VCC2',
			'34EN', '3A', '3Y', 'GND3', 'GND4', '4Y', '4A', 'VCC'
		],
		blocks: [1, 2, 3, 4].flatMap((n): ChipBlock[] => {
			const enable = n <= 2 ? '12EN' : '34EN';
			return [
				// Enabled, each output follows its input to one supply or the other;
				// disabled, it lets go of both.
				{ kind: 'and', inputs: [`${n}A`, enable], output: `${n}high` },
				{ kind: 'not', inputs: [`${n}A`], output: `${n}an` },
				{ kind: 'and', inputs: [`${n}an`, enable], output: `${n}low` }
			];
		}),
		analog: [
			{ kind: 'resistor', a: 'GND2', b: 'GND', ohms: 0.01 },
			{ kind: 'resistor', a: 'GND3', b: 'GND', ohms: 0.01 },
			{ kind: 'resistor', a: 'GND4', b: 'GND', ohms: 0.01 },
			...[1, 2, 3, 4].flatMap((n): AnalogBlock[] => [
				{ kind: 'drive', net: `${n}high`, node: `${n}up` },
				{ kind: 'drive', net: `${n}low`, node: `${n}down` },
				{ kind: 'switch', a: 'VCC2', b: `${n}Y`, control: `${n}up`, reference: EARTH, on: 2.4, off: 1, ron: 1.5 },
				{ kind: 'switch', a: `${n}Y`, b: 'GND', control: `${n}down`, reference: EARTH, on: 2.4, off: 1, ron: 1.5 },
				// The clamps that make it the D: a motor's back-EMF has somewhere to go.
				{ kind: 'diode', anode: `${n}Y`, cathode: 'VCC2' },
				{ kind: 'diode', anode: 'GND', cathode: `${n}Y` }
			])
		],
		caveat:
			'Each output switches through 1.5 Ω. At 1 A the real part drops about 1.4 V high side and 1.2 V low side, so a motor gets less than VCC2.'
	},
	{
		id: 'ULN2003',
		// No supply pin: the inputs are driven from logic and the outputs sink
		// current from whatever the load is on. COM is the common cathode of the
		// flyback diodes, wired to the load's supply when the loads are coils.
		layout: [
			'1B', '2B', '3B', '4B', '5B', '6B', '7B', 'GND',
			'COM', '7C', '6C', '5C', '4C', '3C', '2C', '1C'
		],
		blocks: [],
		analog: darlingtons(7)
	},
	{
		id: 'ULN2803',
		layout: [
			'1B', '2B', '3B', '4B', '5B', '6B', '7B', '8B', 'GND',
			'COM', '8C', '7C', '6C', '5C', '4C', '3C', '2C', '1C'
		],
		blocks: [],
		analog: darlingtons(8)
	},
	{
		id: 'PC817',
		layout: ['A', 'K', 'E', 'C'],
		blocks: [],
		analog: [
			{ kind: 'coupler', anode: 'A', cathode: 'K', collector: 'C', base: 'base', emitter: 'E', ratio: 1, vf: 1.2, rated: 50e-3 },
			// Its isolation resistance, which also holds a side left floating.
			{ kind: 'resistor', a: 'K', b: 'E', ohms: 5e10 }
		],
		caveat: 'The current transfer ratio is 100 % at all currents. Real parts give 50 % to 600 %.'
	},
	{
		id: '4N35',
		// Pin 3 is not connected inside, and pin 6 is mostly left open.
		layout: ['A', 'K', 'NC', 'E', 'C', 'B'],
		optional: ['B'],
		blocks: [],
		analog: [
			// 1.2 V at 10 mA on its sheet.
			{ kind: 'coupler', anode: 'A', cathode: 'K', collector: 'C', base: 'B', emitter: 'E', ratio: 1, vf: 1.25, rated: 60e-3 },
			{ kind: 'resistor', a: 'K', b: 'E', ohms: 5e10 }
		],
		caveat: 'The current transfer ratio is 100 %, the least a 4N35 gives, at all currents.'
	}
];
