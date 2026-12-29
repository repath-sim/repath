/** The wires of the parts a decoder reads, to offer with the buses of `suggest`. */

import { DHT_KIND, dhtModel } from '../schematic/dht22';
import { DS18B20_KIND } from '../schematic/ds18b20';
import type { Instance } from '../schematic/model';
import { pinKey, probePin, type Connectivity } from '../schematic/nets';
import { SERVO_KIND } from '../schematic/servo';
import { PIXELS_KIND } from '../schematic/ws2812';
import { DEVICES, type DeviceProtocol } from './devices';
import type { Suggestion } from './suggest';

/** The part and the leg its line is on. */
const PARTS: Record<string, [DeviceProtocol, string]> = {
	[DS18B20_KIND]: ['onewire', 'DQ'],
	[DHT_KIND]: ['dht', 'DATA'],
	[PIXELS_KIND]: ['ws2812', 'DIN'],
	[SERVO_KIND]: ['servo', 'SIG']
};

/** One for each wire with such a part on it and something to drive it. */
export function suggestDevices(instances: readonly Instance[], connectivity: Connectivity): Suggestion[] {
	const seen = new Set<string>();
	return instances.flatMap((instance): Suggestion[] => {
		const part = PARTS[instance.kind];
		if (!part) return [];
		const [protocol, leg] = part;
		const net = connectivity.netOfPin.get(pinKey(instance.id, leg));
		if (net === undefined || connectivity.nets[net].isGround) return [];
		const wired = connectivity.nets[net].pins.some((ref) => ref.instance.id !== instance.id);
		if (!wired || seen.has(`${protocol}:${net}`)) return [];
		seen.add(`${protocol}:${net}`);
		const role = DEVICES[protocol].role;
		return [
			{
				protocol,
				lines: { [role]: probePin(instance.id, leg) },
				pins: `${role.toUpperCase()} ${instance.name}.${leg}`,
				wired,
				...(protocol === 'dht' ? { settings: { sensor: dhtModel(instance.params).model } } : {})
			}
		];
	});
}
