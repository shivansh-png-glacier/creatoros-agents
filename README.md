# CreatorOS Agents

CreatorOS AI, evolved from one prompt into a **visible multi-agent content team** — Research → Write → Design → Schedule — with a saved trace of every step (time, tokens, cost). Demo niche: **Hinglish Instagram Reels**.

**M2 status (November 2026): the approval UX is built and working.** The Agent Studio runs the four agents one at a time — Research, Writer, Designer, Scheduler — and each step waits for your approval before the next one runs. Approve, Edit (the next agent receives your edited version), or Retry just that one agent. The full auto-run (`POST /api/run`) still works unchanged for API testing and evals.

Stack: **Vite + React** frontend, **Node/Express** backend, **Supabase** for auth + saved campaigns + agent runs, **Baseten** (`muse-spark-open`) for the agent pipeline. The original single-prompt generation still uses the **Meta Model API** (Muse Spark) and is unchanged.

- Agent pipeline: `meta-models/muse-spark-open` via `https://inference.baseten.co/v1/chat/completions`
- Single-prompt text generation: `muse-spark-1.3` via `https://api.meta.ai/v1/responses`
- Thumbnail images: `muse-image-1.0` via `https://api.meta.ai/v1/images/generations`

## Quick start (local)

Prerequisites: Node.js 18 or newer.

```bash
npm install
cp .env.example .env   # on Windows: copy .env.example .env
```

Fill in `.env` (see below), then run the backend and frontend in **two terminals**:

```bash
npm run server   # Express API on http://localhost:8787
npm run client   # Vite dev server (proxies /api to the backend)
```

Or both at once with `npm run dev`. Other scripts: `npm run build`, `npm run preview`.

> ⚠️ **Never put quotes around values in `.env`.** dotenv strips quotes locally, but hosting dashboards (Render, Vercel) keep them — so a quoted key works on your machine and silently fails in production. This exact issue killed the previous live deploy.
>
> Write: `MODEL_API_KEY=abc123`
> Not: `MODEL_API_KEY="abc123"`

## Environment variables

| Variable | Where | Notes |
| --- | --- | --- |
| `MODEL_API_KEY` | Backend only | Meta Model API key from https://dev.meta.ai (single-prompt generate + thumbnails) |
| `MODEL_API_MODEL` | Backend only | Default `muse-spark-1.3` |
| `MODEL_API_IMAGE_MODEL` | Backend only | Default `muse-image-1.0` |
| `BASETEN_API_KEY` | Backend only | Baseten API key — the agent pipeline's model route |
| `BASETEN_MODEL` | Backend only | Default `meta-models/muse-spark-open` |
| `MOCK_MODEL` | Backend only | `true` = pipeline runs on canned outputs (no key, no credits) |
| `MOCK_FAIL_AT` | Backend only | Mock-mode test hook: force one agent to fail on its first attempt in each run, e.g. `writer` (a retry then succeeds — that is how the pause → retry → recover path is tested) |
| `SUPABASE_URL` | Backend only | Same Supabase project URL as `VITE_SUPABASE_URL` |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend only | Service-role key (bypasses RLS) — **never** a `VITE_` variable |
| `BASETEN_PRICE_PER_1M_INPUT_USD` | Backend only | Cost rate from Baseten pricing; default `0` (cost shows as $0) |
| `BASETEN_PRICE_PER_1M_OUTPUT_USD` | Backend only | Cost rate from Baseten pricing; default `0` |
| `PORT` | Backend only | Default `8787`; Render sets this automatically |
| `VITE_SUPABASE_URL` | Frontend | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Frontend | Supabase anon (public) key — never a service-role key |
| `VITE_API_URL` | Frontend | Deployed backend URL. **Leave empty locally** — Vite proxies `/api` to localhost:8787 |

Without Supabase configured, the app still loads and guests can generate campaigns — sign-in and saving are simply disabled. Without `MODEL_API_KEY`, the server still starts (so `/api/health` works) but `/api/generate` and `/api/thumbnail` return a clear 503 error. Without `BASETEN_API_KEY`, `/api/run` returns 503 unless `MOCK_MODEL=true`.

## M1 — The agent pipeline

`POST /api/run` takes `{ topic, audience, platform, goal, tone }` (platform defaults to `Instagram Reels`) and runs four agents in order:

