# CreatorOS Agents — M2 changes (Nov 24, 2026)

M2 — approval UX, the design showcase. The user picked layout #3
"Focus" (one agent at a time, guided Approve-and-continue) from a
4-option preview page. Built on M1 — the full auto-run
(`POST /api/run`) is unchanged and still works for API testing and
later evals.

- **Guided runs (`server/guided.js`, new):** an in-memory state
  machine. Creating a guided run executes ONLY step 1 (research)
  and waits for approval; Approve runs the next agent; Edit
  replaces the step's output (validated against the agent's own
  shape — a broken edit is rejected with 400) and the next agent
  receives the edited version; Retry re-runs only the current
  step, fresh output, still awaiting approval. A failed step
  pauses the run exactly like M1, and retry from a paused step
  recovers it. Runs are pruned after 6 hours (cap 200). Guided
  endpoints always return HTTP 200 with the run state — a paused
  run is a resumable state, not a failed request.
- **New endpoints (`server/index.js`):** `POST /api/guided-runs`
  (shares the 10 runs/IP/hour bucket with `/api/run`),
  `POST /api/runs/:id/approve`, `POST /api/runs/:id/edit`,
  `POST /api/runs/:id/retry` (not rate-limited), and
  `GET /api/runs/:id` now serves guided runs from memory first
  (works without Supabase) and falls back to Supabase for full
  runs. A busy guard (409) stops double-running a step.
- **Supabase (`server/store.js`, `supabase/agent_runs_m2.sql`):**
  new `updateStep` for status/output changes as a guided run
  moves. The migration widens the two status checks for the
  guided values (`awaiting_approval`, `pending`, `running`) and
  adds `edited` + `retry_count` columns to `agent_steps` — run
  it after the M1 SQL. Until it is run, saves of the new
  statuses fail loudly in the server log and the guided flow
  still works fully in memory.
- **Agent Studio (`src/components/AgentStudio.jsx`, new):** the
  Focus view — progress dots + totals strip, one agent card at a
  time with the output rendered per agent (Research angles are
  clickable: the chosen one moves to the top and the Writer uses
  it), Approve / Edit / Retry under the card, an "Already
  approved" recap line, and a completed summary (CampaignView +
  thumbnail direction + review/posting order + totals + Save to
  My campaigns). Edit is plain text fields, not a JSON editor.
  Leaving the page mid-run resumes the same run on return
  (run id in localStorage). Entry points: nav "Agent Studio"
  and a banner card on the signed-in home (`App.jsx`,
  `HomeDashboard.jsx`, `src/styles.css`).
- **Mock mode:** `MOCK_FAIL_AT` now fails an agent only on its
  FIRST attempt within a run (tracked per run context), so the
  pause → retry → recover path is testable in one server
  session — a restart would wipe the in-memory guided runs.
  Full runs behave exactly as in M1 (they never retry).
- **Refactors (`server/agents.js`):** `executeAgent`,
  `buildCampaign` and `sumTotals` extracted and exported for the
  guided flow; `runPipeline` behaviour unchanged. Token caps
  untouched (research 3000, writer 4000, designer 2500,
  scheduler 2500); Baseten model still `meta-models/muse-spark-open`.
- Verified: `npm run build` passes; `node --check` on all
  changed server files; full guided flow driven by curl in mock
  mode (create → approve ×4 → completed, edit flowing
  downstream, retry, pause → retry recovery); full-run
  `POST /api/run` still works unchanged in mock mode.

---

# CreatorOS Agents — M1 changes (Nov 23, 2026)

M1 — pipeline core, no new UI yet. Built on the CreatorOS v4 codebase
(sunset theme, Focus composer home, guest limit, PDF export — all
unchanged). Decisions: new public repo, demo niche Hinglish reels.

- **Agent pipeline (`server/agents.js`):** Research → Writer → Designer
  → Scheduler, run in order. Each step is saved to Supabase before the
  next one starts. If a step fails, the run pauses there (status
  `paused`, failed step + error in the response) instead of failing
  silently. The Writer's output matches the v4 campaign shape exactly,
  so the Studio UI keeps working unchanged.
