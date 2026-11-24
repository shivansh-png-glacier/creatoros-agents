import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { runPipeline } from './agents.js';
import {
  createGuidedRun,
  approveStep,
  editStep,
  retryStep,
  getGuidedRun,
  toPublicRun
} from './guided.js';
import { getRun, supabaseConfigured } from './store.js';
import { isMockMode, basetenConfigured, AGENT_MODEL } from './llm.js';

const app = express();

// Behind Render / Vercel the real client IP arrives in X-Forwarded-For.
// Without this, every visitor would share one rate-limit bucket.
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '100kb' }));

const PORT = Number(process.env.PORT || 8787);
const META_BASE = 'https://api.meta.ai/v1';
const TEXT_MODEL = process.env.MODEL_API_MODEL || 'muse-spark-1.3';
const IMAGE_MODEL = process.env.MODEL_API_IMAGE_MODEL || 'muse-image-1.0';
const API_KEY = process.env.MODEL_API_KEY || '';

if (!API_KEY) {
  console.error(
    '[CreatorOS] ERROR: MODEL_API_KEY is not set. ' +
      'AI endpoints will return 503 until you add it to your .env file ' +
      '(locally) or to the Render service Environment tab (deployed). ' +
      'The server is still starting so /api/health keeps working.'
  );
}

// ------------------------------------------------------------------
// Per-IP rate limiting for the AI endpoints.
// 30 requests per IP per hour, per endpoint — except the agent
// pipeline (/api/run), which costs 4 model calls per run and is
// limited to 10 runs per IP per hour. Returns 429 with a clear
// message and a Retry-After header once the bucket is empty.
// ------------------------------------------------------------------
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const buckets = new Map(); // `${endpoint}:${ip}` -> { count, resetAt }

function rateLimit(endpoint, limit = RATE_LIMIT) {
  return (req, res, next) => {
    const now = Date.now();
    const key = `${endpoint}:${req.ip}`;
    let bucket = buckets.get(key);

    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + RATE_WINDOW_MS };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    if (bucket.count > limit) {
      const retryAfterSeconds = Math.ceil((bucket.resetAt - now) / 1000);
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error:
          `Too many requests — you have used your ${limit} AI requests for this hour. ` +
          'Please wait a little and try again.',
        retryAfterSeconds
      });
    }

    next();
  };
}

// Prune expired buckets once an hour so the map never grows forever.
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (now > bucket.resetAt) buckets.delete(key);
  }
}, RATE_WINDOW_MS).unref();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Retry transient network failures (timeouts, resets) a couple of times.
// HTTP errors from Meta are NOT retried — they come back as responses.
async function fetchWithRetry(url, options, retries = 2) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(url, options);
    } catch (error) {
      const retryable =
        error.name === 'TimeoutError' ||
        error.name === 'AbortError' ||
        error.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
        error.cause?.code === 'ECONNRESET' ||
        error.cause?.code === 'ECONNREFUSED';
      if (!retryable || attempt >= retries) throw error;
      const delay = 1000 * (attempt + 1);
      console.warn(`[CreatorOS] Meta request failed (${error.message}). Retrying in ${delay}ms...`);
      await sleep(delay);
    }
  }
}

const clean = (value, max = 500) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

// The /v1/responses API returns text in `output_text` when present,
// otherwise inside output[].content[] parts. This covers both shapes.
function extractResponseText(result) {
  if (typeof result?.output_text === 'string' && result.output_text.trim()) {
    return result.output_text.trim();
  }
  const parts = [];
  for (const item of result?.output || []) {
    if (item?.type !== 'message') continue;
    for (const part of item.content || []) {
      if (typeof part?.text === 'string' && part.text) parts.push(part.text);
    }
  }
  return parts.join('').trim();
}

