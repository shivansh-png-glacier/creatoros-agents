// ------------------------------------------------------------------
// The agent pipeline (CreatorOS Agents, M1).
//
// Research → Writer → Designer → Scheduler, in that order. Each step
// is saved to Supabase BEFORE the next one starts, so a run always
// leaves a visible trace — even a run that pauses halfway.
//
// If a step fails (API error, empty reply, invalid JSON, bad shape),
// the run PAUSES there: the failed step is saved with its error, the
// run row is marked 'paused', and the caller gets the partial trace.
// Nothing fails silently. (M2's guided flow adds Retry for a paused
// step — see server/guided.js.)
//
// M1 has no approval UI yet, so the Writer uses the Research agent's
// first angle automatically. M2 (server/guided.js) adds Approve / Edit /
// Retry after each step, and a retry re-runs only that one agent — the
// user can pick which angle is first before approving Research.
//
// Demo niche: Hinglish Instagram Reels. The pipeline defaults to
// platform 'Instagram Reels' and the Research agent angles ideas for
// a Hinglish-speaking Indian audience. Other platforms still work —
// pass a different platform and the agents adapt to it.
// ------------------------------------------------------------------

import { chatJson, isMockMode, estimateTokens, estimateCostUsd } from './llm.js';
import { createRun, saveStep, updateRun } from './store.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// MOCK_FAIL_AT bookkeeping: which agents have already failed once,
// per run context (each run builds its own context object). A
// WeakMap, so entries disappear with the run — no leak, no cleanup.
const mockFailedOnce = new WeakMap();

// Small delay per agent in mock mode, so latency figures are non-zero
// and the trace reads like a real run.
const MOCK_DELAY_MS = 120;

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const isThreeStrings = (value) =>
  Array.isArray(value) && value.length === 3 && value.every(isNonEmptyString);

function thumbnailWordCount(value) {
  return typeof value === 'string'
    ? value.trim().split(/\s+/).filter(Boolean).length
    : 0;
}

const isHinglishReels = (platform) =>
  typeof platform === 'string' && /reel|instagram/i.test(platform);

const HINGLISH_BLOCK = `This campaign is for Hinglish Instagram Reels — a Hindi-speaking Indian
audience that mixes Roman Hindi and English. Angles and hooks should feel
native to that audience: everyday Indian situations, Hinglish phrasing
where it fits naturally, and spoken hooks that land in the first 2 seconds
of a Reel. Do not force Hindi into every line — use the mix a real Indian
creator would use.`;

// ------------------------------------------------------------------
// Agent definitions. Each agent has:
//   system  — system prompt (a function of the run context)
//   input   — what this step receives (stored in the trace)
//   validate — returns an error string, or null when the output is good
//   mock    — canned output for MOCK_MODEL=true (topic-aware, so the
//             trace reads like a real run)
// ------------------------------------------------------------------

