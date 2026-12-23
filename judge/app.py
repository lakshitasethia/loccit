"""The citation judge: claim and passage in, four calibrated probabilities out. CPU only."""
import asyncio
import hmac
import json
import os
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL = Path(__file__).resolve().parent / "model"
MAX_PAIRS, MAX_CHARS, MAX_BODY = 16, 4000, 200_000
_loaded = None


def weights():
    """The model is stored in parts because hosts cap single files at 100 MB."""
    parts = sorted(MODEL.glob("model.onnx.part-*"))
    if not parts:
        raise FileNotFoundError("No model parts found. See judge/README.md")
    return b"".join(p.read_bytes() for p in parts)


def load():
    global _loaded
    if _loaded is None:
        cfg = json.loads((MODEL / "config.json").read_text())
        tok = Tokenizer.from_file(str(MODEL / "tokenizer.json"))
        tok.enable_truncation(cfg["max_len"], strategy="longest_first")
        tok.enable_padding(pad_id=tok.token_to_id("[PAD]"), pad_token="[PAD]")
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = int(os.environ.get("JUDGE_THREADS", "1"))
        _loaded = cfg, tok, ort.InferenceSession(weights(), opts, providers=["CPUExecutionProvider"])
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


async def read(receive):
    body = b""
    while True:
        m = await receive()
        body += m.get("body", b"")
        if len(body) > MAX_BODY:
            return None
        if not m.get("more_body"):
            return body


async def app(scope, receive, send):
    """A bare ASGI app: one route needs no web framework."""
    if scope["type"] == "lifespan":
        while (m := await receive())["type"] != "lifespan.shutdown":
            await send({"type": m["type"] + ".complete"})
        return await send({"type": "lifespan.shutdown.complete"})
    if scope["type"] != "http":
        return

    async def reply(status, obj):
        await send({"type": "http.response.start", "status": status, "headers": [(b"content-type", b"application/json")]})
        await send({"type": "http.response.body", "body": json.dumps(obj).encode()})

    if scope["method"] != "POST":
        return await reply(200, {"ok": True})
    secret = os.environ.get("JUDGE_SECRET", "")
    given = dict(scope["headers"]).get(b"authorization", b"")
    if not secret or not hmac.compare_digest(given, f"Bearer {secret}".encode()):
        return await reply(401, {"error": "Not allowed"})
    body = await read(receive)
    if body is None:
        return await reply(413, {"error": "Request too large"})
    try:
        pairs = check(json.loads(body))
    except ValueError as e:
        return await reply(400, {"error": str(e)})
    await reply(200, {"scores": await asyncio.to_thread(judge, pairs)})
