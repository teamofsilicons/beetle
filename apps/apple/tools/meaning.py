#!/usr/bin/env python3
"""Makes what Shared/Local/Meaning.swift reads (../Meaning) from the model the search by meaning uses:
hotchpotch/bekko-embedding-v1-a25m (MIT), https://huggingface.co/hotchpotch/bekko-embedding-v1-a25m

  meaning.py FOLDER_OF_THE_MODEL OUT      (needs numpy, torch and safetensors)

words.bin   the 256,000 pieces words are cut into: count, where each starts, their letters, and a table to find one by its hash
table.bin   384 numbers for each piece, 4 bits each, in six groups with a scale of their own
layers.bin  the 13 layers, 8 bits a number, each row with a scale of its own, in the order Meaning.swift takes them
"""
import json, sys
import numpy as np
from safetensors.torch import load_file

model, out = sys.argv[1], sys.argv[2]
W = {k.removeprefix("model."): v.float().numpy() for k, v in load_file(f"{model}/model.safetensors").items()}
c = json.load(open(f"{model}/config.json"))
assert (c["hidden_size"], c["num_hidden_layers"], c["num_attention_heads"], c["intermediate_size"], c["local_attention"]) == (384, 13, 6, 1152, 128)
assert c["local_rope_theta"] == c["global_rope_theta"] == 160000

# ---- words
vocab = json.load(open(f"{model}/tokenizer.json"))["model"]["vocab"]
words = [w.encode() for w, _ in sorted(vocab.items(), key=lambda x: x[1])]
n, bits = len(words), 19
starts = np.cumsum([0] + [len(w) for w in words]).astype("<u4")
slots = np.full(1 << bits, 0xFFFFFFFF, "<u4")
for i, w in enumerate(words):
    h = 2166136261
    for b in w: h = ((h ^ b) * 16777619) & 0xFFFFFFFF
    h = (h ^ (h >> bits)) & ((1 << bits) - 1)
    while slots[h] != 0xFFFFFFFF: h = (h + 1) & ((1 << bits) - 1)
    slots[h] = i
with open(f"{out}/words.bin", "wb") as f:
    f.write(np.array([n, bits], "<u4").tobytes() + starts.tobytes() + slots.tobytes() + b"".join(words))

# ---- numbers in few bits: the scale that loses least, tried around the one that fits the largest
def squeeze(w, group, top):
    g = w.reshape(-1, group)
    big = np.abs(g).max(1, keepdims=True); big[big == 0] = 1
    best, err = big / top, np.full((len(g), 1), np.inf, "f4")
    for s in np.linspace(1, 0.5, 11) if top < 100 else [1]:
        k = big * s / top
        e = ((np.clip(np.rint(g / k), -top, top) * k - g) ** 2).sum(1, keepdims=True)
        best, err = np.where(e < err, k, best), np.minimum(e, err)
    best = best.astype("<f2")
    return np.clip(np.rint(g / best.astype("f4")), -top, top).astype("i1"), best

q, s = squeeze(W["embeddings.tok_embeddings.weight"], 64, 7)
q = (q + 8).astype("u1").reshape(n, 384)
with open(f"{out}/table.bin", "wb") as f: f.write(s.reshape(n, 6).tobytes() + (q[:, 0::2] | q[:, 1::2] << 4).tobytes())

with open(f"{out}/layers.bin", "wb") as f:
    def norm(name): f.write(W[name].astype("<f4").tobytes())
    def matrix(name):
        w = W[name]; q, s = squeeze(w, w.shape[1], 127)
        f.write(s.astype("<f4").tobytes() + q.tobytes())
    norm("embeddings.norm.weight")
    for i in range(13):
        if i: norm(f"layers.{i}.attn_norm.weight")
        matrix(f"layers.{i}.attn.Wqkv.weight"); matrix(f"layers.{i}.attn.Wo.weight")
        norm(f"layers.{i}.mlp_norm.weight")
        matrix(f"layers.{i}.mlp.Wi.weight"); matrix(f"layers.{i}.mlp.Wo.weight")
    norm("final_norm.weight")