const AGENTS = [
  {
    name: 'research',
    stepOrder: 1,
    temperature: 0.8,
    maxTokens: 3000,
    system: ({ platform }) => `You are the Research agent of a content team for Indian creators. Given a content idea, find the angles that will land with the audience.
${isHinglishReels(platform) ? HINGLISH_BLOCK : ''}

Rules:
- All three angles must be genuinely different from each other.
- Never invent statistics, testimonials, or claims about the topic.
- Keep every angle specific to the exact idea — no generic advice.

Output: return valid JSON only, no Markdown fences, with exactly these fields:
angles (array of exactly 3 strings),
audienceNotes (string, who this lands with and why),
referenceHooks (array of 2 or 3 strings — example opening lines for the angles).`,
    input: ({ topic, platform, audience, goal, tone }) => ({
      topic,
      platform,
      audience,
      goal,
      tone
    }),
    validate: (output) => {
      if (!output || typeof output !== 'object' || Array.isArray(output)) {
        return 'Research output was not a JSON object.';
      }
      if (!isThreeStrings(output.angles)) return 'Research angles must be exactly 3 non-empty strings.';
      if (!isNonEmptyString(output.audienceNotes)) return 'Research audienceNotes is missing.';
      if (
        !Array.isArray(output.referenceHooks) ||
        output.referenceHooks.length < 2 ||
        output.referenceHooks.length > 3 ||
        !output.referenceHooks.every(isNonEmptyString)
      ) {
        return 'Research referenceHooks must be 2 or 3 non-empty strings.';
      }
      return null;
    },
    mock: ({ topic }) => ({
      angles: [
        `"${topic}" — 3 galtiyaan jo almost sab karte hain (mistakes angle)`,
        `"${topic}" — 30 second mein samjho, aaj hi try karo (quick-win angle)`,
        `"${topic}" — sach vs myth, kya actually kaam karta hai (myth-busting angle)`
      ],
      audienceNotes:
        'Hinglish-speaking Instagram users in India, 18–30, who like quick practical Reels in a Roman Hindi + English mix.',
      referenceHooks: [
        `"${topic}" shuru karne se pehle ye 3 cheezein jaan lo`,
        `Agar "${topic}" mein stuck ho, ye Reel tumhare liye hai`
      ]
    })
  },
  {
    name: 'writer',
    stepOrder: 2,
    temperature: 0.8,
    maxTokens: 4000,
    system: ({ platform }) => `You are the Writer agent of a content team for Indian creators. You receive one chosen angle plus research notes. Write the campaign for that angle only.
${isHinglishReels(platform) ? HINGLISH_BLOCK : ''}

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

Output: return valid JSON only, no Markdown fences, with exactly these fields:
title (string), hooks (array of exactly 3 strings), caption (string),
cta (string), ideas (array of exactly 3 strings),
thumbnail (string, a short headline of at most 8 words).
Do not add extra fields.`,
    input: ({ topic, platform, audience, goal, tone, research }) => ({
      // M1: no approval UI yet, so the first angle is used automatically.
      // M2 lets the user approve / edit / retry the angle first.
      angle: research.angles[0],
      audienceNotes: research.audienceNotes,
      referenceHooks: research.referenceHooks,
      topic,
      platform,
      audience,
      goal,
      tone
    }),
    // The Writer's output shape must match the CreatorOS v4 campaign
    // shape exactly, so the existing Studio UI keeps working unchanged.
    validate: (output) => {
      if (!output || typeof output !== 'object' || Array.isArray(output)) {
        return 'Writer output was not a JSON object.';
      }
      if (!isNonEmptyString(output.title)) return 'Writer title is missing.';
      if (!isThreeStrings(output.hooks)) return 'Writer hooks must be exactly 3 non-empty strings.';
      if (!isNonEmptyString(output.caption)) return 'Writer caption is missing.';
      if (!isNonEmptyString(output.cta)) return 'Writer cta is missing.';
      if (!isThreeStrings(output.ideas)) return 'Writer ideas must be exactly 3 non-empty strings.';
      if (!isNonEmptyString(output.thumbnail)) return 'Writer thumbnail is missing.';
      if (thumbnailWordCount(output.thumbnail) > 8) return 'Writer thumbnail must be at most 8 words.';
      return null;
    },
    mock: ({ topic }) => ({
      title: `${topic}: 3 cheezein jo aapko aaj hi try karni chahiye`,
      hooks: [
        `"${topic}" mein sabse badi galti? Ye wali — aur fix 30 second ka hai.`,
        `Agar ${topic} try kiya aur result nahi mila, to ye Reel end tak dekho.`,
        `3 cheezein jo ${topic} ko aasaan bana dengi — teesri wali sabse important hai.`
      ],
      caption:
        `Aaj hum baat karenge ${topic} ke baare mein — simple tareeke se, bina jargon ke.\n\n` +
        `Step 1: Apni current approach ko check karo — kya tum wahi 3 galtiyaan kar rahe ho?\n` +
        `Step 2: Ek chhota sa change aaj hi try karo.\n` +
        `Step 3: Result ko note karo aur next Reel mein apna experience share karo.\n\n` +
        `Save karo, taaki baad mein dekh sako.`,
      cta: 'Comment "START" and I will reply with the first step.',
      ideas: [
        `Part 2: ${topic} ke advanced tips — jab basics pakke ho jaayein`,
        `Follow-up Reel: "${topic} — mere 7 din ka honest experience"`,
        `Q&A Reel: ${topic} par tumhare sawaalon ke jawaab`
      ],
      thumbnail: '3 Galtiyaan, 1 Solution'
    })
  },
  {
    name: 'designer',
    stepOrder: 3,
    temperature: 0.7,
    maxTokens: 2500,
    system: () => `You are the Designer agent of a content team. Given the campaign, decide the thumbnail. You write thumbnail text and layout direction only — no image generation in this step.

Rules:
- Thumbnail text must be punchy and readable at small size, at most 8 words.
- One clear focal subject, placed near the centre so it survives portrait and landscape crops.
- Leave uncluttered space around the subject for the headline overlay.

Output: return valid JSON only, no Markdown fences, with exactly these fields:
thumbnailText (string, at most 8 words),
layoutDirection (string, 1–2 sentences: subject placement, background, mood),
colorMood (string, e.g. "warm sunset orange with deep brown text"),
focalSubject (string, one clear subject).`,
    input: ({ topic, platform, tone, writer }) => ({
      topic,
      platform,
      tone,
      title: writer.title,
      thumbnail: writer.thumbnail,
      hooks: writer.hooks
    }),
    validate: (output) => {
      if (!output || typeof output !== 'object' || Array.isArray(output)) {
        return 'Designer output was not a JSON object.';
      }
      if (!isNonEmptyString(output.thumbnailText)) return 'Designer thumbnailText is missing.';
      if (thumbnailWordCount(output.thumbnailText) > 8) return 'Designer thumbnailText must be at most 8 words.';
      if (!isNonEmptyString(output.layoutDirection)) return 'Designer layoutDirection is missing.';
      if (!isNonEmptyString(output.colorMood)) return 'Designer colorMood is missing.';
      if (!isNonEmptyString(output.focalSubject)) return 'Designer focalSubject is missing.';
      return null;
    },
    mock: ({ thumbnail }) => ({
      thumbnailText: thumbnail,
      layoutDirection:
        'Creator mid-shot, centred, warm sunset backdrop; headline top-left in bold cream text; one clear focal subject.',
      colorMood: 'Warm sunset orange, deep brown text, cream highlights.',
      focalSubject: 'The creator demonstrating the idea, centred.'
    })
  },
  {
    name: 'scheduler',
    stepOrder: 4,
    temperature: 0.3,
    maxTokens: 2500,
    system: () => `You are the Scheduler / Reviewer agent of a content team. Check the assembled campaign against a short checklist and propose a posting order. You never post anything — you only review and propose.

Rules:
- Judge honestly: if a hook is weak or the CTA is unclear, say so in the notes and score platformFit lower.
- platformFit is 1–5: 1 means wrong for the platform, 5 means a natural fit.
- Posting order is 2–4 short entries, strongest piece first.

Output: return valid JSON only, no Markdown fences, with exactly these fields:
checklist (object: hookPresent boolean, ctaPresent boolean, platformFit number 1–5, notes string),
postingOrder (array of 2–4 non-empty strings),
summary (string, 1–2 sentences).`,
    input: ({ platform, goal, writer, designer }) => ({
      platform,
      goal,
      campaign: {
        title: writer.title,
        hooks: writer.hooks,
        caption: writer.caption,
        cta: writer.cta,
        ideas: writer.ideas,
        thumbnail: writer.thumbnail
      },
      design: designer
    }),
    validate: (output) => {
      if (!output || typeof output !== 'object' || Array.isArray(output)) {
        return 'Scheduler output was not a JSON object.';
      }
      const checklist = output.checklist;
      if (!checklist || typeof checklist !== 'object') return 'Scheduler checklist is missing.';
      if (typeof checklist.hookPresent !== 'boolean') return 'Scheduler checklist.hookPresent must be true or false.';
      if (typeof checklist.ctaPresent !== 'boolean') return 'Scheduler checklist.ctaPresent must be true or false.';
      if (
        typeof checklist.platformFit !== 'number' ||
        checklist.platformFit < 1 ||
        checklist.platformFit > 5
      ) {
        return 'Scheduler checklist.platformFit must be a number from 1 to 5.';
      }
      if (!isNonEmptyString(checklist.notes)) return 'Scheduler checklist.notes is missing.';
      if (
        !Array.isArray(output.postingOrder) ||
        output.postingOrder.length < 2 ||
        output.postingOrder.length > 4 ||
        !output.postingOrder.every(isNonEmptyString)
      ) {
        return 'Scheduler postingOrder must be 2 to 4 non-empty strings.';
      }
      if (!isNonEmptyString(output.summary)) return 'Scheduler summary is missing.';
      return null;
    },
    mock: () => ({
      checklist: {
        hookPresent: true,
        ctaPresent: true,
        platformFit: 4,
        notes: 'Mock run — checklist passed with sample data.'
      },
      postingOrder: [
        'Reel first — strongest hook',
        'Carousel next day — same 3 points as slides',
        'Story poll — ask which mistake viewers make most'
      ],
      summary: 'Mock campaign ready: hooks, caption and CTA are present and fit Hinglish Reels.'
    })
  }
];

