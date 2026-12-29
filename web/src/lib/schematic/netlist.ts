/**
 * Compiles a drawn schematic into the engine's netlist format.
 *
 * The interesting part is bridging. A net that carries both analog pins and
 * digital pins gets *both* an analog node and a digital net, plus the converters
 * between them — a digital-to-analog driver if anything digital drives the net,
 * an analog-to-digital receiver if anything digital listens to it. So wiring a
 * comparator output straight into a NAND gate does the right thing, with no
 * converter symbol to remember to place.
 */

import { METER_ELEMENTS, type MeterSpec, type SupplySpec } from '../meter';
import {
	GENERATOR_KIND,
	GENERATOR_OHMS,
	METER_INPUT,
	METER_KIND,
	SUPPLY_KIND,
	SUPPLY_LEGS,
	supplySettings,
	METER_OPEN,
	METER_SHUNT,
	METER_TEST_OHMS,
	METER_TEST_VOLTS,
	generatorEmf,
	generatorSettings,
	generatorWaveform,
	meterJack,
	meterMode,
	spareJack,
	PATTERN_KIND,
	TRACER_KIND
} from './instruments';
import { powered } from './powered';
import { later, tr } from '../i18n';
import { contactControl, restingContact } from './contacts';
import { BARS, DIGITS, ledDiodeModel, ledModelAt, ledRating, RGB_CHANNELS, RGB_KIND, rgbElement, SEGMENTS, spareColour } from './led';
import { blockOf, chipOf, CONTROLLING_KINDS, NMOS_KP, notNumbers, PMOS_KP, pointKey, ZENERS, type ParamDef } from './model';
import { LCD_BACKLIGHT_SERIES, LCD_BIAS, LCD_KIND, LCD2004_KIND, LCD_LEGS, LCD_PARALLEL_KIND, LCD_PARALLEL_LEGS, LCD2004_PARALLEL_KIND, LCD_PULL_UP, LCDS, lcdAddress, type GlassSpec } from './lcd';
import { MATRIX_KIND, MATRIX_LEGS } from './max7219';
import { LCD_PARALLEL_SUPPLY_CURRENT, LCD_SUPPLY_CURRENT, MATRIX_SUPPLY_CURRENT, quiescentCurrent } from './supply';
import { ACTIVE_BUZZER, BUZZER_KIND, PIEZO_CAPACITANCE, buzzerDevice, isActiveBuzzer, piezoResistance } from './buzzer';
import { SERVO_KIND, SERVO_LOAD_OHMS, servoDeviceName } from './servo';
import {
	TEMPERATURE_BANDWIDTH,
	TEMPERATURE_JUNCTION,
	TEMPERATURE_KIND,
	TEMPERATURE_SLEW,
	sensorOf,
	sensorVoltage
} from './temperature';
import { BPW34, LDR_KIND, PHOTODIODE_KIND, PHOTOTRANSISTOR_KIND, TEPT5600, GL5528, ldrResistance, luxOf, photodiodeIn, phototransistorBase } from './photo';
import { THERMISTOR_KIND, thermistorCelsius, thermistorOf, thermistorResistance } from './thermistor';
import { ENCODER_KIND, HAND_KINDS, handComponents, JOYSTICK_KIND, KEYPAD_KIND, MOTION_KIND } from './hands';
import { MOTOR_KIND, motorComponents } from './motor';
import {
	PIXEL_HIGH,
	PIXEL_LEGS,
	PIXEL_LOW,
	PIXEL_QUIESCENT,
	PIXEL_SUPPLY,
	PIXELS_KIND,
	pixelCount,
	pixelsDevice
} from './ws2812';
import {
	DHT_HIGH,
	DHT_KIND,
	DHT_LEGS,
	DHT_LOW,
	DHT_OWN_PULL_UP,
	DHT_PULL_UP,
	dhtModel,
	DHT_SUPPLY,
	DHT_SUPPLY_SLACK,
	DHT_VOLTS_PER_UNIT,
	dhtDevice
} from './dht22';
import {
	DS18B20_KIND,
	DS_LEGS,
	dsSerial
} from './ds18b20';
import { DIP_KIND } from './dip-switch';
import { BRIDGE_DIODES, BRIDGE_KIND } from './bridge';
import { ELECTROLYTIC_KIND, FAULT_CURRENT, FAULT_HEATING, REVERSE_VOLTS, SURGE_DROP, SURGE_RATIO } from './electrolytic';
import { familyCode, netlistOf } from './part-code';
import { RELAY_MODULE_KIND } from './relay-module';
import { COMPARATOR_SENSORS, comparatorSensor } from './comparator-sensors';
import { TOUCH_KIND, WATER_KIND } from './pad-sensors';
import { LEDMATRIX_KIND } from './led-matrix';
import type { Readout } from './readout';
import { CODE } from './board-loader';
import {
	OLED_ASLEEP,
	OLED_KIND,
	OLED_LEGS,
	OLED_PULL_UP,
	OLED_SUPPLY,
	OLED_SUPPLY_SLACK,
	oledAddress,
	oledDevice
} from './oled';
import { ULTRASONIC_KIND, ULTRASONIC_SUPPLY_CURRENT, ultrasonicDeviceName, VOLTS_PER_CM } from './ultrasonic';
import {
	analogTerminals,
	mcuBlock,
	mcuLeg,
	groundLeg,
	negativeSupply,
	positiveSupply,
	type ChipBlock,
	type ChipDef,
	type ChipVolts
} from './chip-kinds';
import { MCU_FALLING, MCU_RISING, mcuFacts, mcuPin, PORT_PULL_UP_OHMS } from './chips-mcu';
import { I2C_MASTER_KIND, SPI_MASTER_KIND } from './adapter';
import { USB_SERIAL_OHMS, usbSerialName } from './serial';
import { unfoldBlocks, type Tie } from './blocks';
import { pinLabel } from './nets';
import { parseContents } from './memory';
import { DEFAULT_FAMILY, logicFamily, type LogicFamily } from './logic';
import type { FamilyPlan } from './chip-levels';
import { definitionFor, DIODE_PRESETS, isGroundName, netNameOf, sheetOf, subcircuitOf, type Instance, type Schematic } from './model';
import {
	buildConnectivity,
	floatingLogicInputs,
	pinKey,
	type Connectivity,
	type Net
} from './nets';
import {
	bjtFromCard,
	cardFor,
	diodeFromCard,
	expandSubcircuit,
	mosfetFromCard,
	parseSubcircuits,
	portInjections,
	type ModelCard,
	type PortInjection
} from '../spice';

export interface NetNames {
	analog?: string;
	digital?: string;
	/**
	 * The digital net the inputs on this net read, where it is not `digital`.
	 *
	 * A net that is driven by a logic output, read by a logic input, and also
	 * wired to something analog is two things: what the output drives — which
	 * goes into the analog node through a bridge — and what the node has become
	 * after the analog side has had its say, which is what the input reads
	 * through a bridge the other way. With one digital net for both, the bridge
	 * reading the node back drove the same net the output was driving, and an
	 * LED that pulled the node down to its forward voltage had the net resolve
	 * to "unknown" — the output and its own echo disagreeing — rather than to
	 * what it was: high on the driving side, and not high enough to read on the
	 * other.
	 */
	readBack?: string;
	/** `readBack`, once something writes it: a node with no defined level is not read. */
	level?: string;
	/** Of a net with no node, what its levels are, where not the drawing's family's. */
	levels?: { low: number; high: number };
}

/**
 * The logic signal that says what level a net is at, for whoever looks at it
 * and drives nothing: a scope row, a decoder. On a mixed net that is what the
 * inputs read, since a pin that is only reading puts nothing on `digital`.
 */
export const levelSignal = (names: NetNames | undefined): string | undefined => names?.level ?? names?.digital;

/** A field that takes a number and holds something else. */
export interface Unread {
	name: string;
	param: ParamDef;
	value: unknown;
	/** The warning that says so, to tell it from the others. */
	said: string;
}

export interface CompileResult {
	/** What the run does not use as written. Each is in `warnings` too. */
	unread?: Unread[];
	/** JSON accepted by the engine. `null` when `errors` is non-empty. */
	netlist: unknown | null;
	/** Net index -> the names it was given. */
	names: Map<number, NetNames>;
	/**
	 * Nets carrying a logic input that nothing holds at either rail, given which
	 * switches are closed at the instant being drawn.
	 *
	 * Their voltage is whatever leakage decided, which is not a measurement of
	 * anything — so the drawing shows them as undetermined rather than printing a
	 * number that looks exactly like a real one.
	 *
	 * A question about an instant rather than about the drawing, and that is the
	 * whole point of it: a node fed through a closed switch is being held, and
	 * labelling it "floating" while five volts sits on it is the same lie as
	 * printing a number for one that really is adrift. Pass an empty set for the
	 * worst case, which is what a drawing with no run behind it is showing.
	 */
	floatingAt: (closedSwitches: ReadonlySet<string>) => Set<number>;
	errors: string[];
	warnings: string[];
	/** The chips with a family set that have the drawing's: their supply is not a fixed voltage. */
	drawingLevels?: ReadonlySet<string>;
	connectivity: Connectivity;
	/**
	 * Where the current at each terminal of a placed subcircuit comes from.
	 *
	 * A subcircuit is flattened before the engine sees it, so there is no element
	 * by that name to ask: its current lives spread across `X1.R1`, `X1.Q1:b` and
	 * the rest. The drawing needs that spelled out or it has nothing to accumulate
	 * at those pins, and a net whose only part is an imported one animates as
	 * carrying nothing.
	 */
	portFlow: Map<string, PortInjection[]>;
	/** The multimeters, and where each reads. */
	meters: MeterSpec[];
	/** The frequency counters and wattmeters. */
	readouts: Readout[];
	/** Kinds whose code was not loaded, so that their parts are not in the netlist. */
	pending: string[];
	/** The bench supplies, and where each channel's readings are taken. */
	supplies: SupplySpec[];
	/** The LCDs whose backlight and contrast are the circuit's, and where each takes its contrast from. */
	glasses: GlassSpec[];
}

export function num(instance: Instance, key: string, fallback = 0): number {
	const raw = instance.params[key];
	const value = typeof raw === 'number' ? raw : Number(raw);
	return Number.isFinite(value) ? value : fallback;
}

function str(instance: Instance, key: string, fallback = ''): string {
	const raw = instance.params[key];
	return raw === undefined ? fallback : String(raw);
}

/** Translate the UI's simplified waveform controls into the engine's format. */
function waveform(instance: Instance): unknown {
	const kind = str(instance, 'waveform', 'dc');
	const amplitude = num(instance, 'value', 0);
	const offset = num(instance, 'offset', 0);
	const frequency = Math.max(num(instance, 'frequency', 1000), 1e-9);

	if (kind === 'sine') {
		// `delay` and `damping` the engine has and nothing here sets: a delayed or
		// decaying sine is a different waveform rather than a knob on this one.
		return {
			type: 'sine',
			offset,
			amplitude,
			frequency,
			delay: 0,
			damping: 0,
			phase: num(instance, 'phase', 0)
		};
	}
	if (kind === 'pulse') {
		const period = 1 / frequency;
		const duty = Math.min(Math.max(num(instance, 'duty', 0.5), 0.01), 0.99);
		const high = period * duty;
		// Fast but finite edges. Instantaneous ones are not physical and give the
		// transient loop nothing to land on.
		const edge = Math.min(period / 1000, high / 10);
		// The engine measures `width` from the top of the rising edge, so a duty
		// cycle handed over as-is came out long by one edge — a pulse asked to be
		// high half the time was high a little more than half.
		const width = Math.max(high - edge, edge);
		return {
			type: 'pulse',
			v1: offset,
			v2: offset + amplitude,
			delay: 0,
			rise: edge,
			fall: edge,
			width,
			period
		};
	}
	return { type: 'dc', value: amplitude };
}

/**
 * Fold a pasted `.model` card over what the part's own fields say.
 *
 * The card wins where the two overlap. Pasting one is an explicit statement that
 * *this* is the part, and a field that quietly outranked it would leave someone
 * looking at a 2N3904 that behaves like the generic transistor it replaced.
 *
 * What the card could not be used for goes back to the caller by name. A card
 * carries twenty-odd parameters and this engine models eight of them, and the
 * difference is not a rounding error — a 2N3904 without its `IKF` keeps its gain
 * at currents where the real one has lost most of it. Reporting it is the
 * difference between a simplification and a lie.
 */
function withCard(
	instance: Instance,
	base: Record<string, unknown>,
	fold: (card: ModelCard) => { model: Record<string, number>; ignored: string[] },
	report: (message: string) => void
): unknown {
	const card = cardFor(str(instance, 'spice', ''), instance.kind);
	if (!card) return base;

	const { model, ignored } = fold(card);
	if (ignored.length > 0) {
		report(
			later('{name}: {model} sets {names}. These are not modelled.', { name: instance.name, model: card.name, names: ignored.join(', ') })
		);
	}
	return { ...base, ...model };
}

/**
 * A diode built from its own fields rather than from which of two names it went
 * by.
 *
 * There is one diode equation, and a 1N4148, a Schottky and a germanium part are
 * the same device with different numbers in it. The preset on the part fills
 * those numbers in; from there they are the part, so anything on the market can
 * be described without waiting for it to be added to a list.
 */
function diodeModel(instance: Instance): Record<string, unknown> {
	const n = num(instance, 'n', 1.752);
	const rs = num(instance, 'rs', 0.568);
	// The engine's breakdown voltage is at 1 mA, and a data sheet's at its test
	// current: what the junction and the series resistance add between is taken off.
	const test = Math.max(num(instance, 'izt', 1e-3), 1e-3);
	const above = n * 0.025865 * Math.log(test / 1e-3) + (test > 1e-3 ? test * rs : 0);
	return {
		is: num(instance, 'is', 2.52e-9),
		n,
		rs,
		cj0: num(instance, 'cj0', 4e-12),
		tt: num(instance, 'tt', 5e-9),
		bv: ZENERS.includes(str(instance, 'model', 'silicon')) ? Math.abs(num(instance, 'breakdown', 5.1)) - above : null,
		temp: 300.15,
		...flicker(instance)
	};
}

/** A part's flicker noise, where it was given any. */
function flicker(instance: Instance): { kf?: number; af?: number } {
	const kf = num(instance, 'kf', 0);
	return kf > 0 ? { kf, af: num(instance, 'af', 1) } : {};
}

/** The engine's op-amp noise, which a netlist need not repeat. */
const OPAMP_NOISE = { v_noise: 20e-9, i_noise: 0, noise_corner: 0 } as const;

/** What of an op-amp's noise differs from the engine's own. */
function opampNoise(noise: Partial<Record<keyof typeof OPAMP_NOISE, number>>) {
	return Object.fromEntries(
		Object.entries(noise).filter(([key, value]) => value !== OPAMP_NOISE[key as keyof typeof OPAMP_NOISE])
	);
}

/**
 * Flicker noise is over the gate's area, so a channel that has any needs a
 * length: a level 1 part carries only W/L, over a length of one metre. SPICE's
 * default of 100 µm stands in, at the same ratio.
 */
function sizedForNoise(card: unknown): unknown {
	const model = card as Record<string, unknown>;
	if (!(Number(model.kf) > 0) || model.l !== 1) return model;
	return { ...model, w: Number(model.w) * 1e-4, l: 1e-4 };
}


/** The set a part is matched in, or null. Each copy of a block has sets of its own. */
function matchedSet(instance: Instance): string | null {
	const set = Math.round(num(instance, 'match', 0));
	const block = instance.name.slice(0, instance.name.lastIndexOf('.') + 1);
	return set > 0 ? `set ${block}${set}` : null;
}

const TOLERANCED = {
	resistor: ['resistance', 1000],
	capacitor: ['capacitance', 1e-6],
	electrolytic: ['capacitance', 100e-6],
	inductor: ['inductance', 1e-3],
	potentiometer: ['resistance', 10e3]
} as const;

/** A part whose value its tolerance lets move. */
export interface TolerancedPart {
	name: string;
	quantity: 'resistance' | 'capacitance' | 'inductance';
	value: number;
	percent: number;
	/** The matched set it moves with. */
	set: string | null;
}

/** The parts of a drawing that have a tolerance, those inside blocks too. */
export function tolerancedParts(sheet: Schematic): TolerancedPart[] {
	return unfoldBlocks(sheet).schematic.instances.flatMap((instance) => {
		const found = TOLERANCED[instance.kind as keyof typeof TOLERANCED];
		const percent = num(instance, 'tolerance', 0);
		if (!found || percent <= 0) return [];
		const [quantity, fallback] = found;
		return [{ name: instance.name, quantity, value: num(instance, quantity, fallback), percent, set: matchedSet(instance) }];
	});
}

/**
 * A part's value, drawn from inside its tolerance band.
 *
 * A 1% resistor is a 1% resistor: the number printed on it is the middle of a
 * band, and a circuit that only works at the middle does not work. One run at
 * nominal can never say so, so this picks a value for each part and holds it
 * there for the whole run — a circuit built once out of real parts, not a
 * circuit whose values jitter as it goes.
 *
 * Deterministic in the seed and the part's *name*, so the same sample can be
 * re-run, shared in a link and quoted in a bug report. Not its id: those are
 * regenerated every time a document is opened or a link followed, which would
 * have made the one property this feature exists for — that a sample is a thing
 * you can hand to somebody — quietly false. Uniform across the band rather than
 * bell-shaped: a tolerance is a bound the manufacturer guarantees, and parts are
 * binned besides, so a normal distribution would be a more confident claim than
 * anyone has grounds for.
 */
