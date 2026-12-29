"""Temporary probe: cut a group of parts out of the tables, to weigh it."""
import re, sys, io

exec(open(sys.argv[2] + '/split.py', encoding='utf-8').read())
LIB = 'web/src/lib'
kinds = dict(re.findall(r"export const ([A-Z0-9_]+_KIND) = '([^']+)'",
	'\n'.join(read(f) for f in __import__('glob').glob(LIB + '/**/*.ts', recursive=True))))

GROUPS = {
	'sensors': 'gassensor watersensor touchsensor soilsensor rainsensor flamesensor soundsensor hallsensor reedsensor linesensor obstaclesensor vibrationsensor'.split(),
	'screens': 'lcd1602 lcd2004 lcd1602_parallel lcd2004_parallel ssd1306 max7219 ws2812 ledmatrix'.split(),
	'kit': 'relaymodule temperature dht22 ds18b20 keypad joystick encoder motion ultrasonic servo motor'.split(),
	'instruments': 'multimeter counter wattmeter i2c_master spi_master generator psu'.split(),
}
FUNCS = {
	'sensors': ['comparatorSensorSymbol', 'sensorBoxSymbol'],
	'screens': ['lcdSymbol', 'oledSymbol', 'pixelsSymbol'],
	'kit': ['relayModuleSymbol', 'dhtSymbol', 'handSymbol', 'ultrasonicSymbol', 'servoSymbol', 'thermometer'],
	'instruments': ['generatorSymbol', 'supplySymbol', 'readoutSymbol', 'meterSymbol', 'masterSymbol'],
}
SPREADS = {'sensors': ['COMPARATOR_SENSORS', 'PAD_FLOWS'], 'kit': ['HAND_FLOW']}

wanted = sys.argv[1].split('+')
if wanted == ['all']: wanted = list(GROUPS)
drop = {k for g in wanted for k in GROUPS[g]}

def key_kind(head):
	head = head.strip()
	m = re.match(r"\[([A-Z0-9_]+)\]|'([^'@]+)(?:@\w+)?'|([A-Za-z0-9_]+)", head)
	if not m: return None
	if m.group(1): return kinds.get(m.group(1))
	return m.group(2) or m.group(3)

def cut(t, open_at, gone):
	els, _ = elements(t, open_at)
	for s, e in reversed(els):
		if gone(t[s:e]): t = t[:s] + '\n' + t[e:]
	return t

def save(p, t): io.open(p, 'w', encoding='utf-8', newline='\n').write(t)

# The catalogue.
p = LIB + '/schematic/model.ts'; t = read(p)
head = 'export const CATALOG: ComponentDef[] = '
before = len(t)
t = cut(t, t.index(head + '[') + len(head), lambda el: kind_of(el) in drop)
save(p, t); print('model.ts cut', before - len(t), 'chars')

# The symbols.
p = LIB + '/schematic/symbols.ts'; t = read(p)
before = len(t)
head = 'const STATIC: Record<string, SymbolGeometry> = '
t = cut(t, t.index(head + '{') + len(head), lambda el: key_kind(strip(el)) in drop)
for name in (f for g in wanted for f in FUNCS[g]):
	m = re.search(r'(?m)^(function ' + name + r'\(|const ' + name + r' = \()', t)
	if not m: print('no function', name); continue
	_, close = elements(t, m.end() - 1)
	arrow = m.group(1).startswith('const')
	i = close + 1
	if arrow:
		i = t.index('=>', i) + 2
		while t[i] in ' \t\n': i += 1
	else:
		i = t.index('{', i)
	_, end = elements(t, i)
	t = t[:i] + ('{ return EMPTY; }' if t[i] == '{' else 'EMPTY') + t[end + 1:]
save(p, t); print('symbols.ts cut', before - len(t), 'chars')

# The flow tables.
p = LIB + '/schematic/flow.ts'; t = read(p)
before = len(t)
spreads = [s for g in wanted for s in SPREADS.get(g, [])]
def gone(el):
	body = strip(el)
	if body.startswith('...'): return any(s in body for s in spreads) and ('PAD_FLOWS' in body or 'HAND_FLOW' in body or 'COMPARATOR_SENSORS' in body)
	return key_kind(body) in drop
for head in [m.end() - 1 for m in re.finditer(r'(?m)^(?:export )?const \w+[^=\n]*= \{', t)][::-1]:
	t = cut(t, head, gone)
save(p, t); print('flow.ts cut', before - len(t), 'chars')
