// What went over the wires, read.
import { decoding, near, on } from '../../kit/app.mjs';
import { ending } from '../../kit/scenes.mjs';
import { scene, video } from '../../kit/score.mjs';

const panels = { scope: 330, left: 120 };
const bus = (name, example, line, window, words, chord, before = 0.4) =>
	scene(name, { open: { example }, say: words, panels, before: (app) => decoding(app, line, window), chord }, (s) => {
		s.press(on.run);
		s.hidePointer();
		s.look(near(on.plot, 120, 0), 1.3, 0.01);
		s.wait(before);
		s.roll();
		s.sound('word');
		s.wait(3.4);
	});

export default video({
	title: 'A logic analyzer that reads the bus',
	// Upright when the panels of the phone are settled.
	shapes: ['wide'],
	scenes: [
		bus('spi', 'uno-led-matrix', /SCK D13/, '30u', ['What did the Arduino send?', 'SPI, to an LED matrix.'], 'C'),
		bus('i2c', 'breadboard-uno-oled', /SDA A4/, '200u', ['I\u00b2C, to a display.'], 'F'),
		bus('uart', 'breadboard-uno-pot', /D1/, '8m', ['Serial, to a computer.'], 'Dm'),
		ending('Each byte, read for you.')
	]
});
