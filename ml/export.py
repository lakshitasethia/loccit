"""Packs the trained judge for a small CPU function: ONNX, 8-bit weights, plus calibration."""
import argparse
import json
import shutil
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from tokenizers import Tokenizer
from transformers import AutoModelForSequenceClassification, AutoTokenizer

from data import LABELS, load_external, load_splits
from train import MAX_LEN, RUNS, encode

HERE = Path(__file__).parent


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--name", default="judge")
    args = a.parse_args()
    src, out, tmp = RUNS / args.name, HERE.parent / "judge" / "model", HERE / "runs" / "onnx"
    out.mkdir(parents=True, exist_ok=True); tmp.mkdir(parents=True, exist_ok=True)
    tok = AutoTokenizer.from_pretrained(src)
    model = AutoModelForSequenceClassification.from_pretrained(src).float().eval()
    x = tok(["a passage"] * 2, ["a claim here"] * 2, return_tensors="pt")
    names = ["input_ids", "attention_mask"]

    class Wrap(torch.nn.Module):
        def __init__(self, m):
            super().__init__(); self.m = m
        def forward(self, input_ids, attention_mask):
            return self.m(input_ids=input_ids, attention_mask=attention_mask).logits

    axes = {n: {0: "batch", 1: "seq"} for n in names} | {"logits": {0: "batch"}}
    torch.onnx.export(Wrap(model), tuple(x[n] for n in names), str(tmp / "full.onnx"), input_names=names, output_names=["logits"], dynamic_axes=axes, opset_version=17, dynamo=False)
    quantize_dynamic(tmp / "full.onnx", out / "model.onnx", weight_type=QuantType.QInt8, per_channel=True)
    shutil.copy(src / "tokenizer.json", out / "tokenizer.json")
    T = json.loads((HERE / "results" / f"{args.name}.json").read_text())["temperature"]
    (out / "config.json").write_text(json.dumps(dict(labels=LABELS, temperature=T, max_len=MAX_LEN)))

    rows = load_splits()["test"][:150] + load_external()[:150]
    s = ort.InferenceSession(str(out / "model.onnx"), providers=["CPUExecutionProvider"])
    same = 0
    for i in range(0, len(rows), 10):
        b = encode(tok, rows[i:i + 10])
        with torch.no_grad():
            full = model(input_ids=b["input_ids"], attention_mask=b["attention_mask"]).logits.numpy().argmax(-1)
        small = s.run(None, {n: b[n].numpy() for n in names})[0].argmax(-1)
        same += int((full == small).sum())
    print(f"size {(out / 'model.onnx').stat().st_size / 1e6:.0f} MB, agreement {same / len(rows):.3f}")
    (HERE / "results" / f"{args.name}-export.json").write_text(json.dumps(dict(agreement=round(same / len(rows), 3), n=len(rows), mb=round((out / 'model.onnx').stat().st_size / 1e6))))


if __name__ == "__main__":
    main()
