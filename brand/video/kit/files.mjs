// What a score reads from its own folder, or from another one.
import { readFileSync } from 'node:fs';

const video = (path) => new URL(`../videos/${path}`, import.meta.url);
/** A sketch, as text: `'03-sketch/ring.ino'`. */
export const text = (path) => readFileSync(video(path), 'utf8');
/** A saved circuit: `'08-faults/burn'`. */
export const circuit = (path) => JSON.parse(text(`${path}.json`));
