import { useEffect, useState } from 'react';
import {
  startGuidedRun,
  approveGuidedStep,
  editGuidedStep,
  retryGuidedStep,
  getAgentRun
} from '../lib/api.js';
import { supabase } from '../lib/supabase.js';
import CampaignView from './CampaignView.jsx';

// Agent Studio (M2) — the guided approval flow, "Focus" layout
// (the user's pick, option 3 of the 4 previews): one agent card at
// a time, Approve / Edit / Retry under it, progress dots above.
// The human approves each step before the next agent runs; a retry
// re-runs only that one agent; an edit feeds the edited version to
// the next agent.

const PLATFORMS = ['Instagram Reels', 'Instagram', 'YouTube', 'LinkedIn', 'TikTok', 'X'];
const GOALS = ['Awareness', 'Engagement', 'Leads', 'Sales'];
const TONES = ['Bold and useful', 'Friendly and warm', 'Professional', 'Playful', 'Minimal'];
const GUIDED_RUN_KEY = 'creatoros_guided_run_id';

const AGENT_ORDER = ['research', 'writer', 'designer', 'scheduler'];
const AGENT_META = {
  research: {
    label: 'Research',
    icon: '🔍',
    tagline: 'Finds the angles that will land with your audience.'
  },
  writer: {
    label: 'Writer',
    icon: '✍️',
    tagline: 'Writes the campaign for the chosen angle.'
  },
  designer: {
    label: 'Designer',
    icon: '🎨',
    tagline: 'Decides the thumbnail text and layout direction.'
  },
  scheduler: {
    label: 'Scheduler',
    icon: '📅',
    tagline: 'Reviews the campaign and proposes a posting order.'
  }
};

function formatCost(value) {
  if (!value) return '$0';
  return `$${Number(value).toFixed(3)}`;
}

function formatSeconds(value) {
  return `${Number(value || 0).toFixed(1)}s`;
}

// Read / write a nested value by dot path ("hooks.0", "checklist.notes").
function getFieldValue(object, path) {
  return path.split('.').reduce(
    (current, key) => (current == null ? undefined : current[key]),
    object
  );
}

function setFieldValue(object, path, value) {
  const keys = path.split('.');
  const copy = Array.isArray(object) ? [...object] : { ...object };
  let target = copy;
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    const next = target[key];
    target[key] = Array.isArray(next) ? [...next] : { ...(next || {}) };
    target = target[key];
  }
  target[keys[keys.length - 1]] = value;
  return copy;
}

// One-line summary of a finished step, for the "Already approved" line.
function stepSummary(step) {
  const output = step.output || {};
  switch (step.agent) {
    case 'research':
      return `Research (${output.angles?.[0] || 'angles ready'})`;
    case 'writer':
      return `Writer (“${output.title || 'campaign written'}”)`;
    case 'designer':
      return `Designer (“${output.thumbnailText || 'thumbnail ready'}”)`;
    case 'scheduler':
      return 'Scheduler (checklist done)';
    default:
      return step.agent;
  }
}

