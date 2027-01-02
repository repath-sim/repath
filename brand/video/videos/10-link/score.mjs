// The link is the circuit: nothing is uploaded, and it runs in anybody's page.
import { on } from '../../kit/app.mjs';
import { text } from '../../kit/files.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

const PAGE = [190, 130, 900, 590];

export default video({
	title: 'The link is the circuit',
	// Upright when the panels of the phone are settled.
	shapes: ['wide'],
	scenes: [
		scene('share', { open: { example: 'ne555-blinker' }, say: ['Share a circuit.'], panels: { scopeOpen: false }, chord: 'F' }, (s) => {
			s.press(on.run, { travel: 0.3 });
			s.wait(0.4);
			s.press(on.share, { travel: 0.7 });
			s.sound('good');
			s.say('The link is the circuit.', 'No account. Nothing is uploaded.');
			s.wait(2.4);
		}),
		scene(
			'embed',
			{
				say: ['Put it in your page.\u2002It runs.'],
				card: {
					name: 'Article',
					props: { box: PAGE, gap: 346, title: 'How a resistor saves an LED', before: 'Two LEDs on 5 V. One has 330 \u03a9. The other has 33 \u03a9.', after: 'Press Run to see which one lasts.' }
				},
				screens: [{ id: 'embed', url: `/embed?${text('10-link/embed.txt').trim()}`, plain: true, device: 'card', box: [250, 252, 780, 320], size: [780, 320] }],
				chord: 'Dm'
			},
			(s) => {
				s.wait(0.8);
				s.press((app) => app.getByRole('button', { name: /^Run/ }), { travel: 0.8 });
				s.wait(2.6);
			}
		),
		ending('A live circuit in a link.')
	]
});
