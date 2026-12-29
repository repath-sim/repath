/**
 * The I²C and SPI masters: a box that sends a transfer you type and shows what
 * came back, as a Total Phase Aardvark does from a computer.
 *
 * The engine does the transfers (`adapter.rs` in repath-core): a transfer the
 * part's settings give is sent as the run starts, and one more each time the
 * button is pressed during it. The clock limits and defaults here are the
 * Aardvark's, from its data sheet:
 * https://www.totalphase.com/support/articles/200468316-Aardvark-I2C-SPI-Host-Adapter-User-Manual/
 */

export const I2C_MASTER_KIND = 'i2c_master';
export const SPI_MASTER_KIND = 'spi_master';
export const MASTER_KINDS: ReadonlySet<string> = new Set([I2C_MASTER_KIND, SPI_MASTER_KIND]);

export const I2C_CLOCK = { least: 1e3, usual: 100e3, most: 800e3 } as const;
export const SPI_CLOCK = { least: 125e3, usual: 1e6, most: 8e6 } as const;

/** The most bytes one transfer reads. */
export const MOST_READ = 1024;

/** When the transfer the settings give is sent, in seconds into the run: later, if the module it is for is still starting up. */
export const SEND_AT = 1e-3;

export const I2C_MASTER_LEGS = ['SDA', 'SCL'] as const;
export const SPI_MASTER_LEGS = ['SCK', 'MOSI', 'MISO', 'CS'] as const;
/** What its light is called: it is on while a transfer is sent. */
export const MASTER_LIGHT = 'ACT';
/** Where the legs end, right of the box, and twenty apart, centred. */
export const MASTER_LEG_X = 50;
export const masterLegY = (legs: readonly string[], index: number) => index * 20 - (legs.length - 1) * 10;
export const MASTER_BODY = { x: -40, y: -40, w: 70, h: 80 };
/** Its USB socket, out of the end away from the legs. */
export const MASTER_USB = { x: -46, y: -10, w: 6, h: 20 };
export const MASTER_BOX = { x: -46, y: -40, w: 96, h: 80 };

/**
 * Bytes written as hexadecimal, `01 5A`, `0x01, 0x5A` or `015A`, or null for a
 * text that is not.
 */
export function hexBytes(text: string): number[] | null {
	const bytes: number[] = [];
	for (const word of text.split(/[\s,]+/)) {
		if (word === '') continue;
		const digits = word.replace(/^0x/i, '');
		if (!/^[0-9a-f]+$/i.test(digits) || (digits.length > 2 && digits.length % 2)) return null;
		for (let i = 0; i < digits.length; i += 2) bytes.push(parseInt(digits.slice(i, i + 2), 16));
	}
	return bytes;
}

/** A 7-bit I²C address written as hexadecimal, or null. */
export function i2cAddress(text: string): number | null {
	const bytes = hexBytes(text);
	return bytes?.length === 1 && bytes[0] <= 0x7f ? bytes[0] : null;
}

/** What a part's settings ask it to send. */
export interface BusRequest {
	address: number;
	write: number[];
	read: number;
	clock: number;
	mode: number;
}

/** One transfer, as the engine's `transfers` gives it. */
export interface BusTransfer {
	time: number;
	protocol: 'i2c' | 'spi';
	address?: number;
	write: number[];
	/** I²C: the address's acknowledge and then one a byte sent. */
	ack?: boolean[];
	read: number[];
	done: boolean;
	/** The module that was still starting up, and that it was held back for. */
	waited?: string;
}

/** What a bus log holds, and the count the engine gives each state of it. */
export interface BusLog {
	version: number;
	transfers: BusTransfer[];
}

/** How long a transfer takes on the wires, in seconds: nine clocks a byte of I²C with its START and STOP, eight of SPI. */
function lasts({ protocol, write, ack, read }: BusTransfer, clock: number): number {
	const bytes = protocol === 'spi' ? write.length : Math.max(ack?.length ?? 0, 1) + (read.length ? read.length + 1 : 0);
	return (protocol === 'spi' ? 8 * bytes : 9 * bytes + 2) / clock;
}

/** Whether a master sends at an instant, or did up to `hold` seconds before it: a transfer is over too soon to be seen. */
export const sendsAt = (log: BusLog | undefined, clock: number, time: number, hold: number): boolean =>
	log?.transfers.some((transfer) => time >= transfer.time && (!transfer.done || time <= transfer.time + lasts(transfer, clock) + hold)) ?? false;

/** Bytes as they are written here: two hexadecimal digits each. */
export const hex = (bytes: readonly number[]) => bytes.map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');

/**
 * A transfer on one line: `→` what was sent, `←` what came back, and `NACK`
 * after the address or the byte that was not acknowledged.
 */
export function transferLine({ protocol, address, write, ack, read, done }: BusTransfer): string {
	const parts: string[] = [];
	if (protocol === 'i2c') parts.push(`0x${hex([address ?? 0])}`);
	const refused = ack?.indexOf(false) ?? -1;
	if (refused === 0) parts.push('NACK');
	if (write.length) parts.push(`→ ${hex(write)}`);
	if (refused > 0) parts.push('NACK');
	if (read.length) parts.push(`← ${hex(read)}`);
	if (!done) parts.push('…');
	return parts.join(' ');
}

/**
 * The transfer a part's settings give. `bad` names the setting that cannot be
 * read, and `send` is false with nothing to send.
 */
export function busRequest(
	kind: string,
	params: Readonly<Record<string, number | string>>
): { request: BusRequest; send: boolean; bad: 'write' | 'address' | null } {
	const i2c = kind === I2C_MASTER_KIND;
	const limits = i2c ? I2C_CLOCK : SPI_CLOCK;
	const write = hexBytes(String(params.write ?? ''));
	const address = i2c ? i2cAddress(String(params.address ?? '')) : 0;
	const count = Math.round(Number(params.read ?? 0));
	const read = i2c && count > 0 ? Math.min(count, MOST_READ) : 0;
	const clock = Number(params.clock ?? limits.usual);
	const request = {
		address: address ?? 0,
		write: write ?? [],
		read,
		clock: Math.min(Math.max(clock || limits.usual, limits.least), limits.most),
		mode: i2c ? 0 : Number(params.mode ?? 0)
	};
	const bad = write === null ? 'write' : address === null ? 'address' : null;
	return { request, send: bad === null && (request.write.length > 0 || read > 0), bad };
}
