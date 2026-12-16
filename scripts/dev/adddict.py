"""把翻译追加到 src/lib/dict.json（一行一条，不重排整份档案，已存在的 key 会略过）。

用法（stdin 给 JSON）：
  python3 scripts/dev/adddict.py <<'JSON'
  {"共 {0} 笔": ["{0} rows", "{0} baris"]}
  JSON
"""
import json, os, sys

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'lib', 'dict.json')
entries = json.loads(sys.stdin.read())
s = open(p, encoding='utf-8').read()
d = json.loads(s)
new = {k: v for k, v in entries.items() if k not in d}
if new:
    s = s.rstrip()
    assert s.endswith('}')
    s = s[:-1].rstrip()
    s += ''.join(f',\n  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}' for k, v in new.items()) + '\n}\n'
    json.loads(s)
    open(p, 'w', encoding='utf-8').write(s)
print('added', len(new))
