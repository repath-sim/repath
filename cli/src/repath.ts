/** `repath`: circuits from a terminal. */

import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_CLOCK } from '$lib/schematic/chips-mcu';
import { shareUrl } from '$lib/share';
import { csvText, hasUnseen, vcdText } from '$lib/waves';
import { billOfMaterials, bomCsv } from '$lib/bom';
import { describe, readCircuit, writeCircuit, type Check } from './core/circuit';
import { Refusal, sentence } from './core/faults';
import { Description, readAs } from './core/language';
import { loadUf2 } from './core/program';
import { QuestionSchema } from './core/question';
import { runsAs, simulate, type Answer } from './core/simulate';
import type { Keep } from './core/transient';
import { loadEngine } from './host/engine';
import { canDraw, draw, drawSvg } from './host/picture';
import { hasCompiler, isCompiler, serveCompiler, warm } from './host/compiler';
import { isRun, serveRun } from './host/runner';
import { guide } from './mcp/guide';
import { serve } from './mcp/server';
import { callTool, describeTools, isTool } from './mcp/terminal';
import { onOpening, SITE } from './mcp/tools';

const USAGE = `repath <command>

  check <file>                 Say what is wrong with a circuit
  show <file>                  Print a circuit as its description
  build <description> <file>   Make a circuit from a description (- reads it from the input)
  run <file>                   Simulate a circuit and measure it
  draw <file> <picture>        ${canDraw() ? 'Draw a circuit as a PNG, or as an SVG where the name ends in .svg' : 'Draw a circuit as an SVG: end the name in .svg. No PNG without a canvas'}
  load <file> <uf2> [part]     Put the program of a UF2 file in the Raspberry Pi Pico of a circuit
  link <file> [page.html]      Print the link that opens a circuit, or write a page that opens it
  bom <file>                   Print the bill of materials of a circuit as CSV
  guide                        Say how to describe a circuit
  tools [name]                 List the tools of the MCP server, or describe one
  call <tool> [arguments]      Run one of those tools. The arguments are JSON, a file that holds it, or -
                               A tool's name alone does the same: repath simulate '{"file": "a.repath"}'
      --dir <folder>           The folder of circuits. This one, unless given
  mcp --dir <folder>           Serve the circuits in a folder to an AI agent, over stdio
      --project                Instead of --dir: the folder that CLAUDE_PROJECT_DIR names, as in a plugin
      --warm                   Build the Arduino core at the start, so that no sketch waits for it

Options for run
  -s, --signal <signal>        V(net), V(R1.a), V(a,b), I(R1) or I(R1.a). Repeat for more
  -a, --at <time>              Read every signal at this time, or frequency. Repeat for more
      --stop <time>            How long to simulate
      --from <time>            Measure from this time on
      --decode <bus>           i2c, spi, uart, onewire, dht, ws2812 or servo, off the pins that
                               make it; or with its lines:
                               "spi sck=U1.D13 mosi=U1.D11 mode=0". Repeat for more
      --csv <file>             Save the signals of a run in time, from --from to the end, as CSV
      --vcd <file>             The same as VCD, for GTKWave or sigrok
      --ac                     Sweep in frequency
      --noise                  Work out the noise of each signal
      --question <json file>   More to ask, in the shape of the simulate tool: actions, limits, dc sweeps.
                               With limits, the exit code is 1 when one is not kept
      --json                   Print the answer as JSON`;

const EXIT = { fine: 0, wrong: 1, usage: 2 } as const;

/** The commands that do something with a circuit and are not tools. */
const PLAIN = ['check', 'show', 'build', 'run', 'draw', 'load', 'link', 'bom', 'guide'];
const usageOf = (command: string) => USAGE.split('\n').find((line) => line.startsWith(`  ${command} `))!.trim();

class UsageError extends Error {}