function drawn(instance: Instance, key: string, nominal: number, seed: number): number {
	const percent = num(instance, 'tolerance', 0);
	if (!seed || percent <= 0) return nominal;

	// A small integer hash of the seed and this part's identity. Nothing
	// cryptographic is needed; it only has to be well-spread and repeatable.
	let h = (seed * 2654435761) >>> 0;
	const set = matchedSet(instance);
	for (const text of set ? [set] : [instance.name, key]) {
		for (let i = 0; i < text.length; i++) {
			h = (Math.imul(h ^ text.charCodeAt(i), 16777619) + 1) >>> 0;
		}
	}
	const unit = (h >>> 8) / 0x1000000;
	return nominal * (1 + (percent / 100) * (unit * 2 - 1));
}

/** Whether a pin touches nothing at all. */
export function lone(connectivity: Connectivity, instance: Instance, pin: string): boolean {
	const key = pinKey(instance.id, pin);
	if (connectivity.lone) return connectivity.lone.has(key);
	const net = connectivity.nets[connectivity.netOfPin.get(key) ?? -1];
	return !net || (net.pins.length < 2 && net.points.length < 2);
}

/**
 * Whether no current can come or go by a pin: past it, and through any
 * capacitors there, is no leg of another part. A wire or a strip of a board
 * does not count, nor does a name or a probe.
 */
function openLeg(connectivity: Connectivity, instance: Instance, pin: string): boolean {
	const seen = new Set<number>();
	const reaches = (key: string): boolean => {
		const net = connectivity.nets[connectivity.netOfPin.get(key) ?? -1];
		if (!net || seen.has(net.index)) return false;
		seen.add(net.index);
		return net.pins.some(({ instance: other, pin: leg }) => {
			if (other.id === instance.id || ['probe', 'label', 'port'].includes(other.kind)) return false;
			if (other.kind !== 'capacitor' && other.kind !== ELECTROLYTIC_KIND) return true;
			return definitionFor(other).pins.some(
				(next) => next.name !== leg.name && reaches(pinKey(other.id, next.name))
			);
		});
	};
	return !reaches(pinKey(instance.id, pin));
}

/** A supply leg of a chip that does not do its work, and why. */
export interface SupplyFault {
	leg: string;
	/** On nothing, on its partner's net, a positive one on ground, or on a net that reaches no supply, or no ground. */
	why: 'open' | 'joined' | 'grounded' | 'unfed';
	/** The chip's other supply leg. */
	other: string;
}

/**
 * Why a chip has no supply: its positive leg first. Empty when it has one.
 *
 * Its positive leg has to reach a source — a supply terminal or a voltage
 * source — and its negative leg the reference, each directly or through parts
 * that conduct at DC: a regulator's zener and resistor are a supply as far as
 * the chip can tell. Another chip is not a way through, or two unpowered chips
 * would vouch for each other. Deliberately forgiving past that: this is for
 * the leg left off, tied to the wrong rail or to its partner, not for judging
 * how good a supply is.
 */
export function supplyFaults(chip: Instance, schematic: Schematic, connectivity: Connectivity): SupplyFault[] {
	const legs = definitionFor(chip).pins.map((pin) => pin.name);
	const positive = legs.find((pin) => pin === 'VCC' || pin === 'VDD');
	const negative = groundLeg(legs);
	if (!positive || !negative) return [];
	const netOf = (instance: Instance, pin: string) =>
		connectivity.netOfPin.get(pinKey(instance.id, pin));
	const high = netOf(chip, positive);
	const low = netOf(chip, negative);
	const onPositive = (why: SupplyFault['why']): SupplyFault => ({ leg: positive, why, other: negative });
	const onNegative = (why: SupplyFault['why']): SupplyFault => ({ leg: negative, why, other: positive });
	if (high === undefined || low === undefined) {
		return [...(high === undefined ? [onPositive('open')] : []), ...(low === undefined ? [onNegative('open')] : [])];
	}
	if (high === low) return [onPositive('joined')];
	if (connectivity.nets[high].isGround) return [onPositive('grounded')];

	const { through, sourced } = dcGraph(schematic, connectivity);
	const faults: SupplyFault[] = [];
	if (!fed(high, schematic, connectivity)) faults.push(onPositive('unfed'));
	// A negative supply is a rail of its own rather than ground: a split-supply
	// op-amp's VEE sits on a source, and only reaches ground through it.
	const settled = (index: number) =>
		connectivity.nets[index].isGround || (negative === 'VEE' && sourced.has(index));
	if (!reaches(through, low, settled)) faults.push(onNegative('unfed'));
	return faults;
}

/** Whether parts that conduct at DC lead from a net to one that is `found`. */
function reaches(through: ReadonlyMap<number, number[]>, from: number, found: (index: number) => boolean): boolean {
	const seen = new Set([from]);
	const queue = [from];
	while (queue.length > 0) {
		const at = queue.pop()!;
		if (found(at)) return true;
		for (const next of through.get(at) ?? []) {
			if (!seen.has(next)) {
				seen.add(next);
				queue.push(next);
			}
		}
	}
	return false;
}

/** Whether they lead from a net to a source. */
export function fed(net: number, schematic: Schematic, connectivity: Connectivity): boolean {
	const { through, sourced } = dcGraph(schematic, connectivity);
	return reaches(through, net, (index) => sourced.has(index) && !connectivity.nets[index].isGround);
}

/** Why a chip has no supply, as the compile says it, or null when it has one. */
export function chipUnpowered(chip: Instance, schematic: Schematic, connectivity: Connectivity): string | null {
	const [fault] = supplyFaults(chip, schematic, connectivity);
	return fault ? supplyFaultReason(fault) : null;
}

function supplyFaultReason({ leg, why, other }: SupplyFault): string {
	switch (why) {
		case 'open':
			return later('its {leg} leg is not connected to anything.', { leg });
		case 'joined':
			return later('its {leg} and {otherLeg} legs are on the same net.', { leg, otherLeg: other });
		case 'grounded':
			return later('its {leg} leg is on the ground net.', { leg });
		case 'unfed':
			if (leg === 'VEE') return later('its {leg} leg reaches neither ground nor a supply.', { leg });
			return leg === 'GND' || leg === 'VSS'
				? later('its {leg} leg does not reach ground.', { leg })
				: later('its {leg} leg reaches no supply.', { leg });
	}
}

/** What the compile says of a chip with no supply. A breadboard says it better, by its pins, and leaves this one out. */
export function unpoweredWarning(name: string, fault: SupplyFault): string {
	return later('{name} is not powered: {reason} Its outputs are undetermined.', { name, reason: supplyFaultReason(fault) });
}

/**
 * Nets joined through parts that conduct at DC, and the nets a source sits on.
 *
 * Once per compile, however many chips ask: a page of a few hundred of them
 * rebuilding it each was a few hundred walks over every part.
 */
const dcGraphs = new WeakMap<Connectivity, { through: Map<number, number[]>; sourced: Set<number> }>();

function dcGraph(schematic: Schematic, connectivity: Connectivity) {
	const known = dcGraphs.get(connectivity);
	if (known) return known;
	const through = new Map<number, number[]>();
	const sourced = new Set<number>();
	const link = (a: number, b: number) => {
		const list = through.get(a);
		if (list) list.push(b);
		else through.set(a, [b]);
	};
	for (const instance of schematic.instances) {
		// A board holds its own rails, so a chip powered from one has a supply.
		for (const leg of Object.keys(chipOf(instance.kind)?.power?.rails ?? {})) {
			const index = connectivity.netOfPin.get(pinKey(instance.id, leg));
			if (index !== undefined) sourced.add(index);
		}
		// A meter's current jack is a few ohms to COM, so a supply comes through it.
		if (instance.kind === METER_KIND) {
			const a = connectivity.netOfPin.get(pinKey(instance.id, 'A'));
			const com = connectivity.netOfPin.get(pinKey(instance.id, 'COM'));
			if (a !== undefined && com !== undefined) {
				link(a, com);
				link(com, a);
			}
		}
		if (chipOf(instance.kind) || NO_DC_PATH.has(instance.kind)) continue;
		const on = definitionFor(instance)
			.pins.filter((pin) => pin.domain === 'analog')
			.map((pin) => connectivity.netOfPin.get(pinKey(instance.id, pin.name)))
			.filter((index): index is number => index !== undefined);
		// A supply's channels are isolated: a path through one does not reach the other.
		if (instance.kind === SUPPLY_KIND) {
			for (let i = 0; i + 1 < on.length; i += 2) {
				sourced.add(on[i]).add(on[i + 1]);
				link(on[i], on[i + 1]);
				link(on[i + 1], on[i]);
			}
			continue;
		}
		if (instance.kind === 'supply' || instance.kind === 'vsource' || instance.kind === 'battery' || instance.kind === GENERATOR_KIND) {
			for (const index of on) sourced.add(index);
		}
		for (let i = 1; i < on.length; i++) {
			link(on[0], on[i]);
			link(on[i], on[0]);
		}
	}
	const graph = { through, sourced };
	dcGraphs.set(connectivity, graph);
	return graph;
}

/**
 * Parts that carry no current at DC, the same list the floating-input check
 * uses — and the display modules and the servo, which do, from VCC to GND,
 * but as a load: a chip's supply that reached ground through one would be no
 * supply at all.
 */
const NO_DC_PATH = new Set([
	'capacitor',
	ELECTROLYTIC_KIND,
	'varcap',
	'crystal',
	'isource',
	'cccs',
	'probe',
	'port',
	'label',
	LCD_KIND,
	LCD2004_KIND,
	LCD_PARALLEL_KIND,
	LCD2004_PARALLEL_KIND,
	MATRIX_KIND,
	SERVO_KIND,
	TEMPERATURE_KIND,
	ULTRASONIC_KIND,
	PIXELS_KIND,
	DHT_KIND,
	DS18B20_KIND,
	OLED_KIND,
	...HAND_KINDS,
	DIP_KIND,
	// The sensor boards are a load across their supply too.
	...Object.keys(COMPARATOR_SENSORS),
	WATER_KIND,
	TOUCH_KIND,
	// Its V jack is 10 MΩ: no supply comes through it. The current jack is linked apart.
	METER_KIND
]);

/** The last compile, and what it was a compile of. */
let lastCompile: { signature: string; result: CompileResult } | null = null;

/**
 * Everything a compile reads, apart from where things are drawn.
 *
 * Dragging a part changes the drawing on every frame and the circuit on
 * almost none of them: the same parts, the same values, the same pins on the
 * same nets. Everything the compile decides — names, netlist, warnings —
 * follows from these, so when they have not changed its answer has not either.
 * Only the connectivity, which says where each net runs on the page, is new.
 *
 * Each net contributes the flags the compile reads off it, its pins in order,
 * and the two geometric facts it asks: whether it runs through more than one
 * point, and whether any wire of the drawing itself reaches it.
 */
function compileSignature(
	sheet: Schematic,
	schematic: Schematic,
	connectivity: Connectivity,
	temperature: number,
	seed: number,
	family: string
): string {
	const drawn = new Set(sheet.wires.flatMap((w) => w.points.map((p) => pointKey(p.x, p.y))));
	const parts: string[] = [`${temperature}|${seed}|${family}`];
	for (const s of sheet.subcircuits ?? []) parts.push(`x${s.id}|${s.name}|${s.ports.join()}|${s.source}`);
	for (const i of schematic.instances) {
		parts.push(`i${i.id}|${i.kind}|${i.name}|${i.rotation}|${JSON.stringify(i.params)}`);
	}
	for (const net of connectivity.nets) {
		parts.push(
			`n${+net.isGround}${+net.hasAnalog}${+net.hasDigitalInput}${+net.hasDigitalOutput}` +
				`${+(net.points.length >= 2)}${+net.points.some((key) => drawn.has(key))}|` +
				net.pins.map((ref) => `${ref.instance.id}:${ref.pin.name}`).join(',')
		);
	}
	parts.push(`lone|${[...(connectivity.lone ?? [])].sort().join(',')}`);
	return parts.join('\n');
}

/**
 * What the compile says of a part with every pin on one net. A breadboard
 * says it better, in strips and jumpers, and leaves this one out.
 */
export function shortedWarning(name: string): string {
	return later('{name} is shorted out: all pins are on the same net. A wire probably crosses it.', { name });
}

/** What the compile says of two supplies wired to one net at two voltages, of which the second is used. */
export function railWarning(name: string, volts: number, used: string, usedVolts: number): string {
	return later('{name} and {used} are on the same net but set to {volts} V and {usedVolts} V. Using {usedVolts} V.', { name, used, volts, usedVolts });
}

const RAIL_WARNING = /^(.+?) and (.+?)( are on the same net but set to .+ V and .+ V\. Using .+ V\.)$/;

/**
 * The supplies at two voltages on one net that the whole drawing has and the
 * inside of a block, compiled alone, does not show.
 *
 * Inside a block the issues are the inside's own, compiled as drawn. But a
 * supply's rail reaches past the box, by its name or through a port, and a
 * wire drawn or a voltage set in here can put it on a net held at another
 * voltage outside — which the same edit on the drawing would have reported.
 * The whole drawing names a part inside a copy under the copy's name
 * (`B1.PWR1`); a warning about two parts of one copy that the inside already
 * gives under their own names is left out.
 */
export function railWarningsBeyond(inside: readonly string[], whole: readonly string[]): string[] {
	const said = new Set(inside);
	const copy = (name: string) => name.slice(0, name.lastIndexOf('.') + 1);
	return whole.filter((warning) => {
		const match = RAIL_WARNING.exec(warning);
		if (match === null) return false;
		// The same two parts only when both are in one copy: a supply outside
		// that shares a name with one inside is another part.
		const [, first, second, rest] = match;
		const prefix = copy(first);
		if (prefix === '' || copy(second) !== prefix) return true;
		return !said.has(`${first.slice(prefix.length)} and ${second.slice(prefix.length)}${rest}`);
	});
}

/** What is said of a drawing with nothing at 0 V. Named, so that a face with no symbols can say it another way. */
export const NO_GROUND = later('No ground. Add a ground symbol as the 0 V reference.');

/** What is said of a microcontroller with nothing to run. */
export const noProgram = (name: string) =>
	later('{name} has no program loaded. Load a .hex file in the inspector.', { name });

/** What is said of a net label with no other of its name. */
export const onlyPoint = (name: string, net: string) =>
	later('{name} is the only point named {net}, so it joins nothing.', { name, net });

const NONE_HEARD: ReadonlySet<string> = new Set();

/** The gain of the phototransistor in an optocoupler. */
const COUPLER_BETA = 200;

/**
 * The two contacts of a relay, moved by the voltage across `coil`, which is the
 * coil's current. The one that rests closed reads it negated.
 */
export function changeover(
	name: string,
	{ com, no, nc, coil: [plus, minus], pullIn, dropOut, r_on, r_off }: { com: string; no: string; nc: string; coil: readonly [string, string]; pullIn: number; dropOut: number; r_on: number; r_off: number }
): unknown[] {
	return [
		{ type: 'switch', name: `${name}:no`, a: com, b: no, control_plus: plus, control_minus: minus, model: { v_on: pullIn, v_off: dropOut, r_on, r_off, latch: true } },
		{ type: 'switch', name: `${name}:nc`, a: com, b: nc, control_plus: minus, control_minus: plus, model: { v_on: -dropOut, v_off: -pullIn, r_on, r_off, latch: true, closed: true } }
	];
}

/**
 * `ties` are conductors the drawing does not show, joined to the ones the
 * blocks' unfolding adds: a lowered breadboard's strips, jumpers and legs.
 * The cache needs nothing for them, since it is keyed on the nets they shape.
 *
 * `heard` are pins, as `pinKey`s, to drive with nothing else on them: a
 * board's TX that only goes to its USB converter has no wire to read it off.
 */
/** What a part's own code is given: the part, and the ways into the netlist being built. See `part-code.ts`. */
export interface Netlisting {
	instance: Instance;
	name: string;
	schematic: Schematic;
	connectivity: Connectivity;
	family: string;
	components: unknown[];
	devices: unknown[];
	/** Crossings between the analog side and the digital one that the part makes itself. */
	bridges: unknown[];
	/** The instruments that work out their own reading of a run. */
	readouts: Readout[];
	/** Logic nets a part drives with levels of its own, not the drawing's. */
	drives: Map<string, LogicFamily>;
	warnings: string[];
	/** The node a leg is on. */
	analogOf: (instance: Instance, pin: string) => string;
	/** The digital net a leg is on. */
	digitalOf: (instance: Instance, pin: string) => string;
	/** The voltage a net is held at with nothing running, where that is known. */
	restingVolts: (net: number | undefined) => number | undefined;
	/** What the package draws from its supply legs, and by what. */
	closeSupply: (
		instance: Instance,
		layout: readonly string[],
		plusLeg: string | undefined,
		minusLeg: string | undefined,
		figure: number | null,
		firstComponent: number,
		firstDevice: number
	) => void;
	/** Counts a part left out for want of a supply. */
	leftDead: () => void;
}

