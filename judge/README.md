# Judge service

A small Python function that scores claim and passage pairs with our trained model. Only the Loccit server can call it.

The model weights are not in git because of their size. Get them in one of two ways:

- Run `python fetch_model.py`, which downloads them from this repository's GitHub release and checks each file.
- Or train them: `cd ml && uv run python train.py && uv run python evaluate.py && uv run python export.py`

Run it locally with `JUDGE_SECRET=... uv run uvicorn app:app --port 8787`.
