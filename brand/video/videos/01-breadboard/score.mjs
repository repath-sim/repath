// The same circuit, drawn and built. One press each way, and it runs on.
import { on, toBreadboard, toSchematic } from '../../kit/app.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

export default video({
	title: 'One press to a breadboard',
	scenes: [
		scene('there-and-back', { open: { example: 'ne555-blinker' }, say: ['You drew this.'], panels: { scopeOpen: false }, heavy: true, chord: 'Dm' }, (s) => {
			s.look(on.drawing, 1.25, 0.01);
			s.move(on.breadboard, 0.9);
			s.look(null, 1, 0.5);
			s.say('One press.\u2002A breadboard.');
			toBreadboard(s, { travel: 0.2 });
			s.wait(1.5);
			s.press(on.in3d, { travel: 0.5, cue: 'board' });
			s.wait(1);
			s.press(on.run, { travel: 0.6 });
			s.say('It runs there too.');
			s.look(on.drawing, 1.35, 1.1);
			s.wait(2.2);
			s.look(null, 1, 0.6);
			s.say('One press back.');
			toSchematic(s, { travel: 0.5 });
			s.look(on.drawing, 1.25, 1);
			s.wait(2.4);
		}),
		ending('Draw it once. See it both ways.')
	]
});
