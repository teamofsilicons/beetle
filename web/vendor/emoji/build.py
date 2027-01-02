#!/usr/bin/env python3
"""Makes emoji.find, which every Beetle app finds an emoji with (how: ../../emoji-find.js): by its names, its
tags and what it means, on the device, with no model there. The meaning of every word is worked out here, once.

  build.py FOLDER      needs numpy, torch, transformers. FOLDER holds, or gets, what it reads:
    vocab.txt          the words of English, most used first: google-bert/bert-base-uncased (Apache 2.0)
    en.json, en-d.json Unicode's words for each emoji: cldr-json, annotations and annotationsDerived (Unicode licence)
  and the meanings come from BAAI/bge-base-en-v1.5 (MIT), which stays here: only its numbers for these words go along.

It reads emoji.json (GitHub's gemoji: the emoji, their names and tags, in the order of the picker) and words.txt
(what people mean by a word, by hand), both beside it. After a change of either, run it and commit emoji.find.
test/emoji.test.js says what must be found.

emoji.find, little endian: "BEF1", u16 numbers a meaning has (D), u16 emoji (E), u32 words (V), u32 links (P), u32 letters (T);
  u32[V+1] where each word's letters begin · u32[V+1] where its links begin · u16[V] how rare it is (+32768: several words)
  u16[P] the emoji a link goes to · u8[P] how strong it is · i8[E] how much an emoji is liked
  i8[E*D] what each emoji means · i8[V*D] what each word means · the letters: a-z 0-9 + and "-1", words sorted, no spaces
"""
import json, re, struct, sys, unicodedata, urllib.request
from pathlib import Path
import numpy as np, torch
from transformers import AutoModel, AutoTokenizer

here, work = Path(__file__).parent, Path(sys.argv[1])
D, FLOOR, TEACHER = 64, 0.36, 'BAAI/bge-base-en-v1.5'
CLDR = 'https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-annotations'
for name, url in {'vocab.txt': 'https://huggingface.co/google-bert/bert-base-uncased/resolve/main/vocab.txt',
                  'en.json': f'{CLDR}-full/annotations/en/annotations.json', 'en-d.json': f'{CLDR}-derived-full/annotationsDerived/en/annotations.json'}.items():
    if not (work / name).exists(): urllib.request.urlretrieve(url, work / name)

def key(s):
    s = ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if not unicodedata.combining(c))
    return '-1' if s == '-1' else re.sub(r'[^a-z0-9+]', '', s)
bare = lambda e: e.replace('\ufe0f', '')

db = json.loads((here / 'emoji.json').read_text())
items = db['items']
E = len(items)
at = {bare(r[0]): i for i, r in enumerate(items)}
said = json.loads((work / 'en.json').read_text())['annotations']['annotations'] | json.loads((work / 'en-d.json').read_text())['annotationsDerived']['annotations']
said = {bare(k): v for k, v in said.items()}

# ---- which words lead to which emoji, and how strongly (255: it is its name)
links, texts = {}, {}
def link(word, i, strong):
    k = key(word)
    if len(k) < 2 and strong < 255: return
    text = word.lower().replace('_', ' ').strip()
    if k not in texts or (' ' in text and ' ' not in texts[k]): texts[k] = text        # "thumbs up" tells more than "thumbsup"
    links.setdefault(k, {})
    links[k][i] = max(links[k].get(i, 0), strong)
own = [[] for _ in items]                                     # each emoji's words, for what it means
for i, (e, about, names, cat, tags) in enumerate(items):
    more = said.get(bare(e), {})
    for n in names: link(n, i, 255)
    link(about, i, 235)
    for t in more.get('tts', []): link(t, i, 235)
    for t in tags: link(t, i, 170)
    for t in more.get('default', []): link(t, i, 150)
    for n in names:
        for w in n.split('_')[1:] + n.split('_')[:1]: link(w, i, 140)
    for w in re.findall(r"[a-z0-9]+", about.lower()): link(w, i, 120)
    own[i] = list(dict.fromkeys(x.lower().replace('_', ' ') for x in [*names, *tags, *more.get('default', []), about]))
for line in (here / 'words.txt').read_text().splitlines():
    if not line.strip() or line.startswith('#'): continue
    words, found = line.rsplit(':', 1)
    for n, e in enumerate(found.split()):
        if bare(e) not in at: sys.exit(f'words.txt: no such emoji {e} in "{line}"')
        for w in words.split(','): link(w, at[bare(e)], max(180, 250 - n * 9))
# "the", "with", "of": of a description, no words to look for.
for w in 'the with of and on in at to for or no'.split():
    links[w] = {i: s for i, s in links.get(w, {}).items() if s >= 200}

# ---- what words and emoji mean (kept in FOLDER: only what is new is worked out again)
def mean(list_):
    file = work / 'meanings.npz'
    had = dict(zip(*(lambda z: (z['words'].tolist(), z['numbers']))(np.load(file)))) if file.exists() else {}
    new = sorted(set(list_) - had.keys())
    if new:
        had |= zip(new, teach(new))
        np.savez(file, words=np.array(list(had)), numbers=np.stack(list(had.values())))
    return np.stack([had[w] for w in list_])
def teach(list_, step=256):
    tok, model = AutoTokenizer.from_pretrained(TEACHER), AutoModel.from_pretrained(TEACHER).eval()
    out, order = np.zeros((len(list_), 768), 'f4'), sorted(range(len(list_)), key=lambda i: len(list_[i]))
    with torch.no_grad():
        for n in range(0, len(order), step):
            part = order[n:n + step]
            b = tok([list_[i] for i in part], padding=True, truncation=True, max_length=64, return_tensors='pt')
            out[part] = torch.nn.functional.normalize(model(**b).last_hidden_state[:, 0], dim=1).numpy()
    return out
