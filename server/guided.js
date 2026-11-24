// ------------------------------------------------------------------
// Guided runs (CreatorOS Agents, M2) — the approval flow.
//
// The full pipeline (server/agents.js runPipeline) runs all four
// agents in one call. A guided run runs ONE agent at a time and waits
// for the human after each step:
//
//   create → research runs → awaiting_approval
//   approve → writer runs → awaiting_approval
//   approve → designer runs → awaiting_approval
//   approve → scheduler runs → awaiting_approval
//   approve → completed (campaign assembled)
//
//   edit   → the edited output REPLACES the step's output (marked
//             edited) and the next agent receives the edited version
//   retry  → re-runs ONLY the current step with a fresh LLM call
//   failed → the run pauses (same as M1); retry re-runs the failed
//             step and the run continues from there
//
// State lives in an in-memory Map (the working state) AND is
// persisted to Supabase when configured — step rows are updated as
// statuses change (see server/store.js updateStep). Without
// Supabase, the guided flow still works fully in memory; the trace
// is returned in every response, exactly like M1.
//
// Step statuses: pending | running | awaiting_approval | approved |
// edited | failed. Run statuses: running | awaiting_approval |
// completed | paused. (The M2 SQL migration widens the Supabase
// check constraints for the new values — until it is run, saves of
// the new statuses fail loudly in the server log and the in-memory
// flow is unaffected.)
//
// Guided endpoints always return HTTP 200 with the run state —
// a paused run is a resumable state, not a failed request (unlike
// POST /api/run, which keeps its M1 502-on-pause behaviour).
// ------------------------------------------------------------------

import {
  AGENT_NAMES,
  executeAgent,
  buildCampaign,
  sumTotals,
  getAgentDefinition
} from './agents.js';
import { createRun, saveStep, updateRun, updateStep } from './store.js';

const guidedRuns = new Map(); // runId -> internal guided run state

// Guided runs are interactive sessions — prune anything older than
// 6 hours, and cap the map so a long-lived server never grows it
// without bound. Supabase keeps the durable trace either way.
const RUN_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_GUIDED_RUNS = 200;

setInterval(() => {
  const now = Date.now();
  for (const [runId, run] of guidedRuns) {
    if (now - run.createdAt > RUN_TTL_MS) guidedRuns.delete(runId);
  }
  while (guidedRuns.size > MAX_GUIDED_RUNS) {
    let oldestId = null;
    let oldestAt = Infinity;
    for (const [runId, run] of guidedRuns) {
      if (run.createdAt < oldestAt) {
        oldestAt = run.createdAt;
        oldestId = runId;
      }
    }
    if (oldestId) guidedRuns.delete(oldestId);
    else break;
  }
}, 60 * 60 * 1000).unref();

function guidedError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function newStepSkeleton(agentName, stepOrder) {
  return {
    stepOrder,
    agent: agentName,
    input: null,
    output: null,
    status: 'pending',
    latencySeconds: 0,
    promptTokens: 0,
    completionTokens: 0,
    costEstimateUsd: 0,
    error: null,
    edited: false,
    retryCount: 0,
    // Internal: whether this step has a row in Supabase yet. First
    // execution inserts; a retry updates the existing row.
    saved: false
  };
}

// The shape the API returns: internal fields (context, busy,
// createdAt, per-step `saved`) stay on the server.
export function toPublicRun(run) {
  const totals = sumTotals(run.steps);
  return {
    runId: run.runId,
    topic: run.topic,
    platform: run.platform,
    audience: run.audience,
    goal: run.goal,
    tone: run.tone,
    status: run.status,
    currentStepOrder: run.currentStepOrder,
    currentStep: run.status === 'completed' ? null : AGENT_NAMES[run.currentStepOrder - 1],
    steps: run.steps.map((step) => {
      const { saved, ...publicStep } = step;
      return publicStep;
    }),
    campaign: run.campaign,
    failedStep: run.failedStep,
    error: run.error,
    ...totals
  };
}

export function getGuidedRun(runId) {
  return guidedRuns.get(runId) || null;
}

