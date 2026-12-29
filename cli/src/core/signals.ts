/** Signals: what is asked for by name, as what the engine has to be asked for. */

import { currentLabel, leadTerms, leadsOf, probeTerms, type Lead, type Term } from '$lib/current';
import { currentCandidates } from '$lib/dc-sweep';
import { EngineError } from '$lib/engine';
import { locateFailure } from '$lib/schematic/culprits';
import { definitionFor } from '$lib/schematic/model';
import { pinLabel } from '$lib/schematic/nets';
import { quoted } from './catalog';
import { netCalled, partAlone, probesOf, type Circuit } from './circuit';
import { choices, refuse, Refusal, type Fault } from './faults';
import { SIGNAL_LIMIT } from './question';
import { GROUND } from './wiring';

export type Signal =
	| { text: string; kind: 'voltage'; plus: string; minus: string | null }
	| { text: string; kind: 'logic'; net: string }
	/** The sum of the terms; `leads` are the pins it flows into. */
	| { text: string; kind: 'current'; terms: Term[]; leads: Lead[] };

/** The engine's own name for 0 V, which it has no samples of. */
export const ZERO = 'gnd';

/** The signals asked for, or those the circuit watches, or its named nets. */
export function readSignals(circuit: Circuit, asked: ReadonlyMap<string, string>): Signal[] {
	const { compiled, nets, opened } = circuit;
	const faults: Fault[] = [];
	const watched = probesOf(circuit).map(({ net }) => net);
	const named = nets.filter((net) => net.named && net.name !== GROUND).map((net) => net.name);
	// The current probes put on in the app are watched too.
	const probed = opened.probes.flatMap((handle) => {
		const leads = leadsOf(handle);
		return leads && leads.length === 1 && probeTerms(leads, opened.schematic, compiled)
			? [currentLabel(leads, opened.schematic.instances)]
			: [];
	});
	const own = [...(watched.length > 0 || probed.length > 0 ? watched : named), ...probed].slice(0, 8);
	const wanted = asked.size > 0 ? asked : new Map(own.map((name) => [name, 'signals']));
	if (wanted.size === 0) {
		refuse({
			code: 'nothing_to_measure',
			at: 'signals',
			message: 'No net has a name, so say what to measure.',
			valid: [
				...nets.filter((net) => net.name !== GROUND && net.pins.length > 1).map((net) => `V(${net.name})`),
				...currentCandidates(opened.schematic, compiled.netlist).map((part) => `I(${part.name})`)
			].slice(0, 20)
		});
	}
	if (wanted.size > SIGNAL_LIMIT) {
		refuse({ code: 'too_many', at: 'signals', message: `At most ${SIGNAL_LIMIT} signals at a time, those of the limits included.` });
	}

	const signals: Signal[] = [];
	const analogOf = (text: string, at: string): { analog?: string; digital?: string } | null => {
		const net = netCalled(nets, text.trim());
		if (net) {
			if (net.name === GROUND) return { analog: ZERO };
			const names = compiled.names.get(net.indices[0]);
			if (names?.analog || names?.digital) return names;
			faults.push({ code: 'unknown_signal', at, message: `Nothing drives or loads ${text}, so it has no level.` });
			return null;
		}
		const bare = partAlone(circuit, text, at);
		if (bare) {
			faults.push(bare);
			return null;
		}
		faults.push({
			code: 'unknown_signal',
			at,
			message: `There is no net or pin ${quoted(text.trim())}.`,
			...choices(text.trim(), nets.flatMap((n) => (n.named ? [n.name] : n.pins.length > 1 ? n.pins : [])))
		});
		return null;
	};
	wanted.forEach((at, text) => {
		const call = /^\s*([a-z]+)\s*\(([^()]*)\)\s*$/i.exec(text);
		const letter = call?.[1].toUpperCase();
		if (letter === 'I') {
			const found = currentCalled(circuit, call![2].trim());
			if ('terms' in found) signals.push({ text, kind: 'current', ...found });
			else {
				faults.push({
					code: 'unknown_signal',
					at,
					message: `There is no current ${quoted(`I(${call![2].trim()})`)} to read. Name a part with two pins, or a pin such as R1.a.`,
					...choices(call![2].trim(), found.candidates)
				});
			}
			return;
		}
		if ((call && letter !== 'V') || (!call && /[()]/.test(text))) {
			faults.push({
				code: 'unknown_signal',
				at,
				message: `${quoted(text)} is not a signal. Use V(net), V(R1.a), V(a,b), I(R1) or I(R1.a).`
			});
			return;
		}
		const [plus, minus, ...rest] = (call ? call[2] : text).split(',');
		if (rest.length > 0) {
			faults.push({ code: 'unknown_signal', at, message: `V() takes one or two nets, not ${rest.length + 2}.` });
			return;
		}
		const [a, b] = [analogOf(plus, at), minus === undefined ? null : analogOf(minus, at)];
		if (!a || (minus !== undefined && !b)) return;
		if (minus === undefined && !a.analog) signals.push({ text, kind: 'logic', net: a.digital! });
		else if (!a.analog || (b && !b.analog)) {
			faults.push({ code: 'unknown_signal', at, message: `${text} is between logic nets, which have levels and no voltage.` });
		} else signals.push({ text, kind: 'voltage', plus: a.analog, minus: b?.analog ?? null });
	});
	if (faults.length > 0) throw new Refusal(faults);
	return signals;
}

/** A part's current, into its first pin, or a pin's; or the parts there are to name. */
function currentCalled(
	{ opened, compiled }: Circuit,
	said: string
): { terms: Term[]; leads: Lead[] } | { candidates: string[] } {
	const parts = currentCandidates(opened.schematic, compiled.netlist);
	const part = parts.find((one) => one.name === said);
	if (part) {
		const first = definitionFor(part).pins[0].name;
		return { terms: [{ element: part.name, factor: 1 }], leads: [{ instance: part.id, pin: first }] };
	}
	for (const instance of opened.schematic.instances) {
		const pin = definitionFor(instance).pins.find(
			({ name }) => `${instance.name}.${name}` === said || pinLabel(instance.name, name) === said
		);
		const terms = pin && leadTerms(instance, pin.name, compiled);
		if (pin && terms) return { terms, leads: [{ instance: instance.id, pin: pin.name }] };
	}
	return { candidates: parts.map((one) => one.name) };
}

/** Said of a sweep or a noise analysis around a point with some of the logic unread. */
export const LOGIC_UNREAD = 'Some logic has no resting state, as an oscillator has none: its inputs were not read.';

/** A circuit that cannot be compiled is not run. */
export function mustCompile(circuit: Circuit): void {
	const errors = circuit.checks.filter((check) => check.level === 'error');
	if (errors.length > 0) throw new Refusal(errors.map(({ message }) => ({ code: 'cannot_run', message })));
}

/** The engine's failure in the circuit's own names. */
export function failed(circuit: Circuit, cause: unknown): never {
	if (!(cause instanceof EngineError)) throw cause;
	const { failure } = cause;
	if (!failure) return refuse({ code: 'cannot_run', message: cause.message });
	const located = locateFailure(failure, circuit.compiled, circuit.opened.schematic);
	return refuse({
		code: 'solve_failed',
		message: located.message,
		...(located.partNames.length > 0 ? { at: located.partNames.join(', ') } : {})
	});
}

/** Six figures: more than the models are good for, and no noise after them. */
export const round = (value: number) => (value === 0 ? 0 : Number(value.toPrecision(6)));
