// ------------------------------------------------------------------
// M3 eval runner — CreatorOS Agents.
//
// Runs the fixed 10-idea test set (eval/ideas.json) through the full
// auto-run pipeline (POST /api/run) and scores each run, then writes
// a results JSON + a README-ready Markdown table.
//
//   node eval/run-eval.js                  # real run, 10 ideas
//   node eval/run-eval.js --sample         # no credits: scores one
//                                          # canned run, checks the
//                                          # scoring + table output
//   node eval/run-eval.js --limit 2        # real run, first 2 ideas
//   node eval/run-eval.js --only=eval-02,eval-03,eval-07
//                                          # re-run ONLY those ideas and
//                                          # merge into today's results
//                                          # file — the other rows are
//                                          # kept, so a paused idea can
//                                          # be retried next hour without
//                                          # paying for the whole set again
//   node eval/run-eval.js --rebuild-md     # no runs: rewrite the .md
//                                          # table from an edited results
//                                          # JSON (after marking grounding
//                                          # pass/fail by hand)
//   EVAL_BASE_URL=http://localhost:8787 node eval/run-eval.js
//
// Scoring (per the M3 plan in multi-agent-content-team-plan.md):
//   hook present (yes/no) — 3 non-empty hooks in the campaign
//   CTA present (yes/no)  — a non-empty CTA
//   platform fit (1-5)    — the Scheduler agent's own checklist score
//   factual grounding     — NOT auto-scored. The script flags
//                           suspicious claims (numbers, %, guarantees,
//                           invented-sounding prices) for Shivansh to
//                           judge by hand; grounding stays "review"
//                           until he marks it pass/fail in the JSON.
//   auto score            — hooks + CTA + (platformFit >= 4), out of 3
//
// Cost: the server's totalCostEstimateUsd is used when it is > 0.
// If it is $0 (the BASETEN_PRICE_PER_1M_*_USD rates are not set in
// .env — the known M3 blocker), the script computes the cost from
// the token counts at $1.25 / $4.25 per 1M tokens and says so in the
// output, so the eval table is never silently $0.
//
// Rate limit: POST /api/run is limited to 10 runs per IP per hour
// (shared with /api/guided-runs). 10 ideas = the whole hourly budget.
// If a run pauses (HTTP 502) it still counted — the script records
// it as paused and moves on; do NOT re-run it in the same hour.
// A 429 stops the run and saves the partial results. Retry paused
// ideas next hour with --only=<ids>; the run merges into today's
// results file instead of overwriting it.
// ------------------------------------------------------------------

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IDEAS_PATH = path.join(__dirname, 'ideas.json');

const BASE_URL = (process.env.EVAL_BASE_URL || 'http://localhost:8787').replace(/\/$/, '');
// Baseten muse-spark-open rates (USD per 1M tokens), as recorded from
// the Nov 24 real run: $1.25 input / $4.25 output. Used ONLY as a
// fallback when the server reports $0 — see header.
const PRICE_INPUT = 1.25;
const PRICE_OUTPUT = 4.25;

const args = process.argv.slice(2);
const SAMPLE_MODE = args.includes('--sample');
const limitArg = args.find((a) => a.startsWith('--limit='));
const LIMIT = limitArg ? Number(limitArg.split('=')[1]) : null;
const onlyArg = args.find((a) => a.startsWith('--only='));
const ONLY_IDS = onlyArg ? onlyArg.split('=')[1].split(',').map((s) => s.trim()).filter(Boolean) : null;
const REBUILD_MD = args.includes('--rebuild-md');

const ideasFile = JSON.parse(readFileSync(IDEAS_PATH, 'utf8'));
const allIdeas = ideasFile.ideas || [];
const ideas = (ONLY_IDS ? allIdeas.filter((i) => ONLY_IDS.includes(i.id)) : allIdeas).slice(
  0,
  LIMIT || undefined
);
if (ONLY_IDS && !ideas.length) {
  console.error(
    `No ideas match --only=${ONLY_IDS.join(',')}. Valid ids: ${allIdeas.map((i) => i.id).join(', ')}`
  );
  process.exit(1);
}
const defaults = ideasFile.defaults || {};

const stamp = new Date().toISOString().slice(0, 10);
const outJson = path.join(__dirname, SAMPLE_MODE ? 'sample-results.json' : `results-${stamp}.json`);
let outMd = path.join(__dirname, SAMPLE_MODE ? 'sample-results.md' : `results-${stamp}.md`);
// Heading date for the .md table — rebuild mode uses the source file's date.
let mdStamp = stamp;