- **Baseten model route (`server/llm.js`):** `meta-models/muse-spark-open`
  via `https://inference.baseten.co/v1/chat/completions`, key from
  `BASETEN_API_KEY` only. `MOCK_MODEL=true` runs the whole pipeline on
  canned outputs — no key, no credits. `MOCK_FAIL_AT=<agent>` forces
  one agent to fail so the pause behaviour is testable.
- **Server-side Supabase (`server/store.js`, `supabase/agent_runs.sql`):**
  new `agent_runs` + `agent_steps` tables (campaigns table untouched).
  Writes use the service-role key; without Supabase configured, the
  pipeline still runs and returns the full trace in its response.
- **New endpoints:** `POST /api/run` (10 runs/IP/hour), `GET /api/runs/:id`,
  and an `agents` block in `/api/health`. `/api/generate` and
  `/api/thumbnail` (Meta API) are unchanged.

---

# CreatorOS AI — v2 changes (Nov 17, 2026)

Nine user-requested changes, applied to the fresh build. No backend changes,
no new dependencies, no deployment — local code only.

## v4 — Signed-in home + sunset textures (Nov 18, 2026)
Two follow-ups to the user's v3 test (he liked the sunset theme):
- **Signed-in home — "Focus composer" (his pick, option 6 of 28):**
  the landing page used to look the same logged in or out. Logged-out
  visitors still see the marketing Landing page; signed-in users now
  land on a new home (`src/components/HomeDashboard.jsx`) — a
  "Welcome back" greeting (email shown subtly, never mangled into a
  fake name), a BIG idea composer front and center (large topic
  input + platform quick-picks + Generate button), then their 6 most
  recent campaigns as tiles underneath, with a "View all" link to
  My campaigns and a friendly empty state ("No campaigns yet — your
  first idea is right above"). Recents load from Supabase exactly
  like Campaigns.jsx; clicking a tile opens it in the Studio.
- **Composer → Studio handoff:** Generate sends a topic-only seed
  through the existing `openInStudio`/seed mechanism. Fixed the trap
  this exposed: Studio's seed effect used to `setCampaign(seed)`
  unconditionally, which would have shown a broken empty result for
  a topic-only seed — it now only restores a result when the seed
  carries generated content (hooks/caption), otherwise prefilling
  the form and showing the empty state.
- **Routing (App.jsx):** `page === 'landing' && user` renders the
  new home; `page === 'landing' && !user` renders Landing. The
  header's landing anchor links (Features/Use cases/Solutions) are
  hidden on the signed-in home, where those sections don't exist.
  Studio / My campaigns / Guide / avatar / Sign out unchanged.
- **Site-wide sunset textures (CSS + inline SVG only, no assets,
  no dependencies):** a subtle film-grain overlay (SVG feTurbulence
  data URI, 3.5% opacity, fixed, pointer-transparent) over the whole
  app including modals; warm radial glow blobs behind the hero, the
  workspace pages and the signed-in home; a fine dotted pattern on
  the use-cases band and final CTA; a sunset-arc motif (sun dome +
  concentric arcs, layered radial gradients) as a divider on the
  landing and the signed-in home. All static, warm sunset colors
  only — readability untouched.
- **Files touched:** new `src/components/HomeDashboard.jsx`;
  `src/App.jsx` (routing + nav anchors + composer handoff);
  `src/components/Studio.jsx` (seed-content guard);
  `src/components/Landing.jsx` (arc divider only);
  `src/styles.css` (textures + home styles). `src/lib/pdf.js`
  untouched (v2.2 fixes intact).
- Verified: `npm install` + `npm run build` pass; `/api/health`
  returns 200; no "local server" wording; no `.env` in the project;
  `.gitignore` still excludes `.env`; `pdf.js` byte-identical to v3.

## v3 — Sunset warm theme rebuild (Nov 18, 2026)
Item #9 from the user's list — the real theme change (v2 was only a
polish pass). The user picked "sunset warm" from a 14-theme preview
page; values match the approved preview exactly.
- **One light warm theme everywhere:** bg #FFF5EC, surface #FFFFFF,
  surface-2 #FFE8D6, ink #3D1F0F, muted #8A6A52, accent #EA580C,
  border #F5D9C2, radius 18px, soft warm shadow
  `0 8px 24px rgba(234, 88, 12, .12)`. The dark studio is gone —
  Studio, My Campaigns, forms, result blocks and tiles are all light
  warm now; no dark sections remain.
