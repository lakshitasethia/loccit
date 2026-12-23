# Model card: the Loccit judge

**What it does.** It reads one claim and one passage, and gives four probabilities: supported, partly supported, contradicted, or not there.

**What it is.** [`cross-encoder/nli-deberta-v3-small`](https://huggingface.co/cross-encoder/nli-deberta-v3-small), changed from three answers to four and trained further by us. The word table was kept fixed during training. It is served with ONNX on a CPU.

**What it is for.** Pointing a person to the right line in a source. It should never be the only reason to reject a paper or accuse someone.

## Results

<!-- results:start -->
<!-- results:end -->

## Training data

| Data | Used for | Licence |
|---|---|---|
| [SciFact](https://github.com/allenai/scifact) | Training and testing | CC BY 4.0 for claims, ODC-By 1.0 for abstracts |
| [HealthVer](https://github.com/sarrouti/HealthVer) | Training and testing | CC BY 4.0 |
| [SemanticCite](https://huggingface.co/datasets/sebsigma/SemanticCite-Dataset) | Training and testing | CC BY-NC 4.0 |
| SciCiteVal | Outside exam only | CC BY 4.0 |

We also made three kinds of training rows from the training split:

- **Reversed claims.** "Increases" becomes "decreases", or "is" becomes "is not".
- **Changed figures.** 40% becomes 4%, for example.
- **Unrelated passages.** A claim next to a passage from another paper.

No paper appears in both training and testing. SemanticCite does not separate "contradicted" from "not there", so its rows teach the model only that a claim is not supported.

## Limits

- **It misses twisted claims.** If a claim uses the right words but changes the finding, the model may still call it supported. See the recall for "contradicted" above.
- **The outside exam is not fully blind.** We never trained on it, but the first model's weak score there is why we added reversed claims. We chose between models on our own validation set.
- **It mostly learned from medicine and computer science.** Expect it to do worse elsewhere.
- **It reads English only**, and one passage at a time, so it cannot combine evidence from two places.

The weights are for non-commercial use only, because SemanticCite is. The base model is under Apache 2.0.
