import io
p = 'web/vite.config.ts'
t = io.open(p, encoding='utf-8').read()
plugin = """
/** Temporary probe: the code of every module, by the chunk it went to. */
function dumpModules(): Plugin {
	return {
		name: 'dump-modules',
		apply: 'build',
		generateBundle: {
			order: 'post',
			handler(_, bundle) {
				if (this.environment.name !== 'client') return;
				const chunks = Object.values(bundle).filter((item) => item.type === 'chunk').map((chunk) => ({
					file: chunk.fileName,
					imports: chunk.imports,
					code: chunk.code.includes('data-embed') ? 'data-embed' : '',
					modules: Object.fromEntries(Object.entries(chunk.modules).map(([id, m]) => [id, (m as { code: string | null }).code]))
				}));
				writeFileSync('build-modules.json', JSON.stringify({ chunks }));
			}
		}
	};
}

export default defineConfig({"""
t = t.replace("\nexport default defineConfig({", plugin, 1)
t = t.replace("fetchedFirstFiles(),\n", "fetchedFirstFiles(),\n\t\tdumpModules(),\n", 1)
t = "import { writeFileSync } from 'node:fs';\n" + t
io.open(p, 'w', encoding='utf-8', newline='\n').write(t)