// The most recent results file, for --only retries run on a later day
// than the original set — the retry merges with that file's rows, so a
// next-day retry still lands in one complete table.
function latestResultsFile() {
  const files = readdirSync(__dirname)
    .filter((f) => /^results-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort();
  return files.length ? path.join(__dirname, files[files.length - 1]) : null;
}

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;
const wordCount = (v) => (typeof v === 'string' ? v.trim().split(/\s+/).filter(Boolean).length : 0);

// Phrases that need a human eye: invented statistics, guarantees,
// prices or superlatives the model may have made up.
const CLAIM_PATTERNS = [
  /\d+\s*%/,
  /\bguaranteed\b/i,
  /\b\d+x\b/i,
  /₹\s?[\d,]+/,
  /\bRs\.?\s?[\d,]+/,
  /\bbest in India\b/i,
  /\b#1\b/,
  /\b\d+\s*(lakh|crore)\b/i
];

function flagClaims(campaign) {
  const text = [campaign.title, ...(campaign.hooks || []), campaign.caption, campaign.cta]
    .filter(Boolean)
    .join('\n');
  const hits = [];
  for (const pattern of CLAIM_PATTERNS) {
    const match = text.match(pattern);
    if (match) hits.push(match[0]);
  }
  return [...new Set(hits)];
}

function scoreRun(idea, result) {
  const campaign = result.campaign || {};
  const schedulerStep = (result.steps || []).find((s) => s.agent === 'scheduler');
  const checklist = schedulerStep?.output?.checklist || {};
  const hooks = campaign.hooks || [];
  const hooksOk = Array.isArray(hooks) && hooks.length === 3 && hooks.every(isNonEmptyString);
  const ctaOk = isNonEmptyString(campaign.cta);
  const platformFit = typeof checklist.platformFit === 'number' ? checklist.platformFit : null;
  const thumbnailOk = isNonEmptyString(campaign.thumbnail) && wordCount(campaign.thumbnail) <= 8;
  const flagged = flagClaims(campaign);
  const autoScore = (hooksOk ? 1 : 0) + (ctaOk ? 1 : 0) + (platformFit !== null && platformFit >= 4 ? 1 : 0);
  return {
    id: idea.id,
    category: idea.category,
    topic: idea.topic,
    status: result.status,
    runId: result.runId || null,
    latencySeconds: result.totalLatencySeconds ?? null,
    promptTokens: result.totalPromptTokens ?? null,
    completionTokens: result.totalCompletionTokens ?? null,
    costUsd: result.totalCostEstimateUsd ?? null,
    hookPresent: hooksOk,
    ctaPresent: ctaOk,
    platformFit,
    thumbnailOk,
    // Grounding is a human judgement — "review" until marked pass/fail.
    grounding: flagged.length ? 'review' : 'review',
    flaggedClaims: flagged,
    autoScore3: autoScore,
    error: result.error || null
  };
}

function costOf(row) {
  if (row.costUsd && row.costUsd > 0) return { usd: row.costUsd, source: 'server' };
  if (row.promptTokens != null && row.completionTokens != null) {
    const usd =
      Math.round(
        ((row.promptTokens / 1_000_000) * PRICE_INPUT +
          (row.completionTokens / 1_000_000) * PRICE_OUTPUT) *
          1_000_000
      ) / 1_000_000;
    return { usd, source: 'computed-from-tokens' };
  }
  return { usd: null, source: 'unknown' };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  // Round to 6 decimals — costs per run are ~$0.036, so 2 decimals
  // would turn $0.036 into $0.04.
  return sorted.length % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 1_000_000) / 1_000_000;
}

function mean(values) {
  if (!values.length) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 1_000_000) / 1_000_000;
}

