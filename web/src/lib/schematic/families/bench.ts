/**
 * The bench's own instruments: see `../part-code.ts`.
 */

import '$lib/breadboard/shapes/instruments';
import { GENERATOR_KIND, GENERATOR_LEGS, GENERATOR_OHMS, GENERATOR_SCREEN, GENERATOR_WAVES, METER_INPUT, METER_KIND, METER_LEGS, METER_MODES, METER_OPEN, METER_SCREEN, METER_SHUNT, METER_TEST_OHMS, METER_TEST_VOLTS, SUPPLY_KIND, SUPPLY_LEGS, SUPPLY_SCREEN, supplyChannels, SUPPLY_AMPS, SUPPLY_VOLTS, generatorEmf, generatorSettings, generatorWaveform, meterJack, meterMode, supplySettings } from '../instruments';
import { later } from '$lib/i18n';
import { METER_ELEMENTS } from '../../meter';
import type { Netlisting } from '../netlist';
import { registerNetlist } from '../part-code';
import { powered } from '../powered';
import { type ParamDef, analog, registerPart, supplyPins } from '../model';
import { type Shape, type SymbolGeometry, path, rectShape, registerSymbol } from '../symbols';
import { registerFlow } from '../flow';

const GENERATOR_PARAMS: ParamDef[] = [
	{ key: 'waveform', label: 'Waveform', unit: '', default: 'sine', choices: [...GENERATOR_WAVES] },
	{ key: 'frequency', label: 'Frequency', unit: 'Hz', default: 1000, min: 0, nonZero: true },
	{ key: 'amplitude', label: 'Amplitude', unit: 'Vpp', default: 5, min: 0, max: 20 },
	{ key: 'offset', label: 'Offset', unit: 'V', default: 0, min: -10, max: 10, plain: true, step: 0.5 },
	{
		key: 'duty',
		label: 'Duty cycle',
		unit: '',
		default: 0.5,
		min: 0,
		max: 1,
		nonZero: true,
		plain: true,
		step: 0.05,
		visibleWhen: { key: 'waveform', values: ['square'] }
	},
	{ key: 'delay', label: 'Delay', unit: 's', default: 0, min: 0, visibleWhen: { key: 'waveform', values: ['square'] } },
	{
		key: 'load',
		label: 'Load setting',
		unit: '',
		default: 'hiz',
		choices: [
			{ value: 'hiz', label: 'High-Z' },
			{ value: '50', label: '50 Ω' }
		],
		description: 'The output is always 50 Ω. This sets which load the levels are for.'
	}
];

/** The knobs and the output key of one channel of a supply; the second channel's are numbered. */
const channelParams = (n: '' | '2'): ParamDef[] => {
	const shown = n === '2' ? { visibleWhen: { key: 'channels', values: ['2'] } } : {};
	return [
		{ key: `voltage${n}`, label: n ? 'CH2 voltage' : 'Voltage', unit: 'V', default: 5, min: 0, max: SUPPLY_VOLTS, ...shown },
		{ key: `current${n}`, label: n ? 'CH2 current limit' : 'Current limit', unit: 'A', default: 1, min: 0, max: SUPPLY_AMPS, ...shown },
		{
			key: `output${n}`,
			label: n ? 'CH2 output' : 'Output',
			unit: '',
			default: 'on',
			choices: [
				{ value: 'on', label: 'On' },
				{ value: 'off', label: 'Off' }
			],
			...shown
		}
	];
};

const SUPPLY_PARAMS: ParamDef[] = [
	{
		key: 'channels',
		label: 'Channels',
		unit: '',
		default: '1',
		choices: [
			{ value: '1', label: '1' },
			{ value: '2', label: '2' }
		],
		description: 'The channels are isolated from each other.'
	},
	...channelParams(''),
	...channelParams('2')
];

const METER_PARAMS: ParamDef[] = [
	{ key: 'mode', label: 'Function', unit: '', default: 'vdc', choices: [...METER_MODES] },
	{
		key: 'input',
		label: 'Current jack',
		unit: '',
		default: '400mA',
		choices: [
			{ value: '400mA', label: '400 mA (2 Ω)' },
			{ value: '10A', label: '10 A (37 mΩ)' }
		],
		visibleWhen: { key: 'mode', values: ['adc', 'aac'] }
	}
];

