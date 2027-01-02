// The scenes that every video has: how it opens, and how it ends.
import { scene } from './score.mjs';

/** The mark is drawn, as the answer of a circuit to a step; then the name, and what it is. */
export const opening = scene('mark', { card: { name: 'Lockup' }, chapter: 'opening' }, (s) => {
	s.wait(0.05);
	s.beat('level', 'level');
	s.wait(0.15);
	s.beat('trace', 'trace');
	s.wait(1);
	s.beat('name', 'home');
	s.wait(0.35);
	s.beat('line');
	s.wait(1.15);
});

/** The name again, with where it is. `line` is what to remember. */
export const ending = (line, seconds = 2.7) =>
	scene('end', { card: { name: 'Lockup', props: { closing: true, line } }, foot: false, chapter: 'end' }, (s) => {
		s.wait(0.05);
		s.beat('end', 'home');
		s.wait(0.5);
		s.beat('where', 'high');
		s.wait(seconds);
	});