function requireRun(runId) {
  const run = guidedRuns.get(runId);
  if (!run) {
    throw guidedError(404, 'No guided run found with that id. It may have expired — start a new run.');
  }
  return run;
}

function requireIdle(run) {
  if (run.busy) {
    throw guidedError(409, 'This run is busy — an agent is already working on it. Please wait a moment.');
  }
}

// Run one step of a guided run and record the result in the state.
// On success the step waits for approval; on failure the run pauses
// (same as M1) and the step keeps its error for the UI to show.
async function executeStep(run, stepOrder) {
  const step = run.steps[stepOrder - 1];
  const agentName = AGENT_NAMES[stepOrder - 1];
  step.status = 'running';
  step.error = null;
  run.status = 'running';
  run.failedStep = null;
  run.error = null;

  const startedAt = Date.now();
  try {
    const result = await executeAgent(agentName, run.context);
    step.input = result.input;
    step.output = result.output;
    step.status = 'awaiting_approval';
    step.latencySeconds = result.latencySeconds;
    step.promptTokens = result.promptTokens;
    step.completionTokens = result.completionTokens;
    step.costEstimateUsd = result.costEstimateUsd;
    run.context[agentName] = result.output;
    run.status = 'awaiting_approval';
    if (step.saved) {
      await updateStep(run.runId, step.stepOrder, {
        input: step.input,
        output: step.output,
        status: step.status,
        latency_seconds: step.latencySeconds,
        prompt_tokens: step.promptTokens,
        completion_tokens: step.completionTokens,
        cost_estimate_usd: step.costEstimateUsd,
        error: null,
        retry_count: step.retryCount
      });
    } else {
      await saveStep(run.runId, step);
      step.saved = true;
    }
    await updateRun(run.runId, { status: 'awaiting_approval' });
  } catch (error) {
    // Record what the step was given, even though it failed — the
    // input is deterministic, so recompute it for the trace.
    step.input = getAgentDefinition(agentName).input(run.context);
    step.output = null;
    step.status = 'failed';
    step.latencySeconds = Math.round(((Date.now() - startedAt) / 1000) * 100) / 100;
    step.error = error.message;
    run.status = 'paused';
    run.failedStep = agentName;
    run.error = `${agentName}: ${error.message}`;
    if (step.saved) {
      await updateStep(run.runId, step.stepOrder, {
        status: step.status,
        latency_seconds: step.latencySeconds,
        error: step.error,
        retry_count: step.retryCount
      });
    } else {
      await saveStep(run.runId, step);
      step.saved = true;
    }
    const totals = sumTotals(run.steps);
    await updateRun(run.runId, {
      status: 'paused',
      error: run.error,
      total_latency_seconds: totals.totalLatencySeconds,
      total_prompt_tokens: totals.totalPromptTokens,
      total_completion_tokens: totals.totalCompletionTokens,
      total_cost_estimate_usd: totals.totalCostEstimateUsd,
      completed_at: new Date().toISOString()
    });
  }
}

async function completeRun(run) {
  run.campaign = buildCampaign(run.context);
  run.status = 'completed';
  const totals = sumTotals(run.steps);
  await updateRun(run.runId, {
    status: 'completed',
    total_latency_seconds: totals.totalLatencySeconds,
    total_prompt_tokens: totals.totalPromptTokens,
    total_completion_tokens: totals.totalCompletionTokens,
    total_cost_estimate_usd: totals.totalCostEstimateUsd,
    completed_at: new Date().toISOString()
  });
}

// Advance after the current step was approved (or edited): either the
// run completes (it was the last step) or the next agent runs.
async function advance(run) {
  if (run.currentStepOrder >= AGENT_NAMES.length) {
    await completeRun(run);
    return;
  }
  run.currentStepOrder += 1;
  await executeStep(run, run.currentStepOrder);
}

// ------------------------------------------------------------------
// Actions
// ------------------------------------------------------------------