- **Buttons:** pill-shaped (999px). Primary uses the sunset gradient
  `linear-gradient(92deg, #F97316, #EC4899)` with no border and a soft
  shadow; secondary is white with a warm border. Hover lifts gently
  instead of the old hard-shadow press effect.
- **Shadows:** all hard offset shadows (`5px 5px 0 ink` brutalist
  style) replaced with soft warm shadows throughout (cards, modals,
  buttons, scroll-to-top).
- **Accents:** the count strip is now a sunset-gradient band with
  white text; the hero card is a white card with a soft shadow (kept
  its slight tilt); the logo mark and nav avatar use the gradient;
  the How-it-works band is warm peach instead of dark; campaign tile
  art cycles gradient / peach / pink / coral; the scroll-to-top
  button is gradient.
- **Fonts unchanged** (Bricolage Grotesque display, Inter body,
  Space Mono labels) — they suit the warm look. All class names kept;
  `.app-dark` is now a no-op alias (same light theme) so no component
  code needed changing. `index.html` theme-color updated to #FFF5EC.
- **Files touched:** `src/styles.css` (rewritten) and `index.html`
  (theme-color only). No logic, copy, layout, backend, dependency or
  PDF changes — `src/lib/pdf.js` untouched (v2.2 fixes intact).
- Verified: `npm install` + `npm run build` pass; `/api/health`
  returns 200; no "local server" wording; no `.env` in the project;
  `.gitignore` still excludes `.env`.

## v2.2 — PDF blank space fix (Nov 17, 2026, evening)
Follow-up to the user's v2.1 PDF test: page 1 was half empty — the whole
caption had jumped to page 2, leaving its "02 · CAPTION" heading orphaned
at the bottom of page 1.
- **Root cause:** the v2.1 `writeLines` keep-together rule applied to
  every block, including the long caption paragraph. It now only applies
  to short list items (`keepTogether` flag on numbered/bullet lists);
  paragraphs flow across pages with the orphan control (≥2 lines
  together) still in place.
- Section headings now reserve room for the heading plus two lines of
  content at the largest line height used (64pt), so a heading never
  sits alone at the bottom while its content moves on.
- Verified end to end in Node with the real Chhath campaign data:
  page 1 now fills with the caption starting under its heading, no
  garbled characters, no orphaned heading or line.

## v2.1 — PDF polish (Nov 17, 2026, evening)
Follow-up to the user's local PDF test (Chhath campaign brief):
- **Garbled characters fixed:** jsPDF's built-in fonts only cover Latin
  characters, so Devanagari/emoji in AI output rendered as garbage
  ("&?6>"). All campaign text is now sanitized before writing
  (`cleanText` in `src/lib/pdf.js`) — non-Latin characters are stripped
  and leftover whitespace collapsed. Smart quotes, dashes, bullets,
  ellipsis, euro and accented Latin letters are kept.
- **Orphan lines fixed:** page breaks now keep at least two lines
  together (`writeLines` helper), so a single line never strands alone
  at the top of a page, and short blocks that fit on a fresh page are
  kept whole.
- Thumbnail behavior unchanged (by design): the image only appears in
  the PDF when one was generated in the Thumbnail editor.

## 1. Sign-in button no longer shows after sign-in
- The header nav already switched correctly, but the **landing hero** had an
  unconditional "Sign in" button. It now shows "My campaigns" when signed in
  (`src/components/Landing.jsx`).