/**
 * A signal generator as a bench one is: a box with its glass, a knob, and its
 * two leads where a source has them. What the glass says is painted over it.
 */
function generatorSymbol(): SymbolGeometry {
	return {
		shapes: [
			rectShape({ x: -40, y: -30, w: 80, h: 60 }),
			rectShape(GENERATOR_SCREEN),
			{ kind: 'circle', cx: 33, cy: 8, r: 5 },
			path('M0 -40 V-30 M0 30 V40 M33 8 V4')
		],
		// Halfway between the case and the glass; turned on its side, where the case
		// has no room beside the glass, at the end of it.
		labels: [
			{ x: 14, y: -23.75, text: 'OUT', size: 6.5, anchor: 'middle' as const, fine: true, onSide: { x: 33, y: -21 } },
			{ x: 14, y: 23.75, text: 'GND', size: 6.5, anchor: 'middle' as const, fine: true, onSide: { x: 33, y: 22 } }
		]
	};
}

/** A bench supply from the front: the wide glass, two knobs a channel, and a + above and a − below each. */
function supplySymbol(channels: number): SymbolGeometry {
	const xs = [-20, 20].slice(0, channels);
	return {
		shapes: [
			rectShape({ x: -40, y: -30, w: 80, h: 60 }),
			rectShape(SUPPLY_SCREEN),
			...xs.flatMap((x) => [-7, 7].map((off): Shape => ({ kind: 'circle', cx: x + off, cy: 13, r: 5 }))),
			path(xs.map((x) => `M${x} -40 V-30 M${x} 30 V40 M${x - 7} 13 V9 M${x + 7} 13 V9`).join(' '))
		],
		labels: xs.flatMap((x) => [
			{ x: x + 8, y: -25, text: '+', size: 9, anchor: 'middle' as const, fine: true },
			{ x: x + 8, y: 24.5, text: '−', size: 9, anchor: 'middle' as const, fine: true }
		])
	};
}

/** A handheld multimeter from the front: the glass, the dial and the three jacks. */
function meterSymbol(): SymbolGeometry {
	return {
		shapes: [
			rectShape({ x: -40, y: -58, w: 80, h: 98 }),
			rectShape(METER_SCREEN),
			{ kind: 'circle', cx: 0, cy: 5, r: 14 },
			path('M0 5 L-9 -4'),
			...METER_LEGS.flatMap((_, i): Shape[] => [
				{ kind: 'circle', cx: (i - 1) * 20, cy: 34, r: 3.5 },
				path(`M${(i - 1) * 20} 37.5 V50`)
			])
		],
		// Between the dial and the jacks; on a meter turned on its side, where
		// there is no room there, between one jack and the next.
		labels: METER_LEGS.map((leg, i) => ({
			x: (i - 1) * 20,
			y: 25,
			text: leg,
			size: 6.5,
			anchor: 'middle' as const,
			fine: true,
			onSide: { x: (i - 1) * 20 + 8, y: 32 }
		}))
	};
}

registerPart({
	kind: METER_KIND,
	box: { x: -40, y: -60, w: 80, h: 110 },
	pins: METER_LEGS.map((leg, i) => analog(leg, (i - 1) * 20, 50)),
	params: METER_PARAMS
});

registerPart({
	kind: GENERATOR_KIND,
	box: { x: -40, y: -40, w: 80, h: 80 },
	pins: GENERATOR_LEGS.map((leg, i) => analog(leg, 0, i === 0 ? -40 : 40)),
	params: GENERATOR_PARAMS
});

registerPart({
	kind: SUPPLY_KIND,
	box: { x: -40, y: -40, w: 80, h: 80 },
	pins: supplyPins(1),
	params: SUPPLY_PARAMS
});

registerSymbol(GENERATOR_KIND, () => generatorSymbol());
registerSymbol(METER_KIND, () => meterSymbol());
registerSymbol(SUPPLY_KIND, (params) => supplySymbol(supplyChannels(params)));

