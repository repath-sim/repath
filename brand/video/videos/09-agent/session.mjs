// A session that took place: the calls an agent made to the MCP server and what it answered, as
// `site/session/record.mjs` recorded them. Only the question, in the scores, is written for the film.
import { readFileSync } from 'node:fs';

const steps = JSON.parse(readFileSync(new URL('../../../../site/session/flasher.json', import.meta.url), 'utf8'));
const three = (value) => String(Number(value.toPrecision(3)));

const asked = ({ tool, arguments: given }) => {
	const parts = given.circuit?.parts ?? given.changes?.parts;
	if (!parts) return tool === 'simulate' ? given.signals.join(' ') : given.file;
	return Object.entries(parts)
		.map(([name, { pins, params }]) => (pins ? name : `${name} ${Object.values(params).join(' ')}`))
		.join(' ');
};
function answered({ answer }) {
	if (answer.faults) return { text: `${answer.faults[0].message} Did you mean ${answer.faults[0].did_you_mean}?`, bad: true };
	if (answer.leds) return { text: Object.entries(answer.leds).map(([name, led]) => `${name} flashes at ${three(led.frequency_hz)} Hz`).join(', ') + '.' };
	return { text: answer.url ? 'A link that opens it.' : 'Drawn. Nothing to warn of.' };
}

export const SESSION = steps.map((step) => ({ tool: step.tool, asked: asked(step), ...answered(step) }));
/** The circuit as it was after that call. */
export const drawn = (call) => steps[call].drawn;