function stripCodeFences(text) {
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

function requireApiKey(res) {
  if (API_KEY) return true;
  res.status(503).json({
    error:
      'The Meta API key is not configured on this server. ' +
      'Add MODEL_API_KEY to the backend environment and redeploy.'
  });
  return false;
}

// ------------------------------------------------------------------
// Health check. Never leaks a key — only whether one is configured.
// ------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    provider: 'Meta Model API',
    model: TEXT_MODEL,
    imageModel: IMAGE_MODEL,
    keyConfigured: Boolean(API_KEY),
    agents: {
      provider: 'Baseten',
      model: AGENT_MODEL,
      keyConfigured: basetenConfigured(),
      mockMode: isMockMode(),
      supabaseConfigured
    }
  });
});

// ------------------------------------------------------------------
// POST /api/run — the agent pipeline (M1).
// Body: { topic, audience, platform, goal, tone }
// Runs Research → Writer → Designer → Scheduler in order, saving each
// step to Supabase before the next one starts.
// Returns 200 { runId, status: 'completed', campaign, steps,
//   totalLatencySeconds, totalPromptTokens, totalCompletionTokens,
//   totalCostEstimateUsd } on success.
// If a step fails, the run PAUSES: 502 with the same shape, but
// status 'paused', failedStep, error, and campaign: null. The partial
// trace is in `steps` either way.
// Demo niche: platform defaults to 'Instagram Reels' (Hinglish).
// ------------------------------------------------------------------
app.post('/api/run', rateLimit('run', 10), async (req, res) => {
  const topic = clean(req.body?.topic, 500);
  const platform = clean(req.body?.platform, 40) || 'Instagram Reels';
  const audience =
    clean(req.body?.audience, 120) || 'young Hindi-speaking Instagram users in India';
  const goal = clean(req.body?.goal, 100) || 'Grow an engaged audience';
  const tone = clean(req.body?.tone, 80) || 'Bold and useful';

  if (topic.length < 4) {
    return res.status(400).json({
      error: 'Please describe your idea in a little more detail (at least a few words).'
    });
  }
  if (!isMockMode() && !basetenConfigured()) {
    return res.status(503).json({
      error:
        'The Baseten API key is not configured on this server. ' +
        'Add BASETEN_API_KEY to the backend environment and redeploy, ' +
        'or set MOCK_MODEL=true to test the pipeline without a key.'
    });
  }

  try {
    const result = await runPipeline({ topic, platform, audience, goal, tone });
    if (result.status === 'paused') {
      return res.status(502).json(result);
    }
    return res.json(result);
  } catch (error) {
    console.error('[Agents] Pipeline run failed unexpectedly:', error);
    if (res.headersSent) return;
    return res.status(502).json({
      error: 'The agent pipeline failed unexpectedly. Please try again in a moment.'
    });
  }
});

// ------------------------------------------------------------------
// Guided runs (M2) — one agent at a time, with approval gates.
// Unlike POST /api/run, these always return HTTP 200 with the run
// state: a paused run is a resumable state, not a failed request.
// Only run CREATION counts against the 10 runs/IP/hour limit —
// approve / edit / retry on an existing run are not limited.
// ------------------------------------------------------------------

// POST /api/guided-runs — start a guided run.
// Body: { topic, audience, platform, goal, tone }
// Runs ONLY step 1 (research) and returns the run with step 1
// awaiting approval (or status 'paused' if step 1 failed).
app.post('/api/guided-runs', rateLimit('run', 10), async (req, res) => {
  const topic = clean(req.body?.topic, 500);
  const platform = clean(req.body?.platform, 40) || 'Instagram Reels';
  const audience =
    clean(req.body?.audience, 120) || 'young Hindi-speaking Instagram users in India';
  const goal = clean(req.body?.goal, 100) || 'Grow an engaged audience';
  const tone = clean(req.body?.tone, 80) || 'Bold and useful';

  if (topic.length < 4) {
    return res.status(400).json({
      error: 'Please describe your idea in a little more detail (at least a few words).'
    });
  }
  if (!isMockMode() && !basetenConfigured()) {
    return res.status(503).json({
      error:
        'The Baseten API key is not configured on this server. ' +
        'Add BASETEN_API_KEY to the backend environment and redeploy, ' +
        'or set MOCK_MODEL=true to test the pipeline without a key.'
    });
  }

  try {
    const run = await createGuidedRun({ topic, platform, audience, goal, tone });
    return res.json(run);
  } catch (error) {
    console.error('[Agents] Guided run creation failed unexpectedly:', error);
    if (res.headersSent) return;
    return res.status(502).json({
      error: 'The agent pipeline failed unexpectedly. Please try again in a moment.'
    });
  }
});