function ProgressDots({ run }) {
  return (
    <div className="agent-progress" aria-label="Progress through the agent team">
      <div className="agent-progress-dots">
        {AGENT_ORDER.map((agentName, index) => {
          const step = run.steps[index];
          const done = step.status === 'approved' || step.status === 'edited';
          const current = index + 1 === run.currentStepOrder && run.status !== 'completed';
          return (
            <span
              key={agentName}
              className={
                done
                  ? 'agent-dot agent-dot-done'
                  : current
                    ? 'agent-dot agent-dot-current'
                    : 'agent-dot'
              }
              title={`${AGENT_META[agentName].label}${done ? ' — done' : ''}`}
            />
          );
        })}
      </div>
      <div className="agent-progress-labels">
        {AGENT_ORDER.map((agentName, index) => {
          const step = run.steps[index];
          const done = step.status === 'approved' || step.status === 'edited';
          const current = index + 1 === run.currentStepOrder && run.status !== 'completed';
          return (
            <span
              key={agentName}
              className={
                done
                  ? 'agent-progress-label agent-progress-label-done'
                  : current
                    ? 'agent-progress-label agent-progress-label-current'
                    : 'agent-progress-label'
              }
            >
              {done ? '✓ ' : ''}
              {AGENT_META[agentName].label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function TotalsStrip({ run }) {
  return (
    <div className="agent-totals">
      <span>
        <strong>{formatSeconds(run.totalLatencySeconds)}</strong> total time
      </span>
      <span>
        <strong>{run.totalPromptTokens + run.totalCompletionTokens}</strong> tokens
      </span>
      <span>
        <strong>{formatCost(run.totalCostEstimateUsd)}</strong> estimated cost
      </span>
    </div>
  );
}

// ------------------------------------------------------------------
// M4 (local-only demo) — "See a finished run".
//
// The M1 first real run's id was never recorded anywhere in the
// workspace, so the demo loads the eval run of the same idea instead:
// eval-01, "morning routine for students", completed Nov 25, 2026
// (42.93s, 2,737 prompt / 8,256 completion tokens, $0.0385, 3/3,
// fit 5). Same topic, same shape, already saved in Supabase.
// Loading it costs nothing and starts no new run.
const DEMO_RUN_ID = '0b8e471c-b792-4e02-b4fd-8b89a6d67ed9';

function toNumber(value, fallback = 0) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Convert a saved Supabase run row (+ steps, in step order) into the
// shape the completed Agent Studio view already renders. Saved M1
// runs have no approval state, so their steps are shown as done.
// The campaign is assembled from the step outputs exactly like the
// server's buildCampaign() — no new LLM call happens anywhere here.
function normalizeSavedRun(saved) {
  if (!saved || typeof saved !== 'object') {
    throw new Error('The saved run came back empty.');
  }
  if (saved.status !== 'completed') {
    throw new Error('That saved run is not finished yet, so it cannot be shown as a demo.');
  }
  const steps = [...(saved.steps || [])]
    .sort((a, b) => (a.step_order || 0) - (b.step_order || 0))
    .map((step) => ({
      stepOrder: step.step_order,
      agent: step.agent,
      output: step.output || null,
      status: 'approved',
      latencySeconds: toNumber(step.latency_seconds),
      promptTokens: toNumber(step.prompt_tokens),
      completionTokens: toNumber(step.completion_tokens),
      costEstimateUsd: toNumber(step.cost_estimate_usd)
    }));
  const byAgent = {};
  for (const step of steps) byAgent[step.agent] = step.output;
  if (steps.length !== 4 || !byAgent.writer?.title) {
    throw new Error('That saved run is missing a finished campaign — its steps are incomplete.');
  }
  const writer = byAgent.writer;
  const campaign = {
    title: writer.title,
    topic: saved.topic,
    platform: saved.platform,
    audience: saved.audience || '',
    goal: saved.goal || '',
    tone: saved.tone || '',
    hooks: writer.hooks || [],
    caption: writer.caption || '',
    cta: writer.cta || '',
    ideas: writer.ideas || [],
    thumbnail: writer.thumbnail || '',
    design: byAgent.designer || null,
    schedule: byAgent.scheduler || null
  };
  const stepLatency = steps.reduce((sum, step) => sum + step.latencySeconds, 0);
  const stepPrompt = steps.reduce((sum, step) => sum + step.promptTokens, 0);
  const stepCompletion = steps.reduce((sum, step) => sum + step.completionTokens, 0);
  const stepCost = steps.reduce((sum, step) => sum + step.costEstimateUsd, 0);
  return {
    runId: saved.id,
    status: 'completed',
    topic: saved.topic,
    platform: saved.platform,
    currentStepOrder: AGENT_ORDER.length + 1,
    steps,
    totalLatencySeconds: toNumber(saved.total_latency_seconds, stepLatency),
    totalPromptTokens: toNumber(saved.total_prompt_tokens, stepPrompt),
    totalCompletionTokens: toNumber(saved.total_completion_tokens, stepCompletion),
    totalCostEstimateUsd: toNumber(saved.total_cost_estimate_usd, stepCost),
    campaign,
    demo: true
  };
}

// ------------------------------------------------------------------
// Per-agent output display (read mode)
// ------------------------------------------------------------------

function ResearchOutput({ output, chosenAngle, onChooseAngle }) {
  const angles = output.angles || [];
  // The Writer uses the first angle — the chosen one is shown first.
  const ordered =
    chosenAngle == null
      ? angles.map((angle, index) => ({ angle, index }))
      : [
          { angle: angles[chosenAngle], index: chosenAngle },
          ...angles
            .map((angle, index) => ({ angle, index }))
            .filter((entry) => entry.index !== chosenAngle)
        ];
  return (
    <div className="agent-output">
      <h4>3 angles — pick the one the Writer should use</h4>
      <ol className="agent-angle-list">
        {ordered.map(({ angle, index }, position) => (
          <li key={index}>
            <button
              type="button"
              className={
                position === 0
                  ? 'agent-angle agent-angle-chosen'
                  : 'agent-angle'
              }
              onClick={() => onChooseAngle(index)}
              title="Use this angle"
            >
              <span>{angle}</span>
              {position === 0 && <span className="agent-angle-badge">Chosen ✓</span>}
            </button>
          </li>
        ))}
      </ol>
      <h4>Audience notes</h4>
      <p className="result-text">{output.audienceNotes}</p>
      <h4>Reference hooks</h4>
      <ul className="idea-list">
        {(output.referenceHooks || []).map((hook, index) => (
          <li key={index}>{hook}</li>
        ))}
      </ul>
    </div>
  );
}

function WriterOutput({ output }) {
  return (
    <div className="agent-output">
      <h3 className="agent-writer-title">{output.title}</h3>
      <h4>Hooks</h4>
      <ol className="hook-list">
        {(output.hooks || []).map((hook, index) => (
          <li key={index}>{hook}</li>
        ))}
      </ol>
      <h4>Caption</h4>
      <p className="result-text">{output.caption}</p>
      <h4>Call to action</h4>
      <p className="result-text result-cta">{output.cta}</p>
      <h4>Follow-up ideas</h4>
      <ul className="idea-list">
        {(output.ideas || []).map((idea, index) => (
          <li key={index}>{idea}</li>
        ))}
      </ul>
      <h4>Thumbnail headline</h4>
      <p className="result-thumbnail-text">{output.thumbnail}</p>
    </div>
  );
}

function DesignerOutput({ output }) {
  return (
    <div className="agent-output">
      <p className="result-thumbnail-text">{output.thumbnailText}</p>
      <dl className="agent-facts">
        <div>
          <dt>Layout</dt>
          <dd>{output.layoutDirection}</dd>
        </div>
        <div>
          <dt>Colour mood</dt>
          <dd>{output.colorMood}</dd>
        </div>
        <div>
          <dt>Focal subject</dt>
          <dd>{output.focalSubject}</dd>
        </div>
      </dl>
    </div>
  );
}

function SchedulerOutput({ output }) {
  const checklist = output.checklist || {};
  return (
    <div className="agent-output">
      <h4>Review checklist</h4>
      <dl className="agent-facts">
        <div>
          <dt>Hook present</dt>
          <dd>{checklist.hookPresent ? 'Yes ✓' : 'No ✗'}</dd>
        </div>
        <div>
          <dt>CTA present</dt>
          <dd>{checklist.ctaPresent ? 'Yes ✓' : 'No ✗'}</dd>
        </div>
        <div>
          <dt>Platform fit</dt>
          <dd>{checklist.platformFit} / 5</dd>
        </div>
        <div>
          <dt>Notes</dt>
          <dd>{checklist.notes}</dd>
        </div>
      </dl>
      <h4>Posting order</h4>
      <ol className="hook-list">
        {(output.postingOrder || []).map((entry, index) => (
          <li key={index}>{entry}</li>
        ))}
      </ol>
      <h4>Summary</h4>
      <p className="result-text">{output.summary}</p>
    </div>
  );
}

function StepOutput({ step, chosenAngle, onChooseAngle }) {
  const output = step.output || {};
  switch (step.agent) {
    case 'research':
      return (
        <ResearchOutput
          output={output}
          chosenAngle={chosenAngle}
          onChooseAngle={onChooseAngle}
        />
      );
    case 'writer':
      return <WriterOutput output={output} />;
    case 'designer':
      return <DesignerOutput output={output} />;
    case 'scheduler':
      return <SchedulerOutput output={output} />;
    default:
      return <p className="result-text">{JSON.stringify(output)}</p>;
  }
}

// ------------------------------------------------------------------
// Per-agent edit form — plain text fields, not a JSON editor.
// ------------------------------------------------------------------

function EditFields({ agent, draft, onChange }) {
  const textField = (path, label, textarea = false) => (
    <label key={path} className={textarea ? 'field-wide' : ''}>
      {label}
      {textarea ? (
        <textarea
          value={getFieldValue(draft, path) ?? ''}
          onChange={(event) => onChange(path, event.target.value)}
          rows={4}
        />
      ) : (
        <input
          type="text"
          value={getFieldValue(draft, path) ?? ''}
          onChange={(event) => onChange(path, event.target.value)}
        />
      )}
    </label>
  );

  const listFields = (path, label) =>
    (getFieldValue(draft, path) || []).map((_, index) =>
      textField(`${path}.${index}`, `${label} ${index + 1}`)
    );

  switch (agent) {
    case 'research':
      return (
        <>
          {textField('angles.0', 'Angle 1 — chosen (the Writer uses this one)')}
          {textField('angles.1', 'Angle 2')}
          {textField('angles.2', 'Angle 3')}
          {textField('audienceNotes', 'Audience notes', true)}
          {listFields('referenceHooks', 'Reference hook')}
        </>
      );
    case 'writer':
      return (
        <>
          {textField('title', 'Title')}
          {listFields('hooks', 'Hook')}
          {textField('caption', 'Caption', true)}
          {textField('cta', 'Call to action')}
          {listFields('ideas', 'Follow-up idea')}
          {textField('thumbnail', 'Thumbnail headline (at most 8 words)')}
        </>
      );
    case 'designer':
      return (
        <>
          {textField('thumbnailText', 'Thumbnail text (at most 8 words)')}
          {textField('layoutDirection', 'Layout direction', true)}
          {textField('colorMood', 'Colour mood')}
          {textField('focalSubject', 'Focal subject')}
        </>
      );
    case 'scheduler':
      return (
        <>
          <label className="check-label">
            <input
              type="checkbox"
              checked={Boolean(getFieldValue(draft, 'checklist.hookPresent'))}
              onChange={(event) => onChange('checklist.hookPresent', event.target.checked)}
            />
            Hook present
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={Boolean(getFieldValue(draft, 'checklist.ctaPresent'))}
              onChange={(event) => onChange('checklist.ctaPresent', event.target.checked)}
            />
            CTA present
          </label>
          <label>
            Platform fit (1–5)
            <input
              type="number"
              min={1}
              max={5}
              step={1}
              value={getFieldValue(draft, 'checklist.platformFit') ?? 3}
              onChange={(event) => {
                const value = Number(event.target.value);
                onChange(
                  'checklist.platformFit',
                  Number.isFinite(value) ? Math.min(5, Math.max(1, Math.round(value))) : 3
                );
              }}
            />
          </label>
          {textField('checklist.notes', 'Review notes', true)}
          {listFields('postingOrder', 'Posting step')}
          {textField('summary', 'Summary', true)}
        </>
      );
    default:
      return null;
  }
}

// ------------------------------------------------------------------
// The view
// ------------------------------------------------------------------

export default function AgentStudio({ user, onRequireAuth }) {
  const [run, setRun] = useState(null);
  const [resuming, setResuming] = useState(true);
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('');
  const [platform, setPlatform] = useState('Instagram Reels');
  const [goal, setGoal] = useState('Awareness');
  const [tone, setTone] = useState('Bold and useful');
  const [busy, setBusy] = useState(false);
  const [busyNote, setBusyNote] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [chosenAngle, setChosenAngle] = useState(null);
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved | error
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState('');

  // Resume: the active run id is stored locally, so leaving the page
  // (or refreshing) mid-run picks the same run back up. A run the
  // server no longer knows (restarted, expired) just shows the
  // start form again.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let storedId = null;
      try {
        storedId = window.localStorage.getItem(GUIDED_RUN_KEY);
      } catch {
        storedId = null;
      }
      if (!storedId) {
        setResuming(false);
        return;
      }
      try {
        const { run: saved } = await getAgentRun(storedId);
        // Guided runs carry runId; a plain DB row (full run) does not
        // and cannot be resumed in the guided UI.
        if (!cancelled && saved && saved.runId) {
          setRun(saved);
        } else if (!cancelled) {
          try {
            window.localStorage.removeItem(GUIDED_RUN_KEY);
          } catch {
            // Storage unavailable — nothing to clean up.
          }
        }
      } catch {
        if (!cancelled) {
          try {
            window.localStorage.removeItem(GUIDED_RUN_KEY);
          } catch {
            // Storage unavailable — nothing to clean up.
          }
        }
      } finally {
        if (!cancelled) setResuming(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // A new step (or a new run) resets the per-step UI state.
  useEffect(() => {
    setChosenAngle(null);
    setEditing(false);
    setDraft(null);
  }, [run?.runId, run?.currentStepOrder]);

  function storeRunId(runId) {
    try {
      window.localStorage.setItem(GUIDED_RUN_KEY, runId);
    } catch {
      // Storage unavailable — resume just won't work.
    }
  }

  function clearStoredRunId() {
    try {
      window.localStorage.removeItem(GUIDED_RUN_KEY);
    } catch {
      // Storage unavailable — nothing to clean up.
    }
  }

  function currentStep() {
    if (!run) return null;
    return run.steps[run.currentStepOrder - 1] || null;
  }

  // The output as currently shown — with the chosen angle moved to
  // the top for Research, so the Writer receives the user's pick.
  function displayOutput() {
    const step = currentStep();
    if (!step || !step.output) return null;
    if (step.agent !== 'research' || chosenAngle == null) return step.output;
    const angles = [...(step.output.angles || [])];
    const [chosen] = angles.splice(chosenAngle, 1);
    return { ...step.output, angles: [chosen, ...angles] };
  }

  async function handleStart(event) {
    event.preventDefault();
    if (!topic.trim()) return;
    setError('');
    setBusy(true);
    setBusyNote('Research is finding angles…');
    try {
      const created = await startGuidedRun({
        topic: topic.trim(),
        audience: audience.trim(),
        platform,
        goal,
        tone
      });
      setRun(created);
      storeRunId(created.runId);
    } catch (err) {
      setError(err.message || 'Could not start the run. Please try again.');
    } finally {
      setBusy(false);
      setBusyNote('');
    }
  }

  function nextAgentLabel() {
    if (!run) return '';
    if (run.currentStepOrder >= AGENT_ORDER.length) return '';
    return AGENT_META[AGENT_ORDER[run.currentStepOrder]].label;
  }

  async function handleApprove() {
    if (!run) return;
    setError('');
    setBusy(true);
    const next = nextAgentLabel();
    setBusyNote(
      next ? `${next} is working…` : 'Assembling your finished campaign…'
    );
    try {
      // A chosen angle is a reordered output — save it as an edit so
      // the Writer receives the user's pick, not the original order.
      const updated =
        currentStep()?.agent === 'research' && chosenAngle != null
          ? await editGuidedStep(run.runId, displayOutput())
          : await approveGuidedStep(run.runId);
      setRun(updated);
    } catch (err) {
      setError(err.message || 'Approval failed. Please try again.');
    } finally {
      setBusy(false);
      setBusyNote('');
    }
  }

  function handleEditOpen() {
    setDraft(displayOutput());
    setEditing(true);
    setError('');
  }

  function handleEditCancel() {
    setEditing(false);
    setDraft(null);
    setError('');
  }

  function handleDraftChange(path, value) {
    setDraft((current) => setFieldValue(current, path, value));
  }

  async function handleEditSave() {
    if (!run || !draft) return;
    setError('');
    setBusy(true);
    const next = nextAgentLabel();
    setBusyNote(
      next ? `Saved — ${next} is working…` : 'Saved — assembling your finished campaign…'
    );
    try {
      const updated = await editGuidedStep(run.runId, draft);
      setRun(updated);
      setEditing(false);
      setDraft(null);
    } catch (err) {
      // A broken edit is rejected by the server with a clear message —
      // keep the form open so it can be fixed in place.
      setError(err.message || 'That edit could not be saved. Please try again.');
    } finally {
      setBusy(false);
      setBusyNote('');
    }
  }

  async function handleRetry() {
    if (!run) return;
    setError('');
    setBusy(true);
    const step = currentStep();
    setBusyNote(
      step ? `${AGENT_META[step.agent].label} is trying again…` : 'Retrying…'
    );
    try {
      const updated = await retryGuidedStep(run.runId);
      setRun(updated);
      // Retry keeps the same step, so the step-change effect above
      // does not fire — reset the per-step UI state explicitly, or
      // the old chosen angle would point at a different angle in
      // the fresh output.
      setChosenAngle(null);
      setEditing(false);
      setDraft(null);
    } catch (err) {
      setError(err.message || 'Retry failed. Please try again.');
    } finally {
      setBusy(false);
      setBusyNote('');
    }
  }

  function handleNewRun() {
    setRun(null);
    setTopic('');
    setAudience('');
    setError('');
    setDemoError('');
    setDemoLoading(false);
    setSaveState('idle');
    clearStoredRunId();
    window.scrollTo(0, 0);
  }

  // M4 demo loader — fetch the saved eval-01 run and show it in the
  // completed view. No new run is started and nothing is generated,
  // so this costs $0. The demo run is deliberately NOT stored as the
  // resumable guided run: it cannot be resumed as a guided flow.
  async function handleLoadDemo() {
    setDemoError('');
    setDemoLoading(true);
    try {
      const { run: saved } = await getAgentRun(DEMO_RUN_ID);
      setRun(normalizeSavedRun(saved));
      window.scrollTo(0, 0);
    } catch (err) {
      const message = err?.message || '';
      // The API throws a plain TypeError when the server is not up
      // at all — say so plainly, with the one fix.
      if (/failed to fetch|networkerror|load failed/i.test(message)) {
        setDemoError(
          'Could not reach the CreatorOS API — is the server running? ' +
            'Start it with npm run dev, wait for the [CreatorOS] API running ' +
            'line, then try again.'
        );
      } else {
        setDemoError(message || 'Could not load the saved run. Please try again.');
      }
    } finally {
      setDemoLoading(false);
    }
  }

  async function handleSaveCampaign() {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!run?.campaign || !supabase) return;
    setSaveState('saving');
    try {
      const campaign = run.campaign;
      const { error: insertError } = await supabase.from('campaigns').insert({
        user_id: user.id,
        title: campaign.title,
        topic: campaign.topic,
        platform: campaign.platform,
        audience: campaign.audience,
        goal: campaign.goal,
        hooks: campaign.hooks,
        caption: campaign.caption,
        cta: campaign.cta,
        ideas: campaign.ideas,
        thumbnail: campaign.thumbnail
      });
      if (insertError) throw insertError;
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }

  const step = currentStep();
  // Render the ORIGINAL output here — ResearchOutput reorders the angles
  // by chosenAngle itself. Passing displayOutput() (already reordered)
  // would reorder twice and put the WRONG angle on top.
  const output = step?.output || null;
  const isPaused = run?.status === 'paused';
  const isCompleted = run?.status === 'completed';
  const approvedSteps = run
    ? run.steps.filter((s) => s.status === 'approved' || s.status === 'edited')
    : [];
  const nextStep =
    run && run.currentStepOrder < AGENT_ORDER.length
      ? AGENT_ORDER[run.currentStepOrder]
      : null;

  return (
    <div className="workspace agent-studio">
      <div className="container">
        <div className="workspace-head">
          <div>
            <span className="eyebrow eyebrow-light">Agent Studio</span>
            <h1>Your content team, one agent at a time.</h1>
            <p className="campaign-topic">
              Research → Writer → Designer → Scheduler. You approve each step
              before the next agent runs — retry only the agent you want to
              redo.
            </p>
          </div>
        </div>

        {resuming && <p className="loading-note">Picking up your last run…</p>}

        {!resuming && !run && (
          <>
            <form className="studio-form" onSubmit={handleStart}>
              <label className="field-wide">
                What&apos;s the big idea?
                <textarea
                  value={topic}
                  onChange={(event) => setTopic(event.target.value)}
                  placeholder="e.g. morning routine for students"
                  rows={3}
                />
              </label>
              <label className="field-wide">
                Platform
                <span className="platform-picks" role="group" aria-label="Platform">
                  {PLATFORMS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={
                        platform === value
                          ? 'platform-pick platform-pick-active'
                          : 'platform-pick'
                      }
                      onClick={() => setPlatform(value)}
                      aria-pressed={platform === value}
                    >
                      {value}
                    </button>
                  ))}
                </span>
              </label>
              <label>
                Audience
                <input
                  type="text"
                  value={audience}
                  onChange={(event) => setAudience(event.target.value)}
                  placeholder="young Hindi-speaking Instagram users in India"
                />
              </label>
              <label>
                Goal
                <select value={goal} onChange={(event) => setGoal(event.target.value)}>
                  {GOALS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Tone
                <select value={tone} onChange={(event) => setTone(event.target.value)}>
                  {TONES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="btn btn-primary btn-lg generate-btn"
                type="submit"
                disabled={busy || !topic.trim()}
              >
                {busy ? 'Starting the team…' : 'Start the agent team →'}
              </button>
              <p className="hint">
                Four agents run in order, one at a time — each one waits for your
                approval before the next starts.
              </p>
              {error && <p className="alert alert-error field-wide">{error}</p>}
            </form>

            <section className="agent-demo" aria-label="See a finished run">
              <h3>Not sure where to start?</h3>
              <p className="hint">
                See a finished run first — the saved “morning routine for
                students” campaign from the eval set. It loads from Supabase:
                no new run, no waiting, no cost.
              </p>
              <button
                className="btn btn-ghost btn-lg"
                type="button"
                onClick={handleLoadDemo}
                disabled={demoLoading || busy}
              >
                {demoLoading ? 'Loading the saved run…' : 'See a finished run →'}
              </button>
              {demoError && <p className="alert alert-error">{demoError}</p>}
            </section>
          </>
        )}

        {!resuming && run && !isCompleted && (
          <>
            <ProgressDots run={run} />
            <TotalsStrip run={run} />

            {busy && (
              <p className="loading-note">
                {busyNote || 'An agent is working…'}
              </p>
            )}

            {step && (
              <section className="agent-card" aria-label={`Step ${step.stepOrder} — ${AGENT_META[step.agent].label}`}>
                <div className="agent-card-head">
                  <h2>
                    Step {step.stepOrder} of 4 · {AGENT_META[step.agent].icon}{' '}
                    {AGENT_META[step.agent].label}
                    {isPaused ? (
                      <span className="agent-chip agent-chip-paused">● Paused</span>
                    ) : (
                      <span className="agent-chip">● Your call</span>
                    )}
                  </h2>
                  <p className="agent-card-sub">
                    {step.status === 'failed'
                      ? 'This step failed — retry it to continue.'
                      : `${formatSeconds(step.latencySeconds)} · ${
                          step.stepOrder === 1
                            ? 'based on your idea'
                            : `based on the ${run.steps[step.stepOrder - 2].status === 'edited' ? 'edited' : 'approved'} ${
                                AGENT_META[AGENT_ORDER[step.stepOrder - 2]].label
                              } output`
                        }${step.retryCount > 0 ? ` · retry #${step.retryCount}` : ''}${
                          step.edited ? ' · edited by you' : ''
                        }`}
                  </p>
                  <p className="agent-card-tagline">{AGENT_META[step.agent].tagline}</p>
                </div>

                {isPaused && step.error && (
                  <p className="alert alert-error">{step.error}</p>
                )}

                {!editing && output && (
                  <StepOutput
                    step={{ ...step, output }}
                    chosenAngle={step.agent === 'research' ? chosenAngle : null}
                    onChooseAngle={(index) =>
                      setChosenAngle(index === chosenAngle ? null : index)
                    }
                  />
                )}

                {editing && draft && (
                  <div className="agent-edit">
                    <h4>Edit {AGENT_META[step.agent].label}&apos;s output</h4>
                    <p className="hint">
                      Save to continue — the next agent receives your edited
                      version, not the original.
                    </p>
                    <div className="studio-form agent-edit-form">
                      <EditFields
                        agent={step.agent}
                        draft={draft}
                        onChange={handleDraftChange}
                      />
                    </div>
                    <div className="agent-actions">
                      <button
                        className="btn btn-primary"
                        type="button"
                        onClick={handleEditSave}
                        disabled={busy}
                      >
                        Save &amp; continue →
                      </button>
                      <button
                        className="btn btn-ghost"
                        type="button"
                        onClick={handleEditCancel}
                        disabled={busy}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {!editing && (
                  <div className="agent-actions">
                    {isPaused ? (
                      <button
                        className="btn btn-primary"
                        type="button"
                        onClick={handleRetry}
                        disabled={busy}
                      >
                        ↻ Retry {AGENT_META[step.agent].label} only
                      </button>
                    ) : (
                      <>
                        <button
                          className="btn btn-primary"
                          type="button"
                          onClick={handleApprove}
                          disabled={busy}
                        >
                          {run.currentStepOrder >= AGENT_ORDER.length
                            ? 'Approve & finish ✓'
                            : 'Approve & continue →'}
                        </button>
                        <button
                          className="btn btn-ghost"
                          type="button"
                          onClick={handleEditOpen}
                          disabled={busy}
                        >
                          Edit text
                        </button>
                        <button
                          className="btn btn-ghost"
                          type="button"
                          onClick={handleRetry}
                          disabled={busy}
                        >
                          ↻ Retry {AGENT_META[step.agent].label} only
                        </button>
                      </>
                    )}
                  </div>
                )}

                {approvedSteps.length > 0 && (
                  <p className="agent-recap">
                    Already approved: {approvedSteps.map(stepSummary).join(' · ')}.
                    {nextStep && ` Next: ${AGENT_META[nextStep].label}.`}
                  </p>
                )}
              </section>
            )}

            {error && <p className="alert alert-error">{error}</p>}

            <p className="agent-discard">
              <button className="link-btn" type="button" onClick={handleNewRun} disabled={busy}>
                Discard this run and start over
              </button>
            </p>
          </>
        )}

        {!resuming && run && isCompleted && (
          <>
            <ProgressDots run={run} />
            <TotalsStrip run={run} />

            <div className="agent-complete-head">
              <span className="eyebrow eyebrow-light">✓ All four agents approved</span>
              <h2>Your campaign is ready.</h2>
              <p className="campaign-topic">“{run.topic}” · {run.platform}</p>
            </div>

            {run.demo && (
              <p className="agent-demo-note">
                Saved demo run — loaded from the eval set. No new run was
                started and nothing was charged.
              </p>
            )}

            <CampaignView campaign={run.campaign} />

            {run.campaign?.design && (
              <section className="result-block agent-design-block">
                <div className="result-block-head">
                  <span className="result-num">06</span>
                  <h3>Thumbnail direction</h3>
                </div>
                <p className="result-thumbnail-text">{run.campaign.design.thumbnailText}</p>
                <dl className="agent-facts">
                  <div>
                    <dt>Layout</dt>
                    <dd>{run.campaign.design.layoutDirection}</dd>
                  </div>
                  <div>
                    <dt>Colour mood</dt>
                    <dd>{run.campaign.design.colorMood}</dd>
                  </div>
                  <div>
                    <dt>Focal subject</dt>
                    <dd>{run.campaign.design.focalSubject}</dd>
                  </div>
                </dl>
              </section>
            )}

            {run.campaign?.schedule && (
              <section className="result-block agent-schedule-block">
                <div className="result-block-head">
                  <span className="result-num">07</span>
                  <h3>Review &amp; posting order</h3>
                </div>
                <SchedulerOutput output={run.campaign.schedule} />
              </section>
            )}

            <div className="result-actions">
              <button
                className="btn btn-primary"
                type="button"
                onClick={handleSaveCampaign}
                disabled={saveState === 'saving' || saveState === 'saved'}
              >
                {saveState === 'saved'
                  ? 'Saved to My campaigns ✓'
                  : saveState === 'saving'
                    ? 'Saving…'
                    : user
                      ? 'Save to My campaigns'
                      : 'Sign in to save this campaign'}
              </button>
              {saveState === 'error' && (
                <span className="save-error">Could not save — please try again.</span>
              )}
              <button className="btn btn-ghost" type="button" onClick={handleNewRun}>
                Start a new run →
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
