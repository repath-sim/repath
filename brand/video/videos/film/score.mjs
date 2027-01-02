// The film that presents repath. What it does, each thing once, and quickly.
import { compiled, debugging, decoding, near, nearer, on, pick, place, readChecks, shown, spot, toBreadboard, wire } from '../../kit/app.mjs';
import { circuit, text } from '../../kit/files.mjs';
import { ending, opening } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';
import { SESSION, drawn } from '../09-agent/session.mjs';

const RING = text('03-sketch/ring.ino');
const COUNT = text('04-debug/count.ino');
const BOARD = { scopeOpen: false };
const in3d = (app) => shown(app, '3d');

/** One board of the five, for a beat or two. */
const board = (name, title, open, near, zoom, before = in3d) =>
	scene(name, { open, say: [title, 'Runs your program.'], panels: BOARD, before, heavy: true, chord: 'Bb' }, (s) => {
		s.press(on.run);
		s.hidePointer();
		s.look(near, zoom, 0.01);
		s.wait(0.3);
		s.roll();
		s.sound('word');
		s.look(near, zoom * 1.08, 1.15);
	});

export default video({
	title: 'repath',
	// Upright when the panels of the phone are settled.
	shapes: ['wide'],
	scenes: [
		opening,

		scene('draw', { open: { circuit: circuit('film/start') }, say: ['Draw a circuit.'], chord: 'Dm' }, (s) => {
			s.do((page, app) => app.evaluate(() => window.__inside.frame(1.5, [200, 220])));
			s.look(on.drawing, 1.5, 0.01);
			s.wait(0.1);
			s.roll();
			s.wait(0.2);
			place(s, 'res', { world: [200, 170] }, { travel: 0.4 });
			wire(s, { pin: 'V1.plus' }, { pin: 'R1.a' }, { reach: 0.3, travel: 0.35 });
			wire(s, { pin: 'R1.b' }, { pin: 'D1.anode' }, { reach: 0.3, travel: 0.35 });
			wire(s, { pin: 'D1.cathode' }, { pin: 'GND1.g' }, { reach: 0.3, travel: 0.45 });
			s.key('Escape');
			s.wait(0.2);
		}),

		scene('live', { open: { example: 'rc-lowpass' }, say: ['It runs as you watch.', 'Voltage is colour. Dots are current.'], chord: 'Bb' }, (s) => {
			s.wait(0.1);
			s.press(on.run, { travel: 0.45 });
			s.wait(0.7);
			s.press({ part: 'R1' }, { travel: 0.5 });
			s.wait(0.1);
			s.press(on.field('Resistance'), { travel: 0.5 });
			s.key('Control+a');
			s.type('0.2', 0.12);
			s.key('Enter');
			s.sound('good');
			s.move(near(on.plot, 60, 20), 0.5);
			s.wait(1.5);
		}),

		scene('board', { open: { example: 'ne555-blinker' }, say: ['One press.\u2002A breadboard.'], panels: BOARD, chord: 'C', heavy: true }, (s) => {
			s.wait(0.5);
			toBreadboard(s);
			s.wait(1.2);
			s.press(on.run, { travel: 0.5 });
			s.look(on.drawing, 1.25, 1.2);
			s.wait(0.9);
		}),

		scene('walk', { open: { example: 'breadboard-counter' }, say: ['Walk around it.'], panels: BOARD, before: in3d, chord: 'F', heavy: true }, (s) => {
			s.press(on.run);
			s.move(spot(0.3, 0.72), 0.3);
			s.look(on.drawing, 1.3, 0.01);
			s.wait(1);
			s.roll();
			s.drag(null, spot(0.66, 0.66), { travel: 2.6, button: 'right', quiet: true });
			s.also(() => s.wheel(-260, 1.4));
			s.drag(spot(0.64, 0.6), spot(0.47, 0.72), { reach: 0.25, travel: 1.5, button: 'right', quiet: true });
		}),

		scene(
			'sketch',
			{
				open: { example: 'breadboard-uno-ring' },
				say: ['Write the sketch.\u2002Run it here.', 'The Arduino compiler is in the page.'],
				panels: { scopeOpen: false, right: 400 },
				chord: 'Dm',
				heavy: true,
				async before(app) {
					await in3d(app);
					await pick(app, 'U1');
					// Once before, so that the compiler is in: the film does not show a download.
					await compiled(app, RING);
				}
			},
			(s) => {
				s.press(near(on.sketch, -20, -10), { travel: 0.4 });
				s.do((page, app) => app.evaluate(() => {
					const box = document.activeElement;
					const at = box.value.indexOf('= RED') + 2;
					box.setSelectionRange(at, at + 3);
				}));
				s.wait(0.25);
				s.type('BLUE', 0.09);
				s.wait(0.15);
				s.press(on.compile, { travel: 0.45 });
				s.wait(0.5);
				s.until(on.compiled);
				s.wait(0.35);
				s.press(on.run, { travel: 0.5 });
				s.sound('good');
				s.look({ part: 'PX1' }, 2.1, 1);
				s.wait(1.3);
			}
		),

		scene(
			'debug',
			{
				open: { example: 'breadboard-uno-blink' },
				say: ['Stop at a line.\u2002See every variable.'],
				panels: { scopeOpen: false, right: 400 },
				chord: 'Bb',
				heavy: true,
				async before(app) {
					await in3d(app);
					await debugging(app, 'U1', COUNT);
				}
			},
			(s) => {
				s.press(on.stopAt(8), { travel: 0.45 });
				s.press(on.goOn, { travel: 0.45 });
				s.until(on.line);
				s.do((page, app) => on.variable('blinks')(app).evaluate((row) => row.scrollIntoView({ block: 'end' })));
				s.look(near(on.line, 0, 39), 1.3, 0.6);
				for (let i = 0; i < 4; i++) {
					s.press(i ? null : on.over, { travel: 0.35 });
					s.wait(0.42);
				}
			}
		),

		// The instruments, one after the other, a beat or three each.
		scene('scope', { open: { circuit: circuit('06-scope/lissajous') }, say: ['An oscilloscope.'], panels: { scope: 300 }, chord: 'Gm' }, (s) => {
			s.press(on.run);
			s.wait(0.5);
			s.press(on.tool('xy'));
			s.hidePointer();
			s.wait(0.6);
			s.roll();
			s.sound('word');
			s.look(on.xy, 1.5, 2);
		}),
		scene('decode', { open: { example: 'uno-led-matrix' }, say: ['A logic analyzer.', 'SPI, I\u00b2C, UART: read for you.'], panels: { scope: 300 }, before: (app) => decoding(app, /SCK D13/, '100u'), chord: 'C' }, (s) => {
			s.press(on.run);
			s.hidePointer();
			s.wait(2);
			s.roll();
			s.sound('word');
			s.look(near(on.plot, 120, 0), 1.3, 1.4);
			s.wait(0.6);
		}),
		scene('tracer', { open: { circuit: circuit('07-bench/tracer') }, say: ['A curve tracer.'], panels: { scopeOpen: false, right: 400 }, before: (app) => pick(app, 'TR1'), chord: 'F' }, (s) => {
			s.wait(0.5);
			s.roll();
			s.sound('word');
			s.look(on.curves, 1.6, 1.7);
		}),
		scene('pattern', { open: { circuit: circuit('07-bench/pattern') }, say: ['A pattern generator.'], panels: BOARD, before: in3d, heavy: true, chord: 'Dm' }, (s) => {
			s.press(on.run);
			s.hidePointer();
			s.wait(0.4);
			s.roll();
			s.sound('word');
			s.look(on.drawing, 1.4, 1.7);
		}),
		scene('meter', { open: { example: 'breadboard-bench-filter' }, say: ['A multimeter.'], panels: BOARD, before: in3d, heavy: true, chord: 'Bb' }, (s) => {
			s.press(on.run);
			s.hidePointer();
			s.wait(10);
			s.roll();
			s.sound('word');
			s.look({ part: 'DMM1' }, 1.9, 1.7);
		}),

		scene('burn', { open: { circuit: circuit('08-faults/burn') }, say: ['33 \u03a9 is too little.\u2002It burns.'], panels: BOARD, before: in3d, heavy: true, chord: 'Gm' }, (s) => {
			s.move(on.run, 0.3);
			s.roll();
			s.press();
			s.hidePointer();
			s.look({ part: 'D2' }, 2.1, 0.9);
			s.sound('bad');
			s.wait(1.4);
		}),
		scene('floating', { open: { circuit: circuit('08-faults/floating') }, say: ['A floating pin.\u2002It tells you.'], panels: { ...BOARD, right: 300 }, before: in3d, heavy: true, chord: 'C' }, (s) => {
			s.press(on.run);
			s.wait(3.5);
			s.roll();
			s.sound('bad');
			readChecks(s, 1.7);
			s.wait(0.9);
		}),

		board('uno', 'Arduino Uno.', { example: 'breadboard-uno-stepper' }, { part: 'U1' }, 1.5),
		board('nano', 'Arduino Nano.', { example: 'breadboard-nano-dimmer' }, { part: 'U1' }, 1.5),
		board('mega', 'Arduino Mega.', { example: 'breadboard-mega-remote' }, { part: 'U1' }, 1.5),
		board('attiny', 'ATtiny85.', { example: 'breadboard-attiny-fade' }, { part: 'U1' }, 1.9),
		board('pico', 'Raspberry Pi Pico.', { example: 'pico-blink' }, { part: 'U1' }, 1.25, null),
		scene('parts', { open: { example: 'breadboard-counter' }, say: ['255 parts.'], panels: { scopeOpen: false, left: 330 }, before: in3d, heavy: true, chord: 'F' }, (s) => {
			s.move(on.palette, 0.01);
			s.hidePointer();
			s.look(on.palette, 1.5, 0.01);
			s.wait(0.1);
			s.roll();
			s.sound('word');
			s.wheel(3600, 2.3);
		}),

		scene(
			'phone',
			{
				open: { example: 'breadboard-uno-servo' },
				say: ['On your phone too.'],
				touch: true,
				screen: { device: 'phone', box: [450, 124, 380, 760], size: [390, 780] },
				tall: { screen: {} },
				async before(app) {
					await in3d(app);
					await nearer(app, 1.9);
				},
				heavy: true,
				chord: 'Dm'
			},
			(s) => {
				s.press(on.run, { travel: 0.4 });
				s.wait(0.3);
				s.drag(spot(0.3, 0.45), spot(0.75, 0.4), { reach: 0.4, travel: 1.5, quiet: true });
				s.wait(0.5);
			}
		),

		scene(
			'agent',
			{
				open: { circuit: drawn(1) },
				say: ['Or ask an agent.', 'It draws, runs and measures through MCP.'],
				card: { name: 'Agent', props: { ask: 'Flash two LEDs in turn.', calls: SESSION.slice(1, 4) } },
				screen: { box: [470, 112, 810, 608], size: [1000, 751] },
				panels: { scopeOpen: false, right: 0, left: 0 },
				tall: { card: null, screen: {} },
				chord: 'Bb'
			},
			(s) => {
				s.beat('ask', 'press');
				s.look(on.drawing, 1.15, 0.01);
				s.wait(0.9);
				s.beat('call-0', 'tick');
				s.wait(1);
				s.beat('call-1', 'board');
				s.do((page, app) => app.evaluate((circuit) => window.__inside.open({ circuit }), drawn(2)));
				s.wait(0.9);
				s.do((page, app) => on.run(app).evaluate((run) => run.click()));
				s.wait(1);
				s.beat('call-2', 'good');
				s.wait(1.5);
			}
		),

		scene('free', { card: { name: 'Say', props: { lines: ['No login.', 'No install.', 'Nothing tracked.', 'Open source.'] } }, foot: false, chord: 'C' }, (s) => {
			s.wait(0.1);
			for (let i = 0; i < 4; i++) {
				s.beat(`say-${i}`, 'word');
				s.wait(0.6);
			}
			s.wait(0.8);
		}),

		ending('Open it. Build a circuit.')
	]
});