- The nav now also shows an initial avatar next to the signed-in email
  (`src/App.jsx`).

## 2. Campaign counter fixed and prominent
- **Root cause found:** `App.jsx` only accepted the RPC result when
  `typeof data === 'number'` — but PostgREST returns a Postgres `bigint` as a
  **string** (`"42"`), so the counter stayed stuck forever. It now coerces
  with `Number(data)`.
- The count now appears as a hero stat on the landing page, and the count
  strip below the hero shows it too.
- The count refreshes every time the landing page is opened (and after a
  campaign is saved or deleted).
- If the RPC is missing in Supabase (README SQL not run), the number is
  hidden gracefully — no crash, no "—" placeholder.
- The counter counts **saved campaigns** only (rows in the `campaigns`
  table). If the number still doesn't show, run the
  `get_public_campaign_count` function SQL from README step 1 in the
  Supabase SQL Editor.

## 3. PDF rewritten + thumbnail embedded
- `src/lib/pdf.js` rewritten: dark header band with brand + date, title,
  a meta box (topic, platform, audience, goal, tone), numbered sections
  (hooks, caption, content angles, CTA, thumbnail headline) with dividers,
  proper text wrapping (nothing overflows), sections that move to a new
  page instead of splitting awkwardly, and a footer on every page
  ("Created with CreatorOS AI" + page numbers).
- The generated thumbnail image is now embedded in the PDF when one was
  generated in the Thumbnail editor (converted to JPEG first, since the
  backend returns WebP). Saved campaigns opened from My campaigns have no
  stored image, so their PDFs show the thumbnail headline without a picture.
- `ThumbnailEditor.jsx` now reports newly generated images back to the
  Studio via an `onImageChange` callback; `Studio.jsx` passes the image to
  the PDF export.

## 4. Guest generation limit (2 free, then sign in)
- Guests get **2 free generations**, tracked in localStorage under
  `creatoros_guest_generations` (`src/components/Studio.jsx`).
- The Studio shows how many free generations are left; once used up, the
  Generate button is disabled and a clear sign-in prompt appears.
- Only successful generations count — a failed request never costs one.
- Signed-in users are unlimited (the server's 30 req/IP/hour limit still
  applies). Client-side only: clearing browser data resets the counter.

## 5. Landing nav + user guide
- Landing nav links: **Features, Use cases, Solutions** (anchor-scroll to
  new sections; `src/App.jsx` + `src/components/Landing.jsx`).
- Features section expanded to 4 cards (idea-to-campaign generation,
  thumbnail editor, PDF brief, saved campaigns).
- New **Use cases** section (student creators, small creators, freelancers
  & agencies) and **Solutions** section (by goal: Awareness, Engagement,
  Leads, Sales + platform list).
- "How it works" expanded from 3 to **5 steps** (enter idea → generate →
  review & edit → thumbnail → save & export).
- New **Guide** link in the app nav opens the same 5-step guide as a modal
  (`src/components/GuideModal.jsx`), available on every page.

## 6. Scroll-to-top button
- Floating button appears after scrolling ~480px, smooth-scrolls to the
  top (`src/components/ScrollToTop.jsx`, rendered once in `App.jsx`).

## 7. Theme & UI polish
- Same design direction (light editorial landing, dark studio) — elevated,
  not redesigned: consistent focus-visible outlines, text-selection colour,
  smooth anchor scrolling with sticky-header offset, hero stats styling,
  and styles for every new section, the guide modal, the nav avatar, and
  the scroll-to-top button (`src/styles.css`).

## Still to check locally (needs the user's own setup)
- **Counter:** run the `get_public_campaign_count` SQL from README step 1
  in Supabase if the number doesn't appear; save a campaign and watch it
  go up.
- **Guest limit:** in a private/incognito window, generate twice as a
  guest and confirm the third attempt is blocked with the sign-in prompt.
- **PDF:** generate a campaign, generate a thumbnail image in the editor,
  then export the PDF and check the layout and the embedded image.
