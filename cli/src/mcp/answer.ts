/** One call of a tool, from what was given to what is said back. The server and the command line share it. */

import { Refusal, type Fault } from '../core/faults';
import { readAs } from '../core/language';
import { Shown, type Call, type Tool } from './tools';

export interface Given {
	answer: Record<string, unknown>;
	png?: Buffer;
}

export async function answer(tool: Tool, args: unknown, call: Call): Promise<Given> {
	// `readAs` checks what comes in: its faults say what would have been right, and the SDK's do not.
	const given = await tool.run(argumentsOf(tool, args ?? {}), call);
	const shown = given instanceof Shown;
	return { answer: clean(shown ? given.answer : given) as Given['answer'], ...(shown ? { png: given.png } : {}) };
}

/** The arguments checked. A field given beside them, and not in them, is told where it goes. */
function argumentsOf(tool: Tool, args: unknown) {
	try {
		return readAs(tool.input, args);
	} catch (cause) {
		const inside = tool.inside;
		if (!inside || !(cause instanceof Refusal)) throw cause;
		const misplaced = cause.faults.filter((fault) => fault.code === 'unknown_field' && Object.hasOwn(inside, fault.at!));
		if (misplaced.length === 0) throw cause;
		const wanted = new Set(misplaced.map((fault) => inside[fault.at!].split('.')[0]));
		throw new Refusal([
			...misplaced.map(({ at }) => ({
				code: 'unknown_field',
				at,
				message: `There is no field ${at}. Give it as ${inside[at!]}.`
			})),
			// That one is missing is what has just been said.
			...cause.faults.filter((fault) => !misplaced.includes(fault) && !(fault.code === 'missing_field' && wanted.has(fault.at!)))
		]);
	}
}

/** What a failed call says. */
export function faultsIn(cause: unknown): Fault[] {
	if (cause instanceof Refusal) return clean(cause.faults) as Fault[];
	// Ours to fix, not the agent's. The detail may hold a path, so it stays on this machine.
	console.error(cause);
	return [{ code: 'internal', message: 'repath failed. The request may be right. The log of the server has the detail.' }];
}

/** The most of one text from a circuit that is passed on. A link is the only thing longer, and is ours. */
const TEXT_LIMIT = 2000;
// Controls, and the marks that hide text or turn it round.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** An answer with the text in it made plain. Names and values come from whoever made the file. */
function clean(value: unknown, key = ''): unknown {
	if (typeof value === 'string') {
		const text = value.replace(HIDDEN, '');
		return key === 'url' || text.length <= TEXT_LIMIT ? text : `${text.slice(0, TEXT_LIMIT)}…`;
	}
	if (Array.isArray(value)) return value.map((item) => clean(item));
	if (value === null || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value)
			.filter(([, item]) => item !== undefined)
			.map(([name, item]) => [name.replace(HIDDEN, ''), clean(item, name)])
	);
}
