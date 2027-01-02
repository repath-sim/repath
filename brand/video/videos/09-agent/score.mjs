// A session that took place, its mistake too: see session.mjs.
import { on } from '../../kit/app.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';
import { SESSION, drawn } from './session.mjs';

export default video({
	title: 'Ask an agent for a circuit',
	// Upright when the panels of the phone are settled.
	shapes: ['wide'],
	scenes: [
		scene(
			'session',
			{
				open: { circuit: drawn(1) },
				say: ['Ask an agent for a circuit.'],
				card: { name: 'Agent', props: { ask: 'Flash two LEDs in turn, twice a second.', calls: SESSION.slice(0, 6) } },
				screen: { box: [470, 112, 810, 608], size: [1000, 751] },
				panels: { scopeOpen: false },
				chord: 'Bb'
			},
			(s) => {
				const call = (i, sound, seconds) => {
					s.beat(`call-${i}`, sound);
					s.wait(seconds);
				};
				const open = (i) => s.do((page, app) => app.evaluate((circuit) => window.__inside.open({ circuit }), drawn(i)));
				const run = () => s.do((page, app) => on.run(app).evaluate((button) => button.click()));
				s.do((page, app) => app.evaluate(() => window.__inside.set({ selection: [] })));
				s.look(on.drawing, 1.15, 0.01);
				s.beat('ask', 'press');
				s.wait(1.2);
				call(0, 'bad', 1.4);
				s.say('repath says what is wrong.');
				call(1, 'tick', 1.5);
				s.say('It draws the circuit.');
				open(2);
				call(2, 'board', 1.3);
				run();
				s.say('It runs it, and measures.');
				s.wait(0.9);
				call(3, 'good', 2);
				open(4);
				call(4, 'tick', 0.8);
				run();
				s.say('Too slow.\u2002It changes two parts.');
				s.wait(0.8);
				call(5, 'good', 2.6);
			}
		),
		ending('repath is an MCP server too.')
	]
});
