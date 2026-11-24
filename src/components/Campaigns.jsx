import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { exportCampaignPdf } from '../lib/pdf.js';
import CampaignView from './CampaignView.jsx';
import ThumbnailEditor from './ThumbnailEditor.jsx';

export default function Campaigns({ user, supabaseConfigured, onOpenInStudio, onCampaignDeleted, onRequireAuth }) {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState(null);
  const [editorCampaign, setEditorCampaign] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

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

  async function handleDelete(campaign) {
    if (!supabase || deleteBusy) return;
    if (!window.confirm(`Delete “${campaign.title}”? This can't be undone.`)) return;
    setDeleteBusy(true);
    const { error: deleteError } = await supabase
      .from('campaigns')
      .delete()
      .eq('id', campaign.id);
    setDeleteBusy(false);
    if (deleteError) {
      setError(deleteError.message || 'Could not delete that campaign.');
      return;
    }
    setCampaigns((current) => current.filter((item) => item.id !== campaign.id));
    setActiveId(null);
    onCampaignDeleted();
  }

  const active = campaigns.find((item) => item.id === activeId) || null;

  return (
    <div className="workspace">
      <div className="container">
        <div className="workspace-head">
          <div>
            <span className="eyebrow eyebrow-light">02 · Your work</span>
            <h1>My campaigns</h1>
          </div>
          {active && (
            <button className="btn btn-ghost btn-ghost-light" onClick={() => setActiveId(null)}>
              ← All campaigns
            </button>
          )}
        </div>

        {!supabaseConfigured && (
          <p className="alert alert-info">
            Saving isn&apos;t set up yet — add your Supabase details to the frontend
            environment (see the README) to store campaigns.
          </p>
        )}

        {supabaseConfigured && !user && (
          <div className="empty-state">
            <h2>Sign in to see your campaigns.</h2>
            <p>Your saved work lives in your account — sign in to open it.</p>
            <button className="btn btn-primary" onClick={onRequireAuth}>Sign in</button>
          </div>
        )}

        {error && <p className="alert alert-error">{error}</p>}

        {user && loading && <p className="loading-note">Loading your campaigns…</p>}

        {user && !loading && !active && campaigns.length === 0 && !error && (
          <div className="empty-state">
            <h2>No campaigns yet.</h2>
            <p>Generate your first campaign in the studio, then save it here.</p>
          </div>
        )}

        {user && !loading && !active && campaigns.length > 0 && (
          <div className="campaign-grid">
            {campaigns.map((campaign, index) => (
              <button
                key={campaign.id}
                className="campaign-tile"
                onClick={() => setActiveId(campaign.id)}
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

        {user && active && (
          <div className="campaign-detail">
            <CampaignView campaign={active} />
            <div className="result-actions">
              <button className="btn btn-primary" onClick={() => onOpenInStudio(active)}>
                Open in studio →
              </button>
              <button className="btn btn-ghost btn-ghost-light" onClick={() => setEditorCampaign(active)}>
                Thumbnail editor
              </button>
              <button
                className="btn btn-ghost btn-ghost-light"
                onClick={async () => {
                  try {
                    await exportCampaignPdf(active);
                  } catch {
                    setError('Could not create the PDF. Please try again.');
                  }
                }}
              >
                Export PDF brief ↓
              </button>
              <button
                className="btn btn-danger"
                onClick={() => handleDelete(active)}
                disabled={deleteBusy}
              >
                {deleteBusy ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        )}
      </div>

      {editorCampaign && (
        <ThumbnailEditor
          campaign={editorCampaign}
          initialImage={null}
          onClose={() => setEditorCampaign(null)}
        />
      )}
    </div>
  );
}