// Guided actions share one error shape: guided.js throws Errors with
// a .status (400 wrong state, 404 unknown run, 409 run busy).
function handleGuidedAction(handler) {
  return async (req, res) => {
    try {
      const run = await handler(req);
      return res.json(run);
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error('[Agents] Guided action failed unexpectedly:', error);
      return res.status(502).json({
        error: 'That step failed unexpectedly. Please try again in a moment.'
      });
    }
  };
}

// POST /api/runs/:id/approve — approve the current step and run the
// next agent (or complete the run if it was the last step).
app.post(
  '/api/runs/:id/approve',
  handleGuidedAction((req) => approveStep(req.params.id))
);

// POST /api/runs/:id/edit — replace the current step's output with
// the edited version, then run the next agent (or complete the run).
// Body: { output } — the full edited output object for this agent.
// The edited output must pass the agent's own validation; a broken
// edit is rejected with 400 and a clear message.
app.post(
  '/api/runs/:id/edit',
  handleGuidedAction((req) => editStep(req.params.id, req.body?.output))
);

// POST /api/runs/:id/retry — re-run ONLY the current step with a
// fresh LLM call. Works while a step awaits approval and after a
// pause (retry the failed step). The new output still awaits
// approval — retry never auto-advances.
app.post(
  '/api/runs/:id/retry',
  handleGuidedAction((req) => retryStep(req.params.id))
);

// ------------------------------------------------------------------
// GET /api/runs/:id — one saved run with its steps, in step order.
// Guided runs (M2) are served from the server's in-memory store
// first, so they work even without Supabase. Full runs (M1) come
// from Supabase and still need it configured (501 without it).
// Runs that were never saved (no Supabase at run time) are not
// available here — their trace was in the /api/run response instead.
// ------------------------------------------------------------------
app.get('/api/runs/:id', async (req, res) => {
  const guided = getGuidedRun(req.params.id);
  if (guided) {
    return res.json({ run: toPublicRun(guided) });
  }
  if (!supabaseConfigured) {
    return res.status(501).json({
      error:
        'Saved runs are not available — Supabase is not configured on this server. ' +
        'Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to the backend environment.'
    });
  }
  const run = await getRun(req.params.id);
  if (!run) {
    return res.status(404).json({ error: 'No agent run found with that id.' });
  }
  return res.json({ run });
});

