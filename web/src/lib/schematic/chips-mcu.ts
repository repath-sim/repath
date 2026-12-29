/**
 * Microcontrollers: chips that run a program somebody compiled.
 *
 * The ATmega328P is here because it is the chip on an Arduino Uno, which makes
 * it the one a student already has a sketch for; the ATtiny85 is the small one
 * people move a finished sketch to. Their port pins are the engine's
 * `mcu` device (`avr` in repath-core); what the silicon puts between those pins
 * and the board — the pull-ups, the reset pull-up — is built in `netlist.ts`
 * from what is declared here.
 *
 * The program is the Intel HEX file the Arduino IDE or arduino-cli writes,
 * carried by the instance as a parameter the way an EEPROM carries its
 * contents. The inspector can also compile a sketch into one, in the browser
 * ($lib/arduino); the simulation only ever sees the HEX.
 */

import { t } from '../i18n';
import type { ChipDef } from './chips';

/** Ports B, C and D as the engine names them. PC6 is the reset leg, wired apart. */
const PORTS: readonly string[] = [
	...[0, 1, 2, 3, 4, 5, 6, 7].map((bit) => `PB${bit}`),
	...[0, 1, 2, 3, 4, 5].map((bit) => `PC${bit}`),
	...[0, 1, 2, 3, 4, 5, 6, 7].map((bit) => `PD${bit}`)
];

/**
 * How an Uno's silkscreen names each port pin, which is how the people using
 * one think of them: D0 to D7 are port D, D8 to D13 the bottom of port B, and
 * A0 to A5 port C. PB6 and PB7 are the crystal on an Uno and have no number.
 */
export const ARDUINO_NAMES: Readonly<Record<string, string>> = Object.fromEntries([
	...[0, 1, 2, 3, 4, 5, 6, 7].map((bit) => [`PD${bit}`, `D${bit}`]),
	...[0, 1, 2, 3, 4, 5].map((bit) => [`PB${bit}`, `D${bit + 8}`]),
	...[0, 1, 2, 3, 4, 5].map((bit) => [`PC${bit}`, `A${bit}`])
]);

const TINY_PORTS: readonly string[] = ['PB0', 'PB1', 'PB2', 'PB3', 'PB4'];

/** Flash, in bytes: the most program a 328P holds, and what a HEX file is checked against. */
export const FLASH_BYTES = 32 * 1024;

/** What differs from one microcontroller to another, besides its pins. */
export interface McuFacts {
	/** Flash, in bytes. */
	flash: number;
	/** The clock a fresh part starts with, in hertz. */
	clock: number;
	/** What people call a bare chip's port pins, where that is not the port's name. */
	names: Readonly<Record<string, string>>;
	/** Whether the inspector can compile a sketch for it. */
	compiles: boolean;
	/** The ports each serial port is on, in order: RXD0 and TXD0 first. */
	serial: ReadonlyArray<{ rx: string; tx: string }>;
	/** Those of I²C and of SPI's slave select, which only an SPI has. */
	sda: string;
	scl: string;
	ss?: string;
	/** Every pair of pins I²C can come out on, SDA first, where there is more than the one. */
	i2c?: ReadonlyArray<readonly [string, string]>;
	/** Active supply current at 5 V and 8 MHz, in amps, typical (datasheet, DC characteristics). */
	active: number;
}

/** The clock an Uno runs its 328P at. */
export const DEFAULT_CLOCK = 16e6;

/** An RP2040 I²C controller takes any of its SDA pins with any of its SCL ones, which are the next ones up. */
const picoI2c = [[4, 0, 8, 12, 16, 20], [2, 6, 10, 14, 18, 26]].flatMap((sdas) =>
	sdas.flatMap((sda) => sdas.map((other) => [`GP${sda}`, `GP${other + 1}`] as const))
);

const FACTS: Readonly<Record<string, McuFacts>> = {
	// A Pico's: see `pico-chip.ts`. The serial monitor is on UART0 alone, and the
	// current is 25 mA at 125 MHz, put as the others are.
	rp2040: { flash: 2 * 1024 * 1024, clock: 125e6, names: {}, compiles: false, serial: [{ rx: 'GP1', tx: 'GP0' }], sda: 'GP4', scl: 'GP5', i2c: picoI2c, active: 1.6e-3 },
	atmega328p: { flash: FLASH_BYTES, clock: DEFAULT_CLOCK, names: ARDUINO_NAMES, compiles: true, serial: [{ rx: 'PD0', tx: 'PD1' }], sda: 'PC4', scl: 'PC5', ss: 'PB2', active: 5.2e-3 },
	atmega2560: {
		flash: 256 * 1024,
		clock: DEFAULT_CLOCK,
		names: ARDUINO_NAMES,
		compiles: true,
		serial: [
			{ rx: 'PE0', tx: 'PE1' },
			{ rx: 'PD2', tx: 'PD3' },
			{ rx: 'PH0', tx: 'PH1' },
			{ rx: 'PJ0', tx: 'PJ1' }
		],
		sda: 'PD1',
		scl: 'PD0',
		ss: 'PB0',
		active: 10e-3
	},
	// Its internal oscillator, and no USART: a sketch's Serial there is software.
	attiny85: { flash: 8 * 1024, clock: 8e6, names: {}, compiles: true, serial: [], sda: 'PB0', scl: 'PB2', active: 5e-3 }
};

