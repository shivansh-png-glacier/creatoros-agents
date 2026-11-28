# M4 — Demo video shot list (desktop capture, 60–90s)

Local-only demo video for CreatorOS Agents. Desktop screen recording of
Agent Studio running on `http://localhost:5173`. No live URL, no facecam
needed — the campaign and the approval taps are the video.

## The idea in one line

The finished campaign is already on screen in the first second. Then
one live guided run shows how the team builds it — Research angle pick,
Approve through all 4 steps — and it ends on the trace and totals.

## Cost guardrail — read first

- **Exactly ONE live real run for this video (~$0.036, ~55s real time).**
  The pre-loaded demo run costs $0.
- If a take goes wrong mid-run, use the **Retry** button for that step
  only — do not restart the whole run. If the run is ruined, wait for
  the next hour (rate limit is 10 runs/IP/hour, shared) and do one
  more take. Max 2 takes, ~$0.07 total.
- Rehearse the clicks first in **mock mode** (`MOCK_MODEL=true` in
  `.env`, restart the server) — free. The recorded take must be real
  mode (`MOCK_MODEL=false`).
- ~$0.56 of the $1 Baseten credit was left after M3 (unverified —
  check Baseten billing if unsure).

## Before you press record

1. Start the server: `npm run dev` in
   `creatoros-agents-m2\creatoros-agents` — wait for the
   `[CreatorOS] API running at http://localhost:8787` line.
2. Confirm `.env` has `MOCK_MODEL=false` (real run for the take).
3. Open `http://localhost:5173` → **Agent Studio**. Full-screen the
   browser, hide the bookmarks bar, zoom 100%.
4. Close other apps and extra tabs (the laptop is low-spec — recording
   + browser + server is enough load). Turn on Windows Focus Assist
   (Do Not Disturb) so no notification pops up mid-take.
5. Recorder: **OBS Studio** (free) with **window capture** of the
   browser window — not display capture, so nothing else leaks in.
   1080p, 30fps. (Xbox Game Bar with `Win+G` also works if OBS feels
   heavy.)
6. Do the whole run once in mock mode first, so your clicks are
   rehearsed. Then switch back to real mode, restart the server, and
   record the take.

## Shot list

Total target: ~75–80s. Record the guided run in one continuous take
(~55s of real LLM waiting) and compress the waiting in editing —
jump cuts or 2–4x speed on the waits. Never fake the outputs; only
compress waiting. Keep every approval tap visible and in real time.

| Time | Shot | On screen | Say (Hinglish voiceover) |
| --- | --- | --- | --- |
| 0:00–0:01 | **1 — Finished campaign first** | The pre-loaded demo run already on screen: title, hooks, caption, CTA, thumbnail text. No intro slide, no "hello guys". | (No talking — let the campaign speak.) |
| 0:01–0:08 | **2 — The team + the totals** | Progress dots (all 4 done) and the totals strip: 42.9s, 10,993 tokens, $0.039. | "One idea in — poora campaign out. Ye hai CreatorOS Agents: chaar agents, ek team. Research, Writer, Designer, Scheduler — aur tum har step pe approve karte ho." |
| 0:08–0:20 | **3 — Start a fresh guided run** | Click "Start a new run", type `morning routine for students`, platform Instagram Reels, click "Start the agent team →". Research starts working (~10s real — speed it up in editing). | "Ab dekhte hain team kaise kaam karti hai — same idea, live." |
| 0:20–0:32 | **4 — Research: pick an angle** | 3 angles on screen. Click one to make it Chosen. Click "Approve & continue". | "Research ne teen angles diye. Main ye wala choose karta hoon — Writer ab isi angle pe likhega." |
| 0:32–0:50 | **5 — Writer: the campaign** | Writer output appears (~15s real — speed up the wait). Linger 2–3s on the caption. Click "Approve & continue". | "Writer ne hooks, caption aur CTA likh diya — isi angle pe. Kuch pasand nahi aaya to Edit kar sakte ho, poora run dobara nahi karna padta." |
| 0:50–0:60 | **6 — Designer + Scheduler, quick** | Thumbnail text + layout direction, then the checklist (hook ✓, CTA ✓, fit 5/5). Two Approve taps, quick cuts. | "Designer ne thumbnail text diya, Scheduler ne checklist pass ki." |
| 0:60–0:72 | **7 — Trace + totals** | Completed view: the finished campaign plus the totals strip for THIS run (its own time, tokens, cost). | "Aur ye raha final campaign — poore trace ke saath. Kitna time laga, kitne tokens, kitna kharcha — sab dikhta hai." |
| 0:72–0:80 | **8 — Close** | The finished campaign again. End card text on screen: `github.com/shivansh-png-glacier/creatoros-agents`. | "Four agents. Tum approve karte ho. CreatorOS Agents — GitHub pe public hai." |

## How to get shot 1 (the first second)

Before recording, click **See a finished run** in Agent Studio and
wait for the saved "morning routine for students" campaign to render.
Start recording with it already on screen — the video must open on
the finished campaign, not on a loading spinner. This shot costs $0:
it loads the saved eval-01 run from Supabase, no new run is started.

## Numbers to quote (verified only — do not invent others)

- M3 eval: 10/10 runs, 3.00/3, fit 5.00/5, hook/CTA 100%,
  grounding 10/10 pass.
- Median latency 37.86s, mean cost $0.0376/run, whole eval ~$0.44
  inside the $1 credit.
- Pre-loaded demo run (eval-01): 42.93s, 2,737 prompt / 8,256
  completion tokens, $0.0385, 3/3, fit 5.
- First real M1 run: 55.47s, ~$0.036.
- The live guided run in the video: quote **its own totals from the
  totals strip on screen** — do not pre-claim numbers for it.

## Editing notes

- Cut the LLM waiting with jump cuts or 2–4x speed. Keep the taps
  and the outputs in real time — the approvals are the point.
- Add English subtitles for the Hinglish voiceover (helps reach).
- Music is optional — if any, low instrumental only.
- Export 1080p, 30fps, H.264. Keep the final video 60–90s.
- If the Research angles in the live take are weak, that is fine to
  show — approving, editing or retrying one step is the feature.
  Do not re-record just for prettier angles; that burns runs.
