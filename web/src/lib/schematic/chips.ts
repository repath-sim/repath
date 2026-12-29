/**
 * Integrated circuits, as the parts they are rather than as the gates inside.
 *
 * Nobody builds with a loose NAND. They build with a 7400: four of them in a
 * fourteen-pin package, two of those pins the supply, and a pinout that has to
 * be respected because the plastic does not care what would have been
 * convenient. A catalogue of chips is the difference between a simulator of
 * logic and one somebody can lay out a breadboard from.
 *
 * Nothing here reaches the engine as a new kind of device. A chip is an instance
 * that emits several primitives, the way the seven-segment digit emits eight
 * diodes: a 7400 is four `gate` devices with `kind: 'nand'`, sharing an instance
 * and named for the gate each one is.
 *
 * # Reading a row
 *
 * `layout` is the package, pin 1 first, and it is the part that has to be right:
 * it is what somebody reads off the drawing while counting legs on a real chip.
 * `blocks` is what is inside, written against those same pin names.
 *
 * A pin name a block uses that is not in `layout` is internal — a wire between
 * two blocks that never reaches a leg. Those get a net per instance, so two of
 * the same chip on one drawing do not share the inside of their gates.
 */

import { ANALOG_CHIPS } from './chips-analog';
import { MEMORY_CHIPS } from './chips-memory';
import { MCU_CHIPS } from './chips-mcu';
import { BOARDS } from './boards';
import { described } from './chip-list';
import { analogTerminals, type AnalogBlock, type ChipBlock, type ChipDef, type ChipTable } from './chip-kinds';

export * from './chip-kinds';

/**
 * A row of identical two-input gates, which is most of what a logic family is.
 *
 * The 7400 and the 4011 are the same four NANDs in the same fourteen legs and
 * only the number on the lid differs. Writing that out twice invites the second
 * one to drift from the first.
 */
const QUAD_2: readonly string[] = [
	'1A',
	'1B',
	'1Y',
	'2A',
	'2B',
	'2Y',
	'GND',
	'3Y',
	'3A',
	'3B',
	'4Y',
	'4A',
	'4B',
	'VCC'
];

/**
 * The 4000 family's own quad pinout, which is not the 74xx one.
 *
 * The two outputs of each side sit together in the middle of it — 3 and 4, 10
 * and 11 — with the inputs out towards the corners. On a 7400 each output
 * follows its own inputs instead. The supply is on the same corners as VCC and
 * GND, and everything in between moved.
 */
const CMOS_QUAD: readonly string[] = [
	'1A',
	'1B',
	'1Y',
	'2Y',
	'2A',
	'2B',
	'VSS',
	'3A',
	'3B',
	'3Y',
	'4Y',
	'4A',
	'4B',
	'VDD'
];

function cmosTriple3(kind: ChipBlock['kind']) {
	// Gate 1 is spread across the package: 1, 2 and 8 into 9. The other two are
	// contiguous, which is what makes the first one easy to miswire.
	return {
		layout: ['1A', '1B', '2A', '2B', '2C', '2Y', 'VSS', '1C', '1Y', '3Y', '3A', '3B', '3C', 'VDD'],
		blocks: [1, 2, 3].map((n) => ({
			kind,
			inputs: [`${n}A`, `${n}B`, `${n}C`],
			output: `${n}Y`
		}))
	};
}

function quad2(kind: ChipBlock['kind'], layout: readonly string[] = QUAD_2) {
	return {
		layout,
		blocks: [1, 2, 3, 4].map((n) => ({ kind, inputs: [`${n}A`, `${n}B`], output: `${n}Y` }))
	};
}

function triple3(kind: ChipBlock['kind']) {
	return {
		layout: ['1A', '1B', '2A', '2B', '2C', '2Y', 'GND', '3Y', '3A', '3B', '3C', '1Y', '1C', 'VCC'],
		blocks: [1, 2, 3].map((n) => ({
			kind,
			inputs: [`${n}A`, `${n}B`, `${n}C`],
			output: `${n}Y`
		}))
	};
}

function dual4(kind: ChipBlock['kind']) {
	return {
		layout: ['1A', '1B', 'NC1', '1C', '1D', '1Y', 'GND', '2Y', '2A', '2B', 'NC2', '2C', '2D', 'VCC'],
		blocks: [1, 2].map((n) => ({
			kind,
			inputs: [`${n}A`, `${n}B`, `${n}C`, `${n}D`],
			output: `${n}Y`
		}))
	};
}

function hexInverter() {
	return {
		layout: ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC'],
		blocks: [1, 2, 3, 4, 5, 6].map((n) => ({
			kind: 'not' as const,
			inputs: [`${n}A`],
			output: `${n}Y`
		}))
	};
}

/**
 * A JK flip-flop, built out of a D one.
 *
 * There is no JK primitive and there does not need to be: `D = J·Q̄ + K̄·Q` is a
 * JK, and the identity is worth having in the drawing rather than in the engine
 * because it is the thing being taught. Hold both inputs high and it reduces to
 * `D = Q̄`, which is the toggle every divide-by-two is built on.
 *
 * The four gates and the flip-flop talk over nets that never reach a leg, so
 * they are named against the flip-flop's number and get one net per instance.
 */
function jk(
	n: number,
	async: { preset?: string; reset?: string },
	clock = `${n}CLK`
): ChipBlock[] {
	return [
		{ kind: 'not', inputs: [`${n}K`], output: `${n}kn` },
		{ kind: 'and', inputs: [`${n}J`, `${n}QN`], output: `${n}set_t` },
		{ kind: 'and', inputs: [`${n}kn`, `${n}Q`], output: `${n}hold_t` },
		{ kind: 'or', inputs: [`${n}set_t`, `${n}hold_t`], output: `${n}d` },
		{
			kind: 'dff',
			clock,
			data: `${n}d`,
			reset: async.reset,
			preset: async.preset,
			q: `${n}Q`,
			qn: `${n}QN`
		}
	];
}

/**
 * A D latch that is transparent while `enable` is high, out of four NANDs.
 *
 * The engine has an edge-triggered flip-flop and no latch, and a latch is not a
 * flip-flop with the clock held: it follows its input the whole time it is open.
 * Four cross-coupled NANDs are what the silicon does anyway.
 */
function latch(tag: string, data: string, enable: string, q: string): ChipBlock[] {
	return [
		{ kind: 'nand', inputs: [data, enable], output: `${tag}n1` },
		{ kind: 'nand', inputs: [`${tag}n1`, enable], output: `${tag}n2` },
		{ kind: 'nand', inputs: [`${tag}n1`, `${tag}qn`], output: q },
		{ kind: 'nand', inputs: [`${tag}n2`, q], output: `${tag}qn` }
	];
}

const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;

/**
 * The seven equations that turn four bits into a digit.
 *
 * Written as the codes that leave each bar dark, which is how the silicon has
 * them: that settles the six codes that are not digits too, and gives the 6 with
 * no top bar and the 9 with no bottom one that both parts show.
 */
function bcd7seg(a: string, bIn: string, c: string, d: string): ChipBlock[] {
	const an = 'seg_an';
	const bn = 'seg_bn';
	const cn = 'seg_cn';
	const dn = 'seg_dn';
	return [
		{ kind: 'not', inputs: [a], output: an },
		{ kind: 'not', inputs: [bIn], output: bn },
		{ kind: 'not', inputs: [c], output: cn },
		{ kind: 'not', inputs: [d], output: dn },
		{ kind: 'and', inputs: [bIn, d], output: 'p_db' },
		{ kind: 'and', inputs: [a, bIn, c], output: 'p_cba' },

		// a is dark for D'·C'·B'·A + C·A' + D·B
		{ kind: 'and', inputs: [a, bn, cn, dn], output: 'p_one' },
		{ kind: 'and', inputs: [an, c], output: 'p_can' },
		{ kind: 'nor', inputs: ['p_one', 'p_can', 'p_db'], output: 'sa' },

		// b for C·B'·A + C·B·A' + D·B
		{ kind: 'and', inputs: [a, bn, c], output: 'p_cbna' },
		{ kind: 'and', inputs: [an, bIn, c], output: 'p_cban' },
		{ kind: 'nor', inputs: ['p_cbna', 'p_cban', 'p_db'], output: 'sb' },

		// c for C'·B·A' + D·C
		{ kind: 'and', inputs: [an, bIn, cn], output: 'p_cnban' },
		{ kind: 'and', inputs: [c, d], output: 'p_dc' },
		{ kind: 'nor', inputs: ['p_cnban', 'p_dc'], output: 'sc' },

		// d for C'·B'·A + C·B'·A' + C·B·A
		{ kind: 'and', inputs: [a, bn, cn], output: 'p_cnbna' },
		{ kind: 'and', inputs: [an, bn, c], output: 'p_cbnan' },
		{ kind: 'nor', inputs: ['p_cnbna', 'p_cbnan', 'p_cba'], output: 'sd' },

		// e for A + C·B'
		{ kind: 'and', inputs: [bn, c], output: 'p_cbn' },
		{ kind: 'nor', inputs: [a, 'p_cbn'], output: 'se' },

		// f for B·A + C'·B + D'·C'·A
		{ kind: 'and', inputs: [a, bIn], output: 'p_ba' },
		{ kind: 'and', inputs: [bIn, cn], output: 'p_cnb' },
		{ kind: 'and', inputs: [a, cn, dn], output: 'p_dncna' },
		{ kind: 'nor', inputs: ['p_ba', 'p_cnb', 'p_dncna'], output: 'sf' },

		// g for D'·C'·B' + C·B·A
		{ kind: 'and', inputs: [bn, cn, dn], output: 'p_dncnbn' },
		{ kind: 'nor', inputs: ['p_dncnbn', 'p_cba'], output: 'sg' }
	];
}

/**
 * One stage of a synchronous binary counter with parallel load.
 *
 * Synchronous means every flip-flop is on the same clock and the decision is in
 * front of it rather than in the clock line — which is the whole reason to reach
 * for one of these over a ripple counter: all four bits change together, so
 * there is no instant where the count reads as a number it never passed through.
 *
 * `toggle` is the term that says this bit's turn has come: for the lowest bit
 * that is just "counting", and for each one above it every bit below has to be
 * high as well.
 */
function counterBit(
	bit: string,
	load: string,
	loadn: string,
	toggle: string,
	clear: { async: string } | { sync: string }
): ChipBlock[] {
	const q = `Q${bit}`;
	const next = 'sync' in clear ? `${bit}next` : `${bit}d`;
	return [
		{ kind: 'not', inputs: [q], output: `${bit}qn` },
		{ kind: 'not', inputs: [toggle], output: `${bit}hold` },
		// Loading beats counting, which is what makes it a load rather than a hint.
		{ kind: 'and', inputs: [load, bit], output: `${bit}from_pin` },
		{ kind: 'and', inputs: [loadn, toggle, `${bit}qn`], output: `${bit}flip` },
		{ kind: 'and', inputs: [loadn, `${bit}hold`, q], output: `${bit}stay` },
		{ kind: 'or', inputs: [`${bit}from_pin`, `${bit}flip`, `${bit}stay`], output: next },
		// A synchronous clear is one more condition in front of the flip-flop, and
		// the one that beats all the others: it waits for the edge like everything
		// else does, which is the difference between a 74163 and a 74161.
		...('sync' in clear
			? [{ kind: 'and' as const, inputs: [clear.sync, next], output: `${bit}d` }]
			: []),
		{
			kind: 'dff',
			clock: 'CLK',
			data: `${bit}d`,
			reset: 'async' in clear ? clear.async : undefined,
			q,
			qn: `${bit}qn_out`
		}
	];
}

/**
 * A JK flip-flop that acts on the falling edge of its clock.
 *
 * The 7473, 74107 and 74112 all do, and the engine's flip-flop takes the rising
 * one, so the clock arrives through an inverter — the same move the 7490 makes.
 * Preset and clear are active low wherever they exist on these parts.
 */
function fallingJk(n: number, pins: { preset?: string; clear?: string }): ChipBlock[] {
	const blocks: ChipBlock[] = [{ kind: 'not', inputs: [`${n}CLK`], output: `${n}clk_fall` }];
	if (pins.preset) blocks.push({ kind: 'not', inputs: [pins.preset], output: `${n}pre_i` });
	if (pins.clear) blocks.push({ kind: 'not', inputs: [pins.clear], output: `${n}clr_i` });
	return [
		...blocks,
		...jk(
			n,
			{
				preset: pins.preset && `${n}pre_i`,
				reset: pins.clear && `${n}clr_i`
			},
			`${n}clk_fall`
		)
	];
}

/**
 * A chain of D flip-flops, each taking the one before it: a shift register.
 *
 * `names` are the stages in the order data travels. Each stage's output is the
 * name it is given, and its complement is that name with `n` on the end, which
 * is internal unless the package happens to bring it out.
 */
function shiftChain(
	names: readonly string[],
	input: string,
	clock: string,
	async: (stage: string, index: number) => { reset?: string; preset?: string } = () => ({})
): ChipBlock[] {
	return names.map((stage, i) => ({
		kind: 'dff' as const,
		clock,
		data: i === 0 ? input : names[i - 1],
		...async(stage, i),
		q: stage,
		qn: `${stage}n`
	}));
}

/**
 * Loads a flip-flop from a pin without waiting for a clock.
 *
 * The 74165 and 74193 take their parallel data asynchronously: while the load
 * pin is held, each stage is forced to what its data pin says. On a flip-flop
 * that is a preset when the pin is high and a clear when it is low, so each
 * stage gets both, gated by the load.
 */
function asyncLoad(tag: string, load: string, data: string, clear?: string): ChipBlock[] {
	return [
		{ kind: 'not', inputs: [data], output: `${tag}_datan` },
		clear
			? { kind: 'and', inputs: [load, data, `${clear}n`], output: `${tag}_pre` }
			: { kind: 'and', inputs: [load, data], output: `${tag}_pre` },
		...(clear
			? [
					{ kind: 'and' as const, inputs: [load, `${tag}_datan`], output: `${tag}_load0` },
					// Clear beats load, as it does on the part.
					{ kind: 'or' as const, inputs: [clear, `${tag}_load0`], output: `${tag}_rst` }
				]
			: [{ kind: 'and' as const, inputs: [load, `${tag}_datan`], output: `${tag}_rst` }])
	];
}

/**
 * Six buffers that only pull down: the 7406 inverts and the 7407 does not. A
 * high is the output let go, so that a resistor takes the line wherever it
 * goes, past the chip's own supply too.
 */
function openCollector(inverting: boolean, delay: number): Pick<ChipDef, 'layout' | 'blocks' | 'caveat'> {
	return {
		layout: ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VCC'],
		// Low is the only level it ever drives: what it passes is its input, or
		// that turned over, and it passes it only while that is low.
		blocks: [1, 2, 3, 4, 5, 6].flatMap((n): ChipBlock[] => [
			{ kind: 'not', inputs: [`${n}A`], output: `${n}an` },
			{
				kind: 'tristate',
				inputs: [inverting ? `${n}an` : `${n}A`],
				enable: inverting ? `${n}A` : `${n}an`,
				output: `${n}Y`,
				delay
			}
		]),
		caveat: 'A low has the output resistance of the logic family: a real part sinks up to 40 mA.'
	};
}

/** The 4072 and 4082: the 4012's legs. */
function cmosDual4(kind: ChipBlock['kind']): Pick<ChipDef, 'layout' | 'blocks'> {
	return {
		layout: ['1Y', '1A', '1B', '1C', '1D', 'NC1', 'VSS', 'NC2', '2A', '2B', '2C', '2D', '2Y', 'VDD'],
		blocks: [1, 2].map((n) => ({
			kind,
			inputs: [`${n}A`, `${n}B`, `${n}C`, `${n}D`],
			output: `${n}Y`
		}))
	};
}

/**
 * A ripple counter that steps as CLK falls, each stage on the fall of the one
 * before: Q1 upwards, the first as slow as the sheet's input to Q1 and the
 * rest as slow as its stage to stage.
 */
