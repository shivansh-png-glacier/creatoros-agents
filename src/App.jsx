import { useCallback, useEffect, useState } from 'react';
import { supabase, supabaseConfigured } from './lib/supabase.js';
import Landing from './components/Landing.jsx';
import HomeDashboard from './components/HomeDashboard.jsx';
import Studio from './components/Studio.jsx';
import AgentStudio from './components/AgentStudio.jsx';
import Campaigns from './components/Campaigns.jsx';
import AuthPanel from './components/AuthPanel.jsx';
import GuideModal from './components/GuideModal.jsx';
import ScrollToTop from './components/ScrollToTop.jsx';

export default function App() {
  const [page, setPage] = useState('landing'); // landing | studio | agents | campaigns
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState('signin');
  const [guideOpen, setGuideOpen] = useState(false);
  const [campaignCount, setCampaignCount] = useState(null);
  const [countFailed, setCountFailed] = useState(false);
  const [studioSeed, setStudioSeed] = useState(null);
  const [studioSeedKey, setStudioSeedKey] = useState(0);

  const refreshCount = useCallback(async () => {
    if (!supabaseConfigured) {
      setCountFailed(true);
      return;
    }
    try {
      const { data, error } = await supabase.rpc('get_public_campaign_count');
      if (error) throw error;
      // PostgREST returns a Postgres bigint as a string ("42"), not a
      // number — so coerce instead of checking the type. The old check
      // (`typeof data === 'number'`) left the counter stuck forever.
      const count = Number(data);
      if (!Number.isFinite(count)) throw new Error('Unexpected counter value');
      setCampaignCount(count);
      setCountFailed(false);
    } catch {
      // The RPC only exists once the README SQL has been run. Until then
      // the landing page hides the number — never a crash, never a
      // confusing placeholder.
      setCountFailed(true);
    }
  }, []);

  useEffect(() => {
    refreshCount();
  }, [refreshCount]);

  // Auth session — skipped entirely when Supabase isn't configured.
  useEffect(() => {
    if (!supabaseConfigured) return;
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  function openAuth(mode) {
    setAuthMode(mode);
    setAuthOpen(true);
  }

  async function handleSignOut() {
    if (supabase) await supabase.auth.signOut();
    setUser(null);
    setPage('landing');
  }

  function openInStudio(campaign) {
    setStudioSeed(campaign);
    setStudioSeedKey((key) => key + 1);
    setPage('studio');
    window.scrollTo(0, 0);
  }

  // The home composer hands the Studio a topic-only seed — the Studio
  // prefills the form from it and shows no result until Generate runs.
  function openComposer(topic, platform) {
    openInStudio({ topic, platform });
  }

  function goTo(pageName) {
    setPage(pageName);
    window.scrollTo(0, 0);
    // The counter counts saved campaigns, so re-check it every time the
    // landing page is opened — a campaign saved elsewhere shows up.
    if (pageName === 'landing') refreshCount();
  }

  function scrollToSection(sectionId) {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
  }

  const isLanding = page === 'landing';
  const userInitial = user?.email ? user.email.trim().charAt(0).toUpperCase() : '';

  return (
    <div className={isLanding ? 'app app-light' : 'app app-dark'}>
      <header className="site-header">
        <div className="container header-inner">
          <button className="logo" onClick={() => goTo('landing')}>
            <span className="logo-mark">C✳OS</span>
            <span className="logo-name">CreatorOS AI</span>
          </button>
          <nav className="site-nav">
            {isLanding && !user && (
              <>
                <button className="nav-anchor" onClick={() => scrollToSection('features')}>
                  Features
                </button>
                <button className="nav-anchor" onClick={() => scrollToSection('use-cases')}>
                  Use cases
                </button>
                <button className="nav-anchor" onClick={() => scrollToSection('solutions')}>
                  Solutions
                </button>
                <span className="nav-divider" aria-hidden="true" />
              </>
            )}
            <button
              className={page === 'studio' ? 'nav-active' : ''}
              onClick={() => goTo('studio')}
            >
              Studio
            </button>
            <button
              className={page === 'agents' ? 'nav-active' : ''}
              onClick={() => goTo('agents')}
            >
              Agent Studio
            </button>
            <button
              className={page === 'campaigns' ? 'nav-active' : ''}
              onClick={() => goTo('campaigns')}
            >
              My campaigns
            </button>
            <button onClick={() => setGuideOpen(true)}>
              Guide
            </button>
            {user ? (
              <>
                <span className="nav-user" title={user.email}>
                  <span className="nav-avatar" aria-hidden="true">{userInitial}</span>
                  <span className="nav-user-email">{user.email}</span>
                </span>
                <button className="btn btn-ghost btn-sm" onClick={handleSignOut}>
                  Sign out
                </button>
              </>
            ) : (
              <button className="btn btn-primary btn-sm" onClick={() => openAuth('signin')}>
                Sign in
              </button>
            )}
          </nav>
        </div>
      </header>

      <main>
        {/* Logged out: the marketing landing page. Signed in: the
            Focus composer home — greeting, big composer, recents. */}
        {isLanding && !user && (
          <Landing
            user={user}
            onStart={() => goTo('studio')}
            onSignIn={() => openAuth('signin')}
            onOpenCampaigns={() => goTo('campaigns')}
            onOpenGuide={() => setGuideOpen(true)}
            campaignCount={campaignCount}
            countFailed={countFailed}
          />
        )}
        {isLanding && user && (
          <HomeDashboard
            user={user}
            onCompose={openComposer}
            onOpenInStudio={openInStudio}
            onOpenCampaigns={() => goTo('campaigns')}
            onOpenAgentStudio={() => goTo('agents')}
          />
        )}
        {page === 'studio' && (
          <Studio
            key={studioSeedKey}
            user={user}
            supabaseConfigured={supabaseConfigured}
            seed={studioSeed}
            onCampaignSaved={refreshCount}
            onRequireAuth={() => openAuth('signin')}
          />
        )}
        {page === 'agents' && (
          <AgentStudio
            user={user}
            onRequireAuth={() => openAuth('signin')}
          />
        )}
        {page === 'campaigns' && (
          <Campaigns
            user={user}
            supabaseConfigured={supabaseConfigured}
            onOpenInStudio={openInStudio}
            onCampaignDeleted={refreshCount}
            onRequireAuth={() => openAuth('signin')}
          />
        )}
      </main>

      <footer className="site-footer">
        <div className="container">
          <span>CreatorOS AI — make your next big idea count.</span>
          <span>Built with Meta Muse Spark.</span>
        </div>
      </footer>

      <ScrollToTop />

      {authOpen && (
        <AuthPanel
          mode={authMode}
          setMode={setAuthMode}
          onClose={() => setAuthOpen(false)}
        />
      )}
      {guideOpen && <GuideModal onClose={() => setGuideOpen(false)} />}
    </div>
  );
}