export const AGENT_NAMES = AGENTS.map((agent) => agent.name);

// Look up one agent's definition by name. Used by the guided flow
// (M2) — it needs the agent's validate() for edited outputs.
export function getAgentDefinition(agentName) {
  return AGENTS.find((agent) => agent.name === agentName) || null;
}

// Run one agent: mock path (canned output) or real Baseten call.
// Returns { output, promptTokens, completionTokens, costEstimateUsd,
// latencySeconds }. Throws on any failure — the pipeline turns that
// into a paused run.
async function runAgent(agent, context) {
  const input = agent.input(context);

  if (isMockMode()) {
    // Test hook: MOCK_FAIL_AT=writer forces that agent to fail — but
    // only on its FIRST attempt within a run. A retry then succeeds,
    // so the guided flow's pause → retry → recover path is testable
    // in one server session (a restart would wipe the in-memory
    // guided runs). Full runs pause on the first failure exactly as
    // in M1 — they never retry within the same run.
    if (process.env.MOCK_FAIL_AT === agent.name) {
      let failedOnce = mockFailedOnce.get(context);
      if (!failedOnce) {
        failedOnce = new Set();
        mockFailedOnce.set(context, failedOnce);
      }
      if (!failedOnce.has(agent.name)) {
        failedOnce.add(agent.name);
        throw new Error(`Mock failure injected at ${agent.name} (MOCK_FAIL_AT).`);
      }
    }
    const startedAt = Date.now();
    await sleep(MOCK_DELAY_MS);
    const output = agent.mock(input);
    const validationError = agent.validate(output);
    if (validationError) {
      throw new Error(`Mock ${agent.name} output failed validation: ${validationError}`);
    }
    const promptTokens = estimateTokens(JSON.stringify(input));
    const completionTokens = estimateTokens(JSON.stringify(output));
    return {
      output,
      promptTokens,
      completionTokens,
      costEstimateUsd: estimateCostUsd(promptTokens, completionTokens),
      latencySeconds: Math.round(((Date.now() - startedAt) / 1000) * 100) / 100
    };
  }

  const { data, usage, latencySeconds } = await chatJson({
    system: agent.system(context),
    user: JSON.stringify(input),
    temperature: agent.temperature,
    maxTokens: agent.maxTokens
  });
  const validationError = agent.validate(data);
  if (validationError) {
    throw new Error(`${agent.name} returned invalid output: ${validationError}`);
  }
  return {
    output: data,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    costEstimateUsd: estimateCostUsd(usage.promptTokens, usage.completionTokens),
    latencySeconds
  };
}

