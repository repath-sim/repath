/**
 * What an agent can do. Each tool is one function from checked arguments to an
 * answer; how it travels is in server.ts.
 *
 * The descriptions are what a model reads to decide, so they are kept short and
 * hold what it cannot guess.
 */

import { z } from 'zod';
import { billOfMaterials } from '$lib/bom';
import { LONG_LINK, shareUrl } from '$lib/share';
import { describeType, resolveType, searchTypes } from '../core/catalog';
import { chipToProgram, keepSketch, program, programsIn } from '../core/program';
import { describe, editCircuit, readCircuit, refuseFarOver, writeCircuit, PART_LIMIT, type Check, type Circuit } from '../core/circuit';
import { refuse, Refusal, type Fault } from '../core/faults';
import { analysisOf, ANALYSES, BRIEF, Description, Patch } from '../core/language';
import { QuestionShape } from '../core/question';
import { compile, hasCompiler } from '../host/compiler';
import { runsAs } from '../core/simulate';
import { OPERABLE } from '$lib/schematic/model';
import { planTable, readTable, TableShape } from '../core/table';
import { canDraw, draw } from '../host/picture';
import { run, runEach } from '../host/runner';
import type { Workspace } from '../host/workspace';

/** The widest picture, in pixels. Beyond this a model is shown it smaller anyway. */
const WIDEST = 1600;
/** Where a link opens. */
export const SITE = new URL('https://repath-lake.vercel.app/');
/** Real seconds all the rows of a truth table may take. */
const TABLE_SECONDS = 60;

export interface Tool<In extends z.ZodType = z.ZodType, Out extends z.ZodType = z.ZodType> {
	name: string;
	title: string;
	description: string;
	input: In;
	output: Out;
	/** It changes nothing. */
	reads?: true;
	/** Called again with the same arguments, it changes nothing more. */
	repeats?: true;
	/** Fields given beside the arguments that belong inside one of them: where each goes. */
	inside?: Readonly<Record<string, string>>;
	run: (args: z.infer<In>, call: Call) => Promise<z.input<Out> | Shown<z.input<Out>>> | z.input<Out>;
}

/** The call a tool is answering. */
export interface Call {
	/** Set off when nobody waits for the answer any more. */
	signal: AbortSignal;
	/** Tell the client that the work goes on, where it asked to be told. */
	progress: (step: string) => void;
	/** It waits as long as it takes: a command line, which has nobody to ask again. */
	waits?: true;
}

/** An answer with a picture beside it. */
export class Shown<T = unknown> {
	constructor(
		readonly answer: T,
		readonly png: Buffer
	) {}
}

const tool = <In extends z.ZodType, Out extends z.ZodType>(definition: Tool<In, Out>) => definition as unknown as Tool;

const within = (argument: string, fields: readonly string[]) =>
	Object.fromEntries(fields.map((field) => [field, `${argument}.${field}`]));

const File = z.string();
const Revision = z.string().describe('From your last read or write');

const Checks = z.array(z.object({ level: z.enum(['error', 'warning', 'note']), message: z.string() }));

const Saved = z.object({ file: z.string(), revision: z.string(), checks: Checks });

const saved = (file: string, revision: string, circuit: Circuit, notes: Check[] = []) => ({
	file,
	revision,
	checks: [...circuit.checks, ...notes]
});

/** Said in words instead of a schema: what each run may or may not have, and names itself in the answer. */
const inWords = <T extends z.ZodType>(schema: T, description?: string) => schema.meta({ description, [BRIEF]: true });

const Level = z.union([z.number(), z.string()]);