function ripple(stages: number, first: number, next: number): ChipBlock[] {
	return [
		{ kind: 'not', inputs: ['CLK'], output: 'clk_fall' },
		...Array.from({ length: stages }, (_, i): ChipBlock => {
			const n = i + 1;
			return {
				kind: 'dff',
				clock: n === 1 ? 'clk_fall' : `Q${n - 1}n`,
				data: `Q${n}n`,
				reset: 'RST',
				q: `Q${n}`,
				qn: `Q${n}n`,
				delay: n === 1 ? first : next
			};
		})
	];
}

/**
 * The inside of the 4029, 4510 and 4516: four bits that count up or down on the
 * edge while CI is low, take their jam pins while PE is high, and take CO low
 * at the end they are counting towards. `base` is where the count turns round:
 * ten, sixteen, or what the BD pin says.
 */
function upDown(
	base: 'decade' | 'binary' | 'BD',
	jam: 'J' | 'P',
	delay: { q: number; carry: number },
	reset?: string
): ChipBlock[] {
	const either = base === 'BD' ? ['BD'] : [];
	const and = (output: string, ...inputs: string[]): ChipBlock => ({ kind: 'and', inputs, output });
	const or = (output: string, ...inputs: string[]): ChipBlock => ({ kind: 'or', inputs, output });
	// What turns each bit, going up and going down, and the last number.
	const ends: ChipBlock[] =
		base === 'binary'
			? [
					and('up_2', 'Q1', 'Q1'),
					and('up_3', 'Q1', 'Q2'),
					and('up_4', 'Q1', 'Q2', 'Q3'),
					and('down_2', 'Q1n', 'Q1n'),
					and('down_3', 'Q1n', 'Q2n'),
					and('top', 'Q1', 'Q2', 'Q3', 'Q4')
				]
			: [
					// Going up the second bit skips nine, and the fourth turns at seven
					// and at nine. Going down, nothing but A and D turns at zero.
					...(base === 'BD'
						? [or('below_nine', 'BD', 'Q4n'), and('up_2', 'Q1', 'below_nine')]
						: [and('up_2', 'Q1', 'Q4n')]),
					and('up_3', 'Q1', 'Q2'),
					and('seven', 'Q1', 'Q2', 'Q3'),
					...(base === 'BD' ? [{ kind: 'not' as const, inputs: ['BD'], output: 'dec' }] : []),
					and('ninth', 'Q1', 'Q4', ...(base === 'BD' ? ['dec'] : [])),
					or('up_4', 'seven', 'ninth'),
					or('above', ...either, 'Q2', 'Q3', 'Q4'),
					and('down_2', 'Q1n', 'above'),
					or('higher', ...either, 'Q3', 'Q4'),
					and('down_3', 'Q1n', 'Q2n', 'higher'),
					...(base === 'BD'
						? [and('fifteen', 'BD', 'Q1', 'Q2', 'Q3'), and('full', 'fifteen', 'Q4'), or('top', 'ninth', 'full')]
						: [and('top', 'Q1', 'Q4')])
				];
	return [
		{ kind: 'not', inputs: ['CI'], output: 'count' },
		{ kind: 'not', inputs: ['UD'], output: 'UDn' },
		...(reset ? [{ kind: 'not' as const, inputs: [reset], output: `${reset}n` }] : []),
		...ends,
		and('down_4', 'Q1n', 'Q2n', 'Q3n'),
		{ kind: 'xor', inputs: ['Q1', 'count'], output: 'next_1' },
		...[2, 3, 4].flatMap((n): ChipBlock[] => [
			and(`rise_${n}`, 'UD', `up_${n}`),
			and(`fall_${n}`, 'UDn', `down_${n}`),
			or(`end_${n}`, `rise_${n}`, `fall_${n}`),
			and(`turn_${n}`, 'count', `end_${n}`),
			{ kind: 'xor', inputs: [`Q${n}`, `turn_${n}`], output: `next_${n}` }
		]),
		...[1, 2, 3, 4].flatMap((n): ChipBlock[] => [
			...asyncLoad(`ld${n}`, 'PE', `${jam}${n}`, reset),
			{
				kind: 'dff',
				clock: 'CLK',
				data: `next_${n}`,
				reset: `ld${n}_rst`,
				preset: `ld${n}_pre`,
				q: `Q${n}`,
				qn: `Q${n}n`,
				delay: delay.q
			}
		]),
		and('zero', 'Q1n', 'Q2n', 'Q3n', 'Q4n'),
		and('at_top', 'UD', 'top'),
		and('at_zero', 'UDn', 'zero'),
		or('ended', 'at_top', 'at_zero'),
		{ kind: 'nand', inputs: ['count', 'ended'], output: 'CO', delay: delay.carry }
	];
}

/** A half of a 4518 or a 4520: up on CLK while EN is high, or on EN falling while CLK is low. */
function cmosCounterHalf(n: number, decade: boolean): ChipBlock[] {
	const [q1, q2, q3, q4] = [1, 2, 3, 4].map((bit) => `${n}Q${bit}`);
	return [
		{ kind: 'not', inputs: [`${n}EN`], output: `${n}ENn` },
		{ kind: 'or', inputs: [`${n}CLK`, `${n}ENn`], output: `${n}tick` },
		{ kind: 'not', inputs: [q1], output: `${n}d1` },
		{ kind: 'and', inputs: decade ? [q1, `${q4}n`] : [q1, q1], output: `${n}turn2` },
		{ kind: 'and', inputs: [q1, q2], output: `${n}turn3` },
		{ kind: 'and', inputs: [q1, q2, q3], output: `${n}seven` },
		...(decade
			? [
					{ kind: 'and' as const, inputs: [q1, q4], output: `${n}ninth` },
					{ kind: 'or' as const, inputs: [`${n}seven`, `${n}ninth`], output: `${n}turn4` }
				]
			: [{ kind: 'buffer' as const, inputs: [`${n}seven`], output: `${n}turn4` }]),
		...[q2, q3, q4].map((q, i): ChipBlock => ({ kind: 'xor', inputs: [q, `${n}turn${i + 2}`], output: `${n}d${i + 2}` })),
		...[q1, q2, q3, q4].map(
			(q, i): ChipBlock => ({
				kind: 'dff',
				clock: `${n}tick`,
				data: `${n}d${i + 1}`,
				reset: `${n}RST`,
				q,
				qn: `${q}n`,
				// TI CD4518B, SCHS076D: 280 ns from either to an output, at 5 V.
				delay: 280e-9
			})
		)
	];
}

/**
 * The four bits of a 74160 to 74163: they load on the edge, and count only with
 * both enables up. Clear waits for the edge on the 74162 and 74163, and not on
 * the other two.
 */
function presettable(clear: 'async' | 'sync', decade: boolean): ChipBlock[] {
	const how = clear === 'async' ? { async: 'clear' } : { sync: 'CLR' };
	return [
		...(clear === 'async' ? [{ kind: 'not' as const, inputs: ['CLR'], output: 'clear' }] : []),
		{ kind: 'not', inputs: ['LOAD'], output: 'load' },
		{ kind: 'and', inputs: ['ENP', 'ENT', 'LOAD'], output: 'count' },
		// Each bit flips when every bit below it is high; a decade counter skips
		// from nine back to zero, so B stays down there and D turns.
		{ kind: 'and', inputs: decade ? ['count', 'QA', 'Dqn'] : ['count', 'QA'], output: 'tb' },
		{ kind: 'and', inputs: ['count', 'QA', 'QB'], output: 'tc' },
		...(decade
			? [
					{ kind: 'and' as const, inputs: ['count', 'QA', 'QB', 'QC'], output: 'seven' },
					{ kind: 'and' as const, inputs: ['count', 'QA', 'QD'], output: 'ninth' },
					{ kind: 'or' as const, inputs: ['seven', 'ninth'], output: 'td' }
				]
			: [{ kind: 'and' as const, inputs: ['count', 'QA', 'QB', 'QC'], output: 'td' }]),
		...counterBit('A', 'load', 'LOAD', 'count', how),
		...counterBit('B', 'load', 'LOAD', 'tb', how),
		...counterBit('C', 'load', 'LOAD', 'tc', how),
		...counterBit('D', 'load', 'LOAD', 'td', how),
		// Ripple carry out: the last count, and enabled. Five terms is one more
		// than an AND takes, so it arrives in two.
		{ kind: 'and', inputs: decade ? ['QA', 'Bqn', 'Cqn', 'QD'] : ['QA', 'QB', 'QC', 'QD'], output: 'last' },
		{ kind: 'and', inputs: ['last', 'ENT'], output: 'RCO' }
	];
}

/** The inside of a 74190 or 74191: one clock, a pin for the direction and one to hold it. */
function oneClockUpDown(decade: boolean, delay: { q: number; maxmin: number; rco: number }): ChipBlock[] {
	const and = (output: string, ...inputs: string[]): ChipBlock => ({ kind: 'and', inputs, output });
	const or = (output: string, ...inputs: string[]): ChipBlock => ({ kind: 'or', inputs, output });
	// What turns each bit above the first, going up and going down. In tens,
	// going up B skips nine and D turns at seven and at nine; going down, nothing
	// but A and D turns at zero.
	const turns: ChipBlock[] = decade
		? [
				and('up_b', 'up', 'QA', 'QDn'),
				and('up_c', 'up', 'QA', 'QB'),
				and('seven', 'up', 'QA', 'QB', 'QC'),
				and('ninth', 'up', 'QA', 'QD'),
				or('up_d', 'seven', 'ninth'),
				or('above', 'QB', 'QC', 'QD'),
				and('down_b', 'DU', 'QAn', 'above'),
				or('high', 'QC', 'QD'),
				and('down_c', 'DU', 'QAn', 'QBn', 'high'),
				and('down_d', 'DU', 'QAn', 'QBn', 'QCn'),
				and('top', 'up', 'QA', 'QD')
			]
		: [
				and('up_b', 'up', 'QA'),
				and('down_b', 'DU', 'QAn'),
				and('up_c', 'up', 'QA', 'QB'),
				and('down_c', 'DU', 'QAn', 'QBn'),
				and('up_d', 'up', 'QA', 'QB', 'QC'),
				and('down_d', 'DU', 'QAn', 'QBn', 'QCn'),
				and('top', 'up_d', 'QD')
			];
	return [
		{ kind: 'not', inputs: ['DU'], output: 'up' },
		{ kind: 'not', inputs: ['CTEN'], output: 'count' },
		{ kind: 'not', inputs: ['LOAD'], output: 'load' },
		...turns,
		{ kind: 'xor', inputs: ['QA', 'count'], output: 'next_a' },
		...(['b', 'c', 'd'] as const).flatMap((bit): ChipBlock[] => [
			or(`end_${bit}`, `up_${bit}`, `down_${bit}`),
			and(`turn_${bit}`, `end_${bit}`, 'count'),
			{ kind: 'xor', inputs: [`Q${bit.toUpperCase()}`, `turn_${bit}`], output: `next_${bit}` }
		]),
		...(['A', 'B', 'C', 'D'] as const).flatMap((bit): ChipBlock[] => [
			...asyncLoad(`ld${bit}`, 'load', bit),
			{
				kind: 'dff',
				clock: 'CLK',
				data: `next_${bit.toLowerCase()}`,
				reset: `ld${bit}_rst`,
				preset: `ld${bit}_pre`,
				q: `Q${bit}`,
				qn: `Q${bit}n`,
				delay: delay.q
			}
		]),
		// MAX/MIN is high at the end it is counting towards, and RCO a low pulse
		// with the clock's there, to clock the next counter.
		and('bottom', 'down_d', 'QDn'),
		or('ended', 'top', 'bottom'),
		{ kind: 'buffer', inputs: ['ended'], output: 'MAXMIN', delay: delay.maxmin },
		{ kind: 'not', inputs: ['CLK'], output: 'clock_low' },
		{ kind: 'nand', inputs: ['ended', 'count', 'clock_low'], output: 'RCO', delay: delay.rco }
	];
}

/** Four bits added, the carry rippling from `carryIn` to `carryOut`. */
function adder(carryIn: string, carryOut: string): ChipBlock[] {
	return [1, 2, 3, 4].flatMap((n): ChipBlock[] => {
		const into = n === 1 ? carryIn : `c${n - 1}`;
		return [
			{ kind: 'xor', inputs: [`A${n}`, `B${n}`], output: `x${n}` },
			{ kind: 'xor', inputs: [`x${n}`, into], output: `S${n}` },
			{ kind: 'and', inputs: [`A${n}`, `B${n}`], output: `g${n}` },
			{ kind: 'and', inputs: [`x${n}`, into], output: `p${n}` },
			{ kind: 'or', inputs: [`g${n}`, `p${n}`], output: n === 4 ? carryOut : `c${n}` }
		];
	});
}

/** A Johnson decade counter and the gates that decode it: ten lines, one high at a time, named by `line`. */
function johnsonDecade(line: (n: number) => string): ChipBlock[] {
	return [
		// Clock inhibit high freezes it. Gating the clock rather than the data is
		// what the part does, so a falling inhibit with the clock high counts too.
		{ kind: 'not', inputs: ['INH'], output: 'enabled' },
		{ kind: 'and', inputs: ['CLK', 'enabled'], output: 'tick' },
		...shiftChain(['j0', 'j1', 'j2', 'j3', 'j4'], 'j4n', 'tick', () => ({ reset: 'RST' })),
		...(
			[
				['j0n', 'j4n'], ['j0', 'j1n'], ['j1', 'j2n'], ['j2', 'j3n'], ['j3', 'j4n'],
				['j0', 'j4'], ['j0n', 'j1'], ['j1n', 'j2'], ['j2n', 'j3'], ['j3n', 'j4']
			] as const
		).map((inputs, n): ChipBlock => ({ kind: 'and', inputs, output: line(n) }))
	];
}

/**
 * The counter of a 4026 or a 4033, and `sa` to `sg`: the bars of its count, for
 * a common-cathode digit. Each bar is by the counts that leave it dark, but e
 * by the four that light it.
 */
function johnsonDigit(): ChipBlock[] {
	return [
		...johnsonDecade((n) => `n${n}`),
		{ kind: 'nor', inputs: ['n1', 'n4'], output: 'sa' },
		{ kind: 'nor', inputs: ['n5', 'n6'], output: 'sb' },
		{ kind: 'not', inputs: ['n2'], output: 'sc' },
		{ kind: 'nor', inputs: ['n1', 'n4', 'n7'], output: 'sd' },
		{ kind: 'or', inputs: ['n0', 'n2', 'n6', 'n8'], output: 'se' },
		{ kind: 'nor', inputs: ['n1', 'n2', 'n3', 'n7'], output: 'sf' },
		{ kind: 'nor', inputs: ['n0', 'n1', 'n7'], output: 'sg' }
	];
}

/**
 * A set-reset latch on a flip-flop's preset and reset, both high to act, and
 * `wins` the one that does while both are. A pair of cross-coupled gates would
 * start in neither state; this starts with `q` low.
 */
function setReset(tag: string, set: string, reset: string, q: string, wins: 'set' | 'reset'): ChipBlock[] {
	const [winner, loser] = wins === 'set' ? [set, reset] : [reset, set];
	const held = `${tag}held`;
	const [preset, clear] = wins === 'set' ? [set, held] : [held, reset];
	return [
		{ kind: 'not', inputs: [winner], output: `${tag}free` },
		{ kind: 'and', inputs: [loser, `${tag}free`], output: held },
		{ kind: 'dff', clock: preset, data: q, preset, reset: clear, q, qn: `${tag}qn` }
	];
}

