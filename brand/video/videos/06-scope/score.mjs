// A scope that measures, adds, and draws one trace against another.
import { on, spot } from '../../kit/app.mjs';
import { circuit } from '../../kit/files.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

const panels = { scope: 330, left: 120 };

export default video({
	title: 'An oscilloscope in the browser',
	// Upright when the panels of the phone are settled.
	shapes: ['wide'],
	scenes: [
		scene('xy', { open: { circuit: circuit('06-scope/lissajous') }, say: ['300 Hz against 200 Hz.'], panels, chord: 'Gm' }, (s) => {
			s.press(on.run);
			s.wait(0.5);
			s.press(on.tool('xy'));
			s.hidePointer();
			s.roll();
			s.sound('word');
			s.look(on.xy, 1.6, 2.5);
			s.wait(1);
		}),
		scene('measure', { open: { example: 'rc-lowpass' }, say: ['It measures.'], panels: { ...panels, scope: 440 }, chord: 'Bb' }, (s) => {
			s.press(on.run);
			s.wait(1.5);
			s.roll();
			s.press(on.tool('measure'), { travel: 0.5 });
			s.look(spot(0.9, 0.8), 1.5, 1);
			s.wait(1.8);
		}),
		scene('math', { open: { example: 'rc-lowpass' }, say: ['It subtracts.', 'What is left is on the resistor.'], panels, chord: 'C' }, (s) => {
			s.press(on.run);
			s.wait(2);
			s.roll();
			s.press(on.tool('math'), { travel: 0.5 });
			s.look(on.plot, 1.25, 1);
			s.wait(1.8);
		}),
		ending('An oscilloscope for every circuit.')
	]
});
