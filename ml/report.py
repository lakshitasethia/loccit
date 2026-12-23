"""Writes the measured results into the README and the model card, so no score is typed by hand."""
import argparse
import json
from pathlib import Path

HERE = Path(__file__).parent
START, END = "<!-- results:start -->", "<!-- results:end -->"
NAMES = {"supported": "Supported", "partly": "Partly supported", "contradicted": "Contradicted", "unsupported": "Not there"}
pct = lambda x: f"{x * 100:.0f}%"


def short(r):
    e, t = r["external"], r["test"]
    rows = [f"| Outside exam, {e['judge']['n']:,} citations | {e['untuned']['macro_f1']:.2f} | **{e['judge']['macro_f1']:.2f}** ({e['judge']['ci95'][0]:.2f} to {e['judge']['ci95'][1]:.2f}) |",
            f"| Our own test set, {t['judge']['n']:,} citations | {t['untuned']['macro_f1']:.2f} | **{t['judge']['macro_f1']:.2f}** ({t['judge']['ci95'][0]:.2f} to {t['judge']['ci95'][1]:.2f}) |"]
    said = e["abstaining"]["when_it_says"]
    lines = "\n".join(f"| {NAMES[k]} | {v['times']} | {pct(v['right'])} |" for k, v in said.items() if k != "partly")
    return f"""Scores are macro F1, from 0 to 1, for the model without the agent. The range is a 95% interval.

| Exam | Before our training | After |
|---|---|---|
{chr(10).join(rows)}

On the outside exam the model answered {pct(e['abstaining']['answered'])} of the time and held back on the rest. When it did answer:

| It said | Times | It was right |
|---|---|---|
{lines}"""


def full(r):
    def table(part, title):
        rows = "\n".join(f"| {NAMES[k]} | {v['precision']:.2f} | {v['recall']:.2f} | {v['f1']:.2f} | {v['n']} |" for k, v in part["judge"]["per_class"].items())
        return f"**{title}**\n\n| Answer | Precision | Recall | F1 | Rows |\n|---|---|---|---|---|\n{rows}\n\nCalibration error: {part['judge']['ece']:.3f}"
    u = r["unrelated_test"]
    return f"""{short(r)}

{table(r['external'], 'Outside exam (SciCiteVal)')}

{table(r['test'], 'Our own test set')}

**False alarms.** We paired {u['n']} test claims with passages from other papers. The model called {pct(u['called']['unsupported'])} of them "not there", which is correct. It was confident and wrong on {pct(u['sure_and_wrong'])}."""


def put(path, text):
    s = path.read_text()
    a, b = s.index(START) + len(START), s.index(END)
    path.write_text(f"{s[:a]}\n{text}\n{s[b:]}")


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--name", default="judge-v2")
    r = json.loads((HERE / "results" / f"{a.parse_args().name}.json").read_text())
    put(HERE.parent / "README.md", short(r))
    put(HERE / "MODEL_CARD.md", full(r))
    print("written")
