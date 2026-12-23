import random
import pytest
from data import LABELS, NEITHER, load_splits, number_swap, load_external


@pytest.fixture(scope="module")
def splits():
    return load_splits(seed=13)


def test_no_source_document_is_in_two_splits(splits):
    docs = {name: {r["doc"] for r in rows} for name, rows in splits.items()}
    assert not docs["train"] & docs["val"]
    assert not docs["train"] & docs["test"]
    assert not docs["val"] & docs["test"]


def test_no_claim_is_in_two_splits(splits):
    claims = {name: {r["claim"].lower() for r in rows} for name, rows in splits.items()}
    assert not claims["train"] & claims["test"]
    assert not claims["train"] & claims["val"]


def test_every_label_is_known_and_all_appear(splits):
    allowed = set(range(len(LABELS))) | {NEITHER}
    for rows in splits.values():
        assert {r["label"] for r in rows} <= allowed
    assert set(range(len(LABELS))) <= {r["label"] for r in splits["train"]}


def test_semanticcite_unsupported_stays_ambiguous(splits):
    rows = [r for r in splits["train"] if r["source"] == "semanticcite"]
    assert any(r["label"] == NEITHER for r in rows)
    assert not any(r["label"] in (LABELS.index("contradicted"), LABELS.index("unsupported")) for r in rows)


def test_number_swap_always_changes_the_value():
    rng = random.Random(1)
    for claim in ["BLEU rises by 4 points", "a 0.4 point gain", "in 1,200 patients", "10% of cases"]:
        for _ in range(50):
            assert number_swap(claim, rng) != claim
    assert number_swap("no figures here", rng) is None


def test_external_exam_never_overlaps_training(splits):
    train = {r["passage"][:200] for r in splits["train"]}
    assert not train & {r["passage"][:200] for r in load_external()}


def test_digits_inside_names_are_not_figures():
    rng = random.Random(2)
    for name in ["COVID-19 spreads by air", "GPT-3 is large", "IL-6 rises", "H1N1 returned", "a SARS-CoV-2 variant"]:
        assert number_swap(name, rng) is None
    assert "COVID-19" in number_swap("COVID-19 killed 40 people", rng)
