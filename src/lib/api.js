// Base URL of the Express backend.
// Locally this is empty, so requests go to /api/... and Vite's dev proxy
// forwards them to localhost:8787. In production set VITE_API_URL to the
// deployed backend URL (e.g. your Render service URL).
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function postJson(path, body) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    // Genuine network failure (backend unreachable, offline, ...).
    // Keep the message neutral and environment-agnostic — the old
    // build's wording here misled debugging on the live site.
    throw new Error(
      "Couldn't reach the CreatorOS API. Please check your connection and try again."
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    // Surface the backend's own message — it already explains what went
    // wrong (missing key, rate limit, Meta error, ...).
    throw new Error(data.error || `Request failed (${response.status}).`);
  }

  return data;
}

export function generateCampaign({ topic, audience, platform, goal, tone }) {
  return postJson('/api/generate', { topic, audience, platform, goal, tone });
}

// Agent pipeline (M1): one idea in, a full campaign plus the 4-step
// agent trace out. No UI calls this yet — M2 wires it into the Studio.
// Returns { runId, status: 'completed', campaign, steps,
//   totalLatencySeconds, totalPromptTokens, totalCompletionTokens,
//   totalCostEstimateUsd }. On a paused run the server returns 502 and
// this throws — the partial trace is in the error response, not here,
// so M2 will need its own fetch for paused runs.
export function runAgentPipeline({ topic, audience, platform, goal, tone }) {
  return postJson('/api/run', { topic, audience, platform, goal, tone });
}

// Guided runs (M2): one agent at a time, with approval gates.
// Unlike /api/run, guided endpoints always return HTTP 200 with the
// run state — a paused run is a resumable state, not a failed
// request, so the run object (with status 'paused', failedStep and
// error) comes back here instead of throwing.
export function startGuidedRun({ topic, audience, platform, goal, tone }) {
  return postJson('/api/guided-runs', { topic, audience, platform, goal, tone });
}

export function approveGuidedStep(runId) {
  return postJson(`/api/runs/${runId}/approve`, {});
}

export function editGuidedStep(runId, output) {
  return postJson(`/api/runs/${runId}/edit`, { output });
}

export function retryGuidedStep(runId) {
  return postJson(`/api/runs/${runId}/retry`, {});
}

export async function getAgentRun(runId) {
  const response = await fetch(`${API_BASE}/api/runs/${runId}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  return data;
}

export function generateThumbnail({ topic, audience, platform, goal, tone, thumbnail, editPrompt }) {
  return postJson('/api/thumbnail', {
    topic,
    audience,
    platform,
    goal,
    tone,
    thumbnail,
    editPrompt
  });
}

export async function checkHealth() {
  const response = await fetch(`${API_BASE}/api/health`);
  return response.json();
}