export function compileSchematic(
	sheet: Schematic,
	temperature = 300.15,
	seed = 0,
	family = DEFAULT_FAMILY,
	ties: readonly Tie[] = [],
	heard: ReadonlySet<string> = NONE_HEARD
): CompileResult {
	// Blocks are unfolded before anything else looks: from here on the drawing
	// is flat, with the insides of every block in it under `B1.` names and the
	// boxes themselves still standing where their pins are.
	const unfolded = unfoldBlocks(sheet);
	const connectivity = buildConnectivity(unfolded.schematic, [...unfolded.ties, ...ties]);
	// The runs of wire alone, which the rail check reads: a jumper between two
	// runs a name already joins changes nothing else the signature sees.
	const supplies = unfolded.schematic.instances.filter((i) => i.kind === 'supply');
	const runs =
		supplies.length > 1 ? buildConnectivity(unfolded.schematic, [...unfolded.ties, ...ties], { names: false }) : null;
	const signature =
		compileSignature(sheet, unfolded.schematic, connectivity, temperature, seed, family) +
		(runs ? `\nruns|${supplies.map((i) => runs.netOfPin.get(pinKey(i.id, 'v'))).join(',')}` : '') +
		(heard.size > 0 ? `\nheard|${[...heard].sort().join(',')}` : '');
	// Not one that left a part out for want of its code, which may be in by now.
	if (lastCompile?.signature === signature && lastCompile.result.pending.length === 0) return { ...lastCompile.result, connectivity };
	const result = compileFresh(sheet, temperature, seed, family, unfolded, connectivity, runs, heard);
	lastCompile = { signature, result };
	return result;
}

