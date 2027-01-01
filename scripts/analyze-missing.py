# -*- coding: utf-8 -*-
"""Analiza qué palabras españolas de los READMEs no cubre el glosario offline."""
import collections
import json
import re
import sys
import unicodedata
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")


def norm(word: str) -> str:
    word = word.lower()
    word = unicodedata.normalize("NFD", word)
    return "".join(c for c in word if unicodedata.category(c) != "Mn")


root = Path(__file__).resolve().parent.parent
seed = json.loads((root / "src-tauri" / "resources" / "seed_catalog.json").read_text(encoding="utf-8"))
en = json.loads((root / "src-tauri" / "langpacks" / "en.json").read_text(encoding="utf-8"))["source_languages"]["es"]
words = {norm(k) for k in en["words"]}
for k in en.get("keep", []):
    words.add(norm(k))

counts = collections.Counter()
docs = {}
for app in seed["apps"]:
    text = app["readme"]
    text = re.sub(r"```.*?```", " ", text, flags=re.S)
    text = re.sub(r"`[^`]*`", " ", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"https?://\S+", " ", text)
    for raw in re.findall(r"[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{3,}", text):
        n = norm(raw)
        if n in words or raw.isupper():
            continue
        counts[raw.lower()] += 1
        docs.setdefault(raw.lower(), set()).add(app["id"])

lines = []
for word, count in counts.most_common(1000):
    lines.append(f"{count}\t{word}\t{','.join(sorted(docs[word]))}")
out = root / ".qa" / "missing_words.txt"
out.write_text("\n".join(lines), encoding="utf-8")
print("distintas:", len(counts), "->", out)