// Create a guided run: executes ONLY step 1 (research) and returns
// the run with step 1 awaiting approval (or paused if it failed).
export async function createGuidedRun({ topic, platform, audience, goal, tone }) {
  const runId = await createRun({ topic, platform, audience, goal, tone });
  const run = {
    runId,
    topic,
    platform,
    audience,
    goal,
    tone,
    status: 'running',
    currentStepOrder: 1,
    steps: AGENT_NAMES.map((agentName, index) => newStepSkeleton(agentName, index + 1)),
    campaign: null,
    failedStep: null,
    error: null,
    context: { topic, platform, audience, goal, tone },
    busy: true,
    createdAt: Date.now()
  };
  guidedRuns.set(runId, run);
  try {
    await executeStep(run, 1);
  } finally {
    run.busy = false;
  }
  return toPublicRun(run);
}

// Approve the current step and run the next one (or complete the run
// if it was the last step).
export async function approveStep(runId) {
  const run = requireRun(runId);
  requireIdle(run);
  if (run.status === 'completed') {
    throw guidedError(400, 'This run is already complete — there is nothing left to approve.');
  }
  if (run.status === 'paused') {
    throw guidedError(
      400,
      'This run is paused — the failed step needs a retry before you can approve it.'
    );
  }
  if (run.status !== 'awaiting_approval') {
    throw guidedError(400, `This run is ${run.status} — it is not waiting for approval.`);
  }
  run.busy = true;
  try {
    const step = run.steps[run.currentStepOrder - 1];
    step.status = 'approved';
    await updateStep(run.runId, step.stepOrder, { status: 'approved' });
    await advance(run);
  } finally {
    run.busy = false;
  }
  return toPublicRun(run);
}

// Replace the current step's output with the edited version, then
// run the next step (or complete the run). The edited output is what
// the next agent receives — that is the point of editing. The edited
// output must still pass the agent's own validation, so a broken
// edit is rejected with a clear message instead of poisoning the
// rest of the pipeline.
export async function editStep(runId, editedOutput) {
  const run = requireRun(runId);
  requireIdle(run);
  if (run.status !== 'awaiting_approval') {
    throw guidedError(
      400,
      run.status === 'completed'
        ? 'This run is already complete — there is nothing left to edit.'
        : run.status === 'paused'
          ? 'This run is paused — retry the failed step instead of editing it.'
          : `This run is ${run.status} — it is not waiting for approval.`
    );
  }
  const step = run.steps[run.currentStepOrder - 1];
  const agent = getAgentDefinition(step.agent);
  if (!editedOutput || typeof editedOutput !== 'object' || Array.isArray(editedOutput)) {
    throw guidedError(400, 'The edited output must be a JSON object with the same fields as the original.');
  }
  const validationError = agent.validate(editedOutput);
  if (validationError) {
    throw guidedError(400, `That edit is not complete: ${validationError}`);
  }
  run.busy = true;
  try {
    step.output = editedOutput;
    step.status = 'edited';
    step.edited = true;
    step.error = null;
    run.context[step.agent] = editedOutput;
    await updateStep(run.runId, step.stepOrder, {
      output: editedOutput,
      status: 'edited',
      edited: true,
      error: null
    });
    await advance(run);
  } finally {
    run.busy = false;
  }
  return toPublicRun(run);
}

// Re-run ONLY the current step with a fresh LLM call. Works both
// while a step is awaiting approval (try again for a better output)
// and after a pause (retry the failed step and continue from there).
// The new output still awaits approval — retry never auto-advances.
export async function retryStep(runId) {
  const run = requireRun(runId);
  requireIdle(run);
  if (run.status === 'completed') {
    throw guidedError(400, 'This run is already complete — there is nothing left to retry.');
  }
  if (run.status !== 'awaiting_approval' && run.status !== 'paused') {
    throw guidedError(400, `This run is ${run.status} — it cannot be retried right now.`);
  }
  run.busy = true;
  try {
    const step = run.steps[run.currentStepOrder - 1];
    step.retryCount += 1;
    await executeStep(run, run.currentStepOrder);
  } finally {
    run.busy = false;
  }
  return toPublicRun(run);
}
