/** What the logic analyzer is asked to read. */

export type Protocol = 'i2c' | 'spi' | 'uart' | 'onewire' | 'dht' | 'ws2812' | 'servo';

export const ROLES = {
	i2c: ['sda', 'scl'],
	spi: ['sck', 'mosi', 'miso', 'cs'],
	uart: ['tx', 'rx'],
	onewire: ['dq'],
	dht: ['data'],
	ws2812: ['din'],
	servo: ['sig']
} as const satisfies Record<Protocol, readonly string[]>;

export type Role = (typeof ROLES)[Protocol][number];

export interface DecodeSettings {
	/** Null while none is chosen. */
	protocol: Protocol | null;
	/** The probe handle of the net each line is on. */
	lines: Partial<Record<Role, string>>;
	/** SPI's mode, and which bit goes first. */
	mode: 0 | 1 | 2 | 3;
	order: 'msb' | 'lsb';
	/** UART: zero to find the baud rate from the line. */
	baud: number;
	bits: number;
	parity: 'none' | 'even' | 'odd';
	stop: 1 | 2;
	/** Which DHT answers: they write their bytes each in its own way. A DHT22 where not said. */
	sensor?: 'dht22' | 'dht11';
}

export const DEFAULT_DECODE: DecodeSettings = {
	protocol: null,
	lines: {},
	mode: 0,
	order: 'msb',
	baud: 0,
	bits: 8,
	parity: 'none',
	stop: 1
};