const Reading = z.object({
	unit: z.string(),
	min: z.number().optional(),
	max: z.number().optional(),
	average: z.number().optional(),
	rms: z.number().optional(),
	peak_to_peak: z.number().optional(),
	frequency_hz: z.number().optional(),
	duty: z.number().optional(),
	rise_time_s: z.number().optional(),
	overshoot: z.number().optional(),
	final: Level.optional(),
	peak: inWords(z.object({ frequency_hz: z.number(), gain_db: z.number() }), 'ac: the greatest gain, and where').optional(),
	corners_hz: z.array(z.number()).optional().describe('Where the gain is 3 dB below its peak'),
	input_rms: z.number().optional(),
	parts: inWords(z.array(z.object({ part: z.string(), kind: z.string(), share: z.number() })), 'noise: what makes it, by part').optional(),
	steepest: inWords(
		z.object({ input: z.number(), slope: z.number() }),
		'dc: where it changes fastest, and how much for each unit of the source'
	).optional(),
	at: inWords(
		z.array(
			z.object({
				time_s: z.number().optional(),
				value: Level.optional(),
				input: z.number().optional(),
				frequency_hz: z.number().optional(),
				gain_db: z.number().optional(),
				phase_deg: z.number().optional(),
				density: z.number().optional(),
				input_density: z.number().optional()
			})
		),
		'The readings asked for with at'
	).optional()
});

/** What the person finds when a link opens, said with it so that they are not left looking at a still drawing. */
export function onOpening(circuit: Circuit): string {
	const kinds = [...new Set(circuit.parts.map((part) => part.kind))];
	const hands = [
		kinds.some((kind) => kind !== 'pushbutton' && OPERABLE.has(kind)) ? 'click a switch to flip it' : '',
		kinds.includes('pushbutton') ? 'press and hold a push-button to work it' : ''
	].filter(Boolean);
	const unbuilt = Object.entries(programsIn(circuit)).flatMap(([name, { bytes }]) => (bytes === 0 ? [name] : []));
	return [
		`It opens at ${SITE.host}, so it needs the internet, and nothing moves until Run is pressed.`,
		unbuilt.length > 0 ? `The sketch is not compiled: before Run, click ${unbuilt.join(', ')} and press Compile.` : '',
		hands.length > 0 && analysisOf(circuit.settings.analysis) === 'transient' ? `While it runs, ${hands.join(', and ')}.` : ''
	].filter(Boolean).join(' ');
}

/** The tools of this install: without a canvas there is none that looks, and without the compiler no sketch. */
export const toolsOf = (files: Workspace): Tool[] => all(files, hasCompiler()).filter((t) => t.name !== 'render_circuit' || canDraw());

/** A file as a tool takes it: one far over the part limit is told so at once. */
const taken = async (files: Workspace, name: string) => {
	const stored = await files.read(name);
	refuseFarOver(stored.text);
	return stored;
};

