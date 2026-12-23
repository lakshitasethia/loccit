"""Downloads the model weights named in model/manifest.json and checks each one's fingerprint."""
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

MODEL = Path(__file__).resolve().parent / "model"


def fetch(manifest, folder, opener=urllib.request.urlopen):
    for f in manifest["files"]:
        path = folder / Path(f["name"]).name
        if not (path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == f["sha256"]):
            with opener(manifest["base"] + f["name"]) as r:
                data = r.read()
            if hashlib.sha256(data).hexdigest() != f["sha256"]:
                raise SystemExit(f"{f['name']} does not match its fingerprint")
            path.write_bytes(data)
        print("ready", f["name"], flush=True)


if __name__ == "__main__":
    sys.stdout.reconfigure(line_buffering=True)
    fetch(json.loads((MODEL / "manifest.json").read_text()), MODEL)