/** `greater`, `less` and `same`: how the four bits of A3 to A0 stand to those of B3 to B0. */
function magnitude(): ChipBlock[] {
	return [
		...[0, 1, 2, 3].flatMap((n): ChipBlock[] => [
			{ kind: 'not', inputs: [`A${n}`], output: `an${n}` },
			{ kind: 'not', inputs: [`B${n}`], output: `bn${n}` },
			{ kind: 'and', inputs: [`A${n}`, `bn${n}`], output: `gt${n}` },
			{ kind: 'and', inputs: [`an${n}`, `B${n}`], output: `lt${n}` },
			{ kind: 'xnor', inputs: [`A${n}`, `B${n}`], output: `eq${n}` }
		]),
		// The most significant bit that differs decides, so each term asks that
		// every bit above it was equal.
		{ kind: 'and', inputs: ['eq3', 'gt2'], output: 'gt_2' },
		{ kind: 'and', inputs: ['eq3', 'eq2', 'gt1'], output: 'gt_1' },
		{ kind: 'and', inputs: ['eq3', 'eq2', 'eq1', 'gt0'], output: 'gt_0' },
		{ kind: 'or', inputs: ['gt3', 'gt_2', 'gt_1', 'gt_0'], output: 'greater' },
		{ kind: 'and', inputs: ['eq3', 'lt2'], output: 'lt_2' },
		{ kind: 'and', inputs: ['eq3', 'eq2', 'lt1'], output: 'lt_1' },
		{ kind: 'and', inputs: ['eq3', 'eq2', 'eq1', 'lt0'], output: 'lt_0' },
		{ kind: 'or', inputs: ['lt3', 'lt_2', 'lt_1', 'lt_0'], output: 'less' },
		{ kind: 'and', inputs: ['eq0', 'eq1', 'eq2', 'eq3'], output: 'same' }
	];
}

const DUAL_COUNTER = [
	'1CLK', '1EN', '1Q1', '1Q2', '1Q3', '1Q4', '1RST', 'VSS',
	'2CLK', '2EN', '2Q1', '2Q2', '2Q3', '2Q4', '2RST', 'VDD'
];

