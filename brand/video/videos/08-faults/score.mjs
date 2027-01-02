// Mistakes that cost nothing here, and say what they are.
import { on, shown } from '../../kit/app.mjs';
import { circuit } from '../../kit/files.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

const setup = (name) => ({ open: { circuit: circuit(`08-faults/${name}`) }, panels: { scopeOpen: false, right: 280 }, before: (app) => shown(app, '3d'), heavy: true });

export default video({
	title: 'What breaks, and why',
	scenes: [
		scene('burn', { ...setup('burn'), say: ['330 \u03a9.\u2002And 33 \u03a9.'], chord: 'Gm' }, (s) => {
			s.move(on.run, 0.3);
			s.roll();
			s.press();
			s.hidePointer();
			s.look({ part: 'D2' }, 2.1, 1);
			s.sound('bad');
			s.say('33 \u03a9 is too little.\u2002It burns.');
			s.wait(2.4);
		}),
		scene('floating', { ...setup('floating'), say: ['The button is open.\u2002The LED is on.'], chord: 'C' }, (s) => {
			s.press(on.run);
			s.hidePointer();
			s.look({ part: 'D1' }, 1.9, 0.01);
			s.wait(3.5);
			s.roll();
			s.wait(1.6);
			s.say('A floating pin.\u2002It tells you.');
			s.sound('bad');
			s.look(on.checks, 1.9, 1);
			s.wait(2);
		}),
		scene('unpowered', { ...setup('unpowered'), say: ['Nothing lights.\u2002Why?'], chord: 'Bb' }, (s) => {
			s.hidePointer();
			s.wait(0.2);
			s.roll();
			s.look(on.drawing, 1.3, 1.5);
			s.say('The wrong rail.\u2002It tells you.');
			s.sound('bad');
			s.look(on.checks, 1.9, 1);
			s.wait(2);
		}),
		ending('Break it here first.')
	]
});
