#!/usr/bin/env python3
"""Makes Beetle's fonts for Android from the web's own files, so the app looks like Beetle.

  python3 tools/icons.py <beetle web folder>

- Allo (OFL), Beetle's face, from web/fonts/allo/AlloVariable.woff2, kept variable.
- Phosphor (MIT), Beetle's icons, from web/vendor/phosphor: every regular icon (a silicon's widget
  may name any of them; res/raw/phosphor_names.txt maps the names to characters), and of the filled
  ones only those the Kotlin code names (Ph.ArrowLeft and PhFill.Phone become "arrow-left" and "phone").
Writes app/src/main/res/font/{allo,phosphor,phosphor_fill}.ttf, res/raw/phosphor_names.txt and .../ui/Ph.kt.
Needs fontTools and brotli (pip install fonttools brotli).
"""
import pathlib, re, sys
from fontTools.ttLib import TTFont
from fontTools import subset

root = pathlib.Path(__file__).resolve().parent.parent
web = pathlib.Path(sys.argv[1])
src = root / 'app/src/main/java'
res = root / 'app/src/main/res/font'
res.mkdir(parents=True, exist_ok=True)

def kebab(name):
    s = re.sub(r'(?<=[A-Za-z0-9])([A-Z])', r'-\1', name)
    s = re.sub(r'(?<=[A-Za-z])([0-9])', r'-\1', s)
    return s.lower()

code = '\n'.join(p.read_text() for p in src.rglob('*.kt') if p.name != 'Ph.kt')
used = {'Ph': sorted(set(re.findall(r'\bPh\.([A-Z][A-Za-z0-9]*)', code))),
        'PhFill': sorted(set(re.findall(r'\bPhFill\.([A-Z][A-Za-z0-9]*)', code)))}

def points(css, prefix):
    text = (web / 'vendor/phosphor' / css).read_text()
    return {m.group(1): int(m.group(2), 16) for m in re.finditer(prefix + r'([a-z0-9-]+):before\s*\{\s*content:\s*"\\([0-9a-f]+)"', text)}

regular = points('regular.css', r'\.ph\.ph-')
fill = points('fill.css', r'\.ph-fill\.ph-')
missing = [n for n in used['Ph'] if kebab(n) not in regular] + [n for n in used['PhFill'] if kebab(n) not in fill]
if missing:
    sys.exit('No such Phosphor icon: ' + ', '.join(missing))

def cut(woff2, out, cps):
    font = TTFont(woff2)
    font.flavor = None
    opts = subset.Options()
    opts.layout_features = []
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=sorted(cps))
    sub.subset(font)
    font.save(out)

cut(web / 'vendor/phosphor/regular-Phosphor.woff2', res / 'phosphor.ttf', set(regular.values()))
cut(web / 'vendor/phosphor/fill-Phosphor-Fill.woff2', res / 'phosphor_fill.ttf', {fill[kebab(n)] for n in used['PhFill']})
raw = root / 'app/src/main/res/raw'
raw.mkdir(parents=True, exist_ok=True)
(raw / 'phosphor_names.txt').write_text(''.join(f'{n} {cp:x}\n' for n, cp in sorted(regular.items())))
allo = TTFont(web / 'fonts/allo/AlloVariable.woff2')
allo.flavor = None
allo.save(res / 'allo.ttf')

lines = ['package com.teamofsilicons.beetle.ui', '',
         '// Made by tools/icons.py from Phosphor\'s CSS: the icons the app uses, as characters of',
         '// res/font/phosphor.ttf (Ph) and phosphor_fill.ttf (PhFill). Do not edit; run the tool again.', '',
         'object Ph {']
lines += [f'    const val {n} = "\\u{regular[kebab(n)]:04x}"' for n in used['Ph']]
lines += ['}', '', 'object PhFill {']
lines += [f'    const val {n} = "\\u{fill[kebab(n)]:04x}"' for n in used['PhFill']]
lines += ['}', '']
out = src / 'com/teamofsilicons/beetle/ui/Ph.kt'
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text('\n'.join(lines))
print(f"{len(regular)} regular icons ({len(used['Ph'])} named in the code) and {len(used['PhFill'])} filled; fonts in {res}")
