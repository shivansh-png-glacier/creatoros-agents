// ------------------------------------------------------------------
// Server-side Supabase store for agent runs (CreatorOS Agents, M1).
//
// Writes use the SERVICE-ROLE key (SUPABASE_SERVICE_ROLE_KEY), which
// bypasses row-level security — that is why it must stay server-only
// and must never be a VITE_ variable. The anon key cannot write runs
// for other users, and guest runs have no user to attach to.
//
// If Supabase is not configured, every function below is a safe no-op:
// the pipeline still runs and the full trace is returned in the API
// response — it just isn't persisted. Nothing crashes.
//
// Tables (see supabase/agent_runs.sql):
//   agent_runs  — one row per pipeline run
//   agent_steps — one row per agent step, linked to its run
// ------------------------------------------------------------------

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export const supabaseConfigured = Boolean(SUPABASE_URL && SERVICE_ROLE_KEY);

const supabase = supabaseConfigured
  ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;

if (!supabaseConfigured) {
  console.warn(
    '[Agents] Supabase is not configured on the server (SUPABASE_URL / ' +
      'SUPABASE_SERVICE_ROLE_KEY). Agent runs will not be saved — the ' +
      'pipeline still works and returns the full trace in its response.'
  );
}

// A failed save must not kill the pipeline: the trace is still returned
// in the API response, and the failure is logged loudly so it is not
// mistaken for a working setup.
function logSaveError(what, error) {
  console.error(`[Agents] Failed to save ${what} to Supabase:`, error?.message || error);
}

export async function createRun({ topic, platform, audience, goal, tone, userId = null }) {
  if (!supabase) return randomUUID();
  const { data, error } = await supabase
    .from('agent_runs')
    .insert({
      user_id: userId,
      topic,
      platform,
      audience,
      goal,
      tone,
      status: 'running'
    })
    .select('id')
    .single();
  if (error) {
    logSaveError('agent run', error);
    return randomUUID(); // local-only run id; steps still return in the response
  }
  return data.id;
}

export async function saveStep(runId, step) {
  if (!supabase) return;
  const { error } = await supabase.from('agent_steps').insert({
    run_id: runId,
    step_order: step.stepOrder,
    agent: step.agent,
    input: step.input,
    output: step.output ?? null,
    status: step.status,
    latency_seconds: step.latencySeconds ?? null,
    prompt_tokens: step.promptTokens ?? null,
    completion_tokens: step.completionTokens ?? null,
    cost_estimate_usd: step.costEstimateUsd ?? null,
    error: step.error ?? null
  });
  if (error) logSaveError(`step ${step.agent} of run ${runId}`, error);
}

export async function updateRun(runId, patch) {
  if (!supabase) return;
  const { error } = await supabase.from('agent_runs').update(patch).eq('id', runId);
  if (error) logSaveError(`run ${runId} update`, error);
}

// Update one step row (guided flow, M2): approve changes its status,
// edit replaces its output, retry replaces output + tokens + latency.
// `patch` uses database column names (status, output,
// latency_seconds, prompt_tokens, completion_tokens,
// cost_estimate_usd, error, edited, retry_count). No-op without
// Supabase; a failed update is logged, never fatal.
export async function updateStep(runId, stepOrder, patch) {
  if (!supabase) return;
  const { error } = await supabase
    .from('agent_steps')
    .update(patch)
    .eq('run_id', runId)
    .eq('step_order', stepOrder);
  if (error) logSaveError(`step ${stepOrder} of run ${runId} update`, error);
}

// Read one run with its steps, in step order. Returns null when Supabase
// is not configured or the run does not exist.
export async function getRun(runId) {
  if (!supabase) return null;
  const { data: run, error: runError } = await supabase
    .from('agent_runs')
    .select('*')
    .eq('id', runId)
    .single();
  if (runError || !run) return null;
  const { data: steps, error: stepsError } = await supabase
    .from('agent_steps')
    .select('*')
    .eq('run_id', runId)
    .order('step_order', { ascending: true });
  if (stepsError) return { ...run, steps: [] };
  return { ...run, steps: steps || [] };
}