| # | Agent | What it returns |
| --- | --- | --- |
| 1 | **Research** | 3 angles, audience notes, 2–3 reference hooks. For Instagram Reels it angles everything for a Hinglish-speaking Indian audience. |
| 2 | **Writer** | Hooks, captions, CTA, ideas, thumbnail — the **same shape as the v4 campaign**, so the Studio UI keeps working unchanged. In M1 it uses the first angle automatically; M2 adds approval. |
| 3 | **Designer** | Thumbnail text (≤8 words) + layout direction, colour mood, focal subject. No image generation in v1. |
| 4 | **Scheduler / Reviewer** | Checklist (hook present, CTA present, platform fit 1–5) + a proposed posting order. It never posts anything. |

Each step is saved to Supabase **before** the next agent starts, with its input, output, status, latency in seconds, token counts, and cost estimate. If a step fails, the run **pauses** there — the failed step is saved with its error, the run is marked `paused`, and the API returns the partial trace (HTTP 502) instead of failing silently. M2 adds Retry for a paused step.

## M2 — Approval UX (guided runs)

Open **Agent Studio** from the nav (or the "Meet your agent team" card on the signed-in home). One agent card at a time, in the Focus layout: a progress indicator across the top, the current agent's output in the middle, and **Approve & continue**, **Edit text**, **Retry this agent only** underneath.

- **Approve** — marks the step done and runs the next agent. Approving the Scheduler finishes the run and shows the completed campaign with totals (time, tokens, cost estimate).
- **Edit** — plain text fields for the step's output (no JSON editor). Saving an edit continues the run, and the next agent receives your **edited** version. On the Research card you can also just click an angle to make it the chosen one — the Writer uses the first angle.
- **Retry** — re-runs only that agent with a fresh call. Works while a step awaits approval and after a pause (retry the failed step and the run continues from there).
- A failed step **pauses** the run and shows the error with a Retry button.
- Leaving the page mid-run is safe — the active run is picked back up when you return (the server keeps guided runs in memory for 6 hours).

### Guided endpoints

| Endpoint | Description |
| --- | --- |
| `POST /api/guided-runs` | Body `{ topic, audience, platform, goal, tone }`. Runs **only step 1 (research)** and returns the run with step 1 awaiting approval (or `status: 'paused'` if it failed). Counts against the 10 runs/IP/hour limit. |
| `POST /api/runs/:id/approve` | Approve the current step, run the next agent (or complete the run). Not rate-limited. |
| `POST /api/runs/:id/edit` | Body `{ output }` — the full edited output for the current step. The edit must pass the agent's own validation (a broken edit is rejected with 400). Then runs the next agent (or completes). Not rate-limited. |
| `POST /api/runs/:id/retry` | Re-run only the current step. The new output still awaits approval — retry never auto-advances. Not rate-limited. |
| `GET /api/runs/:id` | Guided runs are served from the server's in-memory store (works without Supabase); full runs still come from Supabase. |

Guided endpoints always return **HTTP 200** with the run state — a paused run is a resumable state, not a failed request. (The full-run `POST /api/run` keeps its M1 502-on-pause behaviour.) Step statuses: `pending`, `running`, `awaiting_approval`, `approved`, `edited`, `failed`. Run statuses: `running`, `awaiting_approval`, `completed`, `paused`.

### Setting up the M2 tables

If you already ran `supabase/agent_runs.sql` (M1), also run `supabase/agent_runs_m2.sql` in the SQL Editor — it widens the two status checks for the new guided values and adds `edited` / `retry_count` columns to `agent_steps`. It does not touch existing rows. Until it is run, saves of the new statuses fail loudly in the server log and the guided flow still works fully in memory.

### Testing the guided flow without a key (mock mode)

```bash
# in .env
MOCK_MODEL=true
```

```bash
npm run server
# 1. Start a guided run (only Research runs)
curl -X POST http://localhost:8787/api/guided-runs \
  -H "Content-Type: application/json" \
  -d '{"topic":"morning routine for students"}'
# 2. Approve each step — use the runId from the response
curl -X POST http://localhost:8787/api/runs/<runId>/approve
# ...approve 3 more times to complete the run
```

To see a pause and a recovery, set `MOCK_FAIL_AT=designer`, start a run, approve twice — the run pauses at the Designer. Retry it and the Designer succeeds (the mock failure only fires on the first attempt of that agent in each run): `curl -X POST http://localhost:8787/api/runs/<runId>/retry` — then approve twice more to complete the run.

## M3 — Eval (run Nov 26, 2026 — 10/10 completed)

