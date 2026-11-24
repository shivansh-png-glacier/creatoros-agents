import { useState } from 'react';

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable — nothing to do silently.
    }
  }

  return (
    <button className="copy-btn" onClick={handleCopy} type="button">
      {copied ? 'Copied ✓' : 'Copy'}
    </button>
  );
}

function Block({ number, title, children, copyText }) {
  return (
    <section className="result-block">
      <div className="result-block-head">
        <span className="result-num">{number}</span>
        <h3>{title}</h3>
        {copyText && <CopyButton text={copyText} />}
      </div>
      {children}
    </section>
  );
}

// Shared campaign display used by the Studio result and the saved
// campaign detail view, so both show the same structure.
export default function CampaignView({ campaign }) {
  if (!campaign) return null;

  return (
    <div className="campaign-view">
      <div className="campaign-view-head">
        <div>
          <span className="eyebrow">{campaign.platform || 'Campaign'}</span>
          <h2>{campaign.title}</h2>
          {campaign.topic && <p className="campaign-topic">“{campaign.topic}”</p>}
        </div>
        <div className="campaign-meta">
          {campaign.audience && <span>Audience · {campaign.audience}</span>}
          {campaign.goal && <span>Goal · {campaign.goal}</span>}
        </div>
      </div>

      <div className="result-grid">
        <Block number="01" title="Hooks" copyText={(campaign.hooks || []).join('\n')}>
          <ol className="hook-list">
            {(campaign.hooks || []).map((hook, index) => (
              <li key={index}>{hook}</li>
            ))}
          </ol>
        </Block>

        <Block number="02" title="Caption" copyText={campaign.caption}>
          <p className="result-text">{campaign.caption}</p>
        </Block>

        <Block number="03" title="Content angles" copyText={(campaign.ideas || []).join('\n')}>
          <ul className="idea-list">
            {(campaign.ideas || []).map((idea, index) => (
              <li key={index}>{idea}</li>
            ))}
          </ul>
        </Block>

        <Block number="04" title="Call to action" copyText={campaign.cta}>
          <p className="result-text result-cta">{campaign.cta}</p>
        </Block>

        <Block number="05" title="Thumbnail headline" copyText={campaign.thumbnail}>
          <p className="result-thumbnail-text">{campaign.thumbnail}</p>
        </Block>
      </div>
    </div>
  );
}
