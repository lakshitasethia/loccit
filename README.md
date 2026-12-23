# Loccit

**[loccit.vercel.app](https://loccit.vercel.app)**

Papers often cite sources that do not say what is claimed. Loccit reads a paper, opens each source it cites, and shows you the line that backs the claim, or the one that conflicts with it.

![Loccit's checking screen: a paper on the left, and the matching line in its source on the right](docs/check.png)

## What it does

- Takes an arXiv link, or text with its references
- Finds each cited paper in Crossref, arXiv, OpenAlex, Semantic Scholar and Europe PMC
- Reads the open full text, or the abstract if that is all there is
- Gives one of six answers, and shows the passage behind it
- Works from Claude and other AI tools as an MCP server

It makes mistakes. Open the source before you act on a verdict.

## How well it works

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
<!-- results:end -->

The model on its own misses many claims that twist a real finding. That is its main weakness. We have not yet measured how much the agent's second look helps.

One model is never enough to call a claim contradicted. The agent has to agree, or the figures have to clash. The agent runs on about 45 free requests a day, shared by everyone. When they run out, unconfirmed contradictions are shown as "Can't tell".

Every number comes from [`ml/results`](ml/results). [`ml/evaluate.py`](ml/evaluate.py) produces them, and the [model card](ml/MODEL_CARD.md) says more about the data and limits.

## How it is built

| Part | Built with |
|---|---|
| Site and API | Next.js 16, TypeScript, GSAP and Lenis for motion |
| Database, job queue, live updates | Supabase (Postgres and Realtime) |
| Judge | DeBERTa v3 small, fine-tuned with PyTorch, served with ONNX on a CPU |
| Agent | A free LLM through OpenRouter, with one search tool |
| AI tool access | MCP over HTTP |

It runs on free plans. The code refuses to call any LLM that costs money. Read [how it works](docs/architecture.md) for the design and what each choice costs.

## Use it from Claude Code

```sh
claude mcp add --transport http loccit https://loccit.vercel.app/api/mcp
```

It has three tools: `check_citation`, `find_passage` and `get_report`. All of them only read.

## Run it yourself

You need Node 24, pnpm, Python 3.12 with [uv](https://docs.astral.sh/uv/), and a free Supabase project.

```sh
# 1. The judge
cd judge && uv sync && uv run python fetch_model.py
JUDGE_SECRET=choose-one uv run uvicorn app:app --port 8787

# 2. The database
supabase link --project-ref YOUR_PROJECT && supabase db push

# 3. The site
cd web && pnpm install && cp .env.example .env.local   # then fill it in
pnpm dev
```

Run the tests with `pnpm test` in `web`, and `uv run pytest` in `ml` and `judge`.

## Related work

Loccit is not the first tool of its kind. [SemanticCite](https://arxiv.org/abs/2511.16198) checks citations with full text, and there are others. Loccit's focus is showing the exact line, admitting doubt, and publishing where it is wrong.

## Licence

The code is under the MIT licence. The model weights are for non-commercial use only, because some of the training data is.

Built by [Lakshita Sethia](https://github.com/lakshitasethia) with Claude Code.
