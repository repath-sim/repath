// A sketch that stops where you say, and tells what it knows.
import { debugging, near, on, shown } from '../../kit/app.mjs';
import { text } from '../../kit/files.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

export default video({
	title: 'Stop an Arduino at a line',
	// Upright when the panels of the phone are settled.
	shapes: ['wide'],
	scenes: [
		scene(
			'step',
			{
				open: { example: 'breadboard-uno-blink' },
				say: ['Stop the Arduino at a line.'],
				panels: { scopeOpen: false, right: 400 },
				heavy: true,
				chord: 'Bb',
				async before(app) {
					await shown(app, '3d');
					await debugging(app, 'U1', text('04-debug/count.ino'));
				}
			},
			(s) => {
				s.press(on.stopAt(8), { travel: 0.6 });
				s.press(on.goOn, { travel: 0.5 });
				s.until(on.line);
				s.sound('good');
				s.do((page, app) => on.variable('blinks')(app).evaluate((row) => row.scrollIntoView({ block: 'end' })));
				s.look(near(on.line, 0, 39), 1.3, 0.7);
				s.wait(1);
				s.say('Go on, a line at a time.');
				for (let i = 0; i < 5; i++) {
					s.press(i ? null : on.over, { travel: 0.4 });
					s.wait(0.6);
				}
				s.say('See each variable change.');
				for (let i = 0; i < 2; i++) {
					s.press(i ? null : on.goOn, { travel: 0.4 });
					s.wait(1.2);
				}
			}
		),
		ending('A debugger for your sketch. No board needed.')
	]
});