const all = (files: Workspace, compiles: boolean): Tool[] => [
	tool({
		name: 'search_parts',
		title: 'Search parts',
		description: 'Find part types by name or use, e.g. "op amp", "uno". describe_parts then gives the pins.',
		input: z.strictObject({
			query: z.string().max(200).optional().describe('Leave out to list every type'),
			limit: z.number().int().min(1).max(200).default(10),
			offset: z.number().int().min(0).default(0)
		}),
		output: z.object({
			parts: z.array(z.object({ type: z.string(), name: z.string(), description: z.string() })),
			total: z.number(),
			note: z.string().optional()
		}),
		reads: true,
		run: ({ query, limit, offset }) => {
			const { loose, ...found } = searchTypes(query ?? '', limit, offset);
			if (found.total === 0) {
				return { ...found, note: 'No part fits. Search for one kind of part, or leave out query to list every type.' };
			}
			const next = offset + found.parts.length;
			const notes = [
				...(loose ? ['No part has all of those words. These have some of them.'] : []),
				...(next < found.total ? [`${found.total - next} more. For them, set offset to ${next}.`] : [])
			];
			return { ...found, ...(notes.length > 0 ? { note: notes.join(' ') } : {}) };
		}
	}),

	tool({
		name: 'describe_parts',
		title: 'Describe parts',
		description:
			'Pins and parameters of part types, with units, defaults, choices, ranges and breadboard legs. Ask for all at once.',
		input: z.strictObject({
			types: z.array(z.string().max(100)).min(1).max(20).describe('Types from search_parts. Example: ["resistor", "ic:ArduinoUno"]')
		}),
		output: z.object({
			parts: z.array(
				z.object({
					type: z.string(),
					name: z.string(),
					description: z.string(),
					name_prefix: z.string().describe('R, for R1'),
					pins: z.array(
						z.object({
							name: z.string(),
							signal: z.string(),
							same_as: z.array(z.string()).optional().describe('One conductor with this pin'),
							ground: z.boolean().optional().describe('0 V already')
						})
					),
					params: inWords(
						z.array(
							z.object({
								name: z.string(),
								label: z.string(),
								unit: z.string().optional(),
								default: Level,
								choices: z.array(z.string()).optional(),
								min: z.number().optional(),
								max: z.number().optional(),
								only_when: z.string().optional(),
								description: z.string().optional(),
								advanced: z.boolean().optional()
							})
						),
						'Each with default, and choices or a range'
					),
					breadboard: z.string(),
					sketch_libraries: z.array(z.string()).optional(),
					caveat: z.string().optional().describe('What the model leaves out')
				})
			)
		}),
		reads: true,
		run: ({ types }) => {
			const faults: Fault[] = [];
			const kinds = types.map((type, i) => resolveType(type, `types.${i}`, faults));
			if (faults.length > 0) throw new Refusal(faults);
			return { parts: kinds.map((kind) => describeType(kind!)) };
		}
	}),

	tool({
		name: 'list_circuits',
		title: 'List circuits',
		description: 'The circuit files in the folder.',
		input: z.strictObject({}),
		output: z.object({
			files: z.array(z.object({ file: z.string(), bytes: z.number() })),
			more: z.boolean()
		}),
		reads: true,
		run: () => files.list()
	}),

	tool({
		name: 'write_circuit',
		title: 'Write a circuit',
		description: `Create a circuit file from named parts and what each pin is on. repath draws it. No coordinates.
A pin is on a net name ("out") or on another pin ("U1.D13"). GND is 0 V; every circuit needs it.
Example: {"parts": {"V1": {"type": "vsource", "params": {"value": "9 V"}, "pins": {"plus": "vcc", "minus": "GND"}}, "R1": {"type": "resistor", "params": {"resistance": "4k7"}, "pins": {"a": "vcc", "b": "GND"}}}}
For a breadboard, add "view": "breadboard". repath picks holes and jumpers, or takes yours. 0 V is the Arduino's GND or a battery's minus.
At most ${PART_LIMIT} parts. If anything is wrong, nothing is written and all faults are listed. Read the answer's checks.`,
		inside: { ...within('circuit', ['view', 'parts', 'jumpers', 'probes', 'run']), changes: 'circuit' },
		input: z.strictObject({
			file: File.describe('Example: "filter.repath"'),
			circuit: Description,
			revision: Revision.optional().describe('Only to replace a file: its current revision')
		}),
		output: Saved,
		run: async ({ file, circuit, revision }) => {
			const { text, notes } = writeCircuit(circuit);
			const stored = await files.write(file, revision, () => text);
			return saved(file, stored.revision, readCircuit(text), notes);
		}
	}),

	tool({
		name: 'edit_circuit',
		title: 'Edit a circuit',
		description: `Change part of a circuit. Give what changes as changes, in the shape of write_circuit's circuit. null removes.
Example of changes: {"parts": {"R1": {"params": {"resistance": "2k2"}}, "C2": null}}
All of it is applied, or none. A new value moves nothing. New wiring draws the schematic again. On a breadboard it moves only what it must.`,
		inside: { ...within('changes', ['parts', 'jumpers', 'probes', 'run']), circuit: 'changes' },
		input: z.strictObject({
			file: File,
			revision: Revision,
			changes: Patch,
			redraw: z.boolean().default(false).describe('Allow new wiring to replace a drawing that a person laid out')
		}),
		output: Saved,
		run: async ({ file, revision, changes, redraw }) => {
			let notes: Check[] = [];
			const stored = await files.write(file, revision, (before) => {
				refuseFarOver(before!);
				const written = editCircuit(readCircuit(before!), changes, { redraw });
				notes = written.notes;
				return written.text;
			});
			return saved(file, stored.revision, readCircuit(stored.text), notes);
		}
	}),

	tool({
		name: 'read_circuit',
		title: 'Read a circuit',
		description: 'A circuit file as the description that would make it, with its checks and its revision.',
		input: z.strictObject({
			file: File,
			sketches: z.boolean().default(false),
			bom: z.boolean().default(false).describe('Also its bill of materials')
		}),
		output: Saved.extend({
			programs: inWords(
				z.record(z.string(), z.object({ bytes: z.number(), sketch: z.string().optional() })),
				'Of each microcontroller'
			).optional(),
			circuit: z.looseObject({}).describe('As write_circuit takes it. An unnamed net is called by one of its pins'),
			bom: z.array(z.looseObject({})).optional()
		}),
		reads: true,
		run: async ({ file, sketches, bom }) => {
			const { text, revision } = await taken(files, file);
			const circuit = readCircuit(text);
			const programs = Object.entries(programsIn(circuit)).map(
				([name, { bytes, sketch }]) => [name, { bytes, ...(sketches && sketch ? { sketch } : {}) }] as const
			);
			return {
				...saved(file, revision, circuit),
				...(programs.length > 0 ? { programs: Object.fromEntries(programs) } : {}),
				circuit: describe(circuit),
				...(bom
					? {
							bom: billOfMaterials(circuit.opened.schematic, circuit.opened.breadboard).map(
								({ value, names, ...row }) => ({ ...row, value: value.join(', '), names: names.join(' ') })
							)
						}
					: {})
			};
		}
	}),

	tool({
		name: 'program_chip',
		title: 'Program an Arduino',
		description: compiles
			? `Put a program in an Arduino Uno, Nano or Mega, or an AVR chip: a sketch, compiled here, or a HEX file.
describe_parts of the chip lists the libraries. The first sketch can take a minute; on still_compiling, call again. If it does not compile, nothing is written and the fault says why.`
			: `Put a program in an Arduino Uno, Nano or Mega, or an AVR chip: a HEX file, or a sketch.
This install has no Arduino compiler: a sketch is kept in the file as text, and runs only once the person compiles it in the app. The guide says how to test without one.`,
		input: z.strictObject({
			file: File,
			revision: Revision,
			part: z.string().max(100).optional().describe('Only if there is more than one. Example: "U1"'),
			sketch: z.string().max(200_000).optional().describe(compiles ? 'Arduino C++, with setup() and loop()' : 'Arduino C++, kept as text'),
			hex: z.string().max(750_000).optional().describe(compiles ? 'Intel HEX. Give this or sketch' : 'Intel HEX')
		}),
		output: Saved.extend({
			part: z.string(),
			bytes: z.number().describe('Flash used'),
			compiler: z.string().optional().describe('Its warnings'),
			note: z.string().optional()
		}),
		repeats: true,
		run: async ({ file, revision, part, sketch, hex }, { signal, progress, waits }) => {
			if ((sketch === undefined) === (hex === undefined)) {
				refuse({ code: 'one_of', at: 'sketch', message: 'Give a sketch or a hex, and not both.' });
			}
			const before = await taken(files, file);
			const chip = chipToProgram(readCircuit(before.text), part);
			// The write below refuses a stale revision. No need to compile for that.
			const stale = before.revision !== revision;
			const kept = sketch !== undefined && !compiles;
			const compiled = sketch === undefined || kept || stale ? null : await compile(sketch, chip, signal, progress, waits);
			let bytes = 0;
			const stored = await files.write(file, revision, (text) => {
				const circuit = readCircuit(text!);
				if (kept) return keepSketch(circuit, chip.name, sketch);
				const made = program(circuit, chip.name, { hex: compiled?.hex ?? hex ?? '', sketch });
				bytes = made.bytes;
				return made.text;
			});
			return {
				...saved(file, stored.revision, readCircuit(stored.text)),
				part: chip.name,
				bytes,
				...(compiled?.log.trim() ? { compiler: compiled.log.trim() } : {}),
				...(kept ? { note: `Not compiled, so not run or tested. To compile it, the person opens the circuit in the app, clicks ${chip.name}, then Compile, then Run.` } : {})
			};
		}
	}),

	tool({
		name: 'simulate',
		title: 'Simulate and measure',
		description: `Run a circuit and measure it. The answer has numbers, not samples.
transient: least, greatest, average, RMS, frequency and duty of each signal, LED currents, what programs printed, and parts that burned out. Example of actions: [{"at": "0.1 s", "part": "S1", "to": "pressed", "for": "50 ms"}]
ac: gain in dB and phase of each signal, its peak and -3 dB corners. A voltage source needs "ac": 1.
noise: RMS noise of voltages from ac_start to ac_stop. Limits: rms, density.
dc: walks a source from dc_start to dc_stop, and reads where each signal settles.
Example of limits: [{"signal": "V(out)", "min": "3.2 V", "max": "3.4 V"}]`,
		input: z.strictObject({
			file: File,
			...QuestionShape,
			timeout_s: z
				.number()
				.min(1)
				.max(120)
				.default(20)
				.describe('Real time; then it stops with what it has')
		}),
		output: z.object({
			file: z.string(),
			revision: z.string(),
			analysis: z.enum(ANALYSES),
			note: z.string().optional(),
			simulated_s: z.number().optional(),
			partial: inWords(
				z.object({ wanted_s: z.number(), reason: z.string() }),
				'Why it stopped early; the numbers are up to there'
			).optional(),
			measured_from_s: z.number().optional(),
			from_hz: z.number().optional(),
			to_hz: z.number().optional(),
			input: z.string().optional(),
			dc_source: z.string().optional(),
			input_unit: z.string().optional(),
			from: z.number().optional(),
			to: z.number().optional(),
			curves: inWords(
				z.array(z.object({ step: z.number(), unit: z.string(), at: z.array(z.object({ v: z.number(), i: z.number() })) })),
				'A curve tracer: for each step into B, the current into C at voltages C to E'
			).optional(),
			hfe: z.number().optional(),
			hfe_at: z.object({ v: z.number(), i: z.number() }).optional(),
			signals: inWords(
				z.record(z.string(), Reading),
				'Of each signal: unit, min, max, average, rms, frequency_hz, duty, at; ac: peak, corners_hz'
			),
			limits: inWords(
				z.object({
					passed: z.boolean(),
					results: z.array(
							z.object({
								signal: z.string(),
								measure: z.string().optional(),
								at: z.number().optional(),
								value: Level.optional(),
								passed: z.boolean(),
								reason: z.string().optional(),
								worst_case: z
									.object({
										min: z.number(),
										max: z.number(),
										parts: z.array(
											z.object({
												part: z.string(),
												share: z.number(),
												at_min: z.number(),
												at_max: z.number(),
												set: z.number().optional(),
												not_one_way: z.boolean().optional()
											})
										)
									})
									.optional()
							})
						)
				}),
				'passed: all kept and the run ended'
			).optional(),
			leds: inWords(
				z.record(
					z.string(),
					z.object({
						max_a: z.number(),
						average_a: z.number(),
						on_fraction: z.number(),
						frequency_hz: z.number().optional()
					})
				),
				'Of each LED: max_a, average_a, on_fraction, frequency_hz if it blinks'
			).optional(),
			chips: inWords(
				z.record(
					z.string(),
					z.object({
						serial: z.string().optional(),
						other_serial: z.record(z.string(), z.string()).optional(),
						serial_bytes: z.number().optional(),
						notices: z.array(z.string()).optional(),
						stopped: z.object({ reason: z.string(), time_s: z.number() }).optional()
					})
				),
				'Of each chip: serial is the end of output; notices, what is not simulated'
			).optional(),
			transfers: inWords(z.record(z.string(), z.array(z.string())), 'Of each bus master: → sent, ← got').optional(),
			decoded: inWords(
				z.array(
					z.object({
						protocol: z.string(),
						lines: z.record(z.string(), z.string()),
						baud: z.number().optional(),
						errors: z.number(),
						transfers: z.array(z.object({ time_s: z.number(), text: z.string() })),
						of: z.number().optional()
					})
				),
				'Of each bus'
			).optional(),
			burned_out: inWords(
				z.array(z.object({ part: z.string(), time_s: z.number(), peak_a: z.number(), rated_a: z.number() }))
			).optional(),
			beyond_supplies: inWords(
				z.array(z.object({ part: z.string(), pin: z.string(), volts: z.number() })),
				'Legs past a supply'
			).optional(),
			missed_steps: inWords(
				z.array(z.object({ part: z.string(), steps_per_s: z.number(), starts_at: z.number(), turns_at: z.number() })),
				'Motors stepped too fast'
			).optional()
		}),
		reads: true,
		run: async ({ file, timeout_s, ...asked }, { signal }) => {
			const { text, revision } = await taken(files, file);
			return { file, revision, ...(await run(text, asked, timeout_s, signal)) };
		}
	}),

	tool({
		name: 'truth_table',
		title: 'Truth table',
		description: 'Outputs for every combination of the inputs, as 0 or 1, or volts where they are neither. For logic without memory.',
		input: z.strictObject({ file: File, ...TableShape }),
		output: z.object({
			file: z.string(),
			revision: z.string(),
			columns: z.array(z.string()),
			rows: inWords(z.array(z.array(Level)), 'In the order of columns')
		}),
		reads: true,
		run: async ({ file, ...table }, { signal }) => {
			const { text, revision } = await taken(files, file);
			const circuit = readCircuit(text);
			const answers = await runEach(text, planTable(circuit, table), TABLE_SECONDS, signal);
			// Half a row is not a row.
			const cut = answers.find((answer) => answer.analysis === 'transient' && answer.partial);
			if (cut) refuse({ code: 'timed_out', message: `The rows did not all run in ${TABLE_SECONDS} s. Give a shorter settle, or fewer inputs.` });
			return { file, revision, ...readTable(circuit, table, answers) };
		}
	}),

	tool({
		name: 'render_circuit',
		title: 'Look at a circuit',
		description: 'The circuit as the app draws it, schematic or breadboard. Marks on a breadboard are warnings.',
		input: z.strictObject({
			file: File,
			width: z.number().int().min(200).max(WIDEST).default(1000).describe('More for a large circuit')
		}),
		output: z.object({ file: z.string(), revision: z.string(), width: z.number(), height: z.number() }),
		reads: true,
		run: async ({ file, width: most }) => {
			const { text, revision } = await taken(files, file);
			const { png, width, height } = await draw(readCircuit(text), { width: most, height: most });
			return new Shown({ file, revision, width, height }, png);
		}
	}),

	tool({
		name: 'share_link',
		title: 'Make a share link',
		description:
			'A link that opens the circuit in repath. It holds the circuit: nothing is uploaded. It is long: pass it whole.',
		input: z.strictObject({
			file: File,
			allow_long: z.boolean().default(false).describe(`Return the link even above ${LONG_LINK} characters`)
		}),
		output: z.object({
			file: z.string(),
			revision: z.string(),
			url: z.string(),
			characters: z.number(),
			runs: z.string(),
			note: z.string().describe('What the person finds: tell them')
		}),
		reads: true,
		run: async ({ file, allow_long }) => {
			const { text, revision } = await taken(files, file);
			const circuit = readCircuit(text);
			const url = await shareUrl(circuit.document, SITE);
			if (url.length > LONG_LINK && !allow_long) {
				refuse({
					code: 'too_long',
					message: `The link is ${url.length} characters, and some apps cut links longer than ${LONG_LINK}. Give the person the file ${file} instead, or set allow_long.`
				});
			}
			return { file, revision, url, characters: url.length, runs: runsAs(circuit), note: onOpening(circuit) };
		}
	})
];