function compileFresh(
	sheet: Schematic,
	temperature: number,
	seed: number,
	family: string,
	unfolded: ReturnType<typeof unfoldBlocks>,
	connectivity: Connectivity,
	runs: Connectivity | null,
	heard: ReadonlySet<string>
): CompileResult {
	const schematic = unfolded.schematic;
	const errors: string[] = [];
	const warnings: string[] = [];
	const names = new Map<number, NetNames>();

	// ---- name every net -------------------------------------------------
	let analogCounter = 0;
	let digitalCounter = 0;
	/**
	 * Whether anything in the drawing refers to the reference node at all.
	 *
	 * A ground symbol is the obvious way, and it is not the only one. A supply
	 * terminal is a source with its negative end already on ground — that is what
	 * the symbol means — so a drawing with one in it is referenced whether or not
	 * anybody drew the return path. Demanding a ground symbol beside it was a
	 * check that outlived the circuit it was written for: it read "no ground
	 * symbol" and reported "no reference", which stopped being the same thing the
	 * moment the supply terminal existed.
	 *
	 * A voltage source is not the same case. Both of its ends are pins on the
	 * drawing, and if neither reaches ground the whole loop floats away from the
	 * reference — which is a singular matrix rather than a circuit.
	 */
	const grounded =
		connectivity.nets.some((n) => n.isGround) ||
		schematic.instances.some((i) => i.kind === 'supply');

	for (const net of connectivity.nets) {
		const entry: NetNames = {};
		if (net.isGround) entry.analog = 'gnd';
		else if (net.hasAnalog) entry.analog = `n${++analogCounter}`;
		if (net.hasDigitalInput || net.hasDigitalOutput) entry.digital = `d${++digitalCounter}`;
		if (entry.analog && net.hasDigitalInput && net.hasDigitalOutput) {
			entry.readBack = `${entry.digital}_in`;
		}
		names.set(net.index, entry);
	}

	for (const name of unfolded.cycles) {
		errors.push(later('{name} is placed inside itself. Delete the copy inside it.', { name }));
	}
	if (schematic.instances.length === 0) {
		errors.push(later('The circuit is empty. Add a part or open an example.'));
	} else if (
		!grounded &&
		// A pattern generator's ground lead left open asks for no 0 V of a circuit of logic alone.
		connectivity.nets.some((n) => n.hasAnalog && !n.pins.every((ref) => ref.instance.kind === PATTERN_KIND && ref.pin.name === 'GND'))
	) {
		errors.push(NO_GROUND);
	}

	// The points the drawing's own wires pass through, for telling a box's pin
	// with a wire on it from one with nothing but its own insides behind it.
	const drawnPoints = new Set(sheet.wires.flatMap((w) => w.points.map((p) => pointKey(p.x, p.y))));
	for (const instance of schematic.instances) {
		const def = definitionFor(instance);
		const box = blockOf(schematic, instance.kind) !== null;
		const optional = new Set(chipOf(instance.kind)?.optional ?? []);
		for (const pin of def.pins) {
			// A microcontroller's spare pins are left open on every board there is.
			if (optional.has(pin.name)) continue;
			// Nor is a position of a DIP switch that a circuit has no use for.
			if (instance.kind === DIP_KIND) continue;
			// Nor is a matrix module's DOUT: it is there to chain the next
			// module on, and the last one in a chain, or the only one, has it open.
			if (instance.kind === MATRIX_KIND && pin.name === 'DOUT') continue;
			// Nor a curve tracer's leads: a trace says which it lacks.
			if (instance.kind === TRACER_KIND) continue;
			// Nor a pattern generator's trigger, which warns itself where it waits for one,
			// nor its ground lead: its lines are from 0 V with it or without.
			if (instance.kind === PATTERN_KIND && (pin.name === 'TRG' || pin.name === 'GND')) continue;
			// Nor is an SPI master's MISO: many a part is only written to.
			if (instance.kind === SPI_MASTER_KIND && pin.name === 'MISO') continue;
			// Nor is the contact of a relay that a circuit has no use for.
			if ((instance.kind === 'relay' && (pin.name === 'no' || pin.name === 'nc')) || (instance.kind === RELAY_MODULE_KIND && (pin.name === 'NO' || pin.name === 'NC'))) continue;
			if (instance.kind === LCD_PARALLEL_KIND || instance.kind === LCD2004_PARALLEL_KIND) {
				// On four data wires an LCD has D0 to D3 open, and needs them so.
				if (/^D[0-3]$/.test(pin.name) && [0, 1, 2, 3].every((bit) => lone(connectivity, instance, `D${bit}`))) continue;
				// What an open R/W or contrast pin does is said where the module is built.
				if (pin.name === 'RW' || pin.name === 'VO') continue;
			}
			// Nor is a logic output nothing reads: a flip-flop's Q̅, the spare half
			// of a dual part, the last stage of a divider whose carry goes nowhere.
			// A real board leaves those open as a matter of course; what is worth a
			// warning is an input nothing drives, which reads as unknown.
			if (pin.domain === 'digital' && pin.direction === 'out') continue;
			// Or a digit's decimal point, left unwired on every clock and counter
			// that shows whole numbers.
			if ((instance.kind === 'display7' || instance.kind === 'display7x4') && pin.name === 'dp') continue;
			// Or a colour of an RGB LED the circuit does not use.
			if (instance.kind === RGB_KIND && spareColour(pin.name, (name) => lone(connectivity, instance, name))) continue;
			// Or a bar of a bar graph with neither of its legs wired: nobody uses it.
			if (instance.kind === 'bargraph') {
				const other = `${pin.name[0] === 'a' ? 'k' : 'a'}${pin.name.slice(1)}`;
				if (lone(connectivity, instance, other)) continue;
			}
			// Or the output of a sensor's board that the circuit does not read.
			if ((pin.name === 'AO' || pin.name === 'DO' || pin.name === 'OUT') && comparatorSensor(instance.kind)) continue;
			if ((instance.kind === WATER_KIND && pin.name === 'S') || (instance.kind === TOUCH_KIND && pin.name === 'IO')) continue;
			// Or a row or a column of a matrix that nothing drives: a dark line of it.
			if (instance.kind === LEDMATRIX_KIND) {
				const wired = (first: string) => Array.from({ length: 8 }, (_, i) => `${first}${i + 1}`).some((other) => !lone(connectivity, instance, other));
				if (wired('R') && wired('C')) continue;
			}
			// Or a channel of a supply with neither of its terminals wired.
			if (instance.kind === SUPPLY_KIND) {
				const legs = SUPPLY_LEGS.find((channel) => (channel as readonly string[]).includes(pin.name))!;
				const spare = legs.every((leg) => {
					const net = connectivity.nets[connectivity.netOfPin.get(pinKey(instance.id, leg)) ?? -1];
					return connectivity.lone ? connectivity.lone.has(pinKey(instance.id, leg)) : !net || (net.pins.length < 2 && net.points.length < 2);
				});
				if (spare && supplySettings(instance.params).length > 1) continue;
			}
			// Or the meter's jack its function does not use.
			if (instance.kind === METER_KIND && pin.name === spareJack(instance.params)) continue;
			const index = connectivity.netOfPin.get(pinKey(instance.id, pin.name));
			const net = index === undefined ? undefined : connectivity.nets[index];
			// A pin with a wire hanging off it is fine — that is how you leave a
			// test point. Only a pin touching literally nothing is worth a warning.
			//
			// A box's pin is always on a net with the pins inside it, so for a box
			// the question is whether anything *else* is there: another part's
			// pin, or a wire somebody drew.
			const alone = box
				? !net ||
					(net.pins.every((ref) => ref.instance.id === instance.id || ref.instance.id.startsWith(`${instance.id}/`)) &&
						!net.points.some((key) => drawnPoints.has(key)))
				: !net ||
					(connectivity.lone
						? connectivity.lone.has(pinKey(instance.id, pin.name))
						: net.pins.length < 2 && net.points.length < 2);
			if (alone) {
				warnings.push(later('{pin} is not connected to anything.', { pin: pinLabel(instance.name, pin.name) }));
			}
		}

		// A part with every pin on one net is wired out of its own circuit: the
		// current goes round it instead of through it, so it does nothing at all.
		//
		// Worth saying out loud, because it is close to invisible on the canvas. It
		// is what a wire drawn straight past a component looks like — the symbol
		// sits on the line with a pin touching it at each end, exactly like a part
		// that is properly in series. The simulation is then correct and the
		// drawing is a lie, which is the worst combination to leave someone with.
		if (def.pins.length >= 2) {
			const nets = new Set(
				def.pins.map((pin) => connectivity.netOfPin.get(pinKey(instance.id, pin.name)))
			);
			if (nets.size === 1 && !nets.has(undefined)) {
				warnings.push(shortedWarning(instance.name));
			}
		}
	}

	// ---- names ------------------------------------------------------------
	// Supplies of one name are one rail, so one voltage. Two that disagree
	// cannot both be right, and picking one would run a circuit nobody drew.
	const rails = new Map<string, { name: string; volts: number }>();
	/** Pairs of supplies refused here, so the same-net warning below does not repeat them. */
	const clashing = new Set<string>();
	for (const instance of schematic.instances) {
		if (instance.kind !== 'supply') continue;
		const net = netNameOf(instance)!;
		const volts = num(instance, 'voltage', 5);
		const first = rails.get(net);
		if (isGroundName(net)) {
			errors.push(later('{name} is named {net}, the name of ground. Rename it.', { name: instance.name, net }));
		} else if (!first) {
			rails.set(net, { name: instance.name, volts });
		} else if (first.volts !== volts) {
			clashing.add(`${first.name}\u0000${instance.name}`);
			errors.push(
				later('{first} and {name} are both named {net} but set to {firstVolts} V and {volts} V. Set one voltage, or rename one.', { first: first.name, name: instance.name, net, firstVolts: first.volts, volts })
			);
		}
	}
	// A supply that shares its name carries the whole rail's current, not
	// what goes through the pin of a block it sits in: counted there, a load
	// outside fed by name would be reported as crossing the box's edge.
	const railCount = new Map<string, number>();
	for (const instance of schematic.instances) {
		if (instance.kind === 'supply') railCount.set(netNameOf(instance)!, (railCount.get(netNameOf(instance)!) ?? 0) + 1);
	}
	// By the rail a supply holds, not its own name: one of a unique name wired
	// to a shared one carries that rail's remote loads all the same.
	const supplyNet = (instance: Instance) => connectivity.netOfPin.get(pinKey(instance.id, 'v'));
	const supplies = schematic.instances.filter((i) => i.kind === 'supply');
	const sharedNets = new Set(
		supplies.filter((i) => (railCount.get(netNameOf(i)!) ?? 0) > 1).map(supplyNet)
	);
	const sharedRails = new Set(supplies.filter((i) => sharedNets.has(supplyNet(i))).map((i) => i.name));
	// Each wire run, alone, was held at the voltage of its first supply before
	// names joined. A run a name now holds at another voltage would change
	// without a word, so that is refused; a disagreement inside one run is
	// the old warning below. Said once per net.
	const nameClash = new Set<number>();
	if (runs) {
		const holder = new Map<number, { name: string; volts: number }>();
		const runHolder = new Map<number, { name: string; volts: number }>();
		for (const instance of supplies) {
			const net = supplyNet(instance);
			const run = runs.netOfPin.get(pinKey(instance.id, 'v'));
			if (net === undefined || run === undefined || connectivity.nets[net].isGround) continue;
			const here = { name: instance.name, volts: num(instance, 'voltage', 5) };
			if (!holder.has(net)) holder.set(net, here);
			if (runHolder.has(run)) continue;
			runHolder.set(run, here);
			const first = holder.get(net)!;
			const refused =
				clashing.has(`${first.name}\u0000${here.name}`) || clashing.has(`${here.name}\u0000${first.name}`);
			if (first.volts !== here.volts && !refused && !nameClash.has(net)) {
				nameClash.add(net);
				errors.push(
					later('{name} is set to {volts} V, but a name joins it to {first} at {firstVolts} V. Set one voltage, or rename one.', { name: here.name, volts: here.volts, first: first.name, firstVolts: first.volts })
				);
			}
		}
	}
	// A label that joins nothing is most often a name typed two ways.
	const namesakes = new Map<string, number>();
	const named = (instance: Instance) => `${sheetOf(instance.id)}\u0000${netNameOf(instance)}`;
	for (const instance of schematic.instances) {
		if (netNameOf(instance) !== null) namesakes.set(named(instance), (namesakes.get(named(instance)) ?? 0) + 1);
	}
	// One on a wire between two parts is not a slip: it says what the net is called.
	const joins = (label: Instance) => {
		const index = connectivity.netOfPin.get(pinKey(label.id, 'p'));
		const pins = index === undefined ? [] : connectivity.nets[index].pins;
		return pins.filter((ref) => ref.instance.kind !== 'label' && ref.instance.kind !== 'probe').length > 1;
	};
	for (const instance of schematic.instances) {
		if (instance.kind !== 'label') continue;
		const net = netNameOf(instance);
		if (net === null) warnings.push(later('{name} has no name, so it joins nothing.', { name: instance.name }));
		else if (!isGroundName(net) && namesakes.get(named(instance)) === 1 && !joins(instance)) {
			warnings.push(onlyPoint(instance.name, net));
		}
	}

	const analogOf = (instance: Instance, pin: string): string => {
		const index = connectivity.netOfPin.get(pinKey(instance.id, pin));
		return (index !== undefined && names.get(index)?.analog) || 'gnd';
	};
	// Filled before the parts are built, where a chip reads with levels of its own.
	let families: FamilyPlan | null = null;
	const digitalOf = (instance: Instance, pin: string): string => {
		const own = families?.ownRead.get(pinKey(instance.id, pin));
		if (own) return own;
		const index = connectivity.netOfPin.get(pinKey(instance.id, pin));
		const entry = index === undefined ? undefined : names.get(index);
		if (!entry?.digital) return `unused_${instance.id}_${pin}`;
		// An input on a net the analog side has a say in reads the node, not the
		// output that drives it.
		const reads = definitionFor(instance).pins.find((p) => p.name === pin)?.direction === 'in';
		return (reads && entry.readBack) || entry.digital;
	};

	// ---- components ------------------------------------------------------
	const components: unknown[] = [];
	const benches: SupplySpec[] = [];
	const meters: MeterSpec[] = [];
	const glasses: GlassSpec[] = [];
	const devices: unknown[] = [];
	const readouts: Readout[] = [];
	const drives = new Map<string, LogicFamily>();
	/** Kinds whose code has still to be loaded: their parts are left out until it is. */
	const pending: string[] = [];
	/** Crossings between the domains inside a chip, joined to the automatic ones below. */
	const chipBridges: unknown[] = [];
	const portFlow = new Map<string, PortInjection[]>(
		[...unfolded.portFlow].map(([id, entries]) => [id, entries.filter((entry) => !sharedRails.has(entry.element))])
	);
	let unpoweredChips = 0;
	/** Nets already held at a voltage by a supply symbol, by net index. */
	const railed = new Map<number, { name: string; volts: number }>();

	/**
	 * Every powered package with logic inside: its supply legs, and the digital
	 * devices it is built from. A bridge driving a net one of them has an
	 * output on draws that output's current through these legs.
	 */
	const packages: Array<{
		instance: Instance;
		plus: string;
		minus: string;
		plusLeg: string;
		minusLeg: string;
		devices: string[];
	}> = [];

	/** The analog node a leg is on, or nothing if its net has none. */
	const legNode = (instance: Instance, pin: string): string | undefined => {
		const index = connectivity.netOfPin.get(pinKey(instance.id, pin));
		if (index === undefined) return undefined;
		if (connectivity.nets[index].isGround) return 'gnd';
		return names.get(index)?.analog || undefined;
	};

	/**
	 * Close a package's supply, once everything inside it has been emitted.
	 *
	 * Three things. Its own quiescent draw, as a `supply_current` from its
	 * positive leg to its negative one. A record of its logic, for the bridges
	 * below to take its outputs' current through its legs. And, for the
	 * drawing, which reported series arrive at each of its legs: everything the
	 * package was built out of that touches a leg's node, so the current the
	 * overlay shows at VCC is the sum of what the engine says flows in there.
	 */
	function closeSupply(
		instance: Instance,
		layout: readonly string[],
		plusLeg: string | undefined,
		minusLeg: string | undefined,
		figure: number | null,
		firstComponent: number,
		firstDevice: number
	) {
		const plus = plusLeg && legNode(instance, plusLeg);
		const minus = minusLeg && legNode(instance, minusLeg);
		if (plus && minus && plus !== minus) {
			if (figure) {
				components.push({
					type: 'supply_current',
					name: `${instance.name}:icc`,
					plus,
					minus,
					current: figure
				});
			}
			const inside = devices.slice(firstDevice).map((device) => (device as { name: string }).name);
			if (inside.length) {
				packages.push({ instance, plus, minus, plusLeg: plusLeg!, minusLeg: minusLeg!, devices: inside });
			}
		}

		// Legs that share a node — an input tied to ground beside GND — are one
		// point electrically, but the current is in the supply leg: the supply
		// legs are asked first.
		const legAt = new Map<string, string>();
		for (const leg of [plusLeg, minusLeg, ...layout]) {
			if (leg === undefined) continue;
			const node = legNode(instance, leg);
			if (node && !legAt.has(node)) legAt.set(node, leg);
		}
		const injections: PortInjection[] = [];
		const at = (node: unknown, element: string, sign: number) => {
			const leg = typeof node === 'string' ? legAt.get(node) : undefined;
			if (leg) injections.push({ port: leg, element, sign });
		};
		// Each reported current is into the part at its first terminal, so a
		// terminal that takes current in drains the net it is on.
		for (const emitted of components.slice(firstComponent)) {
			const c = emitted as Record<string, string> & { name: string };
			switch (c.type) {
				case 'resistor':
				case 'capacitor':
				case 'inductor':
				case 'fuse':
				case 'switch':
					at(c.a, c.name, -1);
					at(c.b, c.name, 1);
					break;
				case 'voltage_source':
				case 'current_source':
				case 'supply_current':
				case 'vcvs':
				case 'cccs':
				case 'ccvs':
					at(c.plus, c.name, -1);
					at(c.minus, c.name, 1);
					break;
				case 'diode':
					at(c.anode, c.name, -1);
					at(c.cathode, c.name, 1);
					break;
				case 'bjt':
					at(c.collector, c.name, -1);
					at(c.base, `${c.name}:b`, -1);
					at(c.emitter, `${c.name}:e`, -1);
					break;
				case 'mosfet':
					at(c.drain, c.name, -1);
					at(c.gate, `${c.name}:g`, -1);
					at(c.source, `${c.name}:s`, -1);
					at(c.bulk, `${c.name}:b`, -1);
					break;
				case 'op_amp':
					at(c.output, c.name, -1);
					if (c.supply_plus && c.supply_minus) {
						at(c.supply_plus, `${c.name}:vp`, -1);
						at(c.supply_minus, `${c.name}:vm`, -1);
						at(c.input_plus, `${c.name}:ip`, -1);
						at(c.input_minus, `${c.name}:in`, -1);
					}
					break;
			}
		}
		if (injections.length) {
			portFlow.set(instance.id, [...(portFlow.get(instance.id) ?? []), ...injections]);
		}
	}

	/**
	 * What a net sits at before anything runs, when the drawing says so outright:
	 * ground, a supply terminal, a battery or a DC source with its other end on
	 * ground. Anything else — a divider, a regulator's output — is not known
	 * until the circuit is solved, and says so by being undefined.
	 */
	const restingVolts = (index: number | undefined): number | undefined => {
		if (index === undefined) return undefined;
		const net = connectivity.nets[index];
		if (net.isGround) return 0;
		const grounded = (instance: Instance, pin: string) => {
			const other = connectivity.netOfPin.get(pinKey(instance.id, pin));
			return other !== undefined && connectivity.nets[other].isGround;
		};
		for (const ref of net.pins) {
			const part = ref.instance;
			if (part.kind === 'supply') return num(part, 'voltage', 5);
			const rail = chipOf(part.kind)?.power?.rails[ref.pin.name];
			if (rail !== undefined) return rail;
			if (part.kind === 'battery' && ref.pin.name === 'plus' && grounded(part, 'minus')) {
				return num(part, 'voltage', 9);
			}
			if (part.kind === SUPPLY_KIND) {
				const settings = supplySettings(part.params);
				for (const [i, [plus, minus]] of SUPPLY_LEGS.entries()) {
					const set = settings[i];
					if (!set?.on) continue;
					if (ref.pin.name === plus && grounded(part, minus)) return set.voltage;
					if (ref.pin.name === minus && grounded(part, plus)) return -set.voltage;
				}
			}
			if (part.kind === 'vsource' && str(part, 'waveform', 'dc') === 'dc') {
				const value = num(part, 'value', 0);
				if (ref.pin.name === 'plus' && grounded(part, 'minus')) return value;
				if (ref.pin.name === 'minus' && grounded(part, 'plus')) return -value;
			}
		}
		return undefined;
	};

	/**
	 * Build the analog half of a chip: its resistors, amplifiers, switches and
	 * transistors, and the crossings between them and its logic.
	 *
	 * A leg is the net it is wired to. Any other name is a node inside this one
	 * instance, so two of the same chip never share their insides — the same rule
	 * as the internal logic nets, in the analog namespace.
	 */
	function emitChipAnalog(instance: Instance, chip: ChipDef, logicNet: (pin: string) => string) {
		const name = instance.name;
		const legs = new Set(chip.layout);
		const node = (pin: string) =>
			pin === '0' ? 'gnd' : legs.has(pin) ? analogOf(instance, pin) : `${instance.id}_an_${pin}`;

		// The supply, as the drawing gives it. A chip powered from something only
		// a solve can tell — a regulator's output, a divider — is assumed to be on
		// the usual 5 V and told so, rather than handed limits nobody chose.
		const legNet = (pin: string | undefined) =>
			pin === undefined ? undefined : connectivity.netOfPin.get(pinKey(instance.id, pin));
		const positive = positiveSupply(chip);
		const negative = negativeSupply(chip);
		let high = restingVolts(legNet(positive));
		const low = restingVolts(legNet(negative)) ?? 0;
		// Amplifier rails and Schmitt thresholds follow the supply legs as the run
		// goes. Only a switch's thresholds are still read off the drawing once.
		const needsSupply = chip.analog!.some(
			(block) =>
				block.kind === 'switch' && (typeof block.on !== 'number' || typeof block.off !== 'number')
		);
		if (high === undefined) {
			high = low + 5;
			if (needsSupply && positive) {
				warnings.push(
					later('{name}: {leg} is not on a supply or source, so thresholds and output limits assume {volts} V. Connect {leg} to a supply or a source.', { name, leg: positive, volts: high })
				);
			}
		}
		const volts = (value: ChipVolts) =>
			typeof value === 'number' ? value : low + value.supply * (high! - low);

		const base = logicFamily(family);
		const own = families?.levels.get(instance.id);
		for (const [k, block] of chip.analog!.entries()) {
			const part = `${name}:a${k + 1}`;
			switch (block.kind) {
				case 'resistor':
					components.push({
						type: 'resistor',
						name: part,
						a: node(block.a),
						b: node(block.b),
						resistance: block.ohms
					});
					break;
				case 'diode':
					components.push({
						type: 'diode',
						name: part,
						anode: node(block.anode),
						cathode: node(block.cathode),
						model: { is: 2.52e-9, n: 1.752, rs: 0.568, cj0: 4e-12, tt: 5e-9, bv: null, temp: 300.15 }
					});
					break;
				case 'led':
					// Named for its light, which is what the drawing asks after to light it.
					components.push({
						type: 'diode',
						name: `${name}:${block.light}`,
						anode: node(block.anode),
						cathode: node(block.cathode),
						model: ledDiodeModel(block.colour, ledRating(instance))
					});
					break;
				case 'npn':
				case 'pnp':
					components.push({
						type: 'bjt',
						name: part,
						collector: node(block.collector),
						base: node(block.base),
						emitter: node(block.emitter),
						model: {
							polarity: block.kind,
							is: 6.73e-15,
							bf: block.beta ?? 200,
							br: 4,
							vaf: 100,
							cjc: 3.6e-12,
							tf: 301e-12,
							temp: 300.15
						}
					});
					break;
				case 'coupler': {
					// The LED's current, read by a source of 0 V in its cathode, drives the base.
					const inside = `${instance.id}_an_${part}`;
					const collector = node(block.collector);
					const base = node(block.base);
					components.push(
						{ type: 'diode', name: part, anode: node(block.anode), cathode: inside, model: ledModelAt(block.vf, block.rated) },
						{ type: 'voltage_source', name: `${part}:sense`, plus: inside, minus: node(block.cathode), waveform: { type: 'dc', value: 0 }, ac_magnitude: 0, ac_phase: 0 },
						{ type: 'cccs', name: `${part}:light`, plus: collector, minus: base, control: `${part}:sense`, gain: block.ratio / COUPLER_BETA },
						{
							type: 'bjt',
							name: `${part}:q`,
							collector,
							base,
							emitter: node(block.emitter),
							// The capacitances and transit time give a PC817's 4 µs rise into 100 Ω.
							model: { polarity: 'npn', is: 6.73e-15, bf: COUPLER_BETA, br: 4, vaf: 100, cje: 2e-11, cjc: 2e-11, tf: 7e-9, temp: 300.15 }
						}
					);
					break;
				}
				case 'opamp': {
					const swing = block.spec.swing;
					const [bottom, top] = Array.isArray(swing)
						? [low + swing[0], high - swing[1]]
						: (swing as { fixed: readonly [number, number] }).fixed;
					// A package's amplifiers stop short of its supply legs, wherever
					// those are at the moment; the fixed pair is only a fallback.
					const rails =
						Array.isArray(swing) && positive && negative
							? {
									supply_plus: node(positive),
									supply_minus: node(negative),
									headroom_high: swing[1],
									headroom_low: swing[0]
								}
							: {};
					components.push({
						type: 'op_amp',
						name: part,
						output: node(block.out),
						input_plus: node(block.plus),
						input_minus: node(block.minus),
						gain: block.spec.gain,
						v_max: Math.max(top, bottom + 0.1),
						v_min: bottom,
						gbw: block.spec.gbw,
						slew: block.spec.slew,
						r_out: block.spec.rOut,
						v_os: block.spec.vOs,
						i_bias: block.spec.iBias,
						...opampNoise({ v_noise: block.spec.vNoise, i_noise: block.spec.iNoise ?? 0 }),
						...rails
					});
					break;
				}
				case 'switch':
					components.push({
						type: 'switch',
						name: part,
						a: node(block.a),
						b: node(block.b),
						control_plus: node(block.control),
						control_minus: node(block.reference),
						model: {
							v_on: volts(block.on) - (block.reference === '0' ? 0 : low),
							v_off: volts(block.off) - (block.reference === '0' ? 0 : low),
							r_on: block.ron,
							r_off: block.roff ?? 1e9,
							...(block.latch ? { latch: true } : {})
						}
					});
					break;
				case 'source':
					components.push({
						type: 'voltage_source',
						name: part,
						plus: node(block.plus),
						minus: node(block.minus),
						waveform: { type: 'dc', value: block.volts },
						ac_magnitude: 0,
						ac_phase: 0
					});
					break;
				case 'sense': {
					const { rising, falling } = block;
					// Thresholds given as shares of the supply are measured against the
					// supply legs by the engine, so they move with it; ones given in
					// volts are volts.
					const relative =
						typeof rising === 'object' && typeof falling === 'object' && positive && negative;
					const thresholds =
						rising === undefined || falling === undefined
							? own && legs.has(block.node)
								? familyCode()!.reading(own)
								: {}
							: relative
								? {
										family: { ...base, v_ih: rising.supply, v_il: falling.supply },
										reference: [node(positive!), node(negative!)]
									}
								: { family: { ...base, v_ih: volts(rising), v_il: volts(falling) } };
					chipBridges.push({
						direction: 'to_digital',
						name: part,
						node: node(block.node),
						net: logicNet(block.net),
						delay: 0,
						...thresholds
					});
					break;
				}
				case 'drive':
					chipBridges.push({
						direction: 'to_analog',
						name: part,
						net: logicNet(block.net),
						node: node(block.node),
						// A leg driven from in here is the 4060's oscillator. Its two inverters keep the
						// drawing's output resistance: the sheet's 1 / (2.2 R C) holds with it, and 400 Ω
						// on each put the frequency 7 % low at 5 V.
						...(own &&
							legs.has(block.node) && {
								family: { ...own.drive, r_out: base.r_out },
								...(own.rails && { rails: own.rails })
							})
					});
					break;
			}
		}
	}

	/** The analog node a pin is on, or null where its net has none. */
	const nodeOf = (instance: Instance, pin: string): string | null => {
		const index = connectivity.netOfPin.get(pinKey(instance.id, pin));
		return (index !== undefined && names.get(index)?.analog) || null;
	};

	/**
	 * A chip's fixed pull-ups: a resistor from its positive supply leg to each
	 * leg that has one. Only where the leg reaches something analog — a button,
	 * a resistor — since that is all a resistor can pull against; on a net that
	 * is only logic there is no node to hang it from.
	 */
	function emitPullUps(instance: Instance, chip: ChipDef) {
		const supply = positiveSupply(chip);
		if (!supply) return;
		for (const [leg, ohms] of Object.entries(chip.pullUps ?? {})) {
			const node = nodeOf(instance, leg);
			if (node === null) continue;
			components.push({
				type: 'resistor',
				name: `${instance.name}:pullup_${leg}`,
				a: analogOf(instance, supply),
				b: node,
				resistance: ohms
			});
		}
	}

	/**
	 * What a board on USB holds its rails at: a source from ground for each,
	 * through the little resistance of the fuse and switch in the way. Whether
	 * or not anything is wired to them — its own chip and LEDs run from them.
	 */
	function emitRails(instance: Instance, power: NonNullable<ChipDef['power']>) {
		for (const [leg, volts] of Object.entries(power.rails)) {
			const source = `${instance.id}_an_${leg}_source`;
			components.push({
				type: 'voltage_source',
				name: `${instance.name}:${leg}`,
				plus: source,
				minus: analogOf(instance, power.ground),
				waveform: { type: 'dc', value: volts },
				ac_magnitude: 0,
				ac_phase: 0
			});
			components.push({
				type: 'resistor',
				name: `${instance.name}:${leg}_feed`,
				a: source,
				b: analogOf(instance, leg),
				resistance: power.ohms
			});
		}
	}

	/**
	 * A microcontroller: the engine's `mcu` device on its port legs, plus what
	 * the silicon puts on each leg besides the program — a pull-up the program
	 * switches in.
	 *
	 * A leg's output drives its net and its input reads the net back. On a net
	 * the analog side shares that is two nets, joined through the node, so a
	 * lamp dragging the leg down is what the pin reads (see `NetNames.readBack`).
	 * The pull-up is a switch from the supply leg to the leg, closed by a net the
	 * device drives high while the pin is an input with its PORT bit set; it is
	 * built only for legs on an analog net, which is the only place it can pull
	 * against anything, and keeps a drawing with twenty spare pins from carrying
	 * twenty switches. On a net that is only logic the device reads its own
	 * pull-up wherever nothing drives.
	 *
	 * The converter measures nodes rather than nets: each input leg on an
	 * analog net is given its node, and so are the reference and ground legs.
	 * One on no analog net — logic only, or nothing — reads as ground.
	 */
	function emitMcu(
		instance: Instance,
		chip: ChipDef,
		block: ChipBlock,
		deviceName: string,
		net: (pin: string) => string
	) {
		const name = instance.name;
		const firmware = str(instance, 'firmware').trim();
		if (!firmware) {
			warnings.push(noProgram(name));
			return;
		}
		const supply = analogOf(instance, positiveSupply(chip)!);
		const pins: Record<string, { input: string; output: string; pullup?: string; analog?: string }> =
			{};
		const converter = block.converter;
		const measured = new Set(converter?.inputs ?? []);
		// Every leg is on a net, if only one of its own; a leg touching nothing
		// need not be mentioned to the device at all — unless the part itself
		// has something on it, as a board has its L LED on pin 13.
		const inside = new Set((chip.analog ?? []).flatMap(analogTerminals));
		const wired = (pin: string) => {
			if (inside.has(pin)) return true;
			const index = connectivity.netOfPin.get(pinKey(instance.id, pin));
			const on = index === undefined ? undefined : connectivity.nets[index];
			return on !== undefined && (on.pins.length > 1 || on.points.length > 1);
		};
		for (const port of block.ports ?? []) {
			// On a board a port comes out on a header pin of another name, or on none.
			const leg = mcuLeg(chip, block, port);
			if (leg === undefined || !(wired(leg) || heard.has(pinKey(instance.id, leg)))) continue;
			const index = connectivity.netOfPin.get(pinKey(instance.id, leg));
			const entry = index === undefined ? undefined : names.get(index);
			if (!entry?.digital) continue;
			const pin: (typeof pins)[string] = {
				output: entry.digital,
				input: entry.readBack ?? entry.digital
			};
			if (entry.analog) {
				pin.pullup = net(`pullup_${port}`);
				const control = `${instance.id}_an_pullup_${port}`;
				// Bridges and components share one namespace in the engine.
				chipBridges.push({
					direction: 'to_analog',
					name: `${name}:pullup_${port}_drive`,
					net: pin.pullup,
					node: control
				});
				components.push({
					type: 'switch',
					name: `${name}:pullup_${port}`,
					a: supply,
					b: entry.analog,
					control_plus: control,
					control_minus: 'gnd',
					// Off is a teraohm, as for a switch's contacts: a gigaohm from the
					// supply put nanoamps through every LED on a pin left as an input,
					// and lit it up on the drawing as a current.
					model: { v_on: 2.4, v_off: 1, r_on: PORT_PULL_UP_OHMS, r_off: 1e12 }
				});
				if (measured.has(port)) pin.analog = entry.analog;
			}
			pins[port] = pin;
		}
		// An input of the converter on no port has a voltage to measure and nothing digital.
		const inputs: Record<string, { analog: string }> = {};
		for (const input of converter?.inputs ?? []) {
			const leg = block.ports?.includes(input) ? undefined : mcuLeg(chip, block, input);
			const index = leg !== undefined && wired(leg) ? connectivity.netOfPin.get(pinKey(instance.id, leg)) : undefined;
			const node = index === undefined ? undefined : names.get(index)?.analog;
			if (node) inputs[input] = { analog: node };
		}
		for (const [n, { rx }] of mcuFacts(chip).serial.entries()) emitUsbSerial(instance, deviceName, n, rx, pins, net, mcuLeg(chip, block, rx));
		const reset = block.reset;
		// On a board the converter's supply and reference come out on header
		// pins of other names: AVCC is the 5V rail.
		const converterNode = (pin: string) => {
			const leg = mcuLeg(chip, block, pin);
			return leg === undefined ? null : nodeOf(instance, leg);
		};
		devices.push({
			type: 'mcu',
			name: deviceName,
			model: block.model ?? chip.id.toLowerCase(),
			firmware,
			frequency: num(instance, 'frequency', mcuFacts(chip).clock),
			pins: { ...pins, ...inputs },
			// Left unwired, reset is held off by its pull-up: the chip runs.
			reset: reset && wired(reset) ? net(reset) : null,
			wake: net('wake'),
			bootloader: block.bootloader ?? null,
			aref: converter ? converterNode(converter.aref) : null,
			avcc: converter ? converterNode(converter.avcc) : null,
			agnd: converter ? converterNode(converter.agnd) : null
		});
	}

	/**
	 * The serial monitor's USB-serial converter on one of a microcontroller's
	 * RX pins, the first being D0 as on an Uno (see `serial.ts`). It lets go of the line until something is
	 * typed, so a chip nobody types to has its D0 to itself.
	 *
	 * Where D0's net reaches the analog side the converter drives it through
	 * the board's 1 kΩ, so anything else driving D0 — another chip's TX, a
	 * button — wins against it as on the bench, and once it has sent something
	 * an LED there lights from its idle high. On a net that is only logic there is no resistor to put in: the
	 * converter drives the net directly, and where it and another driver
	 * disagree the net is unknown, which the chip reads as low.
	 */
	function emitUsbSerial(
		instance: Instance,
		deviceName: string,
		n: number,
		port: string,
		pins: Record<string, { input: string; output: string; pullup?: string }>,
		net: (pin: string) => string,
		// On a board the port has a header pin of another name: PD0 is the one printed 0.
		rxLeg: string | undefined
	) {
		const name = usbSerialName(deviceName, n);
		const suffix = n === 0 ? '' : String(n);
		const rx = pins[port];
		const index = rxLeg === undefined ? undefined : connectivity.netOfPin.get(pinKey(instance.id, rxLeg));
		const node = rx && index !== undefined ? names.get(index)?.analog : undefined;
		let line: string;
		if (!rx) {
			line = net(`usb_rx${suffix}`);
			pins[port] = { input: line, output: line };
		} else if (node) {
			line = net(`usb_tx${suffix}`);
			const drive = `${instance.id}_an_usb_tx${suffix}`;
			chipBridges.push({ direction: 'to_analog', name: `${name}_drive`, net: line, node: drive });
			components.push({
				type: 'resistor',
				name: `${name}_resistor`,
				a: drive,
				b: node,
				resistance: USB_SERIAL_OHMS
			});
		} else {
			line = rx.output;
		}
		devices.push({ type: 'usb_serial', name, output: line });
	}

	/** The logic net a leg is on, or null for one on none. */
	const logicNet = (instance: Instance, leg: string): string | null => {
		const index = connectivity.netOfPin.get(pinKey(instance.id, leg));
		return (index !== undefined && names.get(index)?.digital) || null;
	};

	/** Says why a display is on no I²C bus, if it is on none. The engine works out which one from the nets. */
	const warnOffBus = (instance: Instance): void => {
		const { name } = instance;
		const netOf = (part: Instance, pin: string) => connectivity.netOfPin.get(pinKey(part.id, pin));
		const [sda, scl] = [netOf(instance, 'SDA'), netOf(instance, 'SCL')];
		// The chips and boards that can be its master, with the legs their I²C
		// ports come out on: on an Uno that is A4 and A5, which the board
		// joins to its SDA and SCL pins, so either pair is one net.
		const masters = schematic.instances.flatMap((part) => {
			if (part.kind === I2C_MASTER_KIND) return [{ part, data: 'SDA', clock: 'SCL', ports: ['SDA', 'SCL'] }];
			const chip = chipOf(part.kind);
			const block = chip && mcuBlock(chip);
			if (!chip || !block) return [];
			const facts = mcuFacts(chip);
			const data = mcuLeg(chip, block, facts.sda);
			const clock = mcuLeg(chip, block, facts.scl);
			return data && clock ? [{ part, data, clock, ports: [facts.sda, facts.scl].map((port) => (mcuPin(chip, port) === port ? port : `${mcuPin(chip, port)} (${port})`)) }] : [];
		});
		const wired = (master: (typeof masters)[number], a: number | undefined, b: number | undefined) =>
			a !== undefined &&
			b !== undefined &&
			netOf(master.part, master.data) === a &&
			netOf(master.part, master.clock) === b;
		if (masters.length === 0 || masters.some((master) => wired(master, sda, scl))) return;
		// A board is the one to point at, where there is one.
		masters.sort((a, b) => Number(a.part.kind === I2C_MASTER_KIND) - Number(b.part.kind === I2C_MASTER_KIND));
		const swapped = masters.find((master) => wired(master, scl, sda));
		const { part, ports } = swapped ?? masters[0];
		warnings.push(
			swapped
				? later('{name}: SDA and SCL are swapped. Connect SDA to {chip} {sda} and SCL to {scl}.', { name, chip: part.name, sda: ports[0], scl: ports[1] })
				: later('{name} is not on an I²C bus. Connect SDA to {sda} and SCL to {scl}, or to SDA and SCL on an Arduino.', { name, sda: ports[0], scl: ports[1] })
		);
	};

	families = familyCode()?.plan(schematic, connectivity, names, restingVolts, (instance) => supplyFaults(instance, schematic, connectivity).length > 0, family === 'ttl') ?? {
		levels: new Map(),
		drawing: new Set(),
		ownRead: new Map(),
		netRead: new Map(),
		extra: [],
		warnings: []
	};
	warnings.push(...families.warnings);
	const { levels, netRead, extra } = families;

	// The drawing opens as it is, and whoever opens it is told: the part takes
	// another value in that one's place.
	const unread = schematic.instances.flatMap((instance) =>
		notNumbers(instance).map((param): Unread => {
			const value: unknown = instance.params[param.key];
			const values = { name: instance.name, field: tr(param.label), value: JSON.stringify(value) };
			const said = param.unit
				? later('{name}: {field} is {value}, and it takes a number in {unit}. Set it again.', { ...values, unit: param.unit })
				: later('{name}: {field} is {value}, and it takes a number. Set it again.', values);
			return { name: instance.name, param, value, said };
		})
	);
	warnings.push(...unread.map((one) => one.said));

	for (const instance of schematic.instances) {
		const name = instance.name;

		// A chip is the gates inside it, wired to its legs. Nothing new reaches the
		// engine: a 7400 is four `gate` devices that happen to share a package, and
		// the package is what the drawing gets to show. Ahead of the switch because
		// the kind is a chip id rather than one of a fixed set.
		//
		// A pin name a block uses that the package does not have is internal, and
		// gets a net of its own per instance — two 7476s on one drawing must not
		// share the inside of their flip-flops.
		// A block is already in the list as the parts inside it. The box builds
		// nothing of its own; its pins are on the nets they tie to and that is all.
		if (blockOf(schematic, instance.kind)) continue;

		const chip = chipOf(instance.kind);
		if (chip) {
			// A chip does nothing without its supply, and simulating the gates
			// inside one whose VCC goes nowhere — or to ground, or to its own GND —
			// is a confident answer about a part that is dead on the bench. Its
			// gates are left out instead, so what it drives reads as undetermined,
			// which is what an unpowered output is.
			const [unpowered] = supplyFaults(instance, schematic, connectivity);
			if (unpowered) {
				unpoweredChips++;
				warnings.push(unpoweredWarning(name, unpowered));
				continue;
			}
			const legs = new Set(chip.layout);
			const net = (pin: string) =>
				legs.has(pin) ? digitalOf(instance, pin) : `${instance.id}_in_${pin}`;
			const firstComponent = components.length;
			const firstDevice = devices.length;
			if (chip.power) emitRails(instance, chip.power);
			emitPullUps(instance, chip);
			const own = families.levels.get(instance.id);
			for (const [index, block] of chip.blocks.entries()) {
				const blockName = index === 0 ? name : `${name}:${index + 1}`;
				const delay = own ? familyCode()!.delay(own, block, legs) : (block.delay ?? 1e-9);
				if (block.kind === 'mcu') {
					emitMcu(instance, chip, block, blockName, net);
				} else if (block.kind === 'dff') {
					devices.push({
						type: 'd_flip_flop',
						name: blockName,
						clock: net(block.clock!),
						data: net(block.data!),
						reset: block.reset ? net(block.reset) : null,
						preset: block.preset ? net(block.preset) : null,
						q: net(block.q!),
						q_not: net(block.qn!),
						delay
					});
				} else if (block.kind === 'memory') {
					const address = block.address ?? [];
					const width = block.dataOut?.length ?? 0;
					// A RAM starts with nothing known in it; a programmed part with what
					// the inspector says, and its erased value everywhere else.
					let contents: Array<number | null> = [];
					if (chip.contents) {
						const erased = chip.contents.erased;
						const text = String(instance.params.contents ?? '');
						const parsed = parseContents(text, 2 ** address.length, width);
						if (parsed.problems.length > 0) {
							warnings.push(later('{name} contents: {problem} That word stays erased.', { name, problem: parsed.problems[0] }));
						}
						contents = Array.from(parsed.words, (word) => word ?? erased);
					}
					devices.push({
						type: 'memory',
						name: blockName,
						address: address.map(net),
						data_in: (block.dataIn ?? []).map(net),
						data_out: (block.dataOut ?? []).map(net),
						write: net(block.write!),
						contents,
						blank: chip.contents ? chip.contents.erased : null,
						delay,
						programming: block.programming
							? {
									write_time: block.programming.writeTime,
									page: block.programming.page ?? 1,
									load_window: block.programming.loadWindow ?? 0,
									// A net of its own inside the package, that the memory pulses
									// to wake itself when a write is done.
									timer: net(`${index}_timer`)
								}
							: null
					});
				} else if (block.kind === 'tristate') {
					devices.push({
						type: 'tri_state',
						name: blockName,
						input: net(block.inputs![0]),
						enable: net(block.enable!),
						output: net(block.output!),
						delay
					});
				} else {
					devices.push({
						type: 'gate',
						name: blockName,
						kind: block.kind,
						inputs: (block.inputs ?? []).map(net),
						output: net(block.output!),
						delay
					});
				}
			}
			if (chip.analog?.length) emitChipAnalog(instance, chip, net);
			closeSupply(
				instance,
				chip.layout,
				positiveSupply(chip),
				negativeSupply(chip),
				quiescentCurrent(chip, levels.has(instance.id) ? (levels.get(instance.id)!.family === 'LS' ? 'ttl' : DEFAULT_FAMILY) : family, num(instance, 'frequency', mcuFacts(chip).clock)),
				firstComponent,
				firstDevice
			);
			continue;
		}

		switch (instance.kind) {
			case 'ground':
			// A probe is a name attached to a point. It carries no current and
			// changes nothing, so the engine never hears about it — but its pin
			// still joins a net, which is how it knows what it is measuring.
			case 'probe':
			// A port is the same from in here: the box's pin is tied to it, and
			// the tie is the whole of what it does.
			case 'port':
			// A label's name has already joined its net; that is all it does.
			case 'label':
				break;
			case 'supply': {
				const index = connectivity.netOfPin.get(pinKey(instance.id, 'v'));
				const net = index === undefined ? undefined : connectivity.nets[index];
				const volts = num(instance, 'voltage', 5);
				if (net?.isGround) {
					// Named GND, it has been refused for that already.
					if (isGroundName(netNameOf(instance)!)) break;
					errors.push(
						later('{name} is on the ground net: it cannot be {volts} V and 0 V.', { name, volts })
					);
					break;
				}
				// Two symbols wired to each other are one rail drawn twice. A second
				// ideal source across the first is a short between two voltages, so
				// only the first is built — and if they disagree, that is worth
				// saying, because one of the two numbers on the drawing is a lie.
				const already = index === undefined ? undefined : railed.get(index);
				if (already) {
					const refused =
						clashing.has(`${already.name}\u0000${name}`) || clashing.has(`${name}\u0000${already.name}`);
					// Refused above where a name carries the disagreement past this run.
					if (already.volts !== volts && !refused && !nameClash.has(index!)) {
						warnings.push(railWarning(name, volts, already.name, already.volts));
					}
					break;
				}
				if (index !== undefined) railed.set(index, { name, volts });
				components.push({
					type: 'voltage_source',
					name,
					plus: analogOf(instance, 'v'),
					minus: 'gnd',
					waveform: { type: 'dc', value: volts },
					ac_magnitude: 0,
					ac_phase: 0
				});
				break;
			}
			case 'resistor':
				components.push({
					type: 'resistor',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					resistance: drawn(instance, 'resistance', num(instance, 'resistance', 1000), seed),
					// Quoted in parts per million per degree, the way a part is marked;
					// the engine works in fractions per kelvin. Nothing could reach this
					// before, so the temperature control did nothing to any resistor.
					tc1: num(instance, 'tc1', 0) * 1e-6
				});
				break;
			case 'capacitor': {
				const initial = num(instance, 'initial_voltage', 0);
				components.push({
					type: 'capacitor',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					capacitance: drawn(instance, 'capacitance', num(instance, 'capacitance', 1e-6), seed),
					// Pinned only when the drawing asks for it. Sent as zero, every
					// capacitor in every circuit would start flat instead of at the
					// operating point, which is `uic` imposed on circuits that never
					// asked for it — a supply across two capacitors would begin from a
					// short rather than from 9 V.
					...(initial !== 0 ? { initial_voltage: initial } : {})
				});
				break;
			}
			case ELECTROLYTIC_KIND: {
				const initial = num(instance, 'initial_voltage', 0);
				const rated = Math.max(num(instance, 'rated_voltage', 16), 1);
				const [plus, minus, surge] = [analogOf(instance, 'plus'), analogOf(instance, 'minus'), `${name}.surge`];
				components.push(
					{
						type: 'capacitor',
						name,
						a: plus,
						b: minus,
						capacitance: drawn(instance, 'capacitance', num(instance, 'capacitance', 100e-6), seed),
						...(initial !== 0 ? { initial_voltage: initial } : {})
					},
					{ type: 'diode', name: `${name}:reverse`, anode: minus, cathode: plus, model: { ...ledModelAt(REVERSE_VOLTS, FAULT_CURRENT), heating_time: FAULT_HEATING } },
					{ type: 'diode', name: `${name}:surge`, anode: plus, cathode: surge, model: { ...ledModelAt(SURGE_DROP, FAULT_CURRENT), heating_time: FAULT_HEATING } },
					{
						type: 'voltage_source',
						name: `${name}:surge_level`,
						plus: surge,
						minus,
						waveform: { type: 'dc', value: SURGE_RATIO * rated - SURGE_DROP },
						ac_magnitude: 0,
						ac_phase: 0
					}
				);
				break;
			}
			case 'inductor': {
				const initial = num(instance, 'initial_current', 0);
				components.push({
					type: 'inductor',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					inductance: drawn(instance, 'inductance', num(instance, 'inductance', 1e-3), seed),
					...(initial !== 0 ? { initial_current: initial } : {})
				});
				break;
			}
			case 'varcap': {
				const least = Math.max(num(instance, 'minimum', 10e-12), 0);
				const most = Math.max(num(instance, 'maximum', 365e-12), least);
				const position = Math.min(Math.max(num(instance, 'position', 0.5), 0), 1);
				components.push({
					type: 'capacitor',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					// A capacitance of nothing is no capacitor at all, and the engine
					// needs something to stamp.
					capacitance: Math.max(least + (most - least) * position, 1e-18)
				});
				break;
			}
			// The secondary is the primary times the turns ratio squared: inductance
			// goes with the square of the turns.
			case 'transformer': {
				const primary = Math.max(num(instance, 'inductance', 10e-3), 1e-12);
				const ratio = Math.max(num(instance, 'ratio', 1), 1e-6);
				components.push({
					type: 'transformer',
					name,
					primary: [analogOf(instance, 'p1'), analogOf(instance, 'p2')],
					secondary: [analogOf(instance, 's1'), analogOf(instance, 's2')],
					l1: primary,
					l2: primary * ratio * ratio,
					coupling: Math.min(Math.max(num(instance, 'coupling', 0.999), 0), 0.999999),
					r1: Math.max(num(instance, 'r1', 0.1), 1e-6),
					r2: Math.max(num(instance, 'r2', 0.1), 1e-6)
				});
				break;
			}
			case 'fuse':
				components.push({
					type: 'fuse',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					resistance: Math.max(num(instance, 'resistance', 0.1), 1e-6),
					rated: Math.max(num(instance, 'rated', 1), 1e-9),
					i2t: Math.max(num(instance, 'i2t', 0.5), 1e-12)
				});
				break;
			case LDR_KIND:
				components.push({
					type: 'resistor',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					resistance: drawn(
						instance,
						'r10',
						ldrResistance(luxOf(instance.params.lux), {
							r10: num(instance, 'r10', GL5528.r10),
							gamma: num(instance, 'gamma', GL5528.gamma),
							dark: num(instance, 'dark', GL5528.dark)
						}),
						seed
					)
				});
				break;
			case THERMISTOR_KIND:
				components.push({
					type: 'resistor',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					resistance: drawn(
						instance,
						'r25',
						thermistorResistance(thermistorOf(instance.params), thermistorCelsius(instance.params, temperature - 273.15)),
						seed
					)
				});
				break;
			// The junction with its light beside it, all behind the bulk resistance:
			// that has the part's own name, so its current is the whole of the part's.
			case PHOTODIODE_KIND: {
				const { current, leak } = photodiodeIn(luxOf(instance.params.lux));
				const { rs, is, cj0, vj, m, bv } = BPW34;
				const cathode = analogOf(instance, 'cathode');
				const inside = `${name}__a`;
				components.push(
					{ type: 'resistor', name, a: analogOf(instance, 'anode'), b: inside, resistance: rs },
					{ type: 'diode', name: `${name}:d`, anode: inside, cathode, model: { is, n: 1, rs: 0, cj0, vj, m, tt: 0, bv, temp: 300.15 } },
					{ type: 'resistor', name: `${name}:leak`, a: inside, b: cathode, resistance: leak },
					// Out of the anode, whatever is across it.
					{ type: 'current_source', name: `${name}:light`, plus: cathode, minus: inside, waveform: { type: 'dc', value: current }, ac_magnitude: 0, ac_phase: 0 }
				);
				break;
			}
			// The light frees carriers at the collector's junction, so its current
			// is from the collector into a base that has no leg.
			case PHOTOTRANSISTOR_KIND: {
				const { is, beta, early, junction } = TEPT5600;
				const collector = analogOf(instance, 'collector');
				const base = `${name}__b`;
				components.push(
					{
						type: 'bjt',
						name,
						collector,
						base,
						emitter: analogOf(instance, 'emitter'),
						model: { polarity: 'npn', is, bf: beta, br: 4, vaf: early, cje: junction, cjc: junction, tf: 301e-12, temp: 300.15 }
					},
					{
						type: 'current_source',
						name: `${name}:light`,
						plus: collector,
						minus: base,
						waveform: { type: 'dc', value: phototransistorBase(luxOf(instance.params.lux)) },
						ac_magnitude: 0,
						ac_phase: 0
					}
				);
				break;
			}
			// Two resistors meeting at the wiper. Neither half is allowed all the
			// way to zero: a wiper at the end of its track still has its contact to
			// get through, and a zero resistance is a short the solver cannot stamp.
			case 'potentiometer': {
				const track = drawn(instance, 'resistance', num(instance, 'resistance', 10e3), seed);
				const position = Math.min(Math.max(num(instance, 'position', 0.5), 0), 1);
				const END = 1e-3;
				components.push({
					type: 'resistor',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'wiper'),
					resistance: Math.max(track * position, END)
				});
				components.push({
					type: 'resistor',
					name: `${name}:b`,
					a: analogOf(instance, 'wiper'),
					b: analogOf(instance, 'b'),
					resistance: Math.max(track * (1 - position), END)
				});
				break;
			}
			// The motional arm from `a` to `b` through two nodes of its own, and the
			// holder's capacitance straight across. The loss is the element that
			// keeps the plain name, so the current the drawing animates is the one
			// through the quartz rather than round the holder.
			case 'crystal': {
				const a = analogOf(instance, 'a');
				const b = analogOf(instance, 'b');
				const frequency = Math.max(num(instance, 'frequency', 16e6), 1e-3);
				const c1 = Math.max(num(instance, 'c1', 20e-15), 1e-18);
				const l1 = 1 / ((2 * Math.PI * frequency) ** 2 * c1);
				const lossToCoil = `${name}__r`;
				const coilToCap = `${name}__l`;
				components.push({ type: 'resistor', name, a, b: lossToCoil, resistance: Math.max(num(instance, 'r1', 30), 1e-6) });
				components.push({ type: 'inductor', name: `${name}:l`, a: lossToCoil, b: coilToCap, inductance: l1 });
				components.push({ type: 'capacitor', name: `${name}:c1`, a: coilToCap, b, capacitance: c1 });
				const c0 = num(instance, 'c0', 5e-12);
				if (c0 > 0) components.push({ type: 'capacitor', name: `${name}:c0`, a, b, capacitance: c0 });
				break;
			}
			// A resistor at the temperature it glows at. See the catalog for what
			// that leaves out.
			case 'lamp': {
				const volts = Math.max(num(instance, 'voltage', 6), 1e-6);
				const watts = Math.max(num(instance, 'power', 1.2), 1e-9);
				components.push({
					type: 'resistor',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					resistance: (volts * volts) / watts
				});
				break;
			}
			// The disc's load, and the engine's ear on what drives it (`buzzer.ts`). The
			// ear listens to the logic each leg is driven by; a buzzer driven from
			// the analog side — a 555, a source — has its + leg read through the
			// logic thresholds instead, against ground.
			case BUZZER_KIND: {
				const plus = analogOf(instance, 'plus');
				const minus = analogOf(instance, 'minus');
				// An active one is switched by the volts across it, so that it
				// sounds from a low side switch as from a pin, and not reversed.
				if (isActiveBuzzer(instance.params)) {
					const [across, net] = [`${name}__across`, `${instance.id}_across`];
					components.push({ type: 'resistor', name, a: plus, b: minus, resistance: ACTIVE_BUZZER.resistance });
					components.push({ type: 'vcvs', name: `${name}:across`, plus: across, minus: 'gnd', control_plus: plus, control_minus: minus, gain: 1 });
					const thresholds = { ...logicFamily(family), v_ih: ACTIVE_BUZZER.on, v_il: ACTIVE_BUZZER.off };
					chipBridges.push({ direction: 'to_digital', name: `${name}:sense`, node: across, net, delay: 0, family: thresholds });
					devices.push({ type: 'buzzer', name: buzzerDevice(name), plus: net, minus: null, oscillator: ACTIVE_BUZZER.frequency });
					break;
				}
				components.push({
					type: 'resistor',
					name,
					a: plus,
					b: minus,
					resistance: piezoResistance(num(instance, 'capacitance', PIEZO_CAPACITANCE))
				});
				const logic = (pin: string) => {
					const index = connectivity.netOfPin.get(pinKey(instance.id, pin));
					return (index !== undefined && names.get(index)?.digital) || null;
				};
				let driving = logic('plus');
				const returning = logic('minus');
				if (!driving && !returning && plus !== 'gnd') {
					driving = `${instance.id}_sense`;
					chipBridges.push({ direction: 'to_digital', name: `${name}:sense`, node: plus, net: driving, delay: 0 });
				}
				devices.push({ type: 'buzzer', name: buzzerDevice(name), plus: driving, minus: returning });
				break;
			}
			case 'switch':
			case 'tilt':
			case 'pushbutton': {
				// The engine's switch is voltage-controlled, which is the general
				// case and the one the digital output drivers are built on. A switch
				// somebody flips is that with its control written out in advance, on
				// a node of its own that nothing else can see.
				const control = `${name}__contact`;
				const controlPoints = contactControl(instance);
				components.push({
					type: 'voltage_source',
					name: `${name}__actuator`,
					plus: control,
					minus: 'gnd',
					// A switch nobody ever operates holds still, and a constant says that
					// without asking the solver to land a timepoint on anything. Read off
					// the control itself rather than off `action`, so a switch thrown by
					// hand during playback gets its edge too.
					waveform:
						controlPoints.length > 1
							? { type: 'pwl', points: controlPoints }
							: { type: 'dc', value: restingContact(instance) },
					ac_magnitude: 0,
					ac_phase: 0
				});
				components.push({
					type: 'switch',
					name,
					a: analogOf(instance, 'a'),
					b: analogOf(instance, 'b'),
					control_plus: control,
					control_minus: 'gnd',
					model: {
						v_on: 1,
						v_off: 0,
						r_on: num(instance, 'r_on', 0.05),
						r_off: num(instance, 'r_off', 1e9)
					}
				});
				break;
			}
			// The single pair twice over, worked by one actuator: the NO side
			// reads the control the way the plain switch does, and the NC side
			// reads it upside down — its control terminals swapped, so it is made
			// exactly when the other is broken.
			case 'spdt': {
				const control = `${name}__contact`;
				const controlPoints = contactControl(instance);
				components.push({
					type: 'voltage_source',
					name: `${name}__actuator`,
					plus: control,
					minus: 'gnd',
					waveform:
						controlPoints.length > 1
							? { type: 'pwl', points: controlPoints }
							: { type: 'dc', value: restingContact(instance) },
					ac_magnitude: 0,
					ac_phase: 0
				});
				const r_on = num(instance, 'r_on', 0.05);
				const r_off = num(instance, 'r_off', 1e12);
				const com = analogOf(instance, 'com');
				components.push({
					type: 'switch',
					name,
					a: com,
					b: analogOf(instance, 'no'),
					control_plus: control,
					control_minus: 'gnd',
					model: { v_on: 1, v_off: 0, r_on, r_off }
				});
				components.push({
					type: 'switch',
					name: `${name}:nc`,
					a: com,
					b: analogOf(instance, 'nc'),
					control_plus: 'gnd',
					control_minus: control,
					model: { v_on: 0, v_off: -1, r_on, r_off }
				});
				break;
			}
			// The coil, and two contacts that read the voltage across its winding
			// resistance — the coil current, scaled by a number the datasheet already
			// gives in volts. The NC side reads it negated, as the changeover does.
			// A coil driven backwards reads as a coil not driven at all, which a DC
			// relay with a flyback diode never sees and a bare one does. Both
			// contacts latch: they move at pull-in on the way up and at drop-out on
			// the way down, and hold between, which is the hysteresis a relay has.
			case 'relay': {
				const a = analogOf(instance, 'a');
				const mid = `${name}__coil`;
				const pullIn = Math.max(num(instance, 'pull_in', 3.75), 1e-3);
				const dropOut = Math.min(Math.max(num(instance, 'drop_out', 0.5), 0), pullIn);
				const r_on = num(instance, 'r_on', 0.05);
				const r_off = num(instance, 'r_off', 1e12);
				const com = analogOf(instance, 'com');
				components.push({ type: 'resistor', name, a, b: mid, resistance: num(instance, 'coil_r', 70) });
				components.push({
					type: 'inductor',
					name: `${name}:l`,
					a: mid,
					b: analogOf(instance, 'b'),
					inductance: num(instance, 'coil_l', 0.2)
				});
				components.push(
					...changeover(name, { com, no: analogOf(instance, 'no'), nc: analogOf(instance, 'nc'), coil: [a, mid], pullIn, dropOut, r_on, r_off })
				);
				break;
			}
			case 'vsource':
				components.push({
					type: 'voltage_source',
					name,
					plus: analogOf(instance, 'plus'),
					minus: analogOf(instance, 'minus'),
					waveform: waveform(instance),
					ac_magnitude: num(instance, 'ac', 0),
					ac_phase: 0
				});
				break;
			// As a battery: the source reports the current, and its 50 Ω are
			// between it and the output. `carry` says that a change to it keeps
			// its phase, so the run goes on (see retune.ts). A frequency sweep
			// is what a generator is put on a filter for, so it drives one.
			case GENERATOR_KIND: {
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
				break;
			}
			// One element a channel, which holds its own limit: see the engine's.
			case SUPPLY_KIND: {
				const channels = supplySettings(instance.params).map((settings, i) => {
					const element = i === 0 ? name : `${name}:2`;
					const [plus, minus] = SUPPLY_LEGS[i].map((leg) => analogOf(instance, leg));
					const { voltage, limit, on } = settings;
					components.push({ type: 'bench_supply', name: element, plus, minus, voltage, limit, on });
					return { element, plus, minus, voltage, limit, on };
				});
				benches.push({ id: instance.id, name, channels });
				break;
			}
			// Every function is the same three elements with other values, so
			// turning the dial is a retune and not a new run.
			case METER_KIND: {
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
					powered: powered(unfolded.schematic, connectivity, instance)
				});
				break;
			}
			// The source reports the current, as a supply's does; the resistance
			// is inside it, between the EMF and the terminal anyone can touch.
			case 'battery': {
				const emf = `${name}__emf`;
				components.push({
					type: 'voltage_source',
					name,
					plus: emf,
					minus: analogOf(instance, 'minus'),
					waveform: { type: 'dc', value: num(instance, 'voltage', 9) },
					ac_magnitude: 0,
					ac_phase: 0
				});
				components.push({
					type: 'resistor',
					name: `${name}:r`,
					a: emf,
					b: analogOf(instance, 'plus'),
					resistance: Math.max(num(instance, 'r_int', 1.5), 1e-6)
				});
				break;
			}
			case 'isource': {
				// With a leg on nothing there is no loop for its current: pushed into
				// the open leg it would take that node to a billion volts, and draw
				// the other one along.
				const open = openLeg(connectivity, instance, 'plus') || openLeg(connectivity, instance, 'minus');
				components.push({
					type: 'current_source',
					name,
					// Crossed on purpose. The engine follows SPICE, where current runs
					// from `plus` to `minus` *through* the source — so it drains the
					// terminal it is named after. The symbol draws an arrow pointing at
					// our `plus` pin, and an arrow on a current source means the way the
					// current is delivered. Reading them together, a 3 A source with its
					// arrow pointing up would have pushed the node above it negative.
					plus: analogOf(instance, 'minus'),
					minus: analogOf(instance, 'plus'),
					waveform: open ? { type: 'dc', value: 0 } : waveform(instance),
					ac_magnitude: open ? 0 : num(instance, 'ac', 0),
					ac_phase: 0
				});
				break;
			}
			// SPICE's F and H. The current they follow is a voltage source's,
			// named on the part; one that is not on the drawing, or is not a
			// source, is said here in the drawing's terms rather than left to the
			// engine, which only knows the netlist's.
			case 'cccs':
			case 'ccvs': {
				const control = String(instance.params.control ?? '').trim();
				const source = schematic.instances.find((i) => i.name === control);
				if (control === '') {
					errors.push(later('{name}: choose the controlling voltage source.', { name }));
					break;
				}
				if (!source) {
					errors.push(later('{name}: the controlling source {source} is not in the circuit.', { name, source: control }));
					break;
				}
				if (!CONTROLLING_KINDS.has(source.kind)) {
					errors.push(
						later('{name}: {source} is not a voltage source or a battery. Put a 0 V voltage source in series with it and choose that source.', { name, source: control })
					);
					break;
				}
				if (instance.kind === 'cccs') {
					components.push({
						type: 'cccs',
						name,
						// Crossed, as for the current source: it delivers at the pin
						// its arrow points at, which is our `plus`.
						plus: analogOf(instance, 'minus'),
						minus: analogOf(instance, 'plus'),
						control,
						gain: num(instance, 'gain', 1)
					});
				} else {
					components.push({
						type: 'ccvs',
						name,
						plus: analogOf(instance, 'plus'),
						minus: analogOf(instance, 'minus'),
						control,
						transresistance: num(instance, 'transresistance', 1000)
					});
				}
				break;
			}
			case BRIDGE_KIND: {
				// What it gives at plus is read by a source of 0 V behind that leg.
				const inner = `${name}__plus`;
				const node = (pin: string) => (pin === 'plus' ? inner : analogOf(instance, pin));
				for (const [element, anode, cathode] of BRIDGE_DIODES)
					components.push({
						type: 'diode',
						name: `${name}:${element}`,
						anode: node(anode),
						cathode: node(cathode),
						model: { ...DIODE_PRESETS.rectifier, bv: null, temp: 300.15 }
					});
				components.push({ type: 'voltage_source', name, plus: inner, minus: analogOf(instance, 'plus'), waveform: { type: 'dc', value: 0 }, ac_magnitude: 0, ac_phase: 0 });
				break;
			}
			case 'diode':
				components.push({
					type: 'diode',
					name,
					anode: analogOf(instance, 'anode'),
					cathode: analogOf(instance, 'cathode'),
					model: withCard(instance, diodeModel(instance), diodeFromCard, (m) =>
						warnings.push(m)
					)
				});
				break;
			// Electrically an LED is a diode with a high forward voltage and a current
			// it will not survive being held above. The engine takes both, so the
			// failure happens inside the run rather than being noticed after it.
			case 'led':
				components.push({
					type: 'diode',
					name,
					anode: analogOf(instance, 'anode'),
					cathode: analogOf(instance, 'cathode'),
					model: withCard(
						instance,
						ledDiodeModel(instance.params.colour, ledRating(instance)) as Record<string, unknown>,
						diodeFromCard,
						(m) => warnings.push(m)
					)
				});
				break;
			// The part's own current is read by a source of 0 V, signed: the drawing
			// colours it by which way it goes.
			case 'bicolour': {
				const middle = `${name}__mid`;
				const b = analogOf(instance, 'b');
				const rated = ledRating(instance);
				components.push(
					{ type: 'voltage_source', name, plus: analogOf(instance, 'a'), minus: middle, waveform: { type: 'dc', value: 0 }, ac_magnitude: 0, ac_phase: 0 },
					{ type: 'diode', name: `${name}:red`, anode: middle, cathode: b, model: ledDiodeModel('red', rated) },
					{ type: 'diode', name: `${name}:green`, anode: b, cathode: middle, model: ledDiodeModel('green', rated) }
				);
				break;
			}
			case RGB_KIND: {
				const common = analogOf(instance, 'common');
				const anodeCommon = instance.params.polarity === 'anode';
				for (const { key, vf } of RGB_CHANNELS) {
					const pin = analogOf(instance, key);
					components.push({
						type: 'diode',
						name: rgbElement(name, key),
						anode: anodeCommon ? common : pin,
						cathode: anodeCommon ? pin : common,
						model: ledModelAt(vf, ledRating(instance))
					});
				}
				break;
			}
			// Eight diodes sharing one terminal, which is what the package is. Each
			// one is named for its segment so the drawing can ask how brightly to
			// light that bar; the first keeps the plain instance name, the way a
			// MOSFET's drain does.
			// Ten LEDs with nothing shared, named for their bar the way a digit's
			// are named for their segment.
			case 'bargraph': {
				const model = ledDiodeModel(
					instance.params.colour,
					ledRating(instance)
				) as Record<string, unknown>;
				for (const [index, bar] of BARS.entries()) {
					components.push({
						type: 'diode',
						name: index === 0 ? name : `${name}:${bar}`,
						anode: analogOf(instance, `a${bar}`),
						cathode: analogOf(instance, `k${bar}`),
						model
					});
				}
				break;
			}
			// The engine's `i2c_lcd`, built into the microcontroller whose TWI it is
			// on. Which one that is the engine works out from the nets, so all this
			// passes on is where SDA and SCL go; the drawing is what can say why a
			// module is on no bus, so that is said here.
			case LCD_KIND:
			case LCD2004_KIND: {
				const unpowered = chipUnpowered(instance, schematic, connectivity);
				if (unpowered) {
					unpoweredChips++;
					warnings.push(
						later('{name} is not powered: {reason} The screen stays dark and it does not answer on the bus.', { name, reason: unpowered })
					);
					break;
				}
				const lcdDevice = devices.length;
				const before = components.length;
				// The backpack's pull-ups, where a line is solved anyway. On a net with
				// logic alone there is nothing to solve: the engine holds it high itself.
				for (const line of ['SDA', 'SCL']) {
					const index = connectivity.netOfPin.get(pinKey(instance.id, line));
					const node = index === undefined ? undefined : names.get(index)?.analog;
					if (node) {
						components.push({ type: 'resistor', name: `${name}:${line}`, a: analogOf(instance, 'VCC'), b: node, resistance: LCD_PULL_UP });
					}
				}
				devices.push({
					type: 'i2c_lcd',
					name,
					columns: LCDS[instance.kind].columns,
					lines: LCDS[instance.kind].lines,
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
				break;
			}
			// The engine's `char_lcd`, on the nets of its own bus. The rest of the
			// module is in the circuit: the ladder that biases the glass, from VDD
			// down to VO, and the backlight's LEDs between A and K.
			case LCD_PARALLEL_KIND:
			case LCD2004_PARALLEL_KIND: {
				const unpowered = chipUnpowered(instance, schematic, connectivity);
				if (unpowered) {
					unpoweredChips++;
					warnings.push(later('{name} is not powered: {reason} The screen stays dark.', { name, reason: unpowered }));
					break;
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
					columns: LCDS[instance.kind].columns,
					lines: LCDS[instance.kind].lines,
					rs: digitalOf(instance, 'RS'),
					rw: digitalOf(instance, 'RW'),
					e: digitalOf(instance, 'E'),
					data: Array.from({ length: 8 }, (_, bit) => digitalOf(instance, `D${bit}`))
				});
				closeSupply(instance, LCD_PARALLEL_LEGS, 'VDD', 'VSS', LCD_PARALLEL_SUPPLY_CURRENT, before, lcdDevice);
				break;
			}
			// The engine's `i2c_oled`, on the microcontroller's bus as the LCD is. It
			// answers with a supply inside its limits, which two nets tell it, and with
			// lines that something holds high: here the pull-ups on the module. What it
			// draws is under the part's own name, by how many dots are lit.
			case OLED_KIND: {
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
					unpoweredChips++;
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
					break;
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
					chipBridges.push({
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
				break;
			}
			// The engine's `max7219`: an ordinary device on its three nets, so
			// whatever drives them — the SPI, or shiftOut() on any pins — reaches it.
			case MATRIX_KIND: {
				const unpowered = chipUnpowered(instance, schematic, connectivity);
				if (unpowered) {
					unpoweredChips++;
					warnings.push(later('{name} is not powered: {reason} Its LEDs stay dark.', { name, reason: unpowered }));
					break;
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
				break;
			}
			// The engine's `ws2812` on DIN and DOUT, and what it draws from its supply
			// under the part's own name: how much is for the colours it is sent.
			case PIXELS_KIND: {
				const unpowered = chipUnpowered(instance, schematic, connectivity);
				if (unpowered) {
					unpoweredChips++;
					warnings.push(later('{name} is not powered: {reason} Its LEDs stay dark.', { name, reason: unpowered }));
					break;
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
				break;
			}
			// The engine's `dht22` on DATA, which it reads with thresholds of its own
			// whatever else is on the net, and pulls low or lets go of: its highs are
			// the pull-ups'. What it draws is under the part's own name, and the air is
			// two sources' levels, which a hand can move during a run.
			case DHT_KIND: {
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
					unpoweredChips++;
					warnings.push(later('{name} is not powered: {reason} It does not answer.', { name, reason: unpowered }));
					// With only GND off, DATA is still pulled up, and with VCC on ground it is pulled down.
					if (high !== undefined) {
						const [firstComponent, firstDevice] = [components.length, devices.length];
						pullUps();
						closeSupply(instance, DHT_LEGS, 'VCC', 'GND', null, firstComponent, firstDevice);
					}
					break;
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
				chipBridges.push({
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
				break;
			}
			// The engine's `servo`, reading the pulses on SIG, and its load on the
			// supply as a resistor under the part's own name, so the current it
			// draws reads off it like any part's. One with no supply never moves,
			// and draws nothing worth a resistor.
			case SERVO_KIND: {
				const unpowered = chipUnpowered(instance, schematic, connectivity);
				if (unpowered) {
					unpoweredChips++;
					warnings.push(later('{name} is not powered: {reason} The horn does not move.', { name, reason: unpowered }));
					break;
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
					signal: digitalOf(instance, 'SIG')
				});
				break;
			}
			// The engine's `ultrasonic` on TRIG and ECHO, its load on the supply under
			// the part's own name, and what is in front as a source's level, which a
			// hand can move during a run.
			case MOTOR_KIND: {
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
				break;
			}
			case MOTION_KIND: {
				const unpowered = chipUnpowered(instance, schematic, connectivity);
				if (unpowered) {
					unpoweredChips++;
					warnings.push(later('{name} is not powered: {reason} It sees no motion.', { name, reason: unpowered }));
					break;
				}
				components.push(...handComponents(instance, (leg) => analogOf(instance, leg)));
				break;
			}
			case DIP_KIND:
			case KEYPAD_KIND:
			case JOYSTICK_KIND:
			case ENCODER_KIND:
				components.push(...handComponents(instance, (leg) => analogOf(instance, leg)));
				break;
			case ULTRASONIC_KIND: {
				const unpowered = chipUnpowered(instance, schematic, connectivity);
				if (unpowered) {
					unpoweredChips++;
					warnings.push(later('{name} is not powered: {reason} There is no echo.', { name, reason: unpowered }));
					break;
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
				break;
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
			case TEMPERATURE_KIND: {
				const unpowered = chipUnpowered(instance, schematic, connectivity);
				if (unpowered) {
					unpoweredChips++;
					warnings.push(later('{name} is not powered: {reason} It gives no reading.', { name, reason: unpowered }));
					break;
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
				break;
			}
			case 'display7': {
				const model = ledDiodeModel(
					instance.params.colour,
					ledRating(instance)
				) as Record<string, unknown>;
				const common = analogOf(instance, 'common');
				const anodeCommon = instance.params.polarity === 'anode';
				for (const [index, segment] of SEGMENTS.entries()) {
					const pin = analogOf(instance, segment);
					components.push({
						type: 'diode',
						name: index === 0 ? name : `${name}:${segment}`,
						anode: anodeCommon ? common : pin,
						cathode: anodeCommon ? pin : common,
						model
					});
				}
				break;
			}
			// Thirty-two LEDs, the segments of each digit sharing its digit pin and
			// each segment pin shared by that segment of every digit. Named for the
			// digit and the segment, `DS1:3g`; the first keeps the plain name.
			case 'display7x4': {
				const model = ledDiodeModel(
					instance.params.colour,
					ledRating(instance)
				) as Record<string, unknown>;
				const anodeCommon = instance.params.polarity === 'anode';
				for (const digit of DIGITS) {
					const common = analogOf(instance, `d${digit}`);
					for (const segment of SEGMENTS) {
						const pin = analogOf(instance, segment);
						const first = digit === DIGITS[0] && segment === SEGMENTS[0];
						components.push({
							type: 'diode',
							name: first ? name : `${name}:${digit}${segment}`,
							anode: anodeCommon ? common : pin,
							cathode: anodeCommon ? pin : common,
							model
						});
						// A reverse-biased LED leaks a nanoamp or so, and here that matters:
						// an unused segment pin is a node held only by junctions to four
						// digits switching under it, and with nothing else to settle it the
						// solver chased it down to a femtosecond step and gave up.
						components.push({
							type: 'resistor',
							name: `${name}:leak${digit}${segment}`,
							a: pin,
							b: common,
							resistance: 1e9
						});
					}
				}
				break;
			}
			case 'nmos':
			case 'pmos': {
				// A pasted card is the whole shape of its curve: what it does not name
				// is SPICE's zero, not the part's.
				const shaped = !cardFor(str(instance, 'spice', ''), instance.kind);
				const theta = shaped ? num(instance, 'theta') : 0;
				const slope = shaped ? num(instance, 'n') : 0;
				components.push({
					type: 'mosfet',
					name,
					drain: analogOf(instance, 'drain'),
					gate: analogOf(instance, 'gate'),
					source: analogOf(instance, 'source'),
					model: sizedForNoise(withCard(
						instance,
						{
							...flicker(instance),
							channel: instance.kind === 'nmos' ? 'n' : 'p',
							vto: num(instance, 'vto', 2),
							kp: num(instance, 'kp', instance.kind === 'nmos' ? NMOS_KP : PMOS_KP),
							lambda: num(instance, 'lambda', 0.02),
							// Only the ratio matters at this model level.
							w: num(instance, 'ratio', 1),
							l: 1,
							cgs: num(instance, 'cgs', 20e-12),
							cgd: num(instance, 'cgd', 5e-12),
							cds: 20e-12,
							...(theta > 0 ? { theta } : {}),
							...(slope > 0 ? { n: slope } : {})
						},
						mosfetFromCard,
						(m) => warnings.push(m)
					))
				});
				break;
			}
			// Two transistors with their collectors together, the resistors across
			// their bases and emitters, and the diode back across the pair: a
			// TIP120's sheet draws 8 kΩ and 120 Ω. Gain is about 2000 at 3 A.
			case 'darlington':
			case 'darlingtonp': {
				const pnp = instance.kind === 'darlingtonp';
				const [base, collector, emitter] = ['base', 'collector', 'emitter'].map((pin) => analogOf(instance, pin));
				const middle = `${name}__mid`;
				// Behind a source of 0 V, which reads what the collector leg carries, the diode's share too.
				const inner = `${name}__c`;
				const stage = (n: number, from: string, to: string, bf: number, is: number) => ({
					type: 'bjt',
					name: `${name}:q${n}`,
					collector: inner,
					base: from,
					emitter: to,
					model: { polarity: pnp ? 'pnp' : 'npn', is, bf, br: 4, vaf: 100, cje: 1e-10, cjc: 1e-10, tf: 5e-8, temp: 300.15 }
				});
				components.push(
					{ type: 'voltage_source', name, plus: collector, minus: inner, waveform: { type: 'dc', value: 0 }, ac_magnitude: 0, ac_phase: 0 },
					stage(1, base, middle, 50, 1e-13),
					stage(2, middle, emitter, 60, 1e-12),
					{ type: 'resistor', name: `${name}:r1`, a: base, b: middle, resistance: 8e3 },
					{ type: 'resistor', name: `${name}:r2`, a: middle, b: emitter, resistance: 120 },
					// Named apart, since the two point opposite ways and the drawing's currents go by name.
					{
						type: 'diode',
						name: `${name}:${pnp ? 'dp' : 'd'}`,
						anode: pnp ? inner : emitter,
						cathode: pnp ? emitter : inner,
						model: { ...DIODE_PRESETS.rectifier, bv: null, temp: 300.15 }
					}
				);
				break;
			}
			case 'npn':
			case 'pnp':
				components.push({
					type: 'bjt',
					name,
					collector: analogOf(instance, 'collector'),
					base: analogOf(instance, 'base'),
					emitter: analogOf(instance, 'emitter'),
					model: withCard(
						instance,
						{
							polarity: instance.kind === 'npn' ? 'npn' : 'pnp',
							is: num(instance, 'is', 6.73e-15),
							bf: num(instance, 'bf', 200),
							br: 4,
							vaf: num(instance, 'vaf', 100),
							cjc: num(instance, 'cjc', 3.6e-12),
							tf: num(instance, 'tf', 301e-12),
							temp: 300.15,
							...flicker(instance)
						},
						bjtFromCard,
						(m) => warnings.push(m)
					)
				});
				break;
			// The error amplifier drives the pass transistor's base and watches the
			// output against a reference sitting on the third leg. The source in the
			// collector is the dropout: the transistor cannot pull its emitter closer
			// to the input than that, so neither can the part. The current limit is
			// the classic one — a small resistor after the pass transistor, and a
			// second transistor across it that steals the base drive once the drop
			// reaches a junction's worth.
			//
			// A 79xx is the same circuit upside down: a PNP pass transistor, the
			// reference below the third leg, and current flowing from the output
			// towards an input more negative than it.
			case 'regulator': {
				// With one leg wired or none it is a part set down and not yet in any
				// circuit, and its amplifier, left to itself, pushed current out of
				// that leg.
				if (['in', 'com', 'out'].filter((pin) => !openLeg(connectivity, instance, pin)).length < 2) break;
				const negative = /^79/.test(str(instance, 'part', '7805'));
				const input = analogOf(instance, 'in');
				const output = analogOf(instance, 'out');
				const common = analogOf(instance, 'com');
				const reference = `${name}__ref`;
				const drive = `${name}__drive`;
				const base = `${name}__base`;
				const collector = `${name}__c`;
				const emitter = `${name}__e`;
				const volts = num(instance, 'voltage', 5);
				const limit = Math.max(num(instance, 'limit', 1.5), 1e-3);
				// A dropout given at a load includes what the sense resistor below drops there.
				const sensed = (num(instance, 'dropout_at', 0) * 0.7) / limit;
				const headroom = Math.max(num(instance, 'dropout', 2) - 0.2 - sensed, 0);
				// The pass device is a Darlington on the real parts, so it is one here:
				// a gain in the thousands, which a few milliamps of drive can turn fully
				// on — and which the limiter can take away again without a fight.
				const transistor = (id: string, c: string, b: string, e: string, bf: number) => ({
					type: 'bjt',
					name: id,
					collector: c,
					base: b,
					emitter: e,
					model: {
						polarity: negative ? 'pnp' : 'npn',
						is: 6.73e-15,
						bf,
						br: 4,
						vaf: 100,
						cjc: 3.6e-12,
						tf: 301e-12,
						temp: 300.15
					}
				});
				const dc = (value: number) => ({ type: 'dc', value });
				// Its own supply current runs from the input out of the common leg, and
				// goes nowhere while either is on nothing: see the current source.
				const fed = !openLeg(connectivity, instance, 'in') && !openLeg(connectivity, instance, 'com');
				components.push(
					{
						type: 'voltage_source',
						name: `${name}:ref`,
						plus: negative ? common : reference,
						minus: negative ? reference : common,
						waveform: dc(volts),
						ac_magnitude: 0,
						ac_phase: 0
					},
					{
						type: 'op_amp',
						name: `${name}:amp`,
						output: drive,
						input_plus: reference,
						input_minus: output,
						gain: 1e4,
						// Towards the input only: an amplifier free to drive the base far
						// the other way reverse-biases the pass device until nothing
						// conducts into its collector at all.
						v_max: negative ? 1 : 60,
						v_min: negative ? -60 : -1,
						gbw: 1e6,
						slew: 1e6,
						r_out: 75,
						v_os: 0,
						i_bias: 0
					},
					{ type: 'resistor', name: `${name}:rb`, a: drive, b: base, resistance: 10e3 },
					{
						type: 'voltage_source',
						name: `${name}:drop`,
						plus: negative ? collector : input,
						minus: negative ? input : collector,
						waveform: dc(headroom),
						ac_magnitude: 0,
						ac_phase: 0
					},
					transistor(name, collector, base, emitter, 1000),
					{ type: 'resistor', name: `${name}:rs`, a: emitter, b: output, resistance: 0.7 / limit },
					transistor(`${name}:lim`, base, emitter, output, 100),
					{
						type: 'current_source',
						name: `${name}:q`,
						plus: negative ? common : input,
						minus: negative ? input : common,
						waveform: dc(fed ? num(instance, 'quiescent', 5e-3) : 0),
						ac_magnitude: 0,
						ac_phase: 0
					}
				);
				break;
			}
			case 'opamp':
				components.push({
					type: 'op_amp',
					name,
					output: analogOf(instance, 'out'),
					input_plus: analogOf(instance, 'plus'),
					input_minus: analogOf(instance, 'minus'),
					gain: num(instance, 'gain', 1e5),
					v_max: num(instance, 'v_max', 15),
					v_min: num(instance, 'v_min', -15),
					gbw: num(instance, 'gbw', 1e6),
					slew: num(instance, 'slew', 0.5e6),
					r_out: num(instance, 'r_out', 75),
					v_os: num(instance, 'v_os', 1e-3),
					i_bias: num(instance, 'i_bias', 80e-9),
					...opampNoise({
						v_noise: num(instance, 'v_noise', OPAMP_NOISE.v_noise),
						i_noise: num(instance, 'i_noise', OPAMP_NOISE.i_noise),
						noise_corner: num(instance, 'noise_corner', OPAMP_NOISE.noise_corner)
					})
				});
				break;
			case 'and':
			case 'nand':
			case 'or':
			case 'nor':
			case 'xor':
			case 'xnor':
				devices.push({
					type: 'gate',
					name,
					kind: instance.kind,
					// Read off the pins the part actually grew rather than assumed to
					// be two, so a three-input gate is one gate with a three-way
					// decision in it and not a chain that costs an extra delay.
					inputs: definitionFor(instance)
						.pins.filter((pin) => pin.direction === 'in')
						.map((pin) => digitalOf(instance, pin.name)),
					output: digitalOf(instance, 'y'),
					delay: num(instance, 'delay', 1e-9)
				});
				break;
			case 'not':
			case 'buffer':
				devices.push({
					type: 'gate',
					name,
					kind: instance.kind,
					inputs: [digitalOf(instance, 'a')],
					output: digitalOf(instance, 'y'),
					delay: num(instance, 'delay', 1e-9)
				});
				break;
			case 'tristate':
				devices.push({
					type: 'tri_state',
					name,
					input: digitalOf(instance, 'a'),
					enable: digitalOf(instance, 'en'),
					output: digitalOf(instance, 'y'),
					delay: num(instance, 'delay', 1e-9)
				});
				break;
			case 'dff':
				devices.push({
					type: 'd_flip_flop',
					name,
					clock: digitalOf(instance, 'clk'),
					data: digitalOf(instance, 'd'),
					reset: null,
					q: digitalOf(instance, 'q'),
					q_not: digitalOf(instance, 'qn'),
					delay: num(instance, 'delay', 1e-9)
				});
				break;
			case 'toggle':
				devices.push({
					type: 'logic_source',
					name,
					output: digitalOf(instance, 'y'),
					// Where it starts. Clicking it during a run does not come through
					// here at all: the engine is told to move it at that instant, and
					// the drawing keeps saying what the circuit was built as.
					state: str(instance, 'state', 'low') === 'high' ? 'high' : 'low'
				});
				break;
			case 'clock':
				devices.push({
					type: 'clock',
					name,
					output: digitalOf(instance, 'out'),
					frequency: Math.max(num(instance, 'frequency', 1e6), 1e-9),
					duty: num(instance, 'duty', 0.5)
				});
				break;
			default: {
				const build = netlistOf(instance.kind);
				if (build) {
					const leftDead = () => unpoweredChips++;
					const at = { instance, name, schematic, connectivity, family, components, devices, warnings, leftDead };
					build({ ...at, drives, bridges: chipBridges, readouts, analogOf, digitalOf, restingVolts, closeSupply });
					break;
				}
				if (Object.hasOwn(CODE, instance.kind)) {
					pending.push(instance.kind);
					break;
				}
				// An imported subcircuit is flattened here rather than handed to the
				// engine as a hierarchy, because the engine solves one matrix: a
				// subcircuit is a way of writing a circuit down, not a thing a solver
				// knows about.
				const sub = subcircuitOf(schematic, instance.kind);
				if (!sub) {
					errors.push(
						later("{name}: unknown part type '{kind}'.", { name, kind: instance.kind })
					);
					break;
				}
				const parsed = parseSubcircuits(sub.source).find((s) => s.name === sub.name);
				if (!parsed) {
					errors.push(later('{name}: cannot read the definition of {definition}.', { name, definition: sub.name }));
					break;
				}
				const { components: inner, skipped } = expandSubcircuit(
					parsed,
					name,
					sub.ports.map((port) => analogOf(instance, port))
				);
				components.push(...inner);
				portFlow.set(instance.id, portInjections(parsed, name));
				if (skipped.length > 0) {
					warnings.push(
						later('{name}: {definition} uses {names}. These are not supported.', { name, definition: sub.name, names: skipped.join(', ') })
					);
				}
				break;
			}
		}
	}

	// An LED straight across a logic output and the return, with nothing in
	// series. The most common mistake there is with a lamp, and one the drawing
	// does not show as one: it lights, which looks like success. The output is
	// clamped at the LED's forward voltage — a couple of volts, which is neither
	// a High nor a Low to anything else reading that net — and the current is
	// whatever the output can give, which is the LED's problem or the output's.
	// A counter with a lamp on every stage and no resistors stops counting at
	// the first lamp, because the stage after it never sees a High.
	for (const instance of schematic.instances) {
		if (instance.kind !== 'led') continue;
		const anode = connectivity.netOfPin.get(pinKey(instance.id, 'anode'));
		const cathode = connectivity.netOfPin.get(pinKey(instance.id, 'cathode'));
		if (anode === undefined || cathode === undefined) continue;
		const [a, k] = [connectivity.nets[anode], connectivity.nets[cathode]];
		const railed = (net: Net) =>
			net.isGround || net.pins.some((pin) => pin.instance.kind === 'supply');
		const driven = a.hasDigitalOutput && railed(k) ? a : k.hasDigitalOutput && railed(a) ? k : null;
		if (!driven) continue;
		const output = driven.pins.find(
			(pin) => pin.pin.domain === 'digital' && pin.pin.direction !== 'in'
		);
		const who = output ? pinLabel(output.instance.name, output.pin.name) : later('a logic output');
		const readers = driven.pins
			.filter((pin) => pin.pin.domain === 'digital' && pin.pin.direction === 'in')
			.map((pin) => pinLabel(pin.instance.name, pin.pin.name));
		const values = { name: instance.name, output: who, inputs: readers.join(', ') };
		warnings.push(
			readers.length > 0
				? later(
						'{name} is across {output} and the rail with no current limit. The output clamps at the LED forward voltage, about 2 V. That is not a High for {inputs}. Add a resistor in series: 330 Ω gives about 10 mA at 5 V.',
						values
					)
				: later(
						'{name} is across {output} and the rail with no current limit. The output clamps at the LED forward voltage, about 2 V. That is not a High. Add a resistor in series: 330 Ω gives about 10 mA at 5 V.',
						values
					)
		);
	}

	// A logic input with nothing holding it at either rail is the most common
	// mistake there is with a switch, and the one that looks least like a
	// mistake: the level it reads is decided by leakage, so the gate answers with
	// total confidence and the switch appears to do nothing.
	//
	// Two cases, and they are not the same mistake. An input no switch can ever
	// reach is undefined for the whole run, and giving the gate "unknown" is the
	// only honest thing to do with it. An input a switch feeds is defined while
	// that switch is closed — so it stays bridged, and the drawing reports it as
	// floating only at the instants when it actually is. Treating both as the
	// first is what left a button wired to a gate doing nothing at all: the
	// verdict was reached at compile time and closing the contact came too late
	// to change it.
	const { inputs, floatingWith } = floatingLogicInputs(schematic, connectivity);
	const undefinedNets = new Set<number>();
	for (const { net, instance, pin, conditional } of inputs) {
		if (conditional) {
			warnings.push(
				later('{name}.{pin} is held only while a switch is closed. When the switch is open, the input floats. Add a pull-down resistor to ground or a pull-up to the supply.', { name: instance.name, pin })
			);
			continue;
		}
		undefinedNets.add(net);
		warnings.push(
			later('{name}.{pin} has no path to either rail, so its level is unknown. Add a pull-down resistor to ground or a pull-up to the supply.', { name: instance.name, pin })
		);
	}

	/**
	 * A microcontroller's port pins are Schmitt inputs, unlike a gate's: the
	 * ATmega328P's typical characteristics put the rising threshold near 0.52 of
	 * its supply and the falling one near 0.43, 2.6 V and 2.15 V at 5 V. Where
	 * every leg reading a net is a port pin, its bridge reads with those; where
	 * a gate shares the net, one bridge has to serve both, and it is the
	 * drawing's family. The supply they are a share of is the chip's own leg,
	 * so a chip on 3.3 V switches at 3.3 V's thresholds; a leg left off any
	 * analog net is taken to be the 5 V an Uno runs at.
	 */
	const mcuThresholds = (net: Net): Record<string, unknown> => {
		let mcu: { instance: Instance; chip: ChipDef } | null = null;
		for (const ref of net.pins) {
			// A chip with a family of its own reads by a bridge of its own.
			if (levels.has(ref.instance.id)) continue;
			// A DHT22 and a DS18B20 have a bridge of their own to read by, an OLED's bus is not simulated bit by
			// bit, and an I²C master only looks at its lines before it starts.
			if (ref.pin.domain !== 'digital' || ref.pin.direction === 'out' || ref.instance.kind === DHT_KIND || ref.instance.kind === DS18B20_KIND || ref.instance.kind === OLED_KIND || ref.instance.kind === I2C_MASTER_KIND) continue;
			const chip = chipOf(ref.instance.kind);
			const block = chip && mcuBlock(chip);
			const isPort =
				!!chip && !!block && (block.ports ?? []).some((port) => mcuLeg(chip, block, port) === ref.pin.name);
			if (!isPort) return {};
			mcu ??= { instance: ref.instance, chip: chip! };
		}
		if (!mcu) return {};
		const base = logicFamily(family);
		const plus = positiveSupply(mcu.chip);
		const minus = negativeSupply(mcu.chip);
		const supply = plus === undefined ? null : nodeOf(mcu.instance, plus);
		const ground = minus === undefined ? 'gnd' : (nodeOf(mcu.instance, minus) ?? 'gnd');
		if (supply) {
			return {
				family: { ...base, v_ih: MCU_RISING, v_il: MCU_FALLING },
				reference: [supply, ground]
			};
		}
		return { family: { ...base, v_ih: MCU_RISING * 5, v_il: MCU_FALLING * 5 } };
	};

	/** A net that only addressable LEDs read is read with their thresholds, shares of their own supply. */
	const pixelThresholds = (net: Net): Record<string, unknown> | null => {
		const readers = net.pins.filter((ref) => ref.pin.domain === 'digital' && ref.pin.direction !== 'out' && !levels.has(ref.instance.id));
		if (readers.length === 0 || readers.some((ref) => ref.instance.kind !== PIXELS_KIND)) return null;
		const [supply, ground] = [nodeOf(readers[0].instance, 'VCC'), nodeOf(readers[0].instance, 'GND')];
		if (!supply) return null;
		return { family: { ...logicFamily(family), v_ih: PIXEL_HIGH, v_il: PIXEL_LOW }, reference: [supply, ground ?? 'gnd'] };
	};

	// ---- automatic bridges ----------------------------------------------
	/** What a net's logic outputs give, where the chip driving it has a family of its own. */
	const drivenWith = (net: Net) => {
		const own = drives.get(names.get(net.index)?.digital ?? '');
		if (own) return { family: own };
		const driver = net.pins.find((ref) => levels.has(ref.instance.id) && familyCode()!.drives(ref));
		if (!driver) return undefined;
		const { drive, rails } = levels.get(driver.instance.id)!;
		return { family: drive, ...(rails && { rails }) };
	};
	const bridges: unknown[] = [...chipBridges];
	// A bridge is named after its net, and a part can be named anything —
	// `BAD3` included, which stopped the whole drawing compiling with "two
	// components are both named" about a component nobody placed. Names already
	// taken are stepped past rather than refused.
	const taken = new Set<string>();
	for (const list of [components, devices, chipBridges]) {
		for (const entry of list) taken.add((entry as { name: string }).name);
	}
	const fresh = (base: string): string => {
		let name = base;
		for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
		taken.add(name);
		return name;
	};
	for (const net of connectivity.nets) {
		const entry = names.get(net.index)!;
		if (!entry.analog || !entry.digital) continue;

		if (net.hasDigitalOutput) {
			const bridge = fresh(`BDA${net.index}`);
			// The packages with a leg on this net that could be driving it. What
			// the output sources comes in at that package's positive leg, and what
			// it sinks goes out at its negative one; the drawing shows it at the
			// leg on this net, and at those two.
			const supplies = packages.flatMap((pkg) => {
				const pin = net.pins.find(
					(ref) =>
						ref.instance.id === pkg.instance.id &&
						definitionFor(ref.instance).pins.find((p) => p.name === ref.pin.name)?.direction !== 'in'
				);
				return pin ? [{ pkg, leg: pin.pin.name }] : [];
			});
			bridges.push({
				direction: 'to_analog',
				name: bridge,
				net: entry.digital,
				node: entry.analog,
				...drivenWith(net),
				supplies: supplies.map(({ pkg }) => ({
					plus: pkg.plus,
					minus: pkg.minus,
					devices: pkg.devices
				}))
			});
			for (const [k, { pkg, leg }] of supplies.entries()) {
				const id = pkg.instance.id;
				portFlow.set(id, [
					...(portFlow.get(id) ?? []),
					{ port: pkg.plusLeg, element: `${bridge}:p${k + 1}`, sign: -1 },
					{ port: pkg.minusLeg, element: `${bridge}:m${k + 1}`, sign: -1 },
					{ port: leg, element: `${bridge}:o${k + 1}`, sign: 1 }
				]);
			}
		}
		// Nothing is read off a floating node. The bridge would compare a voltage
		// that leakage put there against a threshold and come back with a level, in
		// which case the answer looks the same as a real one — and an undefined
		// input reported as a confident High is how somebody ships a board that
		// works on the bench and not in the field. Left unbridged, the digital net
		// has no driver and stays unknown, which is what it is.
		if (net.hasDigitalInput && !undefinedNets.has(net.index)) {
			bridges.push({
				direction: 'to_digital',
				name: fresh(`BAD${net.index}`),
				node: entry.analog,
				net: entry.readBack ?? entry.digital,
				delay: 0,
				...(netRead.has(net.index) ? familyCode()!.reading(netRead.get(net.index)!) : (pixelThresholds(net) ?? mcuThresholds(net)))
			});
			entry.level = entry.readBack;
			for (const [k, own] of extra.filter((read) => read.net === net).entries()) {
				bridges.push({ direction: 'to_digital', name: fresh(`BAD${net.index}_${k + 1}`), node: entry.analog, net: own.logic, delay: 0, ...familyCode()!.reading(own.levels) });
			}
		}
	}

	// An empty sheet has already been told it is empty, and saying it twice on the
	// first thing anybody sees is not twice as helpful. This is for the drawing
	// that has parts on it and still builds nothing — a lone ground symbol, or a
	// probe waiting for a circuit.
	// A chip set aside for want of a supply has been told why already, and is not
	// a drawing with nothing on it.
	if (components.length === 0 && devices.length === 0 && schematic.instances.length > 0 && !unpoweredChips && pending.length === 0) {
		errors.push(later('Nothing to simulate. Add a part.'));
	}

	return {
		netlist: errors.length
			? null
			: { components, devices, bridges, temperature, logic_family: logicFamily(family) },
		names,
		...(families.drawing.size > 0 && { drawingLevels: families.drawing }),
		floatingAt: floatingWith,
		errors,
		warnings,
		unread,
		connectivity,
		portFlow,
		meters,
		supplies: benches,
		glasses,
		readouts,
		pending
	};
}

/**
 * The same netlist with no seeded starting states.
 *
 * An initial condition is a statement about the start of a transient. The engine
 * pins it in `Mode::OperatingPoint` as well, which is what lets a seed work
 * without a run that skips the operating point — and also means a DC sweep or an
 * AC bias point built from the same netlist would hold that part at its seeded
 * value at every point, where SPICE's `.ic` leaves `.dc` and `.ac` alone. Those
 * two analyses take the netlist without them.
 */
export function withoutInitialConditions(netlist: unknown): unknown {
	const typed = netlist as { components?: Array<Record<string, unknown>> };
	if (!typed || !Array.isArray(typed.components)) return netlist;
	let changed = false;
	const components = typed.components.map((component) => {
		if (!('initial_voltage' in component) && !('initial_current' in component)) return component;
		changed = true;
		const { initial_voltage: _v, initial_current: _i, ...rest } = component;
		return rest;
	});
	return changed ? { ...typed, components } : netlist;
}

/** Signal label the engine will use for a net's voltage, e.g. `v(n3)`. */
export function analogSignalName(names: NetNames | undefined): string | null {
	return names?.analog && names.analog !== 'gnd' ? `v(${names.analog})` : null;
}
