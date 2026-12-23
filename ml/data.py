"""Builds claim/passage pairs for the judge.

Label mapping
-------------
source        original label         ours
SciFact       SUPPORT / CONTRADICT   supported / contradicted
SciFact       no evidence            unsupported
HealthVer     SUPPORT / CONTRADICT   supported / contradicted
HealthVer     no evidence            unsupported
SemanticCite  SUPPORTED              supported
SemanticCite  PARTIALLY_SUPPORTED    partly
SemanticCite  UNSUPPORTED            NEITHER (contradicted or unsupported; it does not say which)
SemanticCite  UNCERTAIN              dropped
SciCiteVal    Correct / Incorrect / Unrelated -> supported / contradicted / unsupported
              External exam only. Never used for training or tuning.
"""
import csv
import json
import random
import re
from collections import defaultdict
from pathlib import Path

LABELS = ["supported", "partly", "contradicted", "unsupported"]
NEITHER = -1
ROOT = Path(__file__).parent / "data"
SPLITS = [("train", 0.70), ("val", 0.15), ("test", 0.15)]
NUMBER = re.compile(r"(?<![\w.])(?<![A-Za-z]-)\d[\d,]*(?:\.\d+)?(?![\w])")


def _jsonl(path):
    return [json.loads(line) for line in open(path, encoding="utf-8") if line.strip()]


def _bucket(rng):
    x, total = rng.random(), 0.0
    for name, share in SPLITS:
        total += share
        if x < total:
            return name
    return SPLITS[-1][0]


def _window(sentences, rng, must=None, size=5):
    """A run of sentences about as long as the passages used in production."""
    n = len(sentences)
    if n <= size:
        return " ".join(s.strip() for s in sentences)
    if must:
        lo, hi = max(0, max(must) - size + 1), min(min(must), n - size)
        start = rng.randint(min(lo, hi), max(lo, hi)) if hi >= 0 else 0
    else:
        start = rng.randint(0, n - size)
    return " ".join(s.strip() for s in sentences[start:start + size])


def _abstract_rows(folder, claim_files, source, rng):
    corpus = {str(d["doc_id"]): d for d in _jsonl(ROOT / folder / "corpus.jsonl")}
    for f in claim_files:
        for c in _jsonl(ROOT / folder / f):
            for doc in map(str, c["doc_ids"]):
                if doc not in corpus:
                    continue
                sents, ev = corpus[doc]["abstract"], c["evidence"].get(doc)
                if ev:
                    label = LABELS.index("supported" if ev[0]["label"] == "SUPPORT" else "contradicted")
                    passage = _window(sents, rng, must=ev[0]["sentences"])
                else:
                    label, passage = LABELS.index("unsupported"), _window(sents, rng)
                yield dict(claim=c["claim"].strip(), passage=passage, label=label, doc=f"{source}:{doc}", source=source)


def _semanticcite():
    keep = {"SUPPORTED": 0, "PARTIALLY_SUPPORTED": 1, "UNSUPPORTED": NEITHER}
    for r in json.load(open(ROOT / "semanticcite.json", encoding="utf-8")):
        label = keep.get(r["output"]["classification"])
        if label is None:
            continue
        snippets = sorted(r["input"]["ref_snippets"], key=lambda s: -s["relevance_score"])[:3]
        passage = " ".join(re.sub(r"-\n", "", s["text"]).replace("\n", " ") for s in snippets)
        # The metadata is one block of text that identifies the cited paper.
        title = re.sub(r"\W+", " ", str(r["input"]["ref_metadata"]) or passage).lower().strip()[:160]
        yield dict(claim=r["input"]["claim"].strip(), passage=passage, label=label, doc=f"semanticcite:{title}", source="semanticcite")


def _split_by_group(rows, rng):
    """Claims and documents that touch each other always travel together."""
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for r in rows:
        parent[find("c:" + r["claim"].lower())] = find("d:" + r["doc"])
    where, out = {}, defaultdict(list)
    for r in rows:
        g = find("d:" + r["doc"])
        where.setdefault(g, _bucket(rng))
        out[where[g]].append(r)
    return out


def _split_by_intersection(rows, rng):
    """HealthVer links nearly everything, so keep a pair only if both halves fall in the same split."""
    where, out = {}, defaultdict(list)
    for r in rows:
        a = where.setdefault("c:" + r["claim"].lower(), _bucket(rng))
        b = where.setdefault("d:" + r["doc"], _bucket(rng))
        if a == b:
            out[a].append(r)
    return out


def number_swap(claim, rng):
    """Changes one figure in a claim, or returns None if it has none."""
    found = [m for m in NUMBER.finditer(claim) if not re.fullmatch(r"(19|20)\d\d", m.group())]
    if not found:
        return None
    m = rng.choice(found)
    old = float(m.group().replace(",", ""))
    decimals = len(m.group().split(".")[1]) if "." in m.group() else 0
    while True:
        new = old * rng.choice([0.1, 0.5, 1.5, 2, 3, 10]) if rng.random() < 0.7 else old + rng.choice([-3, -2, 2, 3, 5])
        text = f"{new:.{max(decimals, 1 if new < 1 or new % 1 else 0)}f}"
        if new > 0 and float(text) > 0 and float(text) != old:
            return claim[: m.start()] + text + claim[m.end():]