unit = lambda m: m / np.maximum(np.linalg.norm(m, axis=-1, keepdims=True), 1e-9)
english = [w for w in (work / 'vocab.txt').read_text().split('\n') if re.fullmatch(r'[a-z]{2,}', w)]
rank = {w: i for i, w in enumerate(english)}
for w in english: texts.setdefault(w, w)
words = sorted(texts)
V = mean([texts[w] for w in words])
middle = V[[i for i, w in enumerate(words) if w in rank]].mean(0)
V = unit(V - middle)
line = {w: i for i, w in enumerate(words)}
K = unit(np.stack([V[[line[key(t)] for t in o if key(t) in line]].mean(0) for o in own]))
A = mean([f"{r[1]}: {', '.join(o)}" for r, o in zip(items, own)])
M = unit(unit(K - K.mean(0)) + unit(A - A.mean(0)))

# A country or a clock is found by its name alone: nobody means Réunion by "meeting".
named = [r[3] == db['categories'].index('Flags') and bare(r[0]) not in map(bare, '🏁 🚩 🏳️ 🏳️‍🌈 🏴‍☠️ 🎌'.split()) or '\u20e3' in r[0] or '\U0001f550' <= r[0][0] <= '\U0001f567' for r in items]
M[named] = 0

# Few numbers for each: the directions in which the emoji, and words for them, differ most.
near = (V @ M.T).max(1)
kept = [i for i, w in enumerate(words) if links.get(w) or (near[i] >= FLOOR and rank.get(w, 1e9) < 1e9)]
_, _, axes = np.linalg.svd(np.concatenate([M[~np.array(named)] * 2, V[kept]]), full_matrices=False)
small = lambda m: unit(m @ axes[:D].T)
few, many = small(V) @ small(M).T, V @ M.T
same = [len(set(np.argsort(-few[i])[:10]) & set(np.argsort(-many[i])[:10])) for i in kept[::7]]
print(f'{len(kept)} of {len(words)} words; of the ten nearest, {np.mean(same):.1f} are the same with {D} numbers')
words = [words[i] for i in kept]
byte = lambda m: np.clip(np.rint(m * 127 / np.abs(m).max(1, keepdims=True).clip(1e-9)), -127, 127).astype('i1')
V, M = byte(small(V[kept])), byte(small(M)); M[named] = 0

# ---- liked ones first where two fit as well; the same person as a man or a woman after the one that is neither
LIKED = '😂 ❤️ 🤣 👍 😭 🙏 😘 🥰 😍 😊 🎉 😁 💕 🥺 😅 🔥 ☺️ 🤦 🤷 🙄 😆 🤗 😉 🎂 🤔 👏 🙂 😳 🥳 😎 👌 💜 😔 💪 ✨ 💖 👀 😋 😏 😢 💗 😩 💯 🌹 🎈 💙 😃 😡 💐 😜 🙈 🤞 😄 🤤 🙌 🤪 😀 💋 💀 💔 😌 🤩 🙃 😬 😱 😴 🤭 😐 🌞 😒 😇 🌸 😈 🎶 ✌️ 🎊 🥵 😞 💚 ☀️ 🖤 💰 👑 🎁 💥 😑 🥴 💩 ✅ 👋 🤮 😤 🤢 🌟 ❗ 🌈 💛 😝 😫 😲 🌻 🤯 💃 🚀 💡 🐛 ☕ 🍕 🫡 🫶 🥲 🫠 🤝 📌 📝 ⏰ 🏆 🎯 ⚡ ⭐ 🧠 🤖 💻 📈 🔧 🚨 ⚠️ ❌ 🍻 🥂 🌙 🌱 🐶 🐱 🌊 📅 🎵 🎮 🤓 👻 🤡 😮 😕 🥱 😠 🫣 🤫'.split()
like = np.zeros(E, 'i1')
for n, e in enumerate(LIKED): like[at[bare(e)]] = 120 - n * 60 // len(LIKED)
for i, r in enumerate(items):
    e = r[0]
    if re.search('\u200d[\u2640\u2642]', e): like[i] = -110
    elif re.match('[\U0001f468\U0001f469]\u200d', e) and not like[i]: like[i] = -40
    elif named[i]: like[i] = -40

# ---- the file
text, starts, posts, to, strong = b'', [0], [0], [], []
for w in words:
    text += w.encode(); starts.append(len(text))
    for i, s in sorted(links.get(w, {}).items(), key=lambda x: (-x[1], x[0])): to.append(i); strong.append(s)
    posts.append(len(to))
rare = [min(rank.get(w, 32000), 32000) + (32768 if ' ' in texts[w] and len(texts[w].split()) < 6 else 0) for w in words]
with open(here / 'emoji.find', 'wb') as f:
    f.write(struct.pack('<4sHHIII', b'BEF1', D, E, len(words), len(to), len(text)))
    for a, t in ((starts, '<u4'), (posts, '<u4'), (rare, '<u2'), (to, '<u2'), (strong, 'u1'), (like, 'i1'), (M, 'i1'), (V, 'i1')): f.write(np.asarray(a).astype(t).tobytes())
    f.write(text)
print(f'{(here / "emoji.find").stat().st_size / 1e6:.2f} MB, {len(to)} links')