const programmed = (chip: ChipDef | undefined) => chip?.blocks.find(({ kind }) => kind === 'mcu');

/** The engine's name for the microcontroller in a chip. */
export const mcuModel = (chip: ChipDef | undefined): string => programmed(chip)?.model ?? 'atmega328p';

export const mcuFacts = (chip: ChipDef | undefined): McuFacts => FACTS[mcuModel(chip)];

/** What people call a port's pin: by the number printed on the board, or on the Uno a bare chip would be in. */
export function mcuPin(chip: ChipDef | undefined, port: string): string {
	return (chip?.board ? programmed(chip)?.legs?.[port] : mcuFacts(chip).names[port]) ?? port;
}

/**
 * A port pin's pull-up, in ohms. The datasheet gives 20 to 50 kΩ; this is the
 * middle of that. A sketch that leans on it — a button to ground read with
 * INPUT_PULLUP — works anywhere in the range, so the choice only shows in how
 * fast the pin recovers through whatever capacitance hangs off it.
 */
export const PORT_PULL_UP_OHMS = 35e3;

/**
 * What to tell someone whose program used a part of the chip the engine does
 * not simulate, by the engine's name for it: what is missing, and what that
 * does to what they see. A value nothing computed must not pass for a
 * measurement, and a sketch must not seem to work when it is talking to
 * nobody.
 */
const UNSIMULATED: Readonly<Record<string, (chip: ChipDef | undefined) => string>> = {
	temperature: () => t('Temperature sensor not simulated: a conversion reads 0 V.'),
	'adc-trigger':
		() => t('ADC auto-trigger not simulated: only free-running mode works. Triggered conversions never start.'),
	i2c: (chip) =>
		t('No device answered the I²C address. Wire.endTransmission() returns 2, Wire.requestFrom() returns 0. Check the address (usually 0x27, 0x3F or 0x3C), SDA on {sda} and SCL on {scl}.', {
			sda: mcuPin(chip, mcuFacts(chip).sda),
			scl: mcuPin(chip, mcuFacts(chip).scl)
		}),
	spi: (chip) =>
		t('SPI slave mode not simulated: SCK and MOSI stop, SPI.transfer() never returns. Cause: the program set slave mode, or {pin} (SS, {port}) was a low input in master mode. SPI.begin() makes {pin} an output: keep it an output, or hold it high.', {
			pin: mcuPin(chip, mcuFacts(chip).ss ?? ''),
			port: mcuFacts(chip).ss ?? ''
		}),
	'usi-clock': () => t('USI clock from Timer0 not simulated: nothing is shifted.'),
	'clock-prescaler': () => t('CLKPR not simulated: the chip stays at the clock set here.'),
	'timer2-crystal': () => t('Timer2 crystal mode (AS2) not simulated: Timer2 counts the CPU clock.'),
	'input-capture': () => t('Input capture not simulated: its interrupt never runs.'),
	'i2c-slave': () => t('TWI slave mode not simulated: this chip answers no I²C address.'),
	'usart-clocked': () => t('USART synchronous and SPI modes not simulated: no clock on XCK.'),
	'sleep-edge': () =>
		t(
			'The data sheet promises a wake-up from this sleep mode only for a low level on INTn, not for an edge.'
		),
	comparator: () => t('Analog comparator not simulated: its output reads 0 and it never interrupts.')
};

/**
 * Whether a notice is about the simulator leaving something out, rather than
 * about the circuit. An I²C address nobody answers is the second kind: the
 * bus is simulated, and what the notice reports is what a real board would
 * do — silently.
 */
export function isUnsimulated(peripheral: string): boolean {
	return peripheral !== 'i2c';
}

/** The message for a notice, from the engine's name for the peripheral and the chip it is of. */
export function unsimulatedMessage(peripheral: string, chip?: ChipDef): string {
	return (
		UNSIMULATED[peripheral]?.(chip) ??
		t('Peripheral not simulated: {name}.', { name: peripheral })
	);
}

/**
 * Where a port pin's Schmitt input switches, as shares of the chip's supply:
 * rising and falling. The ATmega328P datasheet's typical curves of the input
 * threshold against VCC, 2.6 V and 2.15 V at 5 V — half a volt of hysteresis,
 * well inside the guaranteed 0.3·VCC and 0.6·VCC.
 */
