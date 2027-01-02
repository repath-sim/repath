// Two instruments that few people own.
import { on, pick, shown } from '../../kit/app.mjs';
import { circuit } from '../../kit/files.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

export default video({
	title: 'A curve tracer and a pattern generator',
	// Upright when the panels of the phone are settled.
	shapes: ['wide'],
	scenes: [
		scene('tracer', { open: { circuit: circuit('07-bench/tracer') }, say: ['What does this transistor do?'], panels: { scopeOpen: false, right: 440 }, before: (app) => pick(app, 'TR1'), chord: 'F' }, (s) => {
			s.look(on.drawing, 1.5, 0.01);
			s.roll();
			s.sound('word');
			s.wait(1.4);
			s.say('A curve tracer shows you.');
			s.look(on.curves, 1.9, 1.3);
			s.wait(1.2);
			s.sound('good');
			s.look(on.gain, 2.4, 0.9);
			s.wait(1.6);
		}),
		scene('pattern', { open: { circuit: circuit('07-bench/pattern') }, say: ['Eight lines.\u2002Your pattern.'], panels: { scopeOpen: false }, before: (app) => shown(app, '3d'), heavy: true, chord: 'Dm' }, (s) => {
			s.press(on.run);
			s.hidePointer();
			s.wait(0.4);
			s.roll();
			s.sound('word');
			s.look(on.drawing, 1.45, 3);
			s.wait(1.5);
		}),
		ending('The bench, without the bench.')
	]
});
