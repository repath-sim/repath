/**
 * The same tools from a command line, for an agent that has a shell and no MCP
 * client, as a skill in a chat has. What each takes and answers is the server's.
 */

import { readFileSync } from 'node:fs';
import { Refusal } from '../core/faults';
import { Workspace } from '../host/workspace';
import { answer, faultsIn } from './answer';
import { jsonOf } from './schema';
import { toolsOf, type Tool } from './tools';

/** A picture is bytes, and a terminal shows none: `draw` writes it to a file. */
const offered = (folder: string): Tool[] => toolsOf(new Workspace(folder)).filter((tool) => tool.name !== 'render_circuit');

export const isTool = (name: string): boolean => offered('.').some((tool) => tool.name === name);

function named(tools: Tool[], name: string): Tool {
	const tool = tools.find((t) => t.name === name);
	if (tool) return tool;
	throw new Refusal([{ code: 'no_such_tool', message: `There is no tool ${name}.`, valid: tools.map((t) => t.name) }]);
}

/** The tools, or one of them with all that it takes. */
export function describeTools(name?: string): string {
	const tools = offered('.');
	if (name === undefined) {
		return tools.map((tool) => `${tool.name}: ${tool.description.split('\n')[0]}`).join('\n');
	}
	const tool = named(tools, name);
	return `${tool.name}\n\n${tool.description}\n\nArguments, as JSON Schema:\n${JSON.stringify(jsonOf(tool.input, 'input'))}`;
}

/** Call one tool on the circuits of a folder. `given` is JSON, a file that holds it, or - for the input. */
export async function callTool(name: string, given: string | undefined, folder: string): Promise<{ output: string; failed: boolean }> {
	const tool = named(offered(folder), name);
	const args = given === undefined ? {} : read(given);
	try {
		const call = { signal: new AbortController().signal, progress: (step: string) => console.error(step), waits: true as const };
		return { output: JSON.stringify((await answer(tool, args, call)).answer), failed: false };
	} catch (cause) {
		return { output: JSON.stringify({ faults: faultsIn(cause) }), failed: true };
	}
}

function read(given: string): unknown {
	const inline = given.trimStart().startsWith('{');
	const text = inline ? given : readFileSync(given === '-' ? 0 : given, 'utf8');
	try {
		return JSON.parse(text);
	} catch (cause) {
		throw new Refusal([{ code: 'unreadable', message: `The arguments are not JSON. ${(cause as Error).message}` }]);
	}
}
