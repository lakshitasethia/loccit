"""Runs against the packed model, the same files that are deployed."""
import hashlib
import io
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
from app import check, judge
from fetch_model import fetch


def test_scores_are_probabilities_in_the_order_asked():
    long = "The river ran past the old mill. " * 60
    pairs = [{"claim": "Dropout reduces overfitting.", "passage": long}, {"claim": "Dropout reduces overfitting.", "passage": "We show that dropout significantly reduces overfitting."}]
    a, b = judge(pairs)
    for s in (a, b):
        assert abs(sum(s.values()) - 1) < 0.01
    assert max(a, key=a.get) == "unsupported"
    assert max(b, key=b.get) == "supported"


def test_an_opposite_finding_is_not_supported():
    [s] = judge([{"claim": "Dropout increases overfitting.", "passage": "We show that dropout significantly reduces overfitting in neural networks."}])
    assert max(s, key=s.get) == "contradicted"


@pytest.mark.parametrize("body", [None, {}, {"pairs": []}, {"pairs": [{"claim": "x"}]}, {"pairs": [{"claim": "x", "passage": " "}]}, {"pairs": [{"claim": "x", "passage": "y"}] * 17}])
def test_bad_requests_are_refused(body):
    with pytest.raises(ValueError):
        check(body)


def test_a_tampered_model_file_is_refused(tmp_path):
    m = {"base": "https://x/", "files": [{"name": "w.part-00", "sha256": hashlib.sha256(b"good").hexdigest()}]}
    with pytest.raises(SystemExit):
        fetch(m, tmp_path, lambda url: io.BytesIO(b"evil"))
    assert not (tmp_path / "w.part-00").exists()
    fetch(m, tmp_path, lambda url: io.BytesIO(b"good"))
    assert (tmp_path / "w.part-00").read_bytes() == b"good"