Fixed test set of 10 ideas in `eval/ideas.json` (6 Hinglish Reels,
2 product launches, 2 festival posts). Run it with
`node eval/run-eval.js` — it calls `POST /api/run` once per idea,
scores each run (hook present, CTA present, platform fit 1–5 from the
Scheduler checklist, thumbnail ≤ 8 words; factual grounding is judged
by hand — see `eval/README.md`), and writes `eval/results-YYYY-MM-DD.md`.

Model: `meta-models/muse-spark-open` via Baseten. First run Nov 25
finished 7/10 — eval-02, eval-03 and eval-07 paused on a failed agent
step; retried Nov 26 with
`node eval/run-eval.js --only=eval-02,eval-03,eval-07` and all 3
completed. Costs are server-reported
(`BASETEN_PRICE_PER_1M_INPUT_USD=1.25` /
`BASETEN_PRICE_PER_1M_OUTPUT_USD=4.25` in `.env`).

| Eval score (mean auto score) | Median latency | Mean cost / campaign | Mean platform fit | Hook pass | CTA pass |
| --- | --- | --- | --- | --- | --- |
| 3.00 / 3 | 37.86s | $0.0376 | 5.00 / 5 | 100% | 100% |

| ID | Topic | Status | Latency (s) | Hook | CTA | Fit | Score | Cost | Grounding |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| eval-01 | morning routine for students | completed | 42.93 | ✅ | ✅ | 5 | 3/3 | $0.0385 | pass |
| eval-02 | budget skincare routine under Rs 500 for college students | completed | 41.58 | ✅ | ✅ | 5 | 3/3 | $0.0390 | pass |
| eval-03 | how to start freelancing as a designer with no clients | completed | 48.97 | ✅ | ✅ | 5 | 3/3 | $0.0428 | pass |
| eval-04 | hostel food hacks for students living away from home | completed | 39.29 | ✅ | ✅ | 5 | 3/3 | $0.0409 | pass |
| eval-05 | phone photography tips for beginners | completed | 28.77 | ✅ | ✅ | 5 | 3/3 | $0.0305 | pass |
| eval-06 | study focus tips for exam week | completed | 31.47 | ✅ | ✅ | 5 | 3/3 | $0.0371 | pass |
| eval-07 | launching a handmade candle small business on Instagram | completed | 39.29 | ✅ | ✅ | 5 | 3/3 | $0.0353 | pass |
| eval-08 | launching a budget fitness app for beginners in India | completed | 36.43 | ✅ | ✅ | 5 | 3/3 | $0.0404 | pass |
| eval-09 | Diwali home decoration ideas on a budget | completed | 26.55 | ✅ | ✅ | 5 | 3/3 | $0.0361 | pass |
| eval-10 | Holi outfit ideas that are comfortable and photo-ready | completed | 26.77 | ✅ | ✅ | 5 | 3/3 | $0.0357 | pass |

Grounding: checked by hand Nov 26, 2026 — 10/10 pass. The script flags suspicious phrases (percentages, prices, "guaranteed", multipliers); each one was judged against the campaign text. The only flags were "Rs.500" in eval-02 (from the idea itself) and "5x" in eval-05 ("5x zoom" as a camera tip, not a promise). Eval-08's caption names no app — it only refers to "a budget app" in general.

Notes: the 10 completed runs cost $0.38 total (≈ $0.038/run),
inside the $1 Baseten credit. The `/api/run` rate limit is 10 runs
per IP per hour, so the whole set is one hour's budget — a paused
idea is retried in a later hour with `--only=<ids>`, which merges
into the latest results file instead of overwriting it.

## M4 — The story (complete Nov 29, 2026)

**Demo (local-only):** run it with `npm run dev`, open Agent Studio
and click **See a finished run** — the saved "morning routine for
students" campaign loads from Supabase. No sign-up, no new run, no
cost. There is no live URL for this build; the demo is a screen
recording instead — see **Demo video** below.

### Demo video

![Demo video — CreatorOS Agents, 74.8s](docs/creatoros-agents-demo.mp4)

74.8s, 1920×1080, 30fps. A live screen recording of a real guided run
("morning routine for students", Instagram Reels), opening on the
landing page and closing on the pre-loaded demo run's completed view
(42.9s, 10,993 tokens, $0.039). English voiceover (Indian-accent
voice), royalty-free background music ducked under the voice
("Uplifting Positive" by NastelBom, Pixabay), burned-in English
subtitles. Shot list: `docs/m4-demo-video-shot-list.md`.

### The problem