// ------------------------------------------------------------------
// POST /api/generate — one idea in, a structured campaign out.
// Body: { topic, audience, platform, goal, tone }
// Returns: { campaign: { title, topic, platform, hooks[3], caption,
//            cta, ideas[3], thumbnail } }
// ------------------------------------------------------------------
app.post('/api/generate', rateLimit('generate'), async (req, res) => {
  const topic = clean(req.body?.topic, 500);
  const platform = clean(req.body?.platform, 40) || 'Instagram';
  const audience = clean(req.body?.audience, 120) || 'content creators';
  const goal = clean(req.body?.goal, 100) || 'Grow an engaged audience';
  const tone = clean(req.body?.tone, 80) || 'Bold and useful';

  if (topic.length < 4) {
    return res.status(400).json({
      error: 'Please describe your idea in a little more detail (at least a few words).'
    });
  }
  if (!requireApiKey(res)) return;

  try {
    const response = await fetchWithRetry(`${META_BASE}/responses`, {
      method: 'POST',
      signal: AbortSignal.timeout(60000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: TEXT_MODEL,
        instructions: `You are CreatorOS, a senior social content strategist and platform-native copywriter. Create campaigns that are specific, useful, and ready for a creator to publish after light editing.

Rules:
- Adapt every output to the exact topic, audience, platform, tone, and goal.
- Use specific problems, desires, misconceptions, and practical outcomes.
- Never invent statistics, testimonials, personal stories, or results.
- Never promise guaranteed views, reach, leads, or sales.
- Avoid generic motivational language and empty hype.
- Make all three hooks genuinely different from each other.
- Make the caption useful, with practical insights, steps, or examples.
- Make the CTA one clear action aligned with the campaign goal.
- Keep the tone consistent across every output.

Platform notes:
- Instagram: strong first line, readable paragraphs, save-worthy value.
- YouTube: compelling video angle, clear viewer payoff, useful description.
- LinkedIn: professional human perspective, practical insights, discussion.
- TikTok: immediate spoken hook, one focused idea, concise copy.
- X: concise, sharp standalone post or coherent thread concept.

Goal notes:
- Awareness: discoverability and shareable value.
- Engagement: meaningful replies, opinions, and experiences.
- Leads: a relevant next step or resource.
- Sales: connect audience problems to product value and an honest next step.

Output: return valid JSON only, no Markdown fences, with exactly these fields:
title (string), topic (string), platform (string),
hooks (array of exactly 3 strings),
caption (string), cta (string),
ideas (array of exactly 3 strings),
thumbnail (string, a short headline of at most 8 words).

All content must belong to the same campaign. Do not add extra fields.`,
        input: JSON.stringify({ topic, platform, audience, tone, goal }),
        temperature: 0.8,
        max_output_tokens: 4000
      })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const message = result.error?.message || `Meta API request failed (${response.status}).`;
      console.error('[CreatorOS] Meta API error:', response.status, message);
      return res.status(502).json({ error: message });
    }

    const text = extractResponseText(result);
    if (!text) {
      console.error('[CreatorOS] Meta returned no text:', JSON.stringify(result).slice(0, 500));
      return res.status(502).json({
        error: 'Meta did not return any campaign text. Please try again.'
      });
    }

    let campaign;
    try {
      campaign = JSON.parse(stripCodeFences(text));
    } catch {
      console.error('[CreatorOS] Meta returned invalid campaign JSON.');
      return res.status(502).json({
        error: 'The AI returned campaign data in an unexpected format. Please generate again.'
      });
    }

    const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
    const isThreeStrings = (value) =>
      Array.isArray(value) && value.length === 3 && value.every(isNonEmptyString);
    const thumbnailWords =
      typeof campaign?.thumbnail === 'string'
        ? campaign.thumbnail.trim().split(/\s+/).filter(Boolean).length
        : 0;

    const valid =
      campaign &&
      typeof campaign === 'object' &&
      !Array.isArray(campaign) &&
      isNonEmptyString(campaign.title) &&
      isNonEmptyString(campaign.caption) &&
      isNonEmptyString(campaign.cta) &&
      isNonEmptyString(campaign.thumbnail) &&
      isThreeStrings(campaign.hooks) &&
      isThreeStrings(campaign.ideas) &&
      thumbnailWords <= 8;

    if (!valid) {
      console.error('[CreatorOS] Meta returned an incomplete campaign structure.');
      return res.status(502).json({
        error: 'The AI returned incomplete campaign content. Please generate again.'
      });
    }

    return res.json({
      campaign: {
        title: campaign.title.trim(),
        topic,
        platform,
        audience,
        goal,
        tone,
        hooks: campaign.hooks.map((hook) => hook.trim()),
        caption: campaign.caption.trim(),
        cta: campaign.cta.trim(),
        ideas: campaign.ideas.map((idea) => idea.trim()),
        thumbnail: campaign.thumbnail.trim()
      }
    });
  } catch (error) {
    console.error('[CreatorOS] Campaign generation failed:', error);
    if (res.headersSent) return;
    const timedOut = error.name === 'TimeoutError';
    return res.status(timedOut ? 504 : 502).json({
      error: timedOut
        ? 'Meta took too long to respond. Please try again.'
        : 'Campaign generation failed. Please try again in a moment.'
    });
  }
});