function sumTotals(steps) {
  const totalLatencySeconds =
    Math.round(steps.reduce((sum, step) => sum + (step.latencySeconds || 0), 0) * 100) / 100;
  const totalPromptTokens = steps.reduce((sum, step) => sum + (step.promptTokens || 0), 0);
  const totalCompletionTokens = steps.reduce((sum, step) => sum + (step.completionTokens || 0), 0);
  const totalCostEstimateUsd =
    Math.round(
      steps.reduce((sum, step) => sum + (step.costEstimateUsd || 0), 0) * 1_000_000
    ) / 1_000_000;
  return { totalLatencySeconds, totalPromptTokens, totalCompletionTokens, totalCostEstimateUsd };
}

// Run ONE agent by name with the given run context (topic, platform,
// audience, goal, tone + the outputs of the agents that ran before it).
// Exported for the guided flow (M2), which runs agents one at a time
// with approval gates between them. Returns { input, output,
// promptTokens, completionTokens, costEstimateUsd, latencySeconds }.
// Throws on any failure — the caller turns that into a paused run.
export async function executeAgent(agentName, context) {
  const agent = getAgentDefinition(agentName);
  if (!agent) throw new Error(`Unknown agent: ${agentName}.`);
  const input = agent.input(context);
  const result = await runAgent(agent, context);
  return { input, ...result };
}