// The shunt and the input each come back through COM.
// In at A or at V, and back out at COM, meeting by the jacks.
registerFlow('multimeter', [['A', -1, ':a'], ['COM', 1, ':a'], ['V', -1, ':v'], ['COM', 1, ':v']], [['A', null, 'A'], ['V', null, 'V'], [null, 'COM', 'COM']], { x: 0, y: 40 });
// The source and its 50 Ω are one path, so the source's current is it.
registerFlow('generator', [['OUT', -1], ['GND', 1]], [['OUT', 'GND', 'OUT']]);
// Each channel is its own element and its own path.
registerFlow('psu', [['plus', -1], ['minus', 1], ['plus2', -1, ':2'], ['minus2', 1, ':2']], [['plus', 'minus', 'plus'], ['plus2', 'minus2', 'plus2']]);

// As a battery: the source reports the current, and its 50 Ω are
// between it and the output. `carry` says that a change to it keeps
// its phase, so the run goes on (see retune.ts). A frequency sweep
// is what a generator is put on a filter for, so it drives one.
function signalGenerator(part: Netlisting): void {
	const { instance, name, components, warnings, analogOf } = part;
	const emf = `${name}__emf`;
	if (generatorEmf(generatorSettings(instance.params)).limited) {
		warnings.push(later('{name}: the output is limited to ±10 V.', { name: instance.name }));
	}
	components.push({
		type: 'voltage_source',
		name,
		plus: emf,
		minus: analogOf(instance, 'GND'),
		waveform: generatorWaveform(instance.params),
		carry: true,
		ac_magnitude: 1,
		ac_phase: 0
	});
	components.push({
		type: 'resistor',
		name: `${name}:r`,
		a: emf,
		b: analogOf(instance, 'OUT'),
		resistance: GENERATOR_OHMS
	});
}

// One element a channel, which holds its own limit: see the engine's.
function benchSupply(part: Netlisting): void {
	const { instance, name, components, benches, analogOf } = part;
	const channels = supplySettings(instance.params).map((settings, i) => {
		const element = i === 0 ? name : `${name}:2`;
		const [plus, minus] = SUPPLY_LEGS[i].map((leg) => analogOf(instance, leg));
		const { voltage, limit, on } = settings;
		components.push({ type: 'bench_supply', name: element, plus, minus, voltage, limit, on });
		return { element, plus, minus, voltage, limit, on };
	});
	benches.push({ id: instance.id, name, channels });
}

// Every function is the same three elements with other values, so
// turning the dial is a retune and not a new run.
function multimeter(part: Netlisting): void {
	const { instance, name, schematic, connectivity, components, meters, analogOf } = part;
	const mode = meterMode(instance.params.mode);
	const jack = meterJack(instance.params.input);
	const ohms = mode === 'ohm' || mode === 'cont';
	const volts = mode === 'vdc' || mode === 'vac';
	const emf = METER_ELEMENTS.emf(name);
	const com = analogOf(instance, 'COM');
	components.push({
		type: 'resistor',
		name: METER_ELEMENTS.input(name),
		a: analogOf(instance, 'V'),
		b: emf,
		resistance: ohms ? METER_TEST_OHMS : volts ? METER_INPUT : METER_OPEN
	});
	components.push({
		type: 'voltage_source',
		name: emf,
		plus: emf,
		minus: com,
		waveform: { type: 'dc', value: ohms ? METER_TEST_VOLTS : 0 },
		ac_magnitude: 0,
		ac_phase: 0
	});
	// The current jack's shunt is across it whatever the dial says.
	components.push({
		type: 'resistor',
		name: METER_ELEMENTS.shunt(name),
		a: analogOf(instance, 'A'),
		b: com,
		resistance: METER_SHUNT[jack]
	});
	meters.push({
		id: instance.id,
		name,
		mode,
		jack,
		v: analogOf(instance, 'V'),
		com,
		a: analogOf(instance, 'A'),
		powered: powered(schematic, connectivity, instance)
	});
}

registerNetlist(GENERATOR_KIND, signalGenerator);
registerNetlist(SUPPLY_KIND, benchSupply);
registerNetlist(METER_KIND, multimeter);
