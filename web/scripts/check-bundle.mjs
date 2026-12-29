/**
 * Checks the built site for what a first visit promises: someone who never
 * opens a board in 3D downloads none of it, and nobody downloads a language
 * they do not read.
 *
 * Seven things, read off `build/` after `vite build`:
 *
 * 1. No file loaded on a first visit holds three.js. A first visit loads the
 *    entry, every route node but the embed's, and whatever those import
 *    statically.
 * 2. What the 3D board adds to a flat one, three.js included, is within its budget.
 * 3. An embed (`/embed`), which is a page inside somebody else's, is within
 *    its own, and holds no three.js either. So is a first visit.
 * 4. No file loaded on a first visit holds a language, and each language is a
 *    file of its own.
 * 5. An embed fetches the scope only when it has something to plot, and the
 *    editor's menus and lists not even then, until the scope asks.
 * 6. Each family of 3D models (`three/families.ts`) is a file of its own, within
 *    a budget of its own: a board in 3D fetches it for a part that needs it.
 * 7. The flat board is not loaded on a first visit nor by an embed until a circuit
 *    is on a board, and is within a budget of its own. A board in 3D fetches it
 *    too: it is what is shown while the 3D one is on its way.
 *
 * Raising a budget is a decision made in a pull request, as `RUST_VERSION`
 * is in `ci.yml`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

/** The most a board may add to a visit that opens one, drawn flat, gzipped, in bytes. */
const FLAT_BUDGET = 30_000;
/** The most the 3D board may add to that, gzipped, in bytes. */
const BUDGET = 200_000;
/** The most each family of 3D models may add to that, gzipped, in bytes. */
const FAMILY_BUDGET = 20_000;
/** The most scripts an embed may load, gzipped, in bytes. */
const EMBED_BUDGET = 275_000;
/** The most scripts a first visit to the editor may load, gzipped, in bytes. */
const FIRST_BUDGET = 450_000;
/** An attribute only the embed's page has, which is how its node is told from the others. */
const EMBED_MARK = 'data-embed';
/** What an embed's first download must not hold, each by a mark only it has. */
const LATER = { 'the flat board': 'data-render="flat"', 'the scope': 'data-scope', 'a list to pick from': 'role="listbox"', 'the decoder': 'Go to the next error' };
/** The families of 3D models, each by a name only it exports. */
const FAMILY_MARKS = { cases: 'casePieces', modules: 'MODULE_STANDING' };
/** A name only three.js's renderer has, and that minifying keeps: it is an exported class. */
const MARK = 'WebGLRenderer';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const immutable = join(web, 'build', '_app', 'immutable');

/** Every script of the build, by its path from `immutable/`. */
const sources = new Map();
for (const folder of readdirSync(immutable, { withFileTypes: true })) {
	if (!folder.isDirectory()) continue;
	for (const name of readdirSync(join(immutable, folder.name))) {
		if (name.endsWith('.js')) sources.set(`${folder.name}/${name}`, readFileSync(join(immutable, folder.name, name), 'utf8'));
	}
}
if (sources.size === 0) {
	console.error(`no scripts under ${relative(web, immutable)}: run the build first`);
	process.exit(1);
}

