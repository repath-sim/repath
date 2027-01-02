// What the Arduino compiler says, put the way someone writing a sketch would want it.

import { later } from '../i18n';
import type { SketchTarget } from '../schematic/chips';

/** What a sketch has to fit in, in bytes, by the compiler's name for the chip. */
const MEMORY: Readonly<Record<string, { flash: number; ram: number }>> = {
	atmega328p: { flash: 32_768, ram: 2_048 },
	atmega2560: { flash: 262_144, ram: 8_192 },
	attiny85: { flash: 8_192, ram: 512 }
};

/** The libraries a sketch can include, for the message when it names another. */
export const LIBRARIES = ['Adafruit_GFX', 'Adafruit_NeoPixel', 'Adafruit_SSD1306', 'Adafruit_Sensor', 'DHT', 'DallasTemperature', 'EEPROM', 'IRremote', 'Keypad', 'LiquidCrystal', 'LiquidCrystal_I2C', 'OneWire', 'SPI', 'Servo', 'SoftwareSerial', 'Stepper', 'TM1637Display', 'Wire'];

/** The compiler's messages, with a missing library said plainly first. */
export function explain(error: string, includes: string[]): string {
	const missing = error.match(/fatal error: ([^:\n]+): No such file or directory/)?.[1];
	if (!missing || !includes.includes(missing)) return error;
	return later(
		'Library not found: {library}. The libraries that can be used here are {libraries}, and the Arduino core.\n\n{details}',
		{ library: missing, libraries: LIBRARIES.join(', '), details: error }
	);
}

/** The linker's complaint about a sketch too big for the chip, said the way the Arduino IDE says it. */
export function tooBig(message: string, target?: Pick<SketchTarget, 'name' | 'mcu'>): string | undefined {
	const board = target?.name ?? 'Uno';
	const { flash, ram } = MEMORY[target?.mcu ?? 'atmega328p'];
	const data = /region [`']?data'? overflowed by (\d+) bytes|not within region [`']?data/.exec(message);
	const text = /region [`']?text'? overflowed by (\d+) bytes|not within region [`']?text/.exec(message);
	if (text) {
		return (
			`Sketch too big: it needs ${text[1] ? `${text[1]} bytes more than` : 'more than'} the ${board}'s ${flash.toLocaleString('en')} bytes of flash. ` +
			`Make it smaller, or use less text and fewer tables.\n\n${message}`
		);
	}
	if (data) {
		return (
			`Not enough memory: the sketch's global variables need ${data[1] ? `${data[1]} bytes more than` : 'more than'} ` +
			`the ${board}'s ${ram.toLocaleString('en')} bytes of RAM. Make arrays smaller, or keep constant text in flash with F("...").\n\n${message}`
		);
	}
	return undefined;
}
