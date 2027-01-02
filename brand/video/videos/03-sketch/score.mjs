// A word of a sketch is changed, and the lights change. Nothing else is open.
import { compiled, near, on, pick, shown } from '../../kit/app.mjs';
import { text } from '../../kit/files.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

export default video({
	title: 'An Arduino sketch, in the browser',
	// Upright when the panels of the phone are settled.
	shapes: ['wide'],
	scenes: [
		scene(
			'change',
			{
				open: { example: 'breadboard-uno-ring' },
				say: ['Change the sketch.'],
				panels: { scopeOpen: false, right: 400 },
				heavy: true,
				chord: 'Dm',
				async before(app) {
					await shown(app, '3d');
					await pick(app, 'U1');
					// Once before, so that the compiler is in: the film does not show a download.
					await compiled(app, text('03-sketch/ring.ino'));
				}
			},
			(s) => {
				s.press(on.run);
				s.wait(0.5);
				s.look({ part: 'PX1' }, 1.9, 0.01);
				s.roll();
				s.wait(1.1);
				s.look(near(on.sketch, 0, 0), 1.35, 0.8);
				s.press(on.run, { travel: 0.4 });
				s.press(near(on.sketch, -20, -10), { travel: 0.5 });
				s.do((page, app) =>
					app.evaluate(() => {
						const box = document.activeElement;
						const at = box.value.indexOf('= RED') + 2;
						box.setSelectionRange(at, at + 3);
					})
				);
				s.wait(0.4);
				s.type('BLUE', 0.12);
				s.wait(0.4);
				s.say('Compile it.', 'Here, in the page.');
				s.press(on.compile, { travel: 0.5 });
				s.wait(0.6);
				s.until(on.compiled);
				s.sound('good');
				s.look(on.compiled, 1.6, 0.6);
				s.wait(1);
				s.say('Run it.');
				s.look(null, 1, 0.5);
				s.press(on.run, { travel: 0.4 });
				s.look({ part: 'PX1' }, 2.1, 1);
				s.wait(2);
			}
		),
		ending('Write, compile and run Arduino sketches here.')
	]
});
