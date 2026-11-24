import { useEffect, useState } from 'react';
import { generateCampaign } from '../lib/api.js';
import { supabase } from '../lib/supabase.js';
import { exportCampaignPdf } from '../lib/pdf.js';
import CampaignView from './CampaignView.jsx';
import ThumbnailEditor from './ThumbnailEditor.jsx';

const PLATFORMS = ['Instagram', 'YouTube', 'LinkedIn', 'TikTok', 'X'];
const GOALS = ['Awareness', 'Engagement', 'Leads', 'Sales'];
const TONES = ['Bold and useful', 'Friendly and warm', 'Professional', 'Playful', 'Minimal'];

// Guest limit: signed-out visitors get this many free generations, tracked
// in localStorage. Signed-in users are unlimited (the server's 30/hour
// per-IP rate limit still applies). Client-side only — clearing browser
// data resets the counter.
const GUEST_LIMIT = 2;
const GUEST_COUNT_KEY = 'creatoros_guest_generations';

function readGuestCount() {
  try {
    const value = Number(window.localStorage.getItem(GUEST_COUNT_KEY));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

export default function Studio({ user, supabaseConfigured, seed, onCampaignSaved, onRequireAuth }) {
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('');
  const [platform, setPlatform] = useState('Instagram');
  const [goal, setGoal] = useState('Awareness');
  const [tone, setTone] = useState('Bold and useful');
  const [campaign, setCampaign] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved | error
  const [editorOpen, setEditorOpen] = useState(false);
  const [thumbnailImage, setThumbnailImage] = useState(null);
  const [guestUsed, setGuestUsed] = useState(readGuestCount);

  const guestRemaining = user ? null : Math.max(0, GUEST_LIMIT - guestUsed);
  const guestLimitReached = !user && guestRemaining === 0;

  // When a saved campaign is opened in the studio, load it into the form.
  // A seed only restores a result when it carries generated content —
  // a seed from the home composer is just a topic/platform, so it
  // prefills the form and shows the empty state, never a broken result.
  useEffect(() => {
    if (!seed) return;
    setTopic(seed.topic || '');
    setAudience(seed.audience || '');
    setPlatform(seed.platform || 'Instagram');
    setGoal(seed.goal || 'Awareness');
    setTone(seed.tone || 'Bold and useful');
    const hasGeneratedContent =
      (Array.isArray(seed.hooks) && seed.hooks.length > 0) || Boolean(seed.caption);
    setCampaign(hasGeneratedContent ? seed : null);
    setSaveState('idle');
    setError('');
    setThumbnailImage(null);
  }, [seed]);

  async function handleGenerate(event) {
    event.preventDefault();
    if (guestLimitReached) return;
    setError('');
    setSaveState('idle');
    setBusy(true);
    try {
      const { campaign: result } = await generateCampaign({
        topic,
        audience,
        platform,
        goal,
        tone
      });
      setCampaign(result);
      setThumbnailImage(null);
      // Only a successful generation counts against the guest limit —
      // a failed request never costs a free generation.
      if (!user) {
        const nextUsed = guestUsed + 1;
        setGuestUsed(nextUsed);
        try {
          window.localStorage.setItem(GUEST_COUNT_KEY, String(nextUsed));
        } catch {
          // Storage unavailable — the limit just won't persist.
        }
      }
    } catch (err) {
      // The message already comes from the backend — show it as-is.
      setError(err.message || 'Generation failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSave() {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!campaign || !supabase) return;
    setSaveState('saving');
    try {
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
      onCampaignSaved();
    } catch (err) {
      console.error('Save failed:', err);
      setSaveState('error');
    }
  }

  return (
    <div className="workspace">
      <div className="container">
        <div className="workspace-head">
          <div>
            <span className="eyebrow eyebrow-light">01 · The input</span>
            <h1>What&apos;s the big idea?</h1>
          </div>
          {!user && (
            <p className="guest-note">
              {guestLimitReached ? (
                <>
                  You&apos;ve used your {GUEST_LIMIT} free generations — sign in
                  to keep creating and save your campaigns.
                  <button className="link-btn link-btn-light" onClick={onRequireAuth}>
                    Sign in →
                  </button>
                </>
              ) : (
                <>
                  You&apos;re creating as a guest —{' '}
                  <strong>
                    {guestRemaining} free generation{guestRemaining === 1 ? '' : 's'} left
                  </strong>
                  . Sign in for unlimited generations and saved campaigns.
                  <button className="link-btn link-btn-light" onClick={onRequireAuth}>
                    Sign in →
                  </button>
                </>
              )}
            </p>
          )}
        </div>

        <form className="studio-form" onSubmit={handleGenerate}>
          <label className="field-wide">
            Your idea
            <textarea
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="e.g. A beginner's guide to meal prep for busy students"
              rows={3}
              required
            />
          </label>
          <label>
            Audience
            <input
              type="text"
              value={audience}
              onChange={(event) => setAudience(event.target.value)}
              placeholder="e.g. busy students"
            />
          </label>
          <label>
            Platform
            <select value={platform} onChange={(event) => setPlatform(event.target.value)}>
              {PLATFORMS.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            Goal
            <select value={goal} onChange={(event) => setGoal(event.target.value)}>
              {GOALS.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            Tone
            <select value={tone} onChange={(event) => setTone(event.target.value)}>
              {TONES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <button
            className="btn btn-primary btn-lg generate-btn"
            type="submit"
            disabled={busy || guestLimitReached}
          >
            {busy
              ? 'Generating your campaign…'
              : guestLimitReached
                ? 'Free generations used up — sign in to continue'
                : 'Generate campaign →'}
          </button>
          {guestLimitReached && (
            <p className="guest-limit-note">
              You&apos;ve used your {GUEST_LIMIT} free generations as a guest.
              <button className="link-btn link-btn-light" onClick={onRequireAuth}>
                Sign in to keep creating →
              </button>
            </p>
          )}
        </form>

        {error && <p className="alert alert-error">{error}</p>}

        {campaign && (
          <div className="studio-result">
            <CampaignView campaign={campaign} />
            <div className="result-actions">
              <button
                className="btn btn-primary"
                onClick={handleSave}
                disabled={saveState === 'saving' || saveState === 'saved'}
              >
                {saveState === 'saved'
                  ? 'Saved ✓'
                  : saveState === 'saving'
                    ? 'Saving…'
                    : user
                      ? 'Save campaign'
                      : 'Sign in to save'}
              </button>
              {saveState === 'error' && (
                <span className="save-error">Couldn&apos;t save — please try again.</span>
              )}
              <button className="btn btn-ghost btn-ghost-light" onClick={() => setEditorOpen(true)}>
                Thumbnail editor
              </button>
              <button
                className="btn btn-ghost btn-ghost-light"
                onClick={async () => {
                  try {
                    await exportCampaignPdf(campaign, { thumbnailImage });
                  } catch {
                    setError('Could not create the PDF. Please try again.');
                  }
                }}
              >
                Export PDF brief ↓
              </button>
            </div>
            {!supabaseConfigured && user === null && (
              <p className="hint">
                Saving is unavailable until Supabase is configured — see the README setup steps.
              </p>
            )}
          </div>
        )}

        {!campaign && !busy && (
          <p className="studio-empty">
            Your campaign will appear here — hooks, caption, content angles, CTA, and a
            thumbnail headline, shaped around your idea.
          </p>
        )}
      </div>

      {editorOpen && campaign && (
        <ThumbnailEditor
          campaign={campaign}
          initialImage={thumbnailImage}
          onImageChange={setThumbnailImage}
          onClose={() => setEditorOpen(false)}
        />
      )}
    </div>
  );
}
