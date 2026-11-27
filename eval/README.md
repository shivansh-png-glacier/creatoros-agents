# M3 — Eval layer

The number that beats a demo video: run the pipeline on the same fixed
10 ideas, score each run the same way, and publish the table in the
README. Same 10 ideas on every eval run — do not edit `ideas.json`
between runs, or the numbers stop being comparable.

## Before the first real run — fix the $0 cost (2 minutes)

Costs currently show as **$0** because the price rates are not set in
the local `.env`. Without this fix the eval table has no cost column.
In the **local** project folder (`creatoros-agents-m2\creatoros-agents`
on his machine — the folder the server actually runs from), add these
two lines to `.env` — no quotes around the values — then restart the
server (`npm run server`):

```
BASETEN_PRICE_PER_1M_INPUT_USD=1.25
BASETEN_PRICE_PER_1M_OUTPUT_USD=4.25
```

Rates are the Baseten muse-spark-open rates recorded from the Nov 24
real run (2,648 prompt / 7,699 completion tokens ≈ $0.036). If the
Baseten pricing page shows different rates now, use those instead.
Safety net: if the server still reports $0, `run-eval.js` computes the
cost from the token counts at those same rates and labels it
`computed-from-tokens` in the results, so the table is never silently $0.

## How to run it

1. Start the server: `npm run server` (port 8787). Check
   `http://localhost:8787/api/health` — `agents.keyConfigured` must be
   `true` and `mockMode` `false`.
2. From the project root:
   ```
   node eval/run-eval.js
   ```
   Dry run first (no credits, checks the scoring + table output):
   ```
   node eval/run-eval.js --sample
   ```

## What it costs and how long it takes

- 10 real runs × ~$0.036 ≈ **$0.36 total** — well inside the $1
  Baseten credit (~27 runs). A full run took 55.47s on Nov 24, so the
  whole set takes roughly **10 minutes**.
- **Rate limit: 10 runs per IP per hour** (`POST /api/run` shares its
  bucket with `/api/guided-runs`). 10 ideas = the whole hourly budget.
  Run the set in one go, in one hour. A paused run (HTTP 502) still
  counted — the script records it and moves on; do **not** re-run it
  in the same hour, or the 11th call gets a 429 and the script stops
  and saves partial results. Do not run guided runs in Agent Studio
  in the same hour either.

## What it scores (per run)

- Hook present — 3 non-empty hooks
- CTA present — a non-empty CTA
- Platform fit 1–5 — the Scheduler agent's own checklist score
- Thumbnail ≤ 8 words
- **Factual grounding — by hand, not by the script.** The script flags
  suspicious phrases (percentages, guarantees, ₹/Rs prices, "best in
  India", "10x") in each run's `flaggedClaims`. Read the flagged runs
  and mark `grounding` as `pass` or `fail` in the results JSON before
  publishing. A run with an invented stat or price is a fail, even if
  its auto score is 3/3.

## Output

- `eval/results-YYYY-MM-DD.json` — one row per idea + a summary
  (median latency, mean/median cost, mean platform fit, hook/CTA pass
  rates, mean auto score).
- `eval/results-YYYY-MM-DD.md` — the same table, ready to paste into
  the README under `## M3 — Eval`.

## After the run

1. Do the grounding check above (about 10 minutes of reading).
2. Paste the Markdown table into the README, commit + push.
3. That is M3 done. M4 is next: live demo + README story + demo video.
