/**
 * The I²C and SPI masters' own code: see `../part-code.ts`.
 */

import '$lib/breadboard/shapes/adapters';
import { later } from '$lib/i18n';
import { busRequest, I2C_MASTER_KIND, SEND_AT, SPI_MASTER_KIND, I2C_CLOCK, I2C_MASTER_LEGS, MASTER_BODY, MASTER_BOX, MASTER_LEG_X, MASTER_USB, MOST_READ, SPI_CLOCK, SPI_MASTER_LEGS, masterLegY } from '../adapter';
import { mcuBlock, mcuLeg } from '../chip-kinds';
import { mcuFacts } from '../chips-mcu';
import { chipOf, digitalBoth, digitalIn, digitalOut, registerPart } from '../model';
import type { Netlisting } from '../netlist';
import { pinKey } from '../nets';
import { registerNetlist } from '../part-code';
import { path, rectShape, registerSymbol } from '../symbols';

// The engine's `bus_adapter`, on the wires as they are. Which of an adapter and
// a board is the master of the modules on two lines the engine works out from
// the nets, so what the drawing has to say is only that there is a board with
// a program: one with none is no master.
function master(part: Netlisting): void {
	const { instance, name, schematic, connectivity, devices, warnings, digitalOf } = part;
	const i2c = instance.kind === I2C_MASTER_KIND;
	const { request, send, bad } = busRequest(instance.kind, instance.params);
	if (bad === 'write') warnings.push(later('{name}: the bytes are not hexadecimal. It sends nothing.', { name }));
	if (bad === 'address') warnings.push(later('{name}: the address is not 00 to 7F. It sends nothing.', { name }));

	const legs = i2c ? { sda: 'SDA', scl: 'SCL' } : { sck: 'SCK', mosi: 'MOSI', miso: 'MISO', cs: 'CS' };
	devices.push({
		type: 'bus_adapter',
		name,
		protocol: i2c ? 'i2c' : 'spi',
		...Object.fromEntries(Object.entries(legs).map(([key, leg]) => [key, digitalOf(instance, leg)])),
		wake: `wake_${instance.id}`,
		send_at: send ? SEND_AT : null,
		...request
	});

	if (!i2c) return;
	const netOf = (id: string, pin: string) => connectivity.netOfPin.get(pinKey(id, pin));
	const board = schematic.instances.find((other) => {
		const chip = chipOf(other.kind);
		const block = chip && mcuBlock(chip);
		if (!chip || !block || !String(other.params.firmware ?? '').trim()) return false;
		const facts = mcuFacts(chip);
		const [sda, scl] = [netOf(instance.id, 'SDA'), netOf(instance.id, 'SCL')];
		return (facts.i2c ?? [[facts.sda, facts.scl]]).some((ports) => {
			const [data, clock] = ports.map((port) => mcuLeg(chip, block, port));
			return sda !== undefined && !!data && !!clock && netOf(other.id, data) === sda && netOf(other.id, clock) === scl;
		});
	});
	if (board) {
		warnings.push(
			later('{name} is on the bus of {board}: the modules answer the board and not {name}.', {
				name,
				board: board.name
			})
		);
	}
}

registerNetlist(I2C_MASTER_KIND, master);
registerNetlist(SPI_MASTER_KIND, master);

/** A master of a bus: a box with a USB socket at one end, and its lines named where they leave the other. */
const masterSymbol = (name: string, legs: readonly string[]) => {
	const edge = MASTER_BODY.x + MASTER_BODY.w;
	return {
		shapes: [rectShape(MASTER_BODY), rectShape(MASTER_USB), ...legs.map((_, i) => path(`M${edge} ${masterLegY(legs, i)} H${MASTER_LEG_X}`))],
		// A smaller box for the palette: the names of the lines are too small to read there.
		icon: {
			shapes: [rectShape({ x: -34, y: -26, w: 56, h: 52 }), rectShape({ x: -40, y: -9, w: 6, h: 18 }), ...legs.map((_, i) => path(`M22 ${(i - (legs.length - 1) / 2) * 12} H34`))],
			labels: [{ x: -6, y: 0.5, text: name, size: 22, anchor: 'middle' as const }]
		},
		labels: [
			...legs.map((leg, i) => ({ x: edge - 3, y: masterLegY(legs, i) + 0.5, text: leg, size: 6, anchor: 'end' as const, fine: true })),
			{ x: MASTER_BODY.x + 14, y: 0.5, text: name, size: 9, anchor: 'middle' as const }
		]
	};
};

registerPart({
	/**
	 * The master of an I²C bus, to talk to a module with no program: see
	 * `adapter.ts`. Its pull-ups are on the two lines it drives.
	 */
	kind: I2C_MASTER_KIND,
	box: MASTER_BOX,
	body: MASTER_BODY,
	pins: I2C_MASTER_LEGS.map((leg, i) => digitalBoth(leg, MASTER_LEG_X, masterLegY(I2C_MASTER_LEGS, i))),
	params: [
		{
			key: 'address',
			label: 'I²C address',
			unit: '',
			default: '0x27',
			description: 'The device, in hexadecimal, 00 to 7F.'
		},
		{
			key: 'write',
			label: 'Bytes to send',
			unit: '',
			default: '',
			description: 'In hexadecimal, such as 01 5A.'
		},
		{ key: 'read', label: 'Bytes to read', unit: '', default: 0, plain: true, min: 0, max: MOST_READ },
		{ key: 'clock', label: 'Clock', unit: 'Hz', default: I2C_CLOCK.usual, min: I2C_CLOCK.least, max: I2C_CLOCK.most }
	]
});

registerPart({
	/** The master of an SPI bus: see `adapter.ts`. */
	kind: SPI_MASTER_KIND,
	box: MASTER_BOX,
	body: MASTER_BODY,
	pins: SPI_MASTER_LEGS.map((leg, i) => {
		const pin = leg === 'MISO' ? digitalIn : digitalOut;
		return pin(leg, MASTER_LEG_X, masterLegY(SPI_MASTER_LEGS, i));
	}),
	params: [
		{
			key: 'write',
			label: 'Bytes to send',
			unit: '',
			default: '',
			description: 'In hexadecimal, such as 01 5A.'
		},
		{ key: 'clock', label: 'Clock', unit: 'Hz', default: SPI_CLOCK.usual, min: SPI_CLOCK.least, max: SPI_CLOCK.most },
		{
			key: 'mode',
			label: 'SPI mode',
			unit: '',
			default: '0',
			choices: [
				{ value: '0', label: '0: CPOL 0, CPHA 0' },
				{ value: '1', label: '1: CPOL 0, CPHA 1' },
				{ value: '2', label: '2: CPOL 1, CPHA 0' },
				{ value: '3', label: '3: CPOL 1, CPHA 1' }
			]
		}
	]
});

registerSymbol(I2C_MASTER_KIND, () => masterSymbol('I²C', I2C_MASTER_LEGS));
registerSymbol(SPI_MASTER_KIND, () => masterSymbol('SPI', SPI_MASTER_LEGS));
