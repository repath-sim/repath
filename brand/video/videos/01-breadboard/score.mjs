import { scene, video } from '../../kit/score.mjs';
import { on, toBreadboard } from '../../kit/app.mjs';
export default video({ title: 't', scenes: [
	scene('draw', { open: { example: 'led-driver' }, say: ['Draw it once.'] }, (s) => {
		s.press(on.run); s.wait(1); s.look({ part: 'D1' }, 2); s.wait(0.5); s.look(null, 1);
		toBreadboard(s); s.wait(2); s.press(on.in3d); s.wait(1);
	})
] });