CreatorOS AI turned one idea into a campaign in a single prompt — hooks,
caption, CTA, thumbnail text, PDF brief. It worked, but the work was
invisible: one black-box call, no way to see why an angle was chosen, steer
one step without redoing the whole thing, or check what a run actually cost
in time, tokens and money.

### The approach

Split the one call into a visible team of four agents — Research → Write →
Design → Schedule — with a human in the loop after every step. Each agent
saves its own trace (input, output, status, latency, tokens, cost) to
Supabase before the next one starts, so a run can be inspected, resumed
after a pause, or re-run one step at a time. Approving, editing or retrying
one step never restarts the whole run.

### Decisions

- New public repo (`creatoros-agents`), not a branch of `creatoros-ai` —
  decided Nov 23, 2026.
- Demo niche: Hinglish Instagram Reels — decided Nov 23, 2026.
- Approval UX: one agent at a time, Focus layout (layout #3) — picked
  Nov 24, 2026, after previewing the options.
- Model route: Baseten `meta-models/muse-spark-open` — the `-1026` model
  ID 404s on Baseten, verified Nov 24, 2026.
- Eval before demo: a fixed 10-idea test set (M3), run once, scored and
  published — so the demo makes claims the README can back up.
- Demo route: local-only (Nov 27, 2026) — a saved run in Agent Studio
  plus a screen-recorded video, no live URL yet, so the public demo
  never triggers a fresh paid run.

### The numbers

- M3 eval (Nov 26, 2026): 10/10 runs completed, 3.00/3 mean score,
  fit 5.00/5, hook 100%, CTA 100%, grounding 10/10 pass.
- Median latency 37.86s, mean cost $0.0376/run; whole eval ~$0.44,
  inside the $1 Baseten credit.
- First real M1 run ("morning routine for students"): 55.47s,
  2,648 prompt / 7,699 completion tokens, ~$0.036.
- M2 guided flow verified with a full real run through all 4 approvals
  (Nov 24, 2026).
- M4 demo video (Nov 29, 2026): 74.8s final cut — see Demo video above.

### Hardest bug

The M2 angle double-reorder (Nov 24, 2026): clicking one angle put a
different angle on top as "Chosen". The render passed the already-reordered
output to `ResearchOutput`, which reordered it again using the original
index. Fixed with a single file — the render now passes the original
output — and confirmed working the same evening ("now its ok").

### What did not work

- Two eval attempts failed 0/10 and 0/3 with "fetch failed" — the API
  server on port 8787 wasn't running. The fix is now a checklist step,
  not a retry: start the server first and wait for the
  `[CreatorOS] API running` line.
- The grounding script marks every row "review" by default, so the
  10/10-pass result had to be marked by hand — and the first M3 push
  (commit `3eefd6f`, Nov 27) shipped the old "review" files because the
  final versions had never been copied into the m2 folder. Fixed the
  same day (commit `60d441d`).
- Two flagship alternatives were ruled out on Nov 23 before building:
  the live AI clipper and the vibe-code security auditor. The multi-agent
  team was picked instead after a GitHub/hiring + social-media trend check.
- No live video clipping, no auto-posting, no multi-user realtime
  collaboration, no voice input — deliberately out of v1, each a real
  follow-on, not a missing piece.

### Setting up the agent tables

In the **same Supabase project** as the `campaigns` table, open the SQL Editor and run `supabase/agent_runs.sql` (it creates `agent_runs` and `agent_steps` and does not touch `campaigns`). Then add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the backend env. Without them, the pipeline still works — the full trace is returned in the `/api/run` response — it just isn't saved, and `GET /api/runs/:id` returns 501.

### Testing the pipeline without a key (mock mode)

```bash
# in .env
MOCK_MODEL=true
```

```bash
npm run server
curl -X POST http://localhost:8787/api/run \
  -H "Content-Type: application/json" \
  -d '{"topic":"morning routine for students"}'
```

You get a full 4-step run with a campaign and a trace — canned outputs, no key, no credits. To see a run pause, set `MOCK_FAIL_AT=writer` and run it again: the run stops after Research with `status: "paused"` and the failed step in the trace.

### Real runs

Set `BASETEN_API_KEY` in `.env` (or the Render Environment tab) and `MOCK_MODEL=false`. Check `/api/health` — `agents.keyConfigured` should be `true`. Cost estimates need the two `BASETEN_PRICE_PER_1M_*_USD` rates from your Baseten pricing page; until you set them, costs show as $0 and only token counts are recorded.

## 0. Check your Meta API key BEFORE deploying

Run this before you deploy anything. If it fails here, it will fail on Render too — fix the key first, not the deploy.

```bash
curl https://api.meta.ai/v1/models \
  -H "Authorization: Bearer YOUR_KEY_HERE"
```

You should get a list of models including `muse-spark-1.3`. A 401 means the key is wrong; a 404 "model was not found" on `/api/generate` later almost always means the key stored on the server differs from the working one (extra quotes, whitespace, or a middle-character typo — comparing the first/last few characters is not enough).

## 1. Fresh Supabase project

1. Create a new project at https://supabase.com/dashboard (free tier is fine).
2. Open the **SQL Editor** and run the SQL below. It creates the `campaigns` table, locks it down with row-level security (users only see their own campaigns), and adds a public counter function for the landing page.
3. Copy the project URL and anon key from **Project Settings → API** into your frontend env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

```sql
-- Campaigns table
create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  topic text not null,
  platform text not null,
  audience text,
  goal text,
  hooks jsonb not null default '[]'::jsonb,
  caption text not null default '',
  cta text not null default '',
  ideas jsonb not null default '[]'::jsonb,
  thumbnail text not null default '',
  created_at timestamptz not null default now()
);

-- Row-level security: each user can only touch their own rows.
alter table public.campaigns enable row level security;

create policy "Users can view their own campaigns"
  on public.campaigns for select
  using (auth.uid() = user_id);

create policy "Users can insert their own campaigns"
  on public.campaigns for insert
  with check (auth.uid() = user_id);

create policy "Users can delete their own campaigns"
  on public.campaigns for delete
  using (auth.uid() = user_id);

-- Public counter for the landing page (total campaigns, no user data).
create or replace function public.get_public_campaign_count()
returns bigint
language sql
security definer
stable
as $$ select count(*) from public.campaigns; $$;

grant execute on function public.get_public_campaign_count() to anon, authenticated;
```

## 2. Fresh GitHub repo

```bash
git init
git add .
git commit -m "CreatorOS Agents — M1 pipeline core"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo-name>.git
git push -u origin main
```

`.env` is git-ignored — only `.env.example` is committed. Never commit a real key.

## 3. Render (backend)

1. **New → Web Service**, connect the GitHub repo.
2. Build command: `npm install`
3. Start command: `npm run server`
4. Add environment variables on the service's **own Environment tab**:
   - `MODEL_API_KEY` = your Meta key (no quotes)
   - `MODEL_API_MODEL` = `muse-spark-1.3`
   - `MODEL_API_IMAGE_MODEL` = `muse-image-1.0`
   - `BASETEN_API_KEY` = your Baseten key (no quotes) — for the agent pipeline
   - `SUPABASE_URL` = your Supabase project URL — for saving agent runs
   - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase service-role key (no quotes)
5. Deploy, then check `https://<your-service>.onrender.com/api/health` — it should return `{"ok":true, ... , "keyConfigured":true}`.

> ⚠️ **Do NOT use a Render Environment Group for these.** A service only reads variables from its own Environment tab (or a group explicitly linked to it). Putting the key in a new, unlinked Environment Group was the bug that broke the previous deploy — the service kept running with the old value.

After changing any env var, use **Manual Deploy → Deploy latest commit** — Render does not restart the service with new values on its own.

## 4. Vercel (frontend)

1. **Add New → Project**, import the same GitHub repo.
2. Framework preset: **Vite**. Build command: `npm run build`. Output directory: `dist`.
3. Add environment variables:
   - `VITE_API_URL` = your Render service URL, e.g. `https://creatoros-ai.onrender.com`
   - `VITE_SUPABASE_URL` = your Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon key
4. Deploy.

> ⚠️ `VITE_` variables are baked into the build. **After changing any of them, redeploy the frontend** (Deployments → ⋯ → Redeploy) or the site keeps using the old values.

## API

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | `{ ok, provider, model, imageModel, keyConfigured, agents }` — never leaks a key |
| `POST /api/generate` | Body `{ topic, audience, platform, goal, tone }` → `{ campaign }` (single-prompt flow) |
| `POST /api/thumbnail` | Body `{ topic, platform, audience, goal, tone, thumbnail, editPrompt }` → `{ image, platform }` (WebP data URL) |
| `POST /api/run` | Body `{ topic, audience, platform, goal, tone }` → `{ runId, status, campaign, steps, totalLatencySeconds, totalPromptTokens, totalCompletionTokens, totalCostEstimateUsd }`. On a paused run: HTTP 502, same shape with `status: 'paused'`, `failedStep`, `error`, `campaign: null` |
| `POST /api/guided-runs` | Body `{ topic, audience, platform, goal, tone }` → guided run with step 1 awaiting approval (M2) |
| `POST /api/runs/:id/approve` | Approve the current step, run the next agent (M2) |
| `POST /api/runs/:id/edit` | Body `{ output }` — replace the current step's output, run the next agent (M2) |
| `POST /api/runs/:id/retry` | Re-run only the current step (M2) |
| `GET /api/runs/:id` | `{ run }` — one saved run with its steps, in step order (guided runs work without Supabase; full runs need server-side Supabase) |

`/api/generate` and `/api/thumbnail` are rate-limited to **30 requests per IP per hour**; `/api/run` and `/api/guided-runs` cost model calls per run, so run creation is limited to **10 runs per IP per hour** (shared bucket). Approve / edit / retry on an existing run are not rate-limited. All return `429` with a clear message once exceeded.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| "The requested model was not found" (Meta 404) | The key the server is using can't access the model. Re-check with the `/v1/models` curl above, then delete and re-paste the key on Render's Environment tab (no quotes, no spaces) and redeploy. |
| Generate works locally, fails live | Live env vars differ from local `.env`. Compare key and model name on Render; check `VITE_API_URL` on Vercel and redeploy. |
| "Too many requests" | Rate limit (30/hour/IP for generate/thumbnail, 10/hour/IP for the pipeline). Wait, or restart the Render service to clear the in-memory counters. |
| `/api/run` returns 503 | No Baseten key and mock mode off. Add `BASETEN_API_KEY`, or set `MOCK_MODEL=true` to test without a key. |
| A run pauses (`status: "paused"`) | One agent failed — the response names the step (`failedStep`) and the error, and the partial trace is in `steps`. In a guided run, hit **Retry** on the failed step to continue from there. In a full run (`POST /api/run`), start a new run. |
| `GET /api/runs/:id` returns 501 | Server-side Supabase isn't configured (`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`), so full runs aren't saved. Guided runs still work — they are served from the server's in-memory store. The trace is still in the `/api/run` response. |
| Guided run gone after a server restart | Guided runs live in server memory (kept 6 hours). A restart clears them — the Supabase trace remains, but approve/edit/retry need a live run, so start a new guided run. |
| Cost shows as $0 | The `BASETEN_PRICE_PER_1M_*_USD` rates aren't set. Add them from your Baseten pricing page; token counts are recorded either way. |
| Landing count doesn't show | Supabase not configured, or the `get_public_campaign_count` SQL hasn't been run — run it in the Supabase SQL Editor (step 1 above). The counter counts **saved** campaigns, so it only goes up when a campaign is saved. The app works fine without it. |
| Sign-in fails / campaigns won't save | Check the Supabase URL + anon key in Vercel env vars, and that the SQL above ran (RLS policies included). |

## Project structure

```
server/index.js            Express API (health, generate, thumbnail, run, guided runs, rate limiting)
server/agents.js           The 4 agents + pipeline runner (save each step, pause on failure)
server/guided.js           Guided runs: in-memory state machine (approve / edit / retry)
server/llm.js              Baseten chat-completions client + mock mode + cost estimates
server/store.js            Server-side Supabase store (agent_runs / agent_steps)
supabase/agent_runs.sql    SQL for the agent_runs + agent_steps tables (M1)
supabase/agent_runs_m2.sql SQL migration: guided statuses + edited / retry_count (M2)
src/main.jsx               Entry point
src/App.jsx                Shell: nav, routing, auth session, campaign count
src/lib/supabase.js        Supabase client (null-safe — app works without it)
src/lib/api.js             Backend calls (surfaces the backend's own error text)
src/lib/pdf.js             Client-side PDF brief export (jsPDF)
src/components/Landing.jsx        Landing page + community count
src/components/Studio.jsx         Idea form, Generate, save, PDF, thumbnail
src/components/AgentStudio.jsx    Guided approval flow: one agent card at a time (M2)
src/components/Campaigns.jsx      Saved campaigns: list, reopen, delete
src/components/CampaignView.jsx   Shared campaign display
src/components/ThumbnailEditor.jsx Canvas thumbnail editor + PNG export
src/components/AuthPanel.jsx      Sign in / sign up
src/components/GuideModal.jsx     5-step user guide modal (nav "Guide" link)
src/components/ScrollToTop.jsx    Floating scroll-to-top button
src/styles.css             Fresh design system
```