/** `import … from "./x.js"`, `import "./x.js"` and `export … from "./x.js"`: never `import("./x.js")`. */
const STATIC = /\b(?:import|export)\s*(?:[^"'()]*?\bfrom\s*)?["'](\.{1,2}\/[^"']+\.js)["']/g;

/** A file and everything it imports statically. */
function closure(roots) {
	const seen = new Set();
	const queue = [...roots];
	while (queue.length > 0) {
		const file = queue.pop();
		if (seen.has(file) || !sources.has(file)) continue;
		seen.add(file);
		for (const [, target] of sources.get(file).matchAll(STATIC)) queue.push(posix.join(posix.dirname(file), target));
	}
	return seen;
}

const gzipped = (file) => gzipSync(sources.get(file)).length;
const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;

const entries = [...sources.keys()].filter((file) => file.startsWith('entry/'));
const nodes = [...sources.keys()].filter((file) => file.startsWith('nodes/'));
const embeds = nodes.filter((file) => sources.get(file).includes(EMBED_MARK));
const first = closure([...entries, ...nodes.filter((file) => !embeds.includes(file))]);
// The layout's node and the error page's are numbered first, and every page loads them.
const embed = closure([...entries, ...nodes.filter((file) => /^nodes\/[01]\./.test(file)), ...embeds]);
const marked = [...sources.keys()].filter((file) => sources.get(file).includes(MARK));

let failed = false;
if (marked.length === 0) {
	console.error(`no script holds ${MARK}: the check has nothing to look at`);
	failed = true;
}
if (embeds.length !== 1) {
	console.error(`${embeds.length} pages hold ${EMBED_MARK}, and the embed is one`);
	failed = true;
}
for (const file of marked) {
	if (!first.has(file) && !embed.has(file)) continue;
	console.error(`${file} holds three.js and is loaded on a first visit`);
	failed = true;
}

// What opening a board in 3D adds: every file that reaches three.js by static imports, which is the 3D
// component however the build splits it, with all it imports that a first visit had not.
// A family of models is told by what it exports: the view only asks for it.
const exportsName = (file, name) => [...sources.get(file).matchAll(/\bexport\s*\{([^}]*)\}/g)].some(([, names]) => new RegExp(`\\b${name}\\b`).test(names));
const families = Object.entries(FAMILY_MARKS).map(([name, mark]) => [name, [...sources.keys()].filter((file) => exportsName(file, mark))]);
const apart = families.flatMap(([, files]) => files);
const reaches = [...sources.keys()].filter((file) => !apart.includes(file) && marked.some((mark) => closure([file]).has(mark)));
// The flat board is shown while the 3D one is fetched, so what the two share is counted once, as the flat one's.
const flats = [...sources.keys()].filter((file) => sources.get(file).includes(LATER['the flat board']));
const flat = [...closure(flats)].filter((file) => !first.has(file));
const flatSize = flat.reduce((sum, file) => sum + gzipped(file), 0);
const added = [...closure(reaches)].filter((file) => !first.has(file) && !flat.includes(file));
const size = added.reduce((sum, file) => sum + gzipped(file), 0);
const firstSize = [...first].reduce((sum, file) => sum + gzipped(file), 0);
console.log(`first visit: ${kB(firstSize)} gzipped in ${first.size} scripts (budget ${kB(FIRST_BUDGET)})`);
if (firstSize > FIRST_BUDGET) {
	console.error(`a first visit is over its budget by ${kB(firstSize - FIRST_BUDGET)}`);
	failed = true;
}
console.log(`flat board: ${kB(flatSize)} gzipped in ${flat.length} scripts (budget ${kB(FLAT_BUDGET)})`);
if (flats.some((file) => first.has(file)) || flat.some((file) => marked.includes(file))) {
	console.error('the flat board is loaded on a first visit, or brings three.js');
	failed = true;
}
if ([...sources.values()].some((source) => /__(FLAT_BOARD|MCU_PANEL|PLOT|PLACER|CHIP|SENSOR|KIT|BREAKOUT|ADAPTER|ANALYZER|BENCH|BOARD_3D|CASES|MODULES)_FILES__/.test(source))) {
	console.error('nothing wrote the files of the board into the page that fetches them: see vite.config.ts');
	failed = true;
}
if (flatSize > FLAT_BUDGET) {
	console.error(`the flat board is over its budget by ${kB(flatSize - FLAT_BUDGET)}`);
	failed = true;
}
console.log(`3D board: ${kB(size)} gzipped in ${added.length} scripts (budget ${kB(BUDGET)})`);
if (size > BUDGET) {
	console.error(`the 3D board is over its budget by ${kB(size - BUDGET)}`);
	failed = true;
}
for (const [name, files] of families) {
	if (files.length !== 1 || added.includes(files[0]) || flat.includes(files[0]) || marked.includes(files[0])) {
		console.error(`the 3D models of ${name} are not in a file of their own`);
		failed = true;
		continue;
	}
	const more = [...closure(files)].filter((file) => !first.has(file) && !flat.includes(file) && !added.includes(file)).reduce((sum, file) => sum + gzipped(file), 0);
	console.log(`3D models, ${name}: ${kB(more)} gzipped (budget ${kB(FAMILY_BUDGET)})`);
	if (more > FAMILY_BUDGET) {
		console.error(`the 3D models of ${name} are over their budget by ${kB(more - FAMILY_BUDGET)}`);
		failed = true;
	}
}
const embedSize = [...embed].reduce((sum, file) => sum + gzipped(file), 0);
console.log(`embed: ${kB(embedSize)} gzipped in ${embed.size} scripts (budget ${kB(EMBED_BUDGET)})`);
if (embedSize > EMBED_BUDGET) {
	console.error(`the embed is over its budget by ${kB(embedSize - EMBED_BUDGET)}`);
	failed = true;
}

for (const [what, mark] of Object.entries(LATER)) {
	if (![...sources.values()].some((text) => text.includes(mark))) {
		console.error(`no script holds ${mark}: the check for ${what} has nothing to look at`);
		failed = true;
	}
	for (const file of embed) {
		if (!sources.get(file).includes(mark)) continue;
		console.error(`${file} holds ${what} and is in the embed's first download`);
		failed = true;
	}
}

// A language file says which it is, in a field nothing else has.
for (const [file, text] of sources) {
	const tags = [...text.matchAll(/["'`]?@language["'`]?\s*:\s*["'`]([\w-]+)["'`]/g)].map((match) => match[1]);
	if (tags.length === 0) continue;
	console.log(`${tags.join(', ')}: ${kB(gzipped(file))} gzipped`);
	if (!first.has(file) && tags.length === 1) continue;
	console.error(`${file} holds ${tags.join(', ')} and ${first.has(file) ? 'is loaded on a first visit' : 'should be one language'}`);
	failed = true;
}
process.exit(failed ? 1 : 0);