async function main(args: string[]): Promise<number> {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			signal: { type: 'string', short: 's', multiple: true },
			at: { type: 'string', short: 'a', multiple: true },
			stop: { type: 'string' },
			from: { type: 'string' },
			decode: { type: 'string', multiple: true },
			csv: { type: 'string' },
			vcd: { type: 'string' },
			ac: { type: 'boolean' },
			noise: { type: 'boolean' },
			question: { type: 'string' },
			json: { type: 'boolean' },
			dir: { type: 'string' },
			project: { type: 'boolean' },
			warm: { type: 'boolean' },
			help: { type: 'boolean', short: 'h' }
		}
	});
	const [command, ...rest] = positionals;
	if (values.help) {
		console.log(USAGE);
		return EXIT.fine;
	}
	const file = (index: number, what: string): string => {
		if (!rest[index]) throw new UsageError(`Name the ${what}.`);
		return rest[index];
	};
	switch (command) {
		case 'check': {
			const { checks } = readCircuit(readFileSync(file(0, 'file'), 'utf8'));
			report(checks);
			if (checks.length === 0) console.log('Nothing wrong.');
			return checks.some((check) => check.level === 'error') ? EXIT.wrong : EXIT.fine;
		}
		case 'show':
			console.log(JSON.stringify(describe(readCircuit(readFileSync(file(0, 'file'), 'utf8'))), null, 2));
			return EXIT.fine;
		case 'build': {
			const from = file(0, 'description');
			const to = file(1, 'file to write');
			const { text, notes } = writeCircuit(readAs(Description, readJson(from === '-' ? 0 : from, 'description')));
			writeFileSync(to, text);
			report([...readCircuit(text).checks, ...notes]);
			return EXIT.fine;
		}
		case 'draw': {
			const picture = file(1, 'picture to write');
			if (/\.repath$/i.test(picture)) throw new UsageError('A picture would replace the circuit of that name. End it in .png or .svg.');
			const circuit = readCircuit(readFileSync(file(0, 'file'), 'utf8'));
			const size = { width: 1600, height: 1600 };
			writeFileSync(picture, picture.toLowerCase().endsWith('.svg') ? drawSvg(circuit, size) : (await draw(circuit, size)).png);
			return EXIT.fine;
		}
		case 'run': {
			const circuit = readCircuit(readFileSync(file(0, 'file'), 'utf8'));
			const given = {
				...(values.question ? (readJson(values.question, 'question') as object) : {}),
				...(values.ac ? { analysis: 'ac' } : {}),
				...(values.noise ? { analysis: 'noise' } : {}),
				...(values.signal ? { signals: values.signal } : {}),
				...(values.at ? { at: values.at } : {}),
				...(values.stop ? { stop: values.stop } : {}),
				...(values.from ? { from: values.from } : {}),
				...(values.decode ? { decode: values.decode } : {})
			};
			const asked = readAs(QuestionSchema, given);
			const files = [
				[values.csv, '.csv', csvText],
				[values.vcd, '.vcd', vcdText]
			] as const;
			for (const [path, end] of files) {
				if (path !== undefined && !path.toLowerCase().endsWith(end)) throw new UsageError(`The name of the file for --${end.slice(1)} ends in ${end}.`);
			}
			loadEngine();
			let record: Parameters<Keep> | undefined;
			const saved = files.some(([path]) => path !== undefined);
			if (saved && asked.worst_case) throw new UsageError('A worst case is many runs. Ask for --csv or --vcd without it.');
			const answer = await simulate(circuit, asked, undefined, saved ? (...kept) => (record = kept) : undefined);
			if (saved) {
				if (!record) throw new UsageError('Only a run in time is saved as CSV or VCD.');
				for (const [path, , written] of files) if (path !== undefined) writeFileSync(path, written(...record));
				// Beside the answer, which may be JSON.
				if (hasUnseen(...record)) console.error('I²C that was not drawn is marked x in the file. A max_step of 50 µs or less draws it.');
			}
			console.log(values.json ? JSON.stringify(answer, null, 2) : table(answer));
			return answer.limits?.passed === false ? EXIT.wrong : EXIT.fine;
		}
		case 'load': {
			const to = file(0, 'file');
			const uf2 = readFileSync(file(1, 'UF2 file'));
			const { text, name, bytes } = loadUf2(readCircuit(readFileSync(to, 'utf8')), uf2, rest[2]);
			writeFileSync(to, text);
			console.log(`${name} holds ${bytes.toLocaleString('en')} bytes of program.`);
			return EXIT.fine;
		}
		case 'link': {
			const from = file(0, 'file');
			const circuit = readCircuit(readFileSync(from, 'utf8'));
			const url = await shareUrl(circuit.document, SITE);
			const page = rest[1];
			if (page === undefined) {
				console.log(url);
				return EXIT.fine;
			}
			if (!/\.html?$/i.test(page)) throw new UsageError('The name of the page ends in .html.');
			writeFileSync(page, linkPage(url, basename(from)));
			console.log(`${page} opens this circuit in repath, which holds ${runsAs(circuit)}. ${onOpening(circuit)} Give the person that file.`);
			return EXIT.fine;
		}
		case 'bom': {
			const { opened } = readCircuit(readFileSync(file(0, 'file'), 'utf8'));
			const rows = billOfMaterials(opened.schematic, opened.breadboard);
			process.stdout.write(bomCsv(rows, ['Section', 'Quantity', 'Part', 'Value', 'Names'], (section) => section));
			return EXIT.fine;
		}
		case 'guide':
			console.log(guide(hasCompiler()));
			return EXIT.fine;
		case 'tools': {
			const [name] = rest;
			if (name === undefined) {
				const others = PLAIN.map((plain) => `  ${usageOf(plain)}`).join('\n');
				console.log(`${describeTools()}\n\nCommands of their own, without call:\n${others}`);
			} else if (PLAIN.includes(name)) console.log(`${name} is a command of its own, not a tool:\n  repath ${usageOf(name)}`);
			else console.log(describeTools(name));
			return EXIT.fine;
		}
		case 'call':
			return called(file(0, 'tool'), rest[1], values.dir);
		case 'mcp': {
			const folder = values.dir ?? (values.project ? process.env.CLAUDE_PROJECT_DIR : undefined);
			if (!folder) {
				throw new UsageError(values.project ? 'CLAUDE_PROJECT_DIR is not set. Name the folder of circuits with --dir.' : 'Name the folder of circuits with --dir.');
			}
			serve(folder);
			if (values.warm) warm(DEFAULT_CLOCK);
			return EXIT.fine;
		}
		case undefined:
			throw new UsageError('Name a command.');
		default:
			// A tool by its own name, which is how it is often typed.
			if (isTool(command)) return called(command, rest[0], values.dir);
			throw new UsageError(`There is no command ${command}.`);
	}
}

