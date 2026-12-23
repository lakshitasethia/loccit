"""Scores the judge against simple baselines. Every number on the site comes from this file's output.

Thresholds and temperature are chosen on validation data. The test split and the external
exam are only ever scored, never tuned on.
"""
import argparse
import json
import random
import time
from collections import Counter
from pathlib import Path

import numpy as np
import torch
from sklearn.metrics import confusion_matrix, f1_score, precision_recall_fscore_support
from transformers import AutoModelForSequenceClassification, AutoTokenizer

from data import LABELS, NEITHER, load_external, load_splits, swapped_rows, unrelated_rows
from train import BASE, RUNS, device, predict

HERE = Path(__file__).parent
SHORT = lambda rows: [{**r, "passage": " ".join(r["passage"].split()[:220])} for r in rows]


def softmax(x):
    e = np.exp(x - x.max(-1, keepdims=True))
    return e / e.sum(-1, keepdims=True)


def fit_temperature(logits, y):
    grid = np.arange(0.5, 5.01, 0.05)
    nll = [-np.log(softmax(logits / t)[np.arange(len(y)), y] + 1e-9).mean() for t in grid]
    return float(grid[int(np.argmin(nll))])


def ece(probs, y, bins=10):
    """Expected calibration error: how far stated confidence is from the real hit rate."""
    conf, hit = probs.max(-1), probs.argmax(-1) == y
    edges = np.linspace(0, 1, bins + 1)
    total = 0.0
    for lo, hi in zip(edges, edges[1:]):
        m = (conf > lo) & (conf <= hi)
        if m.any():
            total += m.mean() * abs(hit[m].mean() - conf[m].mean())
    return float(total)


def interval(y, p, labels, n=1000, seed=0):
    rng = np.random.default_rng(seed)
    f = [f1_score(y[i], p[i], average="macro", labels=labels, zero_division=0) for i in (rng.integers(0, len(y), len(y)) for _ in range(n))]
    return [round(float(np.percentile(f, q)), 3) for q in (2.5, 97.5)]


def report(probs, rows, labels):
    y = np.array([r["label"] for r in rows])
    known = y != NEITHER
    y, probs = y[known], probs[known]
    p = probs.argmax(-1)
    pr, rc, f1, n = precision_recall_fscore_support(y, p, labels=labels, zero_division=0)
    return dict(n=int(len(y)), accuracy=round(float((p == y).mean()), 3),
                macro_f1=round(float(f1_score(y, p, average="macro", labels=labels, zero_division=0)), 3),
                ci95=interval(y, p, labels), ece=round(ece(probs, y), 3),
                per_class={LABELS[l]: dict(precision=round(float(a), 3), recall=round(float(b), 3), f1=round(float(c), 3), n=int(d))
                           for l, a, b, c, d in zip(labels, pr, rc, f1, n)},
                confusion=confusion_matrix(y, p, labels=range(4)).tolist())


def abstaining(probs, rows, threshold=0.6):
    """What a user sees: how often it answers, and how often it is right when it does."""
    y = np.array([r["label"] for r in rows])
    m = (y != NEITHER) & (probs.max(-1) >= threshold)
    said = {LABELS[k]: dict(times=int((probs[m].argmax(-1) == k).sum()), right=round(float((y[m][probs[m].argmax(-1) == k] == k).mean()), 3)) for k in range(4) if (probs[m].argmax(-1) == k).any()}
    return dict(threshold=threshold, when_it_says=said, answered=round(float(m.sum() / (y != NEITHER).sum()), 3),
                accuracy_when_answered=round(float((probs[m].argmax(-1) == y[m]).mean()), 3))


