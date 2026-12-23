# How Loccit works

```mermaid
flowchart LR
  B[Browser] -->|paper link or text| N[Next.js on Vercel]
  C[Claude or another MCP client] -->|/api/mcp| N
  N -->|check, citations, cached papers| P[(Supabase Postgres)]
  P -. "changed" broadcast .-> B
  N --> S[Crossref, arXiv, OpenAlex,\nSemantic Scholar, Europe PMC]
  N -->|claim and passages| J[Judge: Python function\nour fine-tuned DeBERTa]
  N -->|only when unsure| A[Agent: free LLM\nwith a search tool]
```

## One citation, start to finish

1. **Parse.** `lib/core/parse.ts` turns a paper into sentences, references and claims. A sentence citing two papers becomes two claims.
2. **Find the source.** `lib/core/resolve.ts` tries five databases. Short titles have to match exactly, because opening the wrong paper is worse than opening none.
3. **Read it.** `lib/core/fetch-source.ts` gets the open full text, or the abstract if that is all there is.
4. **Pick passages.** Keyword search (BM25) picks the six closest passages.
5. **Judge.** Our model scores each passage: supported, partly, contradicted or not there.
6. **Decide.** `lib/core/verdict.ts` turns the scores into one verdict. It is a plain function with no network calls, so it is easy to test.
7. **Look again.** If the model is unsure, an agent searches the paper for itself, up to four steps. Its answer counts only if the words it quotes are really in the paper.
8. **Confirm any accusation.** "Contradicted" needs our model plus either the agent or figures that clash. Without that, the answer is "Can't tell".

## Choices, and what each one costs

| Choice | Why | Cost |
|---|---|---|
| A small trained model first, an LLM second | It is free, repeatable, and we can measure it | It is weaker than a large model on twisted claims |
| The `citations` table is also the job queue | `FOR UPDATE SKIP LOCKED` lets workers share it safely | It is not suited to very high volume |
| No vector search | The judge already reads the best six passages | A heavily reworded passage can be missed |
| The browser never queries the database | There are no row rules to get wrong; Realtime only says "changed" | One more request for each update |
| No accounts | Nothing personal is stored | Your history stays on one device |
| Six verdicts, two of which admit doubt | A wrong accusation is worse than no answer | Fewer firm answers |
| The word table is stored in 8 bits and the rest in 16 | Putting everything in 8 bits changed 9 to 19% of answers | The model is 186 MB, not 172 MB |
| Model weights live in a GitHub release and are fetched at build time | The free plan limits uploads to 100 MB. Each file's SHA-256 is checked | Deploying needs that release to exist |

## Safety

- **Text from papers is untrusted.** The agent is told to treat it as evidence, it has only one read-only tool, and its quote is checked by code.
- **The server only opens a fixed list of sites**, and checks every redirect against that list.
- **Nothing can cost money.** The LLM client refuses any model that is not marked free, and tells OpenRouter to accept only a zero price.
- **Limits are counted in one database step**, so two requests at once cannot both slip through. Visitors are counted by a salted hash that changes daily.

## When something breaks

| If this fails | This happens |
|---|---|
| A paper database is down | The next one is tried. "Not found" needs a clear no from Crossref, arXiv and OpenAlex. Otherwise the job is retried |
| A worker dies partway | Its job is picked up again after three minutes |
| The free LLM is busy or used up | The model's own answer stands, except "contradicted", which becomes "Can't tell" |
| The live connection drops | The page asks for updates every five seconds |