const LOGIC_CHIPS: readonly ChipTable[] = [
	{ id: '7400', ...quad2('nand') },
	{
		id: '7402',
		// The output comes first on this one, and it is not a slip: the 7402 is the
		// chip everybody wires as though it were a 7400 and then spends an evening
		// on. The package is what is being modelled, so the trap is modelled too.
		layout: ['1Y', '1A', '1B', '2Y', '2A', '2B', 'GND', '3A', '3B', '3Y', '4A', '4B', '4Y', 'VCC'],
		blocks: [1, 2, 3, 4].map((n) => ({
			kind: 'nor' as const,
			inputs: [`${n}A`, `${n}B`],
			output: `${n}Y`
		}))
	},
	{ id: '7404', ...hexInverter() },
	{ id: '7408', ...quad2('and') },
	{ id: '7410', ...triple3('nand') },
	{ id: '7420', ...dual4('nand') },
	{ id: '7421', ...dual4('and') },
	{ id: '7427', ...triple3('nor') },
	{ id: '7432', ...quad2('or') },
	{ id: '7486', ...quad2('xor') },
	{
		id: '74266',
		// Not the 7400 legs: this one has its outputs paired in the middle, 3 with
		// 4 and 10 with 11, the way the 4000 family lays a quad out.
		...quad2('xnor', ['1A', '1B', '1Y', '2Y', '2A', '2B', 'GND', '3A', '3B', '3Y', '4Y', '4A', '4B', 'VCC']),
		caveat:
			'The real part has open-drain outputs that need pull-ups. Here they drive like any other gate.'
	},

	// The 4000 family. Same gates, different legs — and the legs are the reason
	// both families are here rather than one standing in for the other. A 4011 is
	// four NANDs like a 7400 and its pinout is nothing like it: swap the chip
	// without redrawing and every wire lands on the wrong pin.
	{ id: '4001', ...quad2('nor', CMOS_QUAD) },
	{
		id: '4002',
		layout: ['1Y', '1A', '1B', '1C', '1D', 'NC1', 'VSS', 'NC2', '2A', '2B', '2C', '2D', '2Y', 'VDD'],
		blocks: [1, 2].map((n) => ({
			kind: 'nor' as const,
			inputs: [`${n}A`, `${n}B`, `${n}C`, `${n}D`],
			output: `${n}Y`
		}))
	},
	{ id: '4011', ...quad2('nand', CMOS_QUAD) },
	{
		id: '4012',
		layout: ['1Y', '1A', '1B', '1C', '1D', 'NC1', 'VSS', 'NC2', '2A', '2B', '2C', '2D', '2Y', 'VDD'],
		blocks: [1, 2].map((n) => ({
			kind: 'nand' as const,
			inputs: [`${n}A`, `${n}B`, `${n}C`, `${n}D`],
			output: `${n}Y`
		}))
	},
	{ id: '4023', ...cmosTriple3('nand') },
	{ id: '4025', ...cmosTriple3('nor') },
	{
		id: '4069',
		layout: ['1A', '1Y', '2A', '2Y', '3A', '3Y', 'VSS', '4Y', '4A', '5Y', '5A', '6Y', '6A', 'VDD'],
		blocks: [1, 2, 3, 4, 5, 6].map((n) => ({
			kind: 'not' as const,
			inputs: [`${n}A`],
			output: `${n}Y`
		}))
	},
	{ id: '4070', ...quad2('xor', CMOS_QUAD) },
	{ id: '4071', ...quad2('or', CMOS_QUAD) },
	{ id: '4077', ...quad2('xnor', CMOS_QUAD) },
	{ id: '4081', ...quad2('and', CMOS_QUAD) },

	// Flip-flops. The D parts map straight onto the engine's; the JK ones are
	// built out of one, which is what `jk` below is for.
	{
		id: '7474',
		// Preset and clear are active low on this part, so each one arrives through
		// an inverter: the engine's asynchronous inputs act on a high, and the leg
		// on the drawing has to behave the way the bar over its name says.
		layout: [
			'1CLR', '1D', '1CLK', '1PRE', '1Q', '1QN', 'GND',
			'2QN', '2Q', '2PRE', '2CLK', '2D', '2CLR', 'VCC'
		],
		blocks: [1, 2].flatMap((n) => [
			{ kind: 'not' as const, inputs: [`${n}CLR`], output: `${n}clr_i` },
			{ kind: 'not' as const, inputs: [`${n}PRE`], output: `${n}pre_i` },
			{
				kind: 'dff' as const,
				clock: `${n}CLK`,
				data: `${n}D`,
				reset: `${n}clr_i`,
				preset: `${n}pre_i`,
				q: `${n}Q`,
				qn: `${n}QN`
			}
		])
	},
	{
		id: '4013',
		// Active high on this one, so they go straight in.
		layout: [
			'1Q', '1QN', '1CLK', '1RST', '1D', '1SET', 'VSS',
			'2SET', '2D', '2RST', '2CLK', '2QN', '2Q', 'VDD'
		],
		blocks: [1, 2].map((n) => ({
			kind: 'dff' as const,
			clock: `${n}CLK`,
			data: `${n}D`,
			reset: `${n}RST`,
			preset: `${n}SET`,
			q: `${n}Q`,
			qn: `${n}QN`
		}))
	},
	{
		id: '7476',
		layout: [
			'1CLK', '1PRE', '1CLR', '1J', 'VCC', '2CLK', '2PRE', '2CLR',
			'2J', '2QN', '2Q', '2K', 'GND', '1QN', '1Q', '1K'
		],
		blocks: [1, 2].flatMap((n) => [
			{ kind: 'not' as const, inputs: [`${n}PRE`], output: `${n}pre_i` },
			{ kind: 'not' as const, inputs: [`${n}CLR`], output: `${n}clr_i` },
			...jk(n, { preset: `${n}pre_i`, reset: `${n}clr_i` })
		]),
		caveat:
			'The real part is master-slave and samples while the clock is high. This model is edge-triggered.'
	},
	{
		id: '74138',
		// Eight outputs, one of them low at a time, chosen by three address pins —
		// and three enables, because this part exists to be stacked: one 74138 can
		// drive the enables of the next and address sixty-four lines.
		layout: [
			'A', 'B', 'C', 'G2A', 'G2B', 'G1', 'Y7', 'GND',
			'Y6', 'Y5', 'Y4', 'Y3', 'Y2', 'Y1', 'Y0', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['A'], output: 'an' },
			{ kind: 'not', inputs: ['B'], output: 'bn' },
			{ kind: 'not', inputs: ['C'], output: 'cn' },
			// Both G2 pins are active low and G1 is active high: the chip is on when
			// G1 is up and neither G2 is.
			{ kind: 'not', inputs: ['G2A'], output: 'g2an' },
			{ kind: 'not', inputs: ['G2B'], output: 'g2bn' },
			{ kind: 'and', inputs: ['G1', 'g2an', 'g2bn'], output: 'en' },
			// One NAND per line, taking the enable and the three address bits in the
			// polarity that line answers to. NAND rather than AND because the outputs
			// are active low, which is what lets several of these share a bus.
			...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({
				kind: 'nand' as const,
				inputs: [
					'en',
					n & 1 ? 'A' : 'an',
					n & 2 ? 'B' : 'bn',
					n & 4 ? 'C' : 'cn'
				],
				output: `Y${n}`
			}))
		]
	},
	{
		id: '74154',
		// The 74138 with a fourth address bit: one of sixteen outputs low, the one
		// D to A name, while both enables are low. A wide package, 0.6 in between
		// its rows. TI CD74HC154: about 14 ns, at 5 V.
		wide: true,
		layout: [
			'Y0', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6', 'Y7', 'Y8', 'Y9', 'Y10', 'GND',
			'Y11', 'Y12', 'Y13', 'Y14', 'Y15', 'G1', 'G2', 'D', 'C', 'B', 'A', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['A'], output: 'an' },
			{ kind: 'not', inputs: ['B'], output: 'bn' },
			{ kind: 'not', inputs: ['C'], output: 'cn' },
			{ kind: 'not', inputs: ['D'], output: 'dn' },
			{ kind: 'nor', inputs: ['G1', 'G2'], output: 'en' },
			// Two halves of the address, four lines each, and an output where one of each meet.
			...[0, 1, 2, 3].flatMap((n): ChipBlock[] => [
				{ kind: 'and', inputs: ['en', n & 1 ? 'A' : 'an', n & 2 ? 'B' : 'bn'], output: `low${n}` },
				{ kind: 'and', inputs: [n & 1 ? 'C' : 'cn', n & 2 ? 'D' : 'dn'], output: `high${n}` }
			]),
			...Array.from({ length: 16 }, (_, n): ChipBlock => ({
				kind: 'nand',
				inputs: [`low${n % 4}`, `high${Math.floor(n / 4)}`],
				output: `Y${n}`,
				delay: 14e-9
			}))
		]
	},
	{
		id: '4511',
		// Outputs go high for a lit segment, which is a common-cathode digit — the
		// polarity the seven-segment part defaults to, so the two go together.
		layout: [
			'B', 'C', 'LT', 'BI', 'LE', 'D', 'A', 'VSS',
			'e', 'd', 'c', 'b', 'a', 'g', 'f', 'VDD'
		],
		blocks: [
			// Latch enable is active high and holds; the latches are open while it is
			// low. A pin that did nothing would be worse than no pin, so they are
			// really here — four of them, four NANDs each.
			{ kind: 'not', inputs: ['LE'], output: 'open' },
			...latch('la', 'A', 'open', 'qa'),
			...latch('lb', 'B', 'open', 'qb'),
			...latch('lc', 'C', 'open', 'qc'),
			...latch('ld', 'D', 'open', 'qd'),
			...bcd7seg('qa', 'qb', 'qc', 'qd'),
			// The CMOS part shows nothing for a code that is not a digit.
			{ kind: 'or', inputs: ['qb', 'qc'], output: 'over' },
			{ kind: 'nand', inputs: ['qd', 'over'], output: 'digit' },
			// Lamp test wins over blanking, and both are active low: hold LT down and
			// every segment lights whatever the data says, which is how somebody finds
			// the dead one.
			{ kind: 'not', inputs: ['LT'], output: 'lamp' },
			...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((seg) => ({
				kind: 'and' as const,
				inputs: ['BI', 'digit', `s${seg}`],
				output: `k${seg}`
			})),
			...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((seg) => ({
				kind: 'or' as const,
				inputs: ['lamp', `k${seg}`],
				output: seg
			}))
		]
	},
	{
		id: '7447',
		// The 4511's opposite number: outputs pull *down* for a lit segment, which
		// is a common-anode digit. Same seven equations, inverted on the way out.
		layout: [
			'B', 'C', 'LT', 'BI', 'RBI', 'D', 'A', 'GND',
			'e', 'd', 'c', 'b', 'a', 'g', 'f', 'VCC'
		],
		blocks: [
			...bcd7seg('A', 'B', 'C', 'D'),
			{ kind: 'not', inputs: ['LT'], output: 'lamp' },
			// Ripple blanking: hold RBI down and a zero is shown as nothing at all.
			// That is how 007 is displayed as 7 — each leading digit blanks itself and
			// tells the next one along to do the same.
			{ kind: 'not', inputs: ['RBI'], output: 'rbin' },
			{ kind: 'nor', inputs: ['A', 'B', 'C', 'D'], output: 'zero' },
			{ kind: 'and', inputs: ['rbin', 'zero'], output: 'ripple' },
			{ kind: 'not', inputs: ['ripple'], output: 'show' },
			...['a', 'b', 'c', 'd', 'e', 'f', 'g'].flatMap((seg) => [
				// Lamp test wins over ripple blanking, and the blanking input over
				// both: on this part, unlike the 4511, it has the last word.
				{ kind: 'and' as const, inputs: ['show', `s${seg}`], output: `k${seg}` },
				{ kind: 'or' as const, inputs: ['lamp', `k${seg}`], output: `on_${seg}` },
				// Low means lit on this part, so the last thing every segment meets
				// inverts. Wire one of these to a common-cathode digit and it shows
				// the photographic negative of the number.
				{ kind: 'nand' as const, inputs: ['BI', `on_${seg}`], output: seg }
			])
		],
		caveat:
			'Pin 4 is a blanking input only. Not modelled: the ripple-blanking output and open-collector outputs. Outputs drive both ways.'
	},
	{
		id: '7448',
		// The 7447's legs and digits, the other way up on the way out: a lit
		// segment is high, through 2 kΩ inside the chip, which is all the current a
		// segment gets. A common-cathode digit goes straight on.
		//
		// Pin 4 is one wire for two things: hold it low to blank, and the chip
		// pulls it low itself when it blanks a leading zero, for the next one along.
		// The sheet gives the SN7448 no typical delay; this is its 100 ns limit.
		layout: [
			'B', 'C', 'LT', 'BI', 'RBI', 'D', 'A', 'GND',
			'e', 'd', 'c', 'b', 'a', 'g', 'f', 'VCC'
		],
		blocks: [
			...bcd7seg('A', 'B', 'C', 'D'),
			{ kind: 'not', inputs: ['LT'], output: 'lamp' },
			// A zero with RBI low is blanked, unless the lamps are on test.
			{ kind: 'not', inputs: ['RBI'], output: 'rbin' },
			{ kind: 'nor', inputs: ['A', 'B', 'C', 'D'], output: 'zero' },
			{ kind: 'and', inputs: ['rbin', 'zero', 'LT'], output: 'ripple' },
			// The chip's own blanking goes to the segments directly, not by way of
			// the pin it pulls: a level read back off a pin arrives after the logic
			// beside it, and can leave a segment as it was before.
			{ kind: 'not', inputs: ['blank_n'], output: 'held' },
			...SEGMENTS.flatMap((seg): ChipBlock[] => [
				{ kind: 'nor', inputs: ['lamp', `s${seg}`], output: `unlit_${seg}` },
				{ kind: 'or', inputs: ['held', 'ripple', `unlit_${seg}`], output: `off_${seg}`, delay: 100e-9 }
			])
		],
		analog: [
			{ kind: 'resistor', a: 'VCC', b: 'BI', ohms: 4e3 },
			{ kind: 'drive', net: 'ripple', node: 'rbo' },
			// Latched, and on only above 2.7 V: a drive starts a run at half its
			// swing, which closed the switch for a nanosecond and left the chip
			// blanked by its own pin.
			{ kind: 'switch', a: 'BI', b: 'GND', control: 'rbo', reference: '0', on: 2.7, off: 1, ron: 40, latch: true },
			{ kind: 'sense', node: 'BI', net: 'blank_n' },
			...SEGMENTS.flatMap((seg): AnalogBlock[] => [
				{ kind: 'resistor', a: 'VCC', b: seg, ohms: 2e3 },
				{ kind: 'drive', net: `off_${seg}`, node: `sink_${seg}` },
				{ kind: 'switch', a: seg, b: 'GND', control: `sink_${seg}`, reference: '0', on: 2.4, off: 1, ron: 40 }
			])
		],
		// Pin 4 is pulled up inside: left open, nothing is blanked.
		optional: ['BI']
	},
	{
		id: '74151',
		// Three address pins pick one of eight inputs. Y is the choice and W is its
		// complement, which is on the package because half the circuits that use one
		// of these want the inverse and an inverter is a whole other chip.
		layout: [
			'D3', 'D2', 'D1', 'D0', 'Y', 'W', 'G', 'GND',
			'C', 'B', 'A', 'D7', 'D6', 'D5', 'D4', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['A'], output: 'an' },
			{ kind: 'not', inputs: ['B'], output: 'bn' },
			{ kind: 'not', inputs: ['C'], output: 'cn' },
			{ kind: 'not', inputs: ['G'], output: 'gn' },
			// One AND per input, open only for the address that names it.
			...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({
				kind: 'and' as const,
				inputs: [
					`D${n}`,
					n & 1 ? 'A' : 'an',
					n & 2 ? 'B' : 'bn',
					n & 4 ? 'C' : 'cn'
				],
				output: `m${n}`
			})),
			// Eight terms is more than an OR takes, so they arrive in two halves.
			{ kind: 'or', inputs: ['m0', 'm1', 'm2', 'm3'], output: 'lo' },
			{ kind: 'or', inputs: ['m4', 'm5', 'm6', 'm7'], output: 'hi' },
			{ kind: 'or', inputs: ['lo', 'hi'], output: 'picked' },
			// The strobe is active low and blanks the output whatever is selected.
			{ kind: 'and', inputs: ['gn', 'picked'], output: 'Y' },
			{ kind: 'not', inputs: ['Y'], output: 'W' }
		]
	},
	{
		id: '74161',
		layout: [
			'CLR', 'CLK', 'A', 'B', 'C', 'D', 'ENP', 'GND',
			'LOAD', 'ENT', 'QD', 'QC', 'QB', 'QA', 'RCO', 'VCC'
		],
		blocks: presettable('async', false),
		caveat:
			'Clear is asynchronous, as on the 74161. The 74163 has a synchronous clear.'
	},
	{
		id: '7490',
		// The supply is not on the corners of this one: VCC is pin 5 and GND is pin
		// 10. Wiring it like every other 14-pin part puts five volts across two
		// outputs, which is the kind of thing a drawing should be able to show.
		//
		// The two halves are separate on purpose. Tie QA to CKB and it counts to
		// ten in binary; tie QD to CKA and drive CKB instead and it counts to ten
		// with a symmetrical output, which is what you want for a clock divider.
		layout: [
			'CKB', 'R01', 'R02', 'NC1', 'VCC', 'R91', 'R92',
			'QC', 'QB', 'GND', 'QD', 'QA', 'NC2', 'CKA'
		],
		blocks: [
			// Set-to-nine wins over reset-to-zero, and each needs both of its pins.
			{ kind: 'and', inputs: ['R91', 'R92'], output: 'nine' },
			{ kind: 'nand', inputs: ['R01', 'R02'], output: 'zeron' },
			{ kind: 'nor', inputs: ['zeron', 'nine'], output: 'zero' },
			{ kind: 'or', inputs: ['zero', 'nine'], output: 'clearbc' },

			// This part counts on the falling edge of its clocks, which the engine's
			// flip-flop does not — so each clock pin arrives through an inverter. It
			// is not a detail anyone can ignore: tie QA to CKB for a decade and a
			// rising-edge chain advances the second half one count early, so 1 reads
			// as 3 and the whole sequence comes out interleaved.
			{ kind: 'not', inputs: ['CKA'], output: 'cka_fall' },
			{ kind: 'not', inputs: ['CKB'], output: 'ckb_fall' },

			// The divide-by-two: one flip-flop on its own clock.
			{ kind: 'dff', clock: 'cka_fall', data: 'qan', reset: 'zero', preset: 'nine', q: 'QA', qn: 'qan' },

			// The divide-by-five, which is not a binary counter with a reset: B is
			// held off while D is up, so four is followed by zero rather than five.
			{ kind: 'and', inputs: ['qdn', 'qbn'], output: 'db' },
			{ kind: 'dff', clock: 'ckb_fall', data: 'db', reset: 'clearbc', q: 'QB', qn: 'qbn' },
			// C is clocked by B falling, which is B-bar rising.
			{ kind: 'dff', clock: 'qbn', data: 'qcn', reset: 'clearbc', q: 'QC', qn: 'qcn' },
			// And D comes up on the count after B and C are both high.
			{ kind: 'and', inputs: ['QB', 'QC', 'qdn'], output: 'dd' },
			{ kind: 'dff', clock: 'ckb_fall', data: 'dd', reset: 'zero', preset: 'nine', q: 'QD', qn: 'qdn' }
		]
	},
	{
		id: '7493',
		// The 7490's legs less the set-to-nine pair: VCC on 5, GND on 10. QA on
		// its own, and QB to QD on a second clock: tie QA to CKB to count to
		// sixteen. Each stage clocks the next, so the bits change one after
		// another, about 11 ns apart (TI SN7493A: CKB to QB 10 to 14 ns, to QD
		// 34 ns).
		layout: [
			'CKB', 'R01', 'R02', 'NC1', 'VCC', 'NC2', 'NC3',
			'QC', 'QB', 'GND', 'QD', 'QA', 'NC4', 'CKA'
		],
		blocks: [
			{ kind: 'and', inputs: ['R01', 'R02'], output: 'zero' },
			{ kind: 'not', inputs: ['CKA'], output: 'cka_fall' },
			{ kind: 'not', inputs: ['CKB'], output: 'ckb_fall' },
			{ kind: 'dff', clock: 'cka_fall', data: 'qan', reset: 'zero', q: 'QA', qn: 'qan', delay: 11e-9 },
			// A complement rising is the bit before it falling.
			{ kind: 'dff', clock: 'ckb_fall', data: 'qbn', reset: 'zero', q: 'QB', qn: 'qbn', delay: 11e-9 },
			{ kind: 'dff', clock: 'qbn', data: 'qcn', reset: 'zero', q: 'QC', qn: 'qcn', delay: 11e-9 },
			{ kind: 'dff', clock: 'qcn', data: 'qdn', reset: 'zero', q: 'QD', qn: 'qdn', delay: 11e-9 }
		]
	},
	{
		id: '4026',
		// A 4017's counter with a digit's seven segments on the way out: clock it
		// and a common-cathode digit counts. DEI low darkens the digit without
		// losing the count; CO rises once every ten, for the next one along. Its 6
		// has a top bar and its 9 a bottom one, unlike a 7448's.
		//
		// TI CD4026B typicals at 5 V: 350 ns from the clock to a segment, 250 ns to CO.
		layout: [
			'CLK', 'INH', 'DEI', 'DEO', 'CO', 'f', 'g', 'VSS',
			'd', 'a', 'e', 'b', 'c', 'UCS', 'RST', 'VDD'
		],
		blocks: [
			...johnsonDigit(),
			...SEGMENTS.map((seg): ChipBlock => ({ kind: 'and', inputs: ['DEI', `s${seg}`], output: seg, delay: 350e-9 })),
			{ kind: 'buffer', inputs: ['DEI'], output: 'DEO' },
			// The c bar whatever DEI says, which is what a divide-by-twelve decodes.
			{ kind: 'buffer', inputs: ['sc'], output: 'UCS', delay: 350e-9 },
			{ kind: 'buffer', inputs: ['j4n'], output: 'CO', delay: 250e-9 }
		],
		optional: ['DEO', 'CO', 'UCS'],
		caveat:
			'The real part returns to the ten-state sequence from any start state. This model starts at zero and stays in the sequence.'
	},
	{
		id: '4060',
		// Two inverters and a counter. Wire a resistor from PHI_ON and a capacitor
		// from PHI_O to one point, and a larger resistor from there to PHI_I, and
		// it oscillates on its own at about 1 / (2.2 R C); or drive PHI_I with a
		// clock. Q4 is that over 16 and Q14 over 16384; Q11 has no pin. The count
		// goes on the fall of PHI_I. RST high clears it and stops the oscillator.
		//
		// TI CD4060B typicals at 5 V: 370 ns from PHI_I to Q4, then 100 ns a stage.
		layout: [
			'Q12', 'Q13', 'Q14', 'Q6', 'Q5', 'Q7', 'Q4', 'VSS',
			'PHI_O', 'PHI_ON', 'PHI_I', 'RST', 'Q9', 'Q8', 'Q10', 'VDD'
		],
		blocks: [
			{ kind: 'not', inputs: ['in'], output: 'inn' },
			// Stopped, PHI_ON is held high and PHI_O low.
			{ kind: 'or', inputs: ['inn', 'RST'], output: 'phin' },
			{ kind: 'not', inputs: ['phin'], output: 'phi' },
			...Array.from({ length: 14 }, (_, i): ChipBlock => {
				const n = i + 1;
				return {
					kind: 'dff',
					// PHI_ON rising is PHI_I falling; each stage after goes on the fall
					// of the one before.
					clock: n === 1 ? 'phin' : `q${n - 1}n`,
					data: `q${n}n`,
					reset: 'RST',
					q: n <= 3 || n === 11 ? `q${n}` : `Q${n}`,
					qn: `q${n}n`,
					delay: n === 1 ? 70e-9 : 100e-9
				};
			})
		],
		analog: [
			// The input inverter turns over at half the supply.
			{ kind: 'sense', node: 'PHI_I', net: 'in', rising: { supply: 0.51 }, falling: { supply: 0.49 } },
			{ kind: 'drive', net: 'phin', node: 'PHI_ON' },
			{ kind: 'drive', net: 'phi', node: 'PHI_O' }
		],
		optional: ['PHI_O', 'PHI_ON'],
		caveat:
			'A crystal does not set the frequency: use a resistor and a capacitor, or drive PHI_I with a clock. As the drawing, the oscillator needs a 5 V or 3.3 V supply and the family of that voltage.'
	},
	{
		id: '74157',
		// Four switches worked by one pin: low picks the A side of every channel,
		// high picks B. The strobe blanks all four at once.
		layout: [
			'S', '1A', '1B', '1Y', '2A', '2B', '2Y', 'GND',
			'3Y', '3B', '3A', '4Y', '4B', '4A', 'G', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['S'], output: 'sn' },
			{ kind: 'not', inputs: ['G'], output: 'gn' },
			...[1, 2, 3, 4].flatMap((n) => [
				{ kind: 'and' as const, inputs: ['gn', 'sn', `${n}A`], output: `${n}pa` },
				{ kind: 'and' as const, inputs: ['gn', 'S', `${n}B`], output: `${n}pb` },
				{ kind: 'or' as const, inputs: [`${n}pa`, `${n}pb`], output: `${n}Y` }
			])
		]
	},
	{
		id: '4027',
		// Flip-flop 2 is the one at pin 1, and 1 is up the right-hand side — the
		// opposite of the 4013, whose first flip-flop starts at pin 1. Same
		// datasheet family, and no rule that says which half comes first.
		layout: [
			'2Q', '2QN', '2CLK', '2RST', '2K', '2J', '2SET', 'VSS',
			'1SET', '1J', '1K', '1RST', '1CLK', '1QN', '1Q', 'VDD'
		],
		blocks: [1, 2].flatMap((n) => jk(n, { preset: `${n}SET`, reset: `${n}RST` }))
	},

	// More gates, for the jobs a quad does not cover.
	{ id: '7411', ...triple3('and') },
	{
		id: '7430',
		// One gate in a fourteen-leg case, so three legs go nowhere. What it is for
		// is spotting one address on an eight-bit bus: every line high, and only
		// then does the output fall.
		layout: ['A', 'B', 'C', 'D', 'E', 'F', 'GND', 'Y', 'NC1', 'NC2', 'G', 'H', 'NC3', 'VCC'],
		blocks: [
			{ kind: 'and', inputs: ['A', 'B', 'C', 'D'], output: 'lo' },
			{ kind: 'and', inputs: ['E', 'F', 'G', 'H'], output: 'hi' },
			{ kind: 'nand', inputs: ['lo', 'hi'], output: 'Y' }
		]
	},
	{
		id: '4049',
		// The oddest supply in the family: VDD on pin 1 rather than 16, and 13 and
		// 16 go nowhere. A drawing that assumes the corners puts the supply on an
		// output.
		layout: [
			'VDD', '1Y', '1A', '2Y', '2A', '3Y', '3A', 'VSS',
			'4A', '4Y', '5A', '5Y', 'NC1', '6A', '6Y', 'NC2'
		],
		blocks: [1, 2, 3, 4, 5, 6].map((n) => ({
			kind: 'not' as const,
			inputs: [`${n}A`],
			output: `${n}Y`
		})),
		caveat:
			'The real part sinks much more current than a normal gate. Here it drives like any other gate.'
	},
	{
		id: '4050',
		// The 4049's pinout without the inversion.
		layout: [
			'VDD', '1Y', '1A', '2Y', '2A', '3Y', '3A', 'VSS',
			'4A', '4Y', '5A', '5Y', 'NC1', '6A', '6Y', 'NC2'
		],
		blocks: [1, 2, 3, 4, 5, 6].map((n) => ({
			kind: 'buffer' as const,
			inputs: [`${n}A`],
			output: `${n}Y`
		})),
		caveat:
			'Not modelled: inputs up to 15 V at any supply (level shifting).'
	},

	// Arithmetic.
	{
		id: '74283',
		// The sum pins are not in order down the package — Σ1 is pin 4, Σ2 pin 1 —
		// which is the thing to check before wiring one.
		layout: [
			'S2', 'B2', 'A2', 'S1', 'A1', 'B1', 'C0', 'GND',
			'C4', 'S4', 'B4', 'A4', 'S3', 'A3', 'B3', 'VCC'
		],
		blocks: adder('C0', 'C4'),
		caveat:
			'The carry ripples here. The real part has look-ahead carry, so its carry out is faster.'
	},
	{
		id: '7485',
		// Three answers out and the same three in, so a pair of these compares
		// eight bits: the low one's outputs go into the high one's inputs, and the
		// high one only asks them when its own four bits are equal.
		layout: [
			'B3', 'LTin', 'EQin', 'GTin', 'GTout', 'EQout', 'LTout', 'GND',
			'B0', 'A0', 'B1', 'A1', 'A2', 'B2', 'A3', 'VCC'
		],
		blocks: [
			...magnitude(),
			// Equal here hands the question to the cascade inputs. The datasheet's
			// table is followed row for row, including its two odd ones: both cascade
			// inputs high with equality low reads as neither, and all three low reads
			// as both greater and less.
			{ kind: 'not', inputs: ['EQin'], output: 'eqin_n' },
			{ kind: 'not', inputs: ['LTin'], output: 'ltin_n' },
			{ kind: 'not', inputs: ['GTin'], output: 'gtin_n' },
			{ kind: 'and', inputs: ['same', 'eqin_n', 'ltin_n'], output: 'cascade_gt' },
			{ kind: 'and', inputs: ['same', 'eqin_n', 'gtin_n'], output: 'cascade_lt' },
			{ kind: 'or', inputs: ['greater', 'cascade_gt'], output: 'GTout' },
			{ kind: 'or', inputs: ['less', 'cascade_lt'], output: 'LTout' },
			{ kind: 'and', inputs: ['same', 'EQin'], output: 'EQout' }
		]
	},

	// Decoders, encoders and multiplexers.
	{
		id: '74139',
		// Two independent halves, each with its own enable; the second half's
		// outputs count back up the right-hand side from pin 12.
		layout: [
			'1G', '1A', '1B', '1Y0', '1Y1', '1Y2', '1Y3', 'GND',
			'2Y3', '2Y2', '2Y1', '2Y0', '2B', '2A', '2G', 'VCC'
		],
		blocks: [1, 2].flatMap((h) => [
			{ kind: 'not' as const, inputs: [`${h}G`], output: `${h}en` },
			{ kind: 'not' as const, inputs: [`${h}A`], output: `${h}an` },
			{ kind: 'not' as const, inputs: [`${h}B`], output: `${h}bn` },
			// Active low out, like the 74138, so each line is a NAND.
			...[0, 1, 2, 3].map((n) => ({
				kind: 'nand' as const,
				inputs: [`${h}en`, n & 1 ? `${h}A` : `${h}an`, n & 2 ? `${h}B` : `${h}bn`],
				output: `${h}Y${n}`
			}))
		])
	},
	{
		id: '74148',
		// Everything on this part is active low, inputs and outputs both: pull
		// input 5 down and A2 A1 A0 read low-high-low, which is 5 inverted. The
		// highest input held wins, which is what makes it a priority encoder and
		// not a plain one.
		layout: [
			'I4', 'I5', 'I6', 'I7', 'EI', 'A2', 'A1', 'GND',
			'A0', 'I0', 'I1', 'I2', 'I3', 'GS', 'EO', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['EI'], output: 'en' },
			...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({
				kind: 'not' as const,
				inputs: [`I${n}`],
				output: `on${n}`
			})),
			{ kind: 'or', inputs: ['on4', 'on5', 'on6', 'on7'], output: 'upper' },
			{ kind: 'or', inputs: ['on0', 'on1', 'on2', 'on3'], output: 'lower' },
			{ kind: 'or', inputs: ['upper', 'lower'], output: 'any' },
			{ kind: 'not', inputs: ['any'], output: 'none' },
			// A2 is set by anything in the upper half.
			{ kind: 'nand', inputs: ['en', 'upper'], output: 'A2' },
			// A1 by 7 or 6, or by 3 or 2 when neither 5 nor 4 is held above them. An
			// input that is not held reads high, so "not held" is the pin itself.
			{ kind: 'and', inputs: ['I5', 'I4', 'on3'], output: 'a1_3' },
			{ kind: 'and', inputs: ['I5', 'I4', 'on2'], output: 'a1_2' },
			{ kind: 'or', inputs: ['on7', 'on6', 'a1_3', 'a1_2'], output: 'a1' },
			{ kind: 'nand', inputs: ['en', 'a1'], output: 'A1' },
			// A0 by the odd inputs, each only while no even one above it is held.
			{ kind: 'and', inputs: ['I6', 'on5'], output: 'a0_5' },
			{ kind: 'and', inputs: ['I6', 'I4', 'on3'], output: 'a0_3' },
			{ kind: 'and', inputs: ['I6', 'I4', 'I2', 'on1'], output: 'a0_1' },
			{ kind: 'or', inputs: ['on7', 'a0_5', 'a0_3', 'a0_1'], output: 'a0' },
			{ kind: 'nand', inputs: ['en', 'a0'], output: 'A0' },
			// Group select says something is held; enable out says nothing is, and
			// is what switches on the next encoder down in a chain of them.
			{ kind: 'nand', inputs: ['en', 'any'], output: 'GS' },
			{ kind: 'nand', inputs: ['en', 'none'], output: 'EO' }
		]
	},
	{
		id: '4028',
		// Active high, one line per digit, and codes past nine light nothing: each
		// output is decoded from all four bits, not from the fewest that would do.
		layout: [
			'Q4', 'Q2', 'Q0', 'Q7', 'Q9', 'Q5', 'Q6', 'VSS',
			'Q8', 'A', 'D', 'C', 'B', 'Q1', 'Q3', 'VDD'
		],
		blocks: [
			{ kind: 'not', inputs: ['A'], output: 'an' },
			{ kind: 'not', inputs: ['B'], output: 'bn' },
			{ kind: 'not', inputs: ['C'], output: 'cn' },
			{ kind: 'not', inputs: ['D'], output: 'dn' },
			...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
				kind: 'and' as const,
				inputs: [
					n & 1 ? 'A' : 'an',
					n & 2 ? 'B' : 'bn',
					n & 4 ? 'C' : 'cn',
					n & 8 ? 'D' : 'dn'
				],
				output: `Q${n}`
			}))
		]
	},
	{
		id: '74153',
		// Two four-way switches sharing one pair of select pins, each with its own
		// strobe. Pins 2 and 14 are the selects, which puts B before A on the
		// package.
		layout: [
			'1G', 'B', '1C3', '1C2', '1C1', '1C0', '1Y', 'GND',
			'2Y', '2C0', '2C1', '2C2', '2C3', 'A', '2G', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['A'], output: 'an' },
			{ kind: 'not', inputs: ['B'], output: 'bn' },
			...[1, 2].flatMap((h) => [
				{ kind: 'not' as const, inputs: [`${h}G`], output: `${h}en` },
				...[0, 1, 2, 3].map((n) => ({
					kind: 'and' as const,
					inputs: [`${h}en`, `${h}C${n}`, n & 1 ? 'A' : 'an', n & 2 ? 'B' : 'bn'],
					output: `${h}m${n}`
				})),
				{
					kind: 'or' as const,
					inputs: [`${h}m0`, `${h}m1`, `${h}m2`, `${h}m3`],
					output: `${h}Y`
				}
			])
		]
	},

	// Counters.
	{
		id: '74163',
		// The 74161 with one difference: clear waits for the clock. That is what
		// makes it the part for a counter that stops short of sixteen — decode the
		// last count onto CLR and the next edge takes it to zero, with no glitch of
		// a count that was never meant to show.
		layout: [
			'CLR', 'CLK', 'A', 'B', 'C', 'D', 'ENP', 'GND',
			'LOAD', 'ENT', 'QD', 'QC', 'QB', 'QA', 'RCO', 'VCC'
		],
		blocks: presettable('sync', false)
	},
	{
		id: '74193',
		// Two clock pins, one for each direction, and the one not in use is held
		// high. Counting happens on the rising edge of whichever one pulsed.
		layout: [
			'B', 'QB', 'QA', 'DOWN', 'UP', 'QC', 'QD', 'GND',
			'D', 'C', 'LOAD', 'CO', 'BO', 'CLR', 'A', 'VCC'
		],
		blocks: [
			// Which way to count is remembered from which pin went low: a latch of two
			// NANDs. By the time the pin comes back up and makes the edge, it is too
			// late to tell which one it was from the pins themselves.
			{ kind: 'nand', inputs: ['UP', 'counting_down'], output: 'counting_up' },
			{ kind: 'nand', inputs: ['DOWN', 'counting_up'], output: 'counting_down' },
			{ kind: 'and', inputs: ['UP', 'DOWN'], output: 'edge' },
			// Load is active low and clear active high, and both act at once.
			{ kind: 'not', inputs: ['LOAD'], output: 'load' },
			{ kind: 'not', inputs: ['CLR'], output: 'CLRn' },
			// Each bit flips when every bit below it is at the end it is counting
			// towards: all high going up, all low going down.
			{ kind: 'and', inputs: ['counting_up', 'QA'], output: 'up_b' },
			{ kind: 'and', inputs: ['counting_down', 'QAn'], output: 'down_b' },
			{ kind: 'or', inputs: ['up_b', 'down_b'], output: 'turn_b' },
			{ kind: 'and', inputs: ['counting_up', 'QA', 'QB'], output: 'up_c' },
			{ kind: 'and', inputs: ['counting_down', 'QAn', 'QBn'], output: 'down_c' },
			{ kind: 'or', inputs: ['up_c', 'down_c'], output: 'turn_c' },
			{ kind: 'and', inputs: ['counting_up', 'QA', 'QB', 'QC'], output: 'up_d' },
			{ kind: 'and', inputs: ['counting_down', 'QAn', 'QBn', 'QCn'], output: 'down_d' },
			{ kind: 'or', inputs: ['up_d', 'down_d'], output: 'turn_d' },
			{ kind: 'xor', inputs: ['QB', 'turn_b'], output: 'next_b' },
			{ kind: 'xor', inputs: ['QC', 'turn_c'], output: 'next_c' },
			{ kind: 'xor', inputs: ['QD', 'turn_d'], output: 'next_d' },
			...(['A', 'B', 'C', 'D'] as const).flatMap((bit) => [
				...asyncLoad(`ld${bit}`, 'load', bit, 'CLR'),
				{
					kind: 'dff' as const,
					clock: 'edge',
					data: bit === 'A' ? 'QAn' : `next_${bit.toLowerCase()}`,
					reset: `ld${bit}_rst`,
					preset: `ld${bit}_pre`,
					q: `Q${bit}`,
					qn: `Q${bit}n`
				}
			]),
			// Carry and borrow pulse low with the clock that runs off either end, and
			// go straight into the matching clock of the next counter in a chain.
			{ kind: 'not', inputs: ['UP'], output: 'up_low' },
			{ kind: 'not', inputs: ['DOWN'], output: 'down_low' },
			{ kind: 'and', inputs: ['QA', 'QB', 'QC', 'QD'], output: 'fifteen' },
			{ kind: 'and', inputs: ['QAn', 'QBn', 'QCn', 'QDn'], output: 'zero' },
			{ kind: 'nand', inputs: ['up_low', 'fifteen'], output: 'CO' },
			{ kind: 'nand', inputs: ['down_low', 'zero'], output: 'BO' }
		]
	},
	{
		id: '4017',
		// The chaser: one of ten outputs high at a time, stepping on each clock. It
		// is a five-stage Johnson counter inside, which is why every output needs
		// only a two-input gate to decode — and why it cannot show a count that it
		// did not pass through.
		layout: [
			'Q5', 'Q1', 'Q0', 'Q2', 'Q6', 'Q7', 'Q3', 'VSS',
			'Q8', 'Q4', 'Q9', 'CO', 'INH', 'CLK', 'RST', 'VDD'
		],
		blocks: [
			...johnsonDecade((n) => `Q${n}`),
			// Carry out is high for counts 0 to 4 and low for 5 to 9: a square wave at
			// a tenth of the clock, which is what clocks the next 4017 along.
			{ kind: 'buffer', inputs: ['j4n'], output: 'CO' }
		],
		caveat:
			'The real part returns to the ten-state sequence from any start state. This model starts at zero and stays in the sequence.'
	},
	{
		id: '4040',
		// Twelve flip-flops each clocked by the one before: Q12 is the input
		// divided by 4096. Ripple means the bits settle one after another, so a
		// decode of these outputs glitches — that is the price of one pin per bit.
		layout: [
			'Q12', 'Q6', 'Q5', 'Q7', 'Q4', 'Q3', 'Q2', 'VSS',
			'Q1', 'CLK', 'RST', 'Q9', 'Q8', 'Q10', 'Q11', 'VDD'
		],
		blocks: [
			// It advances on the falling edge of its clock, and each stage on the
			// falling edge of the one before — which is the rising edge of that
			// stage's complement.
			{ kind: 'not', inputs: ['CLK'], output: 'clk_fall' },
			...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({
				kind: 'dff' as const,
				clock: n === 1 ? 'clk_fall' : `Q${n - 1}n`,
				data: `Q${n}n`,
				reset: 'RST',
				q: `Q${n}`,
				qn: `Q${n}n`
			}))
		]
	},

	// Shift registers.
	{
		id: '74164',
		// Two serial inputs ANDed together, so one can gate the other; tie them
		// together to use it as one. Clear is asynchronous and active low.
		layout: [
			'A', 'B', 'QA', 'QB', 'QC', 'QD', 'GND', 'CLK',
			'CLR', 'QE', 'QF', 'QG', 'QH', 'VCC'
		],
		blocks: [
			{ kind: 'and', inputs: ['A', 'B'], output: 'serial' },
			{ kind: 'not', inputs: ['CLR'], output: 'clear' },
			...shiftChain(['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'], 'serial', 'CLK', () => ({
				reset: 'clear'
			}))
		]
	},
	{
		id: '74165',
		// The 74164 backwards: load eight bits at once, clock them out of QH one at
		// a time. The usual way to read eight buttons over three wires.
		layout: [
			'SHLD', 'CLK', 'E', 'F', 'G', 'H', 'QHN', 'GND',
			'QH', 'SER', 'A', 'B', 'C', 'D', 'INH', 'VCC'
		],
		blocks: [
			// Shift/load low loads, and does not wait for the clock to do it.
			{ kind: 'not', inputs: ['SHLD'], output: 'load' },
			// Clock inhibit high holds the clock high, so nothing rises.
			{ kind: 'or', inputs: ['CLK', 'INH'], output: 'shift' },
			...(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const).flatMap((bit) =>
				asyncLoad(`ld${bit}`, 'load', bit)
			),
			...shiftChain(['qa', 'qb', 'qc', 'qd', 'qe', 'qf', 'qg'], 'SER', 'shift', (stage) => ({
				reset: `ld${stage[1].toUpperCase()}_rst`,
				preset: `ld${stage[1].toUpperCase()}_pre`
			})),
			// The last stage is the one on the legs, both ways up.
			{
				kind: 'dff',
				clock: 'shift',
				data: 'qg',
				reset: 'ldH_rst',
				preset: 'ldH_pre',
				q: 'QH',
				qn: 'QHN'
			}
		]
	},
	{
		id: '74194',
		// Two mode pins choose between hold, shift towards QD, shift towards QA and
		// load, all on the clock. Right is towards QD, which is the datasheet's word
		// for it and not necessarily the drawing's.
		layout: [
			'CLR', 'SR', 'A', 'B', 'C', 'D', 'SL', 'GND',
			'S0', 'S1', 'CLK', 'QD', 'QC', 'QB', 'QA', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['CLR'], output: 'clear' },
			{ kind: 'not', inputs: ['S0'], output: 's0n' },
			{ kind: 'not', inputs: ['S1'], output: 's1n' },
			{ kind: 'and', inputs: ['s1n', 's0n'], output: 'hold' },
			{ kind: 'and', inputs: ['s1n', 'S0'], output: 'right' },
			{ kind: 'and', inputs: ['S1', 's0n'], output: 'left' },
			{ kind: 'and', inputs: ['S1', 'S0'], output: 'load' },
			...(
				[
					// bit, what comes in shifting right, what comes in shifting left
					['A', 'SR', 'QB'],
					['B', 'QA', 'QC'],
					['C', 'QB', 'QD'],
					['D', 'QC', 'SL']
				] as const
			).flatMap(([bit, fromRight, fromLeft]) => [
				{ kind: 'and' as const, inputs: ['hold', `Q${bit}`], output: `${bit}_hold` },
				{ kind: 'and' as const, inputs: ['right', fromRight], output: `${bit}_right` },
				{ kind: 'and' as const, inputs: ['left', fromLeft], output: `${bit}_left` },
				{ kind: 'and' as const, inputs: ['load', bit], output: `${bit}_load` },
				{
					kind: 'or' as const,
					inputs: [`${bit}_hold`, `${bit}_right`, `${bit}_left`, `${bit}_load`],
					output: `${bit}_d`
				},
				{
					kind: 'dff' as const,
					clock: 'CLK',
					data: `${bit}_d`,
					reset: 'clear',
					q: `Q${bit}`,
					qn: `Q${bit}n`
				}
			])
		]
	},
	{
		id: '74595',
		// Shift eight bits in on SRCLK, then copy them to the outputs all at once
		// on RCLK: the outputs never show the bits passing through. QHS is the last
		// shift stage (QH′ on the datasheet), for chaining the next one.
		layout: [
			'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'GND',
			'QHS', 'SRCLR', 'SRCLK', 'RCLK', 'OE', 'SER', 'QA', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['SRCLR'], output: 'clear' },
			{ kind: 'not', inputs: ['OE'], output: 'drive' },
			...shiftChain(['sa', 'sb', 'sc', 'sd', 'se', 'sf', 'sg', 'sh'], 'SER', 'SRCLK', () => ({
				reset: 'clear'
			})),
			{ kind: 'buffer', inputs: ['sh'], output: 'QHS' },
			...(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const).flatMap((bit) => {
				const stage = bit.toLowerCase();
				return [
					{
						kind: 'dff' as const,
						clock: 'RCLK',
						data: `s${stage}`,
						q: `r${stage}`,
						qn: `r${stage}n`
					},
					{
						kind: 'tristate' as const,
						inputs: [`r${stage}`],
						enable: 'drive',
						output: `Q${bit}`
					}
				];
			})
		],
		// Only a second 595 takes QHS; with one chip on the board it is left open.
		optional: ['QHS']
	},
	{
		id: '4094',
		// Data moves on each rising edge of CLK; while STR is high the outputs'
		// latches follow the stages, and OE high puts them on the legs. QS is the
		// last stage, for a chain; QS2 (Q'S on the data sheet) is the same bit
		// half a clock later, on the falling edge, for a chain with slow edges.
		//
		// The delays are TI's CD4094B typicals at 5 V: 420 ns from the clock to
		// an output and 290 ns from the strobe, 140 ns from OE, 300 ns to QS and
		// 230 ns to QS2.
		layout: [
			'STR', 'DATA', 'CLK', 'Q1', 'Q2', 'Q3', 'Q4', 'VSS',
			'QS', 'QS2', 'Q8', 'Q7', 'Q6', 'Q5', 'OE', 'VDD'
		],
		blocks: [
			...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
				kind: 'dff' as const,
				clock: 'CLK',
				data: n === 1 ? 'DATA' : `s${n - 1}`,
				q: `s${n}`,
				qn: `s${n}n`,
				delay: 130e-9
			})),
			{ kind: 'buffer', inputs: ['s8'], output: 'QS', delay: 170e-9 },
			{ kind: 'not', inputs: ['CLK'], output: 'clk_fall' },
			{ kind: 'dff', clock: 'clk_fall', data: 's8', q: 'QS2', qn: 'qs2n', delay: 230e-9 },
			...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n): ChipBlock[] => [
				...latch(`l${n}`, `s${n}`, 'STR', `l${n}q`),
				{ kind: 'buffer', inputs: [`l${n}q`], output: `h${n}`, delay: 150e-9 },
				{ kind: 'tristate', inputs: [`h${n}`], enable: 'OE', output: `Q${n}`, delay: 140e-9 }
			])
		],
		optional: ['QS', 'QS2']
	},

	// JK flip-flops that act on the falling edge.
	{
		id: '7473',
		// No preset, and the supply on pins 4 and 11 rather than the corners.
		layout: [
			'1CLK', '1CLR', '1K', 'VCC', '2CLK', '2CLR', '2J',
			'2QN', '2Q', '2K', 'GND', '1Q', '1QN', '1J'
		],
		blocks: [1, 2].flatMap((n) => fallingJk(n, { clear: `${n}CLR` })),
		caveat:
			'Modelled as the LS part: it acts on the falling edge. The original is master-slave and samples J and K while the clock is high.'
	},
	{
		id: '74107',
		// The 7473's flip-flops with the supply moved back to the corners.
		layout: [
			'1J', '1QN', '1Q', '1K', '2Q', '2QN', 'GND',
			'2J', '2CLK', '2CLR', '2K', '1CLK', '1CLR', 'VCC'
		],
		blocks: [1, 2].flatMap((n) => fallingJk(n, { clear: `${n}CLR` })),
		caveat:
			'Modelled as the LS part: it acts on the falling edge. The original is master-slave and samples J and K while the clock is high.'
	},
	{
		id: '74112',
		layout: [
			'1CLK', '1K', '1J', '1PRE', '1Q', '1QN', '2QN', 'GND',
			'2Q', '2PRE', '2J', '2K', '2CLK', '2CLR', '1CLR', 'VCC'
		],
		blocks: [1, 2].flatMap((n) => fallingJk(n, { preset: `${n}PRE`, clear: `${n}CLR` }))
	},
	{
		id: '74273',
		// One clock and one clear for all eight. CLR low clears at once. TI
		// SN74HC273: 15 ns from CLK or CLR to an output, at 4.5 V.
		layout: [
			'CLR', '1Q', '1D', '2D', '2Q', '3Q', '3D', '4D', '4Q', 'GND',
			'CLK', '5Q', '5D', '6D', '6Q', '7Q', '7D', '8D', '8Q', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['CLR'], output: 'clear' },
			...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
				kind: 'dff' as const,
				clock: 'CLK',
				data: `${n}D`,
				reset: 'clear',
				q: `${n}Q`,
				qn: `q${n}n`,
				delay: 15e-9
			}))
		]
	},

	// Three-state buffers, latches and bus drivers: parts that can let go of an
	// output, so that several of them can share one wire.
	{
		id: '74125',
		layout: ['1OE', '1A', '1Y', '2OE', '2A', '2Y', 'GND', '3Y', '3A', '3OE', '4Y', '4A', '4OE', 'VCC'],
		blocks: [1, 2, 3, 4].flatMap((n) => [
			{ kind: 'not' as const, inputs: [`${n}OE`], output: `${n}on` },
			{ kind: 'tristate' as const, inputs: [`${n}A`], enable: `${n}on`, output: `${n}Y` }
		])
	},
	{
		id: '74126',
		// The 74125's legs with the enable the other way up.
		layout: ['1OE', '1A', '1Y', '2OE', '2A', '2Y', 'GND', '3Y', '3A', '3OE', '4Y', '4A', '4OE', 'VCC'],
		blocks: [1, 2, 3, 4].map((n) => ({
			kind: 'tristate' as const,
			inputs: [`${n}A`],
			enable: `${n}OE`,
			output: `${n}Y`
		}))
	},
	{
		id: '74244',
		// Two banks of four, interleaved so that every input sits opposite its
		// output across the package — which makes the numbering look scrambled and
		// the board layout easy.
		layout: [
			'1OE', '1A1', '2Y4', '1A2', '2Y3', '1A3', '2Y2', '1A4', '2Y1', 'GND',
			'2A1', '1Y4', '2A2', '1Y3', '2A3', '1Y2', '2A4', '1Y1', '2OE', 'VCC'
		],
		blocks: [1, 2].flatMap((bank) => [
			{ kind: 'not' as const, inputs: [`${bank}OE`], output: `${bank}on` },
			...[1, 2, 3, 4].map((n) => ({
				kind: 'tristate' as const,
				inputs: [`${bank}A${n}`],
				enable: `${bank}on`,
				output: `${bank}Y${n}`
			}))
		])
	},
	{
		id: '74245',
		// Both sides are inputs and outputs: DIR picks which way the eight lines
		// carry, and OE high lets go of both sides at once.
		layout: [
			'DIR', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'GND',
			'B8', 'B7', 'B6', 'B5', 'B4', 'B3', 'B2', 'B1', 'OE', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['OE'], output: 'on' },
			{ kind: 'not', inputs: ['DIR'], output: 'dirn' },
			{ kind: 'and', inputs: ['on', 'DIR'], output: 'a_to_b' },
			{ kind: 'and', inputs: ['on', 'dirn'], output: 'b_to_a' },
			...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [
				{ kind: 'tristate' as const, inputs: [`A${n}`], enable: 'a_to_b', output: `B${n}` },
				{ kind: 'tristate' as const, inputs: [`B${n}`], enable: 'b_to_a', output: `A${n}` }
			])
		]
	},
	{
		id: '74373',
		// Latch enable high lets the inputs straight through; low holds what was
		// there. The latches keep working while the outputs are off the bus.
		layout: [
			'OE', '1Q', '1D', '2D', '2Q', '3Q', '3D', '4D', '4Q', 'GND',
			'LE', '5Q', '5D', '6D', '6Q', '7Q', '7D', '8D', '8Q', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['OE'], output: 'drive' },
			...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [
				...latch(`l${n}`, `${n}D`, 'LE', `l${n}q`),
				{ kind: 'tristate' as const, inputs: [`l${n}q`], enable: 'drive', output: `${n}Q` }
			])
		]
	},
	{
		id: '74374',
		// The 74373's legs with an edge in place of the latch: pin 11 is a clock,
		// and the outputs change only on its rising edge.
		layout: [
			'OE', '1Q', '1D', '2D', '2Q', '3Q', '3D', '4D', '4Q', 'GND',
			'CLK', '5Q', '5D', '6D', '6Q', '7Q', '7D', '8D', '8Q', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['OE'], output: 'drive' },
			...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [
				{
					kind: 'dff' as const,
					clock: 'CLK',
					data: `${n}D`,
					q: `f${n}q`,
					qn: `f${n}qn`
				},
				{ kind: 'tristate' as const, inputs: [`f${n}q`], enable: 'drive', output: `${n}Q` }
			])
		]
	},
	{
		id: '74573',
		// The 74373 with every input on one side of the package and its output
		// across from it, which is what a board wants. TI SN74HC573A: about 26 ns
		// from D or LE to an output, 24 ns from OE, at 4.5 V.
		layout: [
			'OE', '1D', '2D', '3D', '4D', '5D', '6D', '7D', '8D', 'GND',
			'LE', '8Q', '7Q', '6Q', '5Q', '4Q', '3Q', '2Q', '1Q', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['OE'], output: 'drive' },
			...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n): ChipBlock[] => [
				...latch(`l${n}`, `${n}D`, 'LE', `l${n}q`),
				{ kind: 'tristate', inputs: [`l${n}q`], enable: 'drive', output: `${n}Q`, delay: 24e-9 }
			])
		]
	},
	// TI SN7406, SDLS031A: 10 ns rising and 15 ns falling. SN7407, SDLS032H: 6 and 20 ns.
	{
		id: '7406',
		...openCollector(true, 12e-9)
	},
	{
		id: '7407',
		...openCollector(false, 13e-9)
	},
	{
		id: '7475',
		// Two latches to an enable, open while it is high, and the supply on 5
		// and 12 rather than at the corners. TI SN74LS75, SDLS120: about 15 ns.
		layout: [
			'1QN', '1D', '2D', 'C34', 'VCC', '3D', '4D', '4QN',
			'4Q', '3Q', '3QN', 'GND', 'C12', '2QN', '2Q', '1Q'
		],
		blocks: [1, 2, 3, 4].flatMap((n): ChipBlock[] => [
			...latch(`l${n}`, `${n}D`, n < 3 ? 'C12' : 'C34', `l${n}q`),
			{ kind: 'buffer', inputs: [`l${n}q`], output: `${n}Q`, delay: 15e-9 },
			{ kind: 'not', inputs: [`l${n}q`], output: `${n}QN`, delay: 15e-9 }
		])
	},
	{
		id: '74174',
		// TI SN74HC174, SCLS119E: 17 ns from CLK or CLR, at 4.5 V.
		layout: [
			'CLR', '1Q', '1D', '2D', '2Q', '3D', '3Q', 'GND',
			'CLK', '4Q', '4D', '5Q', '5D', '6Q', '6D', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['CLR'], output: 'clear' },
			...[1, 2, 3, 4, 5, 6].map(
				(n): ChipBlock => ({
					kind: 'dff',
					clock: 'CLK',
					data: `${n}D`,
					reset: 'clear',
					q: `${n}Q`,
					qn: `q${n}n`,
					delay: 17e-9
				})
			)
		]
	},
	{
		id: '74175',
		// TI SN74HC175, SCLS299F: 16 ns from CLK or CLR, at 4.5 V.
		layout: [
			'CLR', '1Q', '1QN', '1D', '2D', '2QN', '2Q', 'GND',
			'CLK', '3Q', '3QN', '3D', '4D', '4QN', '4Q', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['CLR'], output: 'clear' },
			...[1, 2, 3, 4].map(
				(n): ChipBlock => ({
					kind: 'dff',
					clock: 'CLK',
					data: `${n}D`,
					reset: 'clear',
					q: `${n}Q`,
					qn: `${n}QN`,
					delay: 16e-9
				})
			)
		]
	},
	{
		id: '74191',
		// One clock, a pin for the direction and one to hold it. TI SN74HC191,
		// SCLS121D: at 4.5 V, 31 ns from CLK to Q, 39 to MAX/MIN and 17 to RCO.
		layout: [
			'B', 'QB', 'QA', 'CTEN', 'DU', 'QC', 'QD', 'GND',
			'D', 'C', 'LOAD', 'MAXMIN', 'RCO', 'CLK', 'A', 'VCC'
		],
		blocks: oneClockUpDown(false, { q: 31e-9, maxmin: 8e-9, rco: 17e-9 })
	},
	{
		id: '74192',
		// The 74193's legs, counting to nine. TI CD74HC192: 18 ns from a clock to
		// Q and 10 to a carry or borrow, typical at 5 V into 15 pF.
		layout: [
			'B', 'QB', 'QA', 'DOWN', 'UP', 'QC', 'QD', 'GND',
			'D', 'C', 'LOAD', 'CO', 'BO', 'CLR', 'A', 'VCC'
		],
		blocks: [
			{ kind: 'nand', inputs: ['UP', 'counting_down'], output: 'counting_up' },
			{ kind: 'nand', inputs: ['DOWN', 'counting_up'], output: 'counting_down' },
			{ kind: 'and', inputs: ['UP', 'DOWN'], output: 'edge' },
			{ kind: 'not', inputs: ['LOAD'], output: 'load' },
			{ kind: 'not', inputs: ['CLR'], output: 'CLRn' },
			// Going up B skips nine, and D turns at seven and at nine.
			{ kind: 'and', inputs: ['QA', 'QDn'], output: 'up_b' },
			{ kind: 'and', inputs: ['QA', 'QB'], output: 'up_c' },
			{ kind: 'and', inputs: ['QA', 'QB', 'QC'], output: 'seven' },
			{ kind: 'and', inputs: ['QA', 'QD'], output: 'ninth' },
			{ kind: 'or', inputs: ['seven', 'ninth'], output: 'up_d' },
			// Going down nothing turns at zero but A and D, which makes nine.
			{ kind: 'or', inputs: ['QB', 'QC', 'QD'], output: 'above' },
			{ kind: 'and', inputs: ['QAn', 'above'], output: 'down_b' },
			{ kind: 'or', inputs: ['QC', 'QD'], output: 'high' },
			{ kind: 'and', inputs: ['QAn', 'QBn', 'high'], output: 'down_c' },
			{ kind: 'and', inputs: ['QAn', 'QBn', 'QCn'], output: 'down_d' },
			...(['b', 'c', 'd'] as const).flatMap((bit): ChipBlock[] => [
				{ kind: 'and', inputs: ['counting_up', `up_${bit}`], output: `rise_${bit}` },
				{ kind: 'and', inputs: ['counting_down', `down_${bit}`], output: `fall_${bit}` },
				{ kind: 'or', inputs: [`rise_${bit}`, `fall_${bit}`], output: `turn_${bit}` },
				{ kind: 'xor', inputs: [`Q${bit.toUpperCase()}`, `turn_${bit}`], output: `next_${bit}` }
			]),
			...(['A', 'B', 'C', 'D'] as const).flatMap((bit): ChipBlock[] => [
				...asyncLoad(`ld${bit}`, 'load', bit, 'CLR'),
				{
					kind: 'dff',
					clock: 'edge',
					data: bit === 'A' ? 'QAn' : `next_${bit.toLowerCase()}`,
					reset: `ld${bit}_rst`,
					preset: `ld${bit}_pre`,
					q: `Q${bit}`,
					qn: `Q${bit}n`,
					delay: 18e-9
				}
			]),
			{ kind: 'not', inputs: ['UP'], output: 'up_low' },
			{ kind: 'not', inputs: ['DOWN'], output: 'down_low' },
			{ kind: 'and', inputs: ['QA', 'QBn', 'QCn', 'QD'], output: 'nine' },
			{ kind: 'and', inputs: ['QAn', 'QBn', 'QCn', 'QDn'], output: 'zero' },
			{ kind: 'nand', inputs: ['up_low', 'nine'], output: 'CO', delay: 10e-9 },
			{ kind: 'nand', inputs: ['down_low', 'zero'], output: 'BO', delay: 10e-9 }
		]
	},
	{
		id: '74240',
		// The 74244's legs, turning each bit over. TI SN74HC240, SCLS128H: 10 ns at 4.5 V.
		layout: [
			'1OE', '1A1', '2Y4', '1A2', '2Y3', '1A3', '2Y2', '1A4', '2Y1', 'GND',
			'2A1', '1Y4', '2A2', '1Y3', '2A3', '1Y2', '2A4', '1Y1', '2OE', 'VCC'
		],
		blocks: [1, 2].flatMap((bank) => [
			{ kind: 'not' as const, inputs: [`${bank}OE`], output: `${bank}on` },
			...[1, 2, 3, 4].flatMap((n): ChipBlock[] => [
				{ kind: 'not', inputs: [`${bank}A${n}`], output: `${bank}i${n}` },
				{ kind: 'tristate', inputs: [`${bank}i${n}`], enable: `${bank}on`, output: `${bank}Y${n}`, delay: 10e-9 }
			])
		])
	},
	{
		id: '74257',
		// The 74157 that lets go of its outputs while G is high. TI SN74HC257,
		// SCLS224C: 10 ns at 4.5 V.
		layout: [
			'S', '1A', '1B', '1Y', '2A', '2B', '2Y', 'GND',
			'3Y', '3B', '3A', '4Y', '4B', '4A', 'G', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['S'], output: 'sn' },
			{ kind: 'not', inputs: ['G'], output: 'drive' },
			...[1, 2, 3, 4].flatMap((n): ChipBlock[] => [
				{ kind: 'and', inputs: ['sn', `${n}A`], output: `${n}pa` },
				{ kind: 'and', inputs: ['S', `${n}B`], output: `${n}pb` },
				{ kind: 'or', inputs: [`${n}pa`, `${n}pb`], output: `${n}m` },
				{ kind: 'tristate', inputs: [`${n}m`], enable: 'drive', output: `${n}Y`, delay: 10e-9 }
			])
		]
	},
	{
		id: '74574',
		// The 74374 with every input across from its output. TI SN74HC574,
		// SCLS148H: 28 ns from CLK at 4.5 V.
		layout: [
			'OE', '1D', '2D', '3D', '4D', '5D', '6D', '7D', '8D', 'GND',
			'CLK', '8Q', '7Q', '6Q', '5Q', '4Q', '3Q', '2Q', '1Q', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['OE'], output: 'drive' },
			...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n): ChipBlock[] => [
				{ kind: 'dff', clock: 'CLK', data: `${n}D`, q: `f${n}q`, qn: `f${n}qn` },
				{ kind: 'tristate', inputs: [`f${n}q`], enable: 'drive', output: `${n}Q`, delay: 28e-9 }
			])
		]
	},
	// TI CD4072B and CD4075B, SCHS056D; CD4073B and CD4082B, SCHS057C.
	{ id: '4072', ...cmosDual4('or') },
	{ id: '4073', ...cmosTriple3('and') },
	{ id: '4075', ...cmosTriple3('or') },
	{ id: '4082', ...cmosDual4('and') },
	{
		id: '4015',
		// Two of them, each with its own clock and reset. TI CD4015B, SCHS025D:
		// 160 ns from the clock and 200 from reset, at 5 V.
		layout: [
			'2CLK', '2Q4', '1Q3', '1Q2', '1Q1', '1RST', '1D', 'VSS',
			'1CLK', '1Q4', '2Q3', '2Q2', '2Q1', '2RST', '2D', 'VDD'
		],
		blocks: [1, 2].flatMap((n) =>
			shiftChain(
				[1, 2, 3, 4].map((bit) => `${n}Q${bit}`),
				`${n}D`,
				`${n}CLK`,
				() => ({ reset: `${n}RST` })
			).map((stage): ChipBlock => ({ ...stage, delay: 160e-9 }))
		)
	},
	{
		id: '4020',
		// Q2 and Q3 have no leg. TI CD4020B, SCHS030D: 180 ns to Q1, then 100 a stage.
		layout: [
			'Q12', 'Q13', 'Q14', 'Q6', 'Q5', 'Q7', 'Q4', 'VSS',
			'Q1', 'CLK', 'RST', 'Q9', 'Q8', 'Q10', 'Q11', 'VDD'
		],
		blocks: ripple(14, 180e-9, 100e-9)
	},
	{
		id: '4024',
		// TI CD4024B, SCHS030D.
		layout: ['CLK', 'RST', 'Q7', 'Q6', 'Q5', 'Q4', 'VSS', 'NC1', 'Q3', 'NC2', 'Q2', 'Q1', 'NC3', 'VDD'],
		blocks: ripple(7, 180e-9, 100e-9)
	},
	{
		id: '4029',
		// BD high counts to fifteen and low to nine; UD high counts up. TI
		// CD4029B, SCHS034C: 250 ns to Q and 280 to carry out, at 5 V.
		layout: [
			'PE', 'Q4', 'J4', 'J1', 'CI', 'Q1', 'CO', 'VSS',
			'BD', 'UD', 'Q2', 'J2', 'J3', 'Q3', 'CLK', 'VDD'
		],
		blocks: upDown('BD', 'J', { q: 250e-9, carry: 30e-9 })
	},
	{
		id: '4510',
		// TI CD4510B, SCHS071B: 200 ns to Q and 240 to carry out, at 5 V.
		layout: [
			'PE', 'Q4', 'P4', 'P1', 'CI', 'Q1', 'CO', 'VSS',
			'RST', 'UD', 'Q2', 'P2', 'P3', 'Q3', 'CLK', 'VDD'
		],
		blocks: upDown('decade', 'P', { q: 200e-9, carry: 40e-9 }, 'RST')
	},
	{
		id: '4516',
		// TI CD4516B, SCHS071B.
		layout: [
			'PE', 'Q4', 'P4', 'P1', 'CI', 'Q1', 'CO', 'VSS',
			'RST', 'UD', 'Q2', 'P2', 'P3', 'Q3', 'CLK', 'VDD'
		],
		blocks: upDown('binary', 'P', { q: 200e-9, carry: 40e-9 }, 'RST')
	},
	{
		id: '4518',
		layout: DUAL_COUNTER,
		blocks: [1, 2].flatMap((n) => cmosCounterHalf(n, true))
	},
	{
		id: '4520',
		layout: DUAL_COUNTER,
		blocks: [1, 2].flatMap((n) => cmosCounterHalf(n, false))
	},
	{
		id: '4514',
		// The selected output is high. The latches follow D1 to D4 while STB is
		// high and hold as it falls; INH takes every output low. TI CD4514B,
		// SCHS074A: 485 ns from data and 250 from INH, at 5 V.
		layout: [
			'STB', 'D1', 'D2', 'S7', 'S6', 'S5', 'S4', 'S3', 'S1', 'S2', 'S0', 'VSS',
			'S13', 'S12', 'S15', 'S14', 'S9', 'S8', 'S11', 'S10', 'D3', 'D4', 'INH', 'VDD'
		],
		wide: true,
		blocks: [
			...[1, 2, 3, 4].flatMap((n): ChipBlock[] => [
				...latch(`l${n}`, `D${n}`, 'STB', `l${n}q`),
				{ kind: 'buffer', inputs: [`l${n}q`], output: `b${n}`, delay: 235e-9 },
				{ kind: 'not', inputs: [`b${n}`], output: `b${n}n` }
			]),
			{ kind: 'not', inputs: ['INH'], output: 'on' },
			...[0, 1, 2, 3].flatMap((k): ChipBlock[] => [
				{ kind: 'and', inputs: [k & 1 ? 'b1' : 'b1n', k & 2 ? 'b2' : 'b2n'], output: `low${k}` },
				{ kind: 'and', inputs: [k & 1 ? 'b3' : 'b3n', k & 2 ? 'b4' : 'b4n'], output: `high${k}` }
			]),
			...Array.from({ length: 16 }, (_, k): ChipBlock => ({
				kind: 'and',
				inputs: [`low${k & 3}`, `high${k >> 2}`, 'on'],
				output: `S${k}`,
				delay: 250e-9
			}))
		]
	},
	{
		id: '4543',
		// The latches follow while LD is high. PH turns every segment over: low
		// for a common cathode, high for a common anode, and the backplane's
		// square wave for a liquid crystal. Unlike the 4511, its 6 has a top bar
		// and its 9 a bottom one. TI CD4543B, SCHS086D: 550 ns at 5 V.
		layout: [
			'LD', 'C', 'B', 'D', 'A', 'PH', 'BI', 'VSS',
			'a', 'b', 'c', 'd', 'e', 'g', 'f', 'VDD'
		],
		blocks: [
			...latch('la', 'A', 'LD', 'qa'),
			...latch('lb', 'B', 'LD', 'qb'),
			...latch('lc', 'C', 'LD', 'qc'),
			...latch('ld', 'D', 'LD', 'qd'),
			...bcd7seg('qa', 'qb', 'qc', 'qd'),
			{ kind: 'and', inputs: ['seg_an', 'qb', 'qc', 'seg_dn'], output: 'six' },
			{ kind: 'and', inputs: ['qa', 'seg_bn', 'seg_cn', 'qd'], output: 'nine' },
			{ kind: 'or', inputs: ['sa', 'six'], output: 'full_a' },
			{ kind: 'or', inputs: ['sd', 'nine'], output: 'full_d' },
			{ kind: 'or', inputs: ['qb', 'qc'], output: 'over' },
			{ kind: 'nand', inputs: ['qd', 'over'], output: 'digit' },
			{ kind: 'not', inputs: ['BI'], output: 'shown' },
			...['a', 'b', 'c', 'd', 'e', 'f', 'g'].flatMap((seg): ChipBlock[] => [
				{
					kind: 'and',
					inputs: ['shown', 'digit', seg === 'a' || seg === 'd' ? `full_${seg}` : `s${seg}`],
					output: `k${seg}`
				},
				{ kind: 'xor', inputs: [`k${seg}`, 'PH'], output: seg, delay: 550e-9 }
			])
		]
	},
	{
		id: '7442',
		// The output D to A name goes low; the six codes past nine leave all high.
		// TI SN74LS42, SDLS109.
		layout: [
			'Y0', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6', 'GND',
			'Y7', 'Y8', 'Y9', 'D', 'C', 'B', 'A', 'VCC'
		],
		blocks: [
			...['A', 'B', 'C', 'D'].map((pin): ChipBlock => ({ kind: 'not', inputs: [pin], output: `${pin}n` })),
			...Array.from({ length: 10 }, (_, n): ChipBlock => ({
				kind: 'nand',
				inputs: ['A', 'B', 'C', 'D'].map((pin, bit) => ((n >> bit) & 1 ? pin : `${pin}n`)),
				output: `Y${n}`
			}))
		]
	},
	{
		id: '7492',
		// The 7493's legs, with QB to QD counting to six: B and C go round three
		// states and D halves them. Falling edges, as on the 7490. TI SN74LS92,
		// SDLS940A: about 11 ns a stage.
		layout: [
			'CKB', 'NC1', 'NC2', 'NC3', 'VCC', 'R01', 'R02',
			'QD', 'QC', 'GND', 'QB', 'QA', 'NC4', 'CKA'
		],
		blocks: [
			{ kind: 'and', inputs: ['R01', 'R02'], output: 'zero' },
			{ kind: 'not', inputs: ['CKA'], output: 'cka_fall' },
			{ kind: 'not', inputs: ['CKB'], output: 'ckb_fall' },
			{ kind: 'dff', clock: 'cka_fall', data: 'qan', reset: 'zero', q: 'QA', qn: 'qan', delay: 11e-9 },
			{ kind: 'and', inputs: ['qbn', 'qcn'], output: 'db' },
			{ kind: 'dff', clock: 'ckb_fall', data: 'db', reset: 'zero', q: 'QB', qn: 'qbn', delay: 11e-9 },
			{ kind: 'dff', clock: 'ckb_fall', data: 'QB', reset: 'zero', q: 'QC', qn: 'qcn', delay: 11e-9 },
			// C falling is C-bar rising.
			{ kind: 'dff', clock: 'qcn', data: 'qdn', reset: 'zero', q: 'QD', qn: 'qdn', delay: 11e-9 }
		]
	},
	{
		id: '74147',
		// Inputs and outputs are active low, and the highest input held wins: nine
		// down reads 0110. With none held all four outputs are high, which is zero.
		// TI CD74HC147, SCHS149G.
		layout: [
			'I4', 'I5', 'I6', 'I7', 'I8', 'A2', 'A1', 'GND',
			'A0', 'I9', 'I1', 'I2', 'I3', 'A3', 'NC1', 'VCC'
		],
		blocks: [
			...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n): ChipBlock => ({ kind: 'not', inputs: [`I${n}`], output: `on${n}` })),
			{ kind: 'nor', inputs: ['on9', 'on8'], output: 'A3' },
			// An input that is not held reads high, so "not held" is the pin itself.
			{ kind: 'or', inputs: ['on7', 'on6', 'on5', 'on4'], output: 'upper' },
			{ kind: 'nand', inputs: ['I8', 'I9', 'upper'], output: 'A2' },
			{ kind: 'or', inputs: ['on3', 'on2'], output: 'two_three' },
			{ kind: 'and', inputs: ['I5', 'I4', 'two_three'], output: 'under' },
			{ kind: 'or', inputs: ['on7', 'on6', 'under'], output: 'twos' },
			{ kind: 'nand', inputs: ['I8', 'I9', 'twos'], output: 'A1' },
			// The odd inputs, each only while no even one above it is held.
			{ kind: 'and', inputs: ['I2', 'on1'], output: 'k1' },
			{ kind: 'or', inputs: ['on3', 'k1'], output: 'k3' },
			{ kind: 'and', inputs: ['I4', 'k3'], output: 'k4' },
			{ kind: 'or', inputs: ['on5', 'k4'], output: 'k5' },
			{ kind: 'and', inputs: ['I6', 'k5'], output: 'k6' },
			{ kind: 'or', inputs: ['on7', 'k6'], output: 'k7' },
			{ kind: 'and', inputs: ['I8', 'k7'], output: 'k8' },
			{ kind: 'nor', inputs: ['on9', 'k8'], output: 'A0' }
		]
	},
	{
		id: '74155',
		// Two 2-to-4 decoders on one address. The first is picked by 1C high and
		// 1G low, the second by 2C and 2G both low, so tying 1C to 2C and 1G to 2G
		// makes one 3-to-8. TI SN74LS155A, SDLS057.
		layout: [
			'1C', '1G', 'B', '1Y3', '1Y2', '1Y1', '1Y0', 'GND',
			'2Y0', '2Y1', '2Y2', '2Y3', 'A', '2G', '2C', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['A'], output: 'an' },
			{ kind: 'not', inputs: ['B'], output: 'bn' },
			{ kind: 'not', inputs: ['1G'], output: '1gn' },
			{ kind: 'and', inputs: ['1C', '1gn'], output: 'en1' },
			{ kind: 'nor', inputs: ['2C', '2G'], output: 'en2' },
			...[1, 2].flatMap((half) =>
				[0, 1, 2, 3].map((n): ChipBlock => ({
					kind: 'nand',
					inputs: [`en${half}`, n & 1 ? 'A' : 'an', n & 2 ? 'B' : 'bn'],
					output: `${half}Y${n}`
				}))
			)
		]
	},
	{
		id: '74160',
		// The 74161 counting to nine. TI SN74LS160A, SDLS060.
		layout: [
			'CLR', 'CLK', 'A', 'B', 'C', 'D', 'ENP', 'GND',
			'LOAD', 'ENT', 'QD', 'QC', 'QB', 'QA', 'RCO', 'VCC'
		],
		blocks: presettable('async', true),
		caveat:
			'Clear is asynchronous, as on the 74160. The 74162 has a synchronous clear.'
	},
	{
		id: '74162',
		// The 74163 counting to nine. TI SN74LS162A, SDLS060.
		layout: [
			'CLR', 'CLK', 'A', 'B', 'C', 'D', 'ENP', 'GND',
			'LOAD', 'ENT', 'QD', 'QC', 'QB', 'QA', 'RCO', 'VCC'
		],
		blocks: presettable('sync', true)
	},
	{
		id: '74173',
		// Four bits that take D on the edge while both E pins are low, and hold
		// otherwise. MR high clears them whatever the clock does, and either OE
		// high lets go of the outputs. TI CD74HC173, SCHS158F.
		layout: [
			'OE1', 'OE2', 'Q0', 'Q1', 'Q2', 'Q3', 'CLK', 'GND',
			'E1', 'E2', 'D3', 'D2', 'D1', 'D0', 'MR', 'VCC'
		],
		blocks: [
			{ kind: 'nor', inputs: ['E1', 'E2'], output: 'load' },
			{ kind: 'not', inputs: ['load'], output: 'keep' },
			{ kind: 'nor', inputs: ['OE1', 'OE2'], output: 'on' },
			...[0, 1, 2, 3].flatMap((n): ChipBlock[] => [
				{ kind: 'and', inputs: ['load', `D${n}`], output: `new${n}` },
				{ kind: 'and', inputs: ['keep', `s${n}`], output: `old${n}` },
				{ kind: 'or', inputs: [`new${n}`, `old${n}`], output: `d${n}` },
				{ kind: 'dff', clock: 'CLK', data: `d${n}`, reset: 'MR', q: `s${n}`, qn: `s${n}n` },
				{ kind: 'tristate', inputs: [`s${n}`], enable: 'on', output: `Q${n}` }
			])
		]
	},
	{
		id: '74181',
		// M high picks one of sixteen logic functions of A and B, and M low one of
		// sixteen arithmetic ones, both by S3 to S0. In the sheet's terms for each
		// bit, E and D are the two halves of the function: their XOR is the sum
		// without the carry, and the carry into the next bit is E, or D with the
		// carry into this one. G and P are the same for all four, for a 74182.
		// TI SN74LS181, SDLS136.
		wide: true,
		layout: [
			'B0', 'A0', 'S3', 'S2', 'S1', 'S0', 'Cn', 'M', 'F0', 'F1', 'F2', 'GND',
			'F3', 'AEQB', 'P', 'Cn4', 'G', 'B3', 'A3', 'B2', 'A2', 'B1', 'A1', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['M'], output: 'arithmetic' },
			...[0, 1, 2, 3].flatMap((n): ChipBlock[] => {
				const carry = n === 0 ? 'Cn' : `c${n}`;
				return [
					{ kind: 'not', inputs: [`B${n}`], output: `bn${n}` },
					{ kind: 'and', inputs: [`B${n}`, 'S0'], output: `e1_${n}` },
					{ kind: 'and', inputs: [`bn${n}`, 'S1'], output: `e2_${n}` },
					{ kind: 'nor', inputs: [`A${n}`, `e1_${n}`, `e2_${n}`], output: `E${n}` },
					{ kind: 'and', inputs: [`A${n}`, `bn${n}`, 'S2'], output: `d1_${n}` },
					{ kind: 'and', inputs: [`A${n}`, `B${n}`, 'S3'], output: `d2_${n}` },
					{ kind: 'nor', inputs: [`d1_${n}`, `d2_${n}`], output: `D${n}` },
					{ kind: 'xor', inputs: [`E${n}`, `D${n}`], output: `x${n}` },
					{ kind: 'and', inputs: ['arithmetic', carry], output: `k${n}` },
					{ kind: 'xnor', inputs: [`x${n}`, `k${n}`], output: `F${n}` },
					...(n < 3
						? [
								{ kind: 'and' as const, inputs: [`D${n}`, carry], output: `dc${n}` },
								{ kind: 'or' as const, inputs: [`E${n}`, `dc${n}`], output: `c${n + 1}` }
							]
						: [])
				];
			}),
			{ kind: 'and', inputs: ['D3', 'E2'], output: 'g2' },
			{ kind: 'and', inputs: ['D3', 'D2', 'E1'], output: 'g1' },
			{ kind: 'and', inputs: ['D3', 'D2', 'D1', 'E0'], output: 'g0' },
			{ kind: 'or', inputs: ['E3', 'g2', 'g1', 'g0'], output: 'generate' },
			{ kind: 'not', inputs: ['generate'], output: 'G' },
			{ kind: 'and', inputs: ['D3', 'D2', 'D1', 'D0'], output: 'propagate' },
			{ kind: 'not', inputs: ['propagate'], output: 'P' },
			{ kind: 'and', inputs: ['propagate', 'Cn'], output: 'through' },
			{ kind: 'or', inputs: ['generate', 'through'], output: 'Cn4' },
			// Open collector: let go while all four F are high, pulled low otherwise.
			{ kind: 'and', inputs: ['F0', 'F1', 'F2', 'F3'], output: 'ones' },
			{ kind: 'not', inputs: ['ones'], output: 'differ' },
			{ kind: 'tristate', inputs: ['ones'], enable: 'differ', output: 'AEQB' }
		],
		optional: ['AEQB', 'P', 'G', 'Cn4'],
		caveat:
			'A = B is open collector: give it a pull-up resistor. With active-high data, Cn high means no carry in.'
	},
	{
		id: '74190',
		// The 74191 counting in tens. TI SN74LS190, SDLS072: at 5 V, 20 ns from
		// CLK to Q, 32 to MAX/MIN and 15 to RCO.
		layout: [
			'B', 'QB', 'QA', 'CTEN', 'DU', 'QC', 'QD', 'GND',
			'D', 'C', 'LOAD', 'MAXMIN', 'RCO', 'CLK', 'A', 'VCC'
		],
		blocks: oneClockUpDown(true, { q: 20e-9, maxmin: 12e-9, rco: 15e-9 })
	},
	{
		id: '74241',
		// The 74244's legs, but the second bank is on while pin 19 is high: tie it
		// to pin 1 and the chip passes one bank or the other. TI SN74LS241,
		// SDLS144D.
		layout: [
			'1G', '1A1', '2Y4', '1A2', '2Y3', '1A3', '2Y2', '1A4', '2Y1', 'GND',
			'2A1', '1Y4', '2A2', '1Y3', '2A3', '1Y2', '2A4', '1Y1', '2G', 'VCC'
		],
		blocks: [
			{ kind: 'not', inputs: ['1G'], output: '1on' },
			...[1, 2].flatMap((bank) =>
				[1, 2, 3, 4].map((n): ChipBlock => ({
					kind: 'tristate',
					inputs: [`${bank}A${n}`],
					enable: bank === 1 ? '1on' : '2G',
					output: `${bank}Y${n}`
				}))
			)
		]
	},
	{
		id: '4008',
		// onsemi MC14008B, pin for pin the CD4008B.
		layout: [
			'A4', 'B3', 'A3', 'B2', 'A2', 'B1', 'A1', 'VSS',
			'CIN', 'S1', 'S2', 'S3', 'S4', 'COUT', 'B4', 'VDD'
		],
		blocks: adder('CIN', 'COUT'),
		caveat:
			'The carry ripples here. The real part has look-ahead carry, so its carry out is faster.'
	},
	{
		id: '4022',
		// The 4017 with four stages: one of eight outputs high at a time, and CO
		// high for counts 0 to 3. TI CD4022B, SCHS027C.
		layout: [
			'Q1', 'Q0', 'Q2', 'Q5', 'Q6', 'NC1', 'Q3', 'VSS',
			'NC2', 'Q7', 'Q4', 'CO', 'INH', 'CLK', 'RST', 'VDD'
		],
		blocks: [
			{ kind: 'not', inputs: ['INH'], output: 'enabled' },
			{ kind: 'and', inputs: ['CLK', 'enabled'], output: 'tick' },
			...shiftChain(['j0', 'j1', 'j2', 'j3'], 'j3n', 'tick', () => ({ reset: 'RST' })),
			...(
				[
					['j0n', 'j3n'], ['j0', 'j1n'], ['j1', 'j2n'], ['j2', 'j3n'],
					['j0', 'j3'], ['j0n', 'j1'], ['j1n', 'j2'], ['j2n', 'j3']
				] as const
			).map((inputs, n): ChipBlock => ({ kind: 'and', inputs, output: `Q${n}` })),
			{ kind: 'buffer', inputs: ['j3n'], output: 'CO' }
		],
		caveat:
			'The real part returns to the eight-state sequence from any start state. This model starts at zero and stays in the sequence.'
	},
	{
		id: '4033',
		// The 4026 with ripple blanking in place of its display enable: with RBI
		// low a zero is dark and pulls RBO low, so chained from the leftmost digit
		// down, leading zeros stay off. LT high lights all seven bars. TI CD4033B,
		// SCHS031B.
		layout: [
			'CLK', 'INH', 'RBI', 'RBO', 'CO', 'f', 'g', 'VSS',
			'd', 'a', 'e', 'b', 'c', 'LT', 'RST', 'VDD'
		],
		blocks: [
			...johnsonDigit(),
			{ kind: 'not', inputs: ['RBI'], output: 'blanking' },
			{ kind: 'nand', inputs: ['blanking', 'n0'], output: 'RBO' },
			...SEGMENTS.flatMap((seg): ChipBlock[] => [
				{ kind: 'and', inputs: ['RBO', `s${seg}`], output: `k${seg}` },
				{ kind: 'or', inputs: [`k${seg}`, 'LT'], output: seg, delay: 350e-9 }
			]),
			{ kind: 'buffer', inputs: ['j4n'], output: 'CO', delay: 250e-9 }
		],
		optional: ['RBO', 'CO'],
		caveat:
			'The real part returns to the ten-state sequence from any start state. This model starts at zero and stays in the sequence.'
	},
	{
		id: '4035',
		// PS high takes P1 to P4 on the edge; low shifts, with J and K-bar (KN)
		// into the first stage, which tied together are a D input. TC low gives the
		// outputs inverted, at once. TI CD4035B, SCHS038C.
		layout: [
			'Q1', 'TC', 'KN', 'J', 'RST', 'CLK', 'PS', 'VSS',
			'P1', 'P2', 'P3', 'P4', 'Q4', 'Q3', 'Q2', 'VDD'
		],
		blocks: [
			{ kind: 'and', inputs: ['J', 's1n'], output: 'set' },
			{ kind: 'and', inputs: ['KN', 's1'], output: 'stay' },
			{ kind: 'or', inputs: ['set', 'stay'], output: 'serial' },
			{ kind: 'not', inputs: ['PS'], output: 'shift' },
			...[1, 2, 3, 4].flatMap((n): ChipBlock[] => [
				{ kind: 'and', inputs: ['shift', n === 1 ? 'serial' : `s${n - 1}`], output: `next${n}` },
				{ kind: 'and', inputs: ['PS', `P${n}`], output: `load${n}` },
				{ kind: 'or', inputs: [`next${n}`, `load${n}`], output: `d${n}` },
				{ kind: 'dff', clock: 'CLK', data: `d${n}`, reset: 'RST', q: `s${n}`, qn: `s${n}n` },
				{ kind: 'xnor', inputs: [`s${n}`, 'TC'], output: `Q${n}` }
			])
		]
	},
	{
		id: '4043',
		// Four set-reset latches, set and reset high, and set winning. The outputs
		// are let go while EN is low. TI CD4043B, SCHS041D.
		layout: [
			'Q4', 'Q1', 'R1', 'S1', 'EN', 'S2', 'R2', 'VSS',
			'Q2', 'Q3', 'R3', 'S3', 'NC1', 'S4', 'R4', 'VDD'
		],
		blocks: [1, 2, 3, 4].flatMap((n): ChipBlock[] => [
			...setReset(`l${n}`, `S${n}`, `R${n}`, `l${n}q`, 'set'),
			{ kind: 'tristate', inputs: [`l${n}q`], enable: 'EN', output: `Q${n}` }
		])
	},
	{
		id: '4044',
		// The 4043 with set and reset low, reset winning, and other legs. TI
		// CD4044B, SCHS041D.
		layout: [
			'Q4', 'NC1', 'S1', 'R1', 'EN', 'R2', 'S2', 'VSS',
			'Q2', 'Q3', 'S3', 'R3', 'Q1', 'R4', 'S4', 'VDD'
		],
		blocks: [1, 2, 3, 4].flatMap((n): ChipBlock[] => [
			{ kind: 'not', inputs: [`S${n}`], output: `set${n}` },
			{ kind: 'not', inputs: [`R${n}`], output: `clr${n}` },
			...setReset(`l${n}`, `set${n}`, `clr${n}`, `l${n}q`, 'reset'),
			{ kind: 'tristate', inputs: [`l${n}q`], enable: 'EN', output: `Q${n}` }
		])
	},
	{
		id: '4063',
		// The 7485's legs. Equal words pass the cascade inputs through: tie EQin
		// high and the other two low for one chip. TI CD4063B, SCHS050C.
		layout: [
			'B3', 'LTin', 'EQin', 'GTin', 'GTout', 'EQout', 'LTout', 'VSS',
			'B0', 'A0', 'B1', 'A1', 'A2', 'B2', 'A3', 'VDD'
		],
		blocks: [
			...magnitude(),
			{ kind: 'and', inputs: ['same', 'GTin'], output: 'cascade_gt' },
			{ kind: 'and', inputs: ['same', 'LTin'], output: 'cascade_lt' },
			{ kind: 'or', inputs: ['greater', 'cascade_gt'], output: 'GTout' },
			{ kind: 'or', inputs: ['less', 'cascade_lt'], output: 'LTout' },
			{ kind: 'and', inputs: ['same', 'EQin'], output: 'EQout' }
		]
	},
	{
		id: '4078',
		// One gate of eight, out both ways: K is the OR and J the NOR. TI CD4078B,
		// SCHS059C.
		layout: ['K', 'A', 'B', 'C', 'D', 'NC1', 'VSS', 'NC2', 'E', 'F', 'G', 'H', 'J', 'VDD'],
		blocks: [
			{ kind: 'or', inputs: ['A', 'B', 'C', 'D'], output: 'lo' },
			{ kind: 'or', inputs: ['E', 'F', 'G', 'H'], output: 'hi' },
			{ kind: 'or', inputs: ['lo', 'hi'], output: 'K' },
			{ kind: 'nor', inputs: ['lo', 'hi'], output: 'J' }
		],
		optional: ['J', 'K']
	},
	{
		id: '4503',
		// Six buffers: DISA high lets go of the first four and DISB of the last
		// two. TI CD4503B, SCHS068C.
		layout: [
			'DISA', 'D1', 'Q1', 'D2', 'Q2', 'D3', 'Q3', 'VSS',
			'Q4', 'D4', 'Q5', 'D5', 'Q6', 'D6', 'DISB', 'VDD'
		],
		blocks: [
			{ kind: 'not', inputs: ['DISA'], output: 'onA' },
			{ kind: 'not', inputs: ['DISB'], output: 'onB' },
			...[1, 2, 3, 4, 5, 6].map((n): ChipBlock => ({
				kind: 'tristate',
				inputs: [`D${n}`],
				enable: n <= 4 ? 'onA' : 'onB',
				output: `Q${n}`
			}))
		]
	}
];

export const CHIPS: readonly ChipDef[] = [
	...described([...LOGIC_CHIPS, ...MEMORY_CHIPS, ...ANALOG_CHIPS, ...MCU_CHIPS]),
	...BOARDS
];
