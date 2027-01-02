// A breadboard with a back, two ends and an underside of wires.
import { on, shown, spot } from '../../kit/app.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

const setup = { open: { example: 'breadboard-counter' }, panels: { scopeOpen: false }, before: (app) => shown(app, '3d'), heavy: true };
const turn = { button: 'right', quiet: true };

export default video({
	title: 'Walk around your breadboard',
	scenes: [
		scene('round', { ...setup, say: ['Walk around your breadboard.'], chord: 'F' }, (s) => {
			s.press(on.run);
			s.move(spot(0.3, 0.66), 0.3);
			s.look(on.drawing, 1.3, 0.01);
			s.wait(0.8);
			s.roll();
			s.drag(null, spot(0.7, 0.62), { travel: 3.4, ...(s.touch ? { quiet: true } : turn) });
			s.drag(spot(0.68, 0.6), spot(0.45, 0.7), { reach: 0.3, travel: 1.8, ...(s.touch ? { quiet: true } : turn) });
		}),
		scene('near', { ...setup, say: ['Go near.\u2002Read the chip.'], chord: 'Bb' }, (s) => {
			s.press(on.run);
			s.hidePointer();
			s.move({ part: 'U1' }, 0.3);
			s.wait(0.5);
			s.roll();
			s.wheel(-900, 3);
			s.wait(0.6);
		}),
		scene('sides', { ...setup, say: ['From the top.'], chord: 'Dm' }, (s) => {
			s.press(on.run);
			s.wait(0.3);
			s.roll();
			s.press(on.camera('Top'), { travel: 0.5 });
			s.wait(1.2);
			s.say('From the side.');
			s.press(on.camera('Low'), { travel: 0.3 });
			s.wait(1.5);
			s.press(on.camera('Angle'), { travel: 0.3 });
			s.wait(1);
		}),
		ending('A breadboard in 3D, in your browser.')
	]
});
