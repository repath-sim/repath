/**
 * The I²C and SPI masters' own code: see `../part-code.ts`.
 */

import { later } from '$lib/i18n';
import { busRequest, I2C_MASTER_KIND, SEND_AT, SPI_MASTER_KIND } from '../adapter';
import { mcuBlock, mcuLeg } from '../chip-kinds';
import { mcuFacts } from '../chips-mcu';
import { chipOf } from '../model';
import type { Netlisting } from '../netlist';
import { pinKey } from '../nets';
import { registerNetlist } from '../part-code';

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
