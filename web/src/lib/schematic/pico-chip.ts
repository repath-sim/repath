/**
 * The Raspberry Pi Pico as a part: its legs and what is on the board beside the
 * RP2040. Its drawing is `board-pico.ts`, and what it adds to the netlist
 * `families/pico.ts`.
 *
 * Pins: https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf
 */

import { PICO_PINS, PICO_SHAPE } from './board-pico';
import type { ChipDef } from './chips';

/** The GPIOs that come out on a header pin. */
const GPIO = [...Array.from({ length: 23 }, (_, n) => `GP${n}`), 'GP26', 'GP27', 'GP28'];
/** The GPIO the board's LED is on, which comes out nowhere. */
export const PICO_LED = 'GP25';
export const PICO_ID = 'RaspberryPiPico';

export const RASPBERRY_PI_PICO: ChipDef = {
	id: PICO_ID,
	name: 'Raspberry Pi Pico',
	role: 'microcontrollers',
	description: 'RP2040 board on USB power that plugs into a breadboard; runs a UF2',
	aliases: ['pico', 'rp2040', 'raspberry', 'uf2', 'mcu', 'microcontroller', 'board', 'dev board'],
	layout: PICO_PINS,
	blocks: [{ kind: 'mcu', model: 'rp2040', ports: [...GPIO, PICO_LED], unmodelled: ['3V3_EN', 'RUN', 'ADC_VREF'] }],
	analog: [
		{ kind: 'resistor', a: PICO_LED, b: 'LED_anode', ohms: 470 },
		{ kind: 'led', anode: 'LED_anode', cathode: 'GND', colour: 'green', light: 'LED' }
	],
	// What a run is checked for going past the supply: see `beyond.ts`.
	signals: GPIO,
	optional: [...PICO_PINS],
	boardNames: { GP26: 'ADC0', GP27: 'ADC1', GP28: 'ADC2' },
	joined: [['GND', 'GND2', 'GND3', 'GND4', 'GND5', 'GND6', 'GND7', 'AGND']],
	power: { rails: { VBUS: 5, VSYS: 4.7, '3V3': 3.3 }, supply: '3V3', ground: 'GND', ohms: 0.5 },
	board: PICO_SHAPE,
	caveat:
		'The pins take 3.3 V. More than 3.8 V on a pin damages a real Pico: put a divider or a level shifter on a 5 V signal. It runs the program of a UF2 file, which you open in the inspector; without one, the pins are inputs. Powered from USB. The serial monitor is on UART0 (GP0 and GP1). Not simulated: USB, so print() to USB shows nothing; the second core; PIO and DMA, which stop the program with a fault; RUN, 3V3_EN and ADC_VREF. A pin that drives has 50 Ω; drive strength and slew rate are not modelled.'
};
