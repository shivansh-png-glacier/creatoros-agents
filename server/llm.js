// ------------------------------------------------------------------
// LLM client for the agent pipeline (CreatorOS Agents, M1).
//
// Model route: Baseten `meta-models/muse-spark-open` via the
// OpenAI-compatible chat completions API at
// https://inference.baseten.co/v1/chat/completions
//
// Key: BASETEN_API_KEY (server only, never a VITE_ variable).
//
// Mock mode: MOCK_MODEL=true runs the pipeline with canned outputs
// (defined per agent in agents.js) — no key, no credits, no network.
// Use it to test the pipeline end to end before spending anything.
// ------------------------------------------------------------------

const BASETEN_BASE = 'https://inference.baseten.co/v1';

export const AGENT_MODEL =
  process.env.BASETEN_MODEL || 'meta-models/muse-spark-open';
const BASETEN_API_KEY = process.env.BASETEN_API_KEY || '';

export const isMockMode = () => process.env.MOCK_MODEL === 'true';
export const basetenConfigured = () => Boolean(BASETEN_API_KEY);

// Cost estimate rates (USD per 1M tokens), from the Baseten pricing
// page. They default to 0 — until he fills them in, costs show as $0
// and only token counts are recorded. Never invent a price.
const PRICE_PER_1M_INPUT_USD = Number(process.env.BASETEN_PRICE_PER_1M_INPUT_USD || 0);
const PRICE_PER_1M_OUTPUT_USD = Number(process.env.BASETEN_PRICE_PER_1M_OUTPUT_USD || 0);

export function estimateCostUsd(promptTokens, completionTokens) {
  const cost =
    (promptTokens / 1_000_000) * PRICE_PER_1M_INPUT_USD +
    (completionTokens / 1_000_000) * PRICE_PER_1M_OUTPUT_USD;
  // Round to 6 decimals — costs per step are tiny.
  return Math.round(cost * 1_000_000) / 1_000_000;
}

// Rough token estimate for mock mode (no real usage is returned there).
// ~4 characters per token is the usual rule of thumb for English text.
export function estimateTokens(text) {
  if (typeof text !== 'string' || !text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Retry transient network failures a couple of times. HTTP errors from
// Baseten are NOT retried — they come back as responses.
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
      console.warn(`[Agents] Baseten request failed (${error.message}). Retrying in ${delay}ms...`);
      await sleep(delay);
    }
  }
}

function stripCodeFences(text) {
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

// One JSON-mode chat completion.
// Returns { data, usage: { promptTokens, completionTokens, totalTokens },
// latencySeconds }. Throws an Error with a clear message on any failure
// (no key, HTTP error, empty reply, invalid JSON) — the pipeline turns
// that into a paused run, never a silent failure.
async function chatJsonOnce({ system, user, temperature = 0.7, maxTokens = 2000 }) {
  if (!BASETEN_API_KEY) {
    throw new Error(
      'BASETEN_API_KEY is not configured. Add it to the backend environment, ' +
        'or set MOCK_MODEL=true to test the pipeline without a key.'
    );
  }

  const startedAt = Date.now();
  const response = await fetchWithRetry(`${BASETEN_BASE}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(90000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${BASETEN_API_KEY}`
    },
    body: JSON.stringify({
      model: AGENT_MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ],
      temperature,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' }
    })
  });

  const latencySeconds = Math.round(((Date.now() - startedAt) / 1000) * 100) / 100;
  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message =
      result.error?.message || `Baseten request failed (${response.status}).`;
    throw new Error(message);
  }

  const text = (result.choices?.[0]?.message?.content || '').trim();
  if (!text) {
    throw new Error('Baseten returned an empty reply.');
  }

  let data;
  try {
    data = JSON.parse(stripCodeFences(text));
  } catch {
    // Fall back to extracting the JSON object if the model wrapped it
    // in extra text or the reply has leading/trailing prose.
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        data = JSON.parse(text.slice(start, end + 1));
      } catch {
        // fall through to the error below
      }
    }
    if (data === undefined) {
      console.error(
        '[Agents] Baseten returned invalid JSON. Raw reply (first 500 chars):',
        text.slice(0, 500)
      );
      throw new Error('Baseten returned invalid JSON.');
    }
  }

  const usage = result.usage || {};
  return {
    data,
    usage: {
      promptTokens: Number(usage.prompt_tokens) || 0,
      completionTokens: Number(usage.completion_tokens) || 0,
      totalTokens: Number(usage.total_tokens) || 0
    },
    latencySeconds
  };
}

// Public wrapper: reasoning models occasionally return an empty content
// field (the token budget went to reasoning, or the reply came back
// blank), or JSON that got cut off mid-way. Retry once before failing
// the step — a second attempt usually comes back clean.
export async function chatJson(args) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await chatJsonOnce(args);
    } catch (error) {
      lastError = error;
      const retryable =
        error.message === 'Baseten returned an empty reply.' ||
        error.message === 'Baseten returned invalid JSON.';
      if (retryable && attempt === 0) {
        console.warn(`[Agents] ${error.message} Retrying once...`);
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}
