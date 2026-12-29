import re, sys, io

def read(p): return io.open(p, encoding='utf-8').read()

def scan(t, i):
    """Index after the token at i: skips strings, templates and comments."""
    c = t[i]
    if c in '\'"`':
        j = i + 1
        while j < len(t) and t[j] != c:
            j += 2 if t[j] == '\\' else 1
        return j + 1
    if t.startswith('//', i):
        j = t.find('\n', i); return len(t) if j < 0 else j
    if t.startswith('/*', i):
        return t.find('*/', i + 2) + 2
    return i + 1

def elements(t, open_at):
    """The top-level (start, end) spans of the elements between the bracket at open_at and its pair."""
    depth, i, start, out = 0, open_at, open_at + 1, []
    while i < len(t):
        c = t[i]
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
            if depth == 0:
                if t[start:i].strip(): out.append((start, i))
                return out, i
        elif c == ',' and depth == 1:
            out.append((start, i + 1)); start = i + 1
        i = scan(t, i)
    raise ValueError('unbalanced')

def strip(code):
    code = re.sub(r'/\*.*?\*/', '', code, flags=re.S)
    code = re.sub(r'(?m)^\s*//.*$', '', code)
    return re.sub(r'\s+', ' ', code).strip()


def kind_of(el):
    body = strip(el)
    m = re.search(r"\.\.\.handDef\(([A-Z0-9_]+)\)", body) or re.search(r"\bkind: ('[^']+'|[A-Z0-9_]+)", body)
    if not m: return None
    v = m.group(1)
    return v.strip("'") if v.startswith("'") else kinds.get(v, v)
