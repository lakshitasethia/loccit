# Model card: the Loccit judge

**What it does.** It reads one claim and one passage, and gives four probabilities: supported, partly supported, contradicted, or not there.

**What it is.** [`cross-encoder/nli-deberta-v3-small`](https://huggingface.co/cross-encoder/nli-deberta-v3-small), changed from three answers to four and trained further by us. The word table was kept fixed during training. It is served with ONNX on a CPU.

**What it is for.** Pointing a person to the right line in a source. It should never be the only reason to reject a paper or accuse someone.

## Results

<!-- results:start -->
Scores are macro F1, from 0 to 1, for the model without the agent. The range is a 95% interval.

| Exam | Before our training | After |
|---|---|---|
| Outside exam, 1,034 citations | 0.44 | **0.61** (0.58 to 0.64) |
| Our own test set, 485 citations | 0.26 | **0.66** (0.61 to 0.71) |

On the outside exam the model answered 60% of the time and held back on the rest. When it did answer:

| It said | Times | It was right |
|---|---|---|
| Supported | 144 | 63% |
| Contradicted | 55 | 86% |
| Not there | 425 | 96% |

**Outside exam (SciCiteVal)**

| Answer | Precision | Recall | F1 | Rows |
|---|---|---|---|---|
| Supported | 0.57 | 0.51 | 0.54 | 302 |
| Contradicted | 0.73 | 0.22 | 0.34 | 302 |
| Not there | 0.91 | 0.97 | 0.94 | 430 |

Calibration error: 0.143

**Our own test set**

| Answer | Precision | Recall | F1 | Rows |
|---|---|---|---|---|
| Supported | 0.71 | 0.63 | 0.67 | 177 |
| Partly supported | 0.69 | 0.59 | 0.64 | 71 |
| Contradicted | 0.51 | 0.65 | 0.57 | 72 |
| Not there | 0.74 | 0.78 | 0.76 | 165 |

Calibration error: 0.050

**False alarms.** We paired 300 test claims with passages from other papers. The model called 97% of them "not there", which is correct. It was confident and wrong on 1%.
<!-- results:end -->

## Why this version

We trained two models. This one adds reversed claims and unrelated passages. On our validation set it scored slightly lower than the first (0.63 against 0.65), which is within the noise. We chose it because it is much better on unrelated text, which is most of what the live site shows it: it was confident and wrong on 0.7%, against 4.3% for the first.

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
