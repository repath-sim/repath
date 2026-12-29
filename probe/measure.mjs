// Temporary probe: what each module of the first visit weighs.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const { chunks } = JSON.parse(readFileSync(process.argv[2] ?? 'web/build-modules.json', 'utf8'));
const byName = new Map(chunks.map((c) => [c.file, c]));
const closure = (roots) => {
	const seen = new Set();
	const queue = [...roots];
	while (queue.length) {
		const f = queue.pop();
		if (seen.has(f) || !byName.has(f)) continue;
		seen.add(f);
		queue.push(...byName.get(f).imports);
	}
	return seen;
};
const entries = chunks.filter((c) => c.file.includes('/entry/') || c.file.startsWith('entry/'));
const nodes = chunks.filter((c) => c.file.includes('nodes/'));
const embeds = nodes.filter((c) => c.code.includes('data-embed'));
const first = closure([...entries, ...nodes.filter((c) => !embeds.includes(c))].map((c) => c.file));
const embed = closure([...entries, ...nodes.filter((c) => /nodes\/[01]\./.test(c.file)), ...embeds].map((c) => c.file));
const rows = [];
for (const file of new Set([...first, ...embed])) {
	for (const [id, code] of Object.entries(byName.get(file).modules)) {
		if (!code) continue;
		rows.push({ id: id.replace(/.*\/web\//, '').replace(/.*node_modules\//, 'npm:'), gz: gzipSync(code).length, raw: code.length, first: first.has(file), embed: embed.has(file) });
	}
}
rows.sort((a, b) => b.gz - a.gz);
console.log('modules of the first visit, gzipped one by one (more than their share of a chunk)');
for (const r of rows.filter((r) => r.first && !r.id.startsWith('npm:')).filter((r) => r.gz > 150)) console.log(`${(r.gz / 1000).toFixed(1).padStart(6)} kB  ${r.embed ? 'embed' : '     '}  ${r.id}`);
const sum = (f) => (rows.filter(f).reduce((s, r) => s + r.gz, 0) / 1000).toFixed(1);
console.log(`ours ${sum((r) => r.first && !r.id.startsWith('npm:'))} kB, packages ${sum((r) => r.first && r.id.startsWith('npm:'))} kB`);