def untuned(rows):
    """The same base model before training, mapped straight from its own three classes."""
    tok = AutoTokenizer.from_pretrained(BASE)
    m = AutoModelForSequenceClassification.from_pretrained(BASE).float().to(device())
    ids = {v.lower(): k for k, v in m.config.id2label.items()}
    p = softmax(predict(tok, m, rows))
    out = np.zeros((len(rows), 4))
    out[:, 0], out[:, 2], out[:, 3] = p[:, ids["entailment"]], p[:, ids["contradiction"]], p[:, ids["neutral"]]
    return out


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--name", default="judge-v2")
    args = a.parse_args()
    split, ext = load_splits(), SHORT(load_external())
    val, test = split["val"], split["test"]
    tok = AutoTokenizer.from_pretrained(RUNS / args.name)
    model = AutoModelForSequenceClassification.from_pretrained(RUNS / args.name).float().to(device())
    vl, vy = predict(tok, model, val), np.array([r["label"] for r in val])
    T = fit_temperature(vl[vy != NEITHER], vy[vy != NEITHER])
    prob = lambda rows: softmax(predict(tok, model, rows) / T)
    t0 = time.time()
    ptest, pext = prob(test), prob(ext)
    secs = time.time() - t0

    swaps = swapped_rows(test, random.Random(99))
    pairs = [(s, next(r for r in test if r["doc"] == s["doc"] and r["passage"] == s["passage"] and r["label"] == 0)) for s in swaps]
    ps = prob(swaps) if swaps else np.zeros((0, 4))
    far = unrelated_rows(test, random.Random(7), 300)
    pf = prob(far)
    base_test, base_ext = untuned(test), untuned(ext)
    top = Counter(r["label"] for r in split["train"] if r["label"] != NEITHER).most_common(1)[0][0]
    guess = lambda rows: np.eye(4)[[top] * len(rows)]
    allc, extc = [0, 1, 2, 3], [0, 2, 3]
    out = dict(
        model=args.name, base="cross-encoder/nli-deberta-v3-small", temperature=round(T, 2), seconds_per_pair=round(secs / (len(test) + len(ext)), 4),
        sizes={k: len(v) for k, v in split.items()},
        val=dict(judge=report(softmax(vl / T), val, allc), abstaining=abstaining(softmax(vl / T), val)),
        test=dict(judge=report(ptest, test, allc), untuned=report(base_test, test, allc), majority=report(guess(test), test, allc), abstaining=abstaining(ptest, test)),
        external=dict(dataset="SciCiteVal", note="Never trained on. The first model's weak score here led us to add reversed claims to training, so it is not a fully blind exam. It has no 'partly' label.",
                      judge=report(pext, ext, extc), untuned=report(base_ext, ext, extc), majority=report(guess(ext), ext, extc), abstaining=abstaining(pext, ext)),
        by_source={s: report(ptest[[i for i, r in enumerate(test) if r["source"] == s]], [r for r in test if r["source"] == s], sorted({r["label"] for r in test if r["source"] == s and r["label"] != NEITHER}))["macro_f1"] for s in ("scifact", "healthver", "semanticcite")},
        unrelated_test=dict(n=len(far), called={LABELS[k]: round(float((pf.argmax(-1) == k).mean()), 3) for k in range(4)},
                            sure_and_wrong=round(float(((pf.argmax(-1) != 3) & (pf.max(-1) >= 0.6)).mean()), 3)),
        number_test=dict(n=len(swaps), still_called_supported=round(float((ps.argmax(-1) == 0).mean()), 3) if swaps else None, pairs=len(pairs)))
    (HERE / "results").mkdir(exist_ok=True)
    (HERE / "results" / f"{args.name}.json").write_text(json.dumps(out, indent=2))
    for where in ("test", "external"):
        print(where, {k: (v["macro_f1"], v["ci95"], v["accuracy"]) for k, v in out[where].items() if isinstance(v, dict) and "macro_f1" in v}, out[where]["abstaining"])
        print("  per class", {k: v["f1"] for k, v in out[where]["judge"]["per_class"].items()}, "ece", out[where]["judge"]["ece"])
    print("val", out["val"]["judge"]["macro_f1"], out["val"]["abstaining"])
    print("by source", out["by_source"], "| T", T, "| numbers", out["number_test"], "| unrelated", out["unrelated_test"])


if __name__ == "__main__":
    main()
