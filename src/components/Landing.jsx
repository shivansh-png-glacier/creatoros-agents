export default function Landing({
  user,
  onStart,
  onSignIn,
  onOpenCampaigns,
  onOpenGuide,
  campaignCount,
  countFailed
}) {
  // The counter counts saved campaigns (via the get_public_campaign_count
  // RPC). Until the README SQL has been run it is unavailable — the number
  // is simply hidden rather than shown as a confusing placeholder.
  const hasCount = !countFailed && typeof campaignCount === 'number';
  const countDisplay = hasCount ? campaignCount.toLocaleString('en-IN') : null;

  return (
    <div className="landing">
      {/* ---------- Hero ---------- */}
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <p className="eyebrow"><span className="eyebrow-dot" /> CreatorOS · Campaign studio</p>
            <h1>
              Make your next<br />
              <em>big idea</em> count.
            </h1>
            <p className="hero-sub">
              One rough idea in. A complete campaign out — hooks, captions,
              content angles, a clear call to action, and a thumbnail ready
              to design. All in one flow, no scattered tabs.
            </p>
            <div className="hero-actions">
              <button className="btn btn-primary btn-lg" onClick={onStart}>
                Start creating →
              </button>
              {user ? (
                <button className="btn btn-ghost btn-lg" onClick={onOpenCampaigns}>
                  My campaigns
                </button>
              ) : (
                <button className="btn btn-ghost btn-lg" onClick={onSignIn}>
                  Sign in
                </button>
              )}
            </div>
            <p className="hero-note">
              {user
                ? `Signed in as ${user.email} — your saved campaigns are waiting.`
                : 'Free to try — guests get 2 free generations, no sign-in needed.'}
            </p>
            <dl className="hero-stats">
              {hasCount && (
                <div className="hero-stat">
                  <dt>Campaigns created</dt>
                  <dd aria-live="polite">{countDisplay}</dd>
                </div>
              )}
              <div className="hero-stat">
                <dt>Platforms</dt>
                <dd>5</dd>
              </div>
              <div className="hero-stat hero-stat-wide">
                <dt>Every campaign</dt>
                <dd>Hooks · Caption · CTA · Thumbnail</dd>
              </div>
            </dl>
          </div>

          <div className="hero-card" aria-hidden="true">
            <div className="hero-card-top">
              <span>CAMPAIGN 001</span>
              <span className="hero-card-live">● Ready</span>
            </div>
            <p className="hero-card-title">The idea that finally<br />gets posted.</p>
            <div className="hero-card-rows">
              <div><b>01</b><span>Hook — stop the scroll in one line</span></div>
              <div><b>02</b><span>Caption — value worth saving</span></div>
              <div><b>03</b><span>Thumbnail — made to be clicked</span></div>
            </div>
            <div className="hero-card-foot">
              <span>Instagram</span>
              <span>Awareness</span>
              <span className="hero-card-cta">Export brief ↓</span>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Sunset arc divider ---------- */}
      <div className="sunset-arcs" aria-hidden="true" />

      {/* ---------- Community count ---------- */}
      <section className="count-strip">
        <div className="container count-strip-inner">
          <span className="count-label">The CreatorOS community</span>
          {hasCount ? (
            <>
              <strong aria-live="polite">{countDisplay}</strong>
              <p>campaigns created by makers using CreatorOS AI</p>
            </>
          ) : (
            <p>Join makers turning one idea into a full campaign with CreatorOS AI</p>
          )}
        </div>
      </section>

      {/* ---------- Features ---------- */}
      <section className="section" id="features">
        <div className="container">
          <div className="section-head">
            <span className="eyebrow">The toolkit / 01</span>
            <h2>Everything you need to<br />move an idea forward.</h2>
            <p>Thinking, writing, and visual direction — connected, not scattered.</p>
          </div>
          <div className="feature-grid">
            <article className="feature-card">
              <span className="feature-num">01</span>
              <h3>Idea-to-campaign generation</h3>
              <p>
                Describe your idea, audience, platform, goal, and tone — get
                three hooks, a full caption, three content angles, a clear
                call to action, and a thumbnail headline in one go.
              </p>
            </article>
            <article className="feature-card">
              <span className="feature-num">02</span>
              <h3>Thumbnail editor</h3>
              <p>
                Generate a thumbnail background with AI, place your headline,
                pick a colour and style, and size it for your platform —
                then export a PNG ready to post.
              </p>
            </article>
            <article className="feature-card">
              <span className="feature-num">03</span>
              <h3>PDF campaign brief</h3>
              <p>
                Download the whole campaign — hooks, caption, angles, CTA,
                and your thumbnail — as a clean, shareable PDF brief.
              </p>
            </article>
            <article className="feature-card">
              <span className="feature-num">04</span>
              <h3>Saved campaigns</h3>
              <p>
                Sign in to save every campaign to My campaigns, reopen it
                later, keep generating from it, or delete it when it&apos;s done.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* ---------- Use cases ---------- */}
      <section className="section section-tint" id="use-cases">
        <div className="container">
          <div className="section-head">
            <span className="eyebrow">Who it&apos;s for / 02</span>
            <h2>Built for people who<br />post, not just plan.</h2>
            <p>One idea is all you need to start — CreatorOS does the structuring.</p>
          </div>
          <div className="use-case-grid">
            <article className="use-case-card">
              <h3>Student creators</h3>
              <p>
                Turn a class project, a side hustle, or a hobby into a week of
                posts. No budget, no team — just an idea and a few minutes.
              </p>
              <span className="use-case-tag">Portfolio-ready output</span>
            </article>
            <article className="use-case-card">
              <h3>Small creators</h3>
              <p>
                Stay consistent without burning out. One idea becomes hooks,
                caption, and thumbnail direction — so posting stops being a
                blank-page problem.
              </p>
              <span className="use-case-tag">Consistency, minus the grind</span>
            </article>
            <article className="use-case-card">
              <h3>Freelancers &amp; agencies</h3>
              <p>
                Draft client campaigns fast, then export a polished PDF brief
                to share for review. The structure is done — you add the
                strategy and the final polish.
              </p>
              <span className="use-case-tag">Briefs clients can read</span>
            </article>
          </div>
        </div>
      </section>

      {/* ---------- Solutions ---------- */}
      <section className="section" id="solutions">
        <div className="container">
          <div className="section-head">
            <span className="eyebrow">By goal / 03</span>
            <h2>One idea, shaped<br />around your goal.</h2>
            <p>Pick what the campaign is for — the copy and CTA follow from it.</p>
          </div>
          <div className="solution-grid">
            <article className="solution-card">
              <span className="solution-num">A</span>
              <h3>Awareness</h3>
              <p>Discoverable, shareable ideas that introduce you to new people.</p>
            </article>
            <article className="solution-card">
              <span className="solution-num">E</span>
              <h3>Engagement</h3>
              <p>Hooks and captions built to start replies, saves, and shares.</p>
            </article>
            <article className="solution-card">
              <span className="solution-num">L</span>
              <h3>Leads</h3>
              <p>A clear next step that turns attention into enquiries.</p>
            </article>
            <article className="solution-card">
              <span className="solution-num">S</span>
              <h3>Sales</h3>
              <p>Copy that connects a real problem to what you offer — honestly.</p>
            </article>
          </div>
          <p className="solution-platforms">
            Works across <strong>Instagram</strong>, <strong>YouTube</strong>,{' '}
            <strong>LinkedIn</strong>, <strong>TikTok</strong>, and <strong>X</strong> —
            each campaign is written for the platform it&apos;s made for.
          </p>
        </div>
      </section>

      {/* ---------- How it works / user guide ---------- */}
      <section className="section section-dark" id="how-it-works">
        <div className="container">
          <div className="section-head">
            <span className="eyebrow eyebrow-light">A simple flow / 04</span>
            <h2>From blank page<br />to next move.</h2>
          </div>
          <ol className="steps steps-five">
            <li>
              <span className="step-num">01</span>
              <h3>Enter the idea</h3>
              <p>Topic, audience, platform, goal, tone. Thirty seconds of typing.</p>
            </li>
            <li>
              <span className="step-num">02</span>
              <h3>Generate</h3>
              <p>Hooks, caption, angles, CTA, and a thumbnail headline in one go.</p>
            </li>
            <li>
              <span className="step-num">03</span>
              <h3>Review &amp; edit</h3>
              <p>Copy what you like, tweak the wording into your own voice.</p>
            </li>
            <li>
              <span className="step-num">04</span>
              <h3>Design the thumbnail</h3>
              <p>Generate an image, style the headline, export a PNG.</p>
            </li>
            <li>
              <span className="step-num">05</span>
              <h3>Save &amp; export</h3>
              <p>Save it to My campaigns, download the PDF brief, post it.</p>
            </li>
          </ol>
          <div className="how-actions">
            <button className="btn btn-primary btn-lg" onClick={onStart}>
              Try it now →
            </button>
            <button className="btn btn-ghost btn-ghost-light btn-lg" onClick={onOpenGuide}>
              Read the full guide
            </button>
          </div>
        </div>
      </section>

      {/* ---------- Final CTA ---------- */}
      <section className="section final-cta">
        <div className="container">
          <span className="eyebrow">Your next big idea is waiting</span>
          <h2>Start with one idea.<br />See where you can take it.</h2>
          <button className="btn btn-primary btn-lg" onClick={onStart}>
            Open the studio →
          </button>
        </div>
      </section>
    </div>
  );
}