OPPOSITES = [("increases", "decreases"), ("increase", "decrease"), ("increased", "decreased"), ("increasing", "decreasing"), ("higher", "lower"),
             ("more", "less"), ("improves", "worsens"), ("improve", "worsen"), ("improved", "worsened"), ("greater", "smaller"), ("better", "worse"),
             ("positive", "negative"), ("positively", "negatively"), ("faster", "slower"), ("longer", "shorter"), ("promotes", "inhibits"), ("promote", "inhibit"),
             ("activates", "suppresses"), ("activation", "suppression"), ("cannot", "can"), ("with", "without"), ("effective", "ineffective"),
             ("prevents", "causes"), ("prevent", "cause"), ("reduces", "increases"), ("reduce", "increase"), ("reduced", "increased"),
             ("gain", "loss"), ("enhances", "impairs"), ("enhance", "impair"), ("upregulated", "downregulated"), ("always", "never"), ("most", "few")]
FLIP = {}
for _a, _b in OPPOSITES:
    FLIP.setdefault(_a, _b)
    FLIP.setdefault(_b, _a)
FLIP["can"], FLIP["without"] = "cannot", "with"
VERB = re.compile(r"\b(is|are|was|were|does|do|did|has|have|may|will)\b(?! not\b)")


def direction_flip(claim, rng):
    """Reverses what a claim says by one opposite word or a "not". None if there is nothing to reverse."""
    if re.search(r"\b(not|no|nor|neither)\b", claim):
        return None
    words = [m for m in re.finditer(r"[A-Za-z]+", claim) if m.group().lower() in FLIP]
    if words:
        m = rng.choice(words)
        new = FLIP[m.group().lower()]
        return claim[: m.start()] + (new.capitalize() if m.group()[0].isupper() else new) + claim[m.end():]
    m = VERB.search(claim)
    return claim[: m.end()] + " not" + claim[m.end():] if m else None


def flipped_rows(rows, rng, share=0.45):
    """Plain supported claims, reversed. Some keep their true version too, so the model must read the passage."""
    out = []
    for r in rows:
        if r["label"] == 0 and rng.random() < share and (claim := direction_flip(r["claim"], rng)):
            out.append({**r, "claim": claim, "label": LABELS.index("contradicted"), "source": "direction_flip"})
    return out


def swapped_rows(rows, rng):
    """Supported claims whose figure really is in the passage, with that figure changed."""
    out = []
    for r in rows:
        if r["label"] != 0:
            continue
        nums = [m.group() for m in NUMBER.finditer(r["claim"])]
        if not nums or not all(n in r["passage"] for n in nums):
            continue
        claim = number_swap(r["claim"], rng)
        if claim:
            out.append({**r, "claim": claim, "label": LABELS.index("contradicted"), "source": "number_swap"})
    return out


def unrelated_rows(rows, rng, n):
    """Claims next to a passage from some other paper. On the live site most passages the judge reads
    are like this, but the public datasets hardly have any. Half are the closest of 25 by shared words."""
    pool = [r for r in rows if r["label"] != NEITHER]
    words = lambda t: set(re.findall(r"[a-z]{5,}", t.lower()))
    known = defaultdict(set)  # one claim can be labelled against several papers
    for r in rows:
        known[r["claim"]] |= {r["doc"], r["passage"]}
    out = []
    while len(out) < n:
        r = rng.choice(pool)
        others = [o for o in rng.sample(pool, 25) if not known[r["claim"]] & {o["doc"], o["passage"]}]
        if not others:
            continue
        about = words(r["claim"])
        pick = max(others, key=lambda o: len(about & words(o["passage"]))) if len(out) % 2 else others[0]
        out.append({**r, "passage": pick["passage"], "label": LABELS.index("unsupported"), "source": "unrelated"})
    return out


def load_splits(seed=13):
    rng = random.Random(seed)
    out = {name: [] for name, _ in SPLITS}
    scifact = list(_abstract_rows("multivers/data/scifact", ["claims_train_cited.jsonl", "claims_dev_cited.jsonl"], "scifact", rng))
    health = list(_abstract_rows("multivers/data/healthver", ["claims_train.jsonl", "claims_dev.jsonl", "claims_test.jsonl"], "healthver", rng))
    for part in (_split_by_group(scifact, rng), _split_by_group(list(_semanticcite()), rng), _split_by_intersection(health, rng)):
        for name, rows in part.items():
            out[name] += rows
    plain = list(out["train"])
    out["train"] += swapped_rows(plain, rng) + flipped_rows(plain, rng) + unrelated_rows(plain, rng, 900)
    for rows in out.values():
        rng.shuffle(rows)
    return out


def load_external():
    m = {"Correct": 0, "Incorrect": 2, "Unrelated": 3}
    with open(ROOT / "scicite_val.tsv", encoding="utf-8", newline="") as f:
        return [dict(claim=r["Citation_context"].strip(), passage=r["Cited_content"].strip(), label=m[r["Label"]],
                     doc="scicite", source="scicite", twist=r["Twist_category"]) for r in csv.DictReader(f, delimiter="\t")]


if __name__ == "__main__":
    from collections import Counter
    for name, rows in load_splits().items():
        print(name, len(rows), dict(Counter((r["source"], LABELS[r["label"]] if r["label"] >= 0 else "neither") for r in rows)))
    print("external", len(load_external()))