export const MCU_RISING = 0.52;
export const MCU_FALLING = 0.43;

/** The reset leg's own pull-up: the middle of the datasheet's 30 to 60 kΩ. */
const RESET_PULL_UP_OHMS = 45e3;

export const MCU_CHIPS: readonly ChipDef[] = [
	{
		id: 'ATmega328P',
		role: 'microcontrollers',
		description: 'Arduino Uno microcontroller; runs a sketch compiled in the inspector, or a .hex',
		aliases: [
			'arduino', 'uno', 'nano', 'avr', 'atmega', 'atmega328', '328p', '328',
			'mcu', 'microcontroller', 'micro', 'sketch'
		],
		// The 28-leg DIP. Pin 1 is PC6, which an Uno uses as RESET, and both
		// supplies come in twice: VCC and GND for the digital side, AVCC and a
		// second ground for port C and the converter. Pin 22 is printed GND on the
		// datasheet; it is AGND here, after the Uno's schematic, because two legs
		// with one name would leave a wire unable to say which it means.
		layout: [
			'RESET', 'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'VCC', 'GND', 'PB6', 'PB7', 'PD5', 'PD6', 'PD7', 'PB0',
			'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'AVCC', 'AREF', 'AGND', 'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5'
		],
		blocks: [
			{
				kind: 'mcu',
				ports: PORTS,
				reset: 'RESET',
				// ADC0 to ADC5. ADC6 and ADC7 are bonded out only on the
				// surface-mount packages.
				converter: {
					inputs: ['PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5'],
					aref: 'AREF',
					avcc: 'AVCC',
					agnd: 'AGND'
				}
			}
		],
		pullUps: { RESET: RESET_PULL_UP_OHMS },
		// A program uses the pins it uses, and the rest are inputs nobody reads;
		// reset has its pull-up, and AREF is needed only by a sketch that uses
		// analogReference(EXTERNAL).
		optional: [...PORTS, 'RESET', 'AREF'],
		boardNames: ARDUINO_NAMES,
		caveat:
			"Runs a sketch compiled in the inspector, or the .hex the Arduino IDE exports: the CPU, the pins and their pull-ups, interrupts, the three timers, serial in and out — type to it in the inspector — the EEPROM, erased at the start of every run, the watchdog, which resets the chip or wakes it from sleep, and analogRead(), which measures A0 to A5 against AVCC, AREF or the internal 1.1 V when its conversion samples. I²C reaches only the LCD and OLED modules wired to A4 and A5; SPI is a master on the pins, clocking D13 and D11 and reading D12, so a scope or a shift register sees every bit; a sketch that uses SPI as a slave is told so while it runs. AVCC is the converter's supply and reference, so analogRead() needs it wired, as on the real chip; the clock is set in the inspector rather than by a crystal on PB6 and PB7."
	},
	{
		id: 'ATtiny85',
		role: 'microcontrollers',
		description: '8-pin microcontroller; runs a sketch compiled in the inspector, or a .hex',
		aliases: ['attiny', 'tiny85', 'avr', 'mcu', 'microcontroller', 'micro', 'digispark'],
		layout: ['RESET', 'PB3', 'PB4', 'GND', 'PB0', 'PB1', 'PB2', 'VCC'],
		blocks: [
			{
				kind: 'mcu',
				model: 'attiny85',
				ports: TINY_PORTS,
				reset: 'RESET',
				// ADC1 to ADC3; ADC0 is on RESET. AREF shares PB0, and the
				// converter's supply is the chip's own.
				converter: { inputs: ['PB2', 'PB4', 'PB3'], aref: 'PB0', avcc: 'VCC', agnd: 'GND' },
				target: { name: 'ATtiny85', mcu: 'attiny85', board: 'AVR_ATTINYX5', variant: 'tinyx5' }
			}
		],
		pullUps: { RESET: RESET_PULL_UP_OHMS },
		optional: [...TINY_PORTS, 'RESET'],
		boardNames: { RESET: 'PB5' },
		caveat:
			"Runs a sketch compiled in the inspector with the Arduino core, or a .hex. A sketch numbers PB0 to PB4 as 0 to 4: analogRead takes A1 to A3, analogWrite gives PWM on 0 and 1 only (on pin 4 too it only switches the pin), tone() plays one pin at a time on Timer1, and there is no Serial, Wire or SPI. It has the CPU, PB0 to PB4 and their pull-ups, interrupts, both timers with the PLL, the converter, the USI, the EEPROM, erased at the start of every run, the watchdog and sleep. I²C reaches only the LCD and OLED modules wired to PB0 (SDA) and PB2 (SCL). There is no serial monitor: the chip has no USART. The clock is set in the inspector: the fuses and CLKPR are not simulated, and RESET is not a pin."
	}
];