// Assemble the finished campaign from the run context (the outputs of
// all four agents). The shape matches the CreatorOS v4 campaign, plus
// `design` and `schedule` from the Designer and Scheduler agents.
export function buildCampaign(context) {
  const writer = context.writer;
  return {
    title: writer.title.trim(),
    topic: context.topic,
    platform: context.platform,
    audience: context.audience,
    goal: context.goal,
    tone: context.tone,
    hooks: writer.hooks.map((hook) => hook.trim()),
    caption: writer.caption.trim(),
    cta: writer.cta.trim(),
    ideas: writer.ideas.map((idea) => idea.trim()),
    thumbnail: writer.thumbnail.trim(),
    design: context.designer,
    schedule: context.scheduler
  };
}

export { sumTotals };

// Run the full pipeline for one idea.
// Returns { runId, status: 'completed' | 'paused', campaign | null,
// failedStep?, error?, steps, totalLatencySeconds, totalPromptTokens,
// totalCompletionTokens, totalCostEstimateUsd }.
// `campaign` has the CreatorOS v4 shape (plus `design` and `schedule`
// from the Designer and Scheduler agents), so the Studio UI can display
// it unchanged.
export async function runPipeline({ topic, platform, audience, goal, tone }) {
  const context = { topic, platform, audience, goal, tone };
  const runId = await createRun(context);
  const steps = [];

  for (const agent of AGENTS) {
    const input = agent.input(context);
    const startedAt = Date.now();
    try {
      const result = await runAgent(agent, context);
      const step = {
        stepOrder: agent.stepOrder,
        agent: agent.name,
        input,
        output: result.output,
        status: 'completed',
        latencySeconds: result.latencySeconds,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        costEstimateUsd: result.costEstimateUsd,
        error: null
      };
      steps.push(step);
      // Save this step BEFORE the next agent starts.
      await saveStep(runId, step);
      context[agent.name] = result.output;
    } catch (error) {
      const step = {
        stepOrder: agent.stepOrder,
        agent: agent.name,
        input,
        output: null,
        status: 'failed',
        latencySeconds: Math.round(((Date.now() - startedAt) / 1000) * 100) / 100,
        promptTokens: 0,
        completionTokens: 0,
        costEstimateUsd: 0,
        error: error.message
      };
      steps.push(step);
      await saveStep(runId, step);
      const totals = sumTotals(steps);
      await updateRun(runId, {
        status: 'paused',
        error: `${agent.name}: ${error.message}`,
        total_latency_seconds: totals.totalLatencySeconds,
        total_prompt_tokens: totals.totalPromptTokens,
        total_completion_tokens: totals.totalCompletionTokens,
        total_cost_estimate_usd: totals.totalCostEstimateUsd,
        completed_at: new Date().toISOString()
      });
      return {
        runId,
        status: 'paused',
        failedStep: agent.name,
        error: `${agent.name}: ${error.message}`,
        campaign: null,
        steps,
        ...totals
      };
    }
  }

  const campaign = buildCampaign(context);

  const totals = sumTotals(steps);
  await updateRun(runId, {
    status: 'completed',
    total_latency_seconds: totals.totalLatencySeconds,
    total_prompt_tokens: totals.totalPromptTokens,
    total_completion_tokens: totals.totalCompletionTokens,
    total_cost_estimate_usd: totals.totalCostEstimateUsd,
    completed_at: new Date().toISOString()
  });

  return { runId, status: 'completed', campaign, steps, ...totals };
}
