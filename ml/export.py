"""Packs the trained judge for a small CPU function: ONNX, an 8-bit word table, 16-bit weights, plus calibration."""
import argparse
import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnx import helper, numpy_helper
from onnxruntime.quantization import QuantType, quantize_dynamic
from tokenizers import Tokenizer
from transformers import AutoModelForSequenceClassification, AutoTokenizer

from data import LABELS, load_external, load_splits
from train import MAX_LEN, RUNS, encode

HERE = Path(__file__).parent
PART = 45_000_000
RELEASE = "https://github.com/lakshitasethia/loccit/releases/download/"


def halve(src, dst):
    """Stores the remaining weights in 16 bits. A cast widens them again at load, so the maths is unchanged."""
    m = onnx.load(src)
    keep, casts = [], []
    for t in m.graph.initializer:
        if t.data_type != onnx.TensorProto.FLOAT or np.prod(t.dims) < 1024:
            keep.append(t)
            continue
        keep.append(numpy_helper.from_array(numpy_helper.to_array(t).astype(np.float16), t.name + "_half"))
        casts.append(helper.make_node("Cast", [t.name + "_half"], [t.name], to=onnx.TensorProto.FLOAT))
    del m.graph.initializer[:]
    m.graph.initializer.extend(keep)
    nodes = casts + list(m.graph.node)
    del m.graph.node[:]
    m.graph.node.extend(nodes)
    onnx.save(m, dst)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--name", default="judge-v2")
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
    torch.onnx.export(Wrap(model).eval(), tuple(x[n] for n in names), str(tmp / "full.onnx"), input_names=names, output_names=["logits"], dynamic_axes=axes, opset_version=17, dynamo=False)
    table_path, small_path = tmp / "table.onnx", tmp / "small.onnx"
    # Only the word table is compressed. Compressing the attention layers too would save another
    # 100 MB, but in testing it changed 9 to 19% of the answers.
    quantize_dynamic(tmp / "full.onnx", table_path, weight_type=QuantType.QInt8, op_types_to_quantize=["Gather"])
    halve(table_path, small_path)
    for old in out.glob("model.onnx.part-*"):
        old.unlink()
    blob, files = small_path.read_bytes(), []
    for i, start in enumerate(range(0, len(blob), PART)):
        part = out / f"model.onnx.part-{i:02d}"
        part.write_bytes(blob[start:start + PART])
        files.append(dict(name=part.name, sha256=hashlib.sha256(part.read_bytes()).hexdigest()))
    (out / "manifest.json").write_text(json.dumps(dict(base=f"{RELEASE}{args.name}/", files=files), indent=2))
    shutil.copy(src / "tokenizer.json", out / "tokenizer.json")
    T = json.loads((HERE / "results" / f"{args.name}.json").read_text())["temperature"]
    (out / "config.json").write_text(json.dumps(dict(labels=LABELS, temperature=T, max_len=MAX_LEN)))

    rows = load_splits()["test"][:150] + load_external()[:150]
    s = ort.InferenceSession(str(small_path), providers=["CPUExecutionProvider"])
    same = 0
    for i in range(0, len(rows), 10):
        b = encode(tok, rows[i:i + 10])
        with torch.no_grad():
            full = model(input_ids=b["input_ids"], attention_mask=b["attention_mask"]).logits.numpy().argmax(-1)
        small = s.run(None, {n: b[n].numpy() for n in names})[0].argmax(-1)
        same += int((full == small).sum())
    print(f"size {small_path.stat().st_size / 1e6:.0f} MB, agreement {same / len(rows):.3f}")
    (HERE / "results" / f"{args.name}-export.json").write_text(json.dumps(dict(agreement=round(same / len(rows), 3), n=len(rows), mb=round(small_path.stat().st_size / 1e6))))


if __name__ == "__main__":
    main()
