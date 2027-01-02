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
			if (s.touch) {
				// One finger builds. Two turn the view, and go nearer.
				s.fingers(spot(0.5, 0.5), { tilt: -150, seconds: 1.6 });
				s.fingers({ part: 'U2' }, { turn: 110, seconds: 2.4 });
				s.fingers({ part: 'U2' }, { turn: 60, spread: 1.4, seconds: 1.6 });
				return;
			}
			s.drag(null, spot(0.7, 0.62), { travel: 3.4, ...turn });
			s.drag(spot(0.68, 0.6), spot(0.45, 0.7), { reach: 0.3, travel: 1.8, ...turn });
		}),
		scene('near', { ...setup, say: ['Go near.\u2002Read the chip.'], chord: 'Bb' }, (s) => {
			s.press(on.run);
			if (!s.touch) s.move({ part: 'U2' }, 0.3);
			s.wait(0.5);
			s.roll();
			if (s.touch) for (let i = 0; i < 2; i++) s.fingers({ part: 'U2' }, { spread: 2.2, seconds: 1.4 });
			else s.wheel(-900, 3);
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
			s.say('From anywhere.');
			s.press(on.camera('Angle'), { travel: 0.3 });
			s.wait(1);
		}),
		ending('A breadboard in 3D, in your browser.')
	]
});
