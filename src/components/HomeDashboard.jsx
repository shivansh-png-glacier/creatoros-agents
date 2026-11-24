import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';

// Signed-in home — "Focus composer" (option 6 of the 28 home layouts).
// Logged-out visitors see the marketing Landing page; signed-in users
// land here instead: a greeting, a big idea composer front and center,
// and their recent campaigns underneath.
const PLATFORMS = ['Instagram', 'YouTube', 'LinkedIn', 'TikTok', 'X'];
const RECENT_LIMIT = 6;

export default function HomeDashboard({ user, onCompose, onOpenInStudio, onOpenCampaigns, onOpenAgentStudio }) {
  const [topic, setTopic] = useState('');
  const [platform, setPlatform] = useState('Instagram');
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Recents load exactly like Campaigns.jsx does.
  useEffect(() => {
    if (!user || !supabase) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error: fetchError } = await supabase
        .from('campaigns')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (cancelled) return;
      if (fetchError) {
        setError(fetchError.message || 'Could not load your campaigns.');
      } else {
        setCampaigns(data || []);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  function handleSubmit(event) {
    event.preventDefault();
    const trimmed = topic.trim();
    if (!trimmed) return;
    onCompose(trimmed, platform);
  }

  const recents = campaigns.slice(0, RECENT_LIMIT);

  return (
    <div className="workspace home-dashboard">
      <div className="container">
        <div className="home-greet">
          <span className="eyebrow eyebrow-light">Your workspace</span>
          <h1>Welcome back.</h1>
          <p className="home-email">Signed in as {user.email}</p>
        </div>

        <section className="home-composer" aria-label="Start a new campaign">
          <form onSubmit={handleSubmit}>
            <label className="composer-label" htmlFor="home-topic">
              What&apos;s the big idea?
            </label>
            <textarea
              id="home-topic"
              className="composer-input"
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="e.g. A beginner's guide to meal prep for busy students"
              rows={3}
            />
            <div className="composer-row">
              <div className="platform-picks" role="group" aria-label="Platform">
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
              </div>
              <button
                className="btn btn-primary btn-lg"
                type="submit"
                disabled={!topic.trim()}
              >
                Generate campaign →
              </button>
            </div>
          </form>
        </section>

        <div className="sunset-arcs" aria-hidden="true" />

        <section className="agent-studio-banner" aria-label="Agent Studio">
          <div>
            <span className="eyebrow eyebrow-light">New · Multi-agent team</span>
            <h2>Meet your agent team.</h2>
            <p>
              Research → Writer → Designer → Scheduler, one agent at a time —
              you approve each step before the next one runs.
            </p>
          </div>
          <button className="btn btn-primary btn-lg" onClick={onOpenAgentStudio}>
            Open Agent Studio →
          </button>
        </section>

        <section className="home-recents">
          <div className="home-recents-head">
            <h2>Recent campaigns</h2>
            <button className="link-btn" onClick={onOpenCampaigns}>
              View all →
            </button>
          </div>

          {error && <p className="alert alert-error">{error}</p>}
          {loading && <p className="loading-note">Loading your campaigns…</p>}

          {!loading && !error && recents.length === 0 && (
            <div className="empty-state">
              <h2>No campaigns yet.</h2>
              <p>Your first idea is right above — type it in and hit Generate.</p>
            </div>
          )}

          {!loading && !error && recents.length > 0 && (
            <div className="campaign-grid">
              {recents.map((campaign, index) => (
                <button
                  key={campaign.id}
                  className="campaign-tile"
                  onClick={() => onOpenInStudio(campaign)}
                >
                  <div className={`tile-art tile-art-${index % 4}`}>
                    <span>{campaign.platform}</span>
                    <strong>{campaign.thumbnail || campaign.title}</strong>
                  </div>
                  <div className="tile-meta">
                    <h3>{campaign.title}</h3>
                    <p>{campaign.topic}</p>
                    <small>
                      {campaign.created_at
                        ? new Date(campaign.created_at).toLocaleDateString()
                        : ''}
                    </small>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