// ------------------------------------------------------------------
// POST /api/thumbnail — AI thumbnail background image.
// Body: { topic, platform, audience, tone, goal, thumbnail, editPrompt }
// Returns: { image, platform } where image is a data URL (WebP).
// The frontend canvas crops it to the platform aspect ratio, so no
// server-side image processing is needed.
// ------------------------------------------------------------------
app.post('/api/thumbnail', rateLimit('thumbnail'), async (req, res) => {
  const topic = clean(req.body?.topic, 500);
  const platform = clean(req.body?.platform, 40) || 'YouTube';
  const audience = clean(req.body?.audience, 120) || 'general audience';
  const tone = clean(req.body?.tone, 80) || 'bold and engaging';
  const goal = clean(req.body?.goal, 100) || 'increase audience interest';
  const thumbnailText = clean(req.body?.thumbnail, 80);
  const editPrompt = clean(req.body?.editPrompt, 500);

  if (topic.length < 4) {
    return res.status(400).json({
      error: 'Please provide a topic before generating a thumbnail.'
    });
  }
  if (!requireApiKey(res)) return;

  try {
    const response = await fetchWithRetry(`${META_BASE}/images/generations`, {
      method: 'POST',
      signal: AbortSignal.timeout(120000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        prompt: `Create a professional, visually striking thumbnail background for ${platform} about: ${topic}.

Target audience: ${audience}.
Creative energy and tone: ${tone}.
Campaign goal: ${goal}.
Headline the image should support: ${thumbnailText || 'a short headline'}.
${editPrompt ? `Direction from the creator (follow this as the main visual direction): ${editPrompt}` : ''}

Design the visual specifically for this audience and platform, with one clear focal subject and an emotionally engaging, professionally art-directed look.

Composition: keep the main subject near the centre of the image, both horizontally and vertically, so it survives portrait and landscape crops. Avoid placing the subject near the outer edges. Leave uncluttered space around the subject for a headline overlay. Do not render any text, letters, numbers, watermarks, or logos.`,
        n: 1,
        size: '1792x1024',
        response_format: 'b64_json',
        output_format: 'webp'
      })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const message =
        result.error?.message || `Muse Image request failed (${response.status}).`;
      console.error('[CreatorOS] Muse Image error:', response.status, message);
      return res.status(502).json({ error: message });
    }

    const imageData = result.data?.[0]?.b64_json;
    if (!imageData) {
      return res.status(502).json({
        error: 'Muse Image did not return any image data. Please try again.'
      });
    }

    return res.json({
      image: `data:image/webp;base64,${imageData}`,
      platform
    });
  } catch (error) {
    console.error('[CreatorOS] Thumbnail generation failed:', error);
    if (res.headersSent) return;
    const timedOut = error.name === 'TimeoutError';
    return res.status(timedOut ? 504 : 502).json({
      error: timedOut
        ? 'Thumbnail generation timed out. Please try again.'
        : 'Thumbnail generation failed. Please try again in a moment.'
    });
  }
});

app.listen(PORT, () => {
  console.log(`[CreatorOS] API running at http://localhost:${PORT}`);
  console.log(
    API_KEY
      ? `[CreatorOS] Meta Model API enabled — text: ${TEXT_MODEL}, image: ${IMAGE_MODEL}.`
      : '[CreatorOS] Running WITHOUT a Meta API key — /api/generate and /api/thumbnail will return 503.'
  );
  if (isMockMode()) {
    console.log('[Agents] MOCK MODEL mode — the pipeline runs on canned outputs (no key, no credits).');
  } else if (basetenConfigured()) {
    console.log(`[Agents] Baseten enabled — pipeline model: ${AGENT_MODEL}.`);
  } else {
    console.log('[Agents] Running WITHOUT a Baseten API key — /api/run will return 503 unless MOCK_MODEL=true.');
  }
  console.log(
    supabaseConfigured
      ? '[Agents] Supabase configured — agent runs and steps will be saved.'
      : '[Agents] Supabase NOT configured on the server — runs will not be saved.'
  );
});