async function postRun(idea) {
  const body = {
    topic: idea.topic,
    platform: idea.platform || defaults.platform,
    audience: idea.audience || defaults.audience,
    goal: idea.goal || defaults.goal,
    tone: idea.tone || defaults.tone
  };
  const startedAt = Date.now();
  const response = await fetch(`${BASE_URL}/api/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300_000)
  });
  const result = await response.json().catch(() => ({}));
  // The API returns the same shape on pause (502) — keep it.
  if (!response.ok && response.status !== 502) {
    return { status: response.status === 429 ? 'rate-limited' : 'error', error: result.error || `HTTP ${response.status}` };
  }
  return { ...result, _wallSeconds: Math.round(((Date.now() - startedAt) / 1000) * 100) / 100 };
}

// Canned run shaped exactly like a real POST /api/run response, built
// from the Nov 24 real run (55.47s, 2648 prompt / 7699 completion
// tokens, ~$0.036). Sample mode only — verifies scoring + output.
function sampleResult(idea) {
  return {
    runId: 'sample-run',
    status: 'completed',
    campaign: {
      title: `${idea.topic}: 3 cheezein jo aapko aaj hi try karni chahiye`,
      hooks: ['Hook one about the topic.', 'Hook two about the topic.', 'Hook three about the topic.'],
      caption: 'A useful caption with practical steps.',
      cta: 'Comment "START" and I will reply with the first step.',
      ideas: ['Follow-up one', 'Follow-up two', 'Follow-up three'],
      thumbnail: '3 Galtiyaan, 1 Solution'
    },
    steps: [
      { agent: 'research', output: {} },
      { agent: 'writer', output: {} },
      { agent: 'designer', output: {} },
      {
        agent: 'scheduler',
        output: { checklist: { hookPresent: true, ctaPresent: true, platformFit: 4, notes: 'Sample.' } }
      }
    ],
    totalLatencySeconds: 55.47,
    totalPromptTokens: 2648,
    totalCompletionTokens: 7699,
    totalCostEstimateUsd: 0 // deliberately $0: tests the computed-cost fallback
  };
}

function buildOutputs(rows, startedAt) {
  const completed = rows.filter((r) => r.status === 'completed');
  const costs = completed.map((r) => costOf(r));
  const summary = {
    generatedAt: new Date().toISOString(),
    mode: SAMPLE_MODE ? 'sample' : 'real',
    baseUrl: BASE_URL,
    ideasAttempted: rows.length,
    completed: completed.length,
    paused: rows.filter((r) => r.status === 'paused').length,
    rateLimited: rows.some((r) => r.status === 'rate-limited'),
    medianLatencySeconds: median(completed.map((r) => r.latencySeconds).filter((v) => v != null)),
    meanCostUsd: mean(costs.map((c) => c.usd).filter((v) => v != null)),
    medianCostUsd: median(costs.map((c) => c.usd).filter((v) => v != null)),
    costSource: costs.some((c) => c.source === 'computed-from-tokens')
      ? 'computed-from-tokens ($1.25/$4.25 per 1M) — server reported $0, set BASETEN_PRICE_PER_1M_*_USD in .env'
      : 'server',
    meanPlatformFit: mean(completed.map((r) => r.platformFit).filter((v) => v != null)),
    hookPassRate: completed.length ? completed.filter((r) => r.hookPresent).length / completed.length : null,
    ctaPassRate: completed.length ? completed.filter((r) => r.ctaPresent).length / completed.length : null,
    meanAutoScore3: mean(completed.map((r) => r.autoScore3)),
    groundingToReview: completed.filter((r) => r.grounding === 'review').length,
    wallMinutes: Math.round(((Date.now() - startedAt) / 60000) * 10) / 10
  };

  const mdRows = rows
    .map((r) => {
      const cost = costOf(r);
      return `| ${r.id} | ${r.topic} | ${r.status} | ${r.latencySeconds ?? '—'} | ${r.hookPresent ? '✅' : '❌'} | ${r.ctaPresent ? '✅' : '❌'} | ${r.platformFit ?? '—'} | ${r.autoScore3}/3 | ${cost.usd != null ? '$' + cost.usd.toFixed(4) : '—'} | ${r.grounding} |`;
    })
    .join('\n');

  const md = [
    `## Eval results — ${mdStamp}${SAMPLE_MODE ? ' (SAMPLE — no credits spent)' : ''}`,
    '',
    `Model: \`meta-models/muse-spark-open\` via Baseten · ${summary.completed}/${summary.ideasAttempted} runs completed · ${summary.wallMinutes} min wall time`,
    '',
    `| Eval score (mean auto score) | Median latency | Mean cost / campaign | Mean platform fit | Hook pass | CTA pass |`,
    `| --- | --- | --- | --- | --- | --- |`,
    `| ${summary.meanAutoScore3 != null ? summary.meanAutoScore3.toFixed(2) + ' / 3' : '—'} | ${summary.medianLatencySeconds != null ? summary.medianLatencySeconds + 's' : '—'} | ${summary.meanCostUsd != null ? '$' + summary.meanCostUsd.toFixed(4) : '—'} | ${summary.meanPlatformFit != null ? summary.meanPlatformFit.toFixed(2) + ' / 5' : '—'} | ${summary.hookPassRate != null ? Math.round(summary.hookPassRate * 100) + '%' : '—'} | ${summary.ctaPassRate != null ? Math.round(summary.ctaPassRate * 100) + '%' : '—'} |`,
    '',
    `Cost source: ${summary.costSource}. Grounding still to review by hand: ${summary.groundingToReview} runs.`,
    '',
    '| ID | Topic | Status | Latency (s) | Hook | CTA | Fit | Score | Cost | Grounding |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    mdRows,
    '',
    'Grounding: check each run for invented statistics, prices, brand claims or guarantees before publishing — the script only flags suspicious phrases, it does not judge them.',
    ''
  ].join('\n');

  return { summary, md };
}