async function called(tool: string, given: string | undefined, folder = '.'): Promise<number> {
	const { output, failed } = await callTool(tool, given, folder);
	console.log(output);
	return failed ? EXIT.wrong : EXIT.fine;
}

/** A file that goes to the circuit's link when it is opened, so that nobody has to copy the link by hand. */
function linkPage(url: string, name: string): string {
	const said = name.replace(/[&<>"]/g, (mark) => `&#${mark.charCodeAt(0)};`);
	return `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="refresh" content="0; url=${url}">
<title>${said}</title>
<p><a href="${url}">Open ${said} in repath</a></p>
`;
}

function readJson(from: string | 0, what: string): unknown {
	try {
		return JSON.parse(readFileSync(from, 'utf8'));
	} catch (cause) {
		if (!(cause instanceof SyntaxError)) throw cause;
		throw new Refusal([{ code: 'unreadable', message: `The ${what} is not JSON. ${cause.message}` }]);
	}
}

function report(checks: readonly Check[]): void {
	for (const { level, message } of checks) console.log(`${level}: ${message}`);
}

/** An answer as lines a person can read: one for each signal. */
function table(answer: Answer): string {
	const lines: string[] = [];
	const line = (name: string, fields: object) => {
		const shown = Object.entries(fields)
			.filter(([, value]) => value !== undefined)
			.map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`);
		lines.push(`${name}  ${shown.join('  ')}`);
	};
	for (const [name, reading] of Object.entries(answer.signals)) line(name, { ...reading, parts: undefined });
	if (answer.note) lines.push(answer.note);
	if (answer.analysis === 'noise') {
		for (const [name, { parts }] of Object.entries(answer.signals)) {
			for (const { part, kind, share } of parts) lines.push(`  ${name}  ${part} ${kind} ${Math.round(share * 1000) / 10}%`);
		}
	}
	if (answer.analysis === 'transient') {
		for (const [name, led] of Object.entries(answer.leds ?? {})) line(name, led);
		for (const [name, shown] of Object.entries({ ...answer.meters, ...answer.supplies })) lines.push(`${name}  ${shown}`);
		for (const [name, { serial, ...said }] of Object.entries(answer.chips ?? {})) {
			line(name, said);
			if (serial) lines.push(serial);
		}
		for (const [name, sent] of Object.entries(answer.transfers ?? {})) lines.push(name, ...sent.map((one) => `  ${one}`));
		for (const { protocol, lines: pins, transfers, of, ...rest } of answer.decoded ?? []) {
			line(protocol, { ...pins, ...rest });
			for (const { time_s, text } of transfers) lines.push(`  ${time_s} s  ${text}`);
			if (of) lines.push(`  and ${of - transfers.length} more`);
		}
		for (const burned of answer.burned_out ?? []) line(`${burned.part} burned out`, { ...burned, part: undefined });
		for (const motor of answer.missed_steps ?? []) line(`${motor.part} missed steps`, { ...motor, part: undefined });
		if (answer.partial) lines.push(`Stopped at ${answer.simulated_s} s of ${answer.partial.wanted_s} s. ${answer.partial.reason}`);
	}
	for (const { signal, measure, passed, worst_case: worst, ...rest } of answer.limits?.results ?? []) {
		line(`${passed ? 'pass' : 'FAIL'}  ${signal}${measure ? ` ${measure}` : ''}`, rest);
		if (!worst) continue;
		lines.push(`  worst case  min=${worst.min}  max=${worst.max}`);
		for (const { part, share, not_one_way, ...values } of worst.parts) {
			line(`    ${part} ${Math.round(share * 1000) / 10}%${not_one_way ? ' (not one way)' : ''}`, values);
		}
	}
	return lines.join('\n');
}

// A run, and the compiler, are threads of this same file. See host/runner.ts and host/compiler.ts.
if (isRun()) await serveRun();
else if (isCompiler()) serveCompiler();
else {
	try {
		process.exitCode = await main(process.argv.slice(2));
	} catch (cause) {
		const usage = cause instanceof UsageError || (cause as { code?: string }).code?.startsWith('ERR_PARSE_ARGS');
		if (cause instanceof Refusal) for (const fault of cause.faults) console.error(`error: ${sentence(fault)}`);
		else console.error(usage ? `${(cause as Error).message}\n\n${USAGE}` : `error: ${(cause as Error).message}`);
		process.exitCode = usage ? EXIT.usage : EXIT.wrong;
	}
}
