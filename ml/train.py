"""Fine-tunes a small NLI model into the citation judge.

SemanticCite's "unsupported" does not say whether the source contradicts the claim or is
silent, so those rows are trained on -log(p_contradicted + p_unsupported) and never forced
into a class nobody labelled.
"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
from sklearn.metrics import f1_score
from transformers import AutoModelForSequenceClassification, AutoTokenizer, get_linear_schedule_with_warmup

from data import LABELS, NEITHER, load_splits

# A local copy in data/base is used when present, because the hub client can be slow.
BASE = str(p) if (p := Path(__file__).parent / "data" / "base").exists() else "cross-encoder/nli-deberta-v3-small"
MAX_LEN = 320
RUNS = Path(__file__).parent / "runs"
C, U = LABELS.index("contradicted"), LABELS.index("unsupported")


def device():
    return "mps" if torch.backends.mps.is_available() else "cpu"


def build(base=BASE):
    """Starts each new class from the pretrained NLI class it is closest to."""
    tok = AutoTokenizer.from_pretrained(base)
    model = AutoModelForSequenceClassification.from_pretrained(base).float()
    names = {v.lower(): k for k, v in model.config.id2label.items()}
    con, ent, neu = names["contradiction"], names["entailment"], names["neutral"]
    old = model.classifier
    new = torch.nn.Linear(old.in_features, len(LABELS))
    with torch.no_grad():
        for i, src in enumerate([[ent], [ent, neu], [con], [neu]]):
            new.weight[i] = old.weight[src].mean(0)
            new.bias[i] = old.bias[src].mean(0)
    model.classifier = new
    model.num_labels = model.config.num_labels = len(LABELS)
    model.config.id2label = dict(enumerate(LABELS))
    model.config.label2id = {l: i for i, l in enumerate(LABELS)}
    return tok, model


def loss_fn(logits, labels, weights):
    logp = torch.log_softmax(logits.float(), -1)
    known = labels != NEITHER
    picked = logp.gather(1, labels.clamp(min=0).unsqueeze(1)).squeeze(1) * weights[labels.clamp(min=0)]
    either = torch.logsumexp(logp[:, [C, U]], -1)
    return -torch.where(known, picked, either).mean()


def encode(tok, rows):
    return tok([r["passage"] for r in rows], [r["claim"] for r in rows], truncation="longest_first",
               max_length=MAX_LEN, padding=True, pad_to_multiple_of=64, return_tensors="pt")


@torch.no_grad()
def predict(tok, model, rows, bs=32):
    model.eval()
    order = sorted(range(len(rows)), key=lambda i: len(rows[i]["passage"]))
    out = np.zeros((len(rows), model.config.num_labels), dtype=np.float32)
    for i in range(0, len(order), bs):
        ids = order[i:i + bs]
        batch = encode(tok, [rows[j] for j in ids]).to(model.device)
        out[ids] = model(**batch).logits.float().cpu().numpy()
    return out


def score(logits, rows):
    """Four-way on rows with a definite label; three-way (contradicted and unsupported merged) on all rows."""
    y, p = np.array([r["label"] for r in rows]), logits.argmax(-1)
    known = y != NEITHER
    merge = lambda a: np.where((a == NEITHER) | (a == C) | (a == U), 2, a)
    return dict(macro_f1_4way=float(f1_score(y[known], p[known], average="macro", labels=range(4), zero_division=0)),
                macro_f1_3way=float(f1_score(merge(y), merge(p), average="macro", labels=range(3), zero_division=0)))


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--epochs", type=int, default=3)
    a.add_argument("--lr", type=float, default=2e-5)
    a.add_argument("--bs", type=int, default=16)
    a.add_argument("--seed", type=int, default=13)
    a.add_argument("--max-steps", type=int, default=0)
    a.add_argument("--name", default="judge-v2")
    args = a.parse_args()
    torch.manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    data = load_splits()
    train, val = data["train"], data["val"]
    tok, model = build()
    # The word embeddings are 98M of 142M parameters. Freezing them saves over a gigabyte and
    # makes sense with only a few thousand examples.
    for p in model.deberta.embeddings.parameters():
        p.requires_grad = False
    model.to(device())
    counts = np.bincount([r["label"] for r in train if r["label"] != NEITHER], minlength=4)
    weights = torch.tensor((counts.sum() / (4 * counts)) ** 0.5, dtype=torch.float32, device=model.device)
    decay = [p for p in model.parameters() if p.requires_grad and p.ndim > 1]
    rest = [p for p in model.parameters() if p.requires_grad and p.ndim <= 1]
    opt = torch.optim.AdamW([{"params": decay, "weight_decay": 0.01}, {"params": rest, "weight_decay": 0.0}], lr=args.lr)
    steps = len(train) // args.bs * args.epochs
    sched = get_linear_schedule_with_warmup(opt, steps // 10, steps)
    out, best, done, log = RUNS / args.name, -1.0, 0, []
    print("before", score(predict(tok, model, val), val), flush=True)
    t0 = time.time()
    for epoch in range(args.epochs):
        model.train()
        # Batches of similar length waste less padding; batch order stays random.
        order = sorted(rng.permutation(len(train)), key=lambda i: len(train[i]["passage"]) // 200)
        batches = [order[i:i + args.bs] for i in range(0, len(order) - args.bs + 1, args.bs)]
        rng.shuffle(batches)
        for ids in batches:
            rows = [train[i] for i in ids]
            batch = encode(tok, rows).to(model.device)
            loss = loss_fn(model(**batch).logits, torch.tensor([r["label"] for r in rows], device=model.device), weights)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step(); sched.step(); opt.zero_grad(set_to_none=True)
            done += 1
            if done % 50 == 0 or done == 10:
                print(f"step {done}/{steps} loss {loss.item():.3f} {done / (time.time() - t0):.2f} it/s", flush=True)
            if args.max_steps and done >= args.max_steps:
                print(f"{done / (time.time() - t0):.2f} it/s of {steps} steps"); return
        s = {**score(predict(tok, model, val), val), "epoch": epoch + 1}
        log.append(s); print(s, flush=True)
        if (key := s["macro_f1_4way"] + s["macro_f1_3way"]) > best:
            best = key
            out.mkdir(parents=True, exist_ok=True)
            model.save_pretrained(out); tok.save_pretrained(out)
    (out / "log.json").write_text(json.dumps(dict(args=vars(args), base=BASE, history=log, minutes=(time.time() - t0) / 60), indent=2))


if __name__ == "__main__":
    main()