async function main() {
  if (REBUILD_MD) {
    // No runs: regenerate the Markdown table from the most recent
    // results JSON (e.g. after marking grounding pass/fail by hand).
    const prevPath = latestResultsFile();
    if (!prevPath) {
      console.error('No results file found in eval/ — nothing to rebuild.');
      process.exit(1);
    }
    const prev = JSON.parse(readFileSync(prevPath, 'utf8'));
    const rows = prev.rows || [];
    const m = path.basename(prevPath).match(/^results-(\d{4}-\d{2}-\d{2})\.json$/);
    if (m) mdStamp = m[1];
    outMd = prevPath.replace(/\.json$/, '.md');
    const startedAt = Date.now() - Math.round((prev.summary?.wallMinutes || 0) * 60000);
    const { md } = buildOutputs(rows, startedAt);
    writeFileSync(outMd, md);
    console.log(
      `Rebuilt ${outMd} from ${path.basename(prevPath)} (${rows.length} rows, ${rows.filter((r) => r.status === 'completed').length} completed).`
    );
    return;
  }
  const startedAt = Date.now();
  let rows = [];

  for (const [index, idea] of ideas.entries()) {
    console.log(`[${index + 1}/${ideas.length}] ${idea.id} — ${idea.topic}`);
    let result;
    if (SAMPLE_MODE) {
      result = sampleResult(idea);
    } else {
      try {
        result = await postRun(idea);
      } catch (error) {
        console.error(`  ✖ request failed: ${error.message}`);
        rows.push({ id: idea.id, category: idea.category, topic: idea.topic, status: 'error', error: error.message, autoScore3: 0, grounding: 'review', flaggedClaims: [] });
        continue;
      }
      if (result.status === 'rate-limited' || result.status === 'error') {
        console.error(`  ✖ stopped: ${result.error}`);
        rows.push({ id: idea.id, category: idea.category, topic: idea.topic, status: result.status, error: result.error, autoScore3: 0, grounding: 'review', flaggedClaims: [] });
        break;
      }
    }
    const row = scoreRun(idea, result);
    console.log(
      `  ${row.status} — ${row.latencySeconds ?? '?'}s, score ${row.autoScore3}/3, fit ${row.platformFit ?? '?'}, cost ${JSON.stringify(costOf(row))}`
    );
    rows.push(row);
    if (!SAMPLE_MODE && index < ideas.length - 1) await new Promise((r) => setTimeout(r, 5000));
  }

  // --only retry: merge the fresh rows into the existing results
  // file instead of overwriting it, so completed runs are kept.
  // Prefers today's file; on a later day it falls back to the most
  // recent results file, so a next-day retry still completes the set.
  if (ONLY_IDS && !SAMPLE_MODE) {
    const prevPath = existsSync(outJson) ? outJson : latestResultsFile();
    if (prevPath) {
      try {
        const prev = JSON.parse(readFileSync(prevPath, 'utf8'));
        const prevRows = prev.rows || [];
        const freshById = new Map(rows.map((r) => [r.id, r]));
        rows = allIdeas
          .map((idea) => freshById.get(idea.id) || prevRows.find((r) => r.id === idea.id) || null)
          .filter(Boolean);
        const known = new Set(rows.map((r) => r.id));
        for (const r of prevRows) if (!known.has(r.id)) rows.push(r);
        console.log(
          `Merged into today's results file — ${freshById.size} row(s) replaced, ${rows.length - freshById.size} earlier row(s) kept${prevPath !== outJson ? ` (from ${path.basename(prevPath)})` : ''}.`
        );
      } catch {
        // Previous results file unreadable — keep the fresh rows as-is.
      }
    }
    // No previous results file at all — keep the fresh rows as-is.
  }

  const { summary, md } = buildOutputs(rows, startedAt);
  writeFileSync(outJson, JSON.stringify({ summary, rows }, null, 2));
  writeFileSync(outMd, md);
  console.log(`\nDone: ${summary.completed}/${summary.ideasAttempted} completed.`);
  console.log(`Median latency: ${summary.medianLatencySeconds ?? '—'}s · Mean cost: ${summary.meanCostUsd != null ? '$' + summary.meanCostUsd.toFixed(4) : '—'} · Mean score: ${summary.meanAutoScore3 ?? '—'}/3`);
  console.log(`Wrote ${outJson} and ${outMd}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
