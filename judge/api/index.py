"""The citation judge: claim and passage in, four calibrated probabilities out. CPU only."""
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL = Path(__file__).resolve().parent.parent / "model"
MAX_PAIRS, MAX_CHARS, MAX_BODY = 16, 4000, 200_000
_loaded = None


def load():
    global _loaded
    if _loaded is None:
        cfg = json.loads((MODEL / "config.json").read_text())
        tok = Tokenizer.from_file(str(MODEL / "tokenizer.json"))
        tok.enable_truncation(cfg["max_len"], strategy="only_first")
        tok.enable_padding(pad_id=tok.token_to_id("[PAD]"), pad_token="[PAD]")
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = int(os.environ.get("JUDGE_THREADS", "1"))
        _loaded = cfg, tok, ort.InferenceSession(str(MODEL / "model.onnx"), opts, providers=["CPUExecutionProvider"])
    return _loaded


def judge(pairs):
    cfg, tok, session = load()
    order = sorted(range(len(pairs)), key=lambda i: len(pairs[i]["passage"]))
    out = [None] * len(pairs)
    for i in range(0, len(order), 4):
        ids = order[i:i + 4]
        enc = tok.encode_batch([(pairs[j]["passage"], pairs[j]["claim"]) for j in ids])
        feed = {"input_ids": np.array([e.ids for e in enc], dtype=np.int64), "attention_mask": np.array([e.attention_mask for e in enc], dtype=np.int64)}
        x = session.run(None, feed)[0] / cfg["temperature"]
        p = np.exp(x - x.max(-1, keepdims=True))
        p /= p.sum(-1, keepdims=True)
        for j, row in zip(ids, p):
            out[j] = {label: round(float(v), 4) for label, v in zip(cfg["labels"], row)}
    return out


def check(body):
    pairs = body.get("pairs") if isinstance(body, dict) else None
    if not isinstance(pairs, list) or not 1 <= len(pairs) <= MAX_PAIRS:
        raise ValueError(f"Send 1 to {MAX_PAIRS} pairs")
    for p in pairs:
        if not isinstance(p, dict) or not all(isinstance(p.get(k), str) and p[k].strip() for k in ("claim", "passage")):
            raise ValueError("Each pair needs a claim and a passage")
    return [{"claim": p["claim"][:1500], "passage": p["passage"][:MAX_CHARS]} for p in pairs]


class handler(BaseHTTPRequestHandler):
    def _send(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self._send(200, {"ok": True})

    def do_POST(self):
        secret = os.environ.get("JUDGE_SECRET", "")
        if not secret or not hmac.compare_digest(self.headers.get("authorization", ""), f"Bearer {secret}"):
            return self._send(401, {"error": "Not allowed"})
        size = int(self.headers.get("content-length") or 0)
        if not 0 < size <= MAX_BODY:
            return self._send(413, {"error": "Request too large"})
        try:
            pairs = check(json.loads(self.rfile.read(size)))
        except ValueError as e:
            return self._send(400, {"error": str(e)})
        self._send(200, {"scores": judge(pairs)})

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    from http.server import ThreadingHTTPServer
    load()
    print("judge on http://127.0.0.1:8787", flush=True)
    ThreadingHTTPServer(("127.0.0.1", 8787), handler).serve_forever()
